'use client'
import {useEffect,useState} from 'react'
import {createClient} from '@supabase/supabase-js'
import {DEFAULT_SUPABASE_URL} from '../lib/supabase'
function notify(work=true){
 window.dispatchEvent(new Event(work?'ksnk-live':'ksnk-chat'))
 document.querySelectorAll<HTMLIFrameElement>('iframe[src^="/connect/"]').forEach(frame=>frame.contentWindow?.postMessage({type:'ksnk-live'},location.origin))
}
export default function Live({who}:{who:string}){
 const [live,setLive]=useState(false)
 useEffect(()=>{
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if(!who)return
  if(!key)return
  let stopped=false,timer=0,expires=0
  const client=createClient(DEFAULT_SUPABASE_URL,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  let work=false
  const wake=(payload:{new:Record<string,unknown>})=>{
   work ||= payload.new.kind!=='chat'
   clearTimeout(timer)
   timer=window.setTimeout(()=>{
    if(stopped||document.hidden)return
    notify(work)
    work=false
   },600)
  }
  async function start(){
   const res=await fetch('/api/live',{cache:'no-store'})
   if(!res.ok||res.status===204||stopped)return
   const {token,until,id}=await res.json()
   if(!token||id!==who||stopped)return
   await client.realtime.setAuth(token)
   if(stopped)return
   expires=window.setTimeout(()=>{setLive(false);void client.removeAllChannels()},Math.max(0,until*1000-Date.now()))
   client.channel('inbox-'+id).on('postgres_changes',{event:'*',schema:'public',table:'nk_signal',filter:'person=eq.'+id},wake).subscribe(status=>{if(!stopped)setLive(status==='SUBSCRIBED')})
  }
  void start().catch(()=>{})
  return ()=>{stopped=true;clearTimeout(timer);clearTimeout(expires);void client.removeAllChannels()}
 },[who])
 return <button className="nk-sync" onClick={()=>notify()} title="Làm mới thông báo và công việc">{live?'● Trực tuyến':'↻ Cập nhật'}</button>
}
