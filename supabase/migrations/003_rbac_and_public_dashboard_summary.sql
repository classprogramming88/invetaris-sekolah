alter table public.profiles alter column role set default 'guest'::public.app_role;

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'super_admin' and p.is_active) $$;

create or replace function public.is_global_viewer()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'global_viewer' and p.is_active) $$;

create or replace function public.can_view_unit(target_unit uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_super_admin() or public.is_global_viewer()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.is_active)
    or exists (select 1 from public.user_unit_access a join public.profiles p on p.id = a.user_id
               where a.user_id = auth.uid() and a.unit_id = target_unit and p.is_active and p.role in ('user','operator'))
$$;

create or replace function public.can_operate_unit(target_unit uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_super_admin()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.is_active)
    or exists (select 1 from public.user_unit_access a join public.profiles p on p.id = a.user_id
               where a.user_id = auth.uid() and a.unit_id = target_unit and a.can_operate and p.is_active and p.role in ('user','operator'))
$$;

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''), 'guest')
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop policy if exists categories_admin_manage on public.item_categories;
create policy categories_admin_manage on public.item_categories for all to authenticated
  using (public.is_super_admin() or exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin' and p.is_active))
  with check (public.is_super_admin() or exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin' and p.is_active));

drop policy if exists catalog_view on public.item_catalog;
create policy catalog_view on public.item_catalog for select to authenticated using (
  created_by = auth.uid() or public.is_global_viewer() or public.is_super_admin()
  or exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','user','operator') and status='active')
);
drop policy if exists catalog_admin_manage on public.item_catalog;
create policy catalog_admin_manage on public.item_catalog for all to authenticated
  using (public.is_super_admin() or exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin' and p.is_active))
  with check (public.is_super_admin() or exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin' and p.is_active));

drop policy if exists suppliers_view on public.suppliers;
create policy suppliers_view on public.suppliers for select to authenticated using (
  public.is_super_admin() or public.is_global_viewer() or exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','user','operator'))
);
drop policy if exists suppliers_admin_manage on public.suppliers;
create policy suppliers_admin_manage on public.suppliers for all to authenticated
  using (public.is_super_admin() or exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin' and p.is_active))
  with check (public.is_super_admin() or exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='admin' and p.is_active));

do $$ declare t text; begin
  foreach t in array array['locations','procurement_documents','procurement_lines','assets','stock_movements','stocktake_sessions','stocktake_lines','asset_loans','asset_maintenance','asset_disposals'] loop
    execute format('drop policy if exists %I on public.%I', t || '_view', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.can_view_unit(unit_id))', t || '_view', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.can_operate_unit(unit_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.can_operate_unit(unit_id)) with check (public.can_operate_unit(unit_id))', t || '_update', t);
  end loop;
end $$;

drop policy if exists audit_logs_view on public.audit_logs;
create policy audit_logs_view on public.audit_logs for select to authenticated using (
  public.is_super_admin() or public.is_global_viewer() or (unit_id is not null and public.can_view_unit(unit_id))
);
drop policy if exists audit_logs_insert on public.audit_logs;
create policy audit_logs_insert on public.audit_logs for insert to authenticated with check (
  actor_id = auth.uid() and ((unit_id is null and public.is_super_admin()) or (unit_id is not null and public.can_operate_unit(unit_id)))
);

create or replace view public.public_dashboard_summary with (security_invoker=false) as
with catalog_totals as (
  select count(*) filter (where kind='asset')::integer as asset_types,
         count(*) filter (where kind='consumable')::integer as consumable_types
  from public.item_catalog where status='active'
)
select u.code as unit_code, u.name as unit_name,
       count(a.id)::integer as total_assets,
       coalesce(sum(a.acquisition_cost),0)::numeric(16,2) as acquisition_value,
       count(a.id) filter (where a.status='loaned')::integer as loaned_assets,
       (select asset_types from catalog_totals) as asset_types,
       (select consumable_types from catalog_totals) as consumable_types
from public.units u left join public.assets a on a.unit_id=u.id
group by u.code,u.name;

grant select on public.public_dashboard_summary to anon, authenticated;
comment on view public.public_dashboard_summary is 'Public-safe aggregate summary; contains no asset codes, staff names, borrower names, or location details.';
