-- Private immutable supporting scan for a committed paper follow-up sheet.
-- Storage API owns object bytes; only metadata is inspected here.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('paper-followup-archive','paper-followup-archive',false,20971520,array['image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;

create function excellence_private.can_access_paper_followup_archive(object_name text,for_upload boolean)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare p excellence_private.paper_followup_sheets%rowtype;
begin
 if auth.uid() is null or object_name is null or length(object_name)<>138
 or object_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{64} then return false; end if;
 select * into p from excellence_private.paper_followup_sheets
 where id=split_part(object_name,'/',2)::uuid and school_id=split_part(object_name,'/',1)::uuid
 and committed_at is not null and scan_digest=split_part(object_name,'/',3);
 if not found or not excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id) then return false; end if;
 if for_upload then return coalesce(private.school_subscription_can_operate(p.school_id),false); end if;
 return true;
end;
$$;
revoke all on function excellence_private.can_access_paper_followup_archive(text,boolean) from public,anon,authenticated;
grant execute on function excellence_private.can_access_paper_followup_archive(text,boolean) to authenticated;
create policy "paper followup committed archive read" on storage.objects for select to authenticated
using(bucket_id='paper-followup-archive' and excellence_private.can_access_paper_followup_archive(name,false));
create policy "paper followup committed archive insert" on storage.objects for insert to authenticated
with check(bucket_id='paper-followup-archive' and excellence_private.can_access_paper_followup_archive(name,true));
-- No update/delete or public read policy. A committed scan cannot be replaced by the app.

create function public.get_paper_followup_archive(target_school_id uuid,target_sheet_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p excellence_private.paper_followup_sheets%rowtype; object_name text;
begin
 if auth.uid() is null then raise exception using errcode='42501',message='PAPER_ARCHIVE_DENIED';end if;
 select * into p from excellence_private.paper_followup_sheets where id=target_sheet_id and school_id=target_school_id;
 if not found or p.committed_at is null or p.scan_digest is null
 or not excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id) then
 raise exception using errcode='42501',message='PAPER_ARCHIVE_DENIED';end if;
 object_name:=p.school_id::text||'/'||p.id::text||'/'||p.scan_digest;
 return jsonb_build_object('path',object_name,'digest',p.scan_digest,'archived',
 exists(select 1 from storage.objects o where o.bucket_id='paper-followup-archive' and o.name=object_name));
end;
$$;
revoke all on function public.get_paper_followup_archive(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_paper_followup_archive(uuid,uuid) to authenticated;
commit;
 then return false; end if;
 select * into p from excellence_private.paper_followup_sheets
 where id::text=split_part(object_name,'/',2) and school_id::text=split_part(object_name,'/',1)
 and committed_at is not null and scan_digest=split_part(object_name,'/',3);
 if not found or not excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id) then return false; end if;
 if for_upload then return coalesce(private.school_subscription_can_operate(p.school_id),false); end if;
 return true;
end;
$$;
revoke all on function excellence_private.can_access_paper_followup_archive(text,boolean) from public,anon,authenticated;
grant execute on function excellence_private.can_access_paper_followup_archive(text,boolean) to authenticated;
create policy "paper followup committed archive read" on storage.objects for select to authenticated
using(bucket_id='paper-followup-archive' and excellence_private.can_access_paper_followup_archive(name,false));
create policy "paper followup committed archive insert" on storage.objects for insert to authenticated
with check(bucket_id='paper-followup-archive' and excellence_private.can_access_paper_followup_archive(name,true));
-- No update/delete or public read policy. A committed scan cannot be replaced by the app.

create function public.get_paper_followup_archive(target_school_id uuid,target_sheet_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p excellence_private.paper_followup_sheets%rowtype; object_name text;
begin
 if auth.uid() is null then raise exception using errcode='42501',message='PAPER_ARCHIVE_DENIED';end if;
 select * into p from excellence_private.paper_followup_sheets where id=target_sheet_id and school_id=target_school_id;
 if not found or p.committed_at is null or p.scan_digest is null
 or not excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id) then
 raise exception using errcode='42501',message='PAPER_ARCHIVE_DENIED';end if;
 object_name:=p.school_id::text||'/'||p.id::text||'/'||p.scan_digest;
 return jsonb_build_object('path',object_name,'digest',p.scan_digest,'archived',
 exists(select 1 from storage.objects o where o.bucket_id='paper-followup-archive' and o.name=object_name));
end;
$$;
revoke all on function public.get_paper_followup_archive(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_paper_followup_archive(uuid,uuid) to authenticated;
commit;
