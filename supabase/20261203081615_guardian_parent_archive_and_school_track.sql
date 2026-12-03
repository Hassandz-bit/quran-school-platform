-- Read-only guardian archive pages and school track. Existing guardian RPCs stay intact.
begin;

create or replace function public.list_my_guardian_student_attendance_archive(
  target_school_id uuid,
  target_student_id uuid,
  target_limit integer default 50,
  target_before_date date default null,
  target_before_id uuid default null
)
returns table (
  attendance_record_id uuid,
  session_date date,
  attendance_status text,
  arrival_time time without time zone
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if target_limit is null or target_limit < 1 or target_limit > 100
    or (target_before_date is null) <> (target_before_id is null) then
    raise exception using errcode = '22023', message = 'invalid archive cursor or limit';
  end if;
  if target_school_id is null or target_student_id is null
    or not public.is_active_guardian_of_student(target_school_id, target_student_id) then
    raise exception using errcode = '42501', message = 'student access denied';
  end if;

  return query
  select record.id, session.session_date, record.status, record.arrival_time
  from public.attendance_records as record
  join public.attendance_sessions as session
    on session.school_id = record.school_id
   and session.branch_id = record.branch_id
   and session.class_id = record.class_id
   and session.id = record.session_id
  where record.school_id = target_school_id
    and record.student_id = target_student_id
    and (target_before_date is null
      or (session.session_date, record.id) < (target_before_date, target_before_id))
  order by session.session_date desc, record.id desc
  limit target_limit;
end;
$$;

create or replace function public.list_my_guardian_student_memorization_archive(
  target_school_id uuid,
  target_student_id uuid,
  target_limit integer default 50,
  target_before_date date default null,
  target_before_id uuid default null
)
returns table (
  memorization_record_id uuid,
  record_date date,
  session_type text,
  surah_number smallint,
  ayah_start smallint,
  ayah_end smallint,
  rating smallint,
  errors_count smallint,
  recitation_result text,
  recitation_accuracy text,
  focus_words text,
  next_assignment text
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if target_limit is null or target_limit < 1 or target_limit > 100
    or (target_before_date is null) <> (target_before_id is null) then
    raise exception using errcode = '22023', message = 'invalid archive cursor or limit';
  end if;
  if target_school_id is null or target_student_id is null
    or not public.is_active_guardian_of_student(target_school_id, target_student_id) then
    raise exception using errcode = '42501', message = 'student access denied';
  end if;

  return query
  select record.id, record.record_date, record.session_type,
    record.surah_number, record.ayah_start, record.ayah_end,
    record.rating, record.errors_count, record.recitation_result,
    record.recitation_accuracy, record.focus_words, record.next_assignment
  from public.memorization_records as record
  where record.school_id = target_school_id
    and record.student_id = target_student_id
    and (target_before_date is null
      or (record.record_date, record.id) < (target_before_date, target_before_id))
  order by record.record_date desc, record.id desc
  limit target_limit;
end;
$$;

create or replace function public.get_my_guardian_student_school_track(
  target_school_id uuid,
  target_student_id uuid
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  result jsonb;
begin
  if target_school_id is null or target_student_id is null
    or not public.is_active_guardian_of_student(target_school_id, target_student_id) then
    raise exception using errcode = '42501', message = 'student access denied';
  end if;

  select jsonb_build_object(
    'education_level', student.education_level,
    'education_year', student.education_year,
    'terms', coalesce((
      select jsonb_agg(jsonb_build_object(
        'academic_year', track.academic_year,
        'term', track.term,
        'score', track.score,
        'max_score', track.max_score,
        'assessment_date', track.assessment_date
      ) order by track.academic_year desc, track.term desc)
      from public.school_track_results as track
      where track.school_id = target_school_id
        and track.student_id = target_student_id
        and track.subject = 'المعدل العام'
    ), '[]'::jsonb)
  ) into result
  from public.students as student
  where student.school_id = target_school_id and student.id = target_student_id;
  return result;
end;
$$;

revoke all on function public.list_my_guardian_student_attendance_archive(uuid, uuid, integer, date, uuid) from public, anon;
revoke all on function public.list_my_guardian_student_memorization_archive(uuid, uuid, integer, date, uuid) from public, anon;
revoke all on function public.get_my_guardian_student_school_track(uuid, uuid) from public, anon;
grant execute on function public.list_my_guardian_student_attendance_archive(uuid, uuid, integer, date, uuid) to authenticated;
grant execute on function public.list_my_guardian_student_memorization_archive(uuid, uuid, integer, date, uuid) to authenticated;
grant execute on function public.get_my_guardian_student_school_track(uuid, uuid) to authenticated;

commit;
