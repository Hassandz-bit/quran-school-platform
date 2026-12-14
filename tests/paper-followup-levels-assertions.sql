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
 sheet uuid; result jsonb; rows jsonb; digest text:=repeat('e',64); rejected boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 insert into public.classes(id,school_id,branch_id,name,code,status,created_by)
 values(cl,sc,br,'Synthetic paper guard','QP_'||upper(substr(replace(cl::text,'-',''),1,8)),'active',adm);
 insert into public.teachers(id,school_id,branch_id,first_name,last_name,gender,status,created_by)
 values(t,sc,br,'Synthetic','Paper Teacher','male','active',adm);
 insert into public.class_teachers(school_id,branch_id,class_id,teacher_id,status) values(sc,br,cl,t,'active');
 insert into public.students(id,school_id,branch_id,class_id,first_name,last_name,birth_date,gender,guardian_name,guardian_relation,guardian_phone,status,created_by,start_date)
 values(st,sc,br,cl,'Synthetic','Paper Student',date '2016-01-01','male','Synthetic Guardian','father','0550000000','active',adm,d);
 begin
  insert into public.attendance_sessions(school_id,branch_id,class_id,session_date,created_by) values(sc,br,cl,d,adm);
 exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'QA admin ordinary attendance write permitted';end if;
 rejected:=false;
 begin
  insert into public.memorization_records(class_id,student_id,teacher_id,record_date,session_type,surah_number,ayah_start,ayah_end,rating,errors_count,recitation_result)
  values(cl,st,t,d,'new_memorization',112,1,4,5,0,'memorized');
 exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'QA admin ordinary Quran write permitted';end if;
 if public.issue_paper_followup_sheets(sc,cl,t,d,'{}'::jsonb)<>1 then raise exception 'QA issue paper sheet';end if;
 select id into sheet from excellence_private.paper_followup_sheets where school_id=sc and class_id=cl and session_date=d;
 rows:=jsonb_build_array(jsonb_build_object('studentId',st,'attendance','present','conduct',3,'quran',
 jsonb_build_array(jsonb_build_object('kind','new_memorization','rating',3,'result','memorized','surah',112,'start',1,'end',4,'errors',0))));
 rejected:=false;
 begin
   perform public.commit_paper_followup_sheet(sc,sheet,digest,jsonb_set(rows,'{0,conduct}','6'));
 exception when invalid_parameter_value then rejected:=true; end;
 if not rejected then raise exception 'QA conduct outside 1..5'; end if;
 rejected:=false;
 begin
   perform public.commit_paper_followup_sheet(sc,sheet,digest,jsonb_set(rows,'{0,quran,0,rating}','0'));
 exception when invalid_parameter_value then rejected:=true; end;
 if not rejected then raise exception 'QA assessment outside 1..5'; end if;
 result:=public.commit_paper_followup_sheet(sc,sheet,digest,rows);
 if (result->>'attendance')::int<>1 or (result->>'quran')::int<>1 then raise exception 'QA paper import result %',result;end if;
 if not exists(select from excellence_private.conduct_assessments where student_id=st and rating=3) or not exists(select from public.memorization_records where student_id=st and rating=3) then raise exception $$missing level 3$$; end if;
 if exists(select 1 from academic_private.paper_import_context) then raise exception 'QA paper context leaked';end if;
 if (select count(*) from academic_private.delegated_write_audit where paper_sheet_id=sheet and actor_id=adm)<>3 then raise exception 'QA paper delegated audit count';end if;
 result:=public.commit_paper_followup_sheet(sc,sheet,digest,rows);
 if not (result->>'replayed')::boolean or (select count(*) from academic_private.delegated_write_audit where paper_sheet_id=sheet)<>3 then raise exception 'QA paper replay or audit duplication';end if;
 rejected:=false;
 begin
  update public.memorization_records set rating=4 where school_id=sc and class_id=cl and student_id=st;
 exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'QA paper permission escaped import';end if;
 if has_table_privilege('authenticated','academic_private.paper_import_context','INSERT') or has_function_privilege('authenticated','academic_private.commit_paper_followup_sheet(uuid,uuid,text,jsonb)','EXECUTE') then raise exception 'QA direct context bypass';end if;
end $qa$;
select 'Synthetic ordinary admin writes denied; reviewed paper attendance/Quran imported and audited; replay safe; no context leakage' as qa;
rollback;
