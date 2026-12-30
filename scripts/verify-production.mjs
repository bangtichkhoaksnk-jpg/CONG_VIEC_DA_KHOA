// Kiểm tra phía máy chủ cho đúng bản Production. Không tạo người dùng hoặc phiên đăng nhập.

import { supabaseAdmin, DEFAULT_SUPABASE_PROJECT_REF, effectiveSupabaseUrl } from '../lib/supabase.ts';
import { checkTable, failureCode, loginTables, workTables } from '../lib/readiness.ts';
const log = (name, result) => console.log('[KSNK-DB]',name,result);
async function verify() {
 let client;
 try {
  effectiveSupabaseUrl();
  client = supabaseAdmin();
 } catch { log('configuration','INVALID_URL_OR_KEY'); return; }
 if (!client) { log('configuration','NO_SERVER_KEY'); return; }
 log('target',DEFAULT_SUPABASE_PROJECT_REF);
 const upgraded = {
  nk_work_checklist:'id,thread,group_name,label,position,created_by,completed_by,completed_at',
  nk_daily_sheet_counts:'dept,source_id,sheet_id,tab,date_column,counts,captured_at',
  nk_management_editions:'id,parent,source,author,kind,stage,name,payload',
  nk_report_versions:'dept,rev,author,created_at,config',
  nk_cpu_hours:'bucket,elapsed_ms', nk_cpu_notice:'singleton,daily,rolling,manual',
  nk_cpu_reference:'singleton,provider_ms,recorded,in_hour'
 };
 const tests = Object.entries({...loginTables,...workTables,...upgraded});
 const results = await Promise.all(tests.map(async ([name,fields])=>{
  const result=await checkTable(client,name,fields);
  log(name,result);
  return result==='OK';
 }));
 // Inspect PostgREST metadata without invoking procedures or creating work.
 const key=(process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_KEY||process.env.SUPABASE_ADMIN_KEY||'').trim();
 const headers={apikey:key,Accept:'application/openapi+json'};
 if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key;
 const response=await fetch(effectiveSupabaseUrl()+'/rest/v1/',{headers,redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!response.ok){log('api_schema','HTTP_'+response.status);return false}
 const {paths}=await response.json();
 for(const name of ['nk_create_work_with_checklist','nk_work_checklist_action','nk_cpu_sample','nk_checklist_page_v1','cx_attempt']){
  const found=!!paths?.['/rpc/'+name]?.post;
  log(name,found?'OK':'NOT_LISTED');
  results.push(found);
 }
 const admin = await client.from('cx_people').select('admin').eq('unit','general')
   .eq('active',true).eq('admin',true).limit(1).abortSignal(AbortSignal.timeout(8000));
 const code = process.env.BOOTSTRAP_ADMIN_CODE||'';
 const valid = code.length>=12 && Buffer.byteLength(code)<=72;
 log('admin_setup',admin.error ? failureCode(admin.error,admin.status) :
   admin.data?.length || valid ? 'OK' : 'CHECK_INITIAL_SETUP');
 for (const bucket of ['connect-files','documents']) {
  const {data,error} = await client.storage.getBucket(bucket);
  results.push(!error && data?.public===false);
  log(bucket,error ? 'UNAVAILABLE' : data?.public===false ? 'OK' : 'CHECK_PRIVATE');
 }
 return results.every(Boolean) && !admin.error && Boolean(admin.data?.length || valid);
}
if (process.env.VERCEL_ENV==='production') {
 try {if(!await verify()){log('preflight','STOP');process.exitCode=1}} catch (e) {log('preflight',failureCode(e));process.exitCode=1}
}
