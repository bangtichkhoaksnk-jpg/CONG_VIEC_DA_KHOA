const {PGlite}=require('@electric-sql/pglite'),fs=require('fs'),assert=require('assert/strict')
;(async()=>{
 const db=new PGlite()
 const ddl=fs.readFileSync('supabase/retention.sql','utf8').split('create or replace function public.nk_work_delete_v2')[0]
 const user='11111111-1111-4111-a111-111111111111'
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema storage;
 create table storage.objects(id uuid,name text,metadata jsonb,bucket_id text,version text);
 create table cx_people(id uuid,admin boolean,active boolean,unit text,pending_login boolean,name text default null);
 insert into cx_people values('${user}',true,true,'general',false);
 create table ksnk_legacy_rows(id bigint,sheet_name text,row_no integer,legacy_id text,data jsonb);
 create view nk_legacy_rows as select * from ksnk_legacy_rows;
 create table cx_threads(id uuid,source_row bigint,units text[],kind text,seq int);
 create table cx_messages(thread uuid,seq int,sent timestamptz,body text,files jsonb,sender uuid);
 create table ksnk_evidence(id uuid,module text,legacy_id text,storage_path text,file_name text,mime_type text,created_at timestamptz);
 create table nk_checklist_versions(id bigint);create table nk_work_checklist(id uuid,thread uuid,completed_at timestamptz);
 create table nk_work_events(thread uuid,handled_at timestamptz);
 create table nk_personal_work_notes(thread uuid);
 create table cx_work_people(source_id bigint);
 create table ksnk_alert_states(alert_key text,alert_date text,title text,read_at timestamptz,persistent boolean,approval_status text);
 create function nk_task_effective_completion(d jsonb) returns boolean language sql as $$ select true $$;
 insert into ksnk_alert_states values('a','2020-01-01','A',now(),false,null),('b','01/01/2020','B',null,false,null),('c','2020-01-02','C',now(),false,null);
 insert into ksnk_legacy_rows values(1,'DM_BOPHAN',1,'BP01','{"Tên bộ phận":"Khoa A"}'),(2,'DM_BOPHAN',2,'BP02','{"Tên bộ phận":"Tổ A","Khoa chủ quản":1}'),(3,'KE_HOACH_TUAN',1,'P1','{"Bộ phận":"Tổ A","Từ ngày":"2020-01-01","Đến ngày":"2020-01-01","Trạng thái":"HOÀN THÀNH"}');`)
 await db.exec(ddl)
 const call=async(op,p={})=>(await db.query('select nk_retention($1,$2,$3) x',[user,op,JSON.stringify(p)])).rows[0].x
 const filter={from:'2020-01-01',to:'2020-01-01',kinds:['alerts','weekly']},keys=['a:a'],sha='a'.repeat(64)
 const scan=await call('scan',{filter})
 assert.equal(scan.rows.length,3);assert.equal(scan.rows.filter(r=>!r.reason).length,2)
 assert.equal((await call('scan',{filter:{...filter,dept:'1'}})).rows.length,1)
 await assert.rejects(call('prepare',{filter,keys:['a:b']}))
 const {tokens}=await call('prepare',{filter,keys})
 const id=await call('archive',{filter,keys,tokens,sha});assert.equal((await call('overview')).runs.length,1)
 await call('queue',{id});await assert.rejects(call('purge',{id,sha}));await call('restore',{id})
 const id2=await call('trash',{filter,keys,tokens,sha})
 await db.exec("update nk_retention_runs set eligible_at=now()-interval '1 day';update ksnk_alert_states set title='changed' where alert_key='a'")
 await assert.rejects(call('purge',{id:id2,sha}))
 await db.exec("update ksnk_alert_states set title='A' where alert_key='a'")
 assert.equal((await call('purge',{id:id2,sha})).purged,1)
 assert.equal((await db.query('select * from ksnk_alert_states')).rows.length,2)
 console.log('PASS date boundaries, team scope, protection, dedup, queue, restore, change detection, purge')
 await db.close()
})().catch(e=>{console.log(e.message,e.where,e.position);process.exit(1)})
