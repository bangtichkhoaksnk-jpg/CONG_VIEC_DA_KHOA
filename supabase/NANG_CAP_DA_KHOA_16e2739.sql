-- Chỉ dành cho cơ sở dữ liệu KSNK Đa khoa vnamuqbuwfkeilnlopry đã có dữ liệu.
-- Chạy toàn bộ trong một lần. Nếu có lỗi, giao dịch sẽ không được ghi.
-- Không gán mã tổ hoặc URL nguồn báo cáo của bệnh viện khác.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
set local search_path=public,pg_temp;
do $guard$
begin
 if to_regclass('public.cx_people') is null or to_regclass('public.ksnk_legacy_rows') is null
 or to_regprocedure('public.nk_create_work(text,jsonb,uuid)') is null
 or to_regprocedure('public.nk_my_person()') is null
 then raise exception 'Thiếu cấu trúc KSNK hoặc liên kết tài khoản. Dừng cập nhật.'; end if;
 if to_regclass('public.nk_work_checklist') is not null or to_regclass('public.nk_cpu_notice') is not null
 or to_regprocedure('public.nk_create_work_with_checklist(text,jsonb,uuid,jsonb)') is not null
 then raise exception 'Đã có một phần nâng cấp. Cần đối chiếu trước khi chạy.'; end if;
end $guard$;

-- supabase/20261219_checklist_read.sql
-- Read-only prefilter. Unrecognized legacy keys/dates go to the existing TS parser.
create or replace function public.nk_checklist_page_v1(
 p_details boolean, p_after integer, p_from text, p_to text, p_ids text[]
) returns table(id bigint,row_no integer,legacy_id text,data jsonb)
language sql stable security invoker set search_path='' as $$
 select r.id,r.row_no,r.legacy_id,r.data
 from public.ksnk_legacy_rows r
 where r.sheet_name=case when p_details then 'CT_PHIEU_GIAMSAT' else 'PHIEU_GIAMSAT' end
 and (p_after is null or r.row_no>p_after)
 and case when p_details then
   (r.data->>'Mã phiếu'=any(p_ids)
    or jsonb_typeof(r.data->'Mã phiếu') is distinct from 'string'
    or coalesce(r.data->>'Mã phiếu','') !~ '^[A-Za-z0-9_.:/-]+$')
 else
   (coalesce(r.data->>'Ngày giám sát','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
    or ((p_from is null or left(r.data->>'Ngày giám sát',10)>=p_from)
     and (p_to is null or left(r.data->>'Ngày giám sát',10)<=p_to)))
 end
 order by r.row_no limit 1000
$$;
revoke all on function public.nk_checklist_page_v1(boolean,integer,text,text,text[]) from public,anon,authenticated;
grant execute on function public.nk_checklist_page_v1(boolean,integer,text,text,text[]) to service_role;
notify pgrst,'reload schema';

-- supabase/20261220_cpu_notice.sql
-- Per-project processing estimates only. No identifiers, request bodies or billing tokens.
create table public.nk_cpu_hours (
 bucket timestamptz primary key,
 elapsed_ms bigint not null check (elapsed_ms >= 0)
);
create table public.nk_cpu_notice (
 singleton boolean primary key default true check(singleton),
 daily boolean not null default false,
 rolling boolean not null default false,
 manual boolean not null default false,
 changed_at timestamptz not null default clock_timestamp()
);
insert into public.nk_cpu_notice(singleton) values (true);
alter table public.nk_cpu_hours enable row level security;
alter table public.nk_cpu_notice enable row level security;
revoke all on public.nk_cpu_hours,public.nk_cpu_notice from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.nk_cpu_hours to service_role;
grant select,update on public.nk_cpu_notice to service_role;
grant select on public.nk_cpu_notice to authenticated;
create policy nk_notice_internal on public.nk_cpu_notice for select to authenticated
 using ((select public.nk_my_person()) is not null);
alter publication supabase_realtime add table public.nk_cpu_notice;
create function public.nk_cpu_sample(p_ms bigint default 0, p_manual boolean default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 t timestamptz := clock_timestamp();
 h timestamptz := date_trunc('hour',t,'UTC');
 midnight timestamptz := date_trunc('day',t,'Asia/Ho_Chi_Minh');
 d bigint; m bigint; first_sample timestamptz;
 flags public.nk_cpu_notice%rowtype;
begin
 if p_ms is null or p_ms < 0 then raise exception 'invalid CPU sample'; end if;
 select * into strict flags from public.nk_cpu_notice where singleton for update;
 if p_ms>0 then
  insert into public.nk_cpu_hours as cpu(bucket,elapsed_ms) values(h,p_ms)
  on conflict(bucket) do update set elapsed_ms=cpu.elapsed_ms+excluded.elapsed_ms;
 end if;
 -- Include the entire boundary hour conservatively.
 delete from public.nk_cpu_hours where bucket<h-interval '720 hours';
 select coalesce(sum(elapsed_ms) filter(where bucket>=midnight),0),
 coalesce(sum(elapsed_ms),0),min(bucket) into d,m,first_sample from public.nk_cpu_hours;
 if flags.daily<>(d>=432000) or flags.rolling<>(m>=12960000)
    or (p_manual is not null and flags.manual<>p_manual) then
  update public.nk_cpu_notice set daily=(d>=432000),rolling=(m>=12960000),
   manual=coalesce(p_manual,manual),changed_at=clock_timestamp()
  where singleton returning * into flags;
 end if;
 return to_jsonb(flags)||jsonb_build_object('dayMs',d,'rollingMs',m,'since',first_sample,'checked',t);
end $$;
revoke all on function public.nk_cpu_sample(bigint,boolean) from public,anon,authenticated;
grant execute on function public.nk_cpu_sample(bigint,boolean) to service_role;

-- supabase/20261220_cpu_reference.sql
-- Manual reference from Vercel Last 30 days, replaces previous estimate.
create table public.nk_cpu_reference (
 singleton boolean primary key default true check(singleton),
 provider_ms bigint not null check(provider_ms>=0),
 recorded timestamptz not null, in_hour bigint not null
);
alter table public.nk_cpu_reference enable row level security;
revoke all on public.nk_cpu_reference from public,anon,authenticated,service_role;
grant select,insert,update on public.nk_cpu_reference to service_role;
drop function public.nk_cpu_sample(bigint,boolean);
create function public.nk_cpu_sample(p_ms bigint default 0, p_manual boolean default null, p_provider_ms bigint default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 t timestamptz := clock_timestamp();
 h timestamptz := date_trunc('hour',t,'UTC');
 midnight timestamptz := date_trunc('day',t,'Asia/Ho_Chi_Minh');
 d bigint; m bigint; flags public.nk_cpu_notice%rowtype;
 ref public.nk_cpu_reference%rowtype;
begin
 if p_ms is null or p_ms<0 or p_provider_ms<0 then raise exception 'invalid CPU sample';end if;
 select * into strict flags from public.nk_cpu_notice where singleton for update;
 if p_ms>0 then
  insert into public.nk_cpu_hours as cpu(bucket,elapsed_ms) values(h,p_ms)
  on conflict(bucket) do update set elapsed_ms=cpu.elapsed_ms+excluded.elapsed_ms;
 end if;
 delete from public.nk_cpu_hours where bucket<h-interval '720 hours';
 if p_provider_ms is not null then
  insert into public.nk_cpu_reference(provider_ms,recorded,in_hour)
  values(p_provider_ms,t,coalesce((select elapsed_ms from public.nk_cpu_hours where bucket=h),0))
  on conflict(singleton) do update set provider_ms=excluded.provider_ms,recorded=t,in_hour=excluded.in_hour;
 end if;
 select * into ref from public.nk_cpu_reference where singleton;
 select coalesce(sum(elapsed_ms) filter(where bucket>=midnight),0),coalesce(sum(elapsed_ms),0)
 into d,m from public.nk_cpu_hours;
 if ref.recorded>t-interval '720 hours' then
  select ref.provider_ms+greatest(0,coalesce(sum(elapsed_ms),0)-ref.in_hour) into m
  from public.nk_cpu_hours where bucket>=date_trunc('hour',ref.recorded,'UTC');
 end if;
 if flags.rolling<>(m>=12960000) or flags.daily
    or (p_manual is not null and flags.manual<>p_manual) then
  update public.nk_cpu_notice set daily=false,rolling=(m>=12960000),
   manual=coalesce(p_manual,manual),changed_at=clock_timestamp()
  where singleton returning * into flags;
 end if;
 return to_jsonb(flags)||jsonb_build_object('dayMs',d,'rollingMs',m,'reference',ref.provider_ms,'recorded',ref.recorded,'checked',t);
end $$;
revoke all on function public.nk_cpu_sample(bigint,boolean,bigint) from public,anon,authenticated;
grant execute on function public.nk_cpu_sample(bigint,boolean,bigint) to service_role;

-- supabase/20261220_daily_sheet_counts.sql
create table public.nk_daily_sheet_counts(
 dept text not null,source_id text not null,sheet_id text not null,tab text not null,date_column text not null,
 counts jsonb not null check(jsonb_typeof(counts)='object'),captured_at timestamptz default now() not null,
 primary key(dept,source_id,sheet_id,tab,date_column)
);
alter table public.nk_daily_sheet_counts enable row level security;
revoke all on public.nk_daily_sheet_counts from public,anon,authenticated,service_role;
grant select,insert,update on public.nk_daily_sheet_counts to service_role;

-- supabase/20261220_dynamic_reports.sql
-- Independent Preview storage. Existing settings remain authoritative for the old application.
create table public.nk_report_backup_20261220 as
 select now() backed_up, r.* from public.nk_legacy_rows r
 where sheet_name in ('DM_BOPHAN','CAI_DAT_HE_THONG','CAI_DAT_SCRIPT_TO_NGOAI_KHOA','NGUON_BAO_CAO_NGOAI_KHOA');
alter table public.nk_report_backup_20261220 enable row level security;
revoke all on public.nk_report_backup_20261220 from public,anon,authenticated,service_role;
create table public.nk_report_versions (
 dept text not null, rev integer not null check(rev>0), author text not null,
 created_at timestamptz not null default now(), config jsonb not null,
 primary key(dept,rev)
);
alter table public.nk_report_versions enable row level security;
revoke all on public.nk_report_versions from public,anon,authenticated,service_role;
grant select,insert on public.nk_report_versions to service_role;

-- supabase/20261220_report_archive.sql
-- Additive only. Revert the app commit and revoke service_role grants
-- for rollback. Retain the independent history for later restoration.
create table public.nk_management_editions (
 id uuid primary key default gen_random_uuid(),
 parent uuid unique references public.nk_management_editions(id),
 source uuid references public.nk_management_editions(id),
 author text not null,
 kind text not null check(kind in ('report','layout','shared')),
 stage integer not null check(stage between 0 and 4),
 name text not null check(length(name) between 1 and 240),
 created_at timestamptz not null default now(),
 payload jsonb,
 check((stage=0 and parent is null and payload is not null) or
       (kind='report' and stage>0 and parent is not null and payload is null and source is not null))
);
alter table public.nk_management_editions enable row level security;
revoke all on public.nk_management_editions from public,anon,authenticated,service_role;
grant select,insert on public.nk_management_editions to service_role;
create index nk_management_history on public.nk_management_editions(kind,created_at desc);
create index nk_management_owner on public.nk_management_editions(author,created_at desc);

-- supabase/20261222_approval_deputy_scope.sql
-- Keep individual revocations and narrow deputy approval even if view is delegated across the hospital.
DO $patch$
DECLARE
 original text := pg_get_functiondef('public.nk_approval_scope(public.cx_people,text)'::regprocedure);
 marker text := $before$then case when grant_scope='team' or view_scope='team'$before$;
 replacement text := $after$then case when p.position_policy='deputy' or grant_scope='team' or view_scope='team'$after$;
BEGIN
 if strpos(original,replacement)>0 then return; end if;
 if strpos(original,marker)=0 then raise exception 'Unexpected approval policy';end if;
 execute replace(original,marker,replacement);
END
$patch$;


-- supabase/20261226_work_checklist.sql
create table if not exists public.nk_work_checklist (
 id uuid primary key default gen_random_uuid(),
 thread uuid not null references public.cx_threads(id) on delete cascade,
 group_name text not null default 'Danh sách kiểm tra #1' check (char_length(group_name) between 1 and 180),
 label text not null check (char_length(label) between 1 and 1000),
 position integer not null default 0,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 completed_by uuid,
 completed_at timestamptz,
 constraint nk_checklist_completion_pair check ((completed_by is null) = (completed_at is null))
);
create index if not exists nk_work_checklist_thread_idx on public.nk_work_checklist(thread,position,id);
alter table public.nk_work_checklist enable row level security;
revoke all on public.nk_work_checklist from public, anon, authenticated;
grant select,insert,update,delete on public.nk_work_checklist to service_role;

-- All calls are service-side; the caller supplies the verified session actor.
create or replace function public.nk_work_checklist_action(
 p_actor uuid, p_thread uuid, p_op text, p_item uuid default null,
 p_group text default null, p_label text default null, p_done boolean default null
) returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
 a public.cx_people;
 t public.cx_threads;
 source_data jsonb;
 edit_scope text;
 can_edit boolean;
 participant boolean;
 team_match boolean;
 result_row public.nk_work_checklist;
 result_items jsonb;
begin
 select * into a from public.cx_people where id=p_actor;
 if p_op='list' then
  select * into t from public.cx_threads where id=p_thread;
 else
  select * into t from public.cx_threads where id=p_thread;
 end if;
 if a.id is null or t.id is null or t.kind not in ('task','reminder')
    or not coalesce(public.nk_work_scope(a,t),false) then
  return jsonb_build_object('error','Tác vụ ngoài phạm vi được phép.', 'status',403);
 end if;
 if p_op='list' then
  select data into source_data from public.ksnk_legacy_rows where id=t.source_row;
 else
  select data into source_data from public.ksnk_legacy_rows where id=t.source_row for update;
 end if;
 if not coalesce(public.nk_check_work(p_actor,p_thread),false) then return jsonb_build_object('error','Tác vụ ngoài phạm vi được phép.', 'status',403); end if;
 if source_data is null then return jsonb_build_object('error','Không tìm thấy tác vụ.', 'status',404); end if;
 edit_scope:=public.nk_work_feature_scope(a,case when t.kind='task' then 'tasks' else 'reminders' end,'edit');
 participant:=coalesce(t.owner_id=a.id,false) or a.id=any(coalesce(t.performers,'{}'::uuid[]));
 team_match:=case when nullif(trim(coalesce(source_data->>'Bộ phận',source_data->>'Thuộc bộ phận')),'') is not null
  then coalesce(public.cx_key(coalesce(source_data->>'Bộ phận',source_data->>'Thuộc bộ phận'))=any(public.nk_managed_department_keys(a)),false)
  else cardinality(coalesce(t.performers,'{}'::uuid[]))>0 and not exists(
   select 1 from unnest(coalesce(t.performers,'{}'::uuid[])) u(id)
   left join public.cx_people p on p.id=u.id
   where p.id is null or p.unit is distinct from a.unit or not coalesce(public.cx_key(p.department)=any(public.nk_managed_department_keys(a)),false)
  ) end;
 can_edit:=coalesce(edit_scope in ('self','team','hospital') and (participant or edit_scope='hospital' or (edit_scope='team' and team_match))
  and coalesce(public.cx_key(coalesce(source_data->>'Trạng thái phê duyệt','')),'')<>'da phe duyet',false);
 if p_op='list' then
  select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('completed_name',p.name) order by c.position,c.id),'[]'::jsonb)
   into result_items from public.nk_work_checklist c left join public.cx_people p on p.id=c.completed_by where c.thread=p_thread;
  return jsonb_build_object('items',result_items,'canEdit',can_edit);
 end if;
 if not can_edit then return jsonb_build_object('error','Chỉ có quyền xem hoặc tác vụ đã khóa.', 'status',403); end if;
 if p_item is null then return jsonb_build_object('error','Thiếu mã nội dung.', 'status',400); end if;
 if p_op in ('add','edit') and (
   p_group is null or char_length(trim(p_group)) not between 1 and 180 or
   p_label is null or char_length(trim(p_label)) not between 1 and 1000
 ) then return jsonb_build_object('error','Tên danh sách hoặc nội dung không hợp lệ.', 'status',400); end if;
 if p_op='add' then
  select * into result_row from public.nk_work_checklist where id=p_item and thread=p_thread;
  if result_row.id is null then
   if (select count(*) from public.nk_work_checklist where thread=p_thread)>=200
   then return jsonb_build_object('error','Tối đa 200 nội dung cho một tác vụ.', 'status',400); end if;
   insert into public.nk_work_checklist(id,thread,group_name,label,position,created_by)
   values(p_item,p_thread,trim(p_group),trim(p_label),
    coalesce((select max(position)+1 from public.nk_work_checklist where thread=p_thread),0),p_actor)
   on conflict(id) do nothing returning * into result_row;
  end if;
 elsif p_op='edit' then
  update public.nk_work_checklist set group_name=trim(p_group),label=trim(p_label)
   where id=p_item and thread=p_thread returning * into result_row;
 elsif p_op='toggle' and p_done is not null then
  update public.nk_work_checklist set
   completed_by=case when p_done then coalesce(completed_by,p_actor) else null end,
   completed_at=case when p_done then coalesce(completed_at,now()) else null end
   where id=p_item and thread=p_thread returning * into result_row;
 elsif p_op='delete' then
  delete from public.nk_work_checklist where id=p_item and thread=p_thread returning * into result_row;
 else return jsonb_build_object('error','Thao tác không hợp lệ.', 'status',400);
 end if;
 if result_row.id is null then return jsonb_build_object('error','Không tìm thấy nội dung trong tác vụ.', 'status',404); end if;
 return jsonb_build_object('item',to_jsonb(result_row)||jsonb_build_object('completed_name',
 (select name from public.cx_people where id=result_row.completed_by)), 'canEdit',can_edit);
end $$;
revoke all on function public.nk_work_checklist_action(uuid,uuid,text,uuid,text,text,boolean) from public, anon, authenticated;
grant execute on function public.nk_work_checklist_action(uuid,uuid,text,uuid,text,text,boolean) to service_role;
notify pgrst, 'reload schema';

-- supabase/20261226_work_checklist_draft_personal_create.sql
CREATE OR REPLACE FUNCTION public.nk_work_feature_scope(a cx_people, feature text, action text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
with role_name as (
 select case when a.position_policy='deputy' and a.team_lead and a.work_role_reviewed and a.work_view then 'deputy' when a.position_policy='head_nurse' and a.legacy_operator and a.work_role_reviewed and a.work_view then 'head_nurse' when a.legacy_operator and a.work_view then 'chief'
             when a.team_lead and a.work_role_reviewed and a.work_view then 'team'
             else 'staff' end r
), permissions as (
 select coalesce(case when a.admin then 'hospital' end,
   fp.grants #>> array[feature,action],
   rp.grants #>> array[feature,action],
   case when action='view' or action='history' or action='edit' then
    case when a.legacy_operator and a.work_view then 'hospital'
         when a.team_lead and a.work_role_reviewed and a.work_view then 'team'
         when action='edit' then 'self' else 'self' end
   when action in ('create','delete') then
    case when a.legacy_operator and a.work_view and a.work_edit then 'hospital'
         when a.team_lead and a.work_role_reviewed and a.work_view and a.work_edit then 'team'
         when role.r='staff' and action='create' and feature in ('tasks','reminders') then 'self'
         when feature='reminders' and (action='delete' or action='create') and not (a.legacy_operator or a.team_lead) then 'self'
         else 'none' end else 'none' end) as requested,
 coalesce(case when a.admin then 'hospital' end,
   fp.grants #>> array[feature,'view'],
   rp.grants #>> array[feature,'view'],
   case when a.legacy_operator and a.work_view then 'hospital'
        when a.team_lead and a.work_role_reviewed and a.work_view then 'team'
        else 'self' end) as view_scope
 from role_name role
 left join public.nk_feature_permissions fp on fp.person=a.id
 left join public.nk_role_permission_defaults rp on rp.role=role.r
)
select case when requested not in ('none','self','team','hospital') then 'none'
            when requested='none' then 'none'
            when action='view' then requested
            when view_scope not in ('none','self','team','hospital') then 'none'
            when array_position(array['none','self','team','hospital'],requested)
              >array_position(array['none','self','team','hospital'],view_scope) then view_scope
            else requested end
from permissions
$function$;
CREATE OR REPLACE FUNCTION public.nk_create_work(sheet text, fields jsonb, who uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare a cx_people%rowtype; chosen cx_people%rowtype; creator text; author_label text; author_key text; granted text; src bigint; n integer;
begin
 if sheet not in ('GIAO VIỆC','NHAC_VIEC_GHI_CHU') then raise exception 'Loại phiếu không hợp lệ'; end if;
 select * into strict a from cx_people where id=who and active and unit='general';
 granted:=public.nk_work_feature_scope(a,case when sheet='GIAO VIỆC' then 'tasks' else 'reminders' end,'create');
 if granted not in ('self','team','hospital') then raise exception 'Tài khoản chưa được cấp quyền thêm mới';end if;
 creator:=case when a.admin and a.staff_code is null then a.username else a.name end;
 chosen:=a;
 if sheet='GIAO VIỆC' and granted<>'self' and nullif(fields->>'Người giao/nhắc ID','') is not null then
  select * into strict chosen from cx_people p where p.id=(fields->>'Người giao/nhắc ID')::uuid and p.active and p.unit='general'
  and p.work_view and p.work_edit and (p.legacy_operator or (p.team_lead and p.work_role_reviewed and (a.admin or a.legacy_operator or cx_key(a.department)=any(public.nk_managed_department_keys(p)))));
 end if;
 author_label:=case when chosen.admin and chosen.staff_code is null then chosen.username else chosen.name end;
 -- A self-scoped worker creates only personal work, never a manager's assessment or approval.
 if sheet='GIAO VIỆC' and granted='self' then
  if a.staff_code is null or nullif(trim(a.department),'') is null or cx_key(coalesce(fields->>'Người thực hiện','')) is distinct from cx_key(a.name) then raise exception 'Chỉ được tạo công việc cho chính mình';end if;
  if coalesce(fields->'Người theo dõi ID','[]'::jsonb)<>'[]'::jsonb then raise exception 'Không có quyền thêm người theo dõi vào Giao việc cá nhân';end if;
  fields:=fields||jsonb_build_object('Người thực hiện',a.name,'Phụ trách chính',a.name,'Bộ phận',a.department,'Thuộc bộ phận',a.department,'Đánh giá quản lý','CHƯA BẮT ĐẦU','Đánh giá quản lý hiện tại','CHƯA BẮT ĐẦU','Ghi chú quản lý','','Ý kiến quản lý','','Mã người quản lý','','Người quản lý phê duyệt','','Trạng thái phê duyệt','CHƯA XIN Ý KIẾN','Nội dung xin ý kiến quản lý','','Nội dung xin phê duyệt','','Thời gian xin ý kiến','','Phản hồi quản lý','','Ngày phê duyệt','','Trạng thái NV',case when cx_key(fields->>'Trạng thái NV')='dang lam' then 'ĐANG LÀM' else 'CHƯA BẮT ĐẦU' end);
 end if;
 -- Reminder uses verified actor; shared reminder recipients are validated by server API.
 if sheet='GIAO VIỆC' and nullif(trim(fields->>'Người thực hiện'),'') is null then raise exception 'Người thực hiện là bắt buộc trong Giao việc';end if;
 author_key:=case sheet when 'GIAO VIỆC' then 'Người giao việc' else 'NGƯỜI NHẮC' end;
 perform pg_advisory_xact_lock(hashtext(sheet));
 select coalesce(max(row_no),0)+1 into n from ksnk_legacy_rows where sheet_name=sheet;
 insert into nk_legacy_rows(sheet_name,row_no,legacy_id,data)
 values(sheet,n,coalesce(fields->>'ID',fields->>'MÃ NHẮC VIỆC',sheet||':'||n),fields||jsonb_build_object(author_key,author_label,'Người lập phiếu',creator,'Người lập phiếu ID',who,'Người giao/nhắc ID',chosen.id))
 returning id into src;
 update cx_threads set source_creator_id=who,owner_id=chosen.id where source_row=src;
 if not found then raise exception 'Không liên kết được người tạo với cuộc trao đổi';end if;
 return n;
end $function$;

-- Save the task, thread and all draft items atomically; no checklist state is embedded in legacy rows.
create or replace function public.nk_create_work_with_checklist(p_sheet text,p_fields jsonb,p_actor uuid,p_items jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare n integer; t uuid; rec jsonb; pos integer:=0; v_group text; v_label text; v_id uuid; v_done boolean;
begin
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)>200 then
  raise exception 'Danh sách kiểm tra không hợp lệ (tối đa 200 nội dung)';
 end if;
 -- Validate the entire checklist before creating any work.
 for rec in select value from jsonb_array_elements(p_items) loop
  if jsonb_typeof(rec)<>'object' or coalesce(jsonb_typeof(rec->'id'),'')<>'string' or coalesce(jsonb_typeof(rec->'group_name'),'')<>'string' or coalesce(jsonb_typeof(rec->'label'),'')<>'string' or coalesce(jsonb_typeof(rec->'done'),'')<>'boolean' then raise exception 'Nội dung Checklist không hợp lệ';end if;
  v_id:=(rec->>'id')::uuid;v_group:=trim(rec->>'group_name');v_label:=trim(rec->>'label');
  if char_length(v_group) not between 1 and 180 or char_length(v_label) not between 1 and 1000 then raise exception 'Tên danh sách hoặc nội dung Checklist không hợp lệ';end if;
 end loop;
 if (select count(distinct (x->>'id')::uuid) from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then raise exception 'Mã nội dung Checklist bị trùng';end if;
 n:=public.nk_create_work(p_sheet,p_fields,p_actor);
 select c.id into strict t from public.cx_threads c join public.ksnk_legacy_rows r on r.id=c.source_row where r.sheet_name=p_sheet and r.row_no=n and c.source_creator_id=p_actor and c.kind=case p_sheet when 'GIAO VIỆC' then 'task' else 'reminder' end;
 for rec in select value from jsonb_array_elements(p_items) loop
  v_id:=(rec->>'id')::uuid;v_done:=(rec->>'done')::boolean;
  insert into public.nk_work_checklist(id,thread,group_name,label,position,created_by,completed_by,completed_at)
   values(v_id,t,trim(rec->>'group_name'),trim(rec->>'label'),pos,p_actor,case when v_done then p_actor else null end,case when v_done then now() else null end);
  pos:=pos+1;
 end loop;
 return jsonb_build_object('row_no',n,'thread_id',t);
end $$;
revoke all on function public.nk_create_work_with_checklist(text,jsonb,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.nk_create_work_with_checklist(text,jsonb,uuid,jsonb) to service_role;
notify pgrst,'reload schema';

do $check$
begin
 if not has_function_privilege('service_role','public.nk_create_work_with_checklist(text,jsonb,uuid,jsonb)','execute')
 or has_function_privilege('anon','public.nk_create_work_with_checklist(text,jsonb,uuid,jsonb)','execute')
 or has_function_privilege('authenticated','public.nk_create_work_with_checklist(text,jsonb,uuid,jsonb)','execute')
 then raise exception 'Sai quyền tạo Checklist'; end if;
end $check$;
notify pgrst,'reload schema';
commit;
