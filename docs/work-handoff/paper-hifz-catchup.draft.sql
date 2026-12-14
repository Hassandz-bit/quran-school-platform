-- Optional catch-up supplement. Existing paper layout and original RPC remain unchanged.
-- Both endpoints use the existing paper authorization and exact issued roster.
create function public.get_paper_hifz_catchup_context(target_school_id uuid,target_sheet_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p excellence_private.paper_followup_sheets%rowtype; result jsonb;
begin
 select * into p from excellence_private.paper_followup_sheets
 where school_id=target_school_id and id=target_sheet_id;
 if not found or auth.uid() is null
 or not coalesce(excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id),false)
 or not coalesce(private.school_subscription_can_operate(p.school_id),false)
 then raise exception using errcode='42501',message='PAPER_FOLLOWUP_DENIED';end if;
 if (select count(*) from public.memorization_records r where r.school_id=p.school_id and r.branch_id=p.branch_id and r.class_id=p.class_id and r.record_date<=p.session_date and exists(select 1 from jsonb_array_elements(p.roster) j where j->>'id'=r.student_id::text))>20000
 then raise exception using errcode='22023',message='PAPER_CATCHUP_HISTORY_LIMIT';end if;
 select jsonb_build_object(
 'records',coalesce((select jsonb_agg(jsonb_build_object(
 'id',r.id,'studentId',r.student_id,'recordDate',r.record_date,'createdAt',r.created_at,
 'sessionType',r.session_type,'surahNumber',r.surah_number,'ayahStart',r.ayah_start,'ayahEnd',r.ayah_end,
 'rating',r.rating,'recitationResult',r.recitation_result,
 'notes',coalesce(substring(r.notes from '\\[QOS-CATCHUP:v1:[^\\]]+\\]$'),''))
 order by r.record_date,r.created_at,r.id)
 from public.memorization_records r where r.school_id=p.school_id and r.branch_id=p.branch_id and r.class_id=p.class_id
 and r.record_date<=p.session_date and r.session_type in ('new_hifz','new_memorization','assessment')
 and exists(select 1 from jsonb_array_elements(p.roster) j where j->>'id'=r.student_id::text)),'[]'::jsonb),
 'targets',coalesce((select jsonb_agg(jsonb_build_object(
 'id',t.id,'studentId',t.student_id,'assignedOn',t.assigned_on,'dueOn',t.due_on,
 'status',t.status,'kind',t.target_kind,'surahNumber',t.surah_number,'ayahStart',t.ayah_start,'ayahEnd',t.ayah_end,
 'notes',case when t.notes ~ '^\\[QOS-ABSENCE:v1:[0-9a-f-]{36}:[0-9]{4}-[0-9]{2}-[0-9]{2}\\]$' then t.notes else '' end))
 from public.learning_follow_up_targets t where t.school_id=p.school_id and t.branch_id=p.branch_id and t.class_id=p.class_id
 and t.target_kind='new_memorization' and t.due_on<=p.session_date
 and exists(select 1 from jsonb_array_elements(p.roster) j where j->>'id'=t.student_id::text)),'[]'::jsonb),
 'absences',coalesce((select jsonb_agg(jsonb_build_object('sessionId',s.id,'studentId',r.student_id,'date',s.session_date,'status',r.status))
 from public.attendance_sessions s join public.attendance_records r on r.session_id=s.id and r.school_id=s.school_id and r.branch_id=s.branch_id and r.class_id=s.class_id
 where s.school_id=p.school_id and s.branch_id=p.branch_id and s.class_id=p.class_id and s.session_date<=p.session_date
 and r.status in ('absent','excused_absence') and exists(select 1 from jsonb_array_elements(p.roster) j where j->>'id'=r.student_id::text)),'[]'::jsonb)
 ) into result;
 return result;
end;$$;
revoke all on function public.get_paper_hifz_catchup_context(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_paper_hifz_catchup_context(uuid,uuid) to authenticated;

create function public.commit_paper_followup_with_catchup(target_school_id uuid,target_sheet_id uuid,target_digest text,target_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p excellence_private.paper_followup_sheets%rowtype; x jsonb; j jsonb; sid uuid;
 source_id uuid; source_kind text; source_day date; coverage_from date; source_created timestamptz;
 source_start integer; source_end integer; source_surah integer; surah integer; first_ayah integer; last_ayah integer;
 grade integer; errors integer; mark text; v_result text; note text; tag text; target_notes text;
 source_session uuid; n integer:=0; result jsonb; attempts jsonb;
begin
 select * into p from excellence_private.paper_followup_sheets where school_id=target_school_id and id=target_sheet_id for update;
 if not found or auth.uid() is null or not coalesce(excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id),false)
 or not coalesce(private.school_subscription_can_operate(p.school_id),false)
 then raise exception using errcode='42501',message='PAPER_FOLLOWUP_DENIED';end if;
 if p.committed_at is not null then
   if p.scan_digest is not distinct from target_digest and p.reviewed_rows=target_rows then return p.result||jsonb_build_object('replayed',true);end if;
   raise exception using errcode='22023',message='PAPER_FOLLOWUP_ALREADY_COMMITTED';
 end if;
 if p.session_date>(statement_timestamp() at time zone 'Africa/Algiers')::date or target_digest is null
 or target_digest!~'^[a-f0-9]{64}$' or jsonb_typeof(target_rows) is distinct from 'array'
 then raise exception using errcode='22023',message='PAPER_FOLLOWUP_INVALID';end if;
 if jsonb_array_length(target_rows)<>jsonb_array_length(p.roster)
 or (select count(distinct z->>'studentId') from jsonb_array_elements(target_rows) z)<>jsonb_array_length(p.roster)
 then raise exception using errcode='22023',message='PAPER_FOLLOWUP_ROSTER';end if;
 -- Lock order matches original writer: sheet, paper class/day, then academic day.
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','paper-followup',p.class_id,p.session_date),0));
 perform academic_private.lock_academic_session(p.school_id,p.branch_id,p.class_id,p.session_date);
 insert into academic_private.paper_import_context(backend_pid,transaction_id,actor_id,sheet_id)
 values(pg_backend_pid(),txid_current(),auth.uid(),p.id);
 for x in select value from jsonb_array_elements(target_rows) loop
   sid:=(x->>'studentId')::uuid;
   if not exists(select 1 from jsonb_array_elements(p.roster) z where z->>'id'=sid::text)
   or not exists(select 1 from public.students s where s.id=sid and s.school_id=p.school_id and s.branch_id=p.branch_id and s.class_id=p.class_id and s.status='active' and s.start_date<=p.session_date)
   then raise exception using errcode='22023',message='PAPER_FOLLOWUP_ROSTER_CHANGED';end if;
   attempts:=coalesce(x->'catchup','[]'::jsonb);
   if jsonb_typeof(attempts) is distinct from 'array' then raise exception using errcode='22023',message='PAPER_CATCHUP_INVALID';end if;
   if jsonb_array_length(attempts)>20 or (jsonb_array_length(attempts)>0 and coalesce(x->>'attendance','') not in ('present','late'))
   then raise exception using errcode='22023',message='PAPER_CATCHUP_INVALID';end if;
   for j in select value from jsonb_array_elements(attempts) loop
     source_id:=(j->>'sourceId')::uuid; source_kind:=j->>'sourceKind'; source_day:=(j->>'sourceDate')::date;
     surah:=(j->>'surah')::integer;first_ayah:=(j->>'start')::integer;last_ayah:=(j->>'end')::integer;
     mark:=j->>'mark';errors:=(j->>'errors')::integer;note:=coalesce(j->>'notes','');
     if source_id is null or source_kind is null or source_kind not in ('record','target') or source_day is null or source_day>=p.session_date
     or surah is null or surah not between 1 and 114 or first_ayah is null or last_ayah is null or first_ayah<1 or last_ayah<first_ayah
     or last_ayah>public.quran_surah_ayah_count(surah::smallint) or mark is null or mark not in ('1','2','3','4','5','fail')
     or errors is null or errors not between 0 and 100 or char_length(note)>800 or position('[QOS-CATCHUP:' in note)>0
     then raise exception using errcode='22023',message='PAPER_CATCHUP_INVALID';end if;
     source_created:=null;source_session:=null;target_notes:=null;
     if source_kind='record' then
       select r.surah_number,r.ayah_start,r.ayah_end,r.record_date,r.created_at
       into source_surah,source_start,source_end,coverage_from,source_created
       from public.memorization_records r where r.id=source_id and r.school_id=p.school_id and r.branch_id=p.branch_id
       and r.class_id=p.class_id and r.student_id=sid and r.record_date=source_day and r.session_type='new_hifz'
       and (r.recitation_result='not_memorized' or (r.recitation_result='memorized' and r.rating=1))
       and coalesce(r.notes,'') !~ '\\[QOS-CATCHUP:v1:[^\\]]+\\]$';
       if not found then raise exception using errcode='40001',message='PAPER_CATCHUP_SOURCE_CHANGED';end if;
     else
       select t.surah_number,t.ayah_start,t.ayah_end,t.assigned_on,t.notes,t.due_on
       into source_surah,source_start,source_end,coverage_from,target_notes,source_day
       from public.learning_follow_up_targets t where t.id=source_id and t.school_id=p.school_id and t.branch_id=p.branch_id
       and t.class_id=p.class_id and t.student_id=sid and t.target_kind='new_memorization' and t.status='active' and t.due_on<=p.session_date;
       if not found then raise exception using errcode='40001',message='PAPER_CATCHUP_SOURCE_CHANGED';end if;
       if coalesce(target_notes,'') ~ '^\\[QOS-ABSENCE:v1:[0-9a-f-]{36}:[0-9]{4}-[0-9]{2}-[0-9]{2}\\]$' then
         source_session:=split_part(target_notes,':',3)::uuid;
         source_day:=rtrim(split_part(target_notes,':',4),']')::date;
         if source_day>coverage_from then raise exception using errcode='40001',message='PAPER_CATCHUP_SOURCE_CHANGED';end if;
         coverage_from:=source_day;
       end if;
       if source_day is distinct from (j->>'sourceDate')::date or source_day>=p.session_date or not exists(
         select 1 from public.attendance_sessions s join public.attendance_records r on r.session_id=s.id and r.school_id=s.school_id and r.branch_id=s.branch_id and r.class_id=s.class_id
         where s.school_id=p.school_id and s.branch_id=p.branch_id and s.class_id=p.class_id and s.session_date=source_day
         and (source_session is null or s.id=source_session) and r.student_id=sid and r.status in ('absent','excused_absence')
       ) then raise exception using errcode='40001',message='PAPER_CATCHUP_SOURCE_CHANGED';end if;
     end if;
     if surah<>source_surah or first_ayah<source_start or last_ayah>source_end
     then raise exception using errcode='40001',message='PAPER_CATCHUP_SOURCE_CHANGED';end if;
     -- Reject stale or overlapping attempts, including duplicates on the same day.
     if exists(select 1 from public.memorization_records r
       where r.school_id=p.school_id and r.branch_id=p.branch_id and r.class_id=p.class_id and r.student_id=sid
       and r.surah_number=surah and r.ayah_start<=last_ayah and r.ayah_end>=first_ayah and
       ((r.record_date=p.session_date and r.session_type='new_hifz') or
       (r.record_date between coverage_from and p.session_date and
        (source_created is null or r.record_date>coverage_from or r.created_at>source_created)
        and r.recitation_result='memorized' and r.rating>=2
        and (r.session_type='new_hifz' or (source_kind='target' and r.session_type in ('new_memorization','assessment'))))))
     then raise exception using errcode='40001',message='PAPER_CATCHUP_CONFLICT';end if;
     grade:=case when mark='fail' then 1 else mark::integer end;
     v_result:=case when mark='fail' then 'not_memorized' else 'memorized' end;
     tag:='[QOS-CATCHUP:v1:'||source_kind||':'||source_id::text||':'||source_day::text||':'||surah::text||':'||first_ayah::text||':'||last_ayah::text||']';
     note:=concat_ws(E'\n','استدراك الحفظ — الحصة الأصلية: '||source_day::text,nullif(btrim(note),''),tag);
     if char_length(note)>1000 then raise exception using errcode='22023',message='PAPER_CATCHUP_INVALID';end if;
     insert into public.memorization_records(class_id,student_id,teacher_id,record_date,session_type,surah_number,ayah_start,ayah_end,rating,errors_count,recitation_result,notes)
     values(p.class_id,sid,p.teacher_id,p.session_date,'new_hifz',surah,first_ayah,last_ayah,grade,errors,v_result,note);
     n:=n+1;
   end loop;
 end loop;
 -- Original writer validates attendance, ordinary Quran rows, roster and replay;
 -- any rejection rolls back catch-up inserts and the private audit context too.
 result:=academic_private.commit_paper_followup_sheet(target_school_id,target_sheet_id,target_digest,target_rows);
 result:=result||jsonb_build_object('catchup',n,'quran',coalesce((result->>'quran')::integer,0)+n);
 update excellence_private.paper_followup_sheets set result=commit_paper_followup_with_catchup.result where id=p.id;
 delete from academic_private.paper_import_context where backend_pid=pg_backend_pid() and transaction_id=txid_current() and actor_id=auth.uid();
 return result;
end;$$;
revoke all on function public.commit_paper_followup_with_catchup(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.commit_paper_followup_with_catchup(uuid,uuid,text,jsonb) to authenticated;
