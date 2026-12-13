-- Isolated synthetic fixture only; run before draft rollback.
do $qa$
declare
 sc constant uuid:='10000000-0000-4000-8000-000000000001';
 br constant uuid:='20000000-0000-4000-8000-000000000001';
 adm constant uuid:='60000000-0000-4000-8000-000000000001';
 tch constant uuid:='60000000-0000-4000-8000-000000000003';
 sup constant uuid:='60000000-0000-4000-8000-000000000004';
 grd constant uuid:='60000000-0000-4000-8000-000000000009';
 d date:=(statement_timestamp() at time zone 'Africa/Algiers')::date;
 c uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); abs_id uuid:=gen_random_uuid(); grant_id uuid; w jsonb;
 denied boolean:=false; st uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); expiry timestamptz; rows jsonb;
begin
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 insert into public.classes(id,school_id,branch_id,name,code,status,study_days,start_time,end_time,created_by)
 values(c,sc,br,'Synthetic substitution','QS_'||upper(substr(replace(c::text,'-',''),1,8)),'active',array['sunday','monday','tuesday','wednesday','thursday','friday','saturday'],time '00:00',time '23:59',adm);
 insert into public.teachers(id,school_id,branch_id,profile_id,first_name,last_name,gender,status,created_by)
 values(t,sc,br,tch,'Synthetic','Teacher','male','active',adm);
 insert into public.class_teachers(school_id,branch_id,class_id,teacher_id,status) values(sc,br,c,t,'active');
 insert into public.students(id,school_id,branch_id,class_id,first_name,last_name,birth_date,gender,guardian_name,guardian_relation,guardian_phone,status,created_by,start_date)
 values(st,sc,br,c,'Synthetic','Expiry Student',date '2016-01-01','male','Synthetic Guardian','father','0550000000','active',adm,d);
 rows:=jsonb_build_array(jsonb_build_object('student_id',st,'status','present','expected_updated_at',null));
 insert into public.staff_attendance_records(id,school_id,branch_id,payee_kind,teacher_id,attendance_date,unit_kind,units,status,recorded_by)
 values(abs_id,sc,br,'teacher',t,d,'day',0,'absent',adm);
 w:=public.get_academic_substitution_workspace(sc,br,d);
 if not exists(select 1 from jsonb_array_elements(w->'absences') a where a->>'id'=abs_id::text) then raise exception 'QA absence workspace';end if;
 begin perform public.issue_academic_substitution(sc,br,c,abs_id,grd,d,true,false,'Synthetic guardian denial'); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA guardian eligible';end if;
 -- Issue a real short-lived grant using the class timetable, then wait within this same SQL statement.
 expiry:=date_trunc('second',clock_timestamp())+interval '5 seconds';
 if (expiry at time zone 'Africa/Algiers')::date<>d then raise exception 'QA run too close to midnight';end if;
 update public.classes set end_time=(expiry at time zone 'Africa/Algiers')::time where id=c;
 grant_id:=public.issue_academic_substitution(sc,br,c,abs_id,sup,d,true,false,'Synthetic absence');
 if grant_id is null then raise exception 'QA missing grant';end if;
 perform set_config('request.jwt.claim.sub',sup::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sup,'role','authenticated')::text,true);
 if not public.has_active_academic_substitution(sc,br,c,d,'attendance') then raise exception 'QA grant not active';end if;
 if public.has_active_academic_substitution(sc,br,c,d,'memorization') or public.has_active_academic_substitution(sc,br,c,d+1,'attendance') then raise exception 'QA scope leak';end if;
 if not academic_private.can_write_academic_session(sc,br,c,d,'attendance',null) then raise exception 'QA write boundary';end if;
 perform pg_sleep(greatest(0,extract(epoch from expiry-clock_timestamp()))+0.2);
 if statement_timestamp()>=expiry or clock_timestamp()<expiry then raise exception 'QA clock fixture invalid';end if;
 if public.has_active_academic_substitution(sc,br,c,d,'attendance') then raise exception 'QA grant survives wall-clock expiry';end if;
 denied:=false;
 begin
  execute 'set local role authenticated';
  perform public.save_attendance_batch(op,sc,br,c,d,rows);
 exception when insufficient_privilege then denied:=true;end;
 execute 'reset role';
 if not denied or exists(select 1 from public.attendance_records where student_id=st) or exists(select 1 from public.attendance_sync_operations where operation_id=op) then raise exception 'QA expired write persisted';end if;
 denied:=false;
 begin perform public.revoke_academic_substitution(grant_id,'Synthetic unauthorized revoke'); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA unauthorized revoke';end if;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 if not public.revoke_academic_substitution(grant_id,'Synthetic cancellation') then raise exception 'QA revocation failed';end if;
 perform set_config('request.jwt.claim.sub',sup::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sup,'role','authenticated')::text,true);
 if public.has_active_academic_substitution(sc,br,c,d,'attendance') then raise exception 'QA revoked grant active';end if;
end $qa$;
select 'Synthetic wall-clock expiry during one SQL statement rejected attendance and preserved operation ID' as qa;
