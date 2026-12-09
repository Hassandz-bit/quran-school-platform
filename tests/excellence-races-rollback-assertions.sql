-- Run inside foundation transaction before rollback. Never commit this fixture.
do $verify$
declare v_school uuid; v_manager uuid; v_race uuid; v_student uuid; v_guardian uuid; v_teacher uuid; v_other uuid; v_other_class uuid; v_old_class uuid; p record; n integer; d date:=(statement_timestamp() at time zone 'Africa/Algiers')::date; result jsonb;
begin
 if has_function_privilege('anon','public.get_my_excellence_certificates()','EXECUTE') or has_schema_privilege('authenticated','excellence_private','USAGE') then raise exception 'Unexpected public grant';end if;
 select m.school_id,m.profile_id into strict v_school,v_manager
 from public.school_memberships m join public.membership_roles mr on mr.membership_id=m.id and mr.school_id=m.school_id
 join public.roles r on r.id=mr.role_id and r.school_id=mr.school_id
 join public.profiles pr on pr.id=m.profile_id and pr.status='active'
 where m.status='active' and r.code='school_admin' and r.status='active' and mr.branch_id is null
 and private.school_subscription_can_operate(m.school_id) limit 1;
 perform set_config('request.jwt.claim.sub',v_manager::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v_manager,'role','authenticated')::text,true);
 v_race:=public.create_excellence_race(v_school,'ROLLBACK QA','hifz','school',null,d,d,'Test only',1,true,1,1,7);
 n:=public.launch_excellence_race(v_school,v_race);
 if n<1 then raise exception 'No roster';end if;
 begin
 perform public.finalize_excellence_race(v_school,v_race);
 raise exception 'Premature finalization accepted';
 exception when invalid_parameter_value then null;end;
 select t.profile_id,ep.student_id into strict v_teacher,v_student
 from excellence_private.participants ep
 join public.class_teachers ct on ct.class_id=ep.class_id and ct.school_id=v_school and ct.status='active'
 join public.teachers t on t.id=ct.teacher_id and t.school_id=ct.school_id and t.branch_id=ct.branch_id and t.status='active'
 join public.school_memberships m on m.school_id=v_school and m.profile_id=t.profile_id and m.status='active'
 join public.membership_roles mr on mr.school_id=m.school_id and mr.membership_id=m.id
 join public.roles r on r.school_id=mr.school_id and r.id=mr.role_id and r.code='teacher' and r.status='active'
 join public.profiles pr on pr.id=t.profile_id and pr.status='active'
 where ep.race_id=v_race and t.profile_id<>v_manager and (mr.branch_id is null or mr.branch_id=t.branch_id) limit 1;
 perform set_config('request.jwt.claim.sub',v_teacher::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v_teacher,'role','authenticated')::text,true);
 if not exists(select 1 from jsonb_array_elements(public.get_excellence_workspace(v_school)->'races') x where x->>'id'=v_race::text) then raise exception 'Teacher cannot see school race';end if;
 result:=public.get_excellence_race_detail(v_school,v_race);
 if (result->>'canManage')::boolean then raise exception 'Teacher granted organizer rights';end if;
 if exists(select 1 from jsonb_array_elements(result->'participants') x join excellence_private.participants ep on ep.race_id=v_race and ep.student_id=(x->>'id')::uuid where not excellence_private.owns_class(v_school,ep.class_id)) then raise exception 'Teacher roster leak';end if;
 perform public.score_excellence_participant(v_school,v_race,v_student,80,100,'Rollback synthetic test only');
 select ep.student_id into v_other from excellence_private.participants ep where ep.race_id=v_race and not excellence_private.owns_class(v_school,ep.class_id) limit 1;
 if v_other is null then
  select id into strict v_other_class from public.classes where school_id=v_school and status='active' and not excellence_private.owns_class(v_school,id) limit 1;
  select student_id,class_id into strict v_other,v_old_class from excellence_private.participants where race_id=v_race and student_id<>v_student limit 1;
  -- Only the synthetic race snapshot is modified; no actual student enrollment changes.
  update excellence_private.participants set class_id=v_other_class where race_id=v_race and student_id=v_other;
 end if;
 result:=public.get_excellence_race_detail(v_school,v_race);
 if exists(select 1 from jsonb_array_elements(result->'participants') x where x->>'id'=v_other::text) then raise exception 'Other class participant visible';end if;
 begin
 perform public.score_excellence_participant(v_school,v_race,v_other,80,100,'Rollback synthetic test only');
 raise exception 'Unauthorized score accepted';
 exception when insufficient_privilege then null;end;
 if v_old_class is not null then update excellence_private.participants set class_id=v_old_class where race_id=v_race and student_id=v_other;end if;
 begin
 perform public.cancel_excellence_race(v_school,v_race,'Rollback test');
 raise exception 'Teacher cancelled school race';
 exception when insufficient_privilege then null;end;
 begin
 perform public.get_excellence_race_detail(gen_random_uuid(),v_race);
 raise exception 'Foreign school ID accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',v_manager::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v_manager,'role','authenticated')::text,true);
 for p in select student_id from excellence_private.participants where race_id=v_race loop
 perform public.score_excellence_participant(v_school,v_race,p.student_id,80,100,'Rollback synthetic test only');
 end loop;
 update excellence_private.races set starts_on=d-1,ends_on=d-1 where id=v_race;
 if public.finalize_excellence_race(v_school,v_race)<>n or public.finalize_excellence_race(v_school,v_race)<>n then raise exception 'Tie or idempotency failed';end if;
 if exists(select 1 from excellence_private.participants where race_id=v_race and (final_rank<>1 or final_score<>88)) then raise exception 'Rank or score failed';end if;
 select sg.student_id,sg.guardian_profile_id into strict v_student,v_guardian
 from public.student_guardians sg join public.profiles pr on pr.id=sg.guardian_profile_id and pr.status='active'
 join excellence_private.participants ep on ep.student_id=sg.student_id and ep.race_id=v_race
 where sg.status='active' and sg.school_id=v_school limit 1;
 perform set_config('request.jwt.claim.sub',v_guardian::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v_guardian,'role','authenticated')::text,true);
 result:=public.get_my_excellence_certificates();
 if not exists(select 1 from jsonb_array_elements(result) x join excellence_private.certificates c on c.id=(x->>'id')::uuid where c.student_id=v_student and c.race_id=v_race) then raise exception 'Missing linked award';end if;
 if exists(select 1 from jsonb_array_elements(result) x join excellence_private.certificates c on c.id=(x->>'id')::uuid where not exists(select 1 from public.student_guardians sg where sg.school_id=v_school and sg.student_id=c.student_id and sg.guardian_profile_id=v_guardian and sg.status='active')) then raise exception 'Guardian data leak';end if;
 begin
 perform public.get_excellence_race_detail(v_school,v_race);
 raise exception 'Guardian can manage race';
 exception when insufficient_privilege then null;end;
end;
$verify$;

do $attendance$
declare v_school uuid;v_manager uuid;v_race uuid;v_student uuid;d date:=(statement_timestamp() at time zone 'Africa/Algiers')::date;v jsonb;
begin
 select m.school_id,m.profile_id into strict v_school,v_manager
 from public.school_memberships m join public.membership_roles mr on mr.membership_id=m.id and mr.school_id=m.school_id
 join public.roles r on r.id=mr.role_id and r.school_id=mr.school_id
 join public.profiles p on p.id=m.profile_id and p.status='active'
 where m.status='active' and r.code='school_admin' and r.status='active' and mr.branch_id is null
 and private.school_subscription_can_operate(m.school_id) limit 1;
 perform set_config('request.jwt.claim.sub',v_manager::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',v_manager,'role','authenticated')::text,true);
 v_race:=public.create_excellence_race(v_school,'ATTENDANCE ROLLBACK QA','attendance','school',null,d,d,'Test only',1,false,null,null,null);
 perform public.launch_excellence_race(v_school,v_race);
 select student_id into strict v_student from excellence_private.participants where race_id=v_race limit 1;
 v:=public.suggest_excellence_attendance_score(v_school,v_race,v_student);
 if v is null or not (v ? 'total' and v ? 'observed' and v ? 'excused' and v ? 'completion') then raise exception 'Invalid attendance suggestion';end if;
 if ((v->>'total')::integer=0 or (v->>'observed')::integer<>(v->>'total')::integer or (v->>'total')::integer=(v->>'excused')::integer)
 and v->>'completion' is not null then raise exception 'Incomplete attendance given score';end if;
end;
$attendance$;
