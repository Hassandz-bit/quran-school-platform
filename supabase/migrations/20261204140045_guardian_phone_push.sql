begin;
create table public.guardian_phone_push_config (
  id boolean primary key default true check(id), public_key text not null, private_key text not null
);
create table public.guardian_phone_push_preferences (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  attendance boolean not null default true, learning boolean not null default true,
  messages boolean not null default true, sound boolean not null default true,
  details boolean not null default true
);
create table public.guardian_phone_push_queue (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.app_notifications(id) on delete cascade,
  subscription_id uuid not null references public.guardian_push_subscriptions(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check(status in ('pending','processing','sent','cancelled','failed')),
  attempts integer not null default 0,
  due_at timestamptz not null default now(), created_at timestamptz not null default now(),
  unique(notification_id,subscription_id)
);
create index guardian_phone_push_due on public.guardian_phone_push_queue(due_at) where status in ('pending','processing');
alter table public.guardian_phone_push_config enable row level security;
alter table public.guardian_phone_push_preferences enable row level security;
alter table public.guardian_phone_push_queue enable row level security;
revoke all on public.guardian_phone_push_config, public.guardian_phone_push_preferences, public.guardian_phone_push_queue from public,anon,authenticated;
grant all on public.guardian_phone_push_config, public.guardian_phone_push_preferences, public.guardian_phone_push_queue to service_role;

create function public.get_guardian_phone_push_settings() returns jsonb
language sql security definer set search_path='' as $$
 select jsonb_build_object('publicKey',(select public_key from public.guardian_phone_push_config where id),
   'attendance',coalesce(p.attendance,true),'learning',coalesce(p.learning,true),
   'messages',coalesce(p.messages,true),'sound',coalesce(p.sound,true),'details',coalesce(p.details,true))
 from public.profiles u left join public.guardian_phone_push_preferences p on p.profile_id=u.id
 where u.id=(select auth.uid()) and u.status='active';
$$;
create function public.save_guardian_phone_push_settings(settings jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.current_profile_is_active() or auth.uid() is null then raise exception 'authentication required'; end if;
 insert into public.guardian_phone_push_preferences(profile_id,attendance,learning,messages,sound,details)
 values(auth.uid(),(settings->>'attendance')::boolean,(settings->>'learning')::boolean,(settings->>'messages')::boolean,(settings->>'sound')::boolean,(settings->>'details')::boolean)
 on conflict(profile_id) do update set attendance=excluded.attendance,learning=excluded.learning,messages=excluded.messages,sound=excluded.sound,details=excluded.details;
end;
$$;
revoke all on function public.get_guardian_phone_push_settings(),public.save_guardian_phone_push_settings(jsonb) from public,anon;
grant execute on function public.get_guardian_phone_push_settings(),public.save_guardian_phone_push_settings(jsonb) to authenticated;

-- Queue new guardian notifications only. No historical notifications are replayed.
create function public.queue_guardian_phone_push() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if 'guardian'=any(new.recipient_audiences) then
  insert into public.guardian_phone_push_queue(notification_id,subscription_id,profile_id)
  select new.id,s.id,new.recipient_profile_id from public.guardian_push_subscriptions s
  where s.guardian_profile_id=new.recipient_profile_id on conflict do nothing;
 end if;
 return new;
end;
$$;
revoke all on function public.queue_guardian_phone_push() from public,anon,authenticated;
create trigger app_notifications_phone_push after insert on public.app_notifications for each row execute function public.queue_guardian_phone_push();

-- The same saved record generates at most one notification for each outcome.
create function public.notify_guardian_phone_record() returns trigger
language plpgsql security definer set search_path='' as $$
declare guardian record; student_name text; message text; event_kind text; source_kind text; event_date date;
begin
 if tg_table_name='attendance_records' then
  if new.status <> 'absent' then return new; end if;
  if tg_op='UPDATE' then if old.status is not distinct from new.status then return new; end if; end if;
  select session_date into event_date from public.attendance_sessions where id=new.session_id;
  event_kind:='phone_absence'; source_kind:='phone_absence';
  message:='سُجل غائبًا';
 else
  if coalesce(new.recitation_result,'') not in ('not_memorized','not_revised') then return new; end if;
  if tg_op='UPDATE' then if old.recitation_result is not distinct from new.recitation_result then return new; end if; end if;
  event_date:=new.record_date;
  event_kind:='phone_learning'; source_kind:='phone_'||new.recitation_result;
  message:=case when new.recitation_result='not_memorized' then 'لم يستظهر المقطع المطلوب في جلسة الحفظ' else 'لم يراجع المقطع المطلوب في جلسة المراجعة' end;
 end if;
 if event_date is distinct from timezone('Africa/Algiers',now())::date then return new; end if;
 if not exists(select 1 from public.students where id=new.student_id and school_id=new.school_id and class_id=new.class_id and branch_id=new.branch_id) then return new; end if;
 if not exists(select 1 from public.schools where id=new.school_id and status='active') then return new; end if;
 select concat_ws(' ',first_name,last_name) into student_name from public.students where id=new.student_id and school_id=new.school_id;
 for guardian in select g.guardian_profile_id from public.student_guardians g join public.profiles p on p.id=g.guardian_profile_id and p.status='active' where g.school_id=new.school_id and g.student_id=new.student_id and g.status='active' loop
  perform public.create_learning_follow_up_notification(new.school_id,new.branch_id,new.class_id,guardian.guardian_profile_id,new.student_id,
   'guardians',event_kind,case when event_kind='phone_absence' then 'تنبيه غياب' else 'متابعة الحفظ والمراجعة' end,
   student_name||': '||message||' بتاريخ '||event_date||'.','/parent/students/'||new.student_id,source_kind,new.id);
 end loop;
 return new;
end;
$$;
revoke all on function public.notify_guardian_phone_record() from public,anon,authenticated;
create trigger attendance_phone_push after insert or update on public.attendance_records for each row execute function public.notify_guardian_phone_record();
create trigger memorization_phone_push after insert or update on public.memorization_records for each row execute function public.notify_guardian_phone_record();

create or replace function public.claim_guardian_phone_push() returns table (
 delivery_id uuid, endpoint text, p256dh text, auth_key text, title text, body text, url text, tag text, silent boolean, attempt integer
) language plpgsql security definer set search_path='' as $$
declare job record; returned_count integer;
begin
 update public.guardian_phone_push_queue set status='failed'
 where status in ('pending','processing') and (created_at < now()-interval '1 day' or (attempts>=5 and due_at<=now()));
 for job in select q.id from public.guardian_phone_push_queue q
  where q.status in ('pending','processing') and q.due_at<=now()
  order by q.due_at for update skip locked limit 30
 loop
  update public.guardian_phone_push_queue q set status='processing',attempts=q.attempts+1,due_at=now()+interval '5 minutes' where q.id=job.id;
  return query with eligible as (
  select q.id,s.endpoint,s.p256dh,s.auth_key,n.title,n.body,n.target_path,q.attempts,
    coalesce(p.sound,true) as sound,coalesce(p.details,true) as details
  from public.guardian_phone_push_queue q join public.guardian_push_subscriptions s on s.id=q.subscription_id and s.guardian_profile_id=q.profile_id
  join public.app_notifications n on n.id=q.notification_id and n.recipient_profile_id=q.profile_id
  join public.profiles u on u.id=q.profile_id and u.status='active'
  join public.schools sc on sc.id=n.school_id and sc.status='active'
  left join public.guardian_phone_push_preferences p on p.profile_id=q.profile_id
  where q.id=job.id and exists(select 1 from public.student_guardians g join public.students st on st.id=g.student_id and st.school_id=g.school_id
    where g.guardian_profile_id=q.profile_id and g.school_id=n.school_id and g.status='active'
      and (n.student_id is null or g.student_id=n.student_id) and st.status not in ('transferred','graduated','withdrawn'))
  and (n.source_type <> 'phone_absence' or exists(select 1 from public.attendance_records a where a.id=n.source_id and a.status='absent'))
  and (n.source_type not in ('phone_not_memorized','phone_not_revised') or exists(select 1 from public.memorization_records m where m.id=n.source_id and 'phone_'||m.recitation_result=n.source_type))
  and case when n.event_type='phone_absence' or n.event_type like '%absence%' then coalesce(p.attendance,true)
      when n.event_type='phone_learning' or n.source_type like '%learning%' then coalesce(p.learning,true)
      else coalesce(p.messages,true) end
  ) select e.id,e.endpoint,e.p256dh,e.auth_key,
   case when e.details then e.title else 'إشعار من المدرسة' end,
   case when e.details then e.body else 'لديك تحديث جديد. افتح المنصة للاطلاع عليه.' end,
   case when e.target_path like '/parent/%' then e.target_path else '/parent/notifications' end,'phone-'||e.id,not e.sound,e.attempts from eligible e;
  get diagnostics returned_count = row_count;
  if returned_count=0 then update public.guardian_phone_push_queue q set status='cancelled' where q.id=job.id; end if;
 end loop;
end;
$$;
revoke all on function public.claim_guardian_phone_push() from public,anon,authenticated;
grant execute on function public.claim_guardian_phone_push() to service_role;

-- The dispatcher compares this secret before claiming any notification.
create function public.guardian_phone_push_cron_secret() returns text
language sql security definer set search_path='' as $$
 select decrypted_secret from vault.decrypted_secrets where name='guardian_phone_push_cron' limit 1;
$$;
revoke all on function public.guardian_phone_push_cron_secret() from public,anon,authenticated;
grant execute on function public.guardian_phone_push_cron_secret() to service_role;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'guardian_phone_push_cron');
commit;
