-- Run only against a disposable local database with the guardian bootstrap.
begin;
insert into auth.users (id) values ('1d4baece-e2f4-4037-a000-000000000001'),('1d4baece-e2f4-4037-a000-000000000002');
set local role authenticated;
set local request.jwt.claim.sub='1d4baece-e2f4-4037-a000-000000000001';
insert into public.web_draft_keys (profile_id) values (auth.uid());
do $$
begin
 if (select count(*) from public.web_draft_keys where length(material)=64) <> 1 then raise exception 'own key missing'; end if;
 if has_table_privilege('anon','public.web_draft_keys','SELECT')
 or has_column_privilege('authenticated','public.web_draft_keys','material','INSERT')
 or has_table_privilege('authenticated','public.web_draft_keys','UPDATE')
 or has_table_privilege('authenticated','public.web_draft_keys','DELETE') then raise exception 'key privilege leak'; end if;
 begin
   insert into public.web_draft_keys(profile_id) values('1d4baece-e2f4-4037-a000-000000000002');
   raise exception 'foreign insert accepted';
 exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub='1d4baece-e2f4-4037-a000-000000000002';
do $$ begin
 if exists(select from public.web_draft_keys) then raise exception 'foreign key leaked'; end if;
end $$;
rollback;
