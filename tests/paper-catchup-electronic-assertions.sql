begin;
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
 sheet uuid; original uuid; target_id uuid; session_id uuid; part jsonb; ctx jsonb;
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
 values(st,sc,br,c,'Synthetic','Offline Student',date '2016-01-01','male','Synthetic Guardian','father','0550000000','active',adm,d-5);
 perform public.issue_paper_followup_sheets(sc,c,t,d-3,'{}');
 select id into strict sheet from excellence_private.paper_followup_sheets where class_id=c and session_date=d-3;
 rows:=jsonb_build_array(jsonb_build_object('studentId',st,'attendance','absent','quran','[]'::jsonb));
 perform public.commit_paper_followup_sheet(sc,sheet,repeat('c',64),rows);
 select id into strict session_id from public.attendance_sessions where class_id=c and session_date=d-3;
 perform public.issue_paper_followup_sheets(sc,c,t,d,'{}');
 select id into strict sheet from excellence_private.paper_followup_sheets where class_id=c and session_date=d;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 target_id:=public.confirm_hifz_absence_target(sc,br,c,session_id,st,54::smallint,1::smallint,10::smallint);
 if public.confirm_hifz_absence_target(sc,br,c,session_id,st,54::smallint,1::smallint,10::smallint)<>target_id then raise exception 'confirmation duplicated';end if;
 insert into public.memorization_records(class_id,student_id,teacher_id,record_date,session_type,surah_number,ayah_start,ayah_end,rating,errors_count,recitation_result,notes)
 values(c,st,t,d,'new_hifz',54,1,3,4,0,'memorized',concat('[QOS-CATCHUP:v1:target:',target_id,':',d-3,':54:1:10]'));
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 ctx:=public.get_paper_hifz_catchup_context(sc,sheet);
 if ctx#>>'{targets,0,notes}' is distinct from concat('[QOS-ABSENCE:v1:',session_id,':',d-3,']')
 then raise exception 'absence marker %',ctx;end if;
 part:=jsonb_build_object('sourceKind','target','sourceId',target_id,'sourceDate',d-3,'surah',54,'start',1,'end',10,'mark','4','errors',0,'notes','');
 rows:=jsonb_set(jsonb_set(rows,'{0,attendance}','"present"'),'{0,catchup}',jsonb_build_array(part));
 begin perform public.commit_paper_followup_with_catchup(sc,sheet,repeat('d',64),rows);
   raise exception 'paper replaced electronic entry';
 exception when serialization_failure then null;end;
 perform public.commit_paper_followup_with_catchup(sc,sheet,repeat('d',64),jsonb_set(rows,'{0,catchup,0,start}','4'));
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 if public.get_hifz_paper_revision(sc,br,c,d) is null then raise exception 'no revision';end if;
 begin
   insert into public.memorization_records(class_id,student_id,teacher_id,record_date,session_type,surah_number,ayah_start,ayah_end,rating,errors_count,recitation_result,notes)
   values(c,st,t,d,'new_hifz',54,5,6,4,0,'memorized',null);
   raise exception 'electronic duplicate of paper entry';
 exception when serialization_failure then null;end;
 begin
   insert into public.memorization_records(class_id,student_id,teacher_id,record_date,session_type,surah_number,ayah_start,ayah_end,rating,errors_count,recitation_result,notes)
   values(c,st,t,d,'new_hifz',54,11,12,4,0,'memorized',concat('[QOS-CATCHUP:v1:target:',target_id,':',d-3,':54:1:12]'));
   raise exception 'electronic forged link';
 exception when serialization_failure then null;end;
 if (select count(*) from public.memorization_records where student_id=st)<>2 then raise exception 'unexpected rows';end if;
end $qa$;
select 'Confirmed absence, real target, electronic-first conflict, paper-first conflict, forged tag and refresh passed' as qa;
rollback;
