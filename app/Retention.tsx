'use client'
import {useEffect,useState} from 'react'
import styles from './Retention.module.css'
type D=Record<string,any>
const tabs=['Dung lượng','Dọn theo kỳ','Sao lưu và khôi phục','Thùng rác','Chính sách','Nhật ký']
const names:Record<string,string>={alerts:'Thông báo',images:'Ảnh minh chứng',files:'Tài liệu minh chứng',messages:'Tin nhắn',tasks:'Giao việc',reminders:'Nhắc việc',weekly:'Kế hoạch tuần',monthly:'Kế hoạch tháng',checks:'Phiếu giám sát',errors:'Vi phạm'}
const acts:Record<string,string>={archive:'Lưu trữ',trash:'Chờ xóa',restore:'Khôi phục',queue:'Đưa vào thùng rác',purge:'Đã xóa',policy:'Đổi chính sách',removing:'Đang xử lý tệp',restored:'Đã khôi phục',purged:'Đã xóa'}
const size=(b:number)=>b<1024?b+' B':b<1048576?(b/1024).toFixed(1)+' KB':(b/1048576).toFixed(2)+' MB'
const date=(s:string)=>s?.slice(0,10).split('-').reverse().join('/')
const time=(s:string)=>new Date(s).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})
const period=(p:D)=>date(p.from)+' – '+date(p.to)
function range(key:string){
 const now=new Date(Date.now()+25200000),y=now.getUTCFullYear(),m=now.getUTCMonth()
 const iso=(month:number,day:number)=>new Date(Date.UTC(y,month,day)).toISOString().slice(0,10)
 if(key.startsWith('age')){
  const cutoff=new Date(Date.UTC(y,m-Number(key.slice(3)),Math.min(now.getUTCDate(),new Date(Date.UTC(y,m-Number(key.slice(3))+1,0)).getUTCDate())))
  return {from:new Date(+cutoff-364*86400000).toISOString().slice(0,10),to:cutoff.toISOString().slice(0,10)}
 }
 const end=key==='year'?0:key==='quarter'?m-m%3:m
 return {from:iso(end-(key==='year'?12:key==='quarter'?3:1),1),to:iso(end,0)}
}
async function call(op?:string,p:D={}){
 const r=await fetch('/api/retention',{cache:'no-store',...(op?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...p,op})}:{})})
 const data=await r.json()
 if(!r.ok)throw Error(data.error||'Không thể kết nối máy chủ.')
 return data
}
async function hash(bytes:ArrayBuffer){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
}
async function backup(pack:D){
 const Zip=(await import('jszip')).default
 const z=new Zip()
 z.file('du-lieu.json',pack.manifest)
 if(pack.url){
  const reply=await fetch(pack.url,{cache:'no-store',credentials:'omit'})
  if(!reply.ok)throw Error('Không tải được tệp gốc. Đã dừng.')
  const buffer=await reply.arrayBuffer()
  if(!buffer.byteLength||buffer.byteLength!==JSON.parse(pack.manifest).rows[0].bytes)throw Error('Kích thước tệp không trùng khớp.')
  z.file('minh-chung',buffer)
  z.file('minh-chung.sha256',await hash(buffer))
 }
 const blob=await z.generateAsync({type:'blob'})
 await verify(blob,pack.sha)
 const a=document.createElement('a')
 a.href=URL.createObjectURL(blob);a.download='BV115_'+pack.sha.slice(0,12)+'.zip'
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
async function verify(file:Blob,sha:string){
 const Zip=(await import('jszip')).default
 const zip=await Zip.loadAsync(file,{checkCRC32:true})
 const json=await zip.file('du-lieu.json')?.async('arraybuffer')
 if(!json||await hash(json)!==sha)throw Error('Bản sao không khớp với đợt đã chọn.')
 const item=JSON.parse(new TextDecoder().decode(json)).rows[0]
 if(item.body.file){
  const bytes=await zip.file('minh-chung')?.async('arraybuffer')
  if(!bytes||bytes.byteLength!==item.bytes||await hash(bytes)!==await zip.file('minh-chung.sha256')?.async('string'))throw Error('Bản sao thiếu minh chứng hoặc tệp lỗi.')
 }
}
function Meter({title,value,cap}:{title:string;value:number;cap:number}){
 const percent=cap?value*100/1048576/cap:0
 const color=percent>=90?'#ba2222':percent>=85?'#bb5103':percent>=75?'#a57500':percent>=60?'#1769c0':'#077862'
 return <article><small>{title}</small><strong>{size(value)}</strong>
 {cap>0?<><div className={styles.track}><div style={{background:color,width:Math.min(100,percent)+'%'}}/></div><span style={{color}}>{percent.toFixed(1)}% / {cap} MB {percent>=75?'· Nên kiểm tra dung lượng':''}</span></>:<span>Chưa đặt hạn mức cảnh báo</span>}</article>
}
export default function Retention(){
 const [tab,setTab]=useState(0),[meta,M]=useState<D>(),[cfg,C]=useState<D>({}),[busy,B]=useState(false),[error,E]=useState(''),[msg,N]=useState('')
 const [filter,F]=useState({...range('month'),dept:'',children:true,kinds:Object.keys(names)}),[page,P]=useState(0),[scan,S]=useState<D>(),[keys,K]=useState<string[]>([])
 const [pack,A]=useState<D>(),[selected,R]=useState<D>(),[checked,V]=useState(false),[frozen,L]=useState<D>()
 async function work(fn:()=>Promise<void>){
  if(busy)return
  B(true);E('');N('')
  try{await fn()}catch(e){E(e instanceof Error?e.message:'Không thực hiện được thao tác.')}finally{B(false)}
 }
 async function reload(){
  const data=await call();M(data);C(data.settings)
 }
 useEffect(()=>{void work(reload)},[])
 function clear(){S(undefined);K([]);A(undefined);V(false);R(undefined);L(undefined);P(0)}
 function change(part:D){clear();F({...filter,...part})}
 function go(i:number){clear();E('');N('');setTab(i)}
 async function query(offset=0){
  clear();P(offset);const result=await call('scan',{filter,offset});S(result)
  if(!result.stats.length)N('Không có hồ sơ phù hợp với kỳ và phạm vi đã chọn.')
 }
 async function make(){
  V(false);A(undefined);const p=await call('prepare',{filter,keys})
  await backup(p);A({sha:p.sha});N('Đã tạo bản sao ZIP. Lưu tại nơi an toàn và chọn lại tệp để xác minh.')
 }
 async function stage(op:string){
  await call(op,{filter,keys,sha:pack?.sha,verified:checked})
  go(op==='archive'?2:3);N('Đã ghi nhận đợt. Hồ sơ gốc vẫn còn cho tới khi xóa vĩnh viễn.');await reload()
 }
 async function action(op:string,r:D){
  if(op==='export'){await backup(await call(op,{id:r.id}));N('Đã tạo lại bản sao.');return}
  if(op==='report'){L(await call(op,{id:r.id}));return}
  await call(op,{id:r.id});clear();await reload();N(op==='restore'?'Đã hủy đợt và bỏ đánh dấu các hồ sơ.':'Đã chuyển vào thùng rác.')
 }
 const units:D[]=meta?.units||[], runs:D[]=meta?.runs||[], candidates:D[]=scan?.rows||[],stats:D[]=scan?.stats||[]
 const total=stats.reduce((n,r)=>n+r.total,0)
 const unit=(id:string)=>units.find(u=>String(u.id)===id)?.name||'Toàn viện'
 const check=(sha:string)=><label key={sha} className={styles.verify}>Chọn lại tệp ZIP đã lưu <input type="file" accept=".zip" onChange={e=>{const f=e.currentTarget.files?.[0];V(false);if(f)void work(async()=>{await verify(f,sha);V(true);N('Đã xác minh bản sao.')})}}/>{checked&&<b>✓ Bản sao khớp</b>}</label>
 const ready=(r:D)=>new Date(r.eligible_at).getTime()<=Date.now()
 return <section className={styles.box}>
 <header><div><small>QUẢN TRỊ TOÀN VIỆN</small><h2>Quản lý dữ liệu</h2></div><button disabled={busy} onClick={()=>void work(async()=>{clear();await reload()})}>Làm mới</button></header>
 <nav>{tabs.map((s,i)=><button key={s} aria-pressed={tab===i} disabled={busy} onClick={()=>go(i)}>{s}{i===3?' ('+runs.filter(r=>r.state!=='archive').length+')':''}</button>)}</nav>
 <div aria-live="polite">{busy?<p>Đang xử lý…</p>:error?<p role="alert">{error}</p>:msg?<p className={styles.notice}>{msg}</p>:null}</div>
 {meta&&<fieldset disabled={busy}>
 {tab===0&&<>
 <div className={styles.cards}><Meter title="Cơ sở dữ liệu" value={meta.database} cap={meta.settings.dbMB}/><Meter title="Kho tệp" value={meta.storage} cap={meta.settings.storageMB}/><article><small>Đợt chờ xóa</small><strong>{runs.filter(r=>r.state==='trash').length}</strong><span>{meta.files} tệp trong kho</span></article></div>
 <p>Dung lượng của toàn dự án Supabase. Hạn mức do quản trị viên nhập. Dữ liệu đã xóa có thể để lại không gian tái sử dụng trong cơ sở dữ liệu.</p>
 <button className={styles.primary} onClick={()=>go(1)}>Chọn kỳ và quét dữ liệu</button>
 <h3>Quy trình lưu trữ</h3><p>Quét → Chọn từng dòng → Sao lưu ZIP → Kiểm tra tệp → Đưa vào thùng rác → Xác thực để xóa.</p>
 <p>Đang giữ tối thiểu {meta.settings.days} ngày. Thời gian chờ xóa {meta.settings.grace} ngày. Không tự xóa khi hết hạn.</p>
 {meta.settings.auto&&<p className={styles.notice}>Đã bật gợi ý quét thông báo cũ khi mở mục Dọn theo kỳ.</p>}
 </>}
 {tab===1&&<>
 <div className={styles.row}>{[['month','Tháng trước'],['quarter','Quý trước'],['year','Năm trước'],['age6','365 ngày đến mốc 6 tháng trước'],['age12','365 ngày đến mốc 12 tháng trước'],['age24','365 ngày đến mốc 24 tháng trước']].map(([key,label])=><button key={key} onClick={()=>change(range(key))}>{label}</button>)}
 {meta.settings.auto&&<button onClick={()=>{const d=new Date(Date.now()+25200000-meta.settings.days*86400000);change({from:new Date(+d-364*86400000).toISOString().slice(0,10),to:d.toISOString().slice(0,10),dept:'',kinds:['alerts']})}}>Thông báo đã hết hạn lưu</button>}</div>
 <div className={styles.fields}><label>Từ ngày<input type="date" value={filter.from} onChange={e=>change({from:e.target.value})}/></label><label>Đến hết ngày<input type="date" value={filter.to} onChange={e=>change({to:e.target.value})}/></label>
 <label>Khoa/phòng hoặc tổ<select value={filter.dept} onChange={e=>change({dept:e.target.value})}><option value="">Toàn viện</option>{units.filter(u=>!u.parent).map(u=><optgroup key={u.id} label={u.name}><option value={u.id}>{u.name}</option>{units.filter(t=>t.parent===u.id).map(t=><option key={t.id} value={t.id}>↳ {t.name}</option>)}</optgroup>)}</select></label></div>
 {filter.dept&&<label><input type="checkbox" checked={filter.children} onChange={e=>change({children:e.target.checked})}/> Gồm các tổ trực thuộc. Tin nhắn và thông báo chỉ quét ở phạm vi toàn viện.</label>}
 <div className={styles.groups}>{Object.entries(names).map(([k,label])=><label key={k}><input type="checkbox" checked={filter.kinds.includes(k)} onChange={e=>change({kinds:e.target.checked?[...filter.kinds,k]:filter.kinds.filter(v=>v!==k)})}/>{label}</label>)}</div>
 <p>Quét tối đa 366 ngày theo giờ Việt Nam. Chỉ xét hồ sơ xác định được ngày. Phiếu giám sát, vi phạm và hồ sơ có phê duyệt được bảo vệ. Nhân sự, danh mục, tài khoản và KPI không thuộc diện xóa.</p>
 <details><summary>Ngày nào được dùng để lọc?</summary><p>Giao việc theo ngày hoàn thành hoặc ngày đánh giá. Nhắc việc theo ngày hoàn thành, hạn hoặc ngày nhắc. Kế hoạch theo ngày kết thúc. Tệp theo kỳ hồ sơ gốc. Thông báo và tin nhắn theo ngày phát sinh.</p></details>
 <button className={styles.primary} disabled={!filter.from||!filter.to||filter.from>filter.to||!filter.kinds.length} onClick={()=>void work(()=>query())}>Quét dữ liệu</button>
 {!!stats.length&&<>
 <h3>{total} dòng · {stats.reduce((n,r)=>n+r.eligible,0)} đủ điều kiện · {size(stats.reduce((n,r)=>n+r.bytes,0))} ước tính</h3>
 <div className={styles.row}>{stats.map(r=><span key={r.kind}>{names[r.kind]} · {r.eligible}/{r.total}</span>)}</div>
 <div className={styles.table}><table><thead><tr>{['Chọn','Ngày','Loại','Nội dung','Đơn vị','Ước tính','Kiểm tra'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{candidates.map(r=><tr key={r.k}><td><input aria-label={'Chọn '+r.label} type="checkbox" disabled={!!r.reason} checked={keys.includes(r.k)} onChange={e=>{K(e.target.checked?[...keys,r.k]:keys.filter(k=>k!==r.k));A(undefined);V(false)}}/></td><td>{date(r.day)}</td><td>{names[r.kind]}</td><td>{r.label}</td><td>{r.dept||'—'}</td><td>{size(r.bytes)}</td><td>{r.reason||'Có thể chọn'}</td></tr>)}</tbody></table></div>
 <div className={styles.row}><button disabled={!page} onClick={()=>void work(()=>query(page-100))}>Trang trước</button>{page+1}–{page+candidates.length}/{total}<button disabled={page+100>=total} onClick={()=>void work(()=>query(page+100))}>Trang sau</button>
 <button onClick={()=>{K(candidates.filter(r=>!r.reason&&!r.k.startsWith('e:')).map(r=>r.k));A(undefined);V(false)}}>Chọn hồ sơ đủ điều kiện trên trang, trừ tệp</button>
 <button onClick={()=>{K([]);A(undefined);V(false)}}>Bỏ chọn</button></div>
 <p>Đã chọn {keys.length} dòng · {size(candidates.filter(r=>keys.includes(r.k)).reduce((n,r)=>n+r.bytes,0))}. Mỗi đợt tối đa 100 hồ sơ hoặc một tệp. ZIP chứa dữ liệu gốc không mã hóa, có thể kèm KPI toàn viện. Giữ bản sao tại nơi bảo mật của bệnh viện.</p>
 <button className={styles.primary} disabled={!keys.length} onClick={()=>void work(make)}>Sao lưu ZIP trước khi xóa</button>
 {pack&&<>{check(pack.sha)}<div className={styles.row}><button disabled={!checked} onClick={()=>void work(()=>stage('archive'))}>Ghi nhận lưu trữ</button><button disabled={!checked} className={styles.danger} onClick={()=>void work(()=>stage('trash'))}>Đưa vào thùng rác</button></div></>}
 </>}
 </>}
 {(tab===2||tab===3)&&<>
 <p>{tab===2?'Mỗi đợt đã lưu được loại khỏi lần chọn tiếp theo. Hồ sơ gốc vẫn hiển thị để bảo toàn báo cáo. Khôi phục sẽ bỏ đánh dấu.':'Đây là các đợt chờ xóa. Khôi phục được trước khi xóa vĩnh viễn. Nếu dữ liệu thay đổi, hãy hủy đợt và quét lại.'}</p>
 {!runs.some(r=>(r.state==='archive')===(tab===2))&&<p>Chưa có đợt nào.</p>}
 {runs.filter(r=>(r.state==='archive')===(tab===2)).map(r=><article key={r.id}>
 <b>{period(r.selection)} · {unit(r.selection.dept)} · {r.count_items} dòng · {size(r.bytes)}</b>
 <p>{acts[r.state]} · {time(r.created)} · ZIP {r.backup_sha.slice(0,12)}</p>
 {r.state==='trash'&&<p>Được phép xóa sau {time(r.eligible_at)}</p>}
 <div className={styles.row}>{r.state!=='removing'&&<>
 <button onClick={()=>void work(()=>action('export',r))}>Tải lại bản sao</button><button onClick={()=>void work(()=>action('restore',r))}>Khôi phục</button>
 {r.state==='archive'&&<button onClick={()=>void work(()=>action('queue',r))}>Chuyển vào thùng rác</button>}</>}
 {tab===3&&<button disabled={!ready(r)} className={styles.danger} onClick={()=>{R(r);V(false)}}>{r.state==='removing'?'Kiểm tra xóa tệp':'Xóa vĩnh viễn'}</button>}</div>
 {selected?.id===r.id&&<form onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);e.currentTarget.reset();void work(async()=>{
 await call(r.state==='removing'?'retry':'purge',{id:r.id,password:data.get('password'),confirm:data.get('confirm'),sha:r.backup_sha,verified:checked})
 clear();await reload();N('Đã xóa vĩnh viễn và ghi nhật ký.')
 })}}>
 <p role="alert">Xóa vĩnh viễn {r.count_items} dòng của {unit(r.selection.dept)} trong kỳ {period(r.selection)}. Không hoàn tác được trên phần mềm. Báo cáo tính lại từ dữ liệu gốc có thể thay đổi.</p>
 {check(r.backup_sha)}
 <div className={styles.fields}><label>Mật khẩu quản trị<input type="password" name="password" required autoComplete="current-password"/></label><label>Nhập XÓA VĨNH VIỄN<input name="confirm" required autoComplete="off"/></label></div>
 <button type="submit" className={styles.danger} disabled={!checked}>Xác nhận xóa vĩnh viễn</button> <button type="button" onClick={()=>R(undefined)}>Hủy</button></form>}
 </article>)}
 {tab===2&&<><h3>KPI và báo cáo đã chốt</h3><p>Đợt có giao việc hoặc kế hoạch lưu riêng chỉ số toàn viện trong kỳ. Bản chốt vẫn còn sau khi xóa. Báo cáo trực tiếp tiếp tục tính từ hồ sơ đang có.</p>
 {meta.locks.map((r:D)=><button key={r.id} onClick={()=>void work(()=>action('report',r))}>{period(r.selection)} · {time(r.created)}</button>)}
 {frozen&&<><h3>{period(frozen)} · Toàn viện</h3>
 {[['Báo cáo','reports',['department','taskCount','completedTasks','overdueTasks','checklistCount','violationCount','planCount'],['Đơn vị','Giao việc','Đã xong','Quá hạn','Phiếu','Vi phạm','Kế hoạch']],['KPI','kpi',['staffId','name','department','total','ranking'],['Mã','Họ tên','Đơn vị','Điểm','Xếp loại']]].map(([title,k,cols,labels])=><div key={String(k)} className={styles.table}><h3>{title}</h3><table><thead><tr>{(labels as string[]).map(l=><th key={l}>{l}</th>)}</tr></thead><tbody>{frozen[String(k)].map((row:D,i:number)=><tr key={i}>{(cols as string[]).map(col=><td key={col}>{row[col]??'—'}</td>)}</tr>)}</tbody></table></div>)}</>}
 </>}
 </>}
 {tab===4&&<form onSubmit={e=>{e.preventDefault();const fd=new FormData(e.currentTarget);e.currentTarget.reset();void work(async()=>{await call('policy',{password:fd.get('password'),settings:cfg});await reload();N('Đã lưu chính sách.')})}}>
 <h3>Thời hạn bảo vệ hồ sơ và ngưỡng cảnh báo</h3>
 <div className={styles.fields}>{[['days','Tuổi tối thiểu của hồ sơ (ngày)'],['grace','Thời gian chờ xóa (ngày)'],['dbMB','Hạn mức Database (MB)'],['storageMB','Hạn mức Storage (MB)']].map(([key,label])=><label key={key}>{label}<input type="number" required min={key.endsWith('MB')?0:1} max={key==='grace'?180:key==='days'?3650:100000000} value={cfg[key]??0} onChange={e=>C({...cfg,[key]:e.target.value===''?'':Number(e.target.value)})}/></label>)}</div>
 <p>Nhập 0 nếu chưa biết hạn mức. Cảnh báo hiển thị từ 75%, 85% và 90%. Hạn dùng nghiệp vụ do bệnh viện quy định. Thời gian chờ mới chỉ áp dụng với các đợt tiếp theo.</p>
 <label><input type="checkbox" checked={!!cfg.auto} onChange={e=>C({...cfg,auto:e.target.checked})}/> Gợi ý kỳ dọn thông báo đã đọc. Không tự động xóa.</label>
 <div className={styles.fields}><label>Mật khẩu quản trị<input type="password" required name="password" autoComplete="current-password"/></label></div>
 <button className={styles.primary}>Lưu chính sách</button></form>}
 {tab===5&&<><p>100 thao tác gần nhất</p><div className={styles.table}><table><thead><tr><th>Thời gian</th><th>Người thao tác</th><th>Nội dung</th><th>Kỳ</th><th>Mã đợt</th></tr></thead>
 <tbody>{meta.history.map((r:D)=><tr key={r.id}><td>{time(r.created)}</td><td>{r.name}</td><td>{acts[r.action]||r.action}</td><td>{r.info?.from?period(r.info):'—'}</td><td>{r.run_id?.slice(0,8)||'—'}</td></tr>)}</tbody></table></div></>}
 </fieldset>}
 </section>
}
