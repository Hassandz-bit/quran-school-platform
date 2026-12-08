-- Review-only SQL, not yet a production migration.
begin;
create schema if not exists excellence_private;
revoke all on schema excellence_private from public,anon,authenticated;
create table excellence_private.races (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.schools(id),
 organizer_id uuid not null references public.profiles(id),
 organizer_role text not null check(organizer_role in ('teacher','school_admin')),
 title text not null check(char_length(btrim(title)) between 2 and 120),
 kind text not null check(kind in ('hifz','revision','recitation','attendance','conduct','surah')),
 scope text not null check(scope in ('class','category','school')),
 class_id uuid references public.classes(id),
 category_id uuid references public.class_categories(id),
 starts_on date not null, ends_on date not null,
 target_surah smallint, target_ayah_start smallint, target_ayah_end smallint,
 goal text not null check(char_length(btrim(goal)) between 1 and 1000),
 winner_count integer not null check(winner_count in (1,3,5,10)),
 participation boolean not null default false,
 status text not null default 'draft' check(status in ('draft','scheduled','active','completed','cancelled')),
 created_at timestamptz not null default now(),
 check(ends_on>=starts_on and ends_on-starts_on<=366),
 check((scope='class' and class_id is not null and category_id is null)
 or (scope='category' and category_id is not null and class_id is null)
 or (scope='school' and class_id is null and category_id is null)),
 check(organizer_role<>'teacher' or scope='class')
);
alter table excellence_private.races enable row level security;
revoke all on excellence_private.races from public,anon,authenticated;

create function excellence_private.school_manager(p_school uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.current_profile_is_active()
 and public.is_active_school_member(p_school)
 and exists(select 1 from public.school_memberships m
 join public.membership_roles mr on mr.school_id=m.school_id and mr.membership_id=m.id
 join public.roles r on r.school_id=mr.school_id and r.id=mr.role_id
 where m.school_id=p_school and m.profile_id=auth.uid() and m.status='active'
 and r.status='active' and r.code='school_admin' and mr.branch_id is null)
$$;
revoke all on function excellence_private.school_manager(uuid) from public,anon,authenticated;

create function excellence_private.owns_class(p_school uuid,p_class uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.current_profile_is_active()
 and public.is_active_school_member(p_school)
 and exists(select 1 from public.classes c
 join public.class_teachers ct on ct.school_id=c.school_id and ct.branch_id=c.branch_id
 and ct.class_id=c.id and ct.status='active'
 join public.teachers t on t.id=ct.teacher_id and t.school_id=c.school_id and t.branch_id=c.branch_id
 and t.profile_id=auth.uid() and t.status='active'
 join public.school_memberships m on m.school_id=c.school_id and m.profile_id=t.profile_id and m.status='active'
 join public.membership_roles mr on mr.school_id=m.school_id and mr.membership_id=m.id
 join public.roles r on r.school_id=mr.school_id and r.id=mr.role_id and r.status='active' and r.code='teacher'
 where c.school_id=p_school and c.id=p_class and c.status='active'
 and (mr.branch_id is null or mr.branch_id=c.branch_id))
$$;
revoke all on function excellence_private.owns_class(uuid,uuid) from public,anon,authenticated;

create function public.get_excellence_workspace(target_school_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_admin boolean; v_classes jsonb; v_categories jsonb; v_races jsonb;
begin
 if auth.uid() is null or not public.current_profile_is_active() or not public.is_active_school_member(target_school_id)
 then raise exception using errcode='42501',message='EXCELLENCE_ACCESS_REQUIRED';end if;
 v_admin:=excellence_private.school_manager(target_school_id);
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'categoryId',d.category_id) order by c.name),'[]'::jsonb)
 into v_classes from public.classes c
 left join public.duwams d on d.school_id=c.school_id and d.branch_id=c.branch_id and d.id=c.duwam_id
 where c.school_id=target_school_id and c.status='active'
 and (v_admin or excellence_private.owns_class(c.school_id,c.id));
 if not v_admin and jsonb_array_length(v_classes)=0 then raise exception using errcode='42501',message='EXCELLENCE_ACCESS_REQUIRED';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',cc.id,'name',cc.name||' — '||b.name) order by cc.name),'[]'::jsonb)
 into v_categories from public.class_categories cc join public.branches b on b.id=cc.branch_id and b.school_id=cc.school_id
 where cc.school_id=target_school_id and v_admin;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'kind',r.kind,'scope',r.scope,
 'startsOn',r.starts_on,'endsOn',r.ends_on,'status',case when r.status='scheduled' and (statement_timestamp() at time zone 'Africa/Algiers')::date between r.starts_on and r.ends_on then 'active' when r.status='scheduled' and (statement_timestamp() at time zone 'Africa/Algiers')::date>r.ends_on then 'review' else r.status end,'winnerCount',r.winner_count) order by r.created_at desc),'[]'::jsonb)
 into v_races from excellence_private.races r where r.school_id=target_school_id
 and (v_admin or excellence_private.can_manage_race(r) or excellence_private.can_view_assigned_race(r));
 return jsonb_build_object('races',v_races,'classes',v_classes,'categories',v_categories,
 'canSchool',v_admin,'canCreate',v_admin or jsonb_array_length(v_classes)>0);
end;
$$;
revoke all on function public.get_excellence_workspace(uuid) from public,anon,authenticated;
grant execute on function public.get_excellence_workspace(uuid) to authenticated;

create function public.create_excellence_race(
 target_school_id uuid,target_title text,target_kind text,target_scope text,target_scope_id uuid,
 target_starts_on date,target_ends_on date,target_goal text,target_winner_count integer,target_participation boolean,
 target_surah integer,target_ayah_start integer,target_ayah_end integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_admin boolean; v_id uuid; v_counts integer[]:=array[7,285,200,175,122,167,206,76,130,109,121,111,44,54,99,128,110,105,99,134,111,76,119,62,77,226,95,88,69,59,33,30,73,54,46,82,182,86,72,84,53,50,89,56,36,34,39,29,18,45,60,47,61,55,77,99,28,21,24,13,14,11,11,18,12,12,31,52,52,44,30,28,18,55,39,31,50,40,45,42,29,19,36,25,22,17,19,26,32,20,15,21,11,8,8,20,5,8,9,11,10,8,3,9,5,5,6,3,6,3,5,4,5,6];
begin
 v_admin:=excellence_private.school_manager(target_school_id);
 if auth.uid() is null or not public.current_profile_is_active()
 or not public.is_active_school_member(target_school_id) then
 raise exception using errcode='42501',message='EXCELLENCE_ACCESS_REQUIRED'; end if;
 if target_scope is null or target_scope not in ('class','category','school')
 or (not v_admin and (target_scope<>'class' or not excellence_private.owns_class(target_school_id,target_scope_id)))
 then raise exception using errcode='42501',message='EXCELLENCE_SCOPE_DENIED';end if;
 if target_scope='class' and not exists(select 1 from public.classes c where c.id=target_scope_id and c.school_id=target_school_id and c.status='active')
 or target_scope='category' and not exists(select 1 from public.class_categories cc where cc.id=target_scope_id and cc.school_id=target_school_id)
 or target_scope='school' and target_scope_id is not null
 then raise exception using errcode='22023',message='EXCELLENCE_SCOPE_INVALID';end if;
 if target_starts_on is null or target_ends_on is null or target_starts_on<(statement_timestamp() at time zone 'Africa/Algiers')::date
 or target_ends_on<target_starts_on or target_ends_on-target_starts_on>366
 then raise exception using errcode='22023',message='EXCELLENCE_DATES_INVALID';end if;
 if not private.school_subscription_can_operate(target_school_id) then raise exception using errcode='42501',message='SCHOOL_SUBSCRIPTION_READ_ONLY';end if;
 if target_kind in ('hifz','revision','recitation','surah') then
  if target_surah is null or target_surah not between 1 and 114
   or target_ayah_start is null or target_ayah_end is null
   or target_ayah_start<1 or target_ayah_end<target_ayah_start or target_ayah_end>v_counts[target_surah]
   or (target_kind='surah' and (target_ayah_start<>1 or target_ayah_end<>v_counts[target_surah]))
  then raise exception using errcode='22023',message='EXCELLENCE_QURAN_TARGET_INVALID';end if;
 elsif target_surah is not null or target_ayah_start is not null or target_ayah_end is not null then
  raise exception using errcode='22023',message='EXCELLENCE_QURAN_TARGET_INVALID';
 end if;
 insert into excellence_private.races(school_id,organizer_id,organizer_role,title,kind,scope,class_id,category_id,starts_on,ends_on,goal,winner_count,participation,target_surah,target_ayah_start,target_ayah_end)
 values(target_school_id,auth.uid(),case when v_admin then 'school_admin' else 'teacher' end,btrim(target_title),target_kind,target_scope,
 case when target_scope='class' then target_scope_id end,case when target_scope='category' then target_scope_id end,
 target_starts_on,target_ends_on,btrim(target_goal),target_winner_count,coalesce(target_participation,false),target_surah,target_ayah_start,target_ayah_end)
 returning id into v_id;
 return v_id;
end;
$$;
revoke all on function public.create_excellence_race(uuid,text,text,text,uuid,date,date,text,integer,boolean,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.create_excellence_race(uuid,text,text,text,uuid,date,date,text,integer,boolean,integer,integer,integer) to authenticated;

-- Supervised judging foundation. Separate competition results from ordinary
-- academic grades. Automatic academic-record evidence is a later integration.
create table excellence_private.participants (
 race_id uuid not null references excellence_private.races(id),
 student_id uuid not null references public.students(id),
 class_id uuid not null references public.classes(id),
 student_name text not null, class_name text not null,
 quality integer check(quality between 0 and 100),
 completion integer check(completion between 0 and 100),
 evidence text check(char_length(btrim(evidence)) between 1 and 1000),
 judged_by uuid references public.profiles(id), judged_at timestamptz,
 final_score numeric(5,2), final_rank bigint,
 primary key(race_id,student_id),
 check((quality is null and completion is null and evidence is null and judged_by is null and judged_at is null)
 or (quality is not null and completion is not null and evidence is not null and judged_by is not null and judged_at is not null))
);
create table excellence_private.certificates (
 id uuid primary key default gen_random_uuid(),
 race_id uuid not null, student_id uuid not null,
 award_kind text not null check(award_kind in ('winner','participation')),
 competition_kind text not null,
 student_name text not null, race_title text not null, school_name text not null,
 awarded_rank bigint, issued_at timestamptz not null default now(),
 issued_by uuid not null references public.profiles(id),
 unique(race_id,student_id,award_kind),
 foreign key(race_id,student_id) references excellence_private.participants(race_id,student_id),
 check((award_kind='winner' and awarded_rank is not null) or (award_kind='participation' and awarded_rank is null))
);
create table excellence_private.events (
 id uuid primary key default gen_random_uuid(),race_id uuid not null references excellence_private.races(id),
 actor_id uuid not null references public.profiles(id), event_type text not null,
 details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
alter table excellence_private.participants enable row level security;
alter table excellence_private.certificates enable row level security;
alter table excellence_private.events enable row level security;
revoke all on excellence_private.participants,excellence_private.certificates,excellence_private.events from public,anon,authenticated;

create function excellence_private.can_manage_race(r excellence_private.races)
returns boolean language sql stable security definer set search_path='' as $$
 select excellence_private.school_manager(r.school_id)
 or (r.organizer_role='teacher' and r.organizer_id=auth.uid()
 and excellence_private.owns_class(r.school_id,r.class_id))
$$;
revoke all on function excellence_private.can_manage_race(excellence_private.races) from public,anon,authenticated;

-- Staff running a school race can delegate judging to the currently
-- assigned teacher, but never grant access to another class's participants.
create function excellence_private.can_view_assigned_race(r excellence_private.races)
returns boolean language sql stable security definer set search_path='' as $$
 select r.organizer_role='school_admin' and r.status in ('scheduled','active','completed')
 and exists(select 1 from excellence_private.participants p where p.race_id=r.id
 and excellence_private.owns_class(r.school_id,p.class_id))
$$;
revoke all on function excellence_private.can_view_assigned_race(excellence_private.races) from public,anon,authenticated;

create function excellence_private.lock_race(p_school uuid,p_race uuid)
returns excellence_private.races language plpgsql security definer set search_path='' as $$
declare r excellence_private.races%rowtype;
begin
 select * into r from excellence_private.races where id=p_race and school_id=p_school for update;
 if not found or not coalesce(excellence_private.can_manage_race(r),false) then
 raise exception using errcode='42501',message='EXCELLENCE_SCOPE_DENIED';end if;
 if not private.school_subscription_can_operate(p_school) then
 raise exception using errcode='42501',message='SCHOOL_SUBSCRIPTION_READ_ONLY';end if;
 return r;
end;
$$;
revoke all on function excellence_private.lock_race(uuid,uuid) from public,anon,authenticated;

create function public.launch_excellence_race(target_school_id uuid,target_race_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare r excellence_private.races%rowtype; n integer;
begin
 r:=excellence_private.lock_race(target_school_id,target_race_id);
 if r.status<>'draft' or r.starts_on<(statement_timestamp() at time zone 'Africa/Algiers')::date then
 raise exception using errcode='22023',message='EXCELLENCE_LAUNCH_INVALID';end if;
 insert into excellence_private.participants(race_id,student_id,class_id,student_name,class_name)
 select r.id,s.id,c.id,concat_ws(' ',s.first_name,s.last_name),c.name
 from public.students s join public.classes c on c.id=s.class_id and c.school_id=s.school_id and c.branch_id=s.branch_id
 left join public.duwams d on d.id=c.duwam_id and d.school_id=c.school_id and d.branch_id=c.branch_id and d.status='active'
 where s.school_id=r.school_id and s.status='active' and c.status='active'
 and (r.scope='school' or (r.scope='class' and c.id=r.class_id)
 or (r.scope='category' and d.category_id=r.category_id));
 get diagnostics n=row_count;
 if n=0 then raise exception using errcode='22023',message='EXCELLENCE_NO_PARTICIPANTS';end if;
 update excellence_private.races set status='scheduled' where id=r.id;
 insert into excellence_private.events(race_id,actor_id,event_type,details)
 values(r.id,auth.uid(),'launch',jsonb_build_object('participants',n,'scoring','manual_rubric_60_40_v1'));
 return n;
end;
$$;
revoke all on function public.launch_excellence_race(uuid,uuid) from public,anon,authenticated;
grant execute on function public.launch_excellence_race(uuid,uuid) to authenticated;

-- Organizer-only competition judging, not a write to the academic gradebook.
-- For the initial supervised rubric, every candidate must have a documented
-- score; missing data blocks finalization instead of becoming zero.
create function public.score_excellence_participant(
 target_school_id uuid,target_race_id uuid,target_student_id uuid,
 target_quality integer,target_completion integer,target_evidence text
) returns boolean language plpgsql security definer set search_path='' as $$
declare r excellence_private.races%rowtype; p excellence_private.participants%rowtype;
begin
 select * into r from excellence_private.races where id=target_race_id and school_id=target_school_id for update;
 if not found or not coalesce(excellence_private.can_manage_race(r) or excellence_private.can_view_assigned_race(r),false) then
 raise exception using errcode='42501',message='EXCELLENCE_SCOPE_DENIED';end if;
 if not private.school_subscription_can_operate(target_school_id) then
 raise exception using errcode='42501',message='SCHOOL_SUBSCRIPTION_READ_ONLY';end if;
 if r.status not in ('scheduled','active') or (statement_timestamp() at time zone 'Africa/Algiers')::date<r.starts_on
 or target_quality is null or target_quality not between 0 and 100
 or target_completion is null or target_completion not between 0 and 100
 or target_evidence is null or char_length(btrim(target_evidence)) not between 1 and 1000
 then raise exception using errcode='22023',message='EXCELLENCE_SCORE_INVALID';end if;
 select * into p from excellence_private.participants where race_id=r.id and student_id=target_student_id for update;
 if not found or not coalesce(excellence_private.can_manage_race(r) or excellence_private.owns_class(r.school_id,p.class_id),false) then raise exception using errcode='42501',message='EXCELLENCE_PARTICIPANT_DENIED';end if;
 update excellence_private.participants set quality=target_quality,completion=target_completion,
 evidence=btrim(target_evidence),judged_by=auth.uid(),judged_at=statement_timestamp()
 where race_id=r.id and student_id=p.student_id;
 insert into excellence_private.events(race_id,actor_id,event_type,details) values(r.id,auth.uid(),'score',
 jsonb_build_object('studentId',p.student_id,'oldQuality',p.quality,'oldCompletion',p.completion,
 'oldEvidence',p.evidence,'quality',target_quality,'completion',target_completion,'evidence',btrim(target_evidence)));
 return true;
end;
$$;
revoke all on function public.score_excellence_participant(uuid,uuid,uuid,integer,integer,text) from public,anon,authenticated;
grant execute on function public.score_excellence_participant(uuid,uuid,uuid,integer,integer,text) to authenticated;

create function public.finalize_excellence_race(target_school_id uuid,target_race_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare r excellence_private.races%rowtype; n integer; v_school_name text;
begin
 r:=excellence_private.lock_race(target_school_id,target_race_id);
 if r.status='completed' then return (select count(*)::integer from excellence_private.certificates where race_id=r.id);end if;
 if r.status not in ('scheduled','active') or (statement_timestamp() at time zone 'Africa/Algiers')::date<=r.ends_on
 then raise exception using errcode='22023',message='EXCELLENCE_FINALIZE_INVALID';end if;
 if not exists(select 1 from excellence_private.participants where race_id=r.id)
 or exists(select 1 from excellence_private.participants where race_id=r.id and quality is null)
 then raise exception using errcode='22023',message='EXCELLENCE_INCOMPLETE_SCORES';end if;
 -- Equal scores share rank; ties at award cutoff are all awarded.
 with scored as (
  select student_id,(quality*60+completion*40)/100.0 as score from excellence_private.participants where race_id=r.id
 ), ranked as (select student_id,score,rank() over(order by score desc) as place from scored)
 update excellence_private.participants p set final_score=x.score,final_rank=x.place
 from ranked x where p.race_id=r.id and p.student_id=x.student_id;
 select name into strict v_school_name from public.schools where id=r.school_id;
 insert into excellence_private.certificates(race_id,student_id,award_kind,competition_kind,student_name,race_title,school_name,awarded_rank,issued_by)
 select r.id,p.student_id,'winner',r.kind,p.student_name,r.title,v_school_name,p.final_rank,auth.uid()
 from excellence_private.participants p where p.race_id=r.id and p.final_rank<=r.winner_count
 on conflict(race_id,student_id,award_kind) do nothing;
 if r.participation then
 insert into excellence_private.certificates(race_id,student_id,award_kind,competition_kind,student_name,race_title,school_name,issued_by)
 select r.id,p.student_id,'participation',r.kind,p.student_name,r.title,v_school_name,auth.uid()
 from excellence_private.participants p where p.race_id=r.id and p.final_rank>r.winner_count
 on conflict(race_id,student_id,award_kind) do nothing;
 end if;
 update excellence_private.races set status='completed' where id=r.id;
 select count(*)::integer into n from excellence_private.certificates where race_id=r.id;
 insert into excellence_private.events(race_id,actor_id,event_type,details)
 values(r.id,auth.uid(),'finalize',jsonb_build_object('certificates',n,'scoring','manual_rubric_60_40_v1'));
 return n;
end;
$$;
revoke all on function public.finalize_excellence_race(uuid,uuid) from public,anon,authenticated;
grant execute on function public.finalize_excellence_race(uuid,uuid) to authenticated;

create function public.get_excellence_race_detail(target_school_id uuid,target_race_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r excellence_private.races%rowtype;
begin
 select * into r from excellence_private.races where id=target_race_id and school_id=target_school_id;
 if not found or not coalesce(excellence_private.can_manage_race(r) or excellence_private.can_view_assigned_race(r),false) then
 raise exception using errcode='42501',message='EXCELLENCE_SCOPE_DENIED';end if;
 return jsonb_build_object('goal',r.goal,'status',r.status,'canManage',excellence_private.can_manage_race(r),
 'participants',coalesce((select jsonb_agg(jsonb_build_object('id',p.student_id,'name',p.student_name,'className',p.class_name,
 'quality',p.quality,'completion',p.completion,'evidence',p.evidence,'score',p.final_score,'rank',p.final_rank)
 order by p.final_rank nulls last,p.student_name,p.student_id) from excellence_private.participants p where p.race_id=r.id and (excellence_private.can_manage_race(r) or excellence_private.owns_class(r.school_id,p.class_id))),'[]'::jsonb),
 'certificates',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'studentName',c.student_name,'raceTitle',c.race_title,
 'schoolName',c.school_name,'kind',c.competition_kind,'award',c.award_kind,'rank',c.awarded_rank,'issuedAt',c.issued_at)
 order by c.awarded_rank nulls last,c.student_name) from excellence_private.certificates c join excellence_private.participants p on p.race_id=c.race_id and p.student_id=c.student_id where c.race_id=r.id and (excellence_private.can_manage_race(r) or excellence_private.owns_class(r.school_id,p.class_id))),'[]'::jsonb));
end;
$$;
revoke all on function public.get_excellence_race_detail(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_excellence_race_detail(uuid,uuid) to authenticated;

create function public.cancel_excellence_race(target_school_id uuid,target_race_id uuid,target_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare r excellence_private.races%rowtype;
begin
 r:=excellence_private.lock_race(target_school_id,target_race_id);
 if r.status not in ('draft','scheduled','active') or target_reason is null
 or char_length(btrim(target_reason)) not between 1 and 500
 then raise exception using errcode='22023',message='EXCELLENCE_CANCEL_INVALID';end if;
 update excellence_private.races set status='cancelled' where id=r.id;
 insert into excellence_private.events(race_id,actor_id,event_type,details)
 values(r.id,auth.uid(),'cancel',jsonb_build_object('reason',btrim(target_reason)));
 return true;
end;
$$;
revoke all on function public.cancel_excellence_race(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.cancel_excellence_race(uuid,uuid,text) to authenticated;

-- Evidence preview: for each verse, use the latest explicitly recorded
-- evaluation in the frozen class, period and target. Repeated/overlapping
-- passages never count twice. Missing coverage is displayed, not fabricated.
create function public.suggest_excellence_quran_score(target_school_id uuid,target_race_id uuid,target_student_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r excellence_private.races%rowtype; p excellence_private.participants%rowtype; result jsonb;
begin
 select * into r from excellence_private.races where id=target_race_id and school_id=target_school_id;
 if not found or not coalesce(excellence_private.can_manage_race(r) or excellence_private.can_view_assigned_race(r),false) then
  raise exception using errcode='42501',message='EXCELLENCE_SCOPE_DENIED';end if;
 if r.status not in ('scheduled','active') or r.kind not in ('hifz','revision','recitation','surah') or r.target_surah is null then
  raise exception using errcode='22023',message='EXCELLENCE_EVIDENCE_UNAVAILABLE';end if;
 select * into p from excellence_private.participants where race_id=r.id and student_id=target_student_id;
 if not found or not coalesce(excellence_private.can_manage_race(r) or excellence_private.owns_class(r.school_id,p.class_id),false) then raise exception using errcode='42501',message='EXCELLENCE_PARTICIPANT_DENIED';end if;
 with verses as (
  select generate_series(r.target_ayah_start::integer,r.target_ayah_end::integer) as ayah
 ), latest as (
  select v.ayah,m.id,m.rating,m.recitation_result
  from verses v left join lateral (
   select q.id,q.rating,q.recitation_result from public.memorization_records q
   where q.school_id=r.school_id and q.class_id=p.class_id and q.student_id=p.student_id
   and q.record_date between r.starts_on and least(r.ends_on,(statement_timestamp() at time zone 'Africa/Algiers')::date)
   and q.surah_number=r.target_surah and v.ayah between q.ayah_start and q.ayah_end
   and ((r.kind='revision' and q.session_type in ('near_revision','distant_revision') and q.recitation_result in ('revised','not_revised'))
     or (r.kind in ('hifz','surah') and q.session_type='new_memorization' and q.recitation_result in ('memorized','not_memorized'))
     or (r.kind='recitation' and q.session_type='new_hifz' and q.recitation_result in ('memorized','not_memorized')))
   order by q.record_date desc,q.updated_at desc,q.id desc limit 1
  ) m on true
 ), stats as (
  select count(*)::integer total,count(id)::integer observed,
  count(*) filter(where recitation_result in ('memorized','revised'))::integer achieved,
  round(avg(case when recitation_result in ('not_memorized','not_revised') then 0
  when rating=5 then 100 when rating=4 then 80 when rating in (2,3) then 50 when rating=1 then 0 end))::integer quality,
  coalesce(jsonb_agg(distinct id) filter(where id is not null),'[]'::jsonb) source_ids
  from latest
 )
 select jsonb_build_object('total',total,'observed',observed,'achieved',achieved,
 'quality',quality,'completion',case when observed=total then round(100.0*achieved/total)::integer end,
 'sourceIds',source_ids,'surah',r.target_surah,'fromAyah',r.target_ayah_start,'toAyah',r.target_ayah_end)
 into result from stats;
 return result;
end;
$$;
revoke all on function public.suggest_excellence_quran_score(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.suggest_excellence_quran_score(uuid,uuid,uuid) to authenticated;

-- Notify only currently linked, active guardians; no student notifications.
-- Explicit send action, repeat calls cannot create duplicate inbox entries.
create function public.notify_excellence_certificate(target_school_id uuid,target_certificate_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare r excellence_private.races%rowtype; c excellence_private.certificates%rowtype; g record; n integer:=0; v_notification uuid; v_student public.students%rowtype;
begin
 select cert.* into c from excellence_private.certificates cert join excellence_private.races race on race.id=cert.race_id
 where cert.id=target_certificate_id and race.school_id=target_school_id;
 if not found then raise exception using errcode='42501',message='EXCELLENCE_SCOPE_DENIED';end if;
 r:=excellence_private.lock_race(target_school_id,c.race_id);
 if r.status<>'completed' then raise exception using errcode='22023',message='EXCELLENCE_FINALIZE_INVALID';end if;
 select * into v_student from public.students where school_id=r.school_id and id=c.student_id;
 if not found then raise exception using errcode='42501',message='EXCELLENCE_PARTICIPANT_DENIED';end if;
 for g in select distinct sg.guardian_profile_id from public.student_guardians sg
 join public.profiles p on p.id=sg.guardian_profile_id and p.status='active'
 where sg.school_id=r.school_id and sg.student_id=c.student_id and sg.status='active'
 loop
  v_notification:=public.create_learning_follow_up_notification(r.school_id,v_student.branch_id,v_student.class_id,
  g.guardian_profile_id,c.student_id,'guardians','excellence_certificate','تهنئة من سباق المتميزين',
  left('نبارك لتلميذكم '||c.student_name||' '||case when c.award_kind='winner' then 'حصوله على المركز '||c.awarded_rank::text else 'مشاركته' end||' في مسابقة '||c.race_title||'. صدرت شهادة باسمه لدى المدرسة.',700),
  '/parent/excellence-certificates','excellence_certificate',c.id);
  if v_notification is not null then n:=n+1;end if;
 end loop;
 insert into excellence_private.events(race_id,actor_id,event_type,details)
 values(r.id,auth.uid(),'notify_certificate',jsonb_build_object('certificateId',c.id,'newNotifications',n));
 return n;
end;
$$;
revoke all on function public.notify_excellence_certificate(uuid,uuid) from public,anon,authenticated;
grant execute on function public.notify_excellence_certificate(uuid,uuid) to authenticated;

-- Earned badges derive solely from finalized winner certificates. No free-form
-- awards, cumulative point inflation, or fabricated participant achievements.
create function public.get_excellence_badges(target_school_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_admin boolean; result jsonb;
begin
 if auth.uid() is null or not public.current_profile_is_active() or not public.is_active_school_member(target_school_id)
 then raise exception using errcode='42501',message='EXCELLENCE_ACCESS_REQUIRED';end if;
 v_admin:=excellence_private.school_manager(target_school_id);
 if not v_admin and not exists(select 1 from public.classes cl where cl.school_id=target_school_id and excellence_private.owns_class(cl.school_id,cl.id))
 then raise exception using errcode='42501',message='EXCELLENCE_ACCESS_REQUIRED';end if;
 select coalesce(jsonb_agg(jsonb_build_object('studentId',b.student_id,'name',b.student_name,
 'kind',b.competition_kind,'wins',b.wins,'bestRank',b.best_rank) order by b.wins desc,b.student_name),'[]'::jsonb)
 into result from (
 select c.student_id,max(c.student_name) student_name,c.competition_kind,count(*) wins,min(c.awarded_rank) best_rank
 from excellence_private.certificates c
 join excellence_private.races r on r.id=c.race_id and r.status='completed'
 join excellence_private.participants p on p.race_id=c.race_id and p.student_id=c.student_id
 where r.school_id=target_school_id and c.award_kind='winner'
 and (v_admin or excellence_private.owns_class(r.school_id,p.class_id))
 group by c.student_id,c.competition_kind
 ) b;
 return result;
end;
$$;
revoke all on function public.get_excellence_badges(uuid) from public,anon,authenticated;
grant execute on function public.get_excellence_badges(uuid) to authenticated;

-- Guardian read-only certificate archive. The current active relationship,
-- not a historical notification or browser-supplied student ID, grants access.
create function public.get_my_excellence_certificates()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.current_profile_is_active() then
  raise exception using errcode='42501',message='EXCELLENCE_ACCESS_REQUIRED';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'studentName',c.student_name,
 'schoolName',c.school_name,'raceTitle',c.race_title,'kind',c.competition_kind,
 'award',c.award_kind,'rank',c.awarded_rank,'issuedAt',c.issued_at)
 order by c.issued_at desc,c.id),'[]'::jsonb) into result
 from excellence_private.certificates c
 join excellence_private.races r on r.id=c.race_id and r.status='completed'
 where exists(select 1 from public.student_guardians sg
 where sg.school_id=r.school_id and sg.student_id=c.student_id
 and sg.guardian_profile_id=auth.uid() and sg.status='active');
 return result;
end;
$$;
revoke all on function public.get_my_excellence_certificates() from public,anon,authenticated;
grant execute on function public.get_my_excellence_certificates() to authenticated;

-- Supervised attendance suggestions: only actual recorded sessions.
-- Excused absences do not reduce the score; missing records block suggestions.
create function public.suggest_excellence_attendance_score(target_school_id uuid,target_race_id uuid,target_student_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r excellence_private.races%rowtype; p excellence_private.participants%rowtype; result jsonb;
begin
 select * into r from excellence_private.races where id=target_race_id and school_id=target_school_id;
 if not found or not coalesce(excellence_private.can_manage_race(r) or excellence_private.can_view_assigned_race(r),false) then raise exception using errcode='42501',message='EXCELLENCE_SCOPE_DENIED';end if;
 if r.status not in ('scheduled','active') or r.kind<>'attendance' then raise exception using errcode='22023',message='EXCELLENCE_EVIDENCE_UNAVAILABLE';end if;
 select * into p from excellence_private.participants where race_id=r.id and student_id=target_student_id;
 if not found or not coalesce(excellence_private.can_manage_race(r) or excellence_private.owns_class(r.school_id,p.class_id),false) then raise exception using errcode='42501',message='EXCELLENCE_PARTICIPANT_DENIED';end if;
 with stats as (
 select count(*)::integer total,count(a.id)::integer observed,
 count(*) filter(where a.status='excused_absence')::integer excused,
 count(*) filter(where a.status='present')::integer punctual,
 count(*) filter(where a.status in ('present','late'))::integer attended,
 coalesce(jsonb_agg(a.id) filter(where a.id is not null),'[]'::jsonb) source_ids
 from public.attendance_sessions se left join public.attendance_records a on a.session_id=se.id and a.school_id=se.school_id and a.branch_id=se.branch_id and a.class_id=se.class_id and a.student_id=p.student_id
 where se.school_id=r.school_id and se.class_id=p.class_id and se.session_date between r.starts_on and least(r.ends_on,(statement_timestamp() at time zone 'Africa/Algiers')::date)
 )
 select jsonb_build_object('total',total,'observed',observed,'excused',excused,'achieved',attended,
 'quality',case when observed=total and total>excused then round(100.0*punctual/(total-excused))::integer end,
 'completion',case when observed=total and total>excused then round(100.0*attended/(total-excused))::integer end,'sourceIds',source_ids)
 into result from stats;
 return result;
end;
$$;
revoke all on function public.suggest_excellence_attendance_score(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.suggest_excellence_attendance_score(uuid,uuid,uuid) to authenticated;

-- Review gates: integration with academic evidence, per-kind scoring rules,
-- eligible exclusions, category comparability, guardian isolation, certificate
-- revocation and verification, cancellation, and isolated behavior tests.
rollback;
