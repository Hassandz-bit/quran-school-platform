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
 'startsOn',r.starts_on,'endsOn',r.ends_on,'status',r.status,'winnerCount',r.winner_count) order by r.created_at desc),'[]'::jsonb)
 into v_races from excellence_private.races r where r.school_id=target_school_id
 and (v_admin or (r.organizer_id=auth.uid() and excellence_private.owns_class(r.school_id,r.class_id)));
 return jsonb_build_object('races',v_races,'classes',v_classes,'categories',v_categories,
 'canSchool',v_admin,'canCreate',v_admin or jsonb_array_length(v_classes)>0);
end;
$$;
revoke all on function public.get_excellence_workspace(uuid) from public,anon,authenticated;
grant execute on function public.get_excellence_workspace(uuid) to authenticated;

create function public.create_excellence_race(
 target_school_id uuid,target_title text,target_kind text,target_scope text,target_scope_id uuid,
 target_starts_on date,target_ends_on date,target_goal text,target_winner_count integer,target_participation boolean
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_admin boolean; v_id uuid;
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
 insert into excellence_private.races(school_id,organizer_id,organizer_role,title,kind,scope,class_id,category_id,starts_on,ends_on,goal,winner_count,participation)
 values(target_school_id,auth.uid(),case when v_admin then 'school_admin' else 'teacher' end,btrim(target_title),target_kind,target_scope,
 case when target_scope='class' then target_scope_id end,case when target_scope='category' then target_scope_id end,
 target_starts_on,target_ends_on,btrim(target_goal),target_winner_count,coalesce(target_participation,false))
 returning id into v_id;
 return v_id;
end;
$$;
revoke all on function public.create_excellence_race(uuid,text,text,text,uuid,date,date,text,integer,boolean) from public,anon,authenticated;
grant execute on function public.create_excellence_race(uuid,text,text,text,uuid,date,date,text,integer,boolean) to authenticated;

-- Before promotion: add subscription entitlement guard for every mutation,
-- verify role and tenant isolation, snapshot eligible participants and
-- comparable categories, implement launch/cancel/finalize, scoring evidence
-- and immutable result/certificate generation. No fabricated results.
rollback;
