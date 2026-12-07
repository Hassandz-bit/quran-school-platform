-- Smart paper registration: scoped, idempotent and server-validated.
-- Existing student, guardian and document flows remain unchanged.
begin;

alter table public.students add column if not exists paper_submission_id uuid;
create unique index if not exists students_school_paper_submission_unique
  on public.students (school_id, paper_submission_id)
  where paper_submission_id is not null;

-- Prevent two concurrent paper imports of the same normalized identity, even with
-- distinct files or two branch admins. Existing manual enrollments are unaffected.
create unique index if not exists students_school_paper_identity_unique
  on public.students (school_id, pg_catalog.lower(pg_catalog.btrim(first_name)),
    pg_catalog.lower(pg_catalog.btrim(last_name)), birth_date)
  where paper_submission_id is not null;
grant insert (paper_submission_id) on public.students to authenticated;
comment on column public.students.paper_submission_id is
  'Opaque deterministic token from scanned PDF digest; nullable for existing/manual/Excel students.';

create or replace function public.register_paper_student(
  target_school_id uuid,
  target_branch_id uuid,
  target_submission_id uuid,
  target_student jsonb
) returns uuid
language plpgsql security invoker set search_path = ''
as $body$
declare
  v_existing public.students%rowtype;
  v_student_id uuid;
  v_birth_date date;
  v_first_name text;
  v_last_name text;
  v_guardian_name text;
  v_guardian_phone text;
  v_email text;
begin
  if (select auth.uid()) is null
     or target_school_id is null or target_branch_id is null or target_submission_id is null
     or not coalesce(public.has_branch_permission(target_school_id, target_branch_id, 'students.manage'), false)
     or not coalesce(public.has_branch_permission(target_school_id, target_branch_id, 'students.view'), false)
  then
    raise exception 'paper_not_authorized' using errcode = '42501';
  end if;
  if target_student is null or pg_catalog.jsonb_typeof(target_student) <> 'object'
     or pg_catalog.length(target_student::text) > 16000
  then raise exception 'paper_invalid_fields' using errcode = '22023';
  end if;
  v_birth_date := (target_student->>'birth_date')::date;
  v_first_name := pg_catalog.btrim(coalesce(target_student->>'first_name',''));
  v_last_name := pg_catalog.btrim(coalesce(target_student->>'last_name',''));
  v_guardian_name := pg_catalog.btrim(coalesce(target_student->>'guardian_name',''));
  v_guardian_phone := pg_catalog.btrim(coalesce(target_student->>'guardian_phone',''));
  v_email := pg_catalog.lower(pg_catalog.btrim(coalesce(target_student->>'guardian_email','')));
  if pg_catalog.length(v_first_name) not between 1 and 150
     or pg_catalog.length(v_last_name) not between 1 and 150
     or pg_catalog.length(v_guardian_name) not between 2 and 150
     or pg_catalog.length(v_guardian_phone) not between 3 and 40
     or v_birth_date is null or v_birth_date > current_date
     or (target_student->>'gender') not in ('male','female')
     or (target_student->>'guardian_relation') not in
       ('father','mother','brother','sister','uncle','aunt','grandfather','grandmother','other')
     or (target_student->>'start_date')::date is null
  then raise exception 'paper_invalid_fields' using errcode = '22023';
  end if;
  -- Serialize all paper imports of students with the same birth date in a school.
  -- Existing subscription, branch and class FK guards still execute for every INSERT.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(target_school_id::text || '|' || v_birth_date::text, 0)
  );
  select * into v_existing from public.students
    where school_id=target_school_id and paper_submission_id=target_submission_id
    limit 1;
  if found then
    if v_existing.branch_id <> target_branch_id
       or v_existing.first_name <> v_first_name
       or v_existing.last_name <> v_last_name
       or v_existing.birth_date <> v_birth_date
       or v_existing.gender <> (target_student->>'gender')
       or v_existing.class_id is distinct from nullif(target_student->>'class_id','')::uuid
       or v_existing.guardian_relation <> (target_student->>'guardian_relation')
       or v_existing.guardian_name <> v_guardian_name
       or v_existing.guardian_phone <> v_guardian_phone
       or pg_catalog.lower(coalesce(v_existing.guardian_email,'')) <> v_email
    then raise exception 'paper_submission_conflict' using errcode = '23505';
    end if;
    return v_existing.id;
  end if;
  -- This is an exact-candidate server-side gate. Staff must manually review
  -- spelling variants and ambiguous matches before approving the paper form.
  select id into v_student_id from public.students where school_id=target_school_id
    and birth_date=v_birth_date
    and pg_catalog.lower(pg_catalog.btrim(first_name))=pg_catalog.lower(v_first_name)
    and pg_catalog.lower(pg_catalog.btrim(last_name))=pg_catalog.lower(v_last_name)
    limit 1;
  if found then raise exception 'paper_student_duplicate' using errcode = '23505'; end if;
  insert into public.students
    (school_id, branch_id, class_id, paper_submission_id,
     first_name, last_name, birth_date, gender, national_id,
     phone, email, address, previous_school, education_level, education_year,
     guardian_name, guardian_relation, guardian_phone, guardian_email, guardian_job,
     start_date, status, birth_certificate_provided, photos_provided,
     medical_report_provided, previous_certificate_provided)
  values
    (target_school_id, target_branch_id,
     nullif(target_student->>'class_id','')::uuid, target_submission_id,
     v_first_name, v_last_name, v_birth_date, target_student->>'gender',
     nullif(pg_catalog.btrim(target_student->>'national_id'),''),
     nullif(pg_catalog.btrim(target_student->>'phone'),''),
     nullif(pg_catalog.btrim(target_student->>'email'),''),
     nullif(pg_catalog.btrim(target_student->>'address'),''),
     nullif(pg_catalog.btrim(target_student->>'previous_school'),''),
     nullif(pg_catalog.btrim(target_student->>'education_level'),''),
     nullif(target_student->>'education_year','')::integer,
     v_guardian_name, target_student->>'guardian_relation',
     v_guardian_phone, nullif(v_email,''),
     nullif(pg_catalog.btrim(target_student->>'guardian_job'),''),
     (target_student->>'start_date')::date, 'active',
     coalesce((target_student->>'birth_certificate_provided')::boolean,false),
     coalesce((target_student->>'photos_provided')::boolean,false),
     coalesce((target_student->>'medical_report_provided')::boolean,false),
     coalesce((target_student->>'previous_certificate_provided')::boolean,false))
  returning id into v_student_id;
  return v_student_id;
end
$body$;

revoke all on function public.register_paper_student(uuid,uuid,uuid,jsonb) from public, anon;
grant execute on function public.register_paper_student(uuid,uuid,uuid,jsonb) to authenticated;
commit;
