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
 src uuid; srcday uuid; a jsonb; b jsonb; main jsonb; scans jsonb; ctx jsonb; test_payload jsonb;
begin
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 insert into public.classes(id,school_id,branch_id,name,code,status,created_by)
 values(cl,sc,br,'Synthetic paper guard','QP_'||upper(substr(replace(cl::text,'-',''),1,8)),'active',adm);
 insert into public.teachers(id,school_id,branch_id,first_name,last_name,gender,status,created_by)
 values(t,sc,br,'Synthetic','Paper Teacher','male','active',adm);
 insert into public.class_teachers(school_id,branch_id,class_id,teacher_id,status) values(sc,br,cl,t,'active');
 insert into public.students(id,school_id,branch_id,class_id,first_name,last_name,birth_date,gender,guardian_name,guardian_relation,guardian_phone,status,created_by,start_date)
 values(st,sc,br,cl,'Synthetic','Paper Student',date '2016-01-01','male','Synthetic Guardian','father','0550000000','active',adm,d-6);
 perform public.issue_paper_followup_sheets(sc,cl,t,d-3,'{}');
 select id into srcday from excellence_private.paper_followup_sheets where class_id=cl and session_date=d-3;
 main:=jsonb_build_array(jsonb_build_object('studentId',st,'attendance','present','quran','[]'::jsonb));
 perform public.commit_paper_followup_sheet(sc,srcday,repeat('a',64),jsonb_set(main,'{0,quran}',
 '[{"kind":"new_hifz","rating":1,"result":"not_memorized","surah":54,"start":1,"end":12,"errors":2}]'));
 select id into strict src from public.memorization_records where class_id=cl and student_id=st;
 perform public.issue_paper_followup_sheets(sc,cl,t,d,'{}');
 select id into sheet from excellence_private.paper_followup_sheets where class_id=cl and session_date=d;
 ctx:=public.get_paper_hifz_catchup_context(sc,sheet);
 if ctx#>>'{records,0,id}' is distinct from src::text then raise exception 'missing source';end if;
 a:=jsonb_build_object('sourceKind','record','sourceId',src,'sourceDate',d-3,'surah',54,'start',1,'end',3,'mark','5','errors',0,'notes','test','scanPage',1,'scanRow',1);
 b:=a||'{"start":4,"end":6,"mark":"fail","scanRow":2}';
 rows:=jsonb_set(main,'{0,catchup}',jsonb_build_array(a,b));
 select jsonb_agg(jsonb_build_object('page',n,'fingerprint',repeat('a',20),'sheetId',sheet,'digest',encode(sha256(data),'hex'),'jpeg',encode(data,'base64'))) into scans
 from (select n,decode('ffd8ffe0'||lpad(n::text,2,'0')||'ffd9','hex') as data from generate_series(0,2) n) t;
 foreach test_payload in array array[jsonb_set(rows,'{0,catchup,1,scanPage}','3'),jsonb_set(rows,'{0,catchup,1,scanRow}','1'),jsonb_set(rows,'{0,catchup,1,start}','3'),jsonb_set(rows,'{0,catchup,1,end}','13'),
   jsonb_set(rows,'{0,catchup,1,sourceId}',to_jsonb(gen_random_uuid())),jsonb_set(rows,'{0,catchup,1,sourceDate}',to_jsonb(d-1)),
   jsonb_set(rows,'{0,attendance}','"absent"'),jsonb_set(rows,'{0,conduct}','6'),jsonb_set(rows,'{0,catchup,0,mark}','"6"'),
   jsonb_set(rows,'{0,quran}','[{"kind":"new_hifz","rating":4,"result":"memorized","surah":54,"start":2,"end":4,"errors":0}]')]
 loop
   begin
    perform public.commit_paper_hifz_packet(sc,sheet,digest,test_payload,scans);
    raise exception 'bad packet accepted %',test_payload;
   exception when invalid_parameter_value or serialization_failure then null;end;
 end loop;
 begin
   perform public.commit_paper_hifz_packet(sc,sheet,digest,rows,jsonb_set(scans,'{2,digest}','"invalid"'));
   raise exception 'accepted corrupt final scan';
 exception when invalid_parameter_value then null;end;
 if exists(select from public.memorization_records where class_id=cl and record_date=d)
    or exists(select from public.attendance_sessions where class_id=cl and session_date=d)
    or exists(select from academic_private.delegated_write_audit where paper_sheet_id=sheet)
    or exists(select from excellence_private.hifz_sheet_scans where sheet_id=sheet)
    or exists(select from excellence_private.paper_followup_sheets where id=sheet and committed_at is not null)
    or exists(select from academic_private.paper_import_context) then raise exception 'incomplete rollback';end if;
 begin perform public.commit_paper_hifz_packet(gen_random_uuid(),sheet,digest,rows,scans);raise exception 'cross school write';
 exception when insufficient_privilege then null; end;
 result:=public.commit_paper_hifz_packet(sc,sheet,digest,rows,scans);
 if result->>'catchup'<>'2' or result->>'quran'<>'2' or result->>'attendance'<>'1' or jsonb_array_length(result->'scans')<>3
 then raise exception 'packet result %',result; end if;
 result:=public.commit_paper_hifz_packet(sc,sheet,digest,rows,scans);
 if not (result->>'replayed')::boolean or (select count(*) from public.memorization_records where class_id=cl and record_date=d)<>2
 or (select count(*) from excellence_private.hifz_sheet_scans where sheet_id=sheet)<>3 then raise exception 'duplicate';end if;
 begin perform public.commit_paper_hifz_packet(sc,sheet,digest,rows,scans-2);raise exception 'changed packet replay';
 exception when invalid_parameter_value then null; end;
 if public.get_paper_hifz_scan(sc,sheet,2)->>'digest' is distinct from scans#>>'{2,digest}' then raise exception 'archive mismatch';end if;
 ctx:=public.get_paper_hifz_catchup_context(sc,sheet);
 if (select count(*) from jsonb_array_elements(ctx->'records') r where r->>'notes' like '[QOS-CATCHUP:v1:record:'||src::text||':%')<>2
 then raise exception 'unlinked attempt %',ctx; end if;
 if has_table_privilege('authenticated','excellence_private.hifz_sheet_scans','select') or has_function_privilege('anon','public.commit_paper_hifz_packet(uuid,uuid,text,jsonb,jsonb)','execute') then raise exception 'grants';end if;
 begin perform public.get_paper_hifz_scan(gen_random_uuid(),sheet,2);raise exception 'cross school read';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 begin perform public.get_paper_hifz_scan(sc,sheet,1);raise exception 'unauthorised read';exception when insufficient_privilege then null;end;
 begin perform public.get_paper_hifz_catchup_context(sc,sheet);raise exception 'unauthorised context';exception when insufficient_privilege then null;end;
 begin perform public.commit_paper_hifz_packet(sc,sheet,digest,rows,scans);raise exception 'unauthorised replay';exception when insufficient_privilege then null;end;
end $qa$;
select 'Packet, two ranges, source linkage, rollback, replay, grants and isolation passed' as qa;
rollback;
