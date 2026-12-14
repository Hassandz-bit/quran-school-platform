-- NULL preserves the manual choice for existing classes and issued sheets.
-- Class writes are still subject to classes.manage, RLS and subscription guards.
alter table public.classes add column study_modes jsonb
 constraint classes_study_modes_check check (
   study_modes is null or (
     jsonb_typeof(study_modes)='object'
     and study_modes - array['new_hifz','new_memorization','near_revision','distant_revision'] = '{}'::jsonb
     and coalesce(study_modes->>'new_hifz','') in ('individual','group')
     and coalesce(study_modes->>'new_memorization','') in ('individual','group')
     and coalesce(study_modes->>'near_revision','') in ('individual','group')
     and coalesce(study_modes->>'distant_revision','') in ('individual','group')
   )
 );
grant insert(study_modes),update(study_modes) on public.classes to authenticated;

alter table excellence_private.paper_followup_sheets add column study_modes jsonb;

-- Return only shared ranges already approved for this class/day. The existing
-- class/day transaction lock serializes the first and subsequent page approvals.
create function excellence_private.shared_paper_program(s uuid,c uuid,d date)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_object_agg(q->>'kind',jsonb_build_object(
   'surah',(q->>'surah')::int,'start',(q->>'start')::int,'end',(q->>'end')::int)), '{}'::jsonb)
 from excellence_private.paper_followup_sheets p
 cross join lateral jsonb_array_elements(p.reviewed_rows) r
 cross join lateral jsonb_array_elements(r->'quran') q
 where p.school_id=s and p.class_id=c and p.session_date=d and p.committed_at is not null
   and p.study_modes->>(q->>'kind')='group'
$$;
revoke all on function excellence_private.shared_paper_program(uuid,uuid,date) from public,anon,authenticated;

create function excellence_private.enforce_paper_study_modes()
returns trigger language plpgsql security invoker set search_path='' as $$
declare shared jsonb; q jsonb; k text; passage jsonb;
begin
 if tg_op='INSERT' then
   select c.study_modes into strict new.study_modes from public.classes c
    where c.school_id=new.school_id and c.branch_id=new.branch_id and c.id=new.class_id for share;
   if exists(select from jsonb_object_keys(new.program) key where new.study_modes->>key='individual') then
     raise exception using errcode='22023',message='PAPER_INDIVIDUAL_PROGRAM';
   end if;
   return new;
 end if;
 if old.study_modes is null or old.committed_at is not null or new.committed_at is null then return new;end if;
 shared:=excellence_private.shared_paper_program(new.school_id,new.class_id,new.session_date);
 for q in select entry from jsonb_array_elements(new.reviewed_rows) r
      cross join lateral jsonb_array_elements(r->'quran') entry loop
   k:=q->>'kind';
   if old.study_modes->>k='group' then
     passage:=jsonb_build_object('surah',(q->>'surah')::int,'start',(q->>'start')::int,'end',(q->>'end')::int);
     if shared ? k and shared->k<>passage then
       raise exception using errcode='40001',message='PAPER_SHARED_PASSAGE_CONFLICT';
     end if;
     shared:=shared||jsonb_build_object(k,passage);
   end if;
 end loop;
 return new;
end;$$;
revoke all on function excellence_private.enforce_paper_study_modes() from public,anon,authenticated;
create trigger paper_study_modes before insert or update of committed_at
 on excellence_private.paper_followup_sheets for each row execute function excellence_private.enforce_paper_study_modes();

-- Preserve existing scope checks, signatures and grants.
create or replace function public.get_paper_followup_workspace(target_school_id uuid,target_date date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare out_data jsonb;
begin
 if not coalesce(excellence_private.school_manager(target_school_id),false) then raise exception using errcode='42501',message='PAPER_FOLLOWUP_DENIED';end if;
 if target_date is null then raise exception using errcode='22023',message='PAPER_FOLLOWUP_DATE';end if;
 select jsonb_build_object('classes',coalesce((
 select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'studyModes',c.study_modes,'branch',b.name,'teachers',coalesce((
 select jsonb_agg(jsonb_build_object('id',t.id,'name',concat_ws(' ',t.first_name,t.last_name)) order by t.last_name,t.first_name,t.id)
 from public.class_teachers ct join public.teachers t on t.id=ct.teacher_id and t.school_id=ct.school_id and t.branch_id=ct.branch_id and t.status='active'
 where ct.school_id=c.school_id and ct.branch_id=c.branch_id and ct.class_id=c.id and ct.status='active'),'[]'::jsonb)) order by b.name,c.name)
 from public.classes c join public.branches b on b.id=c.branch_id and b.school_id=c.school_id
 where c.school_id=target_school_id and c.status='active' and excellence_private.can_manage_paper_followup(c.school_id,c.branch_id,c.id)
 ),'[]'::jsonb),'sheets',coalesce((
 select jsonb_agg(jsonb_build_object('id',p.id,'classId',p.class_id,'className',p.class_name,'teacherName',p.teacher_name,'date',p.session_date,'program',p.program,'studyModes',p.study_modes,
 'approvedProgram',case when p.study_modes is not null then excellence_private.shared_paper_program(p.school_id,p.class_id,p.session_date) end,'roster',p.roster,'page',p.page_number,'total',p.page_total,'committed',p.committed_at is not null,'result',p.result) order by p.class_name,p.page_number)
 from excellence_private.paper_followup_sheets p where p.school_id=target_school_id and p.session_date=target_date and excellence_private.can_manage_paper_followup(p.school_id,p.branch_id,p.class_id)
 ),'[]'::jsonb)) into out_data;
 return out_data;
end;
$$;

create or replace function public.get_my_substitution_roster(target_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s academic_private.substitutions%rowtype; allow_a boolean; allow_m boolean;
begin
 select * into s from academic_private.substitutions where id=target_id and substitute_profile_id=auth.uid();
 if not found then raise exception using errcode='42501',message='SUBSTITUTION_REQUIRED';end if;
 allow_a:=coalesce(academic_private.active_substitution(s.school_id,s.branch_id,s.class_id,s.session_date,'attendance')=s.id,false);
 allow_m:=coalesce(academic_private.active_substitution(s.school_id,s.branch_id,s.class_id,s.session_date,'memorization')=s.id,false);
 if not (allow_a or allow_m) then raise exception using errcode='42501',message='SUBSTITUTION_REQUIRED';end if;
 return jsonb_build_object('grantId',s.id,'schoolId',s.school_id,'branchId',s.branch_id,'classId',s.class_id,'date',s.session_date,
 'studyModes',case when allow_m then (select c.study_modes from public.classes c
   where c.school_id=s.school_id and c.branch_id=s.branch_id and c.id=s.class_id) end,
 'teacherId',s.absent_teacher_id,'allowAttendance',allow_a,'allowMemorization',allow_m,'students',coalesce((
 select jsonb_agg(jsonb_build_object('id',st.id,'name',concat_ws(' ',st.first_name,st.last_name),
 'attendance',case when allow_a and ar.id is not null then jsonb_build_object('status',ar.status,'arrivalTime',ar.arrival_time,'note',ar.note,'updatedAt',ar.updated_at) else null end)
 order by st.last_name,st.first_name,st.id)
 from public.students st
 left join public.attendance_sessions se on se.school_id=s.school_id and se.branch_id=s.branch_id and se.class_id=s.class_id and se.session_date=s.session_date
 left join public.attendance_records ar on ar.session_id=se.id and ar.student_id=st.id
 where st.school_id=s.school_id and st.branch_id=s.branch_id and st.class_id=s.class_id and st.status='active' and st.start_date<=s.session_date
 ),'[]'::jsonb));
end;$$;
