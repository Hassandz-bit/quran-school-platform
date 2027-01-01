-- On-demand project totals. Never expose object names or owner IDs.
create function public.quranos_owner_resource_snapshot()
returns jsonb
language plpgsql stable security definer
set search_path = ''
set statement_timeout = '4s'
as $$
begin
  if auth.uid() is null or public.is_platform_owner() is not true then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'database_bytes', pg_database_size(current_database()),
      'storage_bytes', coalesce(sum(bytes), 0),
      'backup_bytes', coalesce(sum(bytes) filter(where bucket_id = 'school-recovery-v2'), 0),
      'photo_bytes', coalesce(sum(bytes) filter(where bucket_id = 'student-photos'), 0),
      'file_count', count(*),
      'checked_at', now()
    ) from (
      select bucket_id, (metadata->>'size')::bigint as bytes from storage.objects
    ) as objects
  );
end;
$$;
revoke all on function public.quranos_owner_resource_snapshot() from public, anon, authenticated;
grant execute on function public.quranos_owner_resource_snapshot() to authenticated;
