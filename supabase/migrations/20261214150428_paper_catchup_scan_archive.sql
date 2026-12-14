-- Keep the two already deployed RPC signatures. Correct bracket escaping under
-- standard_conforming_strings and validate electronic + paper entries identically.
create or replace function public.get_paper_hifz_catchup_context(target_school_id uuid,target_sheet_id uuid)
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
 'notes',coalesce(substring(r.notes from '\[QOS-CATCHUP:v1:[^\]]+\]$'),''))
 order by r.record_date,r.created_at,r.id)
 from public.memorization_records r where r.school_id=p.school_id and r.branch_id=p.branch_id and r.class_id=p.class_id
 and r.record_date<=p.session_date and r.session_type in ('new_hifz','new_memorization','assessment')
 and exists(select 1 from jsonb_array_elements(p.roster) j where j->>'id'=r.student_id::text)),'[]'::jsonb),
 'targets',coalesce((select jsonb_agg(jsonb_build_object(
 'id',t.id,'studentId',t.student_id,'assignedOn',t.assigned_on,'dueOn',t.due_on,
 'status',t.status,'kind',t.target_kind,'surahNumber',t.surah_number,'ayahStart',t.ayah_start,'ayahEnd',t.ayah_end,
 'notes',case when t.notes ~ '^\[QOS-ABSENCE:v1:[0-9a-f-]{36}:[0-9]{4}-[0-9]{2}-[0-9]{2}\]$' then t.notes else '' end))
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

create or replace function public.commit_paper_followup_with_catchup(target_school_id uuid,target_sheet_id uuid,target_digest text,target_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p excellence_private.paper_followup_sheets%rowtype; x jsonb; j jsonb; sid uuid;
 source_id uuid; source_kind text; source_day date;
 surah integer; first_ayah integer; last_ayah integer;
 grade integer; errors integer; mark text; v_result text; note text; tag text;
 n integer:=0; out_data jsonb; attempts jsonb;
 paper_counts constant integer[]:=array[7,285,200,175,122,167,206,76,130,109,121,111,44,54,99,128,110,105,99,134,111,76,119,62,77,226,95,88,69,59,33,30,73,54,46,82,182,86,72,84,53,50,89,56,36,34,39,29,18,45,60,47,61,55,77,99,28,21,24,13,14,11,11,18,12,12,31,52,52,44,30,28,18,55,39,31,50,40,45,42,29,19,36,25,22,17,19,26,32,20,15,21,11,8,8,20,5,8,9,11,10,8,3,9,5,5,6,3,6,3,5,4,5,6];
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
   if exists(select from jsonb_array_elements(x->'quran') q where coalesce(q->>'notes','') ilike '%[QOS-CATCHUP:%')
   then raise exception using errcode='22023',message='PAPER_CATCHUP_INVALID'; end if;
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
     or last_ayah>paper_counts[surah] or last_ayah>public.quran_surah_ayah_count(surah::smallint) or mark is null or mark not in ('1','2','3','4','5','fail')
     or errors is null or errors not between 0 and 100 or char_length(note)>800 or position('[QOS-CATCHUP:' in upper(note))>0
     then raise exception using errcode='22023',message='PAPER_CATCHUP_INVALID';end if;
     -- The shared trigger validates the original session and outstanding verses.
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
 out_data:=academic_private.commit_paper_followup_sheet(target_school_id,target_sheet_id,target_digest,target_rows);
 out_data:=out_data||jsonb_build_object('catchup',n,'quran',coalesce((out_data->>'quran')::integer,0)+n);
 update excellence_private.paper_followup_sheets set result=out_data where id=p.id;
 delete from academic_private.paper_import_context where backend_pid=pg_backend_pid() and transaction_id=txid_current() and actor_id=auth.uid();
 return out_data;
end;$$;
revoke all on function public.commit_paper_followup_with_catchup(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.commit_paper_followup_with_catchup(uuid,uuid,text,jsonb) to authenticated;

-- The existing academic_* AFTER guard runs first, including for substitutes.
-- Serialise competing writers even when two different days reference one source.
create or replace function academic_private.guard_hifz_attempt()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 ref text[]; original public.memorization_records%rowtype;
 assignment public.learning_follow_up_targets%rowtype;
 since_day date; original_day date; original_session uuid;
 tagged boolean:=coalesce(new.notes,'') ilike '%[QOS-CATCHUP:%';
begin
 if tg_op='UPDATE' and coalesce(old.notes,'') ilike '%[QOS-CATCHUP:%' and
   (not tagged or split_part(old.notes,'[QOS-CATCHUP:',2) is distinct from split_part(new.notes,'[QOS-CATCHUP:',2))
 then raise exception using errcode='22023',message='HIFZ_REFERENCE_IMMUTABLE'; end if;
 if not tagged and new.session_type not in ('new_hifz','new_memorization','assessment') then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hifz',new.school_id,new.class_id,new.student_id,new.surah_number),0));
 if not tagged then
   if new.session_type='new_hifz' and exists(
     select from public.memorization_records m where m.id<>new.id
       and (m.school_id,m.branch_id,m.class_id,m.student_id)=(new.school_id,new.branch_id,new.class_id,new.student_id)
       and m.session_type='new_hifz' and m.record_date=new.record_date and m.surah_number=new.surah_number
       and m.ayah_start<=new.ayah_end and m.ayah_end>=new.ayah_start and m.notes like '%[QOS-CATCHUP:%')
   then raise exception using errcode='40001',message='PAPER_CATCHUP_CONFLICT'; end if;
   return null;
 end if;
 ref:=regexp_match(btrim(new.notes),'\[QOS-CATCHUP:v1:(record|target):([0-9a-f-]{36}):([0-9]{4}-[0-9]{2}-[0-9]{2}):([0-9]{1,3}):([0-9]{1,3}):([0-9]{1,3})\]$');
 if ref is null or array_length(string_to_array(upper(new.notes),'[QOS-CATCHUP:'),1)<>2
   or new.session_type<>'new_hifz' or new.recitation_result is null
   or new.record_date<=ref[3]::date or new.surah_number<>ref[4]::int
   or new.ayah_start<ref[5]::int or new.ayah_end>ref[6]::int
 then raise exception using errcode='22023',message='PAPER_CATCHUP_INVALID';end if;
 original_day:=ref[3]::date;
 if ref[1]='record' then
   select * into original from public.memorization_records m where m.id=ref[2]::uuid
    and (m.school_id,m.branch_id,m.class_id,m.student_id)=(new.school_id,new.branch_id,new.class_id,new.student_id)
    and m.record_date=original_day and m.session_type='new_hifz' and m.surah_number=new.surah_number
    and m.ayah_start<=ref[5]::int and m.ayah_end>=ref[6]::int
    and (m.recitation_result='not_memorized' or (m.recitation_result='memorized' and m.rating=1))
    and coalesce(m.notes,'') not ilike '%[QOS-CATCHUP:%' for share;
   if not found then raise exception using errcode='40001',message='PAPER_CATCHUP_SOURCE_CHANGED'; end if;
   since_day:=original_day;
 else
   select * into assignment from public.learning_follow_up_targets t where t.id=ref[2]::uuid
    and (t.school_id,t.branch_id,t.class_id,t.student_id)=(new.school_id,new.branch_id,new.class_id,new.student_id)
    and t.target_kind='new_memorization' and t.status='active' and t.assigned_on<=t.due_on and t.due_on<=new.record_date
    and t.surah_number=new.surah_number and t.ayah_start<=ref[5]::int and t.ayah_end>=ref[6]::int for share;
   if not found then raise exception using errcode='40001',message='PAPER_CATCHUP_SOURCE_CHANGED'; end if;
   since_day:=assignment.assigned_on;
   if assignment.notes like '[QOS-ABSENCE:%' then
     original_session:=split_part(assignment.notes,':',3)::uuid;
     if original_day>since_day or assignment.notes<>concat('[QOS-ABSENCE:v1:',original_session,':',original_day,']')
     then raise exception using errcode='40001',message='PAPER_CATCHUP_SOURCE_CHANGED'; end if;
     since_day:=original_day;
   elsif assignment.due_on<>original_day then
     raise exception using errcode='40001',message='PAPER_CATCHUP_SOURCE_CHANGED';
   end if;
   perform 1 from public.attendance_sessions s join public.attendance_records r
    on (r.school_id,r.branch_id,r.class_id,r.session_id)=(s.school_id,s.branch_id,s.class_id,s.id)
    where (s.school_id,s.branch_id,s.class_id,r.student_id)=(new.school_id,new.branch_id,new.class_id,new.student_id)
    and s.session_date=original_day and (original_session is null or s.id=original_session)
    and r.status in ('absent','excused_absence') for share of s,r;
   if not found then raise exception using errcode='40001',message='PAPER_CATCHUP_SOURCE_CHANGED'; end if;
 end if;
 if exists(select from public.memorization_records m where m.id<>new.id
   and (m.school_id,m.branch_id,m.class_id,m.student_id)=(new.school_id,new.branch_id,new.class_id,new.student_id)
   and m.surah_number=new.surah_number and m.ayah_start<=new.ayah_end and m.ayah_end>=new.ayah_start
   and ((m.record_date=new.record_date and m.session_type='new_hifz')
     or (m.record_date>=since_day and (ref[1]='target' or m.record_date>since_day or (m.created_at,m.id)>(original.created_at,original.id))
       and (m.record_date<=new.record_date or (tg_op='INSERT' and m.notes like '%[QOS-CATCHUP:%'))
       and m.recitation_result='memorized' and m.rating>=2
       and (m.session_type='new_hifz' or (ref[1]='target' and m.session_type in ('new_memorization','assessment'))))))
 then raise exception using errcode='40001',message='PAPER_CATCHUP_CONFLICT';end if;
 return null;
end;$$;
revoke all on function academic_private.guard_hifz_attempt() from public,anon,authenticated;
create trigger guard_hifz_attempt after insert or update on public.memorization_records
for each row execute function academic_private.guard_hifz_attempt();

-- No public bucket or orphan uploads. Page zero is the parent scan. Each
-- submitted packet, audit trail, attendance and marks share one transaction.
create table excellence_private.hifz_sheet_scans(
 sheet_id uuid not null references excellence_private.paper_followup_sheets(id),
 page_number integer not null check(page_number between 0 and 999),
 fingerprint text not null check(fingerprint ~ '^[0-9a-f]{20}$'),
 jpeg bytea not null check(octet_length(jpeg) between 4 and 1572864),
 digest text generated always as (encode(sha256(jpeg),'hex')) stored,
 primary key(sheet_id,page_number), unique(sheet_id,digest)
);
alter table excellence_private.hifz_sheet_scans enable row level security;
revoke all on excellence_private.hifz_sheet_scans from public,anon,authenticated;

create function public.commit_paper_hifz_packet(target_school_id uuid,target_sheet_id uuid,target_digest text,target_rows jsonb,target_scans jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare p excellence_private.paper_followup_sheets%rowtype; answer jsonb; part jsonb; contents bytea;
 page_index int; pages jsonb:='[]'; byte_count integer:=0;
begin
 select * into p from excellence_private.paper_followup_sheets where school_id=target_school_id and id=target_sheet_id for update;
 if not found or auth.uid() is null or not coalesce(excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id),false)
 or not coalesce(private.school_subscription_can_operate(p.school_id),false)
 then raise exception using errcode='42501',message='PAPER_FOLLOWUP_DENIED'; end if;
 if jsonb_typeof(target_scans) is distinct from 'array' or jsonb_array_length(target_scans) not between 1 and 31
 or not exists(select from jsonb_array_elements(target_scans) j where j->>'page'='0')
 or (select count(distinct (j->>'page')::int) from jsonb_array_elements(target_scans) j)<>jsonb_array_length(target_scans)
 then raise exception using errcode='22023',message='PAPER_ARCHIVE_INVALID';end if;
 -- A scanned line can back only one assessment. Manual entries have no coordinates.
 if exists(
   select from jsonb_array_elements(target_rows) student
    cross join lateral jsonb_array_elements(student->'catchup') a
   where (a ? 'scanPage' or a ? 'scanRow') and (
     coalesce(a->>'scanRow','') !~ '^[1-8]$' or coalesce(a->>'scanPage','') !~ '^[1-9][0-9]{0,2}$'
     or not exists(select from jsonb_array_elements(target_scans) s where s->>'page'=a->>'scanPage'))
 ) or exists(
   select from jsonb_array_elements(target_rows) student
    cross join lateral jsonb_array_elements(student->'catchup') a
    where a ? 'scanPage' group by a->>'scanPage',a->>'scanRow' having count(*)>1
 ) then raise exception using errcode='22023',message='PAPER_ARCHIVE_INVALID';end if;
 answer:=public.commit_paper_followup_with_catchup(target_school_id,target_sheet_id,target_digest,target_rows);
 for part in select value from jsonb_array_elements(target_scans) order by (value->>'page')::int loop
   page_index:=(part->>'page')::int;
   if part->>'sheetId' is distinct from p.id::text or coalesce(part->>'fingerprint','') !~ '^[0-9a-f]{20}$'
     or coalesce(length(part->>'jpeg'),0) not between 8 and 2097152
   then raise exception using errcode='22023',message='PAPER_ARCHIVE_INVALID'; end if;
   contents:=decode(part->>'jpeg','base64');
   byte_count:=byte_count+octet_length(contents);
   if byte_count>10485760 or substring(contents from 1 for 3)<>decode('ffd8ff','hex')
     or substring(contents from octet_length(contents)-1)<>decode('ffd9','hex')
     or encode(sha256(contents),'hex') is distinct from part->>'digest'
   then raise exception using errcode='22023',message='PAPER_ARCHIVE_INVALID';end if;
   pages:=pages||jsonb_build_array(jsonb_build_object('page',page_index,'digest',part->>'digest','fingerprint',part->>'fingerprint'));
   if p.committed_at is null then
     insert into excellence_private.hifz_sheet_scans(sheet_id,page_number,fingerprint,jpeg)
       values(p.id,page_index,part->>'fingerprint',contents);
   end if;
 end loop;
 if p.committed_at is not null then
   if p.result->'scans' is distinct from pages then raise exception using errcode='22023',message='PAPER_FOLLOWUP_ALREADY_COMMITTED';end if;
   return answer;
 end if;
 answer:=answer||jsonb_build_object('scans',pages);
 update excellence_private.paper_followup_sheets set result=answer where id=p.id;
 return answer;
end;$$;
revoke all on function public.commit_paper_hifz_packet(uuid,uuid,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.commit_paper_hifz_packet(uuid,uuid,text,jsonb,jsonb) to authenticated;

create function public.get_paper_hifz_scan(target_school_id uuid,target_sheet_id uuid,target_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p excellence_private.paper_followup_sheets%rowtype; payload jsonb;
begin
 select * into p from excellence_private.paper_followup_sheets where school_id=target_school_id and id=target_sheet_id and committed_at is not null;
 if not found or auth.uid() is null or not coalesce(excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id),false)
 or not coalesce(private.school_subscription_can_operate(p.school_id),false)
 then raise exception using errcode='42501',message='PAPER_FOLLOWUP_DENIED'; end if;
 select jsonb_build_object('jpeg',encode(jpeg,'base64'),'digest',digest) into payload from excellence_private.hifz_sheet_scans
  where sheet_id=p.id and page_number=target_page;
 return payload;
end;$$;
revoke all on function public.get_paper_hifz_scan(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.get_paper_hifz_scan(uuid,uuid,integer) to authenticated;

create function public.get_hifz_paper_revision(target_school_id uuid,target_branch_id uuid,target_class_id uuid,target_date date)
returns timestamptz language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(private.school_subscription_can_operate(target_school_id),false)
  or not (coalesce(public.can_access_memorization_class(target_school_id,target_branch_id,target_class_id,'memorization.view'),false)
       or coalesce(public.can_access_memorization_class(target_school_id,target_branch_id,target_class_id,'memorization.manage'),false))
 then raise exception using errcode='42501',message='PAPER_FOLLOWUP_DENIED';end if;
 return (select max(committed_at) from excellence_private.paper_followup_sheets
   where school_id=target_school_id and branch_id=target_branch_id and class_id=target_class_id and session_date<=target_date);
end;$$;
revoke all on function public.get_hifz_paper_revision(uuid,uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.get_hifz_paper_revision(uuid,uuid,uuid,date) to authenticated;
