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
 c uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); abs_id uuid:=gen_random_uuid(); grant_id uuid; w jsonb; st uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); rows jsonb; result record;
 denied boolean:=false; qid uuid:=gen_random_uuid(); modified integer; stale boolean:=false; dup boolean:=false; note_id uuid;
begin
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 -- The isolated QA school's seed has no role permissions. Mirror only the
 -- already verified production teacher permissions in this rolled-back test.
 insert into public.role_permissions(school_id,role_id,permission_id)
 select sc,r.id,p.id from public.roles r cross join public.permissions p
 where r.school_id=sc and r.code='teacher'
 and p.code in ('attendance.manage','attendance.view','memorization.manage','memorization.view')
 on conflict do nothing;
 insert into public.classes(id,school_id,branch_id,name,code,status,study_days,start_time,end_time,created_by)
 values(c,sc,br,'Synthetic substitution','QS_'||upper(substr(replace(c::text,'-',''),1,8)),'active',array['sunday','monday','tuesday','wednesday','thursday','friday','saturday'],time '00:00',time '23:59',adm);
 insert into public.teachers(id,school_id,branch_id,profile_id,first_name,last_name,gender,status,created_by)
 values(t,sc,br,tch,'Synthetic','Teacher','male','active',adm);
 insert into public.class_teachers(school_id,branch_id,class_id,teacher_id,status) values(sc,br,c,t,'active');
 insert into public.students(id,school_id,branch_id,class_id,first_name,last_name,birth_date,gender,guardian_name,guardian_relation,guardian_phone,status,created_by,start_date)
 values(st,sc,br,c,'Synthetic','Offline Student',date '2016-01-01','male','Synthetic Guardian','father','0550000000','active',adm,d);
 rows:=jsonb_build_array(jsonb_build_object('student_id',st,'status','present','expected_updated_at',null));
 insert into public.staff_attendance_records(id,school_id,branch_id,payee_kind,teacher_id,attendance_date,unit_kind,units,status,recorded_by)
 values(abs_id,sc,br,'teacher',t,d,'day',0,'absent',adm);
 w:=public.get_academic_substitution_workspace(sc,br,d);
 if not exists(select 1 from jsonb_array_elements(w->'absences') a where a->>'id'=abs_id::text) then raise exception 'QA absence workspace';end if;
 begin perform public.issue_academic_substitution(sc,br,c,abs_id,grd,d,true,false,'Synthetic guardian denial'); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA guardian eligible';end if;
 grant_id:=public.issue_academic_substitution(sc,br,c,abs_id,sup,d,true,false,'Synthetic absence');
 if grant_id is null then raise exception 'QA missing grant';end if;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 if public.get_my_regular_academic_write_access(sc,br,c,d,'attendance') then raise exception 'QA regular attendance gate still open';end if;
 if not public.get_my_regular_academic_write_access(sc,br,c,d,'memorization') then raise exception 'QA unrelated action revoked';end if;
 denied:=false;
 begin
  execute 'set local role authenticated';
  perform public.save_attendance_batch(op,sc,br,c,d,rows);
  execute 'reset role';
 exception when insufficient_privilege then denied:=true;end;
 execute 'reset role';
 if not denied or exists(select 1 from public.attendance_records where student_id=st) or exists(select 1 from public.attendance_sync_operations where operation_id=op) then raise exception 'QA stale original draft wrote attendance';end if;
 perform set_config('request.jwt.claim.sub',sup::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sup,'role','authenticated')::text,true);
 if not public.has_active_academic_substitution(sc,br,c,d,'attendance') then raise exception 'QA grant not active';end if;
 if public.has_active_academic_substitution(sc,br,c,d,'memorization') or public.has_active_academic_substitution(sc,br,c,d+1,'attendance') then raise exception 'QA scope leak';end if;
 if not academic_private.can_write_academic_session(sc,br,c,d,'attendance',null) then raise exception 'QA write boundary';end if;
 denied:=false;
 begin perform public.revoke_academic_substitution(grant_id,'Synthetic unauthorized revoke'); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA unauthorized revoke';end if;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 if not public.revoke_academic_substitution(grant_id,'Synthetic cancellation') then raise exception 'QA revocation failed';end if;
 perform set_config('request.jwt.claim.sub',sup::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sup,'role','authenticated')::text,true);
 if public.has_active_academic_substitution(sc,br,c,d,'attendance') then raise exception 'QA revoked grant active';end if;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 if not public.get_my_regular_academic_write_access(sc,br,c,d,'attendance') then raise exception 'QA ordinary rights not restored';end if;
 execute 'set local role authenticated';
 select * into result from public.save_attendance_batch(op,sc,br,c,d,rows);
 if result.saved_count<>1 or result.replayed then raise exception 'QA offline retry after cancellation';end if;
 select * into result from public.save_attendance_batch(op,sc,br,c,d,rows);
 if not result.replayed then raise exception 'QA stable operation idempotency';end if;
 -- Exact individual client insert with a stable operation UUID.
 insert into public.memorization_records(id,class_id,student_id,teacher_id,record_date,session_type,surah_number,ayah_start,ayah_end,rating,errors_count,recitation_result)
 values(qid,c,st,t,d,'new_memorization',112,1,4,5,0,'memorized');
 begin
  insert into public.memorization_records(id,class_id,student_id,teacher_id,record_date,session_type,surah_number,ayah_start,ayah_end,rating,errors_count,recitation_result)
  values(qid,c,st,t,d,'new_memorization',112,1,4,5,0,'memorized');
 exception when unique_violation then dup:=true;end;
 if not dup then raise exception 'QA duplicate UUID accepted';end if;
 update public.memorization_records set rating=4 where id=qid;
 get diagnostics modified=row_count;
 if modified<>1 then raise exception 'QA legacy teacher update not applied';end if;
 note_id:=public.create_memorization_follow_up_note(sc,br,c,st,t,qid,'revision_weakness',2,112,1,4,'Synthetic follow-up',d);
 if note_id is null or not public.set_memorization_follow_up_note_status(sc,br,c,note_id,'improved') then raise exception 'QA teacher follow-up workflow';end if;
 if not public.set_memorization_follow_up_note_status(sc,br,c,note_id,'resolved') then raise exception 'QA teacher follow-up resolution';end if;
 begin
  perform public.save_attendance_batch(gen_random_uuid(),sc,br,c,d,rows);
 exception when serialization_failure then stale:=true;end;
 if not stale then raise exception 'QA stale record version accepted';end if;
 execute 'reset role';
 if not exists(select 1 from public.memorization_records where id=qid and recorded_by=tch and last_modified_by=tch and rating=4) then raise exception 'QA legacy teacher identity or rating incorrect';end if;
 if has_column_privilege('authenticated','public.memorization_records','id','UPDATE') or has_column_privilege('authenticated','public.memorization_records','school_id','INSERT') or has_column_privilege('authenticated','public.memorization_records','recorded_by','INSERT') or has_column_privilege('anon','public.memorization_records','id','INSERT') then raise exception 'QA protected identity columns exposed';end if;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 denied:=false;
 execute 'set local role authenticated';
 begin
  insert into public.memorization_records(id,class_id,student_id,teacher_id,record_date,session_type,surah_number,ayah_start,ayah_end,rating,errors_count,recitation_result)
  values(gen_random_uuid(),c,st,t,d,'new_memorization',112,1,4,5,0,'memorized');
 exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA ordinary admin direct write permitted';end if;
 denied:=false;
 begin perform public.set_memorization_follow_up_note_status(sc,br,c,note_id,'open'); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA ordinary admin reopened note';end if;
 denied:=false;
 begin perform public.create_memorization_follow_up_note(sc,br,c,st,t,qid,'other',1,112,1,4,'Synthetic unauthorized note',d); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA ordinary admin created note';end if;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',grd::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',grd,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if public.get_my_regular_academic_write_access(sc,br,c,d,'memorization') then raise exception 'QA guardian granted regular write';end if;
 denied:=false;
 begin perform public.get_my_substitution_roster(grant_id); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA guardian received roster';end if;
 execute 'reset role';
 if not exists(select 1 from public.memorization_follow_up_notes where id=note_id and status='resolved' and created_by=tch and resolved_by=tch and last_modified_by=tch) then raise exception 'QA follow-up identity/status altered';end if;
end $qa$;
select 'Synthetic teacher follow-up creation, improvement, resolution, identity retention and ordinary admin denial passed' as qa;
