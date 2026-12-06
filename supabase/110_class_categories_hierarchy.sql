-- Branch -> category -> managed duwam -> existing class.
-- Legacy duwams stay uncategorized until an authorized manager assigns them.
begin;

create table public.class_categories (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null,
 branch_id uuid not null,
 name text not null check (char_length(btrim(name)) between 2 and 120),
 created_by uuid not null default auth.uid() references public.profiles(id),
 created_at timestamptz not null default now(),
 constraint class_categories_branch_scope_fk foreign key (school_id, branch_id)
   references public.branches(school_id, id) on delete restrict,
 constraint class_categories_scoped_key unique (school_id, branch_id, id)
);
create unique index class_categories_name_unique on public.class_categories(school_id,branch_id,lower(btrim(name)));
alter table public.duwams add column category_id uuid;
alter table public.duwams add constraint duwams_category_scope_fk foreign key (school_id,branch_id,category_id)
 references public.class_categories(school_id,branch_id,id) on delete restrict;
create index duwams_category_scope_idx on public.duwams(school_id,branch_id,category_id) where category_id is not null;

alter table public.class_categories enable row level security;
create policy class_categories_select on public.class_categories for select to authenticated using (
 public.has_branch_permission(school_id,branch_id,'classes.view')
 or public.has_branch_permission(school_id,branch_id,'classes.manage')
 or exists (
  select 1 from public.duwams d join public.classes c
   on c.school_id=d.school_id and c.branch_id=d.branch_id and c.duwam_id=d.id
  where d.school_id=class_categories.school_id and d.branch_id=class_categories.branch_id
    and d.category_id=class_categories.id
    and (public.can_access_attendance_class(c.school_id,c.branch_id,c.id,'attendance.view')
      or public.can_access_attendance_class(c.school_id,c.branch_id,c.id,'attendance.manage')
      or public.can_access_memorization_class(c.school_id,c.branch_id,c.id,'memorization.view')
      or public.can_access_memorization_class(c.school_id,c.branch_id,c.id,'memorization.manage'))
 )
);
create policy class_categories_insert on public.class_categories for insert to authenticated with check (
 created_by=auth.uid() and public.has_branch_permission(school_id,branch_id,'classes.manage')
);
create policy class_categories_update on public.class_categories for update to authenticated
 using (public.has_branch_permission(school_id,branch_id,'classes.manage'))
 with check (public.has_branch_permission(school_id,branch_id,'classes.manage'));
revoke all on public.class_categories from public,anon,authenticated;
grant select on public.class_categories to authenticated;
grant insert (school_id,branch_id,name) on public.class_categories to authenticated;
grant update (name) on public.class_categories to authenticated;
create trigger school_subscription_write_guard before insert or update or delete on public.class_categories
 for each row execute function private.enforce_school_subscription_write();

-- Expose only schedule containers linked to a class the teacher may already access.
-- No student data, and no change to class or memorization/attendance write access.
create policy duwams_select_learning_scope on public.duwams for select to authenticated using (
 exists (select 1 from public.classes c
  where c.school_id=duwams.school_id and c.branch_id=duwams.branch_id and c.duwam_id=duwams.id
  and (public.can_access_attendance_class(c.school_id,c.branch_id,c.id,'attendance.view')
    or public.can_access_attendance_class(c.school_id,c.branch_id,c.id,'attendance.manage')
    or public.can_access_memorization_class(c.school_id,c.branch_id,c.id,'memorization.view')
    or public.can_access_memorization_class(c.school_id,c.branch_id,c.id,'memorization.manage')))
);

commit;
