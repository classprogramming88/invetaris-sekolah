-- Inventaris Sekolah: initial multi-unit schema (SMA, SMP, YPDK)
-- No legacy spreadsheet rows are imported by this migration.

create extension if not exists pgcrypto;

do $$ begin
  create type public.app_role as enum ('global_viewer', 'operator', 'super_admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.inventory_kind as enum ('asset', 'consumable');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.catalog_status as enum ('pending_review', 'active', 'archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.document_kind as enum ('proforma', 'invoice', 'other');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.document_status as enum ('draft', 'pending_review', 'partially_received', 'received', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.stock_movement_kind as enum ('receipt', 'issue', 'adjustment', 'transfer_in', 'transfer_out');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.stocktake_status as enum ('draft', 'in_progress', 'submitted', 'approved', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.asset_status as enum ('available', 'loaned', 'in_repair', 'retired', 'disposed', 'lost');
exception when duplicate_object then null; end $$;

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null default '',
  role public.app_role not null default 'operator',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_unit_access (
  user_id uuid not null references public.profiles(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete cascade,
  can_operate boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (user_id, unit_id)
);

create table if not exists public.item_categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null unique,
  kind public.inventory_kind not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.item_catalog (
  id uuid primary key default gen_random_uuid(),
  item_code text not null unique,
  name text not null,
  kind public.inventory_kind not null,
  category_id uuid references public.item_categories(id) on delete restrict,
  unit_of_measure text not null,
  minimum_stock numeric(14,3) not null default 0 check (minimum_stock >= 0),
  brand text,
  model text,
  specification text,
  status public.catalog_status not null default 'pending_review',
  requested_unit_id uuid references public.units(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  code text not null,
  name text not null,
  parent_location_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (unit_id, code),
  unique (id, unit_id),
  foreign key (parent_location_id, unit_id) references public.locations(id, unit_id) on delete restrict
);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  email text,
  tax_id text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.procurement_documents (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  supplier_id uuid references public.suppliers(id) on delete set null,
  document_number text,
  document_kind public.document_kind not null default 'invoice',
  status public.document_status not null default 'draft',
  budget_year smallint check (budget_year between 2000 and 2200),
  budget_month smallint check (budget_month between 1 and 12),
  document_date date,
  received_at date,
  total_amount numeric(16,2) not null default 0 check (total_amount >= 0),
  attachment_path text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (unit_id, document_number),
  unique (id, unit_id)
);

create table if not exists public.procurement_lines (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  document_id uuid not null,
  item_id uuid references public.item_catalog(id) on delete restrict,
  proposed_item_name text,
  description text not null,
  quantity_ordered numeric(14,3) not null check (quantity_ordered > 0),
  quantity_received numeric(14,3) not null default 0 check (quantity_received >= 0),
  unit_cost numeric(16,2) not null default 0 check (unit_cost >= 0),
  created_at timestamptz not null default now(),
  unique (id, unit_id),
  foreign key (document_id, unit_id) references public.procurement_documents(id, unit_id) on delete cascade,
  check (quantity_received <= quantity_ordered),
  check (item_id is not null or nullif(trim(proposed_item_name), '') is not null)
);

create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  item_id uuid not null references public.item_catalog(id) on delete restrict,
  procurement_line_id uuid,
  asset_code text not null,
  serial_number text,
  acquired_at date,
  acquisition_cost numeric(16,2) check (acquisition_cost is null or acquisition_cost >= 0),
  useful_life_months integer check (useful_life_months is null or useful_life_months > 0),
  location_id uuid,
  custodian_name text,
  condition text not null default 'Baik',
  status public.asset_status not null default 'available',
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (unit_id, asset_code),
  unique (id, unit_id),
  foreign key (procurement_line_id, unit_id) references public.procurement_lines(id, unit_id) on delete restrict,
  foreign key (location_id, unit_id) references public.locations(id, unit_id) on delete restrict
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  item_id uuid not null references public.item_catalog(id) on delete restrict,
  location_id uuid,
  movement_kind public.stock_movement_kind not null,
  quantity_delta numeric(14,3) not null check (quantity_delta <> 0),
  occurred_at timestamptz not null default now(),
  budget_year smallint check (budget_year between 2000 and 2200),
  budget_month smallint check (budget_month between 1 and 12),
  reference_type text,
  reference_id uuid,
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (location_id, unit_id) references public.locations(id, unit_id) on delete restrict
);

create table if not exists public.stocktake_sessions (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  title text not null,
  counted_at date not null,
  status public.stocktake_status not null default 'draft',
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, unit_id)
);

create table if not exists public.stocktake_lines (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  session_id uuid not null,
  item_id uuid not null references public.item_catalog(id) on delete restrict,
  location_id uuid,
  system_quantity numeric(14,3) not null default 0,
  counted_quantity numeric(14,3) not null check (counted_quantity >= 0),
  note text,
  created_at timestamptz not null default now(),
  unique (session_id, item_id, location_id),
  foreign key (session_id, unit_id) references public.stocktake_sessions(id, unit_id) on delete cascade,
  foreign key (location_id, unit_id) references public.locations(id, unit_id) on delete restrict
);

create table if not exists public.asset_loans (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  asset_id uuid not null,
  borrower_name text not null,
  purpose text,
  use_location text,
  borrowed_at timestamptz not null default now(),
  due_at timestamptz,
  returned_at timestamptz,
  return_condition text,
  notes text,
  processed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (returned_at is null or returned_at >= borrowed_at),
  foreign key (asset_id, unit_id) references public.assets(id, unit_id) on delete restrict
);

create table if not exists public.asset_maintenance (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  asset_id uuid not null,
  serviced_at date not null,
  maintenance_type text not null,
  cost numeric(16,2) not null default 0 check (cost >= 0),
  technician text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (asset_id, unit_id) references public.assets(id, unit_id) on delete restrict
);

create table if not exists public.asset_disposals (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  asset_id uuid not null,
  disposed_at date not null,
  reason text not null,
  method text,
  book_value numeric(16,2) check (book_value is null or book_value >= 0),
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (asset_id),
  foreign key (asset_id, unit_id) references public.assets(id, unit_id) on delete restrict
);

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  unit_id uuid references public.units(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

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
    or exists (select 1 from public.user_unit_access a join public.profiles p on p.id = a.user_id
               where a.user_id = auth.uid() and a.unit_id = target_unit and p.is_active)
$$;

create or replace function public.can_operate_unit(target_unit uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_super_admin()
    or exists (select 1 from public.user_unit_access a join public.profiles p on p.id = a.user_id
               where a.user_id = auth.uid() and a.unit_id = target_unit and a.can_operate and p.is_active and p.role = 'operator')
$$;

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''), 'operator')
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile after insert on auth.users
for each row execute procedure public.handle_new_auth_user();

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public
as $$ begin new.updated_at = now(); return new; end; $$;

do $$ declare t text; begin
  foreach t in array array['profiles','item_catalog','procurement_documents','assets'] loop
    execute format('drop trigger if exists touch_updated_at on public.%I', t);
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

alter table public.units enable row level security;
alter table public.profiles enable row level security;
alter table public.user_unit_access enable row level security;
alter table public.item_categories enable row level security;
alter table public.item_catalog enable row level security;
alter table public.locations enable row level security;
alter table public.suppliers enable row level security;
alter table public.procurement_documents enable row level security;
alter table public.procurement_lines enable row level security;
alter table public.assets enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stocktake_sessions enable row level security;
alter table public.stocktake_lines enable row level security;
alter table public.asset_loans enable row level security;
alter table public.asset_maintenance enable row level security;
alter table public.asset_disposals enable row level security;
alter table public.audit_logs enable row level security;

create policy units_view on public.units for select to authenticated using (public.can_view_unit(id));
create policy units_admin_manage on public.units for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create policy profiles_view_own_or_admin on public.profiles for select to authenticated using (id = auth.uid() or public.is_super_admin());
create policy profiles_admin_manage on public.profiles for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create policy memberships_view_own_or_admin on public.user_unit_access for select to authenticated using (user_id = auth.uid() or public.is_super_admin());
create policy memberships_admin_manage on public.user_unit_access for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create policy categories_view on public.item_categories for select to authenticated using (true);
create policy categories_admin_manage on public.item_categories for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create policy catalog_view on public.item_catalog for select to authenticated using (
  status = 'active' or created_by = auth.uid() or public.is_global_viewer() or public.is_super_admin()
);
create policy catalog_request on public.item_catalog for insert to authenticated with check (
  created_by = auth.uid() and status = 'pending_review' and requested_unit_id is not null and public.can_operate_unit(requested_unit_id)
);
create policy catalog_admin_manage on public.item_catalog for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

create policy suppliers_view on public.suppliers for select to authenticated using (true);
create policy suppliers_admin_manage on public.suppliers for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());

-- Unit-scoped records: global viewer can read all; operators can create/update only assigned units;
-- deletes are intentionally not granted by RLS, to preserve inventory history.
do $$
declare t text;
begin
  foreach t in array array['locations','procurement_documents','procurement_lines','assets','stock_movements','stocktake_sessions','stocktake_lines','asset_loans','asset_maintenance','asset_disposals'] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.can_view_unit(unit_id))', t || '_view', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.can_operate_unit(unit_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.can_operate_unit(unit_id)) with check (public.can_operate_unit(unit_id))', t || '_update', t);
  end loop;
end $$;

create policy audit_logs_view on public.audit_logs for select to authenticated using (
  public.is_super_admin() or public.is_global_viewer() or (unit_id is not null and public.can_view_unit(unit_id))
);
create policy audit_logs_insert on public.audit_logs for insert to authenticated with check (
  actor_id = auth.uid() and (unit_id is null and public.is_super_admin() or unit_id is not null and public.can_operate_unit(unit_id))
);

insert into public.units (code, name) values
  ('SMA', 'SMA'), ('SMP', 'SMP'), ('YPDK', 'YPDK')
on conflict (code) do update set name = excluded.name;

grant usage on schema public to authenticated;
grant select, insert, update on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
