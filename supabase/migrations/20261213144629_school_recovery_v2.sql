-- #97. The Edge endpoint is the only caller. No client SQL access to contents or keys.
begin;
set local lock_timeout='5s';
create schema recovery_private;
revoke all on schema recovery_private from public,anon,authenticated;
create table recovery_private.settings(
 school_id uuid primary key references public.schools(id),
 daily boolean not null default false, changed_by uuid references public.profiles(id),
 changed_at timestamptz not null default now()
);
create table recovery_private.requests(
 snapshot uuid primary key references public.school_backup_snapshots(id),
 requested_by uuid not null references public.profiles(id),
 requested_at timestamptz not null default now(),
 plan_hash text not null, state text not null check (state in ('pending','running','done','failed')),
 safety uuid references public.school_backup_snapshots(id), approved_by uuid references public.profiles(id)
);
alter table recovery_private.settings enable row level security;
alter table recovery_private.requests enable row level security;
revoke all on recovery_private.settings,recovery_private.requests from public,anon,authenticated;
create unique index recovery97_one_active on public.school_backup_snapshots(school_id)
 where format_version=2 and status='generating';
create unique index recovery97_daily on public.school_backup_snapshots(school_id,((created_at at time zone 'UTC')::date))
 where format_version=2 and backup_kind='scheduled' and status in ('ready','generating');
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('school-recovery-v2','school-recovery-v2',false,52428800,array['application/octet-stream']);

-- The root and Cron credential never leave Vault. Only snapshot-specific derived keys are returned.
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'qos97_root');
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'qos97_worker');
-- Bind Cron only where this project's verified Edge origin is already configured.
-- A database replay in an isolated project must never contact production.
select vault.create_secret('https://dexquxtymmoyfzehjicf.supabase.co/functions/v1/school-recovery','qos97_url')
where exists(select 1 from vault.decrypted_secrets where name='guardian_phone_push_url'
 and decrypted_secret like 'https://dexquxtymmoyfzehjicf.supabase.co/functions/v1/%');
create function recovery_private.is_admin(s uuid,a uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.school_memberships m
 join public.schools school on school.id=m.school_id and school.status='active'
 join public.profiles p on p.id=m.profile_id and p.status='active'
 join public.membership_roles mr on mr.school_id=m.school_id and mr.membership_id=m.id and mr.branch_id is null
 join public.roles r on r.id=mr.role_id and r.school_id=m.school_id and r.status='active' and r.code='school_admin'
 where m.profile_id=a and m.school_id=s and m.status='active')
$$;

-- Fixed projections, never SELECT * from a school table. A new column is excluded until reviewed.
create function recovery_private.spec() returns table(position_no int, rel text, fields text)
language sql immutable set search_path='' as $$
 values
 (1,'public.schools','id,name,slug,status,default_locale,timezone,created_at,updated_at,currency_code,contact_phone,contact_email,address,website_url,logo_path'),
 (2,'public.branches','id,school_id,name,code,status,is_main,created_at,updated_at'),
 (3,'public.school_memberships','id,school_id,profile_id,status,joined_at,created_at,updated_at'),
 (4,'public.roles','id,school_id,code,name_ar,description,is_system,status,created_at,updated_at'),
 (5,'public.role_permissions','id,school_id,role_id,permission_id,created_at,updated_at'),
 (6,'public.membership_roles','id,school_id,membership_id,role_id,branch_id,created_at,updated_at'),
 (7,'public.class_categories','id,school_id,branch_id,name,created_by,created_at'),
 (8,'public.duwams','id,school_id,branch_id,name,study_days,start_time,end_time,status,created_by,created_at,updated_at,category_id'),
 (9,'public.classes','id,school_id,branch_id,name,code,schedule_label,status,created_by,created_at,updated_at,study_days,start_time,end_time,duwam_id'),
 (10,'public.teachers','id,school_id,branch_id,profile_id,first_name,last_name,gender,phone,email,specialization,qualification,hire_date,status,notes,created_by,created_at,updated_at'),
 (11,'public.class_teachers','id,school_id,branch_id,class_id,teacher_id,assignment_role,status,assigned_at,created_by,created_at,updated_at'),
 (12,'public.students','id,school_id,branch_id,class_id,first_name,last_name,birth_date,gender,national_id,phone,email,address,previous_school,education_level,guardian_name,guardian_relation,guardian_phone,guardian_email,guardian_job,start_date,status,birth_certificate_provided,photos_provided,medical_report_provided,previous_certificate_provided,created_by,created_at,updated_at,education_year,photo_path,paper_submission_id'),
 (13,'public.student_guardians','id,school_id,student_id,guardian_profile_id,relationship_type,is_primary,status,created_by,created_at,activated_at,revoked_by,revoked_at,revocation_reason,updated_at,guardian_name_override,guardian_phone_override,guardian_phone_override_set'),
 (14,'public.staff_positions','id,school_id,membership_id,branch_id,job_code,custom_job_title,status,created_by,created_at,updated_at'),
 (15,'public.employees','id,school_id,branch_id,linked_profile_id,linked_teacher_id,employee_number,full_name,job_code,custom_job_title,phone,hire_date,status,notes,created_by,created_at,updated_at'),
 (16,'public.employee_work_schedules','id,school_id,branch_id,employee_id,weekday,start_time,end_time,unit_kind,units,schedule_label,active,created_by,created_at,updated_at'),
 (17,'public.fee_plans','id,school_id,branch_id,name,code,billing_cycle,amount,currency,due_day,status,description,created_by,created_at,updated_at'),
 (18,'public.treasury_accounts','id,school_id,branch_id,account_type,name,code,account_reference,currency,status,created_by,created_at,updated_at'),
 (19,'public.financial_periods','id,school_id,period_month,status,created_by,created_at,closing_started_by,closing_started_at,closed_by,closed_at,reopened_by,reopened_at,reopen_reason'),
 (20,'public.student_charges','id,school_id,branch_id,student_id,fee_plan_id,charge_type,period_start,period_end,description,original_amount,discount_amount,net_amount,due_date,status,created_by,created_at,updated_at,discount_value_type,discount_value,discount_reason,generation_source,billing_cycle_snapshot,fee_plan_name_snapshot'),
 (21,'public.student_discounts','id,school_id,branch_id,student_id,discount_type,value_type,value,reason,start_date,end_date,status,created_by,created_at,updated_at,auto_apply_recurring'),
 (22,'public.payments','id,school_id,branch_id,student_id,charge_id,amount,payment_method,payment_date,reference_number,notes,status,received_by,created_at,updated_at,treasury_account_id'),
 (23,'public.expenses','id,school_id,branch_id,category,description,amount,expense_date,payment_method,reference_number,notes,status,created_by,created_at,updated_at,treasury_account_id'),
 (24,'public.other_income','id,school_id,branch_id,treasury_account_id,category,source_description,amount,income_date,payment_method,reference_number,notes,status,created_by,reversed_by,reversed_at,reversal_reason,created_at,updated_at'),
 (25,'public.treasury_transfers','id,school_id,from_account_id,to_account_id,amount,transfer_date,reference_number,notes,status,created_by,reversed_by,reversed_at,reversal_reason,created_at'),
 (26,'public.treasury_movements','id,school_id,account_id,direction,movement_type,amount,movement_date,source_type,source_id,transfer_id,reference_number,notes,status,actor_profile_id,reversed_by,reversed_at,reversal_reason,created_at'),
 (27,'public.treasury_audit_events','id,school_id,entity_type,entity_id,operation,old_values,new_values,actor_profile_id,changed_at'),
 (28,'public.treasury_account_reconciliations','id,school_id,period_id,account_id,system_balance,actual_balance,difference,evidence_type,evidence_reference,notes,reconciled_by,reconciled_at,evidence_date'),
 (29,'public.financial_period_events','id,school_id,period_id,action,from_status,to_status,reason,actor_profile_id,created_at'),
 (30,'public.official_receipt_counters','school_id,last_sequence,updated_at'),
 (31,'public.official_receipts','id,school_id,branch_id,student_id,receipt_type,sequence_number,receipt_number,payment_id,charge_id,enrollment_start_date,school_name,branch_name,student_name,guardian_name,issuer_name,charge_type,description,amount,currency,payment_method,payment_date,payment_reference,receipt_status,issued_by,issued_at,reversed_at'),
 (32,'public.attendance_sessions','id,school_id,branch_id,class_id,session_date,created_by,created_at,updated_at'),
 (33,'public.attendance_records','id,school_id,branch_id,class_id,session_id,student_id,status,arrival_time,note,recorded_by,last_modified_by,created_at,updated_at'),
 (34,'public.attendance_record_history','id,attendance_record_id,school_id,branch_id,class_id,session_id,student_id,operation,old_status,new_status,old_arrival_time,new_arrival_time,old_note,new_note,changed_by,changed_at'),
 (35,'public.memorization_records','id,school_id,branch_id,class_id,student_id,teacher_id,record_date,session_type,surah_number,ayah_start,ayah_end,rating,errors_count,notes,next_assignment,recorded_by,last_modified_by,created_at,updated_at,recitation_result,recitation_accuracy,focus_words'),
 (36,'public.memorization_record_history','id,memorization_record_id,school_id,branch_id,class_id,student_id,teacher_id,operation,old_values,new_values,changed_by,changed_at'),
 (37,'public.memorization_follow_up_notes','id,school_id,branch_id,class_id,student_id,teacher_id,source_record_id,category,priority,status,surah_number,ayah_start,ayah_end,note_text,observed_on,created_by,last_modified_by,resolved_by,resolved_at,created_at,updated_at'),
 (38,'public.memorization_follow_up_note_history','id,follow_up_note_id,school_id,branch_id,class_id,student_id,teacher_id,operation,old_values,new_values,changed_by,changed_at'),
 (39,'public.learning_follow_up_targets','id,school_id,branch_id,class_id,student_id,teacher_id,target_kind,surah_number,ayah_start,ayah_end,assigned_on,due_on,status,notes,created_by,created_at,updated_at'),
 (40,'public.school_track_results','id,school_id,branch_id,class_id,student_id,subject,assessment_title,assessment_type,academic_year,term,assessment_date,score,max_score,notes,created_by,updated_by,created_at,updated_at'),
 (41,'public.school_track_result_history','id,school_id,branch_id,class_id,result_id,operation,old_values,new_values,changed_by,changed_at'),
 (42,'public.school_term_averages','id,school_id,branch_id,class_id,student_id,academic_year,term,average,notes,created_by,updated_by,created_at,updated_at'),
 (43,'public.staff_closure_days','id,school_id,branch_id,closure_date,reason,created_by,created_at'),
 (44,'public.staff_leave_periods','id,school_id,branch_id,payee_kind,teacher_id,employee_id,start_date,end_date,leave_type,status,note,created_by,created_at,updated_at,pay_treatment,paid_percentage,policy_set_by,policy_set_at'),
 (45,'public.staff_attendance_records','id,school_id,branch_id,payee_kind,teacher_id,employee_id,attendance_date,unit_kind,units,status,session_label,note,recorded_by,created_at,updated_at'),
 (46,'public.staff_attendance_history','id,school_id,branch_id,attendance_record_id,operation,old_values,new_values,changed_by,changed_at'),
 (47,'public.payroll_compensation_profiles','id,school_id,branch_id,payee_kind,teacher_id,membership_id,base_amount,currency,effective_from,effective_to,status,notes,created_by,created_at,updated_at,employee_id,pay_unit,expected_units_per_week'),
 (48,'public.payroll_periods','id,school_id,branch_id,period_month,status,notes,created_by,approved_by,approved_at,closed_by,closed_at,cancelled_by,cancelled_at,created_at,updated_at'),
 (49,'public.payroll_entries','id,school_id,branch_id,period_id,compensation_profile_id,payee_kind,teacher_id,membership_id,payee_name_snapshot,payee_role_snapshot,base_amount,additions,deductions,advances,net_amount,status,created_by,created_at,updated_at,employee_id,pay_unit_snapshot,unit_rate_snapshot,units_count_snapshot,scheduled_units_snapshot,paid_leave_units_snapshot,unpaid_leave_units_snapshot,leave_deduction_amount_snapshot'),
 (50,'public.payroll_payments','id,school_id,branch_id,payroll_entry_id,amount,payment_method,payment_date,reference_number,notes,status,paid_by,reversed_by,reversed_at,reversal_reason,created_at,updated_at,treasury_account_id'),
 (51,'public.payroll_audit_events','id,school_id,entity_type,entity_id,operation,old_values,new_values,actor_profile_id,changed_at'),
 (52,'public.registration_leads','id,school_id,branch_id,prospect_first_name,prospect_last_name,birth_date,gender,guardian_name,guardian_phone,guardian_email,source,status,next_follow_up_at,notes,created_by,updated_by,created_at,updated_at,waitlisted_at,waitlist_priority,waitlist_reason,desired_level,education_level,previous_memorization_outcome'),
 (53,'public.registration_lead_events','id,school_id,branch_id,lead_id,event_type,previous_status,new_status,actor_id,created_at'),
 (54,'public.document_records','id,school_id,branch_id,subject_type,student_id,registration_lead_id,category,custom_label,status,object_path,original_file_name,mime_type,size_bytes,issued_on,expires_on,notes,created_by,updated_by,verified_by,verified_at,created_at,updated_at'),
 (55,'public.document_events','id,document_id,school_id,branch_id,event_type,previous_status,new_status,actor_id,created_at'),
 (56,'public.guardian_access_events','id,school_id,student_id,student_guardian_id,guardian_profile_id,event_type,actor_profile_id,reason_code,occurred_at'),
 (57,'public.notification_campaigns','id,school_id,sender_profile_id,category,title,body,target_path,targeting_summary,recipient_count,created_at'),
 (58,'public.app_notifications','id,school_id,recipient_profile_id,sender_profile_id,student_id,category,event_type,title,body,target_path,source_type,source_id,created_at,read_at,recipient_audiences,sender_audiences'),
 (59,'excellence_private.races','id,school_id,organizer_id,organizer_role,title,kind,scope,class_id,category_id,starts_on,ends_on,target_surah,target_ayah_start,target_ayah_end,goal,winner_count,participation,status,created_at'),
 (60,'excellence_private.participants','race_id,student_id,class_id,student_name,class_name,quality,completion,evidence,judged_by,judged_at,final_score,final_rank'),
 (61,'excellence_private.certificates','id,race_id,student_id,award_kind,competition_kind,student_name,race_title,school_name,awarded_rank,issued_at,issued_by'),
 (62,'excellence_private.events','id,race_id,actor_id,event_type,details,created_at'),
 (63,'excellence_private.badge_cycles','id,school_id,scope_kind,scope_id,kind,period_kind,starts_on,ends_on,surah,approved_by,approved_at,rules_version'),
 (64,'excellence_private.badge_awards','id,cycle_id,student_id,student_name,class_id,class_name,score,rank,evidence_ids,certificate'),
 (65,'excellence_private.conduct_assessments','id,school_id,class_id,student_id,assessed_on,rating,evidence,assessed_by,updated_at'),
 (66,'excellence_private.conduct_assessment_audit','id,assessment_id,actor_id,old_value,new_value,changed_at'),
 (67,'excellence_private.paper_followup_sheets','id,school_id,branch_id,class_id,teacher_id,session_date,class_name,teacher_name,program,roster,page_number,page_total,issued_by,issued_at,committed_by,committed_at,scan_digest,reviewed_rows,result'),
 (68,'academic_private.substitutions','id,school_id,branch_id,class_id,absent_teacher_id,substitute_profile_id,absence_record_id,session_date,starts_at,ends_at,allow_attendance,allow_memorization,reason,approved_by,created_at,revoked_at,revoked_by,revocation_reason'),
 (69,'academic_private.delegated_write_audit','id,school_id,branch_id,class_id,actor_id,session_date,action,entity_table,entity_id,operation,substitution_id,paper_sheet_id,occurred_at'),
 (70,'academic_lifecycle_private.deletion_audit','id,school_id,branch_id,entity_kind,entity_id,actor_id,reason,deleted_at'),
 (71,'public.profiles','id,full_name,locale,status'),
 (72,'public.permissions','id,code,module,name_ar,description,created_at,updated_at')
$$;

-- Source identifiers and versions are captured in the same MVCC snapshot as the rows.
create function recovery_private.objects(s uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with refs(bucket,path) as (
  select 'school-logos',logo_path from public.schools where id=s and logo_path is not null
  union select 'student-photos',photo_path from public.students where school_id=s and photo_path is not null
  union select 'school-documents',object_path from public.document_records where school_id=s and object_path is not null
  union select 'paper-followup-archive',o.name from excellence_private.paper_followup_sheets p
    join storage.objects o on o.bucket_id='paper-followup-archive' and o.name=s::text||'/'||p.id::text||'/'||p.scan_digest
    where p.school_id=s and p.committed_at is not null
 )
 select coalesce(jsonb_agg(jsonb_build_object('bucket',r.bucket,'path',r.path,'id',o.id,
   'version',to_jsonb(o)->>'version','updated',to_jsonb(o)->>'updated_at',
   'size',to_jsonb(o)->'metadata'->>'size','etag',to_jsonb(o)->'metadata'->>'eTag')
 order by r.bucket,r.path),'[]'::jsonb)
 from refs r left join storage.objects o on o.name=r.path and o.bucket_id=r.bucket
$$;

create function recovery_private.capture(s uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare spec record; rows_json jsonb; payload jsonb:='{}'; predicate text; pk text;
begin
 for spec in select * from recovery_private.spec() order by position_no loop
  predicate:=case spec.rel
   when 'public.schools' then 'id=$1'
   when 'public.profiles' then 'id in (select profile_id from public.school_memberships where school_id=$1 union select guardian_profile_id from public.student_guardians where school_id=$1 union select profile_id from public.teachers where school_id=$1 union select linked_profile_id from public.employees where school_id=$1)'
   when 'public.permissions' then 'id in (select permission_id from public.role_permissions where school_id=$1)'
   when 'excellence_private.badge_awards' then 'cycle_id in (select id from excellence_private.badge_cycles where school_id=$1)'
   when 'excellence_private.conduct_assessment_audit' then 'assessment_id in (select id from excellence_private.conduct_assessments where school_id=$1)'
   when 'excellence_private.participants' then 'race_id in (select id from excellence_private.races where school_id=$1)'
   when 'excellence_private.events' then 'race_id in (select id from excellence_private.races where school_id=$1)'
   when 'excellence_private.certificates' then 'race_id in (select id from excellence_private.races where school_id=$1)'
   else 'school_id=$1' end;
  pk:=case spec.rel when 'public.official_receipt_counters' then 'school_id'
    when 'excellence_private.participants' then 'race_id,student_id' else 'id' end;
  execute format('select coalesce(jsonb_agg(to_jsonb(x)),''[]'') from (select %s from %s where %s order by %s) x',
    spec.fields,spec.rel,predicate,pk) into rows_json using s;
  payload:=jsonb_set(payload,array[spec.rel],rows_json);
 end loop;
 return jsonb_build_object('schoolId',s,'tables',payload,'objects',recovery_private.objects(s));
end $$;

create function recovery_private.snapshot_key(s uuid,i uuid) returns text
language sql stable security definer set search_path='' as $$
 select encode(sha256(convert_to(decrypted_secret||':'||s::text||':'||i::text,'UTF8')),'hex')
 from vault.decrypted_secrets where name='qos97_root'
$$;

-- A digest pins the native Postgres JSON text, including exact numeric values.
create table recovery_private.catalog(
 snapshot uuid primary key references public.school_backup_snapshots(id),
 source_hash text not null, tables_hash text not null, inventory_hash text not null, backend text not null,
 unique(snapshot,source_hash)
);
alter table recovery_private.catalog enable row level security;
revoke all on recovery_private.catalog from public,anon,authenticated;
create function recovery_private.digest(v text) returns text language sql immutable set search_path='' as $$
 select encode(sha256(convert_to(v,'UTF8')),'hex')
$$;

-- Missing rows only. Never grant privileges, replay notifications, reopen financial
-- periods, resurrect deleted identities, override a trigger or overwrite a newer row.
create function recovery_private.fill_gaps(s uuid, src jsonb, safety_hash text) returns integer
language plpgsql security definer set search_path='' as $$
declare item record; cols text; added int:=0; n int; live jsonb; prior jsonb;
begin
 perform set_config('lock_timeout','1500ms',true);
 for item in select * from recovery_private.spec() order by rel loop
  execute format('lock table %s in share row exclusive mode',item.rel);
 end loop;
 live:=recovery_private.capture(s);
 prior:=live->'tables';
 if recovery_private.digest((live->'tables')::text)<>safety_hash then raise exception 'recovery_stale';end if;
 for item in select * from recovery_private.spec() order by position_no loop
  if item.rel not like 'public.%' or item.rel in (
   'public.schools','public.profiles','public.permissions','public.roles','public.membership_roles','public.role_permissions',
   'public.school_memberships','public.student_guardians','public.app_notifications','public.notification_campaigns',
   'public.official_receipt_counters','public.financial_periods') then continue;end if;
  select string_agg(format('%I',a.attname),',' order by a.attnum) into cols
   from pg_attribute a where a.attrelid=item.rel::regclass and a.attnum>0 and not a.attisdropped
   and a.attgenerated='' and a.attidentity='' and a.attname=any(string_to_array(item.fields,','));
  execute format('insert into %s (%s) select %s from jsonb_populate_recordset(null::%s,$1) x
    where x.school_id=$2 and not exists (select 1 from %s cur where cur.id=x.id and cur.school_id=$2)',
    item.rel,cols,cols,item.rel,item.rel) using src->item.rel,s;
  get diagnostics n=row_count;
  added:=added+n;
 end loop;
 -- Any rejected FK, trigger, tenant discrepancy or unfillable row rolls back the whole insert batch.
 live:=recovery_private.capture(s);
 for item in select * from recovery_private.spec() loop
  if exists(
   with expected as (
    select value from jsonb_array_elements(prior->item.rel)
    union select value from jsonb_array_elements(src->item.rel)
   ), actual as (select value from jsonb_array_elements(live->'tables'->item.rel))
   (select value from expected except select value from actual)
   union all (select value from actual except select value from expected)
  ) then raise exception 'recovery_unresolved';end if;
 end loop;
 return added;
end $$;

-- No browser may supply the actor. The Edge function verifies the session
-- with Auth before calling this service-only dispatcher.
create function public.school_recovery_v2(cmd text, s uuid, a uuid, i uuid, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 x public.school_backup_snapshots%rowtype; q recovery_private.requests%rowtype;
 kind text; src jsonb; content text; target uuid; event text; actor_ok boolean;
 count_added int; out_data jsonb; owner_ok boolean;
begin
 actor_ok:=coalesce(recovery_private.is_admin(s,a),false);
 owner_ok:=exists(select 1 from public.platform_owners po join public.profiles p on p.id=po.user_id where po.user_id=a and p.status='active');
 if cmd='queue' then
  if not owner_ok then raise exception using errcode='42501',message='recovery_denied';end if;
  return jsonb_build_object('requests',coalesce((select jsonb_agg(jsonb_build_object('school',b.school_id,
    'snapshot',b.id,'name',sc.name,'created',b.created_at,'requested',rq.requested_at,'actor',p.full_name)
    order by rq.requested_at) from recovery_private.requests rq join public.school_backup_snapshots b on b.id=rq.snapshot
    join public.schools sc on sc.id=b.school_id join public.profiles p on p.id=rq.requested_by
    where rq.state='pending' and rq.requested_by<>a and rq.requested_at>=now()-interval '24 hours'
      and b.status='ready' and b.expires_at>now() and recovery_private.is_admin(b.school_id,rq.requested_by)),'[]'::jsonb));
 elsif cmd='tick' then
  if not exists(select 1 from vault.decrypted_secrets where name='qos97_worker' and decrypted_secret=args->>'credential')
   then raise exception using errcode='42501',message='recovery_denied';end if;
  with stalled as (
   update public.school_backup_snapshots set status='failed',failure_code='worker_timeout',expires_at=now()
    where format_version=2 and status='generating' and created_at<now()-interval '15 minutes' returning id,school_id
  ) insert into public.school_backup_events(school_id,snapshot_id,event_type) select school_id,id,'generation_failed' from stalled;
  update recovery_private.requests set state='failed'
   where state='running' and exists (select 1 from public.school_backup_snapshots z where z.id=safety and z.created_at<now()-interval '30 minutes');
  select st.school_id into target from recovery_private.settings st join public.schools sc on sc.id=st.school_id
   where st.daily and sc.status='active' and recovery_private.is_admin(st.school_id,st.changed_by)
    and not exists(select 1 from public.school_backup_snapshots b where b.school_id=st.school_id and b.format_version=2
     and (b.status='generating' or (b.backup_kind='scheduled' and
      ((b.status='ready' and b.created_at>=date_trunc('day',now(),'UTC')) or b.created_at>now()-interval '1 hour'))))
   order by st.changed_at,st.school_id limit 1;
  return jsonb_build_object('due',target,'purge',coalesce((select jsonb_agg(to_jsonb(z)) from
   (select b.id,b.school_id,c.backend from public.school_backup_snapshots b join recovery_private.catalog c on c.snapshot=b.id
   where b.format_version=2 and b.status in ('ready','failed') and b.expires_at<=now()
   and not exists(select 1 from recovery_private.requests rq where rq.snapshot=b.id and rq.state='running')
   order by b.expires_at limit 5) z),'[]'::jsonb));
 elsif cmd='expired' then
  update public.school_backup_snapshots set status='expired' where id=i and school_id=s and format_version=2
   and status in ('ready','failed') and expires_at<=now();
  if found then insert into public.school_backup_events(school_id,snapshot_id,event_type) values(s,i,'expired');end if;
  return '{}'::jsonb;
 elsif cmd='settings' then
  if not actor_ok then raise exception using errcode='42501',message='recovery_denied';end if;
  if jsonb_typeof(args->'daily')='boolean' then
   if args->>'daily'='true' and not exists(select 1 from vault.decrypted_secrets where name='qos97_url'
    and decrypted_secret ~ '^https://[a-z0-9]{20}\.supabase\.co/functions/v1/school-recovery$') then raise exception 'recovery_configuration';end if;
   insert into recovery_private.settings(school_id,daily,changed_by) values(s,(args->>'daily')::boolean,a)
   on conflict(school_id) do update set daily=excluded.daily,changed_by=a,changed_at=now();
   insert into public.school_backup_events(school_id,actor_profile_id,event_type,details)
    values(s,a,'requested',jsonb_build_object('daily',args->'daily'));
  end if;
  return jsonb_build_object('daily',coalesce((select daily from recovery_private.settings where school_id=s),false));
 elsif cmd='start' then
  kind:=args->>'kind';
  if kind='scheduled' then
   if a is not null or not exists(select 1 from recovery_private.settings st join public.schools sc on sc.id=st.school_id
    where st.school_id=s and st.daily and sc.status='active' and recovery_private.is_admin(s,st.changed_by)) then raise exception 'recovery_denied';end if;
  elsif kind='pre_restore' then
   select * into q from recovery_private.requests where snapshot=(args->>'origin')::uuid for update;
   if not owner_ok or not private.school_subscription_can_operate(s) or q.state is distinct from 'pending' or q.requested_by=a or not recovery_private.is_admin(s,q.requested_by)
    or q.plan_hash is distinct from args->>'plan' or q.requested_at<now()-interval '24 hours'
    or not exists(select 1 from public.school_backup_snapshots where id=q.snapshot and school_id=s and status='ready' and expires_at>now())
    then raise exception 'recovery_denied';end if;
  elsif kind is distinct from 'manual' or not actor_ok then raise exception using errcode='42501',message='recovery_denied';end if;
  if args->>'backend' not in ('local','remote') then raise exception 'recovery_backend';end if;
  perform pg_advisory_xact_lock(hashtextextended('recovery97:'||s::text,0));
  if exists(select 1 from public.school_backup_snapshots where id=i) then
   select * into x from public.school_backup_snapshots where id=i and school_id=s and format_version=2
    and created_by is not distinct from a and backup_kind=kind;
   if not found then raise exception 'recovery_denied';end if;
   return jsonb_build_object('id',i,'status',x.status,'replayed',true);
  end if;
  if kind='manual' and exists(select 1 from public.school_backup_snapshots where school_id=s and format_version=2
    and backup_kind='manual' and created_at>now()-interval '5 minutes' and status in ('generating','ready')) then raise exception 'recovery_rate_limit';end if;
  insert into public.school_backup_snapshots(id,school_id,backup_kind,status,format_version,storage_backend,created_by,expires_at)
   values(i,s,kind,'generating',2,'external_object_storage',a,now()+interval '7 days');
  if kind='pre_restore' then update recovery_private.requests set state='running',approved_by=a,safety=i where snapshot=q.snapshot;end if;
  src:=recovery_private.capture(s);
  content:=src::text;
  if octet_length(content)>20971520 then raise exception 'recovery_dataset_limit';end if;
  insert into recovery_private.catalog values(i,recovery_private.digest(content),recovery_private.digest((src->'tables')::text),recovery_private.digest((src->'objects')::text),args->>'backend');
  insert into public.school_backup_events(school_id,snapshot_id,actor_profile_id,event_type) values(s,i,a,'generation_started');
  return jsonb_build_object('id',i,'source',content,'key',recovery_private.snapshot_key(s,i),'created',now());
 end if;
 select * into x from public.school_backup_snapshots where id=i and school_id=s and format_version=2 for update;
 if not found then raise exception 'recovery_missing';end if;
 if cmd in ('finish','fail') then
  if x.status<>'generating' or x.created_by is distinct from a then raise exception 'recovery_stale';end if;
  if cmd='finish' then
   if x.backup_kind='manual' and not actor_ok then raise exception 'recovery_denied';end if;
   if not exists(select 1 from recovery_private.catalog where snapshot=i
    and inventory_hash=recovery_private.digest(recovery_private.objects(s)::text)) then raise exception 'recovery_file_changed';end if;
   update public.school_backup_snapshots set status='ready',completed_at=now(),storage_key=s::text||'/'||i::text,
    checksum_sha256=args->>'hash',byte_size=(args->>'bytes')::bigint,record_counts=args->'counts',
    includes_documents=coalesce((args->>'complete')::boolean,false) where id=i;
   event:='generated';
  else
   update public.school_backup_snapshots set status='failed',failure_code='recovery_failed',expires_at=now() where id=i;
   update recovery_private.requests set state='failed' where safety=i;
   event:='generation_failed';
  end if;
 elsif cmd='read' then
  if (args->>'action' in ('download','links') and not actor_ok) or not actor_ok and not (owner_ok and exists(select 1 from recovery_private.requests where snapshot=i and state in ('pending','running')))
   then raise exception using errcode='42501',message='recovery_denied';end if;
  if x.status<>'ready' or x.expires_at<=now() then raise exception 'recovery_expired';end if;
  if args->>'action'='download' and actor_ok then
   insert into public.school_backup_events(school_id,snapshot_id,actor_profile_id,event_type,details)
    values(s,i,a,'downloaded','{"action":"issued_access"}');
  end if;
  return jsonb_build_object('key',recovery_private.snapshot_key(s,i),'hash',x.checksum_sha256,'kind',x.backup_kind,
   'backend',(select backend from recovery_private.catalog where snapshot=i),'admin',actor_ok,'owner',owner_ok,
   'requestedPlan',(select plan_hash from recovery_private.requests where snapshot=i and state='pending'));
 elsif cmd='reject' and owner_ok then
  update recovery_private.requests set state='failed', approved_by=a where snapshot=i and state='pending' and requested_by<>a;
  if not found then raise exception 'recovery_stale';end if;
  event:='restore_failed';
 elsif cmd='current' and (actor_ok or owner_ok) then
  return jsonb_build_object('source',recovery_private.capture(s)::text);
 elsif cmd in ('inspect','request') and actor_ok and x.status='ready' and x.expires_at>now() then
  if cmd='request' then
   if not x.includes_documents or x.backup_kind='pre_restore' then raise exception 'recovery_denied';end if;
   insert into recovery_private.requests(snapshot,requested_by,plan_hash,state) values(i,a,args->>'plan','pending')
    on conflict(snapshot) do update set requested_by=a,requested_at=now(),plan_hash=excluded.plan_hash,state='pending',safety=null,approved_by=null
    where recovery_private.requests.state='failed' or
      (recovery_private.requests.state='pending' and (recovery_private.requests.requested_at<now()-interval '24 hours' or recovery_private.requests.plan_hash<>excluded.plan_hash));
   if not found then return jsonb_build_object('state',(select state from recovery_private.requests where snapshot=i));end if;
   event:='restore_requested';
  else event:='restore_dry_run';end if;
 elsif cmd in ('apply','abort') and owner_ok then
  select * into q from recovery_private.requests where snapshot=i and approved_by=a and state='running' for update;
  if not found then raise exception 'recovery_denied';end if;
  if cmd='apply' then
   content:=args->>'source';
   if not recovery_private.is_admin(s,q.requested_by) or not private.school_subscription_can_operate(s) or a=q.requested_by or q.plan_hash is distinct from args->>'plan'
    or not exists(select 1 from recovery_private.catalog where snapshot=i and source_hash=recovery_private.digest(content))
    or not exists(select 1 from public.school_backup_snapshots where id=q.safety and school_id=s and status='ready' and backup_kind='pre_restore'
     and created_at>now()-interval '15 minutes') then raise exception 'recovery_stale';end if;
   if not exists(select 1 from recovery_private.catalog where snapshot=q.safety and source_hash=args->>'safetyDigest')
    then raise exception 'recovery_stale';end if;
   count_added:=recovery_private.fill_gaps(s,content::jsonb->'tables',(select tables_hash from recovery_private.catalog where snapshot=q.safety));
   update recovery_private.requests set state='done' where snapshot=i;
   event:='restore_completed';
  else update recovery_private.requests set state='failed' where snapshot=i; event:='restore_failed';end if;
 else raise exception using errcode='42501',message='recovery_denied';end if;
 out_data:=jsonb_build_object('event',event,'added',count_added,'safety',q.safety);
 insert into public.school_backup_events(school_id,snapshot_id,actor_profile_id,event_type,details) values(s,i,a,event,out_data);
 return out_data;
end $$;
revoke all on function public.school_recovery_v2(text,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.school_recovery_v2(text,uuid,uuid,uuid,jsonb) to service_role;

-- Only an enrolled school, expired archive or abandoned worker can wake this job.
create function recovery_private.dispatch() returns void language plpgsql security definer set search_path='' as $$
declare worker text; endpoint text;
begin
 if not exists(select 1 from recovery_private.settings t where t.daily
  and recovery_private.is_admin(t.school_id,t.changed_by) and not exists(
   select 1 from public.school_backup_snapshots b where b.school_id=t.school_id and b.format_version=2
   and b.backup_kind='scheduled' and ((b.status='ready' and b.created_at>=date_trunc('day',now(),'UTC'))
   or b.created_at>now()-interval '1 hour')))
 and not exists(select 1 from public.school_backup_snapshots where format_version=2 and
  ((status in ('ready','failed') and expires_at<=now()) or (status='generating' and created_at<now()-interval '15 minutes')))
 then return;end if;
 select decrypted_secret into worker from vault.decrypted_secrets where name='qos97_worker';
 select decrypted_secret into endpoint from vault.decrypted_secrets where name='qos97_url';
 if endpoint !~ '^https://[a-z0-9]{20}\.supabase\.co/functions/v1/school-recovery$' then return;end if;
 if worker is null or endpoint is null then return;end if;
 perform net.http_post(url:=endpoint,body:='{"action":"tick"}'::jsonb,
  headers:=jsonb_build_object('Content-Type','application/json','x-qos-worker',worker),timeout_milliseconds:=120000);
end $$;
revoke all on all functions in schema recovery_private from public,anon,authenticated;
select cron.schedule('qos97-recovery','*/5 * * * *','select recovery_private.dispatch()');
notify pgrst,'reload schema';
commit;
