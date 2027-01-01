'use client'
import {useState} from 'react'
type Unit={id:number;name:string;parent:number}
export function StaffUnit({units=[],options,value,change}:{units?:Unit[];options:string[];value:string;change:(s:string)=>void}){
 const selected=units.find(r=>r.name===value)
 const root=units.find(r=>r.id===selected?.parent)||selected
 const choices=options.filter(s=>!units.some(r=>r.name===s&&units.some(p=>p.id===r.parent&&options.includes(p.name))))
 const children=units.filter(r=>r.parent===root?.id&&options.includes(r.name))
 return <>
 <label>Khoa/phòng<select required value={root?.name||value||''} onChange={e=>change(e.target.value)}>
 <option value="">Chọn khoa/phòng</option>{choices.map(s=><option key={s}>{s}</option>)}</select></label>
 {!!children.length&&root&&<label>Tổ/bộ phận<select value={value} onChange={e=>change(e.target.value)}>
 <option value={root.name}>Trực thuộc khoa/phòng</option>{children.map(r=><option key={r.id}>{r.name}</option>)}</select></label>}
 </>
}
type Result={department:string;tasks:number;done:number;late:number;checks:number;errors:number;plans:number}
const keys=['tasks','done','late','checks','errors','plans'] as const
export function UnitReport({units=[],from,to}:{units?:Unit[];from:string;to:string}){
 const roots=units.filter(r=>!r.parent&&units.some(c=>c.parent===r.id))
 const [name,setName]=useState('')
 const [rows,setRows]=useState<Result[]>([])
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 if(!roots.length)return null
 const department=roots.find(r=>r.name===name)?.name||roots[0].name
 async function run(){
  setBusy(true);setRows([]);setError('')
  try{
   const q=new URLSearchParams({module:'reports',unitSummary:'1',department,from:from||'',to:to||''})
   const res=await fetch('/api/modules?'+q,{cache:'no-store'})
   const data=await res.json()
   if(!res.ok||!data.ok)throw Error(data.error||'Không đọc được báo cáo toàn khoa.')
   setRows(data.rows)
  }catch(e){setError(e instanceof Error?e.message:'Không tải được số liệu.')}finally{setBusy(false)}
 }
 return <details className="panel-card" style={{padding:14,marginBottom:10}}>
 <summary style={{cursor:'pointer',fontWeight:700}}>Tổng hợp khoa và các tổ trực thuộc</summary>
 <p>Tính theo đơn vị ghi trên từng bản ghi trong kỳ {from} – {to}. Bao gồm cả nhân sự trực thuộc khoa, không lọc theo cá nhân.</p>
 <select aria-label="Khoa tổng hợp" value={department} disabled={busy} onChange={e=>{setName(e.target.value);setRows([]);setError('')}}>{roots.map(r=><option key={r.id}>{r.name}</option>)}</select>
 <button type="button" className="add-btn" disabled={busy} onClick={run}>{busy?'Đang tổng hợp…':'Xem toàn khoa'}</button>
 {error&&<p role="alert">{error}</p>}
 {!!rows.length&&<div className="table-wrap"><table><thead><tr>{['Đơn vị','Giao việc','Hoàn thành','Quá hạn','Phiếu giám sát','Vi phạm','Kế hoạch'].map(s=><th key={s}>{s}</th>)}</tr></thead>
 <tbody>{rows.map(r=><tr key={r.department}><td>{r.department}</td>{keys.map(k=><td key={k}>{r[k]}</td>)}</tr>)}</tbody>
 <tfoot><tr><th>Toàn khoa</th>{keys.map(k=><th key={k}>{rows.reduce((sum,r)=>sum+r[k],0)}</th>)}</tr></tfoot></table></div>}
 </details>
}
