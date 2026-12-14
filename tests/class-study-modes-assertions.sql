begin;
-- Isolated QA only; requires the school fixtures and the V2 paper migration.
do $qa$
declare
 sc constant uuid:='10000000-0000-4000-8000-000000000001';
 br constant uuid:='20000000-0000-4000-8000-000000000001';
 adm constant uuid:='60000000-0000-4000-8000-000000000001';
 tch constant uuid:='60000000-0000-4000-8000-000000000003';
 d date:=(statement_timestamp() at time zone 'Africa/Algiers')::date;
 cl uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); st uuid:=gen_random_uuid();
 sheet uuid; second_sheet uuid; rows jsonb; roster jsonb; w jsonb;
 modes jsonb:='{"new_hifz":"group","new_memorization":"individual","near_revision":"individual","distant_revision":"group"}';
 newer jsonb:=jsonb_set(modes,'{new_hifz}','"individual"');
begin
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 insert into public.role_permissions(school_id,role_id,permission_id)
 select sc,r.id,p.id from public.roles r cross join public.permissions p where r.school_id=sc
 and (r.code='school_admin' and p.code in ('classes.view','classes.manage') or r.code='teacher' and p.code='classes.view')
 on conflict do nothing;
 set local role authenticated;
 insert into public.classes(school_id,branch_id,name,code,status,study_modes)
 values(sc,br,'Mode QA','MQ_'||upper(substr(replace(cl::text,'-',''),1,8)),'active',modes) returning id into cl;
 begin
  update public.classes set study_modes=modes-'near_revision' where id=cl;
  raise exception 'incomplete configuration accepted';
 exception when check_violation then null;end;
 begin
  update public.classes set study_modes=modes||'{"new_hifz":"anything"}' where id=cl;
  raise exception 'bad mode accepted';
 exception when check_violation then null;end;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 update public.classes set study_modes=null where id=cl;
 if found then raise exception 'teacher changed settings';end if;
 reset role;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 insert into public.teachers(id,school_id,branch_id,first_name,last_name,gender,status,created_by)
 values(t,sc,br,'Synthetic','Teacher','male','active',adm);
 insert into public.class_teachers(school_id,branch_id,class_id,teacher_id,status) values(sc,br,cl,t,'active');
 for i in 1..9 loop
  insert into public.students(school_id,branch_id,class_id,first_name,last_name,birth_date,gender,guardian_name,guardian_relation,guardian_phone,status,created_by,start_date)
  values(sc,br,cl,'Synthetic','Student '||i,date '2016-01-01','male','Synthetic Guardian','father','0550000000','active',adm,d-1);
 end loop;
 begin
   perform public.issue_paper_followup_sheets(sc,cl,t,d,'{"near_revision":{"surah":2,"start":1,"end":5}}');
   raise exception 'shared individual program accepted';
 exception when invalid_parameter_value then null;end;
 perform public.issue_paper_followup_sheets(sc,cl,t,d,'{"new_hifz":{"surah":2,"start":1,"end":5}}');
 select id,p.roster into sheet,roster from excellence_private.paper_followup_sheets p where class_id=cl and page_number=1;
 select id into second_sheet from excellence_private.paper_followup_sheets where class_id=cl and page_number=2;
 set local role authenticated;
 update public.classes set study_modes=newer where school_id=sc and branch_id=br and id=cl;
 if not found then raise exception 'manager cannot edit';end if;
 reset role;
 w:=public.get_paper_followup_workspace(sc,d);
 if not exists(select from jsonb_array_elements(w->'classes') c where c->>'id'=cl::text and c->'studyModes'=newer)
 or (select count(*) from jsonb_array_elements(w->'sheets') p where p->>'classId'=cl::text and p->'studyModes'=modes)<>2
 then raise exception 'stale class or missing snapshot';end if;
 select jsonb_agg(jsonb_build_object('studentId',r->>'id','attendance','present','quran',jsonb_build_array(
    jsonb_build_object('kind','new_hifz','rating',2+i%4,'result','memorized','surah',2,'start',1,'end',5,'errors',i),
    jsonb_build_object('kind','near_revision','rating',4,'result','revised','surah',3,'start',i,'end',i+2,'errors',0))))
 into rows from jsonb_array_elements(roster) with ordinality as item(r,i);
 begin
   perform public.commit_paper_followup_sheet(sc,sheet,repeat('5',64),jsonb_set(rows,'{1,quran,0,start}','2'));
   raise exception 'divergent group accepted';
 exception when serialization_failure then null;end;
 if exists(select from public.memorization_records where class_id=cl) then raise exception 'partial commit';end if;
 perform public.commit_paper_followup_sheet(sc,sheet,repeat('5',64),rows);
 if (select count(distinct ayah_start) from public.memorization_records where class_id=cl and session_type='near_revision')<>8
 or (select count(distinct errors_count) from public.memorization_records where class_id=cl and session_type='new_hifz')<>8
 then raise exception 'individual results lost'; end if;
 w:=public.get_paper_followup_workspace(sc,d);
 if not exists(select from jsonb_array_elements(w->'sheets') p where p->>'id'=second_sheet::text and p#>>'{approvedProgram,new_hifz,end}'='5'
 and not (p->'approvedProgram' ? 'near_revision')) then raise exception 'previous range not loaded';end if;
 select (p.roster->0->>'id')::uuid into st from excellence_private.paper_followup_sheets p where id=second_sheet;
 rows:=jsonb_build_array(jsonb_set(rows->0,'{studentId}',to_jsonb(st)));
 begin
   perform public.commit_paper_followup_sheet(sc,second_sheet,repeat('6',64),jsonb_set(rows,'{0,quran,0,start}','3'));
   raise exception 'cross-page conflict accepted';
 exception when serialization_failure then null;end;
 perform public.commit_paper_followup_sheet(sc,second_sheet,repeat('6',64),rows);
 if (select count(*) from public.memorization_records where class_id=cl)<>18 then raise exception 'missing results';end if;
end $qa$;
select 'Class create, role isolation, constraints, edit, snapshot, 9 pupils, 2 pages and rollback passed';
rollback;
