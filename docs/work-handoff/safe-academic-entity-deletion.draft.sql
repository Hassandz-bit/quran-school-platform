-- Review draft: not a deployed migration. Validate on an isolated database.
begin;
create schema if not exists academic_lifecycle_private;
revoke all on schema academic_lifecycle_private from public,anon,authenticated;
create table academic_lifecycle_private.deletion_audit (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null,
 branch_id uuid not null,
 entity_kind text not null check(entity_kind in ('student','teacher','class','branch')),
 entity_id uuid not null,
 actor_id uuid not null,
 reason text not null check(char_length(btrim(reason)) between 1 and 500),
 deleted_at timestamptz not null default statement_timestamp()
);
alter table academic_lifecycle_private.deletion_audit enable row level security;
revoke all on academic_lifecycle_private.deletion_audit from public,anon,authenticated;

-- Fixed relation allowlist. Scan UUID/JSON reference fields conservatively.
-- Optional modules may not exist in an older installation; present relations
-- are always inspected. Only a boolean is returned, never historical contents.
create function academic_lifecycle_private.historical_reference_tables()
returns setof regclass language sql stable set search_path='' as $$
 select to_regclass(q.name) from unnest(array[
 'academic_private.delegated_write_audit','excellence_private.badge_awards','excellence_private.badge_cycles',
 'excellence_private.conduct_assessment_audit','excellence_private.events',
 'excellence_private.paper_followup_sheets',
 'public.app_notifications','public.attendance_record_history','public.attendance_sync_operations',
 'public.guardian_access_events','public.guardian_import_batches','public.guardian_import_rows',
 'public.memorization_follow_up_note_history','public.memorization_record_history',
 'public.notification_campaigns','public.payroll_audit_events','public.platform_audit_log',
 'public.school_backup_events','public.school_backup_snapshots','public.school_track_result_history',
 'public.staff_attendance_history','public.student_import_batches','public.student_import_rows',
 'public.treasury_audit_events','public.treasury_movements'
 ]::text[]) q(name) where to_regclass(q.name) is not null order by q.name
$$;
revoke all on function academic_lifecycle_private.historical_reference_tables() from public,anon,authenticated;

create function academic_lifecycle_private.has_historical_reference(p_school uuid,p_id uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare rel regclass; predicate text; scoped boolean; hit boolean;
begin
 for rel in select academic_lifecycle_private.historical_reference_tables() loop
  select string_agg(case
    when a.atttypid='uuid'::regtype then format('r.%I=$2',a.attname)
    when a.atttypid in ('json'::regtype,'jsonb'::regtype,'uuid[]'::regtype) or a.attname='target_path'
       then format('strpos(lower(r.%I::text),$2::text)>0',a.attname)
    end,' or ' order by a.attnum),
    coalesce(bool_or(a.attname='school_id' and a.atttypid='uuid'::regtype),false)
  into predicate,scoped
  from pg_attribute a where a.attrelid=rel and a.attnum>0 and not a.attisdropped and a.attname<>'school_id';
  -- school_id is deliberately excluded from the reference predicate.
  select exists(select 1 from pg_attribute a where a.attrelid=rel and a.attname='school_id' and a.atttypid='uuid'::regtype and not a.attisdropped) into scoped;
  if predicate is null then continue;end if;
  execute format('select exists(select 1 from %s r where %s (%s))',rel,case when scoped then 'r.school_id=$1 and' else '' end,predicate) into hit using p_school,p_id;
  if hit then return true;end if;
 end loop;
 return false;
end;$$;
revoke all on function academic_lifecycle_private.has_historical_reference(uuid,uuid) from public,anon,authenticated;

-- Internal endpoint accepts only four allowlisted relations. No arbitrary SQL.
-- Lock the parent record before checking dependencies so concurrent FK writes
-- cannot race a deletion. Reject ALL references, including cascade and SET NULL.
create function academic_lifecycle_private.inspect_entity(
 p_school uuid,p_kind text,p_id uuid,p_lock boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_relation regclass;
 v_permission text;
 v_entity jsonb;
 v_branch uuid;
 fk record;
 v_join text;
 v_exists boolean;
 v_blockers jsonb:='[]'::jsonb;
begin
 if auth.uid() is null or not public.current_profile_is_active()
  or not public.is_active_school_member(p_school) then
  raise exception using errcode='42501',message='ENTITY_DELETE_NOT_AUTHORIZED';
 end if;
 case p_kind
  when 'student' then v_relation:='public.students'::regclass;v_permission:='students.manage';
  when 'teacher' then v_relation:='public.teachers'::regclass;v_permission:='teachers.manage';
  when 'class' then v_relation:='public.classes'::regclass;v_permission:='classes.manage';
  when 'branch' then v_relation:='public.branches'::regclass;v_permission:='branches.manage';
  else raise exception using errcode='22023',message='ENTITY_DELETE_INVALID_KIND';
 end case;
 -- Never expose existence of rows belonging to another school.
 execute format('select to_jsonb(t) from %s t where t.id=$1 and t.school_id=$2%s',
    v_relation,case when p_lock then ' for update of t' else '' end)
 into v_entity using p_id,p_school;
 if v_entity is null then raise exception using errcode='42501',message='ENTITY_DELETE_NOT_AUTHORIZED';end if;
 v_branch:=case when p_kind='branch' then p_id else (v_entity->>'branch_id')::uuid end;
 -- Only authorized active administrative roles, never ordinary teachers.
 if not exists(
   select 1 from public.school_memberships m
   join public.membership_roles mr on mr.membership_id=m.id and mr.school_id=m.school_id
   join public.roles r on r.id=mr.role_id and r.school_id=m.school_id and r.status='active'
   join public.role_permissions rp on rp.school_id=r.school_id and rp.role_id=r.id
   join public.permissions perm on perm.id=rp.permission_id and perm.code=v_permission
   where m.school_id=p_school and m.profile_id=auth.uid() and m.status='active'
   and (mr.branch_id is null or mr.branch_id=v_branch)
   and (r.code='school_admin' or (r.code='branch_manager' and p_kind<>'branch'))
 ) then raise exception using errcode='42501',message='ENTITY_DELETE_NOT_AUTHORIZED';end if;
 if p_kind='branch' and coalesce((v_entity->>'is_main')::boolean,false) then
  v_blockers:=v_blockers||jsonb_build_array('MAIN_BRANCH');
 end if;
 if p_kind='teacher' and v_entity->>'profile_id' is not null then
  v_blockers:=v_blockers||jsonb_build_array('LINKED_ACCOUNT');
 end if;
 if not coalesce(private.school_subscription_can_operate(p_school),false) then
  v_blockers:=v_blockers||jsonb_build_array('SUBSCRIPTION_RESTRICTED');
 end if;
 if p_kind='student' and nullif(v_entity->>'photo_path','') is not null then
  v_blockers:=v_blockers||jsonb_build_array('STUDENT_PHOTO');
 end if;
 -- Keep historic references even when the entity is no longer constrained by an FK.
 if academic_lifecycle_private.has_historical_reference(p_school,p_id) then
  v_blockers:=v_blockers||jsonb_build_array('HISTORICAL_REFERENCES');
 end if;
 if exists(select 1 from storage.objects o where o.bucket_id in ('student-photos','school-documents') and strpos(lower(o.name),p_id::text)>0) and not (v_blockers @> jsonb_build_array('HISTORICAL_REFERENCES')) then
  v_blockers:=v_blockers||jsonb_build_array('HISTORICAL_REFERENCES');
 end if;

 for fk in select c.oid,c.conrelid,c.conkey,c.confkey
   from pg_catalog.pg_constraint c where c.contype='f' and c.confrelid=v_relation
 loop
  select string_agg(format('d.%I=t.%I',da.attname,pa.attname),' and ' order by k.ord)
    into v_join
  from unnest(fk.conkey,fk.confkey) with ordinality k(dep_num,parent_num,ord)
  join pg_catalog.pg_attribute da on da.attrelid=fk.conrelid and da.attnum=k.dep_num
  join pg_catalog.pg_attribute pa on pa.attrelid=v_relation and pa.attnum=k.parent_num;
  if v_join is null then raise exception 'ENTITY_DELETE_DEPENDENCY_CHECK_FAILED';end if;
  execute format('select exists(select 1 from %s d join %s t on %s where t.id=$1 and t.school_id=$2)',
     fk.conrelid::regclass,v_relation,v_join)
   into v_exists using p_id,p_school;
  if v_exists then
   -- Generic category, not internal relation names or other students' data.
   v_blockers:=v_blockers||jsonb_build_array('LINKED_RECORDS');
   exit;
  end if;
 end loop;
 return jsonb_build_object('canDelete',jsonb_array_length(v_blockers)=0,'blockers',v_blockers,
   'branchId',v_branch,'name',case when p_kind in ('teacher','student')
    then concat_ws(' ',v_entity->>'first_name',v_entity->>'last_name')
    else v_entity->>'name' end);
end;
$$;
revoke all on function academic_lifecycle_private.inspect_entity(uuid,text,uuid,boolean) from public,anon,authenticated;

create function public.preview_academic_entity_deletion(
 target_school_id uuid,target_kind text,target_id uuid
) returns jsonb language sql security definer set search_path='' as $$
 select academic_lifecycle_private.inspect_entity(target_school_id,target_kind,target_id,false)
$$;
revoke all on function public.preview_academic_entity_deletion(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.preview_academic_entity_deletion(uuid,text,uuid) to authenticated;

create function public.delete_unused_academic_entity(
 target_school_id uuid,target_kind text,target_id uuid,target_reason text
) returns boolean language plpgsql security definer set search_path='' as $$
declare
 v_check jsonb;
 v_relation regclass;
 v_count integer;
 v_history_relation regclass;
begin
 if target_reason is null or char_length(btrim(target_reason)) not between 1 and 500 then
  raise exception using errcode='22023',message='ENTITY_DELETE_REASON_REQUIRED';
 end if;
 -- Acquire locks only after authorization/initial eligibility. A timeout fails closed.
 v_check:=academic_lifecycle_private.inspect_entity(target_school_id,target_kind,target_id,false);
 if not coalesce((v_check->>'canDelete')::boolean,false) then
  raise exception using errcode='23503',message='ENTITY_DELETE_HAS_DEPENDENCIES';
 end if;
 perform set_config('lock_timeout','1500ms',true);
 -- Serialize non-FK writers during the authoritative dependency recheck.
 for v_history_relation in select academic_lifecycle_private.historical_reference_tables() loop
  execute format('lock table %s in share row exclusive mode',v_history_relation);
 end loop;
 v_check:=academic_lifecycle_private.inspect_entity(target_school_id,target_kind,target_id,true);
 if not coalesce((v_check->>'canDelete')::boolean,false) then
  raise exception using errcode='23503',message='ENTITY_DELETE_HAS_DEPENDENCIES';
 end if;
 v_relation:=case target_kind when 'student' then 'public.students'::regclass
   when 'teacher' then 'public.teachers'::regclass
   when 'class' then 'public.classes'::regclass
   when 'branch' then 'public.branches'::regclass end;
 execute format('delete from %s where id=$1 and school_id=$2',v_relation)
  using target_id,target_school_id;
 get diagnostics v_count=row_count;
 if v_count<>1 then raise exception 'ENTITY_DELETE_UNEXPECTED_COUNT';end if;
 insert into academic_lifecycle_private.deletion_audit(school_id,branch_id,entity_kind,entity_id,actor_id,reason)
 values(target_school_id,(v_check->>'branchId')::uuid,target_kind,target_id,auth.uid(),btrim(target_reason));
 return true;
end;
$$;
revoke all on function public.delete_unused_academic_entity(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.delete_unused_academic_entity(uuid,text,uuid,text) to authenticated;

-- Direct client DELETE must not bypass the dependency recheck; preserve admin RPC.
revoke delete,truncate on public.students,public.teachers,public.classes,public.branches from public,anon,authenticated;
-- Required before migration:
-- 1. Inventory non-FK dependencies (polymorphic document IDs, JSON job payloads,
--    storage objects, paper registration, offline queues, audit references).
-- 2. Remove or restrict legacy branch DELETE grants/policy bypass; review all
--    other RPCs/service-role paths and TRUNCATE privileges.
-- 3. Test all four entity types, tenant scope, concurrency, cascade prevention,
--    linked accounts, main branch, and historical academic/financial records.
-- 4. Archive workflow must preserve history and existing access semantics.
-- Do not promote this draft without isolated integration tests.
rollback;
