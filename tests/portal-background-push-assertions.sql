-- Run only on isolated quranos-notification-test with repository synthetic fixtures.
-- No dispatch, no actual browser endpoint; all writes roll back.
begin;
do $qa$
declare
 sc constant uuid:='10000000-0000-4000-8000-000000000001';
 adm constant uuid:='60000000-0000-4000-8000-000000000001';
 tch constant uuid:='60000000-0000-4000-8000-000000000003';
 grd constant uuid:='60000000-0000-4000-8000-000000000006';
 ep text:='https://fcm.googleapis.com/fcm/send/synthetic-portal-qa-'||gen_random_uuid();
 sub_id uuid; nid uuid; delivery uuid; got int; muted boolean; dest text; private_body text; denied boolean:=false; removed boolean; still_owned boolean;
begin
 if (select count(*) from public.profiles where id in (adm,tch,grd))<>3 or exists(select 1 from public.guardian_phone_push_queue where status in ('pending','processing')) then raise exception 'QA fixture missing or queue not empty'; end if;
 insert into public.student_guardians(id,school_id,student_id,guardian_profile_id,relationship_type,is_primary,status,created_by,activated_at)
 values(gen_random_uuid(),sc,'50000000-0000-4000-8000-000000000001',grd,'father',false,'active',adm,now()) on conflict do nothing;
 perform set_config('request.jwt.claim.sub',adm::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',adm,'role','authenticated')::text,true);
 if not public.register_my_portal_push_subscription('staff',ep,repeat('a',87),repeat('b',22),'synthetic QA') then raise exception 'QA register staff';end if;
 select id into sub_id from public.guardian_push_subscriptions where endpoint=ep;
 if not public.save_my_portal_push_sound('staff',ep,false) then raise exception 'QA staff mute';end if;
 nid:=gen_random_uuid();
 insert into public.app_notifications(id,school_id,recipient_profile_id,category,event_type,title,body,target_path,source_type,source_id,recipient_audiences)
 values(nid,sc,adm,'system','qa_portal','Synthetic title','Synthetic confidential content','/notifications','qa_portal',gen_random_uuid(),array['staff']);
 select id into delivery from public.guardian_phone_push_queue where notification_id=nid and subscription_id=sub_id;
 select count(*),bool_and(d.silent),max(d.url),max(d.body) into got,muted,dest,private_body from public.claim_guardian_phone_push() d where d.delivery_id=delivery;
 if got<>1 or muted is distinct from true or dest<>'/notifications' or private_body='Synthetic confidential content' then raise exception 'QA staff privacy/mute/route'; end if;
 update public.guardian_phone_push_queue set status='sent' where id=delivery;
 nid:=gen_random_uuid();
 insert into public.app_notifications(id,school_id,recipient_profile_id,category,event_type,title,body,source_type,source_id,recipient_audiences)
 values(nid,sc,adm,'system','qa_portal','Synthetic title','Synthetic body','qa_portal',gen_random_uuid(),array['staff']);
 select id into delivery from public.guardian_phone_push_queue where notification_id=nid and subscription_id=sub_id;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 if not public.register_my_portal_push_subscription('teacher',ep,repeat('c',87),repeat('d',22),'synthetic QA') then raise exception 'QA teacher register';end if;
 if (public.get_my_portal_push_device(ep)->'contexts')<>'["teacher"]'::jsonb then raise exception 'QA shared device ownership isolation';end if;
 select count(*) into got from public.claim_guardian_phone_push() d where d.delivery_id=delivery;
 if got<>0 or (select status from public.guardian_phone_push_queue where id=delivery)<>'cancelled' then raise exception 'QA previous account queue leaked';end if;
 nid:=gen_random_uuid();
 insert into public.app_notifications(id,school_id,recipient_profile_id,category,event_type,title,body,source_type,source_id,recipient_audiences)
 values(nid,sc,tch,'teachers','qa_portal','Synthetic title','Synthetic body','qa_portal',gen_random_uuid(),array['teacher']);
 select id into delivery from public.guardian_phone_push_queue where notification_id=nid and subscription_id=sub_id;
 select count(*),max(d.url) into got,dest from public.claim_guardian_phone_push() d where d.delivery_id=delivery;
 if got<>1 or dest<>'/notifications' then raise exception 'QA teacher delivery'; end if;
 update public.guardian_phone_push_queue set status='sent' where id=delivery;
 perform set_config('request.jwt.claim.sub',grd::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',grd,'role','authenticated')::text,true);
 begin perform public.register_my_portal_push_subscription('staff',ep,repeat('a',87),repeat('b',22),'synthetic QA'); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'QA guardian received staff permission';end if;
 if not public.register_my_guardian_push_subscription(ep,repeat('e',87),repeat('f',22),'synthetic QA') then raise exception 'QA guardian register';end if;
 if (public.get_my_portal_push_device(ep)->'contexts')<>'["guardian"]'::jsonb or not public.has_my_guardian_push_subscription(ep) then raise exception 'QA guardian compatibility';end if;
 perform public.save_guardian_phone_push_settings('{"attendance":true,"learning":true,"messages":true,"sound":false,"details":false}'::jsonb);
 nid:=gen_random_uuid();
 insert into public.app_notifications(id,school_id,recipient_profile_id,category,event_type,title,body,target_path,source_type,source_id,recipient_audiences)
 values(nid,sc,grd,'guardians','qa_portal','Synthetic guardian title','Synthetic guardian private body','/parent/notifications','qa_portal',gen_random_uuid(),array['guardian']);
 select id into delivery from public.guardian_phone_push_queue where notification_id=nid and subscription_id=sub_id;
 select count(*),bool_and(d.silent),max(d.url),max(d.body) into got,muted,dest,private_body from public.claim_guardian_phone_push() d where d.delivery_id=delivery;
 if got<>1 or muted is distinct from true or dest<>'/parent/notifications' or private_body='Synthetic guardian private body' then raise exception 'QA guardian delivery regression';end if;
 -- Separate statements so STABLE read RPC observes the completed deletion.
 removed:=public.remove_my_portal_push_context('guardian',ep);
 still_owned:=public.has_my_guardian_push_subscription(ep);
 if removed is distinct from true or still_owned is distinct from false then raise exception 'QA opt out: removed %, owned %',removed,still_owned;end if;
 if has_table_privilege('authenticated','public.guardian_push_subscriptions','select') or has_function_privilege('authenticated','public.claim_guardian_phone_push()','execute') then raise exception 'QA private access exposed';end if;
end $qa$;
rollback;
select 'Synthetic staff, teacher, guardian, account transfer, role denial, privacy, mute, route, and opt-out checks passed; rolled back' as result;

-- Multi-role opt-out must retain another opted-in context and cancel its own queued alert.
begin;
do $qa$
declare
 sc constant uuid:='10000000-0000-4000-8000-000000000001';
 adm constant uuid:='60000000-0000-4000-8000-000000000001';
 tch constant uuid:='60000000-0000-4000-8000-000000000003';
 ep text:='https://fcm.googleapis.com/fcm/send/synthetic-multi-role-'||gen_random_uuid();
 sid uuid; nid uuid; jid uuid; removed boolean; owned boolean; contexts jsonb;
begin
 insert into public.student_guardians(id,school_id,student_id,guardian_profile_id,relationship_type,is_primary,status,created_by,activated_at)
 values(gen_random_uuid(),sc,'50000000-0000-4000-8000-000000000001',tch,'father',false,'active',adm,now()) on conflict do nothing;
 perform set_config('request.jwt.claim.sub',tch::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tch,'role','authenticated')::text,true);
 perform public.register_my_portal_push_subscription('teacher',ep,repeat('a',87),repeat('b',22),'synthetic QA');
 perform public.register_my_guardian_push_subscription(ep,repeat('a',87),repeat('b',22),'synthetic QA');
 contexts:=public.get_my_portal_push_device(ep)->'contexts';
 if not (contexts @> '["guardian","teacher"]'::jsonb) then raise exception 'QA dual role registration';end if;
 select id into sid from public.guardian_push_subscriptions where endpoint=ep;
 nid:=gen_random_uuid();
 insert into public.app_notifications(id,school_id,recipient_profile_id,category,event_type,title,body,source_type,source_id,recipient_audiences)
 values(nid,sc,tch,'guardians','qa_multi','Synthetic title','Synthetic body','qa_multi',gen_random_uuid(),array['guardian']);
 select id into jid from public.guardian_phone_push_queue where notification_id=nid and subscription_id=sid and queued_contexts=array['guardian'];
 if jid is null then raise exception 'QA guardian queue missing';end if;
 removed:=public.remove_my_portal_push_context('guardian',ep);
 owned:=public.has_my_guardian_push_subscription(ep);
 contexts:=public.get_my_portal_push_device(ep)->'contexts';
 if removed or owned or contexts<>'["teacher"]'::jsonb or (select status from public.guardian_phone_push_queue where id=jid)<>'cancelled' then raise exception 'QA independent role opt-out';end if;
 perform public.register_my_guardian_push_subscription(ep,repeat('a',87),repeat('b',22),'synthetic QA');
 if (select status from public.guardian_phone_push_queue where id=jid)<>'cancelled' then raise exception 'QA replay after opt-in';end if;
end $qa$;
rollback;
select 'Independent dual-role opt-out and cancelled-queue non-replay passed; rolled back' as result;
