import {PGlite} from '@electric-sql/pglite'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite({extensions:{pgcrypto}})
const sql=readFileSync('supabase/BENH_VIEN_CAI_MOI.sql','utf8')
try{
 await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]); create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$ select null::uuid $$;create publication supabase_realtime;')
 await db.exec(sql)
 await db.exec('set role service_role')
 for(const t of ['nk_legacy_rows','cx_people','nk_report_versions','nk_work_checklist','nk_management_editions','nk_resources','nk_cpu_hours'])await db.query('select * from '+t+' limit 0')
 for(const [i,name] of ['Khoa Cấp cứu','Phòng Điều dưỡng','KSNK'].entries())await db.query("insert into nk_legacy_rows(sheet_name,row_no,legacy_id,data) values('DM_BOPHAN',$1,$2,$3)",[i+1,'BP'+i,JSON.stringify({'Tên bộ phận':name})])
 assert.equal((await db.query("select count(*)::int as n from nk_legacy_rows where sheet_name='DM_BOPHAN'")).rows[0].n,3)
 for(const status of ['Tạm ngừng','Hoạt động']){
  await db.query("insert into nk_legacy_rows(sheet_name,row_no,legacy_id,data) values('DM_BOPHAN',1,'BP0',$1) on conflict(sheet_name,row_no) do update set data=excluded.data",[JSON.stringify({'Tên bộ phận':'Khoa Cấp cứu','Trạng thái':status})])
  assert.equal((await db.query("select data->>'Trạng thái' as status from nk_legacy_rows where sheet_name='DM_BOPHAN' and legacy_id='BP0'")).rows[0].status,status)
 }
 await db.exec('reset role')
 await assert.rejects(db.exec(sql),/đã có hệ thống/)
 console.log('PASS hospital install, 3 departments, repeat guard')
}catch(e){console.error(e.message,e.position,e.where,sql.slice(Number(e.position)-60,Number(e.position)+80));process.exitCode=1}finally{await db.close()}
