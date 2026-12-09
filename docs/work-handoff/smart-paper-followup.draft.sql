-- Review-only. The production migration must be recorded after validation.
begin;
create table excellence_private.paper_followup_sheets (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.schools(id),
 branch_id uuid not null references public.branches(id),
 class_id uuid not null references public.classes(id),
 teacher_id uuid not null references public.teachers(id),
 session_date date not null,
 class_name text not null, teacher_name text not null,
 program jsonb not null default '{}'::jsonb check(jsonb_typeof(program)='object'),
 roster jsonb not null check(jsonb_typeof(roster)='array' and jsonb_array_length(roster) between 1 and 8),
 page_number integer not null check(page_number>=1),
 page_total integer not null check(page_total>=page_number),
 issued_by uuid not null references public.profiles(id),issued_at timestamptz not null default now(),
 committed_by uuid references public.profiles(id),committed_at timestamptz,
 scan_digest text,reviewed_rows jsonb,result jsonb,
 unique(school_id,class_id,session_date,page_number)
);
alter table excellence_private.paper_followup_sheets enable row level security;
revoke all on excellence_private.paper_followup_sheets from public,anon,authenticated;
create unique index paper_followup_unique_scan on excellence_private.paper_followup_sheets(school_id,scan_digest) where scan_digest is not null;

create function excellence_private.can_manage_paper_followup(s uuid,b uuid,c uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null
 and coalesce(excellence_private.school_manager(s),false)
 and coalesce(public.can_access_attendance_class(s,b,c,'attendance.manage'),false)
 and coalesce(public.can_access_memorization_class(s,b,c,'memorization.manage'),false)
$$;
revoke all on function excellence_private.can_manage_paper_followup(uuid,uuid,uuid) from public,anon,authenticated;

create function public.get_paper_followup_workspace(target_school_id uuid,target_date date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare out_data jsonb;
begin
 if not coalesce(excellence_private.school_manager(target_school_id),false) then raise exception using errcode='42501',message='PAPER_FOLLOWUP_DENIED';end if;
 if target_date is null then raise exception using errcode='22023',message='PAPER_FOLLOWUP_DATE';end if;
 select jsonb_build_object('classes',coalesce((
 select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'branch',b.name,'teachers',coalesce((
 select jsonb_agg(jsonb_build_object('id',t.id,'name',concat_ws(' ',t.first_name,t.last_name)) order by t.last_name,t.first_name,t.id)
 from public.class_teachers ct join public.teachers t on t.id=ct.teacher_id and t.school_id=ct.school_id and t.branch_id=ct.branch_id and t.status='active'
 where ct.school_id=c.school_id and ct.branch_id=c.branch_id and ct.class_id=c.id and ct.status='active'),'[]'::jsonb)) order by b.name,c.name)
 from public.classes c join public.branches b on b.id=c.branch_id and b.school_id=c.school_id
 where c.school_id=target_school_id and c.status='active' and excellence_private.can_manage_paper_followup(c.school_id,c.branch_id,c.id)
 ),'[]'::jsonb),'sheets',coalesce((
 select jsonb_agg(jsonb_build_object('id',p.id,'classId',p.class_id,'className',p.class_name,'teacherName',p.teacher_name,'date',p.session_date,'program',p.program,'roster',p.roster,'page',p.page_number,'total',p.page_total,'committed',p.committed_at is not null,'result',p.result) order by p.class_name,p.page_number)
 from excellence_private.paper_followup_sheets p where p.school_id=target_school_id and p.session_date=target_date and excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id)
 ),'[]'::jsonb)) into out_data;
 return out_data;
end;
$$;
revoke all on function public.get_paper_followup_workspace(uuid,date) from public,anon,authenticated;
grant execute on function public.get_paper_followup_workspace(uuid,date) to authenticated;

create function public.issue_paper_followup_sheets(target_school_id uuid,target_class_id uuid,target_teacher_id uuid,target_date date,target_program jsonb default '{}'::jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare c public.classes%rowtype;v_teacher text;v_count integer;v_total integer;v_page integer;v_roster jsonb;k text;j jsonb;v_surah integer;v_start integer;v_end integer;
 v_counts integer[]:=array[7,285,200,175,122,167,206,76,130,109,121,111,44,54,99,128,110,105,99,134,111,76,119,62,77,226,95,88,69,59,33,30,73,54,46,82,182,86,72,84,53,50,89,56,36,34,39,29,18,45,60,47,61,55,77,99,28,21,24,13,14,11,11,18,12,12,31,52,52,44,30,28,18,55,39,31,50,40,45,42,29,19,36,25,22,17,19,26,32,20,15,21,11,8,8,20,5,8,9,11,10,8,3,9,5,5,6,3,6,3,5,4,5,6];
begin
 select * into c from public.classes where school_id=target_school_id and id=target_class_id and status='active';
 if not found or not excellence_private.can_manage_paper_followup(target_school_id,c.branch_id,target_class_id) or not coalesce(private.school_subscription_can_operate(target_school_id),false) then raise exception using errcode='42501',message='PAPER_FOLLOWUP_DENIED';end if;
 if target_date is null or target_date<(statement_timestamp() at time zone 'Africa/Algiers')::date-366 or target_date>(statement_timestamp() at time zone 'Africa/Algiers')::date+90 then raise exception using errcode='22023',message='PAPER_FOLLOWUP_DATE';end if;
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','paper-followup',target_class_id,target_date),0));
 select count(*) into v_count from excellence_private.paper_followup_sheets where school_id=target_school_id and class_id=target_class_id and session_date=target_date;
 if v_count>0 then return v_count;end if;
 if jsonb_typeof(target_program) is distinct from 'object' then raise exception using errcode='22023',message='PAPER_FOLLOWUP_PROGRAM';end if;
 for k,j in select key,value from jsonb_each(target_program) loop
  v_surah:=(j->>'surah')::integer;v_start:=(j->>'start')::integer;v_end:=(j->>'end')::integer;
  if k not in ('new_hifz','new_memorization','near_revision','distant_revision') or v_surah is null or v_surah not between 1 and 114 or v_start is null or v_end is null or v_start<1 or v_end<v_start or v_end>v_counts[v_surah] then raise exception using errcode='22023',message='PAPER_FOLLOWUP_PROGRAM';end if;
 end loop;
 select concat_ws(' ',t.first_name,t.last_name) into v_teacher from public.class_teachers ct join public.teachers t on t.id=ct.teacher_id and t.school_id=ct.school_id and t.branch_id=ct.branch_id and t.status='active' where ct.school_id=target_school_id and ct.branch_id=c.branch_id and ct.class_id=c.id and ct.teacher_id=target_teacher_id and ct.status='active';
 if v_teacher is null then raise exception using errcode='22023',message='PAPER_FOLLOWUP_TEACHER';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',concat_ws(' ',s.first_name,s.last_name)) order by s.last_name,s.first_name,s.id),'[]'::jsonb) into v_roster
 from public.students s where s.school_id=target_school_id and s.branch_id=c.branch_id and s.class_id=c.id and s.status='active' and s.start_date<=target_date;
 v_count:=jsonb_array_length(v_roster);
 if v_count<1 or v_count>200 then raise exception using errcode='22023',message='PAPER_FOLLOWUP_ROSTER';end if;
 v_total:=(v_count+7)/8;
 for v_page in 1..v_total loop
 insert into excellence_private.paper_followup_sheets(school_id,branch_id,class_id,teacher_id,session_date,class_name,teacher_name,program,roster,page_number,page_total,issued_by)
 values(target_school_id,c.branch_id,c.id,target_teacher_id,target_date,c.name,v_teacher,target_program,
 (select jsonb_agg(x order by ord) from jsonb_array_elements(v_roster) with ordinality a(x,ord) where ord between (v_page-1)*8+1 and v_page*8),v_page,v_total,auth.uid());
 end loop;
 return v_total;
end;
$$;
revoke all on function public.issue_paper_followup_sheets(uuid,uuid,uuid,date,jsonb) from public,anon,authenticated;
grant execute on function public.issue_paper_followup_sheets(uuid,uuid,uuid,date,jsonb) to authenticated;

create function public.commit_paper_followup_sheet(target_school_id uuid,target_sheet_id uuid,target_digest text,target_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p excellence_private.paper_followup_sheets%rowtype;x jsonb;j jsonb;sid uuid;kind text;v_rating integer;v_result text;v_surah integer;v_start integer;v_end integer;v_errors integer;v_id uuid;v_conduct uuid;att jsonb:='[]'::jsonb;v_quran integer:=0;v_behaviour integer:=0;v_att integer:=0;out_data jsonb;
 v_counts integer[]:=array[7,285,200,175,122,167,206,76,130,109,121,111,44,54,99,128,110,105,99,134,111,76,119,62,77,226,95,88,69,59,33,30,73,54,46,82,182,86,72,84,53,50,89,56,36,34,39,29,18,45,60,47,61,55,77,99,28,21,24,13,14,11,11,18,12,12,31,52,52,44,30,28,18,55,39,31,50,40,45,42,29,19,36,25,22,17,19,26,32,20,15,21,11,8,8,20,5,8,9,11,10,8,3,9,5,5,6,3,6,3,5,4,5,6];
begin
 select * into p from excellence_private.paper_followup_sheets where school_id=target_school_id and id=target_sheet_id for update;
 if not found or not excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id) or not coalesce(private.school_subscription_can_operate(p.school_id),false) then raise exception using errcode='42501',message='PAPER_FOLLOWUP_DENIED';end if;
 if p.committed_at is not null then
 if p.scan_digest is not distinct from target_digest and p.reviewed_rows=target_rows then return p.result||jsonb_build_object('replayed',true);end if;
 raise exception using errcode='22023',message='PAPER_FOLLOWUP_ALREADY_COMMITTED';
 end if;
 if p.session_date>(statement_timestamp() at time zone 'Africa/Algiers')::date or target_digest is null or target_digest!~'^[a-f0-9]{64}$' or jsonb_typeof(target_rows) is distinct from 'array' then raise exception using errcode='22023',message='PAPER_FOLLOWUP_INVALID';end if;
 if jsonb_array_length(target_rows)<>jsonb_array_length(p.roster) or (select count(distinct z->>'studentId') from jsonb_array_elements(target_rows) z)<>jsonb_array_length(p.roster) then raise exception using errcode='22023',message='PAPER_FOLLOWUP_ROSTER';end if;
 if exists(select 1 from excellence_private.paper_followup_sheets b where b.school_id=p.school_id and b.scan_digest=target_digest and b.id<>p.id) then raise exception using errcode='22023',message='PAPER_FOLLOWUP_DUPLICATE_SCAN';end if;
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','paper-followup',p.class_id,p.session_date),0));
 if not exists(select 1 from public.class_teachers ct join public.teachers t on t.id=ct.teacher_id and t.school_id=ct.school_id and t.branch_id=ct.branch_id and t.status='active' where ct.school_id=p.school_id and ct.branch_id=p.branch_id and ct.class_id=p.class_id and ct.teacher_id=p.teacher_id and ct.status='active') then raise exception using errcode='22023',message='PAPER_FOLLOWUP_TEACHER';end if;
 for x in select value from jsonb_array_elements(target_rows) loop
 sid:=(x->>'studentId')::uuid;
 if not exists(select 1 from jsonb_array_elements(p.roster) z where z->>'id'=sid::text) or not exists(select 1 from public.students s where s.id=sid and s.school_id=p.school_id and s.branch_id=p.branch_id and s.class_id=p.class_id and s.status='active' and s.start_date<=p.session_date) then raise exception using errcode='22023',message='PAPER_FOLLOWUP_ROSTER_CHANGED';end if;
 if x->>'attendance' is null or x->>'attendance' not in ('present','absent','late','excused_absence') or char_length(coalesce(x->>'attendanceNote',''))>500 or jsonb_typeof(x->'quran') is distinct from 'array' or jsonb_array_length(x->'quran')>4 then raise exception using errcode='22023',message='PAPER_FOLLOWUP_ROW';end if;
 if exists(select 1 from public.attendance_records a join public.attendance_sessions se on se.id=a.session_id and se.school_id=a.school_id where a.school_id=p.school_id and a.class_id=p.class_id and a.student_id=sid and se.session_date=p.session_date) then raise exception using errcode='40001',message='PAPER_FOLLOWUP_EXISTING_ATTENDANCE';end if;
 att:=att||jsonb_build_array(jsonb_build_object('student_id',sid,'status',x->>'attendance','arrival_time',nullif(x->>'arrivalTime',''),'note',nullif(btrim(x->>'attendanceNote'),''),'expected_updated_at',null));
 if x->>'attendance' not in ('present','late') and (jsonb_array_length(x->'quran')>0 or x->>'conduct' is not null) then raise exception using errcode='22023',message='PAPER_FOLLOWUP_ABSENT_EVALUATION';end if;
 if x->>'conduct' is not null then
 v_rating:=(x->>'conduct')::integer;
 if v_rating not in (1,2,4,5) or char_length(coalesce(x->>'conductNote',''))>500 then raise exception using errcode='22023',message='PAPER_FOLLOWUP_CONDUCT';end if;
 insert into excellence_private.conduct_assessments(school_id,class_id,student_id,assessed_on,rating,evidence,assessed_by)
 values(p.school_id,p.class_id,sid,p.session_date,v_rating,coalesce(nullif(btrim(x->>'conductNote'),''),'تقييم المعلم في كشف المتابعة الورقي'),auth.uid()) returning id into v_conduct;
 insert into excellence_private.conduct_assessment_audit(assessment_id,actor_id,old_value,new_value) select v_conduct,auth.uid(),null,to_jsonb(a) from excellence_private.conduct_assessments a where a.id=v_conduct;
 v_behaviour:=v_behaviour+1;
 end if;
 if (select count(distinct z->>'kind') from jsonb_array_elements(x->'quran') z)<>jsonb_array_length(x->'quran') then raise exception using errcode='22023',message='PAPER_FOLLOWUP_DUPLICATE_KIND';end if;
 for j in select value from jsonb_array_elements(x->'quran') loop
 kind:=j->>'kind';v_rating:=(j->>'rating')::integer;v_result:=j->>'result';v_surah:=(j->>'surah')::integer;v_start:=(j->>'start')::integer;v_end:=(j->>'end')::integer;v_errors:=(j->>'errors')::integer;
 if kind is null or kind not in ('new_hifz','new_memorization','near_revision','distant_revision') or v_rating is null or v_rating not in (1,2,4,5) or v_result is null
 or (kind in ('new_hifz','new_memorization') and v_result not in ('memorized','not_memorized')) or (kind in ('near_revision','distant_revision') and v_result not in ('revised','not_revised'))
 or v_surah is null or v_surah not between 1 and 114 or v_start is null or v_end is null or v_start<1 or v_end<v_start or v_end>v_counts[v_surah]
 or v_errors is null or v_errors not between 0 and 100 or char_length(coalesce(j->>'notes',''))>1000 or char_length(coalesce(j->>'next',''))>1000 then raise exception using errcode='22023',message='PAPER_FOLLOWUP_QURAN';end if;
 if exists(select 1 from public.memorization_records m where m.school_id=p.school_id and m.class_id=p.class_id and m.student_id=sid and m.record_date=p.session_date and m.session_type=kind and m.surah_number=v_surah and m.ayah_start<=v_end and m.ayah_end>=v_start) then raise exception using errcode='40001',message='PAPER_FOLLOWUP_EXISTING_QURAN';end if;
 insert into public.memorization_records(class_id,student_id,teacher_id,record_date,session_type,surah_number,ayah_start,ayah_end,rating,errors_count,recitation_result,notes,next_assignment)
 values(p.class_id,sid,p.teacher_id,p.session_date,kind,v_surah,v_start,v_end,v_rating,v_errors,v_result,nullif(btrim(j->>'notes'),''),nullif(btrim(j->>'next'),'')) returning id into v_id;
 v_quran:=v_quran+1;
 end loop;
 end loop;
 select saved_count into v_att from public.save_attendance_batch(p.id,p.school_id,p.branch_id,p.class_id,p.session_date,att);
 out_data:=jsonb_build_object('attendance',v_att,'quran',v_quran,'conduct',v_behaviour,'replayed',false);
 update excellence_private.paper_followup_sheets set committed_at=statement_timestamp(),committed_by=auth.uid(),scan_digest=target_digest,reviewed_rows=target_rows,result=out_data where id=p.id;
 return out_data;
end;
$$;
revoke all on function public.commit_paper_followup_sheet(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.commit_paper_followup_sheet(uuid,uuid,text,jsonb) to authenticated;
rollback;
