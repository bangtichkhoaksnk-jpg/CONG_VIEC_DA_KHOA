create table public.nk_retention_runs(
 id uuid primary key default gen_random_uuid(), actor uuid not null, created timestamptz default now() not null,
 state text not null check(state in ('archive','trash','restored','purged','removing')),
 selection jsonb not null, items jsonb not null, report jsonb, count_items int not null, bytes bigint not null, eligible_at timestamptz not null, backup_sha text not null
);
create table public.nk_retention_log(id bigint generated always as identity primary key,created timestamptz default now(), actor uuid not null, action text not null, run_id uuid, info jsonb);
create table public.nk_retention_config(singleton boolean primary key default true check(singleton), settings jsonb not null);
create table public.nk_retention_attempts(actor uuid primary key, since_at timestamptz not null, attempts integer not null);
alter table public.nk_retention_runs enable row level security;
alter table public.nk_retention_log enable row level security;
alter table public.nk_retention_config enable row level security;
alter table public.nk_retention_attempts enable row level security;
revoke all on public.nk_retention_runs,public.nk_retention_config,public.nk_retention_log,public.nk_retention_attempts from public,anon,authenticated;
grant select,insert,update on public.nk_retention_runs,public.nk_retention_config,public.nk_retention_attempts to service_role;
grant select,insert on public.nk_retention_log to service_role;
insert into public.nk_retention_config(settings) values('{"days":90,"grace":7,"dbMB":0,"storageMB":0,"auto":false}');
create function public.nk_retention_date(v text) returns date language plpgsql immutable set search_path='' as $$
begin
 if v ~ '^\d{4}-\d\d-\d\d$' then return v::date;
 elsif v ~ '^\d{4}-\d\d-\d\dT' then return (v::timestamptz at time zone 'Asia/Ho_Chi_Minh')::date;
 elsif v ~ '^\d{1,2}/\d{1,2}/\d{4}$' then return make_date(split_part(v,'/',3)::int,split_part(v,'/',2)::int,split_part(v,'/',1)::int); end if;
 return null;
exception when others then return null;
end $$;
create function public.nk_retention_inventory(f jsonb) returns table(k text,kind text,day date,dept text,label text,reason text,bytes bigint,body jsonb)
language sql stable security definer set search_path='' as $$
with base as (
 select r.id,r.sheet_name,r.legacy_id,r.data d,to_jsonb(r)-'data_search' raw,
 case r.sheet_name when 'GIAO VIỆC' then 'tasks' when 'NHAC_VIEC_GHI_CHU' then 'reminders' when 'KE_HOACH_TUAN' then 'weekly' when 'KE_HOACH_THANG' then 'monthly' when 'PHIEU_GIAMSAT' then 'checks' when 'THEODOI_VIPHAM' then 'errors' end typ,
 coalesce(nullif(r.data->>'Bộ phận',''),r.data->>'Thuộc bộ phận','') dep,
 upper(trim(coalesce(r.data->>'Trạng thái NV',r.data->>'TRẠNG THÁI',r.data->>'Trạng thái',''))) st
 from public.nk_legacy_rows r where sheet_name in ('GIAO VIỆC','NHAC_VIEC_GHI_CHU','KE_HOACH_TUAN','KE_HOACH_THANG','PHIEU_GIAMSAT','THEODOI_VIPHAM')
 and coalesce(nullif(r.data->>'unitId',''),'general')='general'
), rec as (
 select b.*,public.nk_retention_date(case typ
 when 'tasks' then coalesce(nullif(d->>'Ngày hoàn thành',''),d->>'Thời gian đánh giá hiện tại')
 when 'reminders' then coalesce(nullif(d->>'Ngày hoàn thành',''),nullif(d->>'Hạn hoàn thành',''),d->>'NGÀY NHẮC')
 when 'checks' then coalesce(d->>'Ngày giám sát',d->>'Ngày')
 when 'errors' then d->>'Ngày vi phạm' else d->>'Đến ngày' end) dt,
 coalesce(nullif(legacy_id,''),d->>'ID',d->>'Mã công việc',d->>'MÃ NHẮC VIỆC',d->>'Mã KH',d->>'Mã phiếu',d->>'Mã VP') ref,
 case
 when coalesce(nullif(d->>'Trạng thái phê duyệt',''),d->>'Trạng thái xin ý kiến','') not in ('','CHƯA XIN Ý KIẾN') or coalesce(d->>'Trạng thái phản hồi nhân viên','')<>'' or
 d::text ~* '(khiếu nại|thanh tra|yêu cầu làm lại|đang xử lý|chờ duyệt|tạm giữ|giữ hồ sơ)' then 'Phê duyệt hoặc hồ sơ cần giữ'
 when coalesce(d->>'Giữ lại',d->>'Bảo lưu',d->>'legal_hold','') not in ('','false','0','Không') or coalesce(d->>'Lưu đến ngày','')<>'' then 'Có yêu cầu lưu hồ sơ'
 when typ in ('checks','errors') then 'Hồ sơ chuyên môn được bảo vệ'
 when st not in ('HOÀN THÀNH','ĐÃ HOÀN THÀNH','ĐÃ XONG','ĐÃ ĐÓNG','ĐÓNG','HOÀN TẤT','ĐÃ THỰC HIỆN') then 'Chưa đóng'
 when typ='tasks' and (not coalesce(public.nk_task_effective_completion(d),false) or upper(coalesce(d->>'Đánh giá quản lý',d->>'Đánh giá quản lý hiện tại','')) not in ('XUẤT SẮC','TỐT','KHÁ','HOÀN THÀNH','HOÀN THÀNH SAU HẠN')) then 'Chưa chốt đánh giá'
 when typ='reminders' and lower(coalesce(nullif(d->>'NHẮC HÀNG NGÀY',''),nullif(d->>'Nhắc hàng ngày',''),d->>'daily',d->>'remindDaily','')) not in ('','false','0','không','no') then 'Đang lặp'
 when typ in ('weekly','monthly') and (coalesce(d->>'Mã kế hoạch gốc','')<>'' or exists(select 1 from base c where c.d->>'Mã kế hoạch gốc'=nullif(b.d->>'Mã KH',''))) then 'Có chuyển tiếp'
 end blocked
 from base b
), dated as (
 select * from rec where (f->>'dept' is null or f->>'dept'='' or dep in (
 select u.data->>'Tên bộ phận' from public.nk_legacy_rows u where u.sheet_name='DM_BOPHAN' and (u.row_no::text=f->>'dept' or (u.data->>'Khoa chủ quản'=f->>'dept' and coalesce(f->>'children','true')='true'))))
), work as (
 select r.*,t.id tid,to_jsonb(t) thread from dated r left join public.cx_threads t on t.source_row=r.id
 where dt between (f->>'from')::date and (f->>'to')::date
), objects as (
 select 'r:'||w.id as k,typ as kind,dt as day,dep as dept,left(coalesce(d->>'Tiêu đề công việc',d->>'TIÊU ĐỀ NHẮC VIỆC',d->>'Nội dung',d->>'Tên phiếu',d->>'Tên lỗi',ref,'#'||w.id),140) as label,
 coalesce(blocked,case
 when typ='tasks' and (public.nk_retention_date(d->>'Ngày bắt đầu') is null or public.nk_retention_date(d->>'Ngày bắt đầu')<(f->>'from')::date or public.nk_retention_date(d->>'Ngày kết thúc') is null or public.nk_retention_date(d->>'Ngày kết thúc')>(f->>'to')::date) then 'Công việc giao thoa kỳ'
 when typ in ('weekly','monthly') and (public.nk_retention_date(d->>'Từ ngày') is null or public.nk_retention_date(d->>'Từ ngày')<(f->>'from')::date or public.nk_retention_date(d->>'Ngày hoàn thành')>(f->>'to')::date) then 'Kế hoạch giao thoa kỳ'
 when exists(select 1 from public.ksnk_evidence e where e.legacy_id=w.ref) or coalesce(nullif(d->>'Ảnh minh chứng',''),nullif(d->>'Tài liệu minh chứng',''),nullif(d->>'Hình ảnh',''),nullif(d->>'Tài liệu đính kèm','')) is not null then 'Còn liên kết tệp'
 when tid is not null and (thread->'units'<>'["general"]'::jsonb or exists(select 1 from public.nk_work_checklist c where c.thread=w.tid and c.completed_at is null)
 or exists(select 1 from public.nk_work_events e where e.thread=w.tid and e.handled_at is null)
 or exists(select 1 from public.cx_messages m where m.thread=w.tid and (m.sender is not null or m.files<>'[]'::jsonb))
 or exists(select 1 from public.nk_personal_work_notes n where n.thread=w.tid)) then 'Còn trao đổi hoặc liên kết nghiệp vụ' end) reason,
 pg_column_size(raw)::bigint bytes,jsonb_build_object('source',raw,'thread',thread,'checklist',(select jsonb_agg(to_jsonb(c) order by c.id) from public.nk_work_checklist c where c.thread=w.tid),'people',(select jsonb_agg(to_jsonb(p) order by to_jsonb(p)::text) from public.cx_work_people p where p.source_id=w.id)) body
 from work w
 union all
 select 'a:'||a.alert_key,'alerts',public.nk_retention_date(a.alert_date),'',left(a.title,140),
 case when a.read_at is null or a.persistent is distinct from false or coalesce(a.approval_status,'')<>'' then 'Chưa đọc hoặc cần giữ' end,pg_column_size(a),to_jsonb(a)
 from public.ksnk_alert_states a where coalesce(f->>'dept','')='' and public.nk_retention_date(a.alert_date) between (f->>'from')::date and (f->>'to')::date
 union all
 select 'm:'||m.thread||':'||m.seq,'messages',(m.sent at time zone 'Asia/Ho_Chi_Minh')::date,'','Tin nhắn #'||m.seq,
 case when coalesce(m.files,'[]')<>'[]' or m.seq=t.seq or t.kind not in ('chat','direct','group') or m.body ~* '(khiếu nại|thanh tra|tạm giữ)' then 'Có tệp, tin mới nhất hoặc liên kết công việc' end,pg_column_size(m),to_jsonb(m)
 from public.cx_messages m join public.cx_threads t on t.id=m.thread where t.units=array['general'] and t.source_row is null and coalesce(f->>'dept','')='' and (m.sent at time zone 'Asia/Ho_Chi_Minh')::date between (f->>'from')::date and (f->>'to')::date
 union all
 select 'e:'||e.id,case when e.mime_type like 'image/%' then 'images' else 'files' end,dt,dep,e.file_name,
 coalesce(blocked,case when o.id is null or not starts_with(e.storage_path,e.module||'/'||e.legacy_id||'/') or e.storage_path like '%..%' then 'Không xác định được tệp'
 when (o.metadata->>'size') is null or (o.metadata->>'size')::bigint<=0 or o.version is null then 'Thiếu thông tin tệp'
 when (e.created_at at time zone 'Asia/Ho_Chi_Minh')::date>(f->>'to')::date then 'Tệp mới hơn kỳ chọn'
 when exists(select 1 from public.ksnk_evidence e2 where e2.id<>e.id and e2.storage_path=e.storage_path)
 or exists(select 1 from public.ksnk_legacy_rows z where z.id<>r.id and (strpos(z.data::text,e.id::text)>0 or strpos(z.data::text,e.storage_path)>0))
 or exists(select 1 from public.cx_messages m where strpos(m.files::text,e.storage_path)>0 or strpos(m.files::text,e.id::text)>0 or strpos(m.body,e.storage_path)>0 or strpos(m.body,e.id::text)>0)
 or exists(select 1 from public.nk_checklist_versions cv where strpos(to_jsonb(cv)::text,e.id::text)>0 or strpos(to_jsonb(cv)::text,e.storage_path)>0) then 'Tệp dùng chung' end),
 coalesce((o.metadata->>'size')::bigint,0),jsonb_build_object('file',to_jsonb(e),'version',o.version,'parent',r.id)
 from dated r join public.ksnk_evidence e on e.legacy_id=r.ref and e.module=case when typ in ('weekly','monthly') then 'plans' when typ='checks' then 'checklists' when typ='errors' then 'violations' else typ end
 left join storage.objects o on o.bucket_id='documents' and o.name=e.storage_path
 where dt between (f->>'from')::date and (f->>'to')::date
)
select k,kind,day,dept,label,case when day > (now() at time zone 'Asia/Ho_Chi_Minh')::date-(select (settings->>'days')::int from public.nk_retention_config) then 'Chưa đủ tuổi lưu' else reason end,bytes,body
from objects where (f->'kinds') ? kind
$$;
create function public.nk_retention(who uuid,op text,p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
 f jsonb:=p->'filter'; cfg jsonb; result jsonb; b public.nk_retention_runs; keys jsonb; n int; sz bigint; a int; old_state text; entry jsonb; target text; collection jsonb; c int:=0;
begin
 if not exists(select from public.cx_people where id=who and admin and active and unit='general' and not pending_login) then raise exception 'ADMIN_ONLY';end if;
 select settings into cfg from public.nk_retention_config;
 if op='overview' then
 return jsonb_build_object('database',pg_database_size(current_database()),'storage',(select coalesce(sum((metadata->>'size')::bigint),0) from storage.objects),
 'files',(select count(*) from storage.objects),'settings',cfg,
 'units',(select coalesce(jsonb_agg(jsonb_build_object('id',row_no,'name',data->>'Tên bộ phận','parent',data->'Khoa chủ quản') order by row_no),'[]') from public.nk_legacy_rows where sheet_name='DM_BOPHAN' and data->>'Trạng thái'='Hoạt động'),
 'runs',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select id,created,state,selection,count_items,bytes,eligible_at,backup_sha,report is not null as frozen from public.nk_retention_runs where state in ('archive','trash','removing') order by created desc) x),
 'history',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select r.id,r.created,r.run_id,r.action,r.info,u.name from public.nk_retention_log r left join public.cx_people u on u.id=r.actor order by r.id desc limit 100)x),
 'locks',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select id,selection,created,state from public.nk_retention_runs where report is not null order by created desc limit 100)x));
 end if;
 if op='attempt' then
 insert into public.nk_retention_attempts as v values(who,now(),1) on conflict(actor) do update set
 attempts=case when v.since_at<now()-interval '15 minutes' then 1 else v.attempts+1 end,
 since_at=case when v.since_at<now()-interval '15 minutes' then now() else v.since_at end returning attempts into a;
 return to_jsonb(a<=5);
 end if;
 if op in ('policy','purge','finish') then update public.nk_retention_attempts set attempts=0 where actor=who;end if;
 if op='policy' then
 if not ((p->>'days')::int between 1 and 3650 and (p->>'grace')::int between 1 and 180) or p->>'days' is null or p->>'grace' is null then raise exception 'BAD_POLICY';end if;
 update public.nk_retention_config set settings=p;
 insert into public.nk_retention_log(actor,action,info) values(who,op,p);return p;
 end if;
 if op in ('scan','prepare','archive','trash') then
 if public.nk_retention_date(f->>'from') is null or public.nk_retention_date(f->>'to') is null or (f->>'to')::date-(f->>'from')::date not between 0 and 365 then raise exception 'INVALID_PERIOD';end if;
 if op='scan' then
 with inv as materialized (select i.k,i.kind,i.day,i.dept,i.label,i.bytes,coalesce(i.reason,case when exists(select from public.nk_retention_runs z where z.state in ('archive','trash','removing') and z.items ? i.k) then 'Đã có trong một đợt' end) reason from public.nk_retention_inventory(f) i),
 stats as (select kind,count(*) as total,count(*) filter(where reason is null) as eligible,coalesce(sum(bytes) filter(where reason is null),0) as bytes from inv group by 1),
 page as (select * from inv order by reason nulls first,day,k limit 100 offset greatest(0,coalesce((p->>'offset')::int,0)))
 select jsonb_build_object('stats',coalesce((select jsonb_agg(to_jsonb(s)) from stats s),'[]'),'rows',coalesce((select jsonb_agg(to_jsonb(x)) from page x),'[]')) into result;
 return result;
 end if;
 keys=p->'keys';
 if op in ('archive','trash') then perform pg_advisory_xact_lock(115202701);end if;
 else
 select * into b from public.nk_retention_runs where id=(p->>'id')::uuid for update;
 if not found then raise exception 'NO_RUN';end if;
 f=b.selection;old_state=b.state;
 if op='report' then return b.report;end if;
 if op in ('restore','queue') then
 if (op='restore' and b.state not in ('archive','trash')) or (op='queue' and b.state<>'archive') then raise exception 'STALE'; end if;
 update public.nk_retention_runs set state=case when op='restore' then 'restored' else 'trash' end,eligible_at=now()+make_interval(days=>(cfg->>'grace')::int) where id=b.id;
 insert into public.nk_retention_log(actor,action,run_id,info) values(who,op,b.id,f);return 'true';
 end if;
 if op='retry' and b.state='removing' then
 select key into target from jsonb_each(b.items) limit 1;
 if p->>'sha' is distinct from b.backup_sha then raise exception 'NOT_READY';end if;
 if exists(select 1 from public.ksnk_evidence e join storage.objects o on o.bucket_id='documents' and o.name=e.storage_path where 'e:'||e.id=target) then
 select i.body into entry from public.nk_retention_inventory(f) i where i.k=target and i.reason is null and encode(sha256(convert_to(i.body::text,'UTF8')),'hex')=b.items->>target;
 if entry is null then raise exception 'STALE';end if;
 return jsonb_build_object('file',entry#>>'{file,storage_path}');
 end if;
 return jsonb_build_object('absent',true);
 end if;
 if op='finish' and b.state='removing' then
 select key into target from jsonb_each(b.items) limit 1;
 if exists(select from public.ksnk_evidence e join storage.objects o on o.bucket_id='documents' and o.name=e.storage_path where 'e:'||e.id=target) then raise exception 'FILE_PRESENT';end if;
 delete from public.ksnk_evidence where 'e:'||id=target;
 update public.nk_retention_runs set state='purged' where id=b.id;
 insert into public.nk_retention_log(actor,action,run_id,info) values(who,'purge',b.id,f);return 'true';
 end if;
 if op not in ('purge','export') or b.state not in ('archive','trash') then raise exception 'STALE';end if;
 if op='purge' then
 if b.state<>'trash' or now()<b.eligible_at or p->>'sha' is distinct from b.backup_sha then raise exception 'NOT_READY';end if;
 perform pg_advisory_xact_lock(115202701);
 perform 1 from public.ksnk_legacy_rows r where b.items ? ('r:'||r.id) for update;
 perform 1 from public.ksnk_alert_states r where b.items ? ('a:'||r.alert_key) for update;
 perform 1 from public.cx_messages m where b.items ? ('m:'||m.thread||':'||m.seq) for update;
 perform 1 from public.ksnk_evidence e where b.items ? ('e:'||e.id) for update;
 end if;
 keys=to_jsonb(array(select jsonb_object_keys(b.items)));
 end if;
 if jsonb_typeof(keys) is distinct from 'array' or jsonb_array_length(keys) not between 1 and 100 then raise exception 'SELECTION';end if;
 select count(*),sum(i.bytes),jsonb_object_agg(i.k,encode(sha256(convert_to(i.body::text,'UTF8')),'hex')),jsonb_agg(to_jsonb(i) order by i.k)
 into n,sz,result,collection from public.nk_retention_inventory(f) i where keys ? i.k and i.reason is null and not exists(select from public.nk_retention_runs z where z.state in ('archive','trash','removing') and z.items ? i.k and z.id is distinct from b.id);
 if n<>jsonb_array_length(keys) or n<>(select count(*) from jsonb_object_keys(result)) or (b.id is not null and b.items is distinct from result) then raise exception 'STALE';end if;
 if n>1 and exists(select from jsonb_object_keys(result) key where key like 'e:%') then raise exception 'ONE_FILE';end if;
 if octet_length(collection::text)>2000000 then raise exception 'TOO_BIG';end if;
 if op in ('prepare','export') then
 return jsonb_build_object('rows',collection,'tokens',result,'filter',f,'report',b.report);
 elsif op in ('archive','trash') then
 if exists(select from jsonb_array_elements(collection) v where v->>'kind' in ('tasks','weekly','monthly')) and (jsonb_typeof(p#>'{report,kpi}') is distinct from 'array' or jsonb_typeof(p#>'{report,reports}') is distinct from 'array') then raise exception 'MISSING_REPORT';end if;
 if result is distinct from p->'tokens' or length(coalesce(p->>'sha',''))<>64 then raise exception 'STALE';end if;
 insert into public.nk_retention_runs(actor,state,selection,items,count_items,bytes,report,backup_sha,eligible_at)
 values(who,op,f,result,n,sz,nullif(p->'report','null'::jsonb),p->>'sha',now()+make_interval(days=>(cfg->>'grace')::int)) returning id into b.id;
 insert into public.nk_retention_log(actor,action,run_id,info) values(who,op,b.id,f||jsonb_build_object('n',n));return to_jsonb(b.id);
 elsif op='purge' then
 if collection->0->>'k' like 'e:%' then
 update public.nk_retention_runs set state='removing' where id=b.id;
 insert into public.nk_retention_log(actor,action,run_id,info) values(who,'removing',b.id,f);
 return jsonb_build_object('file',collection#>>'{0,body,file,storage_path}');
 end if;
 delete from public.ksnk_alert_states a where result ? ('a:'||a.alert_key);get diagnostics a=row_count;c=c+a;
 delete from public.cx_messages m where result ? ('m:'||m.thread||':'||m.seq);get diagnostics a=row_count;c=c+a;
 delete from public.ksnk_legacy_rows r where result ? ('r:'||r.id);get diagnostics a=row_count;c=c+a;
 if c<>n then raise exception 'STALE';end if;
 update public.nk_retention_runs set state='purged' where id=b.id;
 insert into public.nk_retention_log(actor,action,run_id,info) values(who,op,b.id,f||jsonb_build_object('n',n));
 return jsonb_build_object('purged',n);
 end if;
 raise exception 'BAD_ACTION';
end $$;
revoke all on function public.nk_retention_inventory(jsonb),public.nk_retention_date(text),public.nk_retention(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.nk_retention(uuid,text,jsonb) to service_role;
create or replace function public.nk_work_delete_v2(who uuid,work_id uuid)
returns boolean language plpgsql set search_path=public as $$
declare t public.cx_threads;a public.cx_people;r public.ksnk_legacy_rows;
begin
 select * into t from public.cx_threads where id=work_id and kind in ('task','reminder') for update;
 if not found then return false;end if;
 select * into a from public.cx_people where id=who and active and unit='general';
 if not found then return false;end if;
 select * into r from public.ksnk_legacy_rows where id=t.source_row for update;
 if not found or not coalesce(public.nk_work_delete_allowed(a,t),false) then return false;end if;
 insert into public.nk_deleted_work_archive(source_id,thread_id,kind,deleted_by,source_snapshot,thread_snapshot)
 values(r.id,t.id,t.kind,who,to_jsonb(r),to_jsonb(t));
 update public.nk_work_events set handled_at=coalesce(handled_at,now()),read_at=coalesce(read_at,now()) where thread=t.id;
 delete from public.ksnk_legacy_rows where id=r.id;
 return true;
end $$;
revoke all on function public.nk_work_delete_allowed(public.cx_people,public.cx_threads),public.nk_work_delete_options(uuid,bigint[]),public.nk_work_delete_v2(uuid,uuid) from public,anon,authenticated;
grant execute on function public.nk_work_delete_allowed(public.cx_people,public.cx_threads),public.nk_work_delete_options(uuid,bigint[]),public.nk_work_delete_v2(uuid,uuid) to service_role;
alter function public.nk_retention_inventory(jsonb) set search_path=pg_catalog,public,pg_temp;
alter function public.nk_retention(uuid,text,jsonb) set search_path=pg_catalog,public,pg_temp;
