-- Additive RPC only. Reuses existing audited/scoped learning targets.
-- No attendance or historical memorization record is inserted or modified.
create or replace function public.confirm_hifz_absence_target(
  target_school_id uuid, target_branch_id uuid, target_class_id uuid,
  target_session_id uuid, target_student_id uuid,
  target_surah_number smallint, target_ayah_start smallint, target_ayah_end smallint
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  original_day date;
  marker text;
  existing_id uuid;
begin
  if auth.uid() is null
    or not coalesce(public.get_my_regular_academic_write_access(
      target_school_id,target_branch_id,target_class_id,current_date,'memorization'),false)
    or not (coalesce(public.can_access_attendance_class(
      target_school_id,target_branch_id,target_class_id,'attendance.view'),false)
      or coalesce(public.can_access_attendance_class(
      target_school_id,target_branch_id,target_class_id,'attendance.manage'),false))
  then raise exception using errcode='42501',message='HIFZ_ABSENCE_ACCESS_REQUIRED'; end if;
  if target_surah_number is null or target_ayah_start is null or target_ayah_end is null
    or target_surah_number not between 1 and 114
    or target_ayah_start<1 or target_ayah_end<target_ayah_start
    or target_ayah_end>public.quran_surah_ayah_count(target_surah_number)
  then raise exception using errcode='22023',message='HIFZ_ABSENCE_RANGE_INVALID'; end if;

  select s.session_date into original_day
  from public.attendance_sessions s
  join public.attendance_records r
    on r.school_id=s.school_id and r.branch_id=s.branch_id and r.class_id=s.class_id
    and r.session_id=s.id
  where s.school_id=target_school_id and s.branch_id=target_branch_id
    and s.class_id=target_class_id and s.id=target_session_id
    and r.student_id=target_student_id and r.status in ('absent','excused_absence')
    and s.session_date<=current_date;
  if not found then
    raise exception using errcode='23514',message='HIFZ_ABSENCE_NOT_FOUND';
  end if;
  marker:='[QOS-ABSENCE:v1:'||target_session_id::text||':'||original_day::text||']';
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    target_school_id::text||':'||target_class_id::text||':'||target_student_id::text||':'||
    target_session_id::text||':'||target_surah_number::text,0));

  select t.id into existing_id from public.learning_follow_up_targets t
  where t.school_id=target_school_id and t.branch_id=target_branch_id
    and t.class_id=target_class_id and t.student_id=target_student_id
    and t.target_kind='new_memorization' and t.status='active'
    and t.surah_number=target_surah_number and t.ayah_start=target_ayah_start
    and t.ayah_end=target_ayah_end and t.notes=marker
  order by t.created_at,t.id limit 1;
  if found then return existing_id; end if;

  if exists(select 1 from public.learning_follow_up_targets t
    where t.school_id=target_school_id and t.branch_id=target_branch_id
      and t.class_id=target_class_id and t.student_id=target_student_id
      and t.target_kind='new_memorization' and t.status='active'
      and t.surah_number=target_surah_number
      and (t.notes=marker or t.due_on=original_day)
      and t.ayah_start<=target_ayah_end and t.ayah_end>=target_ayah_start)
  then raise exception using errcode='23505',message='HIFZ_ABSENCE_TARGET_OVERLAP'; end if;

  -- Confirm only a range which has not already been successfully recorded
  -- since the original absence; keep the actual target assignment date today.
  if exists(select 1 from public.memorization_records r
    where r.school_id=target_school_id and r.branch_id=target_branch_id
      and r.class_id=target_class_id and r.student_id=target_student_id
      and r.surah_number=target_surah_number
      and r.record_date between original_day and current_date
      and r.session_type in ('new_hifz','new_memorization','assessment')
      and r.recitation_result='memorized' and r.rating>=2
      and r.ayah_start<=target_ayah_end and r.ayah_end>=target_ayah_start)
  then raise exception using errcode='23514',message='HIFZ_ABSENCE_ALREADY_COVERED'; end if;

  return public.create_learning_follow_up_target(
    target_school_id,target_branch_id,target_class_id,target_student_id,
    'new_memorization',target_surah_number,target_ayah_start,target_ayah_end,
    current_date,null,marker);
end;
$$;
revoke all on function public.confirm_hifz_absence_target(uuid,uuid,uuid,uuid,uuid,smallint,smallint,smallint) from public,anon,authenticated;
grant execute on function public.confirm_hifz_absence_target(uuid,uuid,uuid,uuid,uuid,smallint,smallint,smallint) to authenticated;
