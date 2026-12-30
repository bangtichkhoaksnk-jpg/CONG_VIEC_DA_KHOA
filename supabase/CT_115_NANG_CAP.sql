-- Nâng cấp tại chỗ từ phiên bản 69e7ce9. Không chạy bộ cài mới trên dữ liệu hiện có.
set local lock_timeout='5s';
set local search_path=public,pg_temp;
do $guard$
begin
 if to_regprocedure('public.nk_create_work_with_checklist(text,jsonb,uuid,jsonb)') is null then raise exception 'Thiếu cấu trúc công việc'; end if;
 if exists(select from public.cx_people where not admin and (legacy_operator or team_lead or can_approve_work or work_role_reviewed)) then raise exception 'Cần đối chiếu quyền đã cấp trước khi chuyển sang toàn viện'; end if;
end $guard$;
create or replace function cx_source_unit(d jsonb) returns text language sql immutable as $$
 select case cx_key(coalesce(nullif(d->>'unitId',''),nullif(d->>'Đơn vị',''),d->>'Bệnh viện'))
 when '' then 'general' when 'general' then 'general' when 'đa khoa' then 'general' when 'ct bệnh viện 115' then 'general'
 when 'bệnh viện đa khoa 115 nghệ an' then 'general'

 when 'company' then 'company' when 'tổng công ty' then 'company'
 when 'công ty cổ phần bệnh viện 115 nghệ an' then 'company' end
$$;
create or replace function public.nk_approval_position(p public.cx_people)
returns text language sql stable set search_path=public as $$
 select case translate(regexp_replace(normalize(public.cx_key(coalesce(nullif(r.data->>'Chức vụ',''),r.data->>'Chức danh','')),NFD),U&'[\0300-\036f]','','g'),'đ','d')
 when 'phu trach ksnk cong ty' then 'PHỤ TRÁCH KSNK CÔNG TY' when 'pho giam doc' then 'Phó giám đốc' when 'truong phong' then 'Trưởng phòng' when 'pho phong' then 'Phó phòng' when 'truong khoa' then 'Trưởng khoa' when 'pho khoa' then 'Phó khoa'
 when 'dieu duong truong' then 'Điều dưỡng trưởng' when 'dd truong' then 'Điều dưỡng trưởng'
 when 'to truong' then 'Tổ trưởng' when 'to truong bo phan' then 'Tổ trưởng'
 when 'nhan vien' then 'Nhân viên' when 'nv' then 'Nhân viên'
 when 'ho ly' then 'Nhân viên' when 'xu ly dung cu' then 'Nhân viên'
 when 'nhan vien xu ly dung cu' then 'Nhân viên' when 'nhan vien giam sat' then 'Nhân viên'
 when 'nhan vien giat la' then 'Nhân viên' when 'giam sat' then 'Nhân viên'
 when 'giat la' then 'Nhân viên' when 'dung cu' then 'Nhân viên'
 when 'nv dung cu' then 'Nhân viên' when 'nhan vien dung cu' then 'Nhân viên'
 when 'ky thuat vien' then 'Nhân viên' when 'ktv' then 'Nhân viên' end
 from public.cx_staff_catalog s join public.ksnk_legacy_rows r on r.id=s.source_id
 where p.active and p.unit='general' and nullif(p.staff_code,'') is not null
 and s.unit=p.unit and s.code=public.cx_key(p.staff_code) and s.copies=1
 and translate(regexp_replace(normalize(public.cx_key(coalesce(r.data->>'Trạng thái','')),NFD),U&'[\0300-\036f]','','g'),'đ','d') in ('','dang lam viec','dang lam','lam viec','hoat dong')
$$;
create or replace function public.nk_sync_hr_account_role() returns trigger
language plpgsql set search_path=public as $$
declare
 employee public.cx_people;
 position_name text;
 expected_role text;
 previous_role text;
begin
 if new.sheet_name <> 'DM_NHANVIEN' or public.cx_source_unit(new.data) is distinct from 'general' then return new; end if;
 for employee in select p.* from public.cx_people p
  join public.cx_staff_catalog s on s.code=p.staff_code and s.unit=p.unit
  where s.source_id=new.id and s.copies=1 and p.active and not p.admin
  for update of p loop
  position_name:=public.nk_approval_position(employee);
  expected_role:=case position_name when 'PHỤ TRÁCH KSNK CÔNG TY' then 'chief' when 'Phó giám đốc' then 'deputy'
   when 'Trưởng khoa' then 'team' when 'Phó khoa' then 'team' when 'Trưởng phòng' then 'team' when 'Phó phòng' then 'team' when 'Điều dưỡng trưởng' then 'team' when 'Tổ trưởng' then 'team' else 'staff' end;
  previous_role:=coalesce(employee.position_policy,case when employee.legacy_operator then 'chief'
   when employee.team_lead then 'team' else 'staff' end);
  if expected_role<>previous_role then
   update public.cx_people set position_policy=null,legacy_operator=false,team_lead=false,
    team_department=null,managed_departments='{}',can_approve_work=false,work_role_reviewed=false,
    version=gen_random_uuid() where id=employee.id;
  elsif expected_role='team' and employee.team_department is distinct from employee.department
   and public.cx_key(old.data->>'Bộ phận') is distinct from public.cx_key(new.data->>'Bộ phận')
   and public.cx_key(employee.team_department)=public.cx_key(old.data->>'Bộ phận') then
   update public.cx_people set team_department=employee.department,version=gen_random_uuid() where id=employee.id;
  end if;
 end loop;
 return new;
end $$;
CREATE OR REPLACE FUNCTION public.nk_approval_rank(pos text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
 select case pos when 'PHỤ TRÁCH KSNK CÔNG TY' then 6 when 'Phó giám đốc' then 5 when 'Trưởng phòng' then 4 when 'Phó phòng' then 3 when 'Trưởng khoa' then 4 when 'Phó khoa' then 3 when 'Điều dưỡng trưởng' then 2 when 'Tổ trưởng' then 1 when 'Nhân viên' then 0 else -1 end
$function$;

do $brand$
declare original text:=pg_get_functiondef('public.cx_source_changed()'::regprocedure);
begin
 if strpos(original,'hệ thống Đa khoa.')>0 then execute replace(original,'hệ thống Đa khoa.','hệ thống CT BỆNH VIỆN 115.');end if;
end $brand$;
alter table public.ksnk_settings alter column hospital_name set default 'CT BỆNH VIỆN 115';
update public.ksnk_settings set hospital_name='CT BỆNH VIỆN 115',updated_at=now() where id=1 and hospital_name in ('BỆNH VIỆN ĐA KHOA 115 NGHỆ AN','BỆNH VIỆN 115');
update public.cx_people set name='Quản trị CT BỆNH VIỆN 115' where admin and unit='general' and name='Quản trị Bệnh viện Đa khoa';
do $check$
begin
 if public.nk_approval_rank('PHỤ TRÁCH KSNK CÔNG TY')<>6 or public.nk_approval_rank('Phó giám đốc')<>5 or public.nk_approval_rank('Trưởng phòng')<>4 or public.nk_approval_rank('Trưởng khoa')<>4 or public.cx_source_unit('{"Đơn vị":"CT BỆNH VIỆN 115"}'::jsonb) is distinct from 'general' then raise exception 'Kiểm tra vai trò hoặc tên đơn vị không đạt'; end if;
end $check$;
notify pgrst,'reload schema';
