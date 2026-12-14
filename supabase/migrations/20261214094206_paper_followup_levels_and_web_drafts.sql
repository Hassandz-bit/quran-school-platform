-- Keep the public substitution/attendance wrapper and all existing grants.
-- The sheet writer is private since the academic substitution release.
do $levels$
declare
  original text := pg_get_functiondef('academic_private.commit_paper_followup_sheet(uuid,uuid,text,jsonb)'::regprocedure);
  guard constant text := 'v_rating not in (1,2,4,5)';
begin
  if length(original) - length(replace(original,guard,'')) <> 2 * length(guard) then
    raise exception 'Unexpected paper follow-up writer. Check both rating guards before migrating.';
  end if;
  execute replace(original,guard,'v_rating not in (1,2,3,4,5)');
end
$levels$;

alter table excellence_private.conduct_assessments
  drop constraint conduct_assessments_rating_check,
  add constraint conduct_assessments_rating_check check (rating between 1 and 5);

-- Include middle ratings in conduct averages instead of treating them as NULL.
do $conduct$
declare
  original text := pg_get_functiondef('excellence_private.preview_class_badges(uuid,uuid,text,text,date,date,integer)'::regprocedure);
  updated text := replace(original, 'case a.rating when 5 then 100 when 4 then 80 when 2 then 50', 'case a.rating when 5 then 100 when 4 then 80 when 3 then 65 when 2 then 50');
begin
  if updated = original then raise exception 'Unexpected conduct scoring expression'; end if;
  execute updated;
end
$conduct$;

-- Only the per-account encryption material lives here. Web drafts remain on
-- the device. Clients cannot choose, replace or list other users' keys.
create table public.web_draft_keys (
  profile_id uuid primary key references auth.users(id) on delete cascade,
  material text not null default (replace(gen_random_uuid()::text || gen_random_uuid()::text,'-',''))
);
alter table public.web_draft_keys enable row level security;
revoke all on public.web_draft_keys from public, anon, authenticated;
grant select, insert(profile_id) on public.web_draft_keys to authenticated;
create policy read_own_draft_key on public.web_draft_keys for select to authenticated
 using (profile_id = (select auth.uid()));
create policy create_own_draft_key on public.web_draft_keys for insert to authenticated
 with check (profile_id = (select auth.uid()));
