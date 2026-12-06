-- Allow existing class-management operations to write the schedule fields.
-- The existing classes RLS policies and tenant-scoped FKs remain authoritative.
begin;
grant insert (duwam_id, study_days, start_time, end_time) on public.classes to authenticated;
grant update (duwam_id, study_days, start_time, end_time) on public.classes to authenticated;

-- Narrow inherited broad grants on the managed schedule table; RLS does not protect TRUNCATE.
revoke all on public.duwams from public, anon, authenticated;
grant select on public.duwams to authenticated;
grant insert (school_id, branch_id, name, category_id, study_days, start_time, end_time, status) on public.duwams to authenticated;
grant update (name, category_id, study_days, start_time, end_time, status) on public.duwams to authenticated;
commit;
