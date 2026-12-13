-- Synthetic fixtures only. Run inside an isolated test transaction after the draft DDL.
do $qa$
declare
 sc constant uuid:='10000000-0000-4000-8000-000000000001';
 other_school constant uuid:='10000000-0000-4000-8000-000000000002';
 adm constant uuid:='60000000-0000-4000-8000-000000000001';
 tch constant uuid:='60000000-0000-4000-8000-000000000003';
 branch_id uuid:=gen_random_uuid(); empty_class uuid:=gen_random_uuid(); used_class uuid:=gen_random_uuid();
 empty_teacher uuid:=gen_random_uuid(); used_teacher uuid:=gen_random_uuid(); empty_student uuid:=gen_random_uuid(); used_student uuid:=gen_random_uuid();
 fresh_branch uuid:=gen_random_uuid(); fresh_student uuid:=gen_random_uuid(); main_branch uuid; v jsonb; denied boolean:=false; rejected boolean:=false; deleted boolean; audit_count int;
 suffix text:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
begin
 if not exists(select 1 from public.schools where id=sc) then raise exception 'Synthetic fixture missing';end if;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 select id into main_branch from public.branches where school_id=sc and is_main limit 1;
 if main_branch is null then raise exception 'QA main branch missing';end if;
 v:=public.preview_academic_entity_deletion(sc,'branch',main_branch);
 if not (v->'blockers' @> '["MAIN_BRANCH"]'::jsonb) then raise exception 'QA main branch not protected';end if;
 insert into public.branches(id,school_id,name,code,is_main) values(branch_id,sc,'Synthetic unused branch','QA_'||suffix,false);
 insert into public.classes(id,school_id,branch_id,name,code,status,created_by) values
 (empty_class,sc,branch_id,'Synthetic empty class','QE_'||suffix,'active',adm),
 (used_class,sc,branch_id,'Synthetic linked class','QU_'||suffix,'active',adm);
 insert into public.teachers(id,school_id,branch_id,first_name,last_name,gender,status,created_by) values
 (empty_teacher,sc,branch_id,'Synthetic','Empty','male','active',adm),
 (used_teacher,sc,branch_id,'Synthetic','Assigned','male','active',adm);
 insert into public.class_teachers(school_id,branch_id,class_id,teacher_id,status) values(sc,branch_id,used_class,used_teacher,'active');
 insert into public.students(id,school_id,branch_id,class_id,first_name,last_name,birth_date,gender,guardian_name,guardian_relation,guardian_phone,status,created_by) values
 (empty_student,sc,branch_id,null,'Synthetic','Empty',date '2016-01-01','male','Synthetic Guardian','father','0550000000','active',adm),
 (used_student,sc,branch_id,used_class,'Synthetic','Linked',date '2016-01-02','male','Synthetic Guardian','father','0550000000','active',adm);
 v:=public.preview_academic_entity_deletion(sc,'branch',branch_id);
 if (v->>'canDelete')::boolean then raise exception 'QA branch dependencies';end if;
 v:=public.preview_academic_entity_deletion(sc,'class',used_class);
 if (v->>'canDelete')::boolean then raise exception 'QA class dependencies';end if;
 v:=public.preview_academic_entity_deletion(sc,'teacher',used_teacher);
 if (v->>'canDelete')::boolean then raise exception 'QA assigned teacher dependencies';end if;
 begin perform public.delete_unused_academic_entity(sc,'class',used_class,'Synthetic test'); exception when foreign_key_violation then rejected:=true;end;
 if not rejected or not exists(select 1 from public.classes where id=used_class) then raise exception 'QA dependency deletion not blocked';end if;
 begin perform public.preview_academic_entity_deletion(other_school,'class',empty_class); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA cross tenant';end if;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 denied:=false;
 begin perform public.preview_academic_entity_deletion(sc,'class',empty_class); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA teacher delete';end if;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 -- Check an unused student first; a later historical reference must invalidate that successful preview.
 v:=public.preview_academic_entity_deletion(sc,'student',empty_student);
 if not (v->>'canDelete')::boolean then raise exception 'QA initial preview unexpectedly blocked';end if;
 -- A JSON roster reference is not a student FK; it must still block deletion.
 insert into excellence_private.paper_followup_sheets(school_id,branch_id,class_id,teacher_id,session_date,class_name,teacher_name,roster,page_number,page_total,issued_by)
 values(sc,branch_id,used_class,used_teacher,current_date,'Synthetic class','Synthetic teacher',jsonb_build_array(jsonb_build_object('id',empty_student,'name','Synthetic')),1,1,adm);
 v:=public.preview_academic_entity_deletion(sc,'student',empty_student);
 if (v->>'canDelete')::boolean or not (v->'blockers' @> '["HISTORICAL_REFERENCES"]'::jsonb) then raise exception 'QA historical roster protection';end if;
 rejected:=false;
 begin perform public.delete_unused_academic_entity(sc,'student',empty_student,'Synthetic stale preview'); exception when foreign_key_violation then rejected:=true;end;
 if not rejected or not exists(select 1 from public.students where id=empty_student) or exists(select 1 from academic_lifecycle_private.deletion_audit where entity_id=empty_student) then raise exception 'QA stale preview was not safely rejected';end if;
 rejected:=false;
 begin perform public.delete_unused_academic_entity(sc,'class',empty_class,'   '); exception when invalid_parameter_value then rejected:=true;end;
 if not rejected or not exists(select 1 from public.classes where id=empty_class) then raise exception 'QA empty reason not blocked';end if;
 -- Delete only the synthetic unused class and teacher, after successful preview.
 v:=public.preview_academic_entity_deletion(sc,'class',empty_class);
 if not (v->>'canDelete')::boolean then raise exception 'QA empty class blocked: %',v->'blockers';end if;
 deleted:=public.delete_unused_academic_entity(sc,'class',empty_class,'Synthetic unused class');
 if not deleted or exists(select 1 from public.classes where id=empty_class) then raise exception 'QA empty class deletion';end if;
 v:=public.preview_academic_entity_deletion(sc,'teacher',empty_teacher);
 if not (v->>'canDelete')::boolean then raise exception 'QA empty teacher blocked: %',v->'blockers';end if;
 deleted:=public.delete_unused_academic_entity(sc,'teacher',empty_teacher,'Synthetic unused teacher');
 if not deleted or exists(select 1 from public.teachers where id=empty_teacher) then raise exception 'QA empty teacher deletion';end if;
 insert into public.branches(id,school_id,name,code,is_main) values(fresh_branch,sc,'Synthetic standalone branch','QF_'||suffix,false);
 insert into public.students(id,school_id,branch_id,first_name,last_name,birth_date,gender,guardian_name,guardian_relation,guardian_phone,status,created_by)
 values(fresh_student,sc,fresh_branch,'Synthetic','Standalone',date '2016-01-03','male','Synthetic Guardian','father','0550000000','active',adm);
 v:=public.preview_academic_entity_deletion(sc,'student',fresh_student);
 if not (v->>'canDelete')::boolean then raise exception 'QA unused student blocked: %',v->'blockers';end if;
 deleted:=public.delete_unused_academic_entity(sc,'student',fresh_student,'Synthetic unused student');
 if not deleted or exists(select 1 from public.students where id=fresh_student) then raise exception 'QA unused student deletion';end if;
 v:=public.preview_academic_entity_deletion(sc,'branch',fresh_branch);
 if not (v->>'canDelete')::boolean then raise exception 'QA unused branch blocked: %',v->'blockers';end if;
 deleted:=public.delete_unused_academic_entity(sc,'branch',fresh_branch,'Synthetic unused branch');
 if not deleted or exists(select 1 from public.branches where id=fresh_branch) then raise exception 'QA unused branch deletion';end if;
 select count(*) into audit_count from academic_lifecycle_private.deletion_audit where entity_id in (empty_class,empty_teacher,fresh_student,fresh_branch) and school_id=sc and actor_id=adm;
 if audit_count<>4 then raise exception 'QA deletion audit';end if;
 if has_table_privilege('authenticated','public.branches','DELETE') or has_table_privilege('authenticated','public.branches','TRUNCATE') or has_function_privilege('anon','public.delete_unused_academic_entity(uuid,text,uuid,text)','EXECUTE') then raise exception 'QA browser bypass';end if;
end $qa$;
select 'Synthetic main branch, cross-tenant, teacher denial, FK protection, JSON roster protection, stale-preview recheck, mandatory reason, all four unused entity deletions and audit passed' as qa;
