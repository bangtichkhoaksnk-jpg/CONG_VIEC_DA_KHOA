import {NextResponse} from 'next/server'
import {createHash} from 'node:crypto'
import {compare} from 'bcryptjs'
import {actor,db} from '../../../lib/auth'
import {GET as readModule} from '../modules/route'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=60
type Dict=Record<string,any>
const messages:Record<string,string>={
 STALE:'Hồ sơ, chính sách hoặc trạng thái đã thay đổi. Hãy quét lại hoặc hủy đợt cũ.',
 ONE_FILE:'Mỗi đợt minh chứng chỉ chọn một tệp để kiểm tra bản sao.',
 INVALID_PERIOD:'Chọn khoảng ngày hợp lệ, tối đa 366 ngày.',
 SELECTION:'Chọn từ 1 đến 100 dòng đủ điều kiện.',
 NOT_READY:'Chưa hết thời gian chờ hoặc bản sao không trùng khớp.',
 TOO_BIG:'Đợt quá lớn. Hãy chọn ít dòng hơn.',
 FILE_PRESENT:'Tệp còn trong kho. Hãy thử lại sau khi kiểm tra kết nối.',
 NO_RUN:'Đợt này không tồn tại.'
}
const send=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private,no-store'}})
const fail=(error:string,status=400)=>send({error},status)
function sorted(v:any):any{
 if(Array.isArray(v))return v.map(sorted)
 if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])]))
 return v
}
const digest=(v:string)=>createHash('sha256').update(v).digest('hex')
const kinds=['tasks','reminders','weekly','monthly','messages','alerts','images','files','checks','errors']
function validate(f:Dict){
 if(!f||![f.from,f.to].every(d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d))||!/^\d{0,10}$/.test(f.dept||'')||!Array.isArray(f.kinds)||!f.kinds.length||f.kinds.some((x:string)=>!kinds.includes(x)))throw Error('INVALID_PERIOD')
 return {from:f.from,to:f.to,dept:String(f.dept||''),children:f.children!==false,kinds:f.kinds}
}
async function freeze(req:Request,f:Dict){
 const part=async(module:string)=>{
  const url=new URL('/api/modules',req.url)
  url.search=new URLSearchParams({module,from:f.from,to:f.to}).toString()
  const response=await readModule(new Request(url,{headers:req.headers}))
  if(!response.ok)throw Error('REPORT')
  const value=await response.json()
  if(!value.ok||!Array.isArray(value.rows))throw Error('REPORT')
  const fields=module==='kpi'?['staffId','name','department','base','taskScore','checklistScore','violationScore','total','ranking']:['department','taskCount','completedTasks','overdueTasks','checklistCount','checklistRate','violationCount','planCount']
  return value.rows.map((r:Dict)=>Object.fromEntries(fields.map(k=>[k,r[k]??null])))
 }
 const [kpi,reports]=await Promise.all([part('kpi'),part('reports')])
 return {from:f.from,to:f.to,scope:'Toàn viện',kpi,reports}
}
async function handler(req:Request){
 const user=await actor()
 if(!user?.admin||user.unit!=='general'||user.pending_login)return fail('Chỉ quản trị viên toàn viện được truy cập.',403)
 const client=db()
 async function rpc(op:string,p:Dict={}){
  const {data,error}=await client.rpc('nk_retention',{who:user!.id,op,p})
  if(error)throw Error(error.message)
  return data
 }
 if(req.method==='GET')return send(await rpc('overview'))
 if(req.headers.get('origin')!==new URL(req.url).origin||!req.headers.get('content-type')?.startsWith('application/json'))return fail('Nguồn không hợp lệ.',403)
 const body=await req.json(),op=body.op as string
 const id=String(body.id||'')
 if(!['scan','prepare','archive','trash','report','queue','export','restore','purge','retry','policy'].includes(op))return fail('Thao tác không hợp lệ.')
 if(['report','queue','restore','export','purge','retry'].includes(op)&&!/^[-0-9a-f]{36}$/.test(id))return fail('Chưa chọn đợt.')
 if(['policy','purge','retry'].includes(op)){
  if(op!=='policy'&&(body.confirm!=='XÓA VĨNH VIỄN'||body.verified!==true))return fail('Cần xác nhận bản sao và nhập đúng cụm từ.')
  if(!await rpc('attempt'))return fail('Quá số lần xác thực. Thử lại sau 15 phút.',429)
  const {data}=await client.from('cx_people').select('credential').eq('id',user.id).eq('active',true).eq('admin',true).single()
  if(!data||typeof body.password!=='string'||!body.password||!await compare(body.password,data.credential))return fail('Mật khẩu quản trị không đúng.',403)
 }
 if(op==='policy'){
  const {days,grace,dbMB,storageMB,auto}=body.settings||{}
  if(![days,grace,dbMB,storageMB].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=100000000)||days<1||days>3650||grace<1||grace>180)return fail('Kiểm tra thời gian lưu và dung lượng.')
  return send(await rpc('policy',{days,grace,dbMB,storageMB,auto:auto===true}))
 }
 if(['report','queue','restore'].includes(op))return send(await rpc(op,{id}))
 if(op==='purge'||op==='retry'){
  if(!/^[a-f0-9]{64}$/.test(body.sha))return fail('Sai mã bản sao.')
  const r=await rpc(op,{id,sha:body.sha})
  if(r.absent)return send(await rpc('finish',{id}))
  if(r.file){
   const {error}=await client.storage.from('documents').remove([r.file])
   if(error)throw Error('FILE_PRESENT')
   return send(await rpc('finish',{id}))
  }
  return send(r)
 }
 if(op==='scan')return send(await rpc('scan',{filter:validate(body.filter),offset:Math.max(0,Number(body.offset)||0)}))
 const f=op==='export'?null:validate(body.filter)
 const data=op==='export'?await rpc('export',{id}):await rpc('prepare',{filter:f,keys:body.keys})
 if(f&&data.rows.some((r:Dict)=>['tasks','weekly','monthly'].includes(r.kind)))data.report=await freeze(req,f)
 const manifest=JSON.stringify(sorted(data)),sha=digest(manifest)
 if(Buffer.byteLength(manifest)>3000000)throw Error('TOO_BIG')
 const file=data.rows[0]?.body?.file
 if(file&&process.env.SUPABASE_STORAGE_BUCKET&&process.env.SUPABASE_STORAGE_BUCKET!=='documents')return fail('Cấu hình kho tệp đã thay đổi.')
 if(op==='prepare'||op==='export'){
  let url=''
  if(file){
   const signed=await client.storage.from('documents').createSignedUrl(file.storage_path,120)
   if(!signed.data)throw Error('FILE_PRESENT')
   url=signed.data.signedUrl
  }
  return send({sha,manifest,url})
 }
 if(body.sha!==sha||body.verified!==true)throw Error('STALE')
 return send({id:await rpc(op,{filter:f,keys:body.keys,tokens:data.tokens,report:data.report,sha})})
}
async function serve(req:Request){
 try{return await handler(req)}catch(e){
  const msg=e instanceof Error?e.message:''
  return fail(messages[msg]||(msg==='REPORT'?'Không chốt được báo cáo và KPI. Chưa thay đổi dữ liệu.':'Chưa hoàn tất. Hãy làm mới và kiểm tra nhật ký trước khi thử lại.'),409)
 }
}
export {serve as GET,serve as POST}
