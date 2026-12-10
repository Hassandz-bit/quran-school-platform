-- Isolated synthetic fixture, execute before draft rollback.
do $qa$
declare
 sc constant uuid:='10000000-0000-4000-8000-000000000001';
 br constant uuid:='20000000-0000-4000-8000-000000000001';
 adm constant uuid:='60000000-0000-4000-8000-000000000001';
 tch constant uuid:='60000000-0000-4000-8000-000000000003';
 d date:=(statement_timestamp() at time zone 'Africa/Algiers')::date;
 cl uuid:=gen_random_uuid(); other_class uuid:=gen_random_uuid(); regular_class uuid:=gen_random_uuid();
 original uuid:=gen_random_uuid(); substitute uuid; abs_id uuid:=gen_random_uuid(); g uuid; w jsonb; blocked boolean;
 days text[]:=array['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
 suffix text:=upper(substr(replace(cl::text,'-',''),1,8)); target_name text;
begin
 target_name:='Synthetic Session '||suffix;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 insert into public.classes(id,school_id,branch_id,name,code,status,study_days,start_time,end_time,created_by) values
 (cl,sc,br,target_name,'QS_'||suffix,'active',days,time '00:00',time '23:59',adm),
 (other_class,sc,br,'Synthetic Other '||suffix,'QO_'||suffix,'active',days,time '00:00',time '23:59',adm),
 (regular_class,sc,br,'Synthetic Regular '||suffix,'QR_'||suffix,'active',days,time '00:00',time '23:59',adm);
 insert into public.teachers(id,school_id,branch_id,first_name,last_name,gender,status,created_by)
 values(original,sc,br,'Synthetic','Absent','male','active',adm);
 select id into substitute from public.teachers where school_id=sc and branch_id=br and profile_id=tch and status='active' limit 1;
 if substitute is null then
  substitute:=gen_random_uuid();
  insert into public.teachers(id,school_id,branch_id,profile_id,first_name,last_name,gender,status,created_by)
  values(substitute,sc,br,tch,'Synthetic','Substitute','male','active',adm);
 end if;
 insert into public.class_teachers(school_id,branch_id,class_id,teacher_id,status) values
 (sc,br,cl,original,'active'),(sc,br,other_class,original,'active'),(sc,br,regular_class,substitute,'active');
 insert into public.staff_attendance_records(id,school_id,branch_id,payee_kind,teacher_id,attendance_date,unit_kind,units,status,session_label,recorded_by)
 values(abs_id,sc,br,'teacher',original,d,'session',0,'absent',target_name,adm);
 w:=public.get_academic_substitution_workspace(sc,br,d);
 if not exists(select 1 from jsonb_array_elements(w->'absences') x where x->>'id'=abs_id::text and x->>'classId'=cl::text and x->>'absenceKind'='session')
 or exists(select 1 from jsonb_array_elements(w->'absences') x where x->>'id'=abs_id::text and x->>'classId'<>cl::text) then raise exception 'QA session scope';end if;
 blocked:=false;
 begin perform public.issue_academic_substitution(sc,br,other_class,abs_id,tch,d,true,true,'Synthetic wrong class'); exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'QA unrelated class accepted';end if;
 blocked:=false;
 begin perform public.issue_academic_substitution(sc,br,cl,abs_id,tch,d,true,true,'Synthetic overlap'); exception when unique_violation then blocked:=true;end;
 if not blocked then raise exception 'QA timetable overlap accepted';end if;
 update public.classes set study_days=array[case extract(dow from d)::int when 0 then 'monday' when 1 then 'tuesday' when 2 then 'wednesday' when 3 then 'thursday' when 4 then 'friday' when 5 then 'saturday' when 6 then 'sunday' end] where id=regular_class;
 g:=public.issue_academic_substitution(sc,br,cl,abs_id,tch,d,true,true,'Synthetic session absence');
 if g is null then raise exception 'QA nonoverlapping timetable refused';end if;
 if (select count(*) from public.app_notifications where school_id=sc and source_id=g and source_type='substitution_assigned' and event_type='substitution_assigned' and recipient_profile_id=tch and student_id is null and recipient_audiences=array['teacher'])<>1 then raise exception 'QA assignment notification';end if;
 if exists(select 1 from public.app_notifications where source_id=g and ('guardian'=any(recipient_audiences) or student_id is not null)) then raise exception 'QA notification audience leak';end if;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 if not public.has_active_academic_substitution(sc,br,cl,d,'attendance') then raise exception 'QA session grant inactive';end if;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 -- An altered original timetable must invalidate the grant, even if now is still inside both windows.
 update public.classes set start_time=time '00:01' where id=cl;
 w:=public.get_academic_substitution_workspace(sc,br,d);
 if not exists(select 1 from jsonb_array_elements(w->'assignments') x where x->>'id'=g::text and x->>'status'='invalidated') then raise exception 'QA manager schedule invalidation missing';end if;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 if public.has_active_academic_substitution(sc,br,cl,d,'attendance') then raise exception 'QA original timetable change not rejected';end if;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 update public.classes set start_time=time '00:00' where id=cl;
 update public.classes set study_days=days where id=regular_class;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 if public.has_active_academic_substitution(sc,br,cl,d,'attendance') then raise exception 'QA later schedule conflict not revoked';end if;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 update public.classes set study_days=array[case extract(dow from d)::int when 0 then 'monday' when 1 then 'tuesday' when 2 then 'wednesday' when 3 then 'thursday' when 4 then 'friday' when 5 then 'saturday' when 6 then 'sunday' end] where id=regular_class;
 update public.staff_attendance_records set session_label='Unrelated synthetic label' where id=abs_id;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 if public.has_active_academic_substitution(sc,br,cl,d,'attendance') then raise exception 'QA changed absence evidence not rejected';end if;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 perform public.revoke_academic_substitution(g,'Synthetic cancellation');
 if (select count(*) from public.app_notifications where school_id=sc and source_id=g and source_type='substitution_revoked' and event_type='substitution_revoked' and recipient_profile_id=tch and student_id is null and recipient_audiences=array['teacher'])<>1 then raise exception 'QA revocation notification';end if;
end $qa$;
select 'Synthetic session-only absence, wrong class denial, regular timetable conflict, later conflict, original timetable change, changed evidence and role-scoped notifications passed' as qa;
