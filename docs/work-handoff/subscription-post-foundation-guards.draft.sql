-- Review-only SQL. Never run against production; execute in an isolated replay.
-- The final rollback is intentional. Generate a reviewed migration only after acceptance.
begin;

-- Reuse the established 092 guard. New tenant tables created after 082 were absent
-- from the original one-time trigger installation. Preserve renewal/reminder flows
-- and the existing attendance replay ledger (its BEFORE INSERT would run even on conflict).
do $coverage$
declare relation_name text;
begin
  foreach relation_name in array array[
    'employee_work_schedules', 'learning_follow_up_targets', 'school_term_averages',
    'school_track_result_history', 'school_track_results', 'staff_attendance_history',
    'staff_attendance_records', 'staff_closure_days', 'staff_leave_periods'
  ] loop
    if to_regclass(format('public.%I', relation_name)) is null then
      raise exception 'SUBSCRIPTION_COVERAGE_EXPECTED_TABLE_MISSING: %', relation_name;
    end if;
    if exists (select 1 from pg_trigger t where t.tgrelid=to_regclass(format('public.%I',relation_name))
                and not t.tgisinternal and t.tgname='school_subscription_write_guard') then
      if not exists (select 1 from pg_trigger t where t.tgrelid=to_regclass(format('public.%I',relation_name))
                and not t.tgisinternal and t.tgname='school_subscription_write_guard'
                and t.tgfoid='private.enforce_school_subscription_write()'::regprocedure
                and t.tgenabled in ('O','A') and t.tgtype=31) then
        raise exception 'SUBSCRIPTION_COVERAGE_UNEXPECTED_GUARD: %', relation_name;
      end if;
    else
      execute format('create trigger school_subscription_write_guard before insert or update or delete on public.%I for each row execute function private.enforce_school_subscription_write()', relation_name);
    end if;
  end loop;
end;
$coverage$;

-- Keep existing finance membership checks; a current, operational subscription is
-- additionally required to manage payroll/staff. Leave payroll_can_view_scope unchanged.
create or replace function public.payroll_can_manage_scope(target_school_id uuid, target_branch_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(private.school_subscription_can_operate(target_school_id),false)
    and case
      when target_branch_id is null then public.has_school_permission(target_school_id,'finance.manage')
      else public.has_branch_permission(target_school_id,target_branch_id,'finance.manage')
    end;
$$;

-- The cron worker executes as a trusted role and hence must explicitly exclude expired
-- schools. Filter both employee and teacher loops; keep existing schedule/leave rules.
create or replace function public.generate_due_staff_absences()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer := 0;
  r record;
  v_local timestamp;
  v_day smallint;
  v_day_name text;
begin
  for r in
    select e.school_id,e.branch_id,e.id employee_id,s.id schedule_id,s.weekday,s.start_time,s.end_time,
      s.unit_kind,s.units,s.schedule_label,coalesce(nullif(sc.timezone,''),'Africa/Algiers') timezone_name
    from public.employee_work_schedules s
    join public.employees e on e.school_id=s.school_id and e.id=s.employee_id and e.status='active'
    join public.schools sc on sc.id=s.school_id and sc.status='active'
    where s.active and coalesce(private.school_subscription_can_operate(s.school_id),false)
  loop
    v_local := timezone(case when exists(select 1 from pg_timezone_names z where z.name=r.timezone_name)
      then r.timezone_name else 'Africa/Algiers' end, now());
    v_day := extract(dow from v_local)::smallint;
    if v_day<>r.weekday or v_local::date + r.end_time + interval '30 minutes' > v_local then continue; end if;
    if exists(select 1 from public.staff_closure_days c where c.school_id=r.school_id
      and c.closure_date=v_local::date and (c.branch_id is null or c.branch_id is not distinct from r.branch_id)) then continue; end if;
    if exists(select 1 from public.staff_leave_periods l where l.school_id=r.school_id
      and l.payee_kind='employee' and l.employee_id=r.employee_id and l.status='approved'
      and v_local::date between l.start_date and l.end_date) then continue; end if;
    if exists(select 1 from public.staff_attendance_records a where a.school_id=r.school_id
      and a.employee_id=r.employee_id and a.attendance_date=v_local::date
      and (r.unit_kind='day' or a.session_label=r.schedule_label)) then continue; end if;
    insert into public.staff_attendance_records(school_id,branch_id,payee_kind,employee_id,attendance_date,
      unit_kind,units,status,session_label,note,recorded_by)
    values(r.school_id,r.branch_id,'employee',r.employee_id,v_local::date,r.unit_kind,0,'absent',
      r.schedule_label,'غياب آلي بعد انتهاء الدوام المجدول',null)
    on conflict do nothing;
    if found then v_count:=v_count+1; end if;
  end loop;

  for r in
    select c.school_id,c.branch_id,c.id class_id,c.name class_name,t.id teacher_id,
      coalesce(c.start_time,d.start_time) start_time,coalesce(c.end_time,d.end_time) end_time,
      case when cardinality(c.study_days)>0 then c.study_days else coalesce(d.study_days,'{}'::text[]) end study_days,
      coalesce(nullif(sc.timezone,''),'Africa/Algiers') timezone_name
    from public.classes c
    join public.class_teachers ct on ct.school_id=c.school_id and ct.branch_id=c.branch_id
      and ct.class_id=c.id and ct.status='active'
    join public.teachers t on t.school_id=ct.school_id and t.id=ct.teacher_id and t.status='active'
    left join public.duwams d on d.school_id=c.school_id and d.branch_id=c.branch_id and d.id=c.duwam_id and d.status='active'
    join public.schools sc on sc.id=c.school_id and sc.status='active'
    where c.status='active' and coalesce(c.start_time,d.start_time) is not null
      and coalesce(c.end_time,d.end_time) is not null
      and coalesce(private.school_subscription_can_operate(c.school_id),false)
  loop
    v_local := timezone(case when exists(select 1 from pg_timezone_names z where z.name=r.timezone_name)
      then r.timezone_name else 'Africa/Algiers' end, now());
    v_day := extract(dow from v_local)::smallint;
    v_day_name := case v_day when 0 then 'sunday' when 1 then 'monday' when 2 then 'tuesday'
      when 3 then 'wednesday' when 4 then 'thursday' when 5 then 'friday' else 'saturday' end;
    if not (v_day_name=any(r.study_days)) or v_local::date + r.end_time + interval '30 minutes' > v_local then continue; end if;
    if exists(select 1 from public.staff_closure_days c where c.school_id=r.school_id
      and c.closure_date=v_local::date and (c.branch_id is null or c.branch_id is not distinct from r.branch_id)) then continue; end if;
    if exists(select 1 from public.staff_leave_periods l where l.school_id=r.school_id
      and l.payee_kind='teacher' and l.teacher_id=r.teacher_id and l.status='approved'
      and v_local::date between l.start_date and l.end_date) then continue; end if;
    if exists(select 1 from public.staff_attendance_records a where a.school_id=r.school_id
      and a.teacher_id=r.teacher_id and a.attendance_date=v_local::date
      and a.unit_kind='session' and a.session_label=r.class_name) then continue; end if;
    insert into public.staff_attendance_records(school_id,branch_id,payee_kind,teacher_id,attendance_date,
      unit_kind,units,status,session_label,note,recorded_by)
    values(r.school_id,r.branch_id,'teacher',r.teacher_id,v_local::date,'session',0,'absent',
      r.class_name,'غياب آلي بعد انتهاء الحصة المجدولة',null)
    on conflict do nothing;
    if found then v_count:=v_count+1; end if;
  end loop;
  return v_count;
end;
$$;

-- Preserve the worker's existing least-privilege RPC contract; do not reschedule cron.
revoke all on function public.generate_due_staff_absences() from public,anon,authenticated;
grant execute on function public.generate_due_staff_absences() to service_role;

-- Review-time metadata checks run before rollback. This proves wiring if executed,
-- not the end-to-end expiry behavior (see the acceptance matrix in the handoff).
do $assertions$
declare guard_count int;
begin
  select count(*) into guard_count from pg_trigger t join pg_class c on c.oid=t.tgrelid
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in (
    'employee_work_schedules','learning_follow_up_targets','school_term_averages',
    'school_track_result_history','school_track_results','staff_attendance_history',
    'staff_attendance_records','staff_closure_days','staff_leave_periods')
  and t.tgname='school_subscription_write_guard' and not t.tgisinternal
  and t.tgfoid='private.enforce_school_subscription_write()'::regprocedure
  and t.tgenabled in ('O','A') and t.tgtype=31;
  if guard_count <> 9 then raise exception 'SUBSCRIPTION_COVERAGE_INCOMPLETE: %',guard_count; end if;
  if has_function_privilege('anon','public.generate_due_staff_absences()','EXECUTE')
     or has_function_privilege('authenticated','public.generate_due_staff_absences()','EXECUTE')
     or not has_function_privilege('service_role','public.generate_due_staff_absences()','EXECUTE') then
    raise exception 'STAFF_ABSENCE_WORKER_GRANTS_INVALID';
  end if;
end;
$assertions$;

rollback;
