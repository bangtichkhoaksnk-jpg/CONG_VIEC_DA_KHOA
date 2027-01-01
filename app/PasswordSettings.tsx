'use client';

import {activeDepartment,hospitalDepartment} from '../lib/department-catalog';
import {FormEvent,useEffect,useState} from 'react';

import {foldUnit,isKsnk,ksnkName,teamIndex,teamLabels,treeOrder} from '../lib/unit-tree';
type DepartmentRow={parentNo:number;legacy_id?:string;row_no:number;name:string;status:string;referenceCount:number;previousName?:string};
type GeneralSettings={unitName:string;softwareName:string;logoUrl:string};

function SettingsMessage({message,error=false}:{message:string;error?:boolean}){return message?<p className={error?'settings-message error':'settings-message'} role="status">{message}</p>:null;}

export function GeneralSettings(){
 const[form,setForm]=useState<GeneralSettings>({unitName:'CT BỆNH VIỆN 115',softwareName:'QUẢN LÝ CÔNG VIỆC BỆNH VIỆN',logoUrl:''});
 const[logoFile,setLogoFile]=useState<File|null>(null);const[busy,setBusy]=useState(false);const[message,setMessage]=useState('');const[error,setError]=useState(false);
  useEffect(()=>{const load=async()=>{try{const[generalResponse,logoResponse]=await Promise.all([fetch('/api/settings/general',{cache:'no-store'}),fetch('/api/settings/logo',{cache:'no-store'})]);const result=await generalResponse.json();const logo=await logoResponse.json();if(!generalResponse.ok||!result.ok)throw new Error(result.error||'Không đọc được cài đặt');setForm({unitName:result.unitName,softwareName:result.softwareName,logoUrl:logo.ok?logo.logoUrl||'':''});}catch(reason){setError(true);setMessage(reason instanceof Error?reason.message:'Không đọc được cài đặt hệ thống');}};void load();},[]);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setBusy(true);setMessage('');setError(false);
  try{const{logoUrl:_,...settings}=form;const response=await fetch('/api/settings/general',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(settings)});const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Không lưu được cài đặt');let nextLogo=form.logoUrl;if(logoFile){const logoForm=new FormData();logoForm.append('file',logoFile);const logoResponse=await fetch('/api/settings/logo',{method:'POST',body:logoForm});const logoResult=await logoResponse.json();if(!logoResponse.ok||!logoResult.ok)throw new Error(logoResult.error||'Không lưu được logo hệ thống');nextLogo=logoResult.logoUrl||'';setLogoFile(null);}setForm({unitName:result.unitName,softwareName:result.softwareName,logoUrl:nextLogo});window.dispatchEvent(new Event('ksnk-general-settings-updated'));setMessage('Đã lưu tên hiển thị và logo.');}
  catch(reason){setError(true);setMessage(reason instanceof Error?reason.message:'Không kết nối được máy chủ');}finally{setBusy(false);}
 }
 return <section className="settings-section"><div className="settings-section-heading"><div><h4>TÊN HIỂN THỊ VÀ LOGO</h4><p className="settings-note">Tên và logo dùng chung cho toàn hệ thống. Quản lý nguồn dữ liệu tại mục Đường link báo cáo.</p></div></div><form onSubmit={submit}><div className="settings-grid"><label>Tên đơn vị<input value={form.unitName} onChange={event=>setForm(previous=>({...previous,unitName:event.target.value}))} maxLength={160} required/></label><label>Tên hệ thống phần mềm<input value={form.softwareName} onChange={event=>setForm(previous=>({...previous,softwareName:event.target.value}))} maxLength={160} required/></label><label className="wide">Logo hệ thống<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event=>setLogoFile(event.target.files?.[0]||null)} disabled={busy}/>{form.logoUrl&&<img className="settings-logo-preview" src={form.logoUrl} alt="Logo hiện tại"/>}<small className="settings-note">JPG, PNG hoặc WEBP, tối đa 4 MB.</small></label></div><SettingsMessage message={message} error={error}/><button className="back-btn" disabled={busy}>{busy?'ĐANG LƯU...':'LƯU CÀI ĐẶT'}</button></form></section>;
}

function KsnkTransfer({rows,busy,save}:{rows:DepartmentRow[];busy:boolean;save:(action:string,body:Record<string,unknown>)=>Promise<void>}){
 const roots=rows.filter(r=>r.row_no>0&&!r.parentNo&&isKsnk(r.name))
 const [root,setRoot]=useState(0)
 const parent=roots.find(r=>r.row_no===root)||(roots.length===1?roots[0]:undefined)
 const options=rows.filter(r=>r.row_no>0&&!isKsnk(r.name)&&(!/^(khoa|phong) /.test(foldUnit(r.name))||/^khoa ksnk /.test(foldUnit(r.name)))&&(!r.parentNo||r.parentNo===parent?.row_no)&&!rows.some(c=>c.parentNo===r.row_no))
 const [choices,setChoices]=useState<Record<number,number>>({})
 const teams=teamLabels.map((_,i)=>{
  const matches=options.filter(r=>teamIndex(r.name)===i)
  return options.find(r=>r.row_no===(choices[i]??(matches.length===1?matches[0].row_no:0)))
 })
 const complete=parent&&teams.every(t=>t&&t.parentNo===parent.row_no)&&new Set(teams).size===4
 if(complete)return <p role="status">✓ {parent?.name} đã có đủ 4 tổ trực thuộc.</p>
 return <details style={{padding:16,background:'#eff6ff',borderRadius:12,marginBlock:12}}>
  <summary style={{cursor:'pointer',fontWeight:700,color:'#13396a'}}>Chuyển 4 tổ cũ vào khoa KSNK</summary>
  <p>Giữ mã và dữ liệu của từng tổ. Kiểm tra kỹ tên và số nhân viên trước khi chuyển. Quyền tài khoản được giữ nguyên.</p>
  {!roots.length?<p>Thêm “{ksnkName}” ở cấp khoa trước. Với đơn vị chưa có mã, chọn “Cấp mã báo cáo” trong bảng.</p>:<>
  <label>Khoa chủ quản <select value={parent?.row_no||0} onChange={e=>{setRoot(+e.target.value);setChoices({})}}>
   <option value={0}>Chọn khoa</option>{roots.map(r=><option key={r.row_no} value={r.row_no}>{r.name} · {r.legacy_id}</option>)}
  </select></label>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,245px),1fr))',gap:12,marginBlock:14}}>
  {teamLabels.map((label,i)=><label key={label}>{label}
   <select style={{display:'block',width:'100%',padding:8}} value={teams[i]?.row_no||0} onChange={e=>setChoices({...choices,[i]:+e.target.value})}>
    <option value={0}>Chọn tổ cũ</option>{options.map(t=><option key={t.row_no} value={t.row_no} disabled={teams.some((other,j)=>j!==i&&other===t)}>{t.name} · {t.legacy_id} · {t.referenceCount} NV</option>)}
   </select>
  </label>)}</div>
  <button type="button" className="add-btn" disabled={busy||!parent||teams.includes(undefined)||new Set(teams).size!==4} onClick={()=>{
   if(parent&&window.confirm('Chuyển vào '+parent.name+'?\\n'+teams.map(t=>t?.name).join('\\n')))void save('attachKsnk',{parent,teams})
  }}>Chuyển 4 tổ</button></>}
 </details>
}

export function DepartmentSettings(){
 const [parentNo,setParentNo]=useState(0)
 const [adding,setAdding]=useState(false)
 const [archive,setArchive]=useState(false),[editable,setEditable]=useState(false);
 const[rows,setRows]=useState<DepartmentRow[]>([]);const[loading,setLoading]=useState(true);const[busy,setBusy]=useState(false);const[name,setName]=useState('');const[editing,setEditing]=useState<number|null>(null);const[editName,setEditName]=useState('');const[message,setMessage]=useState('');const[error,setError]=useState(false);
 async function load(){
  setLoading(true);
  try{const response=await fetch('/api/settings/departments',{cache:'no-store'});const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Không đọc được danh sách bộ phận');const catalog=(result.catalog?.length?result.catalog:(result.departments||[]).map((department:string,index:number)=>({row_no:-(index+1),name:department,status:'Hoạt động',referenceCount:result.referenceCounts?.[department]||0})));setRows(catalog);setEditable(result.editable===true);setError(false);}
  catch(reason){setError(true);setMessage(reason instanceof Error?reason.message:'Không đọc được danh sách bộ phận');}finally{setLoading(false);}
 }
 useEffect(()=>{void load();},[]);
 async function mutate(action:string,body:Record<string,unknown>){
  setBusy(true);setMessage('');setError(false);
  try{const response=await fetch('/api/settings/departments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})});const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Không lưu được bộ phận');setMessage(result.message||'Đã cập nhật danh mục bộ phận.');setEditing(null);setName('');setEditName('');setQuery('');if(action==='add'){setArchive(false);setParentNo(0);setAdding(false)}await load();}
  catch(reason){setError(true);setMessage(reason instanceof Error?reason.message:'Không kết nối được máy chủ');}finally{setBusy(false);}
 }
 async function add(event:FormEvent<HTMLFormElement>){event.preventDefault();if(name.trim())await mutate('add',{name:name.trim(),parentNo});}
 function beginEdit(row:DepartmentRow){setEditing(row.row_no);setEditName(row.name);setMessage('');setError(false);}
 const active=rows.filter(row=>hospitalDepartment(row.name)&&activeDepartment(row.status));
 const historical=rows.filter(row=>!hospitalDepartment(row.name)||!activeDepartment(row.status));
 const [query,setQuery]=useState('')
 const fold=(v:string)=>v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').trim()
 const visible=treeOrder(archive?historical:active).filter(r=>fold([r.legacy_id,r.name,r.previousName,rows.find(p=>p.row_no===r.parentNo)?.name].join(' ')).includes(fold(query)))
 const switchList=(old:boolean)=>{setArchive(old);setQuery('');setEditing(null)}

 return <section className="settings-section department-settings"><div className="dept-header"><div><small>QUẢN TRỊ · DANH MỤC</small><h1>Danh mục khoa/phòng</h1>
 <p>Danh sách sử dụng gồm các khoa, phòng và bộ phận đang hoạt động. Tra cứu tên trước đây trong danh mục cũ.</p></div>
 {editable&&<details className="dept-add" open={adding} onToggle={e=>setAdding(e.currentTarget.open)}><summary>+ Thêm khoa/phòng hoặc tổ</summary>
 <form className="department-add-form" onSubmit={add}><label>Đơn vị trực thuộc<select value={parentNo} onChange={e=>setParentNo(+e.target.value)}><option value={0}>Bệnh viện</option>{active.filter(r=>!r.parentNo&&r.row_no>0).map(r=><option key={r.row_no} value={r.row_no}>{r.name}</option>)}</select></label><label>{parentNo?'Tên tổ mới':'Tên khoa/phòng mới'}<input value={name} onChange={event=>setName(event.target.value)} placeholder="Ví dụ Khoa Cấp cứu, Phòng Điều dưỡng" maxLength={120} required/></label>
 <button type="submit" className="add-btn" disabled={busy||!name.trim()}>{parentNo?'Lưu tổ':'Lưu khoa/phòng'}</button></form></details>}</div>
 {editable&&!loading&&!archive&&<KsnkTransfer rows={active} busy={busy} save={mutate}/>}
 <div className="dept-tools">
 <div role="group" aria-label="Danh mục khoa/phòng"><button disabled={editing!==null||busy} aria-pressed={!archive} onClick={()=>switchList(false)}>Đang sử dụng ({active.filter(r=>!r.parentNo).length} khoa/phòng · {active.filter(r=>r.parentNo).length} tổ)</button>
 <button disabled={editing!==null||busy} aria-pressed={archive} onClick={()=>switchList(true)}>Danh mục cũ ({historical.length})</button></div>
 <input aria-label="Tìm khoa/phòng" disabled={editing!==null} type="search" placeholder="Tìm mã, tên hoặc tên cũ…" value={query} onChange={e=>setQuery(e.target.value)}/></div>
 <SettingsMessage message={message} error={error}/>{loading?<p>Đang tải danh mục bộ phận...</p>:<div className="table-wrap department-settings-table"><table><thead><tr><th>Mã khoa/phòng</th><th>Khoa/phòng và tổ trực thuộc</th><th>Trạng thái</th><th>Nhân sự trực tiếp</th><th>Thao tác</th></tr></thead><tbody>{visible.length?visible.map(row=><tr key={row.row_no}><td><strong>{row.legacy_id||'—'}</strong></td><td>{editing===row.row_no?<input className="department-edit-input" value={editName} onChange={event=>setEditName(event.target.value)} maxLength={120}/>:<div style={{paddingLeft:row.parentNo?18:0}}><b>{row.parentNo?'↳ ':''}{row.name}</b><small style={{display:'block',color:'#436081'}}>{row.parentNo?'Thuộc '+(rows.find(p=>p.row_no===row.parentNo)?.name||'khoa đã lưu'):active.filter(c=>c.parentNo===row.row_no).length+' tổ'}</small></div>}{row.previousName&&<small className="department-previous-name">Tên trước: {row.previousName}</small>}</td><td><span className={row.status==='Hoạt động'?'department-active':'department-inactive'}>{archive&&activeDepartment(row.status)?'Ngoài danh sách chọn':row.status}</span></td><td>{row.referenceCount||0}</td><td className="actions-cell">{editable&&activeDepartment(row.status)&&editing===row.row_no?<><button type="button" className="edit-btn" disabled={busy} onClick={()=>mutate('edit',{oldName:row.name,newName:editName.trim()})}>LƯU TÊN</button><button type="button" className="filter-reset" onClick={()=>setEditing(null)}>HỦY</button></>:editable&&activeDepartment(row.status)?<>{!row.parentNo&&row.row_no>0&&<button type="button" className="edit-btn" disabled={busy||editing!==null} onClick={()=>{setParentNo(row.row_no);setName('');setAdding(true);document.querySelector('.dept-header')?.scrollIntoView({block:'center'})}}>+ Thêm tổ</button>}<button type="button" className="edit-btn" disabled={busy||editing!==null} onClick={()=>beginEdit(row)}>SỬA TÊN</button>{!archive&&row.legacy_id&&!busy&&editing===null&&<a className="edit-btn" aria-label={'Báo cáo · '+row.name} href={'/benh-vien/bo-phan?report='+encodeURIComponent(row.legacy_id)}>Báo cáo</a>}{!archive&&!row.legacy_id&&<button type="button" disabled={busy||editing!==null} onClick={()=>mutate('registerReport',{name:row.name})}>Cấp mã báo cáo</button>}<button type="button" className="danger" disabled={busy||editing!==null} onClick={()=>{if(window.confirm(`Ngừng sử dụng khoa/phòng "${row.name}" khỏi danh sách lựa chọn?`))void mutate('pause',{name:row.name});}}>Ngừng sử dụng</button></>:editable?<button type="button" disabled={busy} onClick={()=>mutate('add',{name:row.name})}>Kích hoạt lại</button>:<span className="muted">Đã lưu lịch sử</span>}</td></tr>):<tr><td colSpan={5} className="empty-cell">{query?'Không tìm thấy bộ phận phù hợp.':'Chưa có bộ phận trong nhóm này.'}</td></tr>}</tbody></table></div>}</section>;
}

export default function PasswordSettings(){
 const[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[done,setDone]=useState(false);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();const form=event.currentTarget;setBusy(true);setMessage('');
  const fields=new FormData(form);
  try{const response=await fetch('/api/settings/password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(fields))});const result=await response.json();if(!response.ok)throw new Error(result.error||'Không đổi được mật khẩu');form.reset();setDone(true);setMessage('Đã đổi mật khẩu. Các phiên đăng nhập cũ đã hết hiệu lực. Vui lòng đăng nhập bằng mật khẩu mới.');}
  catch(reason){setMessage(reason instanceof Error?reason.message:'Không kết nối được máy chủ');}finally{setBusy(false);}
 }
 return <div className="settings-stack"><section className="settings-section"><h4>ĐỔI MẬT KHẨU QUẢN TRỊ</h4><p className="settings-note">Mật khẩu mới áp dụng ngay, không cần triển khai lại Vercel.</p><form onSubmit={submit}><div className="settings-grid"><label>Mật khẩu hiện tại<input name="currentPassword" type="password" autoComplete="current-password" required disabled={busy||done}/></label><label>Mật khẩu mới<input name="newPassword" type="password" autoComplete="new-password" minLength={12} required disabled={busy||done}/></label><label>Xác nhận mật khẩu mới<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} required disabled={busy||done}/></label></div><p role="status">{message}</p>{done?<a href="/">ĐĂNG NHẬP LẠI</a>:<button className="back-btn" disabled={busy}>{busy?'ĐANG LƯU...':'LƯU MẬT KHẨU MỚI'}</button>}</form></section></div>;
}
