-- REVIEW DRAFT. Not a migration. Do not deploy standalone.
-- Current academic mutation policies are unchanged until all write paths and UI are integrated.
begin;
create schema if not exists academic_private;
revoke all on schema academic_private from public, anon, authenticated;

create table academic_private.substitutions (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.schools(id),
 branch_id uuid not null references public.branches(id),
 class_id uuid not null references public.classes(id),
 absent_teacher_id uuid not null references public.teachers(id),
 substitute_profile_id uuid not null references public.profiles(id),
 absence_record_id uuid not null references public.staff_attendance_records(id),
 session_date date not null,
 starts_at timestamptz not null,
 ends_at timestamptz not null,
 allow_attendance boolean not null default false,
 allow_memorization boolean not null default false,
 reason text not null check (char_length(btrim(reason)) between 1 and 500),
 approved_by uuid not null references public.profiles(id),
 created_at timestamptz not null default now(),
 revoked_at timestamptz,
 revoked_by uuid references public.profiles(id),
 revocation_reason text,
 check (allow_attendance or allow_memorization),
 check (ends_at > starts_at),
 check ((starts_at at time zone 'Africa/Algiers')::date = session_date),
 check ((ends_at at time zone 'Africa/Algiers')::date = session_date),
 check ((revoked_at is null and revoked_by is null and revocation_reason is null) or
        (revoked_at is not null and revoked_by is not null and char_length(btrim(revocation_reason)) between 1 and 500))
);
-- Attendance currently has one row per class/day; forbid simultaneous
-- alternative assignments until explicit per-session identities exist.
create unique index substitutions_unrevoked_class_date
 on academic_private.substitutions(school_id,branch_id,class_id,session_date)
 where revoked_at is null;
alter table academic_private.substitutions enable row level security;
revoke all on academic_private.substitutions from public, anon, authenticated;

-- Private, scoped evaluator. Not itself an API and not a substitute for
-- integrating every mutation RPC, trigger and policy. Return the grant ID
-- so callers can attach the actual actor and grant to immutable audit events.
create function academic_private.active_substitution(
 p_school uuid,p_branch uuid,p_class uuid,p_date date,p_action text
) returns uuid language sql stable security definer set search_path = '' as $$
 select s.id
 from academic_private.substitutions s
 join public.classes c on c.id=s.class_id and c.school_id=s.school_id
   and c.branch_id=s.branch_id and c.status='active'
 join public.teachers t on t.id=s.absent_teacher_id and t.school_id=s.school_id
   and t.branch_id=s.branch_id and t.status='active'
 join public.class_teachers ct on ct.teacher_id=t.id and ct.school_id=s.school_id
   and ct.branch_id=s.branch_id and ct.class_id=s.class_id and ct.status='active'
 join public.staff_attendance_records ar on ar.id=s.absence_record_id
   and ar.school_id=s.school_id and ar.branch_id=s.branch_id
   and ar.teacher_id=t.id and ar.attendance_date=s.session_date
   and ar.payee_kind='teacher' and ar.status in ('absent','leave')
   and ar.unit_kind='day'
 where auth.uid() is not null and public.current_profile_is_active()
   and private.school_subscription_can_operate(p_school)
   and s.substitute_profile_id=auth.uid()
   and t.profile_id is distinct from auth.uid()
   and s.school_id=p_school and s.branch_id=p_branch and s.class_id=p_class
   and s.session_date=p_date and s.revoked_at is null
   and statement_timestamp() >= s.starts_at and statement_timestamp() < s.ends_at
   and ((p_action='attendance' and s.allow_attendance)
     or (p_action='memorization' and s.allow_memorization))
   and exists (
     select 1 from public.school_memberships m
     join public.membership_roles mr on mr.membership_id=m.id and mr.school_id=m.school_id
     join public.roles r on r.id=mr.role_id and r.school_id=m.school_id and r.status='active'
     where m.school_id=s.school_id and m.profile_id=auth.uid() and m.status='active'
       and (mr.branch_id is null or mr.branch_id=s.branch_id)
       and r.code in ('teacher','school_admin','branch_manager','academic_supervisor')
   )
 limit 1
$$;
revoke all on function academic_private.active_substitution(uuid,uuid,uuid,date,text) from public,anon,authenticated;

-- Issuance and revocation endpoints. Strict initial scope: a documented
-- whole-day absence and one scheduled class/day. Session-level absence needs
-- a structured session reference rather than matching a free-text label.
create function academic_private.is_substitution_manager(p_school uuid,p_branch uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.current_profile_is_active()
 and exists (
  select 1 from public.school_memberships m
  join public.membership_roles mr on mr.school_id=m.school_id and mr.membership_id=m.id
  join public.roles r on r.school_id=mr.school_id and r.id=mr.role_id and r.status='active'
  where m.school_id=p_school and m.profile_id=auth.uid() and m.status='active'
    and (mr.branch_id is null or mr.branch_id=p_branch)
    and r.code in ('school_admin','branch_manager')
 )
$$;
revoke all on function academic_private.is_substitution_manager(uuid,uuid) from public,anon,authenticated;

create function public.issue_academic_substitution(
 target_school_id uuid,target_branch_id uuid,target_class_id uuid,
 target_absence_record_id uuid,target_substitute_profile_id uuid,
 target_session_date date,target_allow_attendance boolean,
 target_allow_memorization boolean,target_reason text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 c public.classes%rowtype;
 a public.staff_attendance_records%rowtype;
 v_teacher_profile uuid;
 v_days text[];
 v_start time;
 v_end time;
 v_starts timestamptz;
 v_ends timestamptz;
 v_id uuid;
begin
 if not academic_private.is_substitution_manager(target_school_id,target_branch_id) then
  raise exception using errcode='42501',message='SUBSTITUTION_MANAGER_REQUIRED';
 end if;
 if not coalesce(private.school_subscription_can_operate(target_school_id),false) then
  raise exception using errcode='42501',message='SUBSTITUTION_SUBSCRIPTION_REQUIRED';
 end if;
 if target_session_date is null or target_session_date < (statement_timestamp() at time zone 'Africa/Algiers')::date
    or not (coalesce(target_allow_attendance,false) or coalesce(target_allow_memorization,false))
    or target_reason is null or char_length(btrim(target_reason)) not between 1 and 500
    or target_substitute_profile_id is null then
  raise exception using errcode='22023',message='SUBSTITUTION_INVALID_INPUT';
 end if;
 select * into c from public.classes
 where id=target_class_id and school_id=target_school_id and branch_id=target_branch_id
 and status='active' for update;
 if not found then
  raise exception using errcode='22023',message='SUBSTITUTION_SCHEDULE_REQUIRED';
 end if;
 -- Match the existing school timetable: class-specific values take
 -- precedence over the active managed duwam.
 select case when cardinality(c.study_days)>0 then c.study_days else d.study_days end,
   coalesce(c.start_time,d.start_time),coalesce(c.end_time,d.end_time)
 into v_days,v_start,v_end
 from (select 1) seed
 left join public.duwams d on d.id=c.duwam_id and d.school_id=c.school_id
   and d.branch_id=c.branch_id and d.status='active';
 if v_start is null or v_end is null or v_end<=v_start or coalesce(cardinality(v_days),0)=0 then
  raise exception using errcode='22023',message='SUBSTITUTION_SCHEDULE_REQUIRED';
 end if;
 if not coalesce((case extract(dow from target_session_date)::int
  when 0 then 'sunday' when 1 then 'monday' when 2 then 'tuesday'
  when 3 then 'wednesday' when 4 then 'thursday' when 5 then 'friday'
  when 6 then 'saturday' end)=any(v_days),false) then
  raise exception using errcode='22023',message='SUBSTITUTION_NOT_STUDY_DAY';
 end if;
 v_starts := (target_session_date+v_start) at time zone 'Africa/Algiers';
 v_ends := (target_session_date+v_end) at time zone 'Africa/Algiers';
 if v_ends<=statement_timestamp() then
  raise exception using errcode='22023',message='SUBSTITUTION_SESSION_ENDED';
 end if;
 select * into a from public.staff_attendance_records
 where id=target_absence_record_id and school_id=target_school_id and branch_id=target_branch_id
 and attendance_date=target_session_date and payee_kind='teacher'
 and status in ('absent','leave') and unit_kind='day' for share;
 if not found then
  raise exception using errcode='42501',message='SUBSTITUTION_CONFIRMED_ABSENCE_REQUIRED';
 end if;
 select t.profile_id into v_teacher_profile
 from public.teachers t join public.class_teachers ct on ct.teacher_id=t.id
 and ct.school_id=t.school_id and ct.branch_id=t.branch_id
 where t.id=a.teacher_id and t.school_id=target_school_id and t.branch_id=target_branch_id
 and t.status='active' and ct.class_id=target_class_id and ct.status='active';
 if not found or v_teacher_profile is not distinct from target_substitute_profile_id then
  raise exception using errcode='42501',message='SUBSTITUTION_TEACHER_INVALID';
 end if;
 -- First phase deliberately refuses multi-teacher classes: co-teacher absence
 -- and availability policy must be implemented before granting broader access.
 if exists (select 1 from public.class_teachers ct
  join public.teachers t on t.id=ct.teacher_id and t.school_id=ct.school_id and t.branch_id=ct.branch_id
  where ct.school_id=target_school_id and ct.branch_id=target_branch_id
  and ct.class_id=target_class_id and ct.status='active' and t.status='active'
  and ct.teacher_id<>a.teacher_id) then
  raise exception using errcode='42501',message='SUBSTITUTION_COTEACHER_REVIEW_REQUIRED';
 end if;
 if not exists (select 1 from public.profiles p where p.id=target_substitute_profile_id and p.status='active') or not exists (
  select 1 from public.school_memberships m
  join public.membership_roles mr on mr.membership_id=m.id and mr.school_id=m.school_id
  join public.roles r on r.id=mr.role_id and r.school_id=m.school_id and r.status='active'
  where m.school_id=target_school_id and m.profile_id=target_substitute_profile_id
    and m.status='active' and (mr.branch_id is null or mr.branch_id=target_branch_id)
    and r.code in ('teacher','school_admin','branch_manager','academic_supervisor')
    and (r.code<>'teacher' or exists (
     select 1 from public.teachers t where t.school_id=m.school_id
     and t.branch_id=target_branch_id and t.profile_id=m.profile_id and t.status='active'))
 ) then
  raise exception using errcode='42501',message='SUBSTITUTION_RECIPIENT_INELIGIBLE';
 end if;
 -- Serialize assignments to the same substitute, including across classes.
 perform pg_advisory_xact_lock(hashtextextended(target_substitute_profile_id::text,0));
 if exists (select 1 from academic_private.substitutions s
  where s.substitute_profile_id=target_substitute_profile_id and s.revoked_at is null
    and s.starts_at<v_ends and s.ends_at>v_starts) then
  raise exception using errcode='23505',message='SUBSTITUTION_OVERLAP';
 end if;
 insert into academic_private.substitutions (
  school_id,branch_id,class_id,absent_teacher_id,substitute_profile_id,absence_record_id,
  session_date,starts_at,ends_at,allow_attendance,allow_memorization,reason,approved_by
 ) values (target_school_id,target_branch_id,target_class_id,a.teacher_id,target_substitute_profile_id,a.id,
  target_session_date,v_starts,v_ends,coalesce(target_allow_attendance,false),
  coalesce(target_allow_memorization,false),btrim(target_reason),auth.uid())
 returning id into v_id;
 return v_id;
end;
$$;
revoke all on function public.issue_academic_substitution(uuid,uuid,uuid,uuid,uuid,date,boolean,boolean,text) from public,anon,authenticated;
grant execute on function public.issue_academic_substitution(uuid,uuid,uuid,uuid,uuid,date,boolean,boolean,text) to authenticated;

create function public.revoke_academic_substitution(target_id uuid,target_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare s academic_private.substitutions%rowtype;
begin
 if target_reason is null or char_length(btrim(target_reason)) not between 1 and 500 then
  raise exception using errcode='22023',message='SUBSTITUTION_REASON_REQUIRED';
 end if;
 select * into s from academic_private.substitutions where id=target_id for update;
 if not found or not academic_private.is_substitution_manager(s.school_id,s.branch_id) then
  raise exception using errcode='42501',message='SUBSTITUTION_MANAGER_REQUIRED';
 end if;
 if s.revoked_at is not null then return false; end if;
 update academic_private.substitutions set revoked_at=statement_timestamp(),
 revoked_by=auth.uid(),revocation_reason=btrim(target_reason) where id=s.id;
 return true;
end;
$$;
revoke all on function public.revoke_academic_substitution(uuid,text) from public,anon,authenticated;
grant execute on function public.revoke_academic_substitution(uuid,text) to authenticated;

-- Read-only probe for UI; actual mutation guards must call the private
-- evaluator independently, never trust this result from the browser.
create function public.has_active_academic_substitution(
 target_school_id uuid,target_branch_id uuid,target_class_id uuid,
 target_session_date date,target_action text
) returns boolean language sql stable security definer set search_path='' as $$
 select academic_private.active_substitution(target_school_id,target_branch_id,target_class_id,target_session_date,target_action) is not null
$$;
revoke all on function public.has_active_academic_substitution(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function public.has_active_academic_substitution(uuid,uuid,uuid,date,text) to authenticated;

-- Manager workspace: derive candidate identifiers and names on the server,
-- never accept a browser-supplied membership or arbitrary profile list.
create function public.get_academic_substitution_workspace(
 target_school_id uuid,target_branch_id uuid,target_session_date date
) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not academic_private.is_substitution_manager(target_school_id,target_branch_id) then
  raise exception using errcode='42501',message='SUBSTITUTION_MANAGER_REQUIRED';
 end if;
 if target_session_date is null then
  raise exception using errcode='22023',message='SUBSTITUTION_INVALID_INPUT';
 end if;
 return jsonb_build_object(
 'absences',coalesce((
  select jsonb_agg(jsonb_build_object('id',a.id,'teacherId',t.id,
    'teacherName',concat_ws(' ',t.first_name,t.last_name),'classId',c.id,'className',c.name)
    order by t.last_name,t.first_name,c.name)
  from public.staff_attendance_records a
  join public.teachers t on t.id=a.teacher_id and t.school_id=a.school_id
    and t.branch_id=a.branch_id and t.status='active'
  join public.class_teachers ct on ct.teacher_id=t.id and ct.school_id=t.school_id
    and ct.branch_id=t.branch_id and ct.status='active'
  join public.classes c on c.id=ct.class_id and c.school_id=ct.school_id
    and c.branch_id=ct.branch_id and c.status='active'
  where a.school_id=target_school_id and a.branch_id=target_branch_id
    and a.attendance_date=target_session_date and a.payee_kind='teacher'
    and a.unit_kind='day' and a.status in ('absent','leave')
 ),'[]'::jsonb),
 'candidates',coalesce((
  select jsonb_agg(jsonb_build_object('profileId',q.id,'name',q.full_name,'role',q.role_code)
    order by q.full_name,q.id,q.role_code)
  from (
   select distinct p.id,p.full_name,r.code as role_code
   from public.school_memberships m
   join public.profiles p on p.id=m.profile_id and p.status='active'
   join public.membership_roles mr on mr.membership_id=m.id and mr.school_id=m.school_id
   join public.roles r on r.id=mr.role_id and r.school_id=m.school_id and r.status='active'
   where m.school_id=target_school_id and m.status='active'
    and (mr.branch_id is null or mr.branch_id=target_branch_id)
    and r.code in ('teacher','school_admin','branch_manager','academic_supervisor')
    and (r.code<>'teacher' or exists (select 1 from public.teachers t
      where t.school_id=m.school_id and t.branch_id=target_branch_id
        and t.profile_id=p.id and t.status='active'))
  ) q
 ),'[]'::jsonb),
 'assignments',coalesce((
  select jsonb_agg(jsonb_build_object('id',s.id,'className',c.name,
    'teacherName',concat_ws(' ',t.first_name,t.last_name),'substituteName',p.full_name,
    'startsAt',s.starts_at,'endsAt',s.ends_at,'allowAttendance',s.allow_attendance,
    'allowMemorization',s.allow_memorization,'reason',s.reason,'revokedAt',s.revoked_at,
    'status',case when s.revoked_at is not null then 'revoked'
      when statement_timestamp()>=s.ends_at then 'expired'
      when a.status not in ('absent','leave') then 'invalidated'
      when statement_timestamp()<s.starts_at then 'scheduled' else 'active' end)
    order by s.created_at desc)
  from academic_private.substitutions s
  join public.classes c on c.id=s.class_id and c.school_id=s.school_id and c.branch_id=s.branch_id
  join public.teachers t on t.id=s.absent_teacher_id and t.school_id=s.school_id and t.branch_id=s.branch_id
  join public.profiles p on p.id=s.substitute_profile_id
  join public.staff_attendance_records a on a.id=s.absence_record_id
  where s.school_id=target_school_id and s.branch_id=target_branch_id and s.session_date=target_session_date
 ),'[]'::jsonb)
 );
end;
$$;
revoke all on function public.get_academic_substitution_workspace(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.get_academic_substitution_workspace(uuid,uuid,date) to authenticated;

-- Date-aware mutation boundary for attendance and memorization. This is
-- deliberately separate from the existing class-level read/scope helpers.
-- No administrative permission by itself is sufficient for this predicate.
create function academic_private.can_write_academic_session(
 p_school uuid,p_branch uuid,p_class uuid,p_date date,p_action text,
 p_teacher uuid default null
) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.current_profile_is_active()
 and private.school_subscription_can_operate(p_school)
 and p_date is not null and p_action in ('attendance','memorization')
 and exists (select 1 from public.classes c
  where c.school_id=p_school and c.branch_id=p_branch and c.id=p_class and c.status='active')
 and (
  exists (
   select 1 from public.school_memberships m
   join public.membership_roles mr on mr.school_id=m.school_id and mr.membership_id=m.id
   join public.roles r on r.school_id=mr.school_id and r.id=mr.role_id and r.status='active' and r.code='teacher'
   join public.role_permissions rp on rp.school_id=r.school_id and rp.role_id=r.id
   join public.permissions perm on perm.id=rp.permission_id and perm.code=p_action||'.manage'
   join public.teachers t on t.school_id=m.school_id and t.branch_id=p_branch
      and t.profile_id=m.profile_id and t.status='active'
   join public.class_teachers ct on ct.school_id=t.school_id and ct.branch_id=t.branch_id
      and ct.teacher_id=t.id and ct.class_id=p_class and ct.status='active'
   where m.school_id=p_school and m.profile_id=auth.uid() and m.status='active'
      and (mr.branch_id is null or mr.branch_id=p_branch)
      and (p_teacher is null or p_teacher=t.id)
      and not exists (
       select 1 from academic_private.substitutions s
       join public.staff_attendance_records a on a.id=s.absence_record_id
         and a.school_id=s.school_id and a.branch_id=s.branch_id
         and a.teacher_id=s.absent_teacher_id and a.attendance_date=s.session_date
         and a.payee_kind='teacher' and a.status in ('absent','leave')
       where s.school_id=p_school and s.branch_id=p_branch and s.class_id=p_class
        and s.session_date=p_date and s.absent_teacher_id=t.id and s.revoked_at is null
        and ((p_action='attendance' and s.allow_attendance) or
             (p_action='memorization' and s.allow_memorization))
      )
  )
  or exists (select 1 from academic_private.substitutions s
    where s.id=academic_private.active_substitution(p_school,p_branch,p_class,p_date,p_action)
      and (p_teacher is null or p_teacher=s.absent_teacher_id))
 )
$$;
revoke all on function academic_private.can_write_academic_session(uuid,uuid,uuid,date,text,uuid) from public,anon,authenticated;

-- Private transaction-bound authorization for the already deployed paper import.
-- An authenticated client cannot create this row or call the inner import.
-- Only the existing reviewed sheet is eligible; ordinary direct writes remain denied.
create table academic_private.paper_import_context(
 backend_pid integer not null,
 transaction_id bigint not null,
 actor_id uuid not null,
 sheet_id uuid not null references excellence_private.paper_followup_sheets(id),
 primary key(backend_pid,transaction_id,actor_id)
);
alter table academic_private.paper_import_context enable row level security;
revoke all on academic_private.paper_import_context from public,anon,authenticated;

create function academic_private.paper_import_sheet(
 p_school uuid,p_branch uuid,p_class uuid,p_date date,p_teacher uuid,p_student uuid
) returns uuid language sql stable security definer set search_path='' as $$
 select p.id from academic_private.paper_import_context ctx
 join excellence_private.paper_followup_sheets p on p.id=ctx.sheet_id
 where ctx.backend_pid=pg_backend_pid() and ctx.transaction_id=txid_current()
 and ctx.actor_id=auth.uid() and p.committed_at is null
 and p.school_id=p_school and p.branch_id=p_branch and p.class_id=p_class and p.session_date=p_date
 and (p_teacher is null or p.teacher_id=p_teacher)
 and (p_student is null or exists(select 1 from jsonb_array_elements(p.roster) x where x->>'id'=p_student::text))
 and excellence_private.can_manage_paper_followup(p_school,p_branch,p_class)
 and private.school_subscription_can_operate(p_school)
$$;
revoke all on function academic_private.paper_import_sheet(uuid,uuid,uuid,date,uuid,uuid) from public,anon,authenticated;

-- Keep the original import checks, idempotency, notification triggers and audit.
alter function public.commit_paper_followup_sheet(uuid,uuid,text,jsonb) set schema academic_private;
revoke all on function academic_private.commit_paper_followup_sheet(uuid,uuid,text,jsonb) from public,anon,authenticated;
create function public.commit_paper_followup_sheet(target_school_id uuid,target_sheet_id uuid,target_digest text,target_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p excellence_private.paper_followup_sheets%rowtype; v_result jsonb;
begin
 select * into p from excellence_private.paper_followup_sheets where school_id=target_school_id and id=target_sheet_id for update;
 if not found or auth.uid() is null or not coalesce(excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id),false)
 or not coalesce(private.school_subscription_can_operate(p.school_id),false)
 then raise exception using errcode='42501',message='PAPER_FOLLOWUP_DENIED';end if;
 insert into academic_private.paper_import_context(backend_pid,transaction_id,actor_id,sheet_id)
 values(pg_backend_pid(),txid_current(),auth.uid(),p.id);
 v_result:=academic_private.commit_paper_followup_sheet(target_school_id,target_sheet_id,target_digest,target_rows);
 delete from academic_private.paper_import_context where backend_pid=pg_backend_pid() and transaction_id=txid_current() and actor_id=auth.uid();
 return v_result;
end;$$;
revoke all on function public.commit_paper_followup_sheet(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.commit_paper_followup_sheet(uuid,uuid,text,jsonb) to authenticated;

-- Audit only delegated writes, with no copied student names, notes or assessment values.
create table academic_private.delegated_write_audit(
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.schools(id),
 branch_id uuid not null references public.branches(id),
 class_id uuid not null references public.classes(id),
 actor_id uuid not null references public.profiles(id),
 session_date date not null,
 action text not null check(action in ('attendance','memorization')),
 entity_table text not null check(entity_table in ('attendance_sessions','attendance_records','memorization_records','memorization_follow_up_notes')),
 entity_id uuid not null,
 operation text not null check(operation in ('INSERT','UPDATE','DELETE')),
 substitution_id uuid references academic_private.substitutions(id),
 paper_sheet_id uuid references excellence_private.paper_followup_sheets(id),
 occurred_at timestamptz not null default statement_timestamp(),
 check(num_nonnulls(substitution_id,paper_sheet_id)=1)
);
alter table academic_private.delegated_write_audit enable row level security;
revoke all on academic_private.delegated_write_audit from public,anon,authenticated;

-- Use an AFTER trigger so existing BEFORE triggers have already resolved
-- canonical scope/identity fields. Failure rolls back the entire mutation,
-- including notifications and audit, even through SECURITY DEFINER RPCs.
create function academic_private.enforce_academic_session_write()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 old_row jsonb;
 new_row jsonb;
 row_value jsonb;
 v_school uuid;
 v_branch uuid;
 v_class uuid;
 v_date date;
 v_teacher uuid;
 v_action text;
 v_sheet uuid;
 v_grant uuid;
 v_student uuid;
begin
 -- No implicit bypass for missing auth.uid(), including service-role calls.
 -- Legitimate system jobs must be separately reviewed before deployment.
 if tg_op<>'INSERT' then old_row:=to_jsonb(old); end if;
 if tg_op<>'DELETE' then new_row:=to_jsonb(new); end if;
 foreach row_value in array array[old_row,new_row] loop
  if row_value is null then continue; end if;
  v_school:=(row_value->>'school_id')::uuid;
  v_branch:=(row_value->>'branch_id')::uuid;
  v_class:=(row_value->>'class_id')::uuid;
  v_teacher:=null;
  if tg_table_name='attendance_sessions' then
   v_action:='attendance'; v_date:=(row_value->>'session_date')::date;
  elsif tg_table_name='attendance_records' then
   v_action:='attendance';
   select session_date into v_date from public.attendance_sessions
     where id=(row_value->>'session_id')::uuid and school_id=v_school
       and branch_id=v_branch and class_id=v_class;
  elsif tg_table_name='memorization_records' then
   v_action:='memorization'; v_date:=(row_value->>'record_date')::date;
   v_teacher:=(row_value->>'teacher_id')::uuid;
  elsif tg_table_name='memorization_follow_up_notes' then
   v_action:='memorization'; v_date:=(row_value->>'observed_on')::date;
   v_teacher:=(row_value->>'teacher_id')::uuid;
  else
   raise exception using errcode='42501',message='ACADEMIC_WRITE_SCOPE_UNKNOWN';
  end if;
  v_student:=nullif(row_value->>'student_id','')::uuid;
  -- Paper import is INSERT only, never a general correction or deletion right.
  v_sheet:=null;
  if tg_op='INSERT' and tg_table_name<>'memorization_follow_up_notes' then
   v_sheet:=academic_private.paper_import_sheet(v_school,v_branch,v_class,v_date,v_teacher,v_student);
  end if;
  if v_sheet is null and not coalesce(academic_private.can_write_academic_session(
     v_school,v_branch,v_class,v_date,v_action,v_teacher),false) then
    raise exception using errcode='42501',message='ACADEMIC_SUBSTITUTION_REQUIRED';
  end if;
  v_grant:=null;
  if v_sheet is null then
   v_grant:=academic_private.active_substitution(v_school,v_branch,v_class,v_date,v_action);
  end if;
  -- One audit record per mutation, using NEW (or OLD on DELETE).
  if (v_sheet is not null or v_grant is not null) and ((tg_op='DELETE' and row_value=old_row) or (tg_op<>'DELETE' and row_value=new_row)) then
   insert into academic_private.delegated_write_audit(school_id,branch_id,class_id,actor_id,session_date,action,entity_table,entity_id,operation,substitution_id,paper_sheet_id)
   values(v_school,v_branch,v_class,auth.uid(),v_date,v_action,tg_table_name,(row_value->>'id')::uuid,tg_op,v_grant,v_sheet);
  end if;
 end loop;
 return null;
end;
$$;
revoke all on function academic_private.enforce_academic_session_write() from public,anon,authenticated;

-- Install only in isolated integration tests until existing RLS, teacher
-- identity preparation, class/student roster discovery, follow-up APIs,
-- correction workflow and legitimate system jobs are adapted. These guards
-- would otherwise reject some valid substitute operations.
create trigger academic_attendance_session_guard after insert or update or delete on public.attendance_sessions
 for each row execute function academic_private.enforce_academic_session_write();
create trigger academic_attendance_record_guard after insert or update or delete on public.attendance_records
 for each row execute function academic_private.enforce_academic_session_write();
create trigger academic_memorization_record_guard after insert or update or delete on public.memorization_records
 for each row execute function academic_private.enforce_academic_session_write();
create trigger academic_memorization_follow_up_guard after insert or update or delete on public.memorization_follow_up_notes
 for each row execute function academic_private.enforce_academic_session_write();

-- Remaining gates: weekday/timetable verification, session-level absence,
-- substitute profile status and overlapping regular teaching assignments,
-- protected mutation integration, append-only academic grant audit, list/UI,
-- and isolated behavioral SQL tests. Do not remove rollback yet.
rollback;
