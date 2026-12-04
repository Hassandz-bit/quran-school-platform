begin;
do $$
declare g record; subid uuid; nid uuid; d record; amount integer;
begin
 select sg.guardian_profile_id,sg.school_id,sg.student_id,s.branch_id,s.class_id into g
 from public.student_guardians sg join public.students s on s.id=sg.student_id join public.profiles p on p.id=sg.guardian_profile_id
 where sg.status='active' and p.status='active' and s.class_id is not null and s.status='active' limit 1;
 if g is null then raise exception 'no test scope'; end if;
 perform set_config('request.jwt.claim.sub',g.guardian_profile_id::text,true);
 perform set_config('request.jwt.claims',json_build_object('sub',g.guardian_profile_id,'role','authenticated')::text,true);
 insert into public.guardian_push_subscriptions(guardian_profile_id,endpoint,p256dh,auth_key)
 values(g.guardian_profile_id,'https://fcm.googleapis.com/fcm/send/transaction-only-test',repeat('a',86),repeat('a',22)) returning id into subid;
 perform public.save_guardian_phone_push_settings('{"attendance":true,"learning":true,"messages":true,"sound":false,"details":false}'::jsonb);
 nid:=public.create_learning_follow_up_notification(g.school_id,g.branch_id,g.class_id,g.guardian_profile_id,g.student_id,'guardians','phone_test','test','test private body','/parent/notifications','phone_test',gen_random_uuid());
 select count(*) into amount from public.guardian_phone_push_queue where notification_id=nid;
 if amount<>1 then raise exception 'enqueue failed %',amount; end if;
 select * into d from public.claim_guardian_phone_push();
 if d.silent is distinct from true or d.body='test private body' then raise exception 'privacy or mute failed'; end if;
 select count(*) into amount from public.claim_guardian_phone_push();
 if amount<>0 then raise exception 'duplicate claim'; end if;
 update public.guardian_phone_push_queue set status='pending',due_at=now() where notification_id=nid;
 perform public.save_guardian_phone_push_settings('{"attendance":true,"learning":true,"messages":false,"sound":true,"details":true}'::jsonb);
 select count(*) into amount from public.claim_guardian_phone_push();
 if amount<>0 then raise exception 'category filter failed'; end if;
 if exists(select 1 from public.guardian_phone_push_queue where notification_id=nid and status<>'cancelled') then raise exception 'cancel failed'; end if;
 if has_table_privilege('authenticated','public.guardian_phone_push_config','select') or has_function_privilege('authenticated','public.claim_guardian_phone_push()','execute') then raise exception 'private access exposed'; end if;
end $$;
rollback;
