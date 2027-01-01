export const teamLabels=['Giám sát','Dụng cụ','Đồ vải','Vệ sinh môi trường']
export const ksnkName='Khoa Kiểm soát nhiễm khuẩn'
export type UnitNode={row_no:number;name:string;status:string;parentNo:number}
export function foldUnit(s:string){
 return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/[^a-z0-9]+/g,' ').trim()
}
export function isKsnk(name:string){
 return /^(khoa )?(ksnk|kiem soat nhiem khuan)( da khoa)?$/.test(foldUnit(name))
}
export function teamIndex(name:string){
 const v=foldUnit(name).replace(/^(khoa )?ksnk (nk ?115 )?/,'').replace(/^(to|bo phan) /,'').replace(/ ksnk$/,'')
 return [/^giam sat$/, /^(xu ly )?dung cu( cssd)?$|^cssd$/, /^(do vai|giat la|do vai giat la)$/, /^(vsmt|ve sinh moi truong)$/].findIndex(r=>r.test(v))
}
export function migrationPlan(rows:UnitNode[],parent:number,ids:number[]){
 const root=rows.find(r=>r.row_no===parent)
 if(!root||parent<=0||root.parentNo||!isKsnk(root.name))throw Error('Hãy chọn đúng Khoa Kiểm soát nhiễm khuẩn đang hoạt động.')
 if(ids.length!==4||new Set(ids).size!==4)throw Error('Cần chọn đúng 4 tổ khác nhau.')
 return ids.map(id=>{
  const row=rows.find(r=>r.row_no===id)
  if(!row||/^(khoa|phong) /.test(foldUnit(row.name))&&!/^khoa ksnk /.test(foldUnit(row.name))||id<=0||id===parent||isKsnk(row.name)||row.parentNo&&row.parentNo!==parent||rows.some(r=>r.parentNo===id))
   throw Error('Tổ không hợp lệ, đã có đơn vị con hoặc thuộc khoa khác. Hãy tải lại.')
  return row
 })
}
export function treeOrder<T extends UnitNode>(rows:T[]){
 const roots=rows.filter(r=>!r.parentNo||!rows.some(p=>p.row_no===r.parentNo))
 return roots.flatMap(p=>[p,...rows.filter(c=>c.parentNo===p.row_no)])
}
