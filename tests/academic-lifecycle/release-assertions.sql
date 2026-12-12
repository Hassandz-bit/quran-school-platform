-- Synthetic transaction only: deployment permissions, bypass and rollback.
do $qa$
declare
 sc uuid:='10000000-0000-4000-8000-000000000001';
 br uuid:='20000000-0000-4000-8000-000000000001';
 adm uuid:='60000000-0000-4000-8000-000000000001';
 v_id uuid:=gen_random_uuid(); denied boolean:=false; f record;
begin
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('academic_private','academic_lifecycle_private') loop
  if has_function_privilege('authenticated',f.oid,'EXECUTE') or has_function_privilege('anon',f.oid,'EXECUTE') then raise exception 'private function exposed';end if;
 end loop;
 if has_function_privilege('anon','public.get_academic_lifecycle_capabilities()','EXECUTE') then raise exception 'anonymous capability exposure';end if;
 if not (public.get_academic_lifecycle_capabilities()->>'safeDeletion')::boolean then raise exception 'release capability absent';end if;
 insert into students(id,school_id,branch_id,first_name,last_name,birth_date,gender,guardian_name,guardian_relation,guardian_phone,status,created_by)
 values(v_id,sc,br,'Synthetic','Release','2016-01-01','male','Synthetic','father','0550000000','active',adm);
 begin delete from students s where s.id=v_id;exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'definer bypass';end if;
 update academic_private.release_control set substitution_enabled=false,deletion_enabled=false;
 if (public.get_academic_lifecycle_capabilities()->>'safeDeletion')::boolean or (public.get_academic_lifecycle_capabilities()->>'substitution')::boolean then raise exception 'rollback capability still enabled';end if;
 denied:=false;
 begin perform public.delete_unused_academic_entity(sc,'student',v_id,'Synthetic');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'rollback deletion still enabled';end if;
 update academic_private.release_control set substitution_enabled=true,deletion_enabled=true;
 execute 'set local role authenticated';
 perform public.delete_unused_academic_entity(sc,'student',v_id,'Synthetic release');
 execute 'reset role';
 denied:=false;
 begin insert into students(id,school_id,branch_id,first_name,last_name,birth_date,gender,guardian_name,guardian_relation,guardian_phone,status,created_by)
 values(v_id,sc,br,'Synthetic','Resurrection','2016-01-01','male','Synthetic','father','0550000000','active',adm);
 exception when foreign_key_violation then denied:=true;end;
 if not denied then raise exception 'deleted identity reused';end if;
 if exists(select 1 from academic_lifecycle_private.deletion_context) then raise exception 'deletion context leaked';end if;
end $qa$;
select 'Private ACLs, authenticated delete, legacy bypass denial, identity reuse denial and non-destructive rollback passed' qa;
