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
 where auth.uid() is not null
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

-- Intentionally no exposed grant-creation RPC yet. Required before promotion:
-- validate approver membership/branch and absence, exact timetable and substitute
-- eligibility, record immutable issuance/revocation history, support session-unit
-- absence without accepting an ambiguous free-text session_label, enforce action
-- granularity, reconcile co-teachers, and implement protected mutation guards.
-- Review existing FK/role/permission definitions and add isolated SQL tests.
rollback;
