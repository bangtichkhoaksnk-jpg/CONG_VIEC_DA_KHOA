'use client'
import {useEffect,useRef,useState} from 'react'
import {useWorkFeed} from './WorkBoard'
type Row=Record<string,unknown>
type Data={rows:Row[],fields:string[],labels:string[]}
type Card={source:string;by:number;kind:string;color:string;wide:boolean;height:number;measure:number}
const names:Record<string,string>={overview:'Tổng hợp',tasks:'Công việc',done:'Hoàn thành',late:'Quá hạn',plans:'Kế hoạch',checks:'Giám sát',violations:'Vi phạm',issues:'Tồn tại',kpi:'KPI nhân sự'}
const kinds=['Cột','Đường','Tròn','Donut','Radar','Heatmap','Gauge','Kết hợp']
const initial:Card={source:'overview',by:0,measure:1,kind:'Cột',color:'#1762ce',wide:false,height:290}
function group(rows:Row[],field:string,value:string){
 const groups=new Map<string,number>()
 for(const row of rows){
  const k=String(row[field]||'Chưa ghi')
  const n=value?Number(row[value]):1
  if(Number.isFinite(n))groups.set(k,(groups.get(k)||0)+n)
 }
 return groups
}
function Chart({config,data,previous,preview}:{config:Card;data:Data;previous?:Row[];preview:boolean}){
 const ref=useRef<HTMLDivElement>(null)
 const [detail,pick]=useState('')
 const {by,kind,color,measure}=config
 const field=data.fields[by],value=measure?data.fields[measure]:''
 const current=group(data.rows,field,value),last=group(previous||[],field,value)
 const keys=[...new Set([...current.keys(),...last.keys()])]
 const labels=keys.slice(0,12),values=labels.map(k=>current.get(k)||0),old=labels.map(k=>last.get(k)||0)
 const max=Math.max(1,...values,...old)
 const palette=[color,'#14a5a0','#e19025','#7050bb','#df6271','#163e69']
 const pie=['Tròn','Donut'].includes(kind)
 const series=(type:string,points:number[],name:string)=>({name,type,data:points,smooth:true})
 const compare=!!previous&&['Cột','Đường','Kết hợp'].includes(kind)
 const options={color:palette,tooltip:{renderMode:'richText'},grid:{bottom:65,left:52,right:30,top:36},
 ...(pie?{series:[{type:'pie',radius:kind==='Tròn'?'60%':['37%','63%'],label:{width:85,overflow:'truncate'},data:labels.map((name,i)=>({name,value:values[i]}))}]}:
 kind==='Gauge'?{series:[{type:'gauge',radius:'76%',max,axisLine:{lineStyle:{color:[[1,color]]}},detail:{fontSize:18},data:[{value:values[0],name:labels[0]}]}]}:
 kind==='Radar'?{radar:{radius:'58%',indicator:labels.map(name=>({name,max}))},series:[{type:'radar',data:[{name:'Kỳ này',value:values}]}]}:
 kind==='Heatmap'?{xAxis:{type:'category',data:labels,axisLabel:{rotate:25}},yAxis:{type:'category',data:['Kỳ này']},visualMap:{show:false,min:0,max,inRange:{color:['#e2eefb',color]}},series:[{type:'heatmap',label:{show:true},data:values.map((v,i)=>[i,0,v])}]}:
 {legend:{show:compare||kind==='Kết hợp'},xAxis:{type:'category',data:labels,axisLabel:{rotate:25,width:85,overflow:'truncate'}},yAxis:{type:'value'},series:[series(kind==='Đường'?'line':'bar',values,'Kỳ này'),...(compare?[series(kind==='Cột'?'bar':'line',old,'Kỳ trước')]:kind==='Kết hợp'?[series('line',values.map(()=>values.reduce((a,b)=>a+b,0)/values.length),'Trung bình hiển thị')]:[])]})}
 const json=JSON.stringify(options)
 useEffect(()=>{
  const el=ref.current
  if(!el)return
  let stop=false,cleanup=()=>{}
  void import('echarts').then(lib=>{
   if(stop)return
   const chart=lib.init(el,undefined,{renderer:'svg'})
   chart.setOption(JSON.parse(json))
   chart.on('click',p=>pick(String(p.name||'')))
   const observer=new ResizeObserver(()=>chart.resize())
   observer.observe(el)
   cleanup=()=>{observer.disconnect();chart.dispose()}
  })
  return ()=>{stop=true;cleanup()}
 },[json])
 return <><h3>{names[config.source]} · {measure?data.labels[measure]:'Số lượt'} theo {data.labels[by]}</h3>
 {!keys.length?<p>Không có dữ liệu trong kỳ.</p>:kind==='Radar'&&keys.length<3?<p>Radar cần từ 3 nhóm.</p>:<div ref={ref} style={{height:config.height}}/>}
 {kind==='Gauge'&&<small>Nhóm đầu tiên · thang đo theo giá trị lớn nhất.</small>}
 {keys.length>12&&<small>Biểu đồ hiển thị 12 nhóm đầu. Xem toàn bộ bên dưới.</small>}
 <details open={preview||!!detail}><summary>Số liệu và chi tiết</summary>
 {keys.map(k=><button key={k} onClick={()=>pick(k===detail?'':k)}>{k} · {current.get(k)||0}{previous?' / '+(last.get(k)||0):''}</button>)}
 {detail&&data.rows.filter(r=>String(r[field]||'Chưa ghi')===detail).map((row,i)=><p key={i}>{data.fields.map(k=>String(row[k]??'')).join(' · ')}</p>)}</details></>
}
export default function Studio({sources,period,canExport,scope,query}:{sources:Record<string,Data>;period:string;canExport:boolean;scope:string;query:string}){
 const {who}=useWorkFeed()
 const key='ksnk.report.v1.'+(who||'sample')
 const [cards,set]=useState<Card[]>([initial,{...initial,source:'tasks',by:3,measure:0,kind:'Donut'}])
 const [open,show]=useState(false),[preview,view]=useState(false),[notice,say]=useState(''),[prior,compare]=useState<Record<string,Row[]>>(),[busy,lock]=useState(false)
 const [priorPeriod,setPeriod]=useState('')
 const drag=useRef(0)
 const update=(i:number,patch:Partial<Card>)=>set(cards.map((c,j)=>i===j?{...c,...patch}:c))
 const move=(i:number,j:number)=>{const copy=cards.slice();copy.splice(j,0,...copy.splice(i,1));set(copy)}
 async function before(){
  if(!who){compare(Object.fromEntries(Object.entries(sources).map(([id,s])=>[id,s.rows.slice(0,-1)])));setPeriod('Kỳ mẫu trước');return}
  const q=new URLSearchParams(query),to=Date.parse(q.get('to')||''),from=Date.parse(q.get('from')||'')
  if(!(to>=from))throw Error('Chọn khoảng ngày để so sánh.')
  q.set('from',new Date(2*from-to-86400000).toISOString().slice(0,10));q.set('to',new Date(from-86400000).toISOString().slice(0,10))
  const res=await fetch('/api/modules?'+q,{cache:'no-store'}),v=await res.json()
  if(!res.ok||!v.ok||canExport&&!v.canExport)throw Error('Không lấy được kỳ đối chiếu với quyền hiện tại.')
  compare({...v,overview:v.rows,kpi:v.kpiReport?.rows,done:v.tasks?.filter((r:Row)=>r.reportDone),late:v.tasks?.filter((r:Row)=>r.reportOverdue)})
  setPeriod(q.get('from')+' – '+q.get('to'))
 }
 async function run(fn:()=>Promise<void>){lock(true);say('');try{await fn()}catch(e){say(String(e))}finally{lock(false)}}
 async function save(type:string){
  if(!canExport)return
  const rows=cards.flatMap(c=>{
   const d=sources[c.source],f=d.fields[c.by],m=c.measure?d.fields[c.measure]:''
   const now=group(d.rows,f,m),past=group(prior?.[c.source]||[],f,m)
   return [...new Set([...now.keys(),...past.keys()])].map(k=>[names[c.source],d.labels[c.by],k,c.measure?d.labels[c.measure]:'Số lượt',now.get(k)||0,...(prior?[past.get(k)||0]:[])])
  })
  const lines=[['KSNK Ngoại khoa 115',scope,period],['Nguồn','Phân theo','Nhóm','Chỉ số','Kỳ này',...(prior?[priorPeriod]:[])],...rows]
  let blob:Blob
  if(type==='xlsx'){
   const {Workbook}=await import('exceljs'),book=new Workbook(),page=book.addWorksheet('KSNK')
   page.addRows(lines);page.columns.forEach(c=>c.width=30);page.getRow(2).font={bold:true,color:{argb:'FF13478A'}}
   blob=new Blob([await book.xlsx.writeBuffer()])
  }else{
   const {Document,Paragraph,Packer}=await import('docx')
   blob=await Packer.toBlob(new Document({sections:[{children:lines.map(r=>new Paragraph(r.join('   |   ')))}]}))
  }
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='Bao-cao-KSNK.'+type;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
 }
 return <section className={'panel-card nk-studio'+(preview?' preview':'')}>
 <button onClick={()=>show(!open)} aria-expanded={open}>Báo cáo tùy chỉnh · {open?'Thu gọn':'Mở trình thiết kế'}</button>
 {open&&<><h2>{scope} · {period}</h2>
 <div className="nk-tools">
 <button disabled={cards.length>=8} onClick={()=>set([...cards,initial])}>+ Biểu đồ</button>
 <button onClick={()=>run(async()=>{localStorage.setItem(key,JSON.stringify(cards));say('Đã lưu bố cục trên thiết bị này.')})}>Lưu mẫu</button>
 <button onClick={()=>run(async()=>{const list:Card[]=JSON.parse(localStorage.getItem(key)||'[]');if(!list.length||!list.every(c=>Object.hasOwn(sources,c.source)&&kinds.includes(c.kind)&&sources[c.source].fields[c.by]&&/^#[0-9a-f]{6}$/i.test(c.color)))throw Error('Chưa có mẫu hợp lệ.');set(list)})}>Dùng mẫu</button>
 <button disabled={busy} onClick={()=>prior?compare(undefined):run(before)}>{prior?'Bỏ đối chiếu':'So kỳ liền trước'}</button>
 <button onClick={()=>view(!preview)}>{preview?'Chỉnh sửa':'Xem trước'}</button>
 {canExport&&preview&&<><button onClick={()=>window.print()}>In / PDF</button>{['xlsx','docx'].map(t=><button key={t} disabled={busy} onClick={()=>run(()=>save(t))}>{t==='xlsx'?'Excel':'Word'}</button>)}</>}
 </div>{prior&&<p>Kỳ này / kỳ trước ({priorPeriod}) · Hai kỳ có cùng số ngày.</p>}<p role="status">{busy?'Đang xử lý…':notice}</p>
 <div className="nk-grid">{cards.map((c,i)=>{
 const d=sources[c.source]
 return <article key={i} style={{gridColumn:c.wide?'1/-1':undefined}} onDragOver={e=>e.preventDefault()} onDrop={()=>move(drag.current,i)}>
 {!preview&&<div><button draggable onDragStart={()=>drag.current=i} onClick={()=>move(i,i?i-1:cards.length-1)}>↕ Di chuyển</button>
 <select aria-label="Nguồn" value={c.source} onChange={e=>update(i,{source:e.target.value,by:0,measure:0})}>{Object.keys(sources).map(k=><option key={k} value={k}>{names[k]}</option>)}</select>
 <select aria-label="Phân nhóm" value={c.by} onChange={e=>update(i,{by:+e.target.value})}>{d.labels.map((l,j)=><option key={l} value={j}>{l}</option>)}</select>
 <select aria-label="Chỉ số" value={c.measure} onChange={e=>update(i,{measure:+e.target.value})}><option value={0}>Số lượt</option>{d.labels.map((l,j)=>(c.source==='overview'&&j>0||c.source==='kpi'&&j===2)&&<option key={l} value={j}>Tổng {l}</option>)}</select>
 <select aria-label="Biểu đồ" value={c.kind} onChange={e=>update(i,{kind:e.target.value})}>{kinds.map(k=><option key={k}>{k}</option>)}</select>
 <input aria-label="Màu" type="color" value={c.color} onChange={e=>update(i,{color:e.target.value})}/>
 <input aria-label="Chiều cao" type="range" min="240" max="600" value={c.height} onChange={e=>update(i,{height:+e.target.value})}/>
 <button onClick={()=>update(i,{wide:!c.wide})}>{c.wide?'Nửa trang':'Cả hàng'}</button>
 <button disabled={cards.length===1} onClick={()=>set(cards.filter((_,j)=>i!==j))}>Gỡ</button></div>}
 <Chart key={c.source+c.by+c.kind+i} config={c} data={d} previous={prior?.[c.source]} preview={preview}/>
 </article>})}</div></>}</section>
}
