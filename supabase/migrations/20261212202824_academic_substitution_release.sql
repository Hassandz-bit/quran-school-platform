-- Issue #210: reviewed academic lifecycle release. Apply in timestamp order.
begin;
create schema if not exists academic_private;
revoke all on schema academic_private from public, anon, authenticated;
-- Operational rollback disables new authority without erasing grants or audit.
create table academic_private.release_control (
 singleton boolean primary key default true check(singleton),
 substitution_enabled boolean not null default true,
 deletion_enabled boolean not null default false
);
insert into academic_private.release_control default values;
alter table academic_private.release_control enable row level security;
revoke all on academic_private.release_control from public,anon,authenticated;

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

-- A session attendance label is accepted only when it resolves to exactly
-- one active assignment of the absent teacher in that branch. The grant
-- persists the explicit class UUID, not merely the label.
create function academic_private.absence_matches_class(p_absence uuid,p_class uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
  select 1 from public.staff_attendance_records a
  join public.classes c on c.id=p_class and c.school_id=a.school_id and c.branch_id=a.branch_id and c.status='active'
  join public.class_teachers ct on ct.class_id=c.id and ct.school_id=c.school_id and ct.branch_id=c.branch_id
    and ct.teacher_id=a.teacher_id and ct.status='active'
  where a.id=p_absence and a.payee_kind='teacher' and a.status in ('absent','leave')
  and (a.unit_kind='day' or (a.unit_kind='session' and a.session_label=c.name
    and (select count(*) from public.class_teachers ct2 join public.classes c2 on c2.id=ct2.class_id
    and c2.school_id=ct2.school_id and c2.branch_id=ct2.branch_id and c2.status='active'
    where ct2.school_id=a.school_id and ct2.branch_id=a.branch_id and ct2.teacher_id=a.teacher_id
      and ct2.status='active' and c2.name=a.session_label)=1))
 )
$$;
revoke all on function academic_private.absence_matches_class(uuid,uuid) from public,anon,authenticated;

-- Refuse a conflicting regular class in any school where the substitute
-- teaches. Missing timetable fields on a possible study day fail closed.
create function academic_private.has_regular_timetable_conflict(p_profile uuid,p_date date,p_start time,p_end time)
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
  select 1 from public.teachers t
  join public.class_teachers ct on ct.teacher_id=t.id and ct.school_id=t.school_id and ct.branch_id=t.branch_id and ct.status='active'
  join public.classes c on c.id=ct.class_id and c.school_id=ct.school_id and c.branch_id=ct.branch_id and c.status='active'
  left join public.duwams d on d.id=c.duwam_id and d.school_id=c.school_id and d.branch_id=c.branch_id and d.status='active'
  cross join lateral (select case when cardinality(c.study_days)>0 then c.study_days else d.study_days end as days,
    coalesce(c.start_time,d.start_time) as start_time,coalesce(c.end_time,d.end_time) as end_time) schedule
  where t.profile_id=p_profile and t.status='active'
  and (coalesce(cardinality(schedule.days),0)=0 or
    (case extract(dow from p_date)::int when 0 then 'sunday' when 1 then 'monday' when 2 then 'tuesday'
    when 3 then 'wednesday' when 4 then 'thursday' when 5 then 'friday' when 6 then 'saturday' end)=any(schedule.days))
  and (schedule.start_time is null or schedule.end_time is null or schedule.end_time<=schedule.start_time
    or (schedule.start_time<p_end and schedule.end_time>p_start))
 )
$$;
revoke all on function academic_private.has_regular_timetable_conflict(uuid,date,time,time) from public,anon,authenticated;

-- A grant must still describe the exact current timetable and sole teacher.
create function academic_private.substitution_schedule_matches(p_school uuid,p_branch uuid,p_class uuid,p_teacher uuid,p_date date,p_starts timestamptz,p_ends timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.classes c
  left join public.duwams d on d.id=c.duwam_id and d.school_id=c.school_id and d.branch_id=c.branch_id and d.status='active'
  where c.id=p_class and c.school_id=p_school and c.branch_id=p_branch and c.status='active'
  and (case extract(dow from p_date)::int when 0 then 'sunday' when 1 then 'monday' when 2 then 'tuesday' when 3 then 'wednesday' when 4 then 'thursday' when 5 then 'friday' when 6 then 'saturday' end)=any(case when cardinality(c.study_days)>0 then c.study_days else d.study_days end)
  and ((p_date+coalesce(c.start_time,d.start_time)) at time zone 'Africa/Algiers')=p_starts
  and ((p_date+coalesce(c.end_time,d.end_time)) at time zone 'Africa/Algiers')=p_ends
  and not exists(select 1 from public.class_teachers ct join public.teachers t on t.id=ct.teacher_id and t.school_id=ct.school_id and t.branch_id=ct.branch_id and t.status='active' where ct.school_id=p_school and ct.branch_id=p_branch and ct.class_id=p_class and ct.status='active' and ct.teacher_id<>p_teacher)
 )
$$;
revoke all on function academic_private.substitution_schedule_matches(uuid,uuid,uuid,uuid,date,timestamptz,timestamptz) from public,anon,authenticated;

-- One transaction lock for grants and writes on the same school/class/date.
-- The grant's validity is evaluated again after acquisition. A competing
-- direct table write may deadlock and roll back, rather than bypass the gate.
create function academic_private.lock_academic_session(p_school uuid,p_branch uuid,p_class uuid,p_date date)
returns void language plpgsql volatile security definer set search_path='' as $$
begin
 if p_school is null or p_branch is null or p_class is null or p_date is null then
  raise exception using errcode='22023',message='ACADEMIC_WRITE_SCOPE_UNKNOWN';
 end if;
 if current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
  raise exception using errcode='25001',message='ACADEMIC_WRITE_READ_COMMITTED_REQUIRED';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','quranos-academic-session',p_school,p_branch,p_class,p_date),0));
 perform singleton from academic_private.release_control for share;
 -- Recheck authorization after these row locks. They serialize teacher return,
 -- schedule/assignment changes and membership revocation with an in-flight write.
 -- UPDATE on the class also blocks new FK-linked co-teacher assignments.
 perform c.id from public.classes c where c.school_id=p_school and c.branch_id=p_branch and c.id=p_class for update;
 perform b.id from public.branches b where b.id=p_branch and b.school_id=p_school for share;
 perform s.id from public.schools s where s.id=p_school for share;
 perform s.school_id from public.school_subscriptions s where s.school_id=p_school for share;
 perform d.id from public.duwams d join public.classes c on c.duwam_id=d.id
  where c.id=p_class and d.school_id=p_school and d.branch_id=p_branch for share of d;
 perform p.id from public.profiles p where p.id=auth.uid() for update;
 perform t.id from public.teachers t where t.profile_id=auth.uid()
  or t.id in (select ct.teacher_id from public.class_teachers ct where ct.class_id=p_class)
  order by t.id for update;
 perform c.id from public.classes c where c.id<>p_class and c.id in
  (select ct.class_id from public.class_teachers ct join public.teachers t on t.id=ct.teacher_id where t.profile_id=auth.uid())
  order by c.id for share;
 perform d.id from public.duwams d where d.id in
  (select c.duwam_id from public.classes c join public.class_teachers ct on ct.class_id=c.id join public.teachers t on t.id=ct.teacher_id where t.profile_id=auth.uid())
  order by d.id for share;
 perform ct.id from public.class_teachers ct where ct.class_id=p_class
  or ct.teacher_id in (select t.id from public.teachers t where t.profile_id=auth.uid())
  order by ct.id for share;
 perform a.id from public.staff_attendance_records a where a.school_id=p_school and a.branch_id=p_branch
  and a.attendance_date=p_date and a.teacher_id in (select ct.teacher_id from public.class_teachers ct where ct.class_id=p_class)
  order by a.id for share;
 perform m.id from public.school_memberships m where m.school_id=p_school and m.profile_id=auth.uid() order by m.id for update;
 perform mr.id from public.membership_roles mr join public.school_memberships m on m.id=mr.membership_id
  where m.school_id=p_school and m.profile_id=auth.uid() order by mr.id for share of mr;
 perform r.id from public.roles r where r.school_id=p_school and r.id in
  (select mr.role_id from public.membership_roles mr join public.school_memberships m on m.id=mr.membership_id where m.profile_id=auth.uid() and m.school_id=p_school)
  order by r.id for share;
 perform rp.id from public.role_permissions rp where rp.school_id=p_school and rp.role_id in
  (select mr.role_id from public.membership_roles mr join public.school_memberships m on m.id=mr.membership_id where m.profile_id=auth.uid() and m.school_id=p_school)
  order by rp.id for share;
end;$$;
revoke all on function academic_private.lock_academic_session(uuid,uuid,uuid,date) from public,anon,authenticated;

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
   and academic_private.absence_matches_class(ar.id,s.class_id)
 where auth.uid() is not null and public.current_profile_is_active()
   and exists(select 1 from academic_private.release_control where singleton and substitution_enabled)
   and private.school_subscription_can_operate(p_school)
   and s.substitute_profile_id=auth.uid()
   and t.profile_id is distinct from auth.uid()
   and s.school_id=p_school and s.branch_id=p_branch and s.class_id=p_class
   and s.session_date=p_date and s.revoked_at is null
   and clock_timestamp() >= s.starts_at and clock_timestamp() < s.ends_at
   and academic_private.substitution_schedule_matches(s.school_id,s.branch_id,s.class_id,s.absent_teacher_id,s.session_date,s.starts_at,s.ends_at)
   and not academic_private.has_regular_timetable_conflict(s.substitute_profile_id,s.session_date,(s.starts_at at time zone 'Africa/Algiers')::time,(s.ends_at at time zone 'Africa/Algiers')::time)
   and ((p_action='attendance' and s.allow_attendance)
     or (p_action='memorization' and s.allow_memorization))
   and exists (
     select 1 from public.school_memberships m
     join public.membership_roles mr on mr.membership_id=m.id and mr.school_id=m.school_id
     join public.roles r on r.id=mr.role_id and r.school_id=m.school_id and r.status='active'
     where m.school_id=s.school_id and m.profile_id=auth.uid() and m.status='active'
       and (mr.branch_id is null or mr.branch_id=s.branch_id)
       and r.code in ('teacher','school_admin','branch_manager','academic_supervisor')
       and (r.code<>'teacher' or exists(select 1 from public.teachers u where u.school_id=s.school_id and u.branch_id=s.branch_id and u.profile_id=auth.uid() and u.status='active'))
   )
 limit 1
$$;
revoke all on function academic_private.active_substitution(uuid,uuid,uuid,date,text) from public,anon,authenticated;

-- Issuance and revocation endpoints: explicit class UUID and confirmed day or
-- unambiguous session absence. One scheduled academic session per class/day.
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
 if not exists(select 1 from academic_private.release_control where singleton and substitution_enabled) then
  raise exception using errcode='42501',message='SUBSTITUTION_UNAVAILABLE';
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
 perform academic_private.lock_academic_session(target_school_id,target_branch_id,target_class_id,target_session_date);
 if not academic_private.is_substitution_manager(target_school_id,target_branch_id)
  or not coalesce(private.school_subscription_can_operate(target_school_id),false) then
  raise exception using errcode='42501',message='SUBSTITUTION_MANAGER_REQUIRED';
 end if;
 if not exists(select 1 from academic_private.release_control where singleton and substitution_enabled) then
  raise exception using errcode='42501',message='SUBSTITUTION_UNAVAILABLE';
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
 if v_ends<=clock_timestamp() then
  raise exception using errcode='22023',message='SUBSTITUTION_SESSION_ENDED';
 end if;
 select * into a from public.staff_attendance_records
 where id=target_absence_record_id and school_id=target_school_id and branch_id=target_branch_id
 and attendance_date=target_session_date and payee_kind='teacher'
 and status in ('absent','leave') and academic_private.absence_matches_class(id,target_class_id) for share;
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
 -- Serialize recipient eligibility and timetable changes before the final
 -- eligibility check. FK inserts also wait on profile/teacher/membership locks.
 perform pg_advisory_xact_lock(hashtextextended(target_substitute_profile_id::text,0));
 perform p.id from public.profiles p where p.id=target_substitute_profile_id for update;
 perform t.id from public.teachers t where t.profile_id=target_substitute_profile_id order by t.id for update;
 perform recipient_class.id from public.classes recipient_class where recipient_class.id in
  (select ct.class_id from public.class_teachers ct join public.teachers t on t.id=ct.teacher_id where t.profile_id=target_substitute_profile_id)
  order by recipient_class.id for share;
 perform d.id from public.duwams d where d.id in
  (select recipient_class.duwam_id from public.classes recipient_class join public.class_teachers ct on ct.class_id=recipient_class.id join public.teachers t on t.id=ct.teacher_id where t.profile_id=target_substitute_profile_id)
  order by d.id for share;
 perform ct.id from public.class_teachers ct where ct.teacher_id in
  (select t.id from public.teachers t where t.profile_id=target_substitute_profile_id) order by ct.id for share;
 perform m.id from public.school_memberships m where m.school_id=target_school_id and m.profile_id=target_substitute_profile_id order by m.id for update;
 perform mr.id from public.membership_roles mr join public.school_memberships m on m.id=mr.membership_id
  where m.school_id=target_school_id and m.profile_id=target_substitute_profile_id order by mr.id for share of mr;
 perform r.id from public.roles r where r.school_id=target_school_id and r.id in
  (select mr.role_id from public.membership_roles mr join public.school_memberships m on m.id=mr.membership_id where m.profile_id=target_substitute_profile_id and m.school_id=target_school_id)
  order by r.id for share;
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
 if academic_private.has_regular_timetable_conflict(target_substitute_profile_id,target_session_date,v_start,v_end) then
  raise exception using errcode='23505',message='SUBSTITUTION_REGULAR_TIMETABLE_CONFLICT';
 end if;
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
 select * into s from academic_private.substitutions where id=target_id;
 if not found or not academic_private.is_substitution_manager(s.school_id,s.branch_id) then
  raise exception using errcode='42501',message='SUBSTITUTION_MANAGER_REQUIRED';
 end if;
 perform academic_private.lock_academic_session(s.school_id,s.branch_id,s.class_id,s.session_date);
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
    'teacherName',concat_ws(' ',t.first_name,t.last_name),'classId',c.id,'className',c.name,'absenceKind',a.unit_kind,
    'startsAt',(target_session_date+coalesce(c.start_time,d.start_time)) at time zone 'Africa/Algiers',
    'endsAt',(target_session_date+coalesce(c.end_time,d.end_time)) at time zone 'Africa/Algiers')
    order by t.last_name,t.first_name,c.name)
  from public.staff_attendance_records a
  join public.teachers t on t.id=a.teacher_id and t.school_id=a.school_id
    and t.branch_id=a.branch_id and t.status='active'
  join public.class_teachers ct on ct.teacher_id=t.id and ct.school_id=t.school_id
    and ct.branch_id=t.branch_id and ct.status='active'
  join public.classes c on c.id=ct.class_id and c.school_id=ct.school_id
    and c.branch_id=ct.branch_id and c.status='active'
  left join public.duwams d on d.id=c.duwam_id and d.school_id=c.school_id and d.branch_id=c.branch_id and d.status='active'
  where a.school_id=target_school_id and a.branch_id=target_branch_id
    and a.attendance_date=target_session_date and a.payee_kind='teacher'
    and academic_private.absence_matches_class(a.id,c.id)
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
      when not academic_private.absence_matches_class(a.id,s.class_id) or not academic_private.substitution_schedule_matches(s.school_id,s.branch_id,s.class_id,s.absent_teacher_id,s.session_date,s.starts_at,s.ends_at) or academic_private.has_regular_timetable_conflict(s.substitute_profile_id,s.session_date,(s.starts_at at time zone 'Africa/Algiers')::time,(s.ends_at at time zone 'Africa/Algiers')::time) then 'invalidated'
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
         and academic_private.absence_matches_class(a.id,s.class_id)
       where s.school_id=p_school and s.branch_id=p_branch and s.class_id=p_class
        and s.session_date=p_date and s.absent_teacher_id=t.id and s.revoked_at is null
        and exists(select 1 from academic_private.release_control where singleton and substitution_enabled)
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
  perform academic_private.lock_academic_session(v_school,v_branch,v_class,v_date);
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
 end loop;
 -- Last non-null image is NEW, except DELETE. Audit exactly once even on no-op updates.
 row_value:=coalesce(new_row,old_row);
 if v_sheet is not null or v_grant is not null then
  insert into academic_private.delegated_write_audit(school_id,branch_id,class_id,actor_id,session_date,action,entity_table,entity_id,operation,substitution_id,paper_sheet_id)
  values(v_school,v_branch,v_class,auth.uid(),v_date,v_action,tg_table_name,(row_value->>'id')::uuid,tg_op,v_grant,v_sheet);
 end if;
 return null;
end;
$$;
revoke all on function academic_private.enforce_academic_session_write() from public,anon,authenticated;

-- Guard all legacy and current mutation paths, including SECURITY DEFINER RPCs.
-- Administrative corrections remain denied outside the reviewed paper workflow.
create trigger academic_attendance_session_guard after insert or update or delete on public.attendance_sessions
 for each row execute function academic_private.enforce_academic_session_write();
create trigger academic_attendance_record_guard after insert or update or delete on public.attendance_records
 for each row execute function academic_private.enforce_academic_session_write();
create trigger academic_memorization_record_guard after insert or update or delete on public.memorization_records
 for each row execute function academic_private.enforce_academic_session_write();
create trigger academic_memorization_follow_up_guard after insert or update or delete on public.memorization_follow_up_notes
 for each row execute function academic_private.enforce_academic_session_write();


-- Keep the existing batch validations, idempotency and concurrency checks.
-- Only an active grant for this exact date can pass the legacy class-level gate.
CREATE OR REPLACE FUNCTION public.save_attendance_batch(target_operation_id uuid, target_school_id uuid, target_branch_id uuid, target_class_id uuid, target_session_date date, target_rows jsonb)
 RETURNS TABLE(session_id uuid, saved_count integer, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := (select auth.uid());
  prior_operation public.attendance_sync_operations%rowtype;
  resolved_session_id uuid;
  row_item jsonb;
  student_id_value uuid;
  status_value text;
  arrival_value time;
  note_value text;
  expected_updated_at_value timestamptz;
  current_updated_at_value timestamptz;
  batch_size integer;
  distinct_student_count integer;
  affected_count integer;
begin
  if actor_id is null then
    raise exception using errcode = '28000', message = 'ATTENDANCE_AUTH_REQUIRED';
  end if;

  if target_operation_id is null
    or target_school_id is null
    or target_branch_id is null
    or target_class_id is null
    or target_session_date is null
    or jsonb_typeof(target_rows) is distinct from 'array'
  then
    raise exception using errcode = '22023', message = 'ATTENDANCE_INVALID_BATCH';
  end if;

  batch_size := jsonb_array_length(target_rows);
  if batch_size < 1 or batch_size > 200 then
    raise exception using errcode = '22023', message = 'ATTENDANCE_INVALID_BATCH_SIZE';
  end if;

  select count(distinct parsed.student_id)
  into distinct_student_count
  from jsonb_to_recordset(target_rows) as parsed(student_id uuid, status text);

  if distinct_student_count <> batch_size then
    raise exception using errcode = '22023', message = 'ATTENDANCE_DUPLICATE_OR_INVALID_STUDENT';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(target_rows)
      as parsed(student_id uuid, status text, arrival_time text, note text)
    where parsed.student_id is null
      or parsed.status is null
      or parsed.status not in ('present', 'absent', 'late', 'excused_absence')
      or (parsed.note is not null and char_length(btrim(parsed.note)) > 500)
      or (parsed.arrival_time is not null and parsed.status not in ('present', 'late'))
  ) then
    raise exception using errcode = '22023', message = 'ATTENDANCE_INVALID_ROW';
  end if;

  insert into public.attendance_sync_operations (
    actor_profile_id, school_id, operation_id, request_payload
  ) values (
    actor_id, target_school_id, target_operation_id,
    jsonb_build_object(
      'school_id', target_school_id,
      'branch_id', target_branch_id,
      'class_id', target_class_id,
      'session_date', target_session_date,
      'rows', target_rows
    )
  )
  on conflict (actor_profile_id, operation_id) do nothing;

  select operation.*
  into prior_operation
  from public.attendance_sync_operations as operation
  where operation.actor_profile_id = actor_id
    and operation.operation_id = target_operation_id
  for update;

  if prior_operation.request_payload is distinct from jsonb_build_object(
    'school_id', target_school_id,
    'branch_id', target_branch_id,
    'class_id', target_class_id,
    'session_date', target_session_date,
    'rows', target_rows
  ) then
    raise exception using errcode = '22023', message = 'ATTENDANCE_OPERATION_ID_REUSED';
  end if;

  if prior_operation.session_id is not null then
    return query select prior_operation.session_id, prior_operation.saved_count, true;
    return;
  end if;

  perform academic_private.lock_academic_session(target_school_id,target_branch_id,target_class_id,target_session_date);
  if not coalesce(public.can_access_attendance_class(
    target_school_id, target_branch_id, target_class_id, 'attendance.manage'
  ),false) and academic_private.active_substitution(target_school_id,target_branch_id,target_class_id,target_session_date,'attendance') is null then
    raise exception using errcode = '42501', message = 'ATTENDANCE_PERMISSION_REQUIRED';
  end if;

  perform student.id
  from public.students as student
  where student.school_id = target_school_id
    and student.branch_id = target_branch_id
    and student.class_id = target_class_id
    and student.status = 'active'
    and student.id in (
      select parsed.student_id
      from jsonb_to_recordset(target_rows) as parsed(student_id uuid)
    )
  order by student.id
  for share;

  if (
    select count(*)
    from public.students as student
    where student.school_id = target_school_id
      and student.branch_id = target_branch_id
      and student.class_id = target_class_id
      and student.status = 'active'
      and student.id in (
        select parsed.student_id
        from jsonb_to_recordset(target_rows) as parsed(student_id uuid)
      )
  ) <> batch_size then
    raise exception using errcode = '23514', message = 'ATTENDANCE_ROSTER_CHANGED';
  end if;

  insert into public.attendance_sessions (
    school_id, branch_id, class_id, session_date, created_by
  ) values (
    target_school_id, target_branch_id, target_class_id, target_session_date, actor_id
  )
  on conflict (class_id, session_date) do nothing;

  select session.id
  into strict resolved_session_id
  from public.attendance_sessions as session
  where session.school_id = target_school_id
    and session.branch_id = target_branch_id
    and session.class_id = target_class_id
    and session.session_date = target_session_date
  for update;

  for row_item in select value from jsonb_array_elements(target_rows)
  loop
    student_id_value := (row_item ->> 'student_id')::uuid;
    status_value := row_item ->> 'status';
    arrival_value := nullif(row_item ->> 'arrival_time', '')::time;
    note_value := nullif(btrim(coalesce(row_item ->> 'note', '')), '');
    expected_updated_at_value := nullif(row_item ->> 'expected_updated_at', '')::timestamptz;
    current_updated_at_value := null;

    select record.updated_at
    into current_updated_at_value
    from public.attendance_records as record
    where record.session_id = resolved_session_id
      and record.student_id = student_id_value
    for update;

    if current_updated_at_value is distinct from expected_updated_at_value then
      raise exception using
        errcode = '40001',
        message = 'ATTENDANCE_RECORD_CONFLICT';
    end if;

    if expected_updated_at_value is null then
      begin
        insert into public.attendance_records (
          session_id, student_id, status, arrival_time, note
        ) values (
          resolved_session_id, student_id_value, status_value, arrival_value, note_value
        );
      exception
        when unique_violation then
          raise exception using
            errcode = '40001',
            message = 'ATTENDANCE_RECORD_CONFLICT';
      end;
    else
      update public.attendance_records as record
      set status = status_value,
          arrival_time = arrival_value,
          note = note_value
      where record.session_id = resolved_session_id
        and record.student_id = student_id_value
        and record.updated_at = expected_updated_at_value;

      get diagnostics affected_count = ROW_COUNT;
      if affected_count <> 1 then
        raise exception using
          errcode = '40001',
          message = 'ATTENDANCE_RECORD_CONFLICT';
      end if;
    end if;
  end loop;

  update public.attendance_sync_operations as operation
  set session_id = resolved_session_id,
      saved_count = batch_size
  where operation.id = prior_operation.id;

  return query select resolved_session_id, batch_size, false;
end;
$function$;

-- Preserve normal identity checks, permitting only the absent teacher's identity
-- for a currently authorized substitute. Actual actor remains auth.uid().
CREATE OR REPLACE FUNCTION public.prepare_memorization_record()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  resolved_school_id uuid;
  resolved_branch_id uuid;
  resolved_teacher_profile_id uuid;
  caller_has_non_teacher_manage boolean;
begin
  if (select auth.uid()) is null then
    raise exception using
      errcode = '42501',
      message = 'MEMORIZATION_AUTH_REQUIRED';
  end if;

  if tg_op = 'INSERT' then
    select target_class.school_id, target_class.branch_id
      into strict resolved_school_id, resolved_branch_id
    from public.classes as target_class
    where target_class.id = new.class_id
      and target_class.status = 'active';

    if not exists (
      select 1
      from public.students as student
      where student.id = new.student_id
        and student.school_id = resolved_school_id
        and student.branch_id = resolved_branch_id
        and student.class_id = new.class_id
        and student.status = 'active'
    ) then
      raise exception using
        errcode = '23514',
        message = 'MEMORIZATION_STUDENT_NOT_IN_ACTIVE_CLASS';
    end if;

    select teacher.profile_id
      into resolved_teacher_profile_id
    from public.teachers as teacher
    join public.class_teachers as class_teacher
      on class_teacher.school_id = teacher.school_id
     and class_teacher.branch_id = teacher.branch_id
     and class_teacher.teacher_id = teacher.id
     and class_teacher.class_id = new.class_id
     and class_teacher.status = 'active'
    where teacher.id = new.teacher_id
      and teacher.school_id = resolved_school_id
      and teacher.branch_id = resolved_branch_id
      and teacher.status = 'active';

    if not found then
      raise exception using
        errcode = '23514',
        message = 'MEMORIZATION_TEACHER_NOT_ASSIGNED_TO_CLASS';
    end if;

    select exists (
      select 1
      from public.school_memberships as membership
      join public.membership_roles as membership_role
        on membership_role.school_id = membership.school_id
       and membership_role.membership_id = membership.id
      join public.roles as role
        on role.school_id = membership_role.school_id
       and role.id = membership_role.role_id
       and role.status = 'active'
      join public.role_permissions as role_permission
        on role_permission.school_id = role.school_id
       and role_permission.role_id = role.id
      join public.permissions as permission
        on permission.id = role_permission.permission_id
      where membership.school_id = resolved_school_id
        and membership.profile_id = (select auth.uid())
        and membership.status = 'active'
        and role.code <> 'teacher'
        and permission.code = 'memorization.manage'
        and (
          membership_role.branch_id is null
          or membership_role.branch_id = resolved_branch_id
        )
    ) into caller_has_non_teacher_manage;

    if not caller_has_non_teacher_manage
      and resolved_teacher_profile_id is distinct from (select auth.uid())
      and not exists(select 1 from academic_private.substitutions s where s.id=academic_private.active_substitution(resolved_school_id,resolved_branch_id,new.class_id,new.record_date,'memorization') and s.absent_teacher_id=new.teacher_id)
    then
      raise exception using
        errcode = '42501',
        message = 'MEMORIZATION_TEACHER_IDENTITY_MISMATCH';
    end if;

    new.school_id := resolved_school_id;
    new.branch_id := resolved_branch_id;
    new.recorded_by := (select auth.uid());
    new.last_modified_by := (select auth.uid());
  else
    if new.school_id is distinct from old.school_id
      or new.branch_id is distinct from old.branch_id
      or new.class_id is distinct from old.class_id
      or new.student_id is distinct from old.student_id
      or new.teacher_id is distinct from old.teacher_id
      or new.recorded_by is distinct from old.recorded_by
    then
      raise exception using
        errcode = '23514',
        message = 'MEMORIZATION_IDENTITY_FIELDS_IMMUTABLE';
    end if;

    select exists (
      select 1
      from public.school_memberships as membership
      join public.membership_roles as membership_role
        on membership_role.school_id = membership.school_id
       and membership_role.membership_id = membership.id
      join public.roles as role
        on role.school_id = membership_role.school_id
       and role.id = membership_role.role_id
       and role.status = 'active'
      join public.role_permissions as role_permission
        on role_permission.school_id = role.school_id
       and role_permission.role_id = role.id
      join public.permissions as permission
        on permission.id = role_permission.permission_id
      where membership.school_id = old.school_id
        and membership.profile_id = (select auth.uid())
        and membership.status = 'active'
        and role.code <> 'teacher'
        and permission.code = 'memorization.manage'
        and (
          membership_role.branch_id is null
          or membership_role.branch_id = old.branch_id
        )
    ) into caller_has_non_teacher_manage;

    if not caller_has_non_teacher_manage then
      select teacher.profile_id
        into resolved_teacher_profile_id
      from public.teachers as teacher
      where teacher.id = old.teacher_id
        and teacher.school_id = old.school_id
        and teacher.branch_id = old.branch_id
        and teacher.status = 'active';

      if resolved_teacher_profile_id is distinct from (select auth.uid())
        and not exists(select 1 from academic_private.substitutions s where s.id=academic_private.active_substitution(old.school_id,old.branch_id,old.class_id,old.record_date,'memorization') and s.absent_teacher_id=old.teacher_id)
      then
        raise exception using
          errcode = '42501',
          message = 'MEMORIZATION_TEACHER_UPDATE_FORBIDDEN';
      end if;
    end if;

    new.last_modified_by := (select auth.uid());
  end if;

  return new;
exception
  when no_data_found then
    raise exception using
      errcode = '23503',
      message = 'MEMORIZATION_ACTIVE_CLASS_NOT_FOUND';
end;
$function$;


-- Dedicated workspace for the substitute; never widen the normal class RLS or history.
-- Future grants reveal only session metadata. Student data requires an active grant now.
create function public.list_my_academic_substitutions(target_school_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'classId',s.class_id,'className',c.name,'branchId',s.branch_id,'sessionDate',s.session_date,
 'startsAt',s.starts_at,'endsAt',s.ends_at,'allowAttendance',s.allow_attendance,'allowMemorization',s.allow_memorization,
 'active',coalesce(academic_private.active_substitution(s.school_id,s.branch_id,s.class_id,s.session_date,'attendance')=s.id,false)
 or coalesce(academic_private.active_substitution(s.school_id,s.branch_id,s.class_id,s.session_date,'memorization')=s.id,false))
 order by s.starts_at),'[]'::jsonb)
 from academic_private.substitutions s join public.classes c on c.id=s.class_id and c.school_id=s.school_id and c.branch_id=s.branch_id
 where auth.uid() is not null and public.current_profile_is_active() and s.substitute_profile_id=auth.uid()
 and s.school_id=target_school_id and public.is_active_school_member(s.school_id) and c.status='active'
 and s.revoked_at is null and s.ends_at>statement_timestamp()
 and exists(select 1 from public.school_memberships m join public.membership_roles mr on mr.school_id=m.school_id and mr.membership_id=m.id
 join public.roles r on r.school_id=m.school_id and r.id=mr.role_id and r.status='active'
 where m.school_id=s.school_id and m.profile_id=auth.uid() and m.status='active'
 and (mr.branch_id is null or mr.branch_id=s.branch_id) and r.code in ('teacher','school_admin','branch_manager','academic_supervisor'))
$$;
revoke all on function public.list_my_academic_substitutions(uuid) from public,anon,authenticated;
grant execute on function public.list_my_academic_substitutions(uuid) to authenticated;

create function public.get_my_substitution_roster(target_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s academic_private.substitutions%rowtype; allow_a boolean; allow_m boolean;
begin
 select * into s from academic_private.substitutions where id=target_id and substitute_profile_id=auth.uid();
 if not found then raise exception using errcode='42501',message='SUBSTITUTION_REQUIRED';end if;
 allow_a:=coalesce(academic_private.active_substitution(s.school_id,s.branch_id,s.class_id,s.session_date,'attendance')=s.id,false);
 allow_m:=coalesce(academic_private.active_substitution(s.school_id,s.branch_id,s.class_id,s.session_date,'memorization')=s.id,false);
 if not (allow_a or allow_m) then raise exception using errcode='42501',message='SUBSTITUTION_REQUIRED';end if;
 return jsonb_build_object('grantId',s.id,'schoolId',s.school_id,'branchId',s.branch_id,'classId',s.class_id,'date',s.session_date,
 'teacherId',s.absent_teacher_id,'allowAttendance',allow_a,'allowMemorization',allow_m,'students',coalesce((
 select jsonb_agg(jsonb_build_object('id',st.id,'name',concat_ws(' ',st.first_name,st.last_name),
 'attendance',case when allow_a and ar.id is not null then jsonb_build_object('status',ar.status,'arrivalTime',ar.arrival_time,'note',ar.note,'updatedAt',ar.updated_at) else null end)
 order by st.last_name,st.first_name,st.id)
 from public.students st
 left join public.attendance_sessions se on se.school_id=s.school_id and se.branch_id=s.branch_id and se.class_id=s.class_id and se.session_date=s.session_date
 left join public.attendance_records ar on ar.session_id=se.id and ar.student_id=st.id
 where st.school_id=s.school_id and st.branch_id=s.branch_id and st.class_id=s.class_id and st.status='active' and st.start_date<=s.session_date
 ),'[]'::jsonb));
end;$$;
revoke all on function public.get_my_substitution_roster(uuid) from public,anon,authenticated;
grant execute on function public.get_my_substitution_roster(uuid) to authenticated;

-- New-entry-only memorization endpoint, using normal validation/history triggers.
-- UUID operation key and immutable input prevent duplicate writes on retry.
create table academic_private.substitute_quran_operations(
 actor_id uuid not null references public.profiles(id),
 operation_id uuid not null,
 substitution_id uuid not null references academic_private.substitutions(id),
 payload jsonb not null,
 result_id uuid references public.memorization_records(id),
 primary key(actor_id,operation_id)
);
alter table academic_private.substitute_quran_operations enable row level security;
revoke all on academic_private.substitute_quran_operations from public,anon,authenticated;

create function public.save_substitute_memorization(target_id uuid,target_operation_id uuid,target_record jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare s academic_private.substitutions%rowtype; op academic_private.substitute_quran_operations%rowtype;
 v_student uuid; v_kind text; v_surah integer; v_start integer; v_end integer; v_rating integer; v_errors integer; v_result text; v_id uuid;
begin
 if target_operation_id is null or jsonb_typeof(target_record) is distinct from 'object' or octet_length(target_record::text)>16000
 then raise exception using errcode='22023',message='SUBSTITUTION_INVALID_INPUT';end if;
 select * into s from academic_private.substitutions where id=target_id and substitute_profile_id=auth.uid();
 if not found then raise exception using errcode='42501',message='SUBSTITUTION_REQUIRED';end if;
 perform academic_private.lock_academic_session(s.school_id,s.branch_id,s.class_id,s.session_date);
 select * into s from academic_private.substitutions where id=target_id and substitute_profile_id=auth.uid() for share;
 if not found or academic_private.active_substitution(s.school_id,s.branch_id,s.class_id,s.session_date,'memorization') is distinct from s.id
 then raise exception using errcode='42501',message='SUBSTITUTION_REQUIRED';end if;
 v_student:=(target_record->>'studentId')::uuid;v_kind:=target_record->>'kind';v_surah:=(target_record->>'surah')::int;
 v_start:=(target_record->>'start')::int;v_end:=(target_record->>'end')::int;v_rating:=(target_record->>'rating')::int;
 v_errors:=(target_record->>'errors')::int;v_result:=target_record->>'result';
 if v_student is null or v_kind is null or v_kind not in ('new_hifz','new_memorization','near_revision','distant_revision','assessment')
 or v_surah is null or v_surah not between 1 and 114 or v_start is null or v_start<1 or v_end is null or v_end<v_start
 or v_rating is null or v_rating not in (1,2,4,5) or v_errors is null or v_errors not between 0 and 100
 or v_result is null or (v_kind in ('new_hifz','new_memorization','assessment') and v_result not in ('memorized','not_memorized'))
 or (v_kind in ('near_revision','distant_revision') and v_result not in ('revised','not_revised'))
 or char_length(coalesce(target_record->>'notes',''))>1000 or char_length(coalesce(target_record->>'next',''))>1000
 then raise exception using errcode='22023',message='SUBSTITUTION_INVALID_INPUT';end if;
 if not exists(select 1 from public.students st where st.id=v_student and st.school_id=s.school_id and st.branch_id=s.branch_id and st.class_id=s.class_id
 and st.status='active' and st.start_date<=s.session_date) then raise exception using errcode='42501',message='SUBSTITUTION_STUDENT_SCOPE';end if;
 insert into academic_private.substitute_quran_operations(actor_id,operation_id,substitution_id,payload)
 values(auth.uid(),target_operation_id,s.id,target_record) on conflict do nothing;
 select * into strict op from academic_private.substitute_quran_operations where actor_id=auth.uid() and operation_id=target_operation_id for update;
 if op.substitution_id<>s.id or op.payload is distinct from target_record then raise exception using errcode='22023',message='SUBSTITUTION_OPERATION_REUSED';end if;
 if op.result_id is not null then return op.result_id;end if;
 -- Serialize the same student/session passage before checking for an overlap.
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','substitute-quran',s.class_id,s.session_date,v_student,v_kind),0));
 if exists(select 1 from public.memorization_records m where m.school_id=s.school_id and m.class_id=s.class_id and m.student_id=v_student
 and m.record_date=s.session_date and m.session_type=v_kind and m.surah_number=v_surah and m.ayah_start<=v_end and m.ayah_end>=v_start)
 then raise exception using errcode='40001',message='SUBSTITUTION_EXISTING_RECORD';end if;
 insert into public.memorization_records(class_id,student_id,teacher_id,record_date,session_type,surah_number,ayah_start,ayah_end,rating,errors_count,recitation_result,notes,next_assignment)
 values(s.class_id,v_student,s.absent_teacher_id,s.session_date,v_kind,v_surah,v_start,v_end,v_rating,v_errors,v_result,nullif(btrim(target_record->>'notes'),''),nullif(btrim(target_record->>'next'),'')) returning id into v_id;
 update academic_private.substitute_quran_operations set result_id=v_id where actor_id=auth.uid() and operation_id=target_operation_id;
 return v_id;
end;$$;
revoke all on function public.save_substitute_memorization(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.save_substitute_memorization(uuid,uuid,jsonb) to authenticated;

-- Ordinary portals may edit only a caller's own currently assigned teaching scope.
-- The substitute workspace uses separate, explicitly scoped endpoints.
create function public.get_my_regular_academic_write_access(
 target_school_id uuid,target_branch_id uuid,target_class_id uuid,target_session_date date,target_action text)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists (
  select 1 from public.teachers t
  join public.class_teachers ct on ct.school_id=t.school_id and ct.branch_id=t.branch_id and ct.teacher_id=t.id and ct.status='active'
  where t.school_id=target_school_id and t.branch_id=target_branch_id and t.profile_id=auth.uid() and t.status='active'
  and ct.class_id=target_class_id
  and academic_private.can_write_academic_session(target_school_id,target_branch_id,target_class_id,target_session_date,target_action,t.id)
 )
$$;
revoke all on function public.get_my_regular_academic_write_access(uuid,uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function public.get_my_regular_academic_write_access(uuid,uuid,uuid,date,text) to authenticated;

-- Notify the original teacher, substitute and original approver (if
-- another manager revokes). Never copy the absence reason or student data.
create function academic_private.notify_substitution_change()
returns trigger language plpgsql security definer set search_path='' as $$
declare recipient uuid; original_profile uuid; context_list text[]; actor uuid; event_name text; subject text; msg text;
begin
 if tg_op='UPDATE' then
  if old.revoked_at is not null or new.revoked_at is null then return new;end if;
  actor:=new.revoked_by; event_name:='substitution_revoked';
  subject:='إلغاء تكليف الاستخلاف';msg:='أُلغي تكليف استخلاف. راجع حصص الاستخلاف في المنصة.';
 else
  actor:=new.approved_by;event_name:='substitution_assigned';
  subject:='تكليف استخلاف جديد';msg:='تم اعتماد تكليف استخلاف. راجع تفاصيل الحصة والصلاحيات في المنصة.';
 end if;
 select t.profile_id into original_profile from public.teachers t where t.id=new.absent_teacher_id and t.school_id=new.school_id and t.branch_id=new.branch_id and t.status='active';
 for recipient in select distinct x.id from unnest(array[new.substitute_profile_id,original_profile,case when tg_op='UPDATE' then new.approved_by else null end]) x(id)
 where x.id is not null and x.id is distinct from actor loop
  select array_agg(v order by v) into context_list
  from unnest(public.resolve_app_notification_audiences(new.school_id,recipient,null)) v where v in ('teacher','staff');
  if coalesce(cardinality(context_list),0)=0 or not exists(select 1 from public.profiles p where p.id=recipient and p.status='active') then continue;end if;
  insert into public.app_notifications(school_id,recipient_profile_id,sender_profile_id,student_id,category,event_type,title,body,target_path,source_type,source_id,recipient_audiences,sender_audiences)
  values(new.school_id,recipient,actor,null,'teachers',event_name,subject,msg,'/academic-substitutions',event_name,new.id,context_list,
    array(select v from unnest(public.resolve_app_notification_audiences(new.school_id,actor,null)) v where v in ('teacher','staff')));
 end loop;
 return new;
end;$$;
revoke all on function academic_private.notify_substitution_change() from public,anon,authenticated;
create trigger academic_substitution_notice after insert or update of revoked_at on academic_private.substitutions
 for each row execute function academic_private.notify_substitution_change();

-- Release and rollback procedure: docs/work-handoff/ISSUE_210_RELEASE.md.

-- Permit a client-generated operation UUID for idempotent individual Quran capture.
-- Preserve RLS, ownership triggers and column-level restrictions on all other fields.
grant insert (id) on public.memorization_records to authenticated;

notify pgrst, 'reload schema';
commit;
