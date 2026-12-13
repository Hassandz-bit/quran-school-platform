-- Synthetic school A / B only. Run in the disposable test container.
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'qos97_root');
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'qos97_worker');
-- net.http_post and cron.schedule are inert in this isolated test cluster.
select vault.create_secret('https://synthetic00000000000.supabase.co/functions/v1/school-recovery','qos97_url');
select set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000001',false);
insert into public.platform_owners(user_id) values('60000000-0000-4000-8000-000000000010');
do $$
declare
 s uuid:='10000000-0000-4000-8000-000000000001';b uuid:='20000000-0000-4000-8000-000000000001';
 a uuid:='60000000-0000-4000-8000-000000000001';student uuid:='50000000-0000-4000-8000-000000000001';
 doc uuid; cls uuid:=gen_random_uuid(); teach uuid:=gen_random_uuid();sheet uuid:=gen_random_uuid();p text;
begin
 insert into public.classes(id,school_id,branch_id,name,code,created_by) values(cls,s,b,'التجربة','TEST97',a);
 insert into public.teachers(id,school_id,branch_id,profile_id,first_name,last_name,gender,status,created_by)
 values(teach,s,b,'60000000-0000-4000-8000-000000000003','QA','Teacher','male','active',a);
 insert into public.class_teachers(school_id,branch_id,class_id,teacher_id,status) values(s,b,cls,teach,'active');
 insert into public.class_categories(school_id,branch_id,name,created_by) values(s,b,'اختبار الاسترجاع',a);
 p:=s||'/'||student||'/profile-'||gen_random_uuid()||'.png';
 insert into storage.objects(bucket_id,name) values('student-photos',p);
 update public.students set class_id=cls,photo_path=p where id=student;
 p:=s||'/'||gen_random_uuid()||'.png';
 insert into storage.objects(bucket_id,name) values('school-logos',p);
 update public.schools set logo_path=p where id=s;
 doc:=public.create_document_slot(s,'student',student,'birth_certificate',null,'Synthetic');
 p:=s||'/student/'||student||'/'||doc||'/document-'||gen_random_uuid()||'.pdf';
 insert into storage.objects(bucket_id,name) values('school-documents',p);
 perform public.finalize_document_upload(doc,p,'synthetic.pdf','application/pdf',1024,current_date,null,'Synthetic');
 insert into excellence_private.paper_followup_sheets(id,school_id,branch_id,class_id,teacher_id,session_date,class_name,teacher_name,roster,page_number,page_total,issued_by,scan_digest,committed_at,committed_by)
 values(sheet,s,b,cls,teach,current_date,'test','QA',jsonb_build_array(jsonb_build_object('id',student)),1,1,a,repeat('a',64),now(),a);
 insert into storage.objects(bucket_id,name) values('paper-followup-archive',s||'/'||sheet||'/'||repeat('a',64));
 perform set_config('request.jwt.claim.sub','60000000-0000-4000-8000-000000000003',true);
 perform public.save_attendance_batch(gen_random_uuid(),s,b,cls,current_date,jsonb_build_array(jsonb_build_object('student_id',student,'status','present','expected_updated_at',null)));
end $$;
