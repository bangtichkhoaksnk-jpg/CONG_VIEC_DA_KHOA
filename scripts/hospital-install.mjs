// Build an atomic installer for an empty hospital database only.
import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
const source=['CAI_DAT.sql','preview_ngoai.sql','resource_workspace.sql',...readdirSync('supabase').filter(f=>/^202612.*\.sql$/.test(f)).sort()]
let sql='-- Chỉ cài mới trên vnamuqbuwfkeilnlopry trống. Không chạy trên dự án đã có dữ liệu.\nbegin;\n'
for(const f of source){
 let s=readFileSync('supabase/'+f,'utf8')
 if(f==='20261220_dynamic_reports.sql'){
  // Fresh databases have no old report templates or fixed department IDs.
  s=s.slice(s.indexOf('create table public.nk_report_versions'),s.indexOf('do $$'))
  if(!s.includes('grant select,insert'))throw Error('Kiểm tra lại cấu trúc báo cáo')
 }
 sql+='\n-- '+f+'\n'+s.replace(/^(begin|commit);[ \t]*$/gmi,'')+'\n'
}
writeFileSync('supabase/BENH_VIEN_CAI_MOI.sql',sql+'\ncommit;\n')
