begin;

create table public.native_guardian_push_config (
  id boolean primary key default true check (id),
  enabled boolean not null default false
);
insert into public.native_guardian_push_config(id,enabled) values(true,false);
create table public.native_guardian_tokens (
  id uuid primary key default gen_random_uuid(),
  guardian_profile_id uuid not null references public.profiles(id) on delete cascade,
  token text not null unique check(token ~ '^[A-Za-z0-9:_-]{64,4096}$'),
  updated_at timestamptz not null default now()
);
create index native_guardian_tokens_owner on public.native_guardian_tokens(guardian_profile_id);
create table public.native_guardian_push_queue (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.app_notifications(id) on delete cascade,
  token_id uuid not null references public.native_guardian_tokens(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check(status in ('pending','processing','sent','cancelled','failed')),
  attempts integer not null default 0,
  due_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(notification_id,token_id)
);
create index native_guardian_push_due on public.native_guardian_push_queue(due_at) where status in ('pending','processing');
alter table public.native_guardian_push_config enable row level security;
alter table public.native_guardian_tokens enable row level security;
alter table public.native_guardian_push_queue enable row level security;
revoke all on public.native_guardian_push_config,public.native_guardian_tokens,public.native_guardian_push_queue from public,anon,authenticated;
grant all on public.native_guardian_push_config,public.native_guardian_tokens,public.native_guardian_push_queue to service_role;

create function public.native_guardian_push_configured() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select enabled from public.native_guardian_push_config where id),false);
$$;
revoke all on function public.native_guardian_push_configured() from public,anon;
grant execute on function public.native_guardian_push_configured() to authenticated,service_role;

create function public.register_my_native_guardian_token(target_token text) returns boolean
language plpgsql security definer set search_path='' as $$
declare normalized text := btrim(target_token);
begin
 if auth.uid() is null or not public.native_guardian_push_configured() or
   not exists(select 1 from public.profiles where id=auth.uid() and status='active') or
   not exists(select 1 from public.student_guardians g join public.students st on st.id=g.student_id and st.school_id=g.school_id
     join public.schools sc on sc.id=g.school_id where g.guardian_profile_id=auth.uid() and g.status='active'
     and sc.status='active' and st.status not in ('transferred','graduated','withdrawn'))
 then raise exception using errcode='42501',message='active guardian required'; end if;
 if normalized is null or normalized !~ '^[A-Za-z0-9:_-]{64,4096}$' then
   raise exception using errcode='22023',message='invalid native token'; end if;
 insert into public.native_guardian_tokens(guardian_profile_id,token) values(auth.uid(),normalized)
 on conflict(token) do update set guardian_profile_id=excluded.guardian_profile_id,updated_at=now();
 return true;
end;
$$;
create function public.has_my_native_guardian_token(target_token text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.native_guardian_tokens where token=target_token and guardian_profile_id=auth.uid());
$$;
create function public.delete_my_native_guardian_token(target_token text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 delete from public.native_guardian_tokens where token=target_token and guardian_profile_id=auth.uid();
 return true;
end;
$$;
revoke all on function public.register_my_native_guardian_token(text),public.has_my_native_guardian_token(text),public.delete_my_native_guardian_token(text) from public,anon;
grant execute on function public.register_my_native_guardian_token(text),public.has_my_native_guardian_token(text),public.delete_my_native_guardian_token(text) to authenticated;

create function public.queue_native_guardian_push() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if 'guardian'=any(new.recipient_audiences) and public.native_guardian_push_configured() then
  insert into public.native_guardian_push_queue(notification_id,token_id,profile_id)
  select new.id,t.id,new.recipient_profile_id from public.native_guardian_tokens t
  where t.guardian_profile_id=new.recipient_profile_id on conflict do nothing;
 end if;
 return new;
end;
$$;
revoke all on function public.queue_native_guardian_push() from public,anon,authenticated;
create trigger app_notifications_native_push after insert on public.app_notifications
for each row execute function public.queue_native_guardian_push();

create function public.claim_native_guardian_push() returns table(
 delivery_id uuid, token text, title text, body text, path text, channel_id text, sound boolean, attempt integer
) language plpgsql security definer set search_path='' as $$
declare job record; found_rows integer;
begin
 update public.native_guardian_push_queue set status='failed'
 where status in ('pending','processing') and (created_at<now()-interval '1 day' or (attempts>=5 and due_at<=now()));
 for job in select q.id from public.native_guardian_push_queue q
   where q.status in ('pending','processing') and q.due_at<=now()
   order by q.due_at for update skip locked limit 30
 loop
  update public.native_guardian_push_queue q set status='processing',attempts=q.attempts+1,due_at=now()+interval '5 minutes' where q.id=job.id;
  return query with eligible as (
    select q.id,t.token,n.title,n.body,n.target_path,q.attempts,n.event_type,n.source_type,
      coalesce(p.sound,true) as wants_sound,coalesce(p.details,true) as wants_details
    from public.native_guardian_push_queue q
    join public.native_guardian_tokens t on t.id=q.token_id and t.guardian_profile_id=q.profile_id
    join public.app_notifications n on n.id=q.notification_id and n.recipient_profile_id=q.profile_id
    join public.profiles u on u.id=q.profile_id and u.status='active'
    join public.schools sc on sc.id=n.school_id and sc.status='active'
    left join public.guardian_phone_push_preferences p on p.profile_id=q.profile_id
    where q.id=job.id and exists(select 1 from public.student_guardians g
      join public.students st on st.id=g.student_id and st.school_id=g.school_id
      where g.guardian_profile_id=q.profile_id and g.school_id=n.school_id and g.status='active'
        and (n.student_id is null or g.student_id=n.student_id)
        and st.status not in ('transferred','graduated','withdrawn'))
      and (n.source_type is distinct from 'phone_absence' or exists(select 1 from public.attendance_records a where a.id=n.source_id and a.status='absent'))
      and (n.source_type is null or n.source_type not in ('phone_not_memorized','phone_not_revised') or exists(select 1 from public.memorization_records m where m.id=n.source_id and 'phone_'||m.recitation_result=n.source_type))
      and case when n.event_type='phone_absence' or n.event_type like '%absence%' then coalesce(p.attendance,true)
        when n.event_type='phone_learning' or n.source_type like '%learning%' then coalesce(p.learning,true)
        else coalesce(p.messages,true) end
  ) select e.id,e.token,
    case when e.wants_details then e.title else 'إشعار من المدرسة' end,
    case when e.wants_details then e.body else 'لديك تحديث جديد. افتح المنصة للاطلاع عليه.' end,
    case when e.target_path like '/parent/%' then e.target_path else '/parent/notifications' end,
    case when e.event_type='phone_absence' or e.event_type like '%absence%' then 'guardian_absence'
      when e.event_type='phone_learning' or e.source_type like '%learning%' then 'guardian_learning'
      else 'guardian_messages' end,
    e.wants_sound,e.attempts from eligible e;
  get diagnostics found_rows = row_count;
  if found_rows=0 then update public.native_guardian_push_queue q set status='cancelled' where q.id=job.id; end if;
 end loop;
end;
$$;
revoke all on function public.claim_native_guardian_push() from public,anon,authenticated;
grant execute on function public.claim_native_guardian_push() to service_role;

create function public.finish_native_guardian_push(target_id uuid,target_attempt integer,target_status text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if target_status not in ('sent','pending','failed','cancelled') then raise exception 'invalid push outcome'; end if;
 update public.native_guardian_push_queue set status=target_status,
  due_at=case when target_status='pending' then now()+make_interval(secs=>least(3600,60*power(2,target_attempt)::integer)) else due_at end
 where id=target_id and attempts=target_attempt and status='processing';
 return found;
end;
$$;
revoke all on function public.finish_native_guardian_push(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.finish_native_guardian_push(uuid,integer,text) to service_role;
commit;
