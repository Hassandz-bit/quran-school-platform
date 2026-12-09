-- Review-only foundation. Run on isolated fixtures; rollback intentionally.
begin;
create table excellence_private.conduct_assessments (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.schools(id),
 class_id uuid not null references public.classes(id),
 student_id uuid not null references public.students(id),
 assessed_on date not null,
 rating smallint not null check(rating in (1,2,4,5)),
 evidence text not null check(char_length(btrim(evidence)) between 1 and 500),
 assessed_by uuid not null references public.profiles(id),
 updated_at timestamptz not null default now(),
 unique(school_id,class_id,student_id,assessed_on)
);
create table excellence_private.conduct_assessment_audit (
 id uuid primary key default gen_random_uuid(),
 assessment_id uuid not null references excellence_private.conduct_assessments(id),
 actor_id uuid not null references public.profiles(id),
 old_value jsonb, new_value jsonb not null, changed_at timestamptz not null default now()
);
alter table excellence_private.conduct_assessment_audit enable row level security;
revoke all on excellence_private.conduct_assessment_audit from public,anon,authenticated;
create table excellence_private.badge_cycles (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.schools(id),
 scope_kind text not null check(scope_kind in ('class','category','school')),
 scope_id uuid not null,
 kind text not null check(kind in ('attendance','conduct','hifz','revision','recitation')),
 period_kind text not null check(period_kind in ('day','week','month','custom','surah','hizb','juz')),
 starts_on date not null, ends_on date not null,
 surah integer not null default 0 check(surah between 0 and 114), -- selected Quran unit number; period_kind identifies its type
 approved_by uuid not null references public.profiles(id),
 approved_at timestamptz not null default now(),
 rules_version text not null default 'class-evidence-v1',
 unique(school_id,scope_kind,scope_id,kind,period_kind,starts_on,ends_on,surah)
);
create table excellence_private.badge_awards (
 id uuid primary key default gen_random_uuid(),
 cycle_id uuid not null references excellence_private.badge_cycles(id),
 student_id uuid not null references public.students(id),
 student_name text not null, class_id uuid not null references public.classes(id), class_name text not null,
 score numeric(5,2) not null check(score between 0 and 100),
 rank integer not null check(rank between 1 and 3),
 evidence_ids jsonb not null,
 certificate boolean not null default false,
 unique(cycle_id,student_id)
);
alter table excellence_private.conduct_assessments enable row level security;
alter table excellence_private.badge_cycles enable row level security;
alter table excellence_private.badge_awards enable row level security;
revoke all on excellence_private.conduct_assessments,excellence_private.badge_cycles,excellence_private.badge_awards from public,anon,authenticated;

create function public.save_excellence_conduct(target_school_id uuid,target_class_id uuid,target_student_id uuid,target_date date,target_rating integer,target_evidence text)
returns uuid language plpgsql security definer set search_path='' as $fn$
declare v_id uuid; v_old jsonb; v_new jsonb;
begin
 if not coalesce(excellence_private.owns_class(target_school_id,target_class_id),false)
 or not coalesce(private.school_subscription_can_operate(target_school_id),false)
 then raise exception using errcode='42501',message='BADGE_SCOPE_DENIED';end if;
 if target_date is null or target_date>(statement_timestamp() at time zone 'Africa/Algiers')::date
 or target_rating is null or target_rating not in (1,2,4,5)
 or target_evidence is null or char_length(btrim(target_evidence)) not between 1 and 500
 then raise exception using errcode='22023',message='BADGE_INVALID_INPUT';end if;
 if not exists(select 1 from public.students s join public.classes c on c.id=s.class_id and c.school_id=s.school_id and c.branch_id=s.branch_id
 where s.id=target_student_id and s.school_id=target_school_id and s.class_id=target_class_id and s.status='active' and c.status='active')
 then raise exception using errcode='42501',message='BADGE_SCOPE_DENIED';end if;
 -- Teacher only; one daily assessment per student; preserve finalized badge snapshots.
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':',target_school_id,target_class_id,target_student_id,target_date),0));
 select to_jsonb(a) into v_old from excellence_private.conduct_assessments a where a.school_id=target_school_id and a.class_id=target_class_id and a.student_id=target_student_id and a.assessed_on=target_date;
 insert into excellence_private.conduct_assessments(school_id,class_id,student_id,assessed_on,rating,evidence,assessed_by)
 values(target_school_id,target_class_id,target_student_id,target_date,target_rating,btrim(target_evidence),auth.uid())
 on conflict(school_id,class_id,student_id,assessed_on) do update set rating=excluded.rating,evidence=excluded.evidence,assessed_by=excluded.assessed_by,updated_at=statement_timestamp()
 returning id into v_id;
 select to_jsonb(a) into v_new from excellence_private.conduct_assessments a where a.id=v_id;
 insert into excellence_private.conduct_assessment_audit(assessment_id,actor_id,old_value,new_value) values(v_id,auth.uid(),v_old,v_new);
 return v_id;
end;
$fn$;
revoke all on function public.save_excellence_conduct(uuid,uuid,uuid,date,integer,text) from public,anon,authenticated;
grant execute on function public.save_excellence_conduct(uuid,uuid,uuid,date,integer,text) to authenticated;

-- One explicit class scope initially. Administration can select any active class;
-- teachers are confined to their own assigned active class.
create function excellence_private.preview_class_badges(target_school_id uuid,target_class_id uuid,target_kind text,target_period text,target_start date,target_end date,target_surah integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare result jsonb; v_surah integer:=coalesce(target_surah,0); v_first integer; v_last integer; v_total integer; v_counts integer[]:=array[7,285,200,175,122,167,206,76,130,109,121,111,44,54,99,128,110,105,99,134,111,76,119,62,77,226,95,88,69,59,33,30,73,54,46,82,182,86,72,84,53,50,89,56,36,34,39,29,18,45,60,47,61,55,77,99,28,21,24,13,14,11,11,18,12,12,31,52,52,44,30,28,18,55,39,31,50,40,45,42,29,19,36,25,22,17,19,26,32,20,15,21,11,8,8,20,5,8,9,11,10,8,3,9,5,5,6,3,6,3,5,4,5,6]; v_today date:=(statement_timestamp() at time zone 'Africa/Algiers')::date;
begin
 if not coalesce(excellence_private.school_manager(target_school_id) or excellence_private.owns_class(target_school_id,target_class_id),false)
 or not exists(select 1 from public.classes c where c.id=target_class_id and c.school_id=target_school_id and c.status='active')
 then raise exception using errcode='42501',message='BADGE_SCOPE_DENIED';end if;
 if target_kind is null or target_kind not in ('attendance','conduct','hifz','revision','recitation')
 or target_period is null or target_period not in ('day','week','month','custom','surah','hizb','juz')
 or target_start is null or target_end is null or target_start>target_end or target_end>v_today or target_end-target_start>366
 or (target_period='day' and target_start<>target_end)
 or (target_period='week' and target_end-target_start<>6)
 or (target_period='month' and (target_start<>date_trunc('month',target_start)::date or target_end<>(date_trunc('month',target_start)+interval '1 month - 1 day')::date))
 or (target_period='surah' and (v_surah not between 1 and 114 or target_kind not in ('hifz','revision','recitation')))
 or (target_period='hizb' and (v_surah not between 1 and 60 or target_kind not in ('hifz','revision','recitation')))
 or (target_period='juz' and (v_surah not between 1 and 30 or target_kind not in ('hifz','revision','recitation')))
 or (target_period not in ('surah','hizb','juz') and v_surah<>0)
 then raise exception using errcode='22023',message='BADGE_INVALID_INPUT';end if;
 -- Warsh Madani numbering. Source: quran-center/quran-meta QPC boundaries, blob 81f421481e5d33f11a64f8a95f6042c0e02a8ba4 (issue #56). No Hafs boundary reuse.
 select sum(n) into v_total from unnest(v_counts) n;
 if target_period in ('surah','hizb','juz') and v_total<>6214 then raise exception using errcode='22023',message='BADGE_QURAN_NUMBERING_MISMATCH';end if;
 if target_period='surah' then
 select 1+coalesce(sum(v_counts[i]),0) into v_first from generate_series(1,v_surah-1) i;
 v_last:=v_first+v_counts[v_surah]-1;
 elsif target_period='hizb' then
 v_first:=(array[1,82,148,208,258,307,383,463,516,578,639,692,751,826,901,960,1043,1127,1203,1272,1332,1394,1483,1560,1651,1730,1808,1957,2035,2133,2218,2349,2483,2594,2670,2809,2871,3038,3211,3299,3382,3485,3558,3624,3727,3927,4081,4163,4252,4332,4491,4581,4686,4879,5083,5155,5219,5428,5649,5924,6215])[v_surah];v_last:=(array[1,82,148,208,258,307,383,463,516,578,639,692,751,826,901,960,1043,1127,1203,1272,1332,1394,1483,1560,1651,1730,1808,1957,2035,2133,2218,2349,2483,2594,2670,2809,2871,3038,3211,3299,3382,3485,3558,3624,3727,3927,4081,4163,4252,4332,4491,4581,4686,4879,5083,5155,5219,5428,5649,5924,6215])[v_surah+1]-1;
 elsif target_period='juz' then
 v_first:=(array[1,148,258,383,516,639,751,901,1043,1203,1332,1483,1651,1808,2035,2218,2483,2670,2871,3211,3382,3558,3727,4081,4252,4491,4686,5083,5219,5649,6215])[v_surah];v_last:=(array[1,148,258,383,516,639,751,901,1043,1203,1332,1483,1651,1808,2035,2218,2483,2670,2871,3211,3382,3558,3727,4081,4252,4491,4686,5083,5219,5649,6215])[v_surah+1]-1;
 end if;
 with offsets as (
 select i as surah,coalesce(sum(v_counts[i]) over(order by i rows between unbounded preceding and 1 preceding),0)::integer as offset_ayah from generate_series(1,114) i
 ), roster as (
 select s.id,concat_ws(' ',s.first_name,s.last_name) as name from public.students s
 join public.classes c on c.id=s.class_id and c.school_id=s.school_id and c.branch_id=s.branch_id
 where s.school_id=target_school_id and s.class_id=target_class_id and s.status='active'
 ), sessions as (
 select se.id,se.session_date from public.attendance_sessions se where se.school_id=target_school_id and se.class_id=target_class_id and se.session_date between target_start and target_end
 ), attendance as (
 select r.id, count(se.id) expected,count(a.id) observed,
 round(avg(case a.status when 'present' then 100 when 'late' then 60 when 'absent' then 0 end),2) score,
 coalesce(jsonb_agg(a.id) filter(where a.id is not null),'[]'::jsonb) sources
 from roster r left join sessions se on true
 left join public.attendance_records a on a.school_id=target_school_id and a.class_id=target_class_id and a.student_id=r.id and a.session_id=se.id
 group by r.id
 ), conduct_days as (
 select distinct session_date as day from sessions
 ), conduct as (
 select r.id,count(d.day) filter(where exists(select 1 from sessions ss join public.attendance_records ar on ar.session_id=ss.id and ar.student_id=r.id and ar.school_id=target_school_id and ar.class_id=target_class_id and ar.status in ('present','late') where ss.session_date=d.day)) expected,count(a.id) filter(where exists(select 1 from sessions ss join public.attendance_records ar on ar.session_id=ss.id and ar.student_id=r.id and ar.school_id=target_school_id and ar.class_id=target_class_id and ar.status in ('present','late') where ss.session_date=d.day)) observed,
 round(avg(case a.rating when 5 then 100 when 4 then 80 when 2 then 50 when 1 then 0 end),2) score,
 coalesce(jsonb_agg(a.id) filter(where a.id is not null),'[]'::jsonb) sources
 from roster r left join conduct_days d on true
 left join excellence_private.conduct_assessments a on a.school_id=target_school_id and a.class_id=target_class_id and a.student_id=r.id and a.assessed_on=d.day and exists(select 1 from sessions ss join public.attendance_records ar on ar.session_id=ss.id and ar.student_id=r.id and ar.school_id=target_school_id and ar.class_id=target_class_id and ar.status in ('present','late') where ss.session_date=d.day)
 group by r.id
 ), qraw as (
 select m.id,m.student_id,m.record_date,m.surah_number,m.ayah_start,m.ayah_end,m.updated_at,o.offset_ayah,
 case when m.recitation_result in ('not_memorized','not_revised') then 0 when m.rating=5 then 100 when m.rating=4 then 80 when m.rating in (2,3) then 50 when m.rating=1 then 0 end val
 from public.memorization_records m join roster r on r.id=m.student_id
 join offsets o on o.surah=m.surah_number
 where target_kind in ('hifz','revision','recitation') and m.school_id=target_school_id and m.class_id=target_class_id
 and m.record_date between target_start and target_end and m.recitation_result is not null
 and m.ayah_start>=1 and m.ayah_end<=v_counts[m.surah_number]
 and (v_first is null or (o.offset_ayah+m.ayah_end>=v_first and o.offset_ayah+m.ayah_start<=v_last))
 and ((target_kind='hifz' and m.session_type='new_memorization')
 or (target_kind='recitation' and m.session_type='new_hifz')
 or (target_kind='revision' and m.session_type in ('near_revision','distant_revision')))
 ), qverses as (
 select distinct on (q.student_id,case when v_surah=0 then q.record_date else target_end end,q.surah_number,v.ayah)
 q.student_id,case when v_surah=0 then q.record_date else target_end end as day,q.surah_number,v.ayah,q.val,q.id
 from qraw q cross join lateral generate_series(q.ayah_start::integer,q.ayah_end::integer) v(ayah)
 where v_first is null or q.offset_ayah+v.ayah between v_first and v_last
 order by q.student_id,case when v_surah=0 then q.record_date else target_end end,q.surah_number,v.ayah,q.record_date desc,q.updated_at desc,q.id desc
 ), qdays as (
 select student_id,day,avg(val) score from qverses group by student_id,day
 ), qstats as (
 select student_id,count(*) days,round(avg(score),2) score from qdays group by student_id
 ), qcoverage as (
 select student_id,count(*) observed,coalesce(jsonb_agg(distinct id),'[]'::jsonb) sources from qverses group by student_id
 ), rows as (
 select r.id,r.name,
 case target_kind when 'attendance' then a.score when 'conduct' then co.score else qs.score end score,
 case target_kind when 'attendance' then a.observed when 'conduct' then co.observed else case when v_surah=0 then coalesce(qs.days,0) else coalesce(qc.observed,0) end end observed,
 case target_kind when 'attendance' then a.expected when 'conduct' then case when a.observed=a.expected then co.expected else co.expected+1 end else case when v_surah=0 then (select count(distinct record_date) from qraw) else v_last-v_first+1 end end expected,
 case target_kind when 'attendance' then a.sources when 'conduct' then co.sources else coalesce(qc.sources,'[]'::jsonb) end sources
 from roster r join attendance a on a.id=r.id join conduct co on co.id=r.id left join qstats qs on qs.student_id=r.id left join qcoverage qc on qc.student_id=r.id
 ), ranked as (
 select id,rank() over(order by score desc)::integer as place from rows where expected>0 and observed=expected and score>=60
 )
 select coalesce(jsonb_agg(jsonb_build_object('studentId',rows.id,'name',rows.name,'score',rows.score,'observed',rows.observed,'expected',rows.expected,'rank',ranked.place,'sources',rows.sources) order by ranked.place nulls last,rows.name,rows.id),'[]'::jsonb)
 into result from rows left join ranked on ranked.id=rows.id;
 return result;
end;
$fn$;
revoke all on function excellence_private.preview_class_badges(uuid,uuid,text,text,date,date,integer) from public,anon,authenticated;


-- Administration may rank comparable cohorts. Each class must first meet its own evidence requirements.
create function public.preview_excellence_badges(target_school_id uuid,target_class_id uuid,target_kind text,target_period text,target_start date,target_end date,target_surah integer default 0,target_scope text default 'class')
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare result jsonb;
begin
 if target_scope='class' then
 if not coalesce(excellence_private.school_manager(target_school_id) or excellence_private.owns_class(target_school_id,target_class_id),false) or not exists(select 1 from public.classes c where c.school_id=target_school_id and c.id=target_class_id and c.status='active') then raise exception using errcode='42501',message='BADGE_SCOPE_DENIED';end if;
 return (select coalesce(jsonb_agg(x||jsonb_build_object('classId',c.id,'className',c.name,'branchId',c.branch_id)),'[]'::jsonb)
 from public.classes c cross join lateral jsonb_array_elements(excellence_private.preview_class_badges(target_school_id,target_class_id,target_kind,target_period,target_start,target_end,target_surah)) x
 where c.school_id=target_school_id and c.id=target_class_id);
 end if;
 if not coalesce(excellence_private.school_manager(target_school_id),false) then raise exception using errcode='42501',message='BADGE_SCOPE_DENIED';end if;
 if target_scope is null or target_scope not in ('category','school') or target_class_id is null
 or (target_scope='school' and target_class_id<>target_school_id)
 or (target_scope='category' and not exists(select 1 from public.class_categories c where c.id=target_class_id and c.school_id=target_school_id))
 or (target_kind in ('hifz','revision','recitation') and target_period not in ('surah','hizb','juz'))
 then raise exception using errcode='22023',message='BADGE_GROUP_SCOPE_INVALID';end if;
 with classes as (
 select c.id,c.name,c.branch_id from public.classes c
 left join public.duwams d on d.id=c.duwam_id and d.school_id=c.school_id and d.branch_id=c.branch_id and d.status='active'
 where c.school_id=target_school_id and c.status='active' and (target_scope='school' or d.category_id=target_class_id)
 ), candidates as (
 select x||jsonb_build_object('classId',c.id,'className',c.name,'branchId',c.branch_id) as row
 from classes c cross join lateral jsonb_array_elements(excellence_private.preview_class_badges(target_school_id,c.id,target_kind,target_period,target_start,target_end,target_surah)) x
 ), eligible as (
 select row->>'studentId' as student_id,rank() over(order by (row->>'score')::numeric desc)::integer place
 from candidates where row->>'rank' is not null
 )
 select coalesce(jsonb_agg(c.row||jsonb_build_object('rank',e.place) order by e.place nulls last,c.row->>'name',c.row->>'studentId'),'[]'::jsonb)
 into result from candidates c left join eligible e on e.student_id=c.row->>'studentId';
 return result;
end;
$fn$;
revoke all on function public.preview_excellence_badges(uuid,uuid,text,text,date,date,integer,text) from public,anon,authenticated;
grant execute on function public.preview_excellence_badges(uuid,uuid,text,text,date,date,integer,text) to authenticated;

create function public.approve_excellence_badges(target_school_id uuid,target_class_id uuid,target_kind text,target_period text,target_start date,target_end date,target_surah integer,target_certificate boolean,target_scope text default 'class')
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_cycle uuid; v_rows jsonb; x jsonb; v_award uuid; g record; v_class text; v_class_id uuid; v_branch uuid; v_count integer:=0; v_notifications integer:=0; v_n uuid; v_label text;
begin
 if not coalesce(excellence_private.school_manager(target_school_id) or excellence_private.owns_class(target_school_id,target_class_id),false)
 or (target_scope is distinct from 'class' and not coalesce(excellence_private.school_manager(target_school_id),false))
 or not coalesce(private.school_subscription_can_operate(target_school_id),false)
 then raise exception using errcode='42501',message='BADGE_SCOPE_DENIED';end if;
 -- Serialize approval of the same cycle; no duplicate awards or notifications.
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':',target_school_id,target_scope,target_class_id,target_kind,target_period,target_start,target_end,coalesce(target_surah,0)),0));
 select id into v_cycle from excellence_private.badge_cycles where school_id=target_school_id and scope_kind=target_scope and scope_id=target_class_id and kind=target_kind and period_kind=target_period and starts_on=target_start and ends_on=target_end and surah=coalesce(target_surah,0);
 if v_cycle is not null then return jsonb_build_object('cycleId',v_cycle,'alreadyApproved',true,'awards',(select count(*) from excellence_private.badge_awards where cycle_id=v_cycle),'notifications',0);end if;
 v_rows:=public.preview_excellence_badges(target_school_id,target_class_id,target_kind,target_period,target_start,target_end,target_surah,target_scope);
 if not exists(select 1 from jsonb_array_elements(v_rows) j where (j->>'rank')::integer between 1 and 3) then raise exception using errcode='22023',message='BADGE_NO_ELIGIBLE_WINNERS';end if;
 -- Same-day approval is explicit; approver is responsible for completing the last session first.
 insert into excellence_private.badge_cycles(school_id,scope_kind,scope_id,kind,period_kind,starts_on,ends_on,surah,approved_by)
 values(target_school_id,target_scope,target_class_id,target_kind,target_period,target_start,target_end,coalesce(target_surah,0),auth.uid()) returning id into v_cycle;
 v_label:=case target_kind when 'attendance' then 'المواظبة والانضباط' when 'conduct' then 'حسن السلوك' when 'hifz' then 'الحفظ' when 'revision' then 'المراجعة' else 'التسميع' end;
 for x in select value from jsonb_array_elements(v_rows) where (value->>'rank')::integer between 1 and 3 loop
 v_class_id:=(x->>'classId')::uuid;
 select name,branch_id into strict v_class,v_branch from public.classes where school_id=target_school_id and id=v_class_id;
 insert into excellence_private.badge_awards(cycle_id,student_id,student_name,class_id,class_name,score,rank,evidence_ids,certificate)
 values(v_cycle,(x->>'studentId')::uuid,x->>'name',v_class_id,v_class,(x->>'score')::numeric,(x->>'rank')::integer,x->'sources',coalesce(target_certificate,false))
 returning id into v_award;
 v_count:=v_count+1;
 for g in select distinct sg.guardian_profile_id from public.student_guardians sg join public.profiles p on p.id=sg.guardian_profile_id and p.status='active'
 where sg.school_id=target_school_id and sg.student_id=(x->>'studentId')::uuid and sg.status='active' loop
 v_n:=public.create_learning_follow_up_notification(target_school_id,v_branch,v_class_id,g.guardian_profile_id,(x->>'studentId')::uuid,
 'guardians','excellence_badge','تهنئة بشارة التميز',
 left('نبارك لتلميذكم '||(x->>'name')||' حصوله على المركز '||(x->>'rank')||' في شارة '||v_label||case target_period when 'surah' then ' (السورة '||target_surah||')' when 'hizb' then ' (الحزب '||target_surah||')' when 'juz' then ' (الجزء '||target_surah||')' else '' end||' خلال الفترة من '||target_start::text||' إلى '||target_end::text||'.',700),
 '/parent/excellence-certificates','excellence_badge',v_award);
 if v_n is not null then v_notifications:=v_notifications+1;end if;
 end loop;
 end loop;
 return jsonb_build_object('cycleId',v_cycle,'alreadyApproved',false,'awards',v_count,'notifications',v_notifications);
end;
$fn$;
revoke all on function public.approve_excellence_badges(uuid,uuid,text,text,date,date,integer,boolean,text) from public,anon,authenticated;
grant execute on function public.approve_excellence_badges(uuid,uuid,text,text,date,date,integer,boolean,text) to authenticated;

create function public.get_my_performance_badges()
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare result jsonb;
begin
 if auth.uid() is null or not public.current_profile_is_active() then raise exception using errcode='42501',message='BADGE_SCOPE_DENIED';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'studentName',a.student_name,'className',a.class_name,'scope',c.scope_kind,'schoolName',s.name,'kind',c.kind,'period',c.period_kind,'startsOn',c.starts_on,'endsOn',c.ends_on,'surah',c.surah,'score',a.score,'rank',a.rank,'certificate',a.certificate,'issuedAt',c.approved_at) order by c.approved_at desc,a.id),'[]'::jsonb)
 into result from excellence_private.badge_awards a join excellence_private.badge_cycles c on c.id=a.cycle_id join public.schools s on s.id=c.school_id
 where exists(select 1 from public.student_guardians sg where sg.school_id=c.school_id and sg.student_id=a.student_id and sg.guardian_profile_id=auth.uid() and sg.status='active');
 return result;
end;
$fn$;
revoke all on function public.get_my_performance_badges() from public,anon,authenticated;
grant execute on function public.get_my_performance_badges() to authenticated;

create function public.get_performance_badge_history(target_school_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare result jsonb;
begin
 if not coalesce(excellence_private.school_manager(target_school_id),false) and not exists(select 1 from public.classes c where c.school_id=target_school_id and excellence_private.owns_class(c.school_id,c.id)) then raise exception using errcode='42501',message='BADGE_SCOPE_DENIED';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'studentName',a.student_name,'className',a.class_name,'scope',c.scope_kind,'schoolName',s.name,'kind',c.kind,'period',c.period_kind,'startsOn',c.starts_on,'endsOn',c.ends_on,'surah',c.surah,'score',a.score,'rank',a.rank,'certificate',a.certificate,'issuedAt',c.approved_at) order by c.approved_at desc,a.rank,a.id),'[]'::jsonb)
 into result from excellence_private.badge_awards a join excellence_private.badge_cycles c on c.id=a.cycle_id join public.schools s on s.id=c.school_id
 where c.school_id=target_school_id and (excellence_private.school_manager(c.school_id) or excellence_private.owns_class(c.school_id,a.class_id));
 return result;
end;
$fn$;
revoke all on function public.get_performance_badge_history(uuid) from public,anon,authenticated;
grant execute on function public.get_performance_badge_history(uuid) to authenticated;

-- Pending before migration: academic verification of Warsh boundary convention,
-- historical roster eligibility and full role tests.
-- No push delivery claim: the notification writer creates private in-app entries.
rollback;
