// Run only after replaying the lifecycle baseline and applying the review draft in a disposable DB.
export async function runSubscriptionBehavior(db){
 // Deliberately refuse anything except an explicitly opted-in, disposable local fixture.
 if (process.env.QOS_LOCAL_SUBSCRIPTION_QA !== "1") throw Error("Local synthetic QA opt-in is required");
 const environment = (await db.query("select current_database() as db, host(inet_server_addr()) as address, session_user as actor")).rows[0];
 if (environment.db !== "quran_release" || !["127.0.0.1", "::1"].includes(environment.address) || environment.actor !== "postgres") throw Error("Refusing non-local or non-disposable database");
 const schools = (await db.query("select slug from public.schools order by slug")).rows.map(row => row.slug);
 if (JSON.stringify(schools) !== JSON.stringify(["al-noor-quran-school", "school-two"])) throw Error("Refusing unexpected school fixtures");
 const sc="10000000-0000-4000-8000-000000000001",br="20000000-0000-4000-8000-000000000001",otherSc="10000000-0000-4000-8000-000000000002",otherBr="20000000-0000-4000-8000-000000000003",adm="60000000-0000-4000-8000-000000000001",adm2="60000000-0000-4000-8000-000000000008";
 const assert=(x,msg)=>{if(!x)throw Error(msg);};
 const q=(s,p=[])=>db.query(s,p);
 const auth=async()=>{
   await q("set session authorization authenticated");
   await q("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[adm,JSON.stringify({sub:adm,role:"authenticated"})]);
 };
 const reset=async()=>{await q("reset session authorization");await q("select set_config('request.jwt.claim.sub','',false),set_config('request.jwt.claims','',false)");};
 const emp=(await q("insert into public.employees(school_id,branch_id,full_name,job_code,created_by) values($1,$2,'QA Staff','guard',$3) returning id",[sc,br,adm])).rows[0].id;
 const states=[
 ["legacy",null,null,null,null,true],
 ["active","-365 days","30 days",null,"37 days",true],
 ["trial",null,null,"15 days","22 days",true],
 ["grace","-365 days","-2 days",null,"5 days",true],
 ["expired","-365 days","-15 days",null,"-8 days",false],
 ["suspended",null,null,null,null,false],
 ["cancelled",null,null,null,null,false],
 ];
 const setState=(school,status,starts,ends,trial,grace)=>q("update public.school_subscriptions set status=$2,starts_at=case when $3::text is null then null else now()+$3::interval end,ends_at=case when $4::text is null then null else now()+$4::interval end,trial_ends_at=case when $5::text is null then null else now()+$5::interval end,grace_ends_at=case when $6::text is null then null else now()+$6::interval end where school_id=$1",[school,status,starts,ends,trial,grace]);
 for(const [i,[status,starts,ends,trial,grace,allowed]] of states.entries()){
   await setState(sc,status,starts,ends,trial,grace);
   await auth();
   try{
    const readResult=(await q("select count(*)::int as count from public.list_staff_work_schedules($1,$2)",[sc,br])).rows[0];
    assert(typeof readResult.count==="number","staff schedule read denied "+status);
    let id=null;
    try {id=(await q("select public.record_staff_attendance($1,$2,'employee',null,$3,current_date+$4::int,'day',1,'present',null,'synthetic') as id",[sc,br,emp,i])).rows[0].id;if(!allowed)throw Error("unexpected expired write "+status);}
    catch(e){if(allowed||e.code!=="42501")throw e;}
    assert(Boolean(id)===allowed,"unexpected attendance result "+status);
    let closure=null;
    try{closure=(await q("select public.save_staff_closure_day($1,$2,current_date+$3::int,'Synthetic QA closure') as id",[sc,br,40+i])).rows[0].id;if(!allowed)throw Error("unexpected closure write "+status);}
    catch(e){if(allowed||e.code!=="42501")throw e;}
    assert(Boolean(closure)===allowed,"unexpected closure result "+status);
   }finally{await reset();}
   const audits=(await q("select count(*)::int as n from public.staff_attendance_history h join public.staff_attendance_records a on a.id=h.attendance_record_id where a.employee_id=$1 and a.attendance_date=current_date+$2::int",[emp,i])).rows[0].n;
   assert(audits===(allowed?1:0),"attendance audit inconsistency "+status);
   console.log("PASS subscription state",status,"view preserved, writes",allowed?"allowed":"denied","audit consistent");
 }
 await setState(sc,"legacy",null,null,null,null);
 await setState(otherSc,"expired","-365 days","-15 days",null,"-8 days");
 // Two synthetic schools in the same worker run; each has a due employee and teacher.
 const day=(await q("select extract(dow from timezone('Africa/Algiers',now()))::int d,lower(to_char(timezone('Africa/Algiers',now()),'FMDay')) as day_name")).rows[0];
 const fixtures=[];
 for(const [school,branch,actor,tag] of [[sc,br,adm,"ACTIVE"],[otherSc,otherBr,adm2,"EXPIRED"]]){
  const employee=(await q("insert into public.employees(school_id,branch_id,full_name,job_code,created_by) values($1,$2,$3,'guard',$4) returning id",[school,branch,"QA "+tag,actor])).rows[0].id;
  const teacher=(await q("insert into public.teachers(school_id,branch_id,first_name,last_name,gender,created_by) values($1,$2,'Synthetic',$3,'male',$4) returning id",[school,branch,tag,actor])).rows[0].id;
  const klass=(await q("insert into public.classes(school_id,branch_id,name,code,created_by,study_days,start_time,end_time) values($1,$2,$3,$4,$5,array[$6::text],'00:01','00:02') returning id",[school,branch,"QA "+tag,"QA_SUB_"+tag,actor,day.day_name])).rows[0].id;
  await q("insert into public.class_teachers(school_id,branch_id,class_id,teacher_id,assignment_role,status,created_by) values($1,$2,$3,$4,'primary','active',$5)",[school,branch,klass,teacher,actor]);
  await q("insert into public.employee_work_schedules(school_id,branch_id,employee_id,weekday,start_time,end_time,unit_kind,units,schedule_label,created_by) values($1,$2,$3,$4,'00:01','00:02','day',1,'QA due',$5)",[school,branch,employee,day.d,actor]);
  fixtures.push({school,employee,teacher,allowed:tag==="ACTIVE"});
 }
 await q("set session authorization service_role");
 try{await q("select public.generate_due_staff_absences()");await q("select public.generate_due_staff_absences()");}
 finally{await reset();}
 for(const f of fixtures){
  const r=(await q("select count(*)::int n from public.staff_attendance_records where school_id=$1 and (employee_id=$2 or teacher_id=$3) and status='absent'",[f.school,f.employee,f.teacher])).rows[0].n;
  assert(r===(f.allowed?2:0),"worker mismatch "+JSON.stringify(f)+" count "+r);
 }
 console.log("PASS both auto-absence loops active vs expired and repeated run idempotency");
}
