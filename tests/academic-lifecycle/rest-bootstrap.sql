-- Match Supabase's JWT subject lookup with modern PostgREST, which sets claims.
create or replace function auth.uid() returns uuid language sql stable set search_path='' as $$
 select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
 nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
notify pgrst,'reload schema';
