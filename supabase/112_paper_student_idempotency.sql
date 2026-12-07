-- Supervised paper intake idempotency: the same scanned PDF cannot create a second student in one school.
-- Keep it NULL for existing manual/Excel enrollments. No PII or private PDF bytes are stored in this field.
begin;
alter table public.students
  add column if not exists paper_submission_id uuid;

create unique index if not exists students_school_paper_submission_unique
  on public.students (school_id,paper_submission_id)
  where paper_submission_id is not null;

-- The students table uses column-level INSERT permissions and existing students_insert_authorized RLS.
-- Never grant UPDATE on the immutable paper submission token.
grant insert (paper_submission_id) on public.students to authenticated;
comment on column public.students.paper_submission_id is
  'Idempotency token derived from scanned PDF SHA256 by authorized staff; NULL for all other entry paths. No document bytes stored.';
commit;
