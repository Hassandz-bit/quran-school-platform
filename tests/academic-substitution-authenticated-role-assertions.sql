-- Synthetic fixture only; run before isolated draft rollback.
do $qa$
declare
 sc constant uuid:='10000000-0000-4000-8000-000000000001';
 br constant uuid:='20000000-0000-4000-8000-000000000001';
 adm constant uuid:='60000000-0000-4000-8000-000000000001';
 tch constant uuid:='60000000-0000-4000-8000-000000000003';
 grd constant uuid:='60000000-0000-4000-8000-000000000009';
 d date:=(statement_timestamp() at time zone 'Africa/Algiers')::date;
 cl uuid:=gen_random_uuid(); original uuid:=gen_random_uuid(); substitute uuid; st uuid:=gen_random_uuid();
 abs_id uuid:=gen_random_uuid(); grant_id uuid; op_id uuid:=gen_random_uuid(); qop_id uuid:=gen_random_uuid(); qid uuid; second_id uuid; a_result record; w jsonb; rr jsonb; qr jsonb; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 insert into public.classes(id,school_id,branch_id,name,code,status,study_days,start_time,end_time,created_by)
 values(cl,sc,br,'Synthetic substitute session','QT_'||upper(substr(replace(cl::text,'-',''),1,8)),'active',array['sunday','monday','tuesday','wednesday','thursday','friday','saturday'],time '00:00',time '23:59',adm);
 insert into public.teachers(id,school_id,branch_id,first_name,last_name,gender,status,created_by)
 values(original,sc,br,'Synthetic','Original','male','active',adm);
 select id into substitute from public.teachers where school_id=sc and branch_id=br and profile_id=tch and status='active' limit 1;
 if substitute is null then
  substitute:=gen_random_uuid();
  insert into public.teachers(id,school_id,branch_id,profile_id,first_name,last_name,gender,status,created_by)
  values(substitute,sc,br,tch,'Synthetic','Substitute','male','active',adm);
 end if;
 insert into public.class_teachers(school_id,branch_id,class_id,teacher_id,status) values(sc,br,cl,original,'active');
 insert into public.students(id,school_id,branch_id,class_id,first_name,last_name,birth_date,gender,guardian_name,guardian_relation,guardian_phone,status,created_by,start_date)
 values(st,sc,br,cl,'Synthetic','Substitution Student',date '2016-01-01','male','Synthetic Guardian','father','0550000000','active',adm,d);
 insert into public.staff_attendance_records(id,school_id,branch_id,payee_kind,teacher_id,attendance_date,unit_kind,units,status,recorded_by)
 values(abs_id,sc,br,'teacher',original,d,'day',0,'absent',adm);
 execute 'set local role authenticated';
 grant_id:=public.issue_academic_substitution(sc,br,cl,abs_id,tch,d,true,true,'Synthetic substitution integration');
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 if public.can_access_attendance_class(sc,br,cl,'attendance.manage') or public.can_access_memorization_class(sc,br,cl,'memorization.manage') then raise exception 'QA fixture unexpectedly assigned regular class access';end if;
 execute 'set local role authenticated';
 w:=public.list_my_academic_substitutions(sc);
 execute 'reset role';
 if not exists(select 1 from jsonb_array_elements(w) x where x->>'id'=grant_id::text and (x->>'active')::boolean) then raise exception 'QA active list';end if;
 execute 'set local role authenticated';
 w:=public.get_my_substitution_roster(grant_id);
 execute 'reset role';
 if jsonb_array_length(w->'students')<>1 or w->'students'->0->>'id'<>st::text then raise exception 'QA scoped roster';end if;
 rr:=jsonb_build_array(jsonb_build_object('student_id',st,'status','present','expected_updated_at',null));
 execute 'set local role authenticated';
 select * into a_result from public.save_attendance_batch(op_id,sc,br,cl,d,rr);
 execute 'reset role';
 if a_result.saved_count<>1 or a_result.replayed then raise exception 'QA attendance save';end if;
 execute 'set local role authenticated';
 select * into a_result from public.save_attendance_batch(op_id,sc,br,cl,d,rr);
 execute 'reset role';
 if not a_result.replayed then raise exception 'QA attendance replay';end if;
 qr:=jsonb_build_object('studentId',st,'kind','new_memorization','surah',112,'start',1,'end',4,'rating',5,'errors',0,'result','memorized');
 execute 'set local role authenticated';
 qid:=public.save_substitute_memorization(grant_id,qop_id,qr);
 execute 'reset role';
 execute 'set local role authenticated';
 second_id:=public.save_substitute_memorization(grant_id,qop_id,qr);
 execute 'reset role';
 if qid is null or second_id<>qid or not exists(select 1 from public.memorization_records where id=qid and teacher_id=original and recorded_by=tch) then raise exception 'QA memorization identity/idempotency';end if;
 if public.get_my_regular_academic_write_access(sc,br,cl,d,'attendance') or public.get_my_regular_academic_write_access(sc,br,cl,d,'memorization') then raise exception 'QA ordinary portal exposed to substitute';end if;
 execute 'set local role authenticated';
 perform public.save_substitute_memorization(grant_id,gen_random_uuid(),qr||jsonb_build_object('kind','near_revision','result','revised'));
 execute 'reset role';
 execute 'set local role authenticated';
 perform public.save_substitute_memorization(grant_id,gen_random_uuid(),qr||jsonb_build_object('kind','assessment','result','memorized'));
 execute 'reset role';
 if (select count(*) from academic_private.delegated_write_audit where substitution_id=grant_id and actor_id=tch)<>5 then raise exception 'QA delegated audit';end if;
 denied:=false;
 begin perform public.save_attendance_batch(gen_random_uuid(),sc,br,cl,d+1,rr); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA different date write';end if;
 denied:=false;
 begin perform public.save_substitute_memorization(grant_id,qop_id,qr||jsonb_build_object('rating',4)); exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'QA operation reuse';end if;
 perform set_config('request.jwt.claim.sub',grd::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',grd,'role','authenticated')::text,true);
 denied:=false;
 begin perform public.get_my_substitution_roster(grant_id); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA guardian roster';end if;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 perform public.revoke_academic_substitution(grant_id,'Synthetic revocation');
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 denied:=false;
 begin perform public.save_substitute_memorization(grant_id,gen_random_uuid(),qr); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA revoked Quran write';end if;
 denied:=false;
 begin perform public.save_attendance_batch(gen_random_uuid(),sc,br,cl,d,rr); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA revoked attendance write';end if;
end $qa$;
select 'Authenticated-role public RPCs exercised: assignment, roster, attendance, Quran, revision, assessment, idempotency and revocation passed' as qa;
