begin;
create extension if not exists pg_net with schema extensions;
create function public.run_guardian_phone_push() returns bigint
language plpgsql security definer set search_path='' as $$
declare target_url text; token text; request_id bigint;
begin
 select decrypted_secret into target_url from vault.decrypted_secrets where name='guardian_phone_push_url' limit 1;
 select decrypted_secret into token from vault.decrypted_secrets where name='guardian_phone_push_cron' limit 1;
 if target_url is null or token is null then return null; end if;
 select net.http_post(url:=target_url,headers:=jsonb_build_object('Content-Type','application/json','x-quranos-cron-secret',token),body:='{}'::jsonb,timeout_milliseconds:=20000) into request_id;
 return request_id;
end;
$$;
revoke all on function public.run_guardian_phone_push() from public,anon,authenticated,service_role;
select cron.schedule('quranos-guardian-phone-push','* * * * *','select public.run_guardian_phone_push()');
commit;
