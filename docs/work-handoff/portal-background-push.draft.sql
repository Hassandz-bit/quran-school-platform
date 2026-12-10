-- Unify Web Push device ownership and keep guardian preferences backward compatible.
-- Existing worker, VAPID key and cron are reused. No historical notification replay.
begin;
alter table public.guardian_push_subscriptions add column portal_contexts text[] not null default array['guardian']::text[],
 add column staff_sound boolean not null default true,
 add constraint guardian_push_contexts_check check(cardinality(portal_contexts) between 1 and 3 and portal_contexts <@ array['guardian','staff','teacher']::text[] and array_position(portal_contexts,null) is null);
alter table public.guardian_phone_push_queue add column queued_contexts text[] not null default array['guardian']::text[],
 add constraint phone_push_queued_contexts_check check(cardinality(queued_contexts) between 1 and 3 and queued_contexts <@ array['guardian','staff','teacher']::text[] and array_position(queued_contexts,null) is null);

CREATE OR REPLACE FUNCTION public.register_my_guardian_push_subscription(target_endpoint text, target_p256dh text, target_auth_key text, target_user_agent text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_user_id uuid := (select auth.uid());
  normalized_endpoint text := btrim(target_endpoint);
  normalized_p256dh text := btrim(target_p256dh);
  normalized_auth_key text := btrim(target_auth_key);
  normalized_user_agent text := nullif(btrim(target_user_agent), '');
begin
  if current_user_id is null then
    raise exception using
      errcode = '42501',
      message = 'authentication required';
  end if;

  if not exists (
    select 1
    from public.profiles as profile
    where profile.id = current_user_id
      and profile.status = 'active'
  ) then
    raise exception using
      errcode = '42501',
      message = 'active profile required';
  end if;

  if not exists (
    select 1
    from public.student_guardians as relationship
    join public.students as student
      on student.school_id = relationship.school_id
     and student.id = relationship.student_id
    join public.schools as school
      on school.id = relationship.school_id
    where relationship.guardian_profile_id = current_user_id
      and relationship.status = 'active'
      and student.status not in ('transferred', 'graduated', 'withdrawn')
      and school.status = 'active'
  ) then
    raise exception using
      errcode = '42501',
      message = 'active guardian relationship required';
  end if;

  if normalized_endpoint is null
    or normalized_endpoint !~ '^https://'
    or octet_length(normalized_endpoint) not between 16 and 4096
    or normalized_p256dh is null
    or normalized_p256dh !~ '^[A-Za-z0-9_-]+$'
    or char_length(normalized_p256dh) not between 40 and 256
    or normalized_auth_key is null
    or normalized_auth_key !~ '^[A-Za-z0-9_-]+$'
    or char_length(normalized_auth_key) not between 8 and 128
    or (
      normalized_user_agent is not null
      and octet_length(normalized_user_agent) > 512
    )
  then
    raise exception using
      errcode = '22023',
      message = 'invalid push subscription';
  end if;

  insert into public.guardian_push_subscriptions (
    guardian_profile_id,
    endpoint,
    p256dh,
    auth_key,
    user_agent,
    last_seen_at,
    portal_contexts
  ) values (
    current_user_id,
    normalized_endpoint,
    normalized_p256dh,
    normalized_auth_key,
    normalized_user_agent,
    now(),array['guardian']::text[]
  )
  on conflict (endpoint) do update
  set portal_contexts = case when guardian_push_subscriptions.guardian_profile_id=excluded.guardian_profile_id then array(select distinct unnest(guardian_push_subscriptions.portal_contexts||array['guardian']::text[])) else array['guardian']::text[] end,
      staff_sound = case when guardian_push_subscriptions.guardian_profile_id=excluded.guardian_profile_id then guardian_push_subscriptions.staff_sound else true end,
      guardian_profile_id = excluded.guardian_profile_id,
      p256dh = excluded.p256dh,
      auth_key = excluded.auth_key,
      user_agent = excluded.user_agent,
      last_seen_at = now();

  return true;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.has_my_guardian_push_subscription(target_endpoint text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  current_user_id uuid := (select auth.uid());
  normalized_endpoint text := btrim(target_endpoint);
begin
  if current_user_id is null then
    raise exception using
      errcode = '42501',
      message = 'authentication required';
  end if;

  if normalized_endpoint is null
    or normalized_endpoint !~ '^https://'
    or octet_length(normalized_endpoint) not between 16 and 4096
  then
    raise exception using
      errcode = '22023',
      message = 'invalid push endpoint';
  end if;

  return exists (
    select 1
    from public.guardian_push_subscriptions as subscription
    where subscription.guardian_profile_id = current_user_id
      and subscription.endpoint = normalized_endpoint
      and 'guardian'=any(subscription.portal_contexts)
  );
end;
$function$
;

create function public.register_my_portal_push_subscription(target_context text,target_endpoint text,target_p256dh text,target_auth_key text,target_user_agent text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); ep text:=btrim(target_endpoint); pk text:=btrim(target_p256dh); ak text:=btrim(target_auth_key); ua text:=nullif(btrim(target_user_agent),'');
begin
 if uid is null or not coalesce(public.current_profile_is_active(),false) or target_context is null or target_context not in ('staff','teacher') or not coalesce(target_context=any(public.get_my_notification_contexts()),false) then raise exception using errcode='42501',message='PUSH_CONTEXT_DENIED';end if;
 if ep is null or ep !~ '^https://' or octet_length(ep) not between 16 and 4096 or pk is null or pk !~ '^[A-Za-z0-9_-]+$' or char_length(pk) not between 40 and 256 or ak is null or ak !~ '^[A-Za-z0-9_-]+$' or char_length(ak) not between 8 and 128 or (ua is not null and octet_length(ua)>512) then raise exception using errcode='22023',message='PUSH_SUBSCRIPTION_INVALID';end if;
 insert into public.guardian_push_subscriptions(guardian_profile_id,endpoint,p256dh,auth_key,user_agent,last_seen_at,portal_contexts)
 values(uid,ep,pk,ak,ua,now(),array[target_context])
 on conflict(endpoint) do update set
 portal_contexts=case when guardian_push_subscriptions.guardian_profile_id=excluded.guardian_profile_id then array(select distinct unnest(guardian_push_subscriptions.portal_contexts||excluded.portal_contexts)) else excluded.portal_contexts end,
 staff_sound=case when guardian_push_subscriptions.guardian_profile_id=excluded.guardian_profile_id then guardian_push_subscriptions.staff_sound else true end,
 guardian_profile_id=excluded.guardian_profile_id,p256dh=excluded.p256dh,auth_key=excluded.auth_key,user_agent=excluded.user_agent,last_seen_at=now();
 return true;
end;$$;
revoke all on function public.register_my_portal_push_subscription(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.register_my_portal_push_subscription(text,text,text,text,text) to authenticated;

create function public.get_my_portal_push_device(target_endpoint text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); dev public.guardian_push_subscriptions%rowtype;
begin
 if uid is null or not coalesce(public.current_profile_is_active(),false) then raise exception using errcode='42501',message='PUSH_CONTEXT_DENIED';end if;
 if target_endpoint is not null then
  if target_endpoint !~ '^https://' or octet_length(target_endpoint) not between 16 and 4096 then raise exception using errcode='22023',message='PUSH_SUBSCRIPTION_INVALID';end if;
  select * into dev from public.guardian_push_subscriptions where guardian_profile_id=uid and endpoint=target_endpoint;
 end if;
 return jsonb_build_object('publicKey',(select public_key from public.guardian_phone_push_config where id),'contexts',coalesce(dev.portal_contexts,'{}'::text[]),'sound',coalesce(dev.staff_sound,true));
end;$$;
revoke all on function public.get_my_portal_push_device(text) from public,anon,authenticated;
grant execute on function public.get_my_portal_push_device(text) to authenticated;

create function public.remove_my_portal_push_context(target_context text,target_endpoint text)
returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); dev public.guardian_push_subscriptions%rowtype; remaining text[];
begin
 if uid is null then raise exception using errcode='42501',message='PUSH_CONTEXT_DENIED';end if;
 if target_context is null or target_context not in ('staff','teacher','guardian') or target_endpoint is null or target_endpoint !~ '^https://' or octet_length(target_endpoint) not between 16 and 4096 then raise exception using errcode='22023',message='PUSH_SUBSCRIPTION_INVALID';end if;
 select * into dev from public.guardian_push_subscriptions where guardian_profile_id=uid and endpoint=target_endpoint for update;
 if not found then return false;end if;
 remaining:=array_remove(dev.portal_contexts,target_context);
 -- Do not replay queued alerts after a user disables and re-enables a context.
 update public.guardian_phone_push_queue set status='cancelled'
 where subscription_id=dev.id and profile_id=uid and status in ('pending','processing') and queued_contexts=array[target_context];
 update public.guardian_phone_push_queue set queued_contexts=array_remove(queued_contexts,target_context)
 where subscription_id=dev.id and profile_id=uid and status in ('pending','processing') and target_context=any(queued_contexts) and cardinality(queued_contexts)>1;
 if cardinality(remaining)=0 then delete from public.guardian_push_subscriptions where id=dev.id;return true;end if;
 update public.guardian_push_subscriptions set portal_contexts=remaining where id=dev.id;
 return false;
end;$$;
revoke all on function public.remove_my_portal_push_context(text,text) from public,anon,authenticated;
grant execute on function public.remove_my_portal_push_context(text,text) to authenticated;

create or replace function public.delete_my_guardian_push_subscription(target_endpoint text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform public.remove_my_portal_push_context('guardian',target_endpoint);return true;
end;$$;

create function public.save_my_portal_push_sound(target_context text,target_endpoint text,target_sound boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or target_context is null or target_context not in ('staff','teacher') or target_sound is null or not coalesce(target_context=any(public.get_my_notification_contexts()),false) then raise exception using errcode='42501',message='PUSH_CONTEXT_DENIED';end if;
 update public.guardian_push_subscriptions set staff_sound=target_sound where guardian_profile_id=auth.uid() and endpoint=target_endpoint and target_context=any(portal_contexts);
 return found;
end;$$;
revoke all on function public.save_my_portal_push_sound(text,text,boolean) from public,anon,authenticated;
grant execute on function public.save_my_portal_push_sound(text,text,boolean) to authenticated;

create or replace function public.queue_guardian_phone_push() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.guardian_phone_push_queue(notification_id,subscription_id,profile_id,queued_contexts)
 select new.id,s.id,new.recipient_profile_id,array(select unnest(s.portal_contexts) intersect select unnest(new.recipient_audiences))
 from public.guardian_push_subscriptions s where s.guardian_profile_id=new.recipient_profile_id and s.portal_contexts && new.recipient_audiences
 on conflict do nothing;
 return new;
end;$$;

-- Old guardian-only dispatch may still exist. Never send through it for staff-only opt-ins.
CREATE OR REPLACE FUNCTION public.claim_guardian_push_deliveries_internal(target_school_id uuid, target_session_id uuid, target_limit integer)
 RETURNS TABLE(delivery_id uuid, event_id uuid, subscription_id uuid, guardian_profile_id uuid, student_id uuid, endpoint text, p256dh text, auth_key text, event_type text, school_name text, student_name text, class_name text, session_date date, new_status text, attempt_number integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if target_limit is null or target_limit < 1 or target_limit > 100 then
    raise exception using errcode = '22023', message = 'invalid delivery claim limit';
  end if;

  if (target_school_id is null) <> (target_session_id is null) then
    raise exception using errcode = '22023', message = 'incomplete delivery scope';
  end if;

  if target_session_id is not null and not exists (
    select 1
    from public.attendance_sessions as session
    where session.id = target_session_id
      and session.school_id = target_school_id
  ) then
    raise exception using errcode = '22023', message = 'invalid delivery session scope';
  end if;

  update public.guardian_notification_deliveries as delivery
  set status = 'cancelled',
      processing_started_at = null,
      last_error_code = 'guardian_or_subscription_inactive'
  from public.guardian_notification_events as event
  where event.id = delivery.event_id
    and (target_school_id is null or event.school_id = target_school_id)
    and (target_session_id is null or event.attendance_session_id = target_session_id)
    and delivery.status in ('pending', 'retry')
    and (
      delivery.subscription_id is null
      or not exists (
        select 1
        from public.guardian_push_subscriptions as subscription
        where subscription.id = delivery.subscription_id
          and subscription.guardian_profile_id = delivery.guardian_profile_id
          and 'guardian'=any(subscription.portal_contexts)
      )
      or not exists (
        select 1
        from public.student_guardians as relationship
        where relationship.school_id = event.school_id
          and relationship.student_id = event.student_id
          and relationship.guardian_profile_id = delivery.guardian_profile_id
          and relationship.status = 'active'
      )
    );

  return query
  with candidates as (
    select delivery.id
    from public.guardian_notification_deliveries as delivery
    join public.guardian_notification_events as event
      on event.id = delivery.event_id
    join public.guardian_push_subscriptions as subscription
      on subscription.id = delivery.subscription_id
     and subscription.guardian_profile_id = delivery.guardian_profile_id
          and 'guardian'=any(subscription.portal_contexts)
    where (target_school_id is null or event.school_id = target_school_id)
      and (target_session_id is null or event.attendance_session_id = target_session_id)
      and delivery.status in ('pending', 'retry')
      and delivery.next_attempt_at <= now()
      and delivery.attempts < 5
      and exists (
        select 1
        from public.student_guardians as relationship
        where relationship.school_id = event.school_id
          and relationship.student_id = event.student_id
          and relationship.guardian_profile_id = delivery.guardian_profile_id
          and relationship.status = 'active'
      )
    order by delivery.created_at, delivery.id
    for update of delivery skip locked
    limit target_limit
  ), claimed as (
    update public.guardian_notification_deliveries as delivery
    set status = 'processing',
        attempts = delivery.attempts + 1,
        processing_started_at = now(),
        last_error_code = null
    from candidates
    where delivery.id = candidates.id
    returning delivery.*
  )
  select
    claimed.id,
    event.id,
    subscription.id,
    claimed.guardian_profile_id,
    event.student_id,
    subscription.endpoint,
    subscription.p256dh,
    subscription.auth_key,
    event.event_type,
    event.school_name,
    event.student_name,
    event.class_name,
    event.session_date,
    event.new_status,
    claimed.attempts
  from claimed
  join public.guardian_notification_events as event
    on event.id = claimed.event_id
  join public.guardian_push_subscriptions as subscription
    on subscription.id = claimed.subscription_id
   and subscription.guardian_profile_id = claimed.guardian_profile_id
   and 'guardian'=any(subscription.portal_contexts)
  order by claimed.created_at, claimed.id;
end;
$function$
;

create or replace function public.claim_guardian_phone_push() returns table (
 delivery_id uuid,endpoint text,p256dh text,auth_key text,title text,body text,url text,tag text,silent boolean,attempt integer)
language plpgsql security definer set search_path='' as $$
declare job record; returned_count integer;
begin
 update public.guardian_phone_push_queue set status='failed' where status in ('pending','processing') and (created_at<now()-interval '1 day' or (attempts>=5 and due_at<=now()));
 for job in select q.id from public.guardian_phone_push_queue q where q.status in ('pending','processing') and q.due_at<=now() order by q.due_at for update skip locked limit 30 loop
  update public.guardian_phone_push_queue q set status='processing',attempts=q.attempts+1,due_at=now()+interval '5 minutes' where q.id=job.id;
  return query with candidates as (
   select q.id,s.endpoint,s.p256dh,s.auth_key,n.title,n.body,n.target_path,q.attempts,coalesce(p.sound,true) as guardian_sound,coalesce(p.details,true) as details,s.staff_sound,
   ('guardian'=any(s.portal_contexts) and 'guardian'=any(q.queued_contexts) and 'guardian'=any(n.recipient_audiences)
    and exists(select 1 from public.student_guardians g join public.students st on st.id=g.student_id and st.school_id=g.school_id where g.guardian_profile_id=q.profile_id and g.school_id=n.school_id and g.status='active' and (n.student_id is null or g.student_id=n.student_id) and st.status not in ('transferred','graduated','withdrawn'))
    and (n.source_type<>'phone_absence' or exists(select 1 from public.attendance_records a where a.id=n.source_id and a.status='absent'))
    and (n.source_type not in ('phone_not_memorized','phone_not_revised') or exists(select 1 from public.memorization_records m where m.id=n.source_id and 'phone_'||m.recitation_result=n.source_type))
    and case when n.event_type='phone_absence' or n.event_type like '%absence%' then coalesce(p.attendance,true) when n.event_type='phone_learning' or n.source_type like '%learning%' then coalesce(p.learning,true) else coalesce(p.messages,true) end) as guardian_allowed,
   (n.read_at is null and (n.sender_profile_id is null or cardinality(n.sender_audiences)>0)
    and exists(select 1 from unnest(array['staff','teacher']::text[]) as ctx(value)
       where ctx.value=any(s.portal_contexts) and ctx.value=any(q.queued_contexts) and ctx.value=any(n.recipient_audiences) and ctx.value=any(public.resolve_app_notification_audiences(n.school_id,q.profile_id,null)))) as staff_allowed
   from public.guardian_phone_push_queue q join public.guardian_push_subscriptions s on s.id=q.subscription_id and s.guardian_profile_id=q.profile_id
   join public.app_notifications n on n.id=q.notification_id and n.recipient_profile_id=q.profile_id
   join public.profiles u on u.id=q.profile_id and u.status='active' join public.schools sc on sc.id=n.school_id and sc.status='active'
   left join public.guardian_phone_push_preferences p on p.profile_id=q.profile_id
   where q.id=job.id
  ) select e.id,e.endpoint,e.p256dh,e.auth_key,
    case when e.guardian_allowed and e.details then e.title else 'إشعار من المدرسة' end,
    case when e.guardian_allowed and e.details then e.body else 'لديك تحديث جديد. افتح المنصة للاطلاع عليه.' end,
    case when e.guardian_allowed then case when e.target_path like '/parent/%' then e.target_path else '/parent/notifications' end else '/notifications' end,
    'phone-'||e.id,case when e.guardian_allowed then not e.guardian_sound else not e.staff_sound end,e.attempts
  from candidates e where e.guardian_allowed or e.staff_allowed;
  get diagnostics returned_count=row_count;
  if returned_count=0 then update public.guardian_phone_push_queue q set status='cancelled' where q.id=job.id;end if;
 end loop;
end;$$;
revoke all on function public.claim_guardian_phone_push() from public,anon,authenticated;
grant execute on function public.claim_guardian_phone_push() to service_role;
commit;
