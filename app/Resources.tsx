'use client'
import {useState,useEffect} from 'react'
import {useWorkFeed} from './WorkBoard'
type Entry={id:string;title:string;detail:string;starts:string;ends:string;owner:string;guests:string[]}
async function call(action:string,data:object){
 const r=await fetch('/api/connect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...data}),cache:'no-store'})
 if(!r.ok)throw Error('Không thực hiện được. Kiểm tra quyền, dữ liệu và bản cập nhật cơ sở dữ liệu.')
 return r.json()
}
export default function Resources({meeting,who}:{meeting:boolean;who:string}){
 const {names}=useWorkFeed()
 const [rows,set]=useState<Entry[]>([]),[page,move]=useState(0),[error,warn]=useState(''),[busy,lock]=useState(false),[revision,reload]=useState(0)
 const kind=meeting?'meeting':'document'
 useEffect(()=>{
  let valid=true
  lock(true);warn('');set([])
  call('resources',{kind,offset:page*20}).then(x=>{if(valid)set(x)}).catch(e=>{if(valid)warn(e.message)}).finally(()=>{if(valid)lock(false)})
  return ()=>{valid=false}
 },[page,kind,revision])
 const date=(v:string)=>new Date(v).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'})
 return <main className="panel-card nk-resource"><a href="/da-khoa">← Tổng quan</a><h2>{meeting?'Lịch họp':'Kho tài liệu'}</h2>
 <details><summary>{meeting?'+ Đặt lịch họp':'+ Lưu liên kết tài liệu'}</summary>
 <form onSubmit={async e=>{
  e.preventDefault();const f=e.currentTarget,d=new FormData(f)
  lock(true);warn('')
  try{await call('resourceCreate',{kind,...Object.fromEntries(d),guests:d.getAll('guests')});f.reset();move(0);reload(x=>x+1)}
  catch(err){warn(String(err))}finally{lock(false)}
 }}>
 <label>Tiêu đề<input required name="title" maxLength={180}/></label>
 {meeting&&<><label>Bắt đầu (giờ Việt Nam)<input required type="datetime-local" name="starts"/></label><label>Kết thúc<input required type="datetime-local" name="ends"/></label></>}
 <label>{meeting?'Phòng họp · Nội dung':'Liên kết HTTPS'}<input required type={meeting?'text':'url'} maxLength={1800} name="detail"/></label>
 <label>{meeting?'Mời họp':'Chia sẻ với'}<select name="guests" multiple>{Object.entries(names).filter(([id])=>id!==who).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
 <small>Chỉ chủ sở hữu và người được chọn thấy mục này. Quyền mở tệp do nơi lưu trữ quản lý.</small>
 <button disabled={busy}>Lưu</button></form></details>
 {error&&<p role="alert">{error}</p>}
 {busy?'Đang xử lý…':!error&&!rows.length?'Chưa có dữ liệu.':null}
 {rows.slice(0,20).map(r=><article key={r.id}><small>{date(r.starts)} {meeting?' – '+date(r.ends):''} · {names[r.owner]}</small>
 <h3>{r.title}</h3>{meeting?<p>{r.detail}</p>:<a href={r.detail} target="_blank" rel="noreferrer">Mở tài liệu ↗</a>}
 <p>{r.guests.map(id=>names[id]).filter(Boolean).join(', ')}</p>
 {r.owner===who&&<button disabled={busy} onClick={async()=>{if(!confirm('Gỡ mục này cho tất cả người tham gia?'))return
 lock(true);try{await call('resourceDelete',{id:r.id});set(rows.filter(v=>v.id!==r.id));reload(x=>x+1)}catch(e){warn(String(e))}finally{lock(false)}}}>{meeting?'Hủy họp':'Gỡ liên kết'}</button>}</article>)}
 <button disabled={!page||busy} onClick={()=>move(page-1)}>Trước</button> Trang {page+1} <button disabled={rows.length<=20||busy} onClick={()=>move(page+1)}>Sau</button></main>
}
