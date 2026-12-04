-- Expose only the public logo path for schools with an active child relationship.
-- A parent may have children at different schools without a school membership.
begin;

create or replace function public.get_my_guardian_school_logo(target_school_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select school.logo_path
  from public.schools as school
  where school.id = target_school_id
    and school.status = 'active'
    and (select auth.uid()) is not null
    and exists (
      select 1
      from public.student_guardians as relationship
      join public.profiles as guardian_profile
        on guardian_profile.id = relationship.guardian_profile_id
       and guardian_profile.status = 'active'
      join public.students as student
        on student.id = relationship.student_id
       and student.school_id = relationship.school_id
       and student.status not in ('transferred', 'graduated', 'withdrawn')
      where relationship.school_id = school.id
        and relationship.guardian_profile_id = (select auth.uid())
        and relationship.status = 'active'
    )
  limit 1;
$$;

revoke all on function public.get_my_guardian_school_logo(uuid) from public, anon;
grant execute on function public.get_my_guardian_school_logo(uuid) to authenticated;

commit;
