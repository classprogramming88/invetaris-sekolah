-- Inventaris Sekolah: Migration 006 — Unified SSOT Workflow
-- Prerequisite: commit 005_extend_enums.sql first.
-- Aligns database schema, RLS, SQL views, atomic RPCs, state guards,
-- and automatic audit triggers with alur-sistem-aset-sekolah.html.

-- ============================================================================
-- 1. NEW ENUMS
-- ============================================================================
do $$ begin
  create type public.loan_status as enum ('active', 'overdue', 'return_requested', 'returned', 'rejected', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.maintenance_status as enum ('open', 'in_progress', 'completed', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.maintenance_outcome as enum ('repaired', 'retired');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.disposal_status as enum ('pending', 'approved', 'rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.stocktake_asset_status as enum ('found', 'moved', 'missing');
exception when duplicate_object then null; end $$;

-- ============================================================================
-- 2. ROLE HELPER FUNCTIONS (4 clean target roles + legacy mapping)
-- ============================================================================
create or replace function public.effective_role(p_role public.app_role)
returns text language sql immutable
as $$
  select case p_role::text
    when 'super_admin' then 'super_admin'
    when 'pj_unit' then 'pj_unit'
    when 'admin' then 'pj_unit'
    when 'operator' then 'pj_unit'
    when 'user' then 'pj_unit'
    when 'staff' then 'staff'
    when 'viewer' then 'viewer'
    when 'global_viewer' then 'viewer'
    when 'guest' then 'viewer'
    else 'viewer'
  end
$$;

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active and p.role = 'super_admin'
  )
$$;

create or replace function public.is_global_viewer()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active and p.role::text in ('global_viewer', 'viewer')
  )
$$;

create or replace function public.can_view_unit(target_unit uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_super_admin()
    or public.is_global_viewer()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_active and p.role::text = 'admin'
    )
    or exists (
      select 1 from public.user_unit_access a
      join public.profiles p on p.id = a.user_id
      where a.user_id = auth.uid() and a.unit_id = target_unit and p.is_active
    )
$$;

create or replace function public.can_operate_unit(target_unit uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_super_admin()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_active and p.role::text = 'admin'
    )
    or exists (
      select 1 from public.user_unit_access a
      join public.profiles p on p.id = a.user_id
      where a.user_id = auth.uid()
        and a.unit_id = target_unit
        and a.can_operate
        and p.is_active
        and public.effective_role(p.role) = 'pj_unit'
    )
$$;

create or replace function public.is_staff_in_unit(target_unit uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.can_operate_unit(target_unit)
    or exists (
      select 1 from public.user_unit_access a
      join public.profiles p on p.id = a.user_id
      where a.user_id = auth.uid()
        and a.unit_id = target_unit
        and p.is_active
        and public.effective_role(p.role) = 'staff'
    )
$$;

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''), 'viewer'::public.app_role)
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

alter table public.profiles alter column role set default 'viewer'::public.app_role;

create or replace function public.normalize_condition(p_val text)
returns text language sql immutable
as $$
  select case lower(trim(coalesce(p_val, 'baik')))
    when 'baik' then 'baik'
    when 'good' then 'baik'
    when 'normal' then 'baik'
    when 'rusak_ringan' then 'rusak_ringan'
    when 'rusak ringan' then 'rusak_ringan'
    when 'minor' then 'rusak_ringan'
    when 'rusak_sedang' then 'rusak_sedang'
    when 'rusak sedang' then 'rusak_sedang'
    when 'moderate' then 'rusak_sedang'
    when 'perlu perbaikan' then 'rusak_sedang'
    when 'rusak_berat' then 'rusak_berat'
    when 'rusak berat' then 'rusak_berat'
    when 'berat' then 'rusak_berat'
    when 'severe' then 'rusak_berat'
    when 'tidak layak' then 'rusak_berat'
    else 'baik'
  end
$$;

-- ============================================================================
-- 3. ALTER EXISTING TABLES & NORMALIZE DATA
-- ============================================================================
alter table public.profiles
  add column if not exists phone text;

alter table public.assets
  add column if not exists is_loanable boolean not null default false;

update public.assets
set notes = trim(both E'\n ' from coalesce(notes, '') || E'\n[Migrasi kondisi awal: ' || condition || ']'),
    condition = public.normalize_condition(condition)
where condition not in ('baik', 'rusak_ringan', 'rusak_sedang', 'rusak_berat');

update public.assets a
set is_loanable = true
where is_loanable = false
  and exists (select 1 from public.asset_loans l where l.asset_id = a.id);

alter table public.assets alter column condition set default 'baik';
do $$ begin
  alter table public.assets drop constraint if exists assets_condition_check;
  alter table public.assets add constraint assets_condition_check
    check (condition in ('baik', 'rusak_ringan', 'rusak_sedang', 'rusak_berat'));
exception when others then null; end $$;

alter table public.procurement_documents
  add column if not exists approved_by uuid references public.profiles(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists received_by uuid references public.profiles(id) on delete set null;

alter table public.procurement_lines
  add column if not exists is_loanable boolean not null default false,
  add column if not exists location_id uuid references public.locations(id) on delete set null,
  add column if not exists asset_code_prefix text;

alter table public.asset_loans
  add column if not exists status public.loan_status,
  add column if not exists borrower_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists borrower_phone text,
  add column if not exists lender_pj_id uuid references public.profiles(id) on delete set null,
  add column if not exists use_locations text[],
  add column if not exists initial_condition text not null default 'baik',
  add column if not exists requested_return_at timestamptz,
  add column if not exists requested_return_condition text,
  add column if not exists verified_by uuid references public.profiles(id) on delete set null,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_condition text,
  add column if not exists reject_reason text,
  add column if not exists return_notes text,
  add column if not exists overdue_milestone smallint not null default 0,
  add column if not exists user_sla_status text,
  add column if not exists pj_sla_seconds integer,
  add column if not exists pj_sla_category text;

update public.asset_loans
set status = case
      when returned_at is not null then 'returned'::public.loan_status
      when due_at is not null and due_at < now() then 'overdue'::public.loan_status
      else 'active'::public.loan_status
    end,
    use_locations = case
      when use_locations is null and nullif(trim(coalesce(use_location, '')), '') is not null
        then array[trim(use_location)]
      else use_locations
    end,
    lender_pj_id = coalesce(lender_pj_id, processed_by)
where status is null;

alter table public.asset_loans alter column status set default 'active'::public.loan_status;
alter table public.asset_loans alter column status set not null;

alter table public.asset_maintenance
  add column if not exists status public.maintenance_status not null default 'open'::public.maintenance_status,
  add column if not exists outcome public.maintenance_outcome,
  add column if not exists source_loan_id uuid references public.asset_loans(id) on delete set null,
  add column if not exists estimated_cost numeric(16,2) not null default 0,
  add column if not exists before_condition text,
  add column if not exists after_condition text,
  add column if not exists completed_at timestamptz,
  add column if not exists completed_by uuid references public.profiles(id) on delete set null,
  add column if not exists photo_path text,
  add column if not exists reported_by uuid references public.profiles(id) on delete set null;

alter table public.asset_disposals
  add column if not exists status public.disposal_status not null default 'pending'::public.disposal_status,
  add column if not exists approved_by uuid references public.profiles(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists rejection_reason text,
  add column if not exists attachment_path text;

alter table public.stocktake_sessions
  add column if not exists submitted_at timestamptz,
  add column if not exists submitted_by uuid references public.profiles(id) on delete set null,
  add column if not exists approved_at timestamptz;

create unique index if not exists stocktake_lines_session_item_loc_idx
  on public.stocktake_lines (session_id, item_id, coalesce(location_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ============================================================================
-- 4. NEW TABLES: asset_transfers, stocktake_asset_lines, notification_logs
-- ============================================================================
create table if not exists public.asset_transfers (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets(id) on delete restrict,
  from_unit_id uuid not null references public.units(id) on delete restrict,
  to_unit_id uuid not null references public.units(id) on delete restrict,
  from_location_id uuid references public.locations(id) on delete set null,
  to_location_id uuid references public.locations(id) on delete set null,
  from_custodian text,
  to_custodian text,
  from_is_loanable boolean,
  to_is_loanable boolean,
  reason text not null,
  transferred_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.stocktake_asset_lines (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  session_id uuid not null,
  asset_id uuid not null references public.assets(id) on delete restrict,
  expected_location_id uuid references public.locations(id) on delete set null,
  found_location_id uuid references public.locations(id) on delete set null,
  system_condition text not null default 'baik',
  counted_condition text not null default 'baik' check (counted_condition in ('baik', 'rusak_ringan', 'rusak_sedang', 'rusak_berat')),
  check_status public.stocktake_asset_status not null default 'found',
  checked_at timestamptz,
  checked_by uuid references public.profiles(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  unique (session_id, asset_id),
  foreign key (session_id, unit_id) references public.stocktake_sessions(id, unit_id) on delete cascade
);

create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid references public.units(id) on delete set null,
  channel text not null check (channel in ('whatsapp', 'email', 'system')),
  event_type text not null,
  recipient_user_id uuid references public.profiles(id) on delete set null,
  recipient_target text,
  reference_type text,
  reference_id uuid,
  message text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  error_message text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists assets_unit_status_idx on public.assets (unit_id, status);
create index if not exists assets_loanable_idx on public.assets (unit_id, is_loanable, status);
create index if not exists asset_loans_unit_status_idx on public.asset_loans (unit_id, status);
create index if not exists asset_loans_asset_active_idx on public.asset_loans (asset_id) where returned_at is null;
create index if not exists stock_movements_unit_item_idx on public.stock_movements (unit_id, item_id, location_id);
create index if not exists asset_maintenance_asset_open_idx on public.asset_maintenance (asset_id, status);
create index if not exists asset_transfers_asset_idx on public.asset_transfers (asset_id, transferred_at desc);
create index if not exists notification_logs_ref_idx on public.notification_logs (reference_type, reference_id, event_type);
create index if not exists audit_logs_created_idx on public.audit_logs (created_at desc);

-- ============================================================================
-- 5. SQL VIEWS: Server-Side BHP Balances, SLA Summary & Public Summary
-- ============================================================================
create or replace view public.stock_balances with (security_invoker = true) as
select
  sm.unit_id,
  sm.item_id,
  sm.location_id,
  sum(sm.quantity_delta)::numeric(14,3) as balance,
  count(*)::integer as movement_count,
  max(sm.occurred_at) as last_movement_at
from public.stock_movements sm
group by sm.unit_id, sm.item_id, sm.location_id;

create or replace view public.stock_balances_by_unit with (security_invoker = true) as
select
  sm.unit_id,
  u.code as unit_code,
  sm.item_id,
  c.item_code,
  c.name as item_name,
  c.unit_of_measure,
  c.minimum_stock,
  sum(sm.quantity_delta)::numeric(14,3) as balance,
  (sum(sm.quantity_delta) <= c.minimum_stock) as is_low_stock,
  max(sm.occurred_at) as last_movement_at
from public.stock_movements sm
join public.units u on u.id = sm.unit_id
join public.item_catalog c on c.id = sm.item_id
group by sm.unit_id, u.code, sm.item_id, c.item_code, c.name, c.unit_of_measure, c.minimum_stock;

create or replace view public.loan_sla_summary with (security_invoker = true) as
select
  l.unit_id,
  u.code as unit_code,
  count(*) filter (where l.user_sla_status is not null)::integer as user_evaluated,
  count(*) filter (where l.user_sla_status = 'on_time')::integer as user_on_time,
  count(*) filter (where l.user_sla_status = 'late')::integer as user_late,
  count(*) filter (where l.pj_sla_category is not null)::integer as pj_evaluated,
  count(*) filter (where l.pj_sla_category = 'cepat')::integer as pj_cepat,
  count(*) filter (where l.pj_sla_category = 'normal')::integer as pj_normal,
  count(*) filter (where l.pj_sla_category = 'lambat')::integer as pj_lambat,
  count(*) filter (where l.pj_sla_category = 'sangat_lambat')::integer as pj_sangat_lambat,
  round(avg(l.pj_sla_seconds) filter (where l.pj_sla_seconds is not null))::integer as avg_pj_response_seconds
from public.asset_loans l
join public.units u on u.id = l.unit_id
group by l.unit_id, u.code;

create or replace view public.public_dashboard_summary with (security_invoker = false) as
with catalog_totals as (
  select count(*) filter (where kind = 'asset')::integer as asset_types,
         count(*) filter (where kind = 'consumable')::integer as consumable_types
  from public.item_catalog where status = 'active'
)
select u.code as unit_code, u.name as unit_name,
       count(a.id)::integer as total_assets,
       coalesce(sum(a.acquisition_cost), 0)::numeric(16,2) as acquisition_value,
       count(a.id) filter (where a.status = 'loaned')::integer as loaned_assets,
       (select asset_types from catalog_totals) as asset_types,
       (select consumable_types from catalog_totals) as consumable_types,
       count(a.id) filter (where a.status = 'in_use')::integer as in_use_assets,
       count(a.id) filter (where a.status = 'available')::integer as available_assets,
       count(a.id) filter (where a.status = 'in_repair')::integer as in_repair_assets
from public.units u left join public.assets a on a.unit_id = u.id
group by u.code, u.name;

grant select on public.stock_balances, public.stock_balances_by_unit, public.loan_sla_summary to authenticated;
grant select on public.public_dashboard_summary to anon, authenticated;

-- ============================================================================
-- 6. STATE GUARD, IMMUTABLE BHP LEDGER & AUTOMATIC AUDIT LOG TRIGGER
-- ============================================================================
-- Lock asset status transitions so disposed assets stay permanently soft-locked
-- and direct client updates cannot jump status outside approved RPCs.
create or replace function public.guard_asset_status_transition()
returns trigger language plpgsql
as $$
begin
  if old.status = 'disposed' and new.status <> 'disposed' then
    raise exception 'Aset berstatus disposed terkunci permanen untuk keperluan audit.';
  end if;
  if new.status is distinct from old.status
     and auth.uid() is not null
     and coalesce(current_setting('app.via_rpc', true), '') <> '1' then
    raise exception 'Status aset hanya dapat diubah melalui transaksi resmi (Peminjaman, Mutasi, Perawatan, Stock Opname, atau Penghapusan).';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_assets_status_guard on public.assets;
create trigger trg_assets_status_guard
before update on public.assets
for each row execute function public.guard_asset_status_transition();

-- Append-only BHP ledger
drop policy if exists stock_movements_delete on public.stock_movements;
drop policy if exists stock_movements_update on public.stock_movements;

create or replace function public.prevent_stock_movement_mutation()
returns trigger language plpgsql
as $$
begin
  raise exception 'stock_movements bersifat append-only (tidak boleh diubah atau dihapus). Gunakan jurnal adjustment untuk koreksi.';
end;
$$;

drop trigger if exists trg_stock_movements_immutable on public.stock_movements;
create trigger trg_stock_movements_immutable
before update or delete on public.stock_movements
for each row execute function public.prevent_stock_movement_mutation();

create or replace function public.validate_stock_movement_sign()
returns trigger language plpgsql
as $$
begin
  if new.movement_kind in ('receipt', 'transfer_in') and new.quantity_delta <= 0 then
    raise exception 'Mutasi % harus bernilai positif (+).', new.movement_kind;
  end if;
  if new.movement_kind in ('issue', 'transfer_out') and new.quantity_delta >= 0 then
    raise exception 'Mutasi % harus bernilai negatif (−).', new.movement_kind;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_stock_movements_sign on public.stock_movements;
create trigger trg_stock_movements_sign
before insert on public.stock_movements
for each row execute function public.validate_stock_movement_sign();

-- Generic automatic audit log trigger
create or replace function public.write_audit_log()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_unit uuid;
  v_entity uuid;
  v_before jsonb;
  v_after jsonb;
  v_rec jsonb;
begin
  if tg_op = 'DELETE' then
    v_before := to_jsonb(old);
    v_after := null;
    v_rec := v_before;
  elsif tg_op = 'INSERT' then
    v_before := null;
    v_after := to_jsonb(new);
    v_rec := v_after;
  else
    v_before := to_jsonb(old);
    v_after := to_jsonb(new);
    v_rec := v_after;
  end if;

  v_entity := nullif(v_rec ->> 'id', '')::uuid;
  v_unit := coalesce(
    nullif(v_rec ->> 'unit_id', '')::uuid,
    nullif(v_rec ->> 'to_unit_id', '')::uuid,
    nullif(v_rec ->> 'requested_unit_id', '')::uuid
  );

  insert into public.audit_logs (unit_id, actor_id, action, entity_type, entity_id, before_data, after_data)
  values (v_unit, auth.uid(), lower(tg_op), tg_table_name, v_entity, v_before, v_after);

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

do $$ declare t text; begin
  foreach t in array array[
    'assets', 'asset_loans', 'asset_transfers', 'asset_maintenance',
    'asset_disposals', 'procurement_documents', 'stock_movements',
    'stocktake_sessions', 'item_catalog', 'profiles'
  ] loop
    execute format('drop trigger if exists trg_audit_%I on public.%I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on public.%I for each row execute function public.write_audit_log()', t, t);
  end loop;
end $$;

-- ============================================================================
-- 7. ATOMIC RPC FUNCTIONS
-- ============================================================================

create or replace function public.receive_procurement(
  p_document_id uuid,
  p_received_at date,
  p_lines jsonb
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_doc public.procurement_documents%rowtype;
  v_line public.procurement_lines%rowtype;
  v_item public.item_catalog%rowtype;
  v_entry jsonb;
  v_qty numeric(14,3);
  v_loc uuid;
  v_is_loanable boolean;
  v_prefix text;
  v_unit_code text;
  v_seq integer;
  v_created_assets integer := 0;
  v_created_movements integer := 0;
  v_all_received boolean;
  v_any_received boolean;
  i integer;
begin
  perform set_config('app.via_rpc', '1', true);

  select * into v_doc from public.procurement_documents where id = p_document_id for update;
  if not found then raise exception 'Dokumen pengadaan tidak ditemukan.'; end if;
  if not public.can_operate_unit(v_doc.unit_id) then raise exception 'Anda tidak memiliki akses operasional untuk unit ini.'; end if;
  if v_doc.status = 'cancelled' then raise exception 'Dokumen pengadaan sudah dibatalkan.'; end if;

  select code into v_unit_code from public.units where id = v_doc.unit_id;

  for v_entry in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_qty := coalesce((v_entry ->> 'quantity_to_receive')::numeric(14,3), 0);
    if v_qty <= 0 then continue; end if;

    select * into v_line
    from public.procurement_lines
    where id = (v_entry ->> 'line_id')::uuid and document_id = p_document_id
    for update;

    if not found then raise exception 'Baris pengadaan tidak valid.'; end if;
    if v_line.quantity_received + v_qty > v_line.quantity_ordered then
      raise exception 'Jumlah diterima melebihi jumlah dipesan untuk "%".', v_line.description;
    end if;

    v_loc := coalesce(nullif(v_entry ->> 'location_id', '')::uuid, v_line.location_id);
    v_is_loanable := coalesce((v_entry ->> 'is_loanable')::boolean, v_line.is_loanable, false);

    update public.procurement_lines
    set quantity_received = quantity_received + v_qty,
        location_id = v_loc,
        is_loanable = v_is_loanable
    where id = v_line.id;

    if v_line.item_id is not null then
      select * into v_item from public.item_catalog where id = v_line.item_id;
      if v_item.kind = 'asset' then
        if v_qty <> floor(v_qty) then
          raise exception 'Jumlah penerimaan Aset Tetap harus bilangan bulat untuk "%".', v_line.description;
        end if;
        v_prefix := coalesce(nullif(trim(v_entry ->> 'asset_code_prefix'), ''), v_line.asset_code_prefix, v_unit_code || '-' || upper(regexp_replace(v_item.item_code, '[^A-Za-z0-9]', '', 'g')));
        for i in 1..v_qty::integer loop
          select coalesce(max(substring(asset_code from '[0-9]+$')::integer), 0) + 1
          into v_seq
          from public.assets
          where unit_id = v_doc.unit_id and asset_code like v_prefix || '-%';

          insert into public.assets (
            unit_id, item_id, procurement_line_id, asset_code, acquired_at,
            acquisition_cost, location_id, is_loanable, condition, status,
            notes, created_by
          ) values (
            v_doc.unit_id, v_item.id, v_line.id,
            v_prefix || '-' || lpad(v_seq::text, 3, '0'),
            coalesce(p_received_at, current_date),
            v_line.unit_cost, v_loc, v_is_loanable, 'baik',
            case when v_is_loanable then 'available'::public.asset_status else 'in_use'::public.asset_status end,
            'Diterima dari dokumen ' || coalesce(v_doc.document_number, v_doc.id::text),
            auth.uid()
          );
          v_created_assets := v_created_assets + 1;
        end loop;
      else
        insert into public.stock_movements (
          unit_id, item_id, location_id, movement_kind, quantity_delta,
          occurred_at, budget_year, budget_month, reference_type, reference_id, note, created_by
        ) values (
          v_doc.unit_id, v_item.id, v_loc, 'receipt', v_qty,
          coalesce(p_received_at::timestamptz, now()), v_doc.budget_year, v_doc.budget_month,
          'procurement_line', v_line.id,
          'Penerimaan pengadaan ' || coalesce(v_doc.document_number, v_doc.id::text),
          auth.uid()
        );
        v_created_movements := v_created_movements + 1;
      end if;
    end if;
  end loop;

  select bool_and(quantity_received >= quantity_ordered), bool_or(quantity_received > 0)
  into v_all_received, v_any_received
  from public.procurement_lines where document_id = p_document_id;

  update public.procurement_documents
  set received_at = coalesce(p_received_at, received_at, current_date),
      received_by = auth.uid(),
      status = case
        when coalesce(v_all_received, false) then 'received'::public.document_status
        when coalesce(v_any_received, false) then 'partially_received'::public.document_status
        else status
      end
  where id = p_document_id;

  return jsonb_build_object(
    'created_assets', v_created_assets,
    'created_movements', v_created_movements,
    'status', case when coalesce(v_all_received, false) then 'received' else 'partially_received' end
  );
end;
$$;

create or replace function public.transfer_asset(
  p_asset_id uuid,
  p_to_unit_id uuid,
  p_to_location_id uuid,
  p_to_custodian text,
  p_to_is_loanable boolean,
  p_reason text
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_asset public.assets%rowtype;
  v_transfer_id uuid;
  v_new_status public.asset_status;
begin
  perform set_config('app.via_rpc', '1', true);

  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'Alasan mutasi aset wajib diisi.';
  end if;

  select * into v_asset from public.assets where id = p_asset_id for update;
  if not found then raise exception 'Aset tidak ditemukan.'; end if;
  if not public.can_operate_unit(v_asset.unit_id) then raise exception 'Tidak punya akses pada unit asal aset.'; end if;
  if p_to_unit_id <> v_asset.unit_id and not public.is_super_admin() then
    raise exception 'Mutasi lintas unit hanya boleh dilakukan oleh Super Admin.';
  end if;
  if v_asset.status in ('loaned', 'in_repair', 'disposed', 'lost') then
    raise exception 'Aset berstatus % tidak dapat dimutasi sebelum transaksi aktif selesai.', v_asset.status;
  end if;

  insert into public.asset_transfers (
    asset_id, from_unit_id, to_unit_id, from_location_id, to_location_id,
    from_custodian, to_custodian, from_is_loanable, to_is_loanable, reason, created_by
  ) values (
    v_asset.id, v_asset.unit_id, coalesce(p_to_unit_id, v_asset.unit_id),
    v_asset.location_id, p_to_location_id,
    v_asset.custodian_name, nullif(trim(p_to_custodian), ''),
    v_asset.is_loanable, coalesce(p_to_is_loanable, v_asset.is_loanable),
    trim(p_reason), auth.uid()
  ) returning id into v_transfer_id;

  v_new_status := case
    when v_asset.status = 'retired' then 'retired'::public.asset_status
    when coalesce(p_to_is_loanable, v_asset.is_loanable) then 'available'::public.asset_status
    else 'in_use'::public.asset_status
  end;

  update public.assets
  set unit_id = coalesce(p_to_unit_id, unit_id),
      location_id = p_to_location_id,
      custodian_name = nullif(trim(p_to_custodian), ''),
      is_loanable = coalesce(p_to_is_loanable, is_loanable),
      status = v_new_status
  where id = v_asset.id;

  return v_transfer_id;
end;
$$;

create or replace function public.checkout_loan(
  p_asset_id uuid,
  p_borrower_name text,
  p_borrower_phone text,
  p_purpose text,
  p_use_locations text[],
  p_due_at timestamptz,
  p_initial_condition text default 'baik',
  p_notes text default null,
  p_borrower_user_id uuid default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_asset public.assets%rowtype;
  v_loan_id uuid;
  v_cond text := public.normalize_condition(p_initial_condition);
begin
  perform set_config('app.via_rpc', '1', true);

  select * into v_asset from public.assets where id = p_asset_id for update;
  if not found then raise exception 'Aset tidak ditemukan.'; end if;
  if not public.can_operate_unit(v_asset.unit_id) then raise exception 'Hanya PJ Unit terkait yang dapat menyerahkan aset.'; end if;
  if not v_asset.is_loanable then raise exception 'Aset ini adalah barang terpasang (bukan Pool Pinjam).'; end if;
  if v_asset.status <> 'available' then raise exception 'Aset sedang tidak tersedia (status: %).', v_asset.status; end if;

  if coalesce(array_length(p_use_locations, 1), 0) > 5 then
    raise exception 'Maksimal 5 lokasi penggunaan per peminjaman.';
  end if;

  insert into public.asset_loans (
    unit_id, asset_id, borrower_name, borrower_user_id, borrower_phone,
    purpose, use_location, use_locations, borrowed_at, due_at,
    initial_condition, status, lender_pj_id, processed_by, notes
  ) values (
    v_asset.unit_id, v_asset.id, trim(p_borrower_name), p_borrower_user_id, nullif(trim(p_borrower_phone), ''),
    nullif(trim(p_purpose), ''), array_to_string(p_use_locations, ', '), p_use_locations,
    now(), p_due_at, v_cond, 'active', auth.uid(), auth.uid(), nullif(trim(p_notes), '')
  ) returning id into v_loan_id;

  update public.assets set status = 'loaned', condition = v_cond where id = v_asset.id;

  return v_loan_id;
end;
$$;

create or replace function public.request_return(
  p_loan_id uuid,
  p_reported_condition text,
  p_notes text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_loan public.asset_loans%rowtype;
  v_now timestamptz := now();
  v_user_sla text;
  v_cond text := public.normalize_condition(p_reported_condition);
  v_pj_phone text;
  v_asset_code text;
begin
  select * into v_loan from public.asset_loans where id = p_loan_id for update;
  if not found then raise exception 'Data peminjaman tidak ditemukan.'; end if;
  if not (public.is_staff_in_unit(v_loan.unit_id) or v_loan.borrower_user_id = auth.uid()) then
    raise exception 'Anda tidak memiliki akses untuk mengajukan pengembalian ini.';
  end if;
  if v_loan.status not in ('active', 'overdue', 'rejected') then
    raise exception 'Pengembalian tidak dapat diajukan pada status %.', v_loan.status;
  end if;

  v_user_sla := case
    when v_loan.due_at is null or v_now <= v_loan.due_at then 'on_time'
    else 'late'
  end;

  update public.asset_loans
  set status = 'return_requested',
      requested_return_at = v_now,
      requested_return_condition = v_cond,
      return_notes = nullif(trim(p_notes), ''),
      user_sla_status = v_user_sla
  where id = p_loan_id;

  select phone into v_pj_phone from public.profiles where id = coalesce(v_loan.lender_pj_id, v_loan.processed_by);
  select asset_code into v_asset_code from public.assets where id = v_loan.asset_id;

  insert into public.notification_logs (unit_id, channel, event_type, recipient_user_id, recipient_target, reference_type, reference_id, message, status)
  values (
    v_loan.unit_id, 'whatsapp', 'return_requested',
    coalesce(v_loan.lender_pj_id, v_loan.processed_by), v_pj_phone,
    'asset_loan', v_loan.id,
    format('Peminjam %s mengajukan pengembalian aset %s (kondisi: %s). Mohon verifikasi fisik.', v_loan.borrower_name, coalesce(v_asset_code, ''), v_cond),
    'queued'
  );

  return jsonb_build_object('user_sla_status', v_user_sla, 'requested_return_at', v_now);
end;
$$;

create or replace function public.verify_return(
  p_loan_id uuid,
  p_approved boolean,
  p_verified_condition text default 'baik',
  p_notes text default null,
  p_reject_reason text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_loan public.asset_loans%rowtype;
  v_asset public.assets%rowtype;
  v_now timestamptz := now();
  v_cond text := public.normalize_condition(p_verified_condition);
  v_req_at timestamptz;
  v_pj_secs integer;
  v_pj_cat text;
  v_maint_id uuid := null;
  v_next_asset_status public.asset_status;
begin
  perform set_config('app.via_rpc', '1', true);

  select * into v_loan from public.asset_loans where id = p_loan_id for update;
  if not found then raise exception 'Data peminjaman tidak ditemukan.'; end if;
  if not (public.is_super_admin() or v_loan.lender_pj_id = auth.uid() or public.can_operate_unit(v_loan.unit_id)) then
    raise exception 'Hanya PJ Pemberi atau Super Admin yang boleh memverifikasi pengembalian ini.';
  end if;
  if v_loan.status not in ('return_requested', 'active', 'overdue') then
    raise exception 'Status peminjaman % tidak dapat diverifikasi.', v_loan.status;
  end if;

  if not p_approved then
    if nullif(trim(coalesce(p_reject_reason, '')), '') is null then
      raise exception 'Alasan penolakan pengembalian wajib diisi.';
    end if;
    update public.asset_loans
    set status = case when v_loan.due_at is not null and v_now > v_loan.due_at then 'overdue'::public.loan_status else 'active'::public.loan_status end,
        reject_reason = trim(p_reject_reason),
        verified_by = auth.uid(),
        verified_at = v_now
    where id = p_loan_id;
    return jsonb_build_object('approved', false, 'status', 'rejected_back_to_loaned');
  end if;

  v_req_at := coalesce(v_loan.requested_return_at, v_now);
  v_pj_secs := greatest(0, extract(epoch from (v_now - v_req_at))::integer);
  v_pj_cat := case
    when v_pj_secs <= 3600 then 'cepat'
    when v_pj_secs <= 21600 then 'normal'
    when v_pj_secs <= 86400 then 'lambat'
    else 'sangat_lambat'
  end;

  select * into v_asset from public.assets where id = v_loan.asset_id for update;

  update public.asset_loans
  set status = 'returned',
      returned_at = v_now,
      return_condition = v_cond,
      verified_by = auth.uid(),
      verified_at = v_now,
      verified_condition = v_cond,
      return_notes = coalesce(nullif(trim(p_notes), ''), return_notes),
      user_sla_status = coalesce(user_sla_status, case when v_loan.due_at is null or v_req_at <= v_loan.due_at then 'on_time' else 'late' end),
      pj_sla_seconds = v_pj_secs,
      pj_sla_category = v_pj_cat,
      reject_reason = null
  where id = p_loan_id;

  if v_cond in ('rusak_sedang', 'rusak_berat') then
    v_next_asset_status := 'in_repair'::public.asset_status;
    insert into public.asset_maintenance (
      unit_id, asset_id, serviced_at, maintenance_type, status,
      source_loan_id, before_condition, notes, reported_by, created_by
    ) values (
      v_loan.unit_id, v_loan.asset_id, current_date,
      'Perbaikan pasca-peminjaman (' || replace(v_cond, '_', ' ') || ')',
      'open', v_loan.id, v_cond,
      'Tiket otomatis dari verifikasi pengembalian oleh ' || v_loan.borrower_name || '. ' || coalesce(p_notes, ''),
      auth.uid(), auth.uid()
    ) returning id into v_maint_id;
  else
    v_next_asset_status := case when v_asset.is_loanable then 'available'::public.asset_status else 'in_use'::public.asset_status end;
  end if;

  update public.assets set status = v_next_asset_status, condition = v_cond where id = v_asset.id;

  return jsonb_build_object(
    'approved', true,
    'asset_status', v_next_asset_status,
    'verified_condition', v_cond,
    'pj_sla_category', v_pj_cat,
    'maintenance_ticket_id', v_maint_id
  );
end;
$$;

create or replace function public.open_maintenance(
  p_asset_id uuid,
  p_maintenance_type text,
  p_condition text default 'rusak_sedang',
  p_estimated_cost numeric default 0,
  p_technician text default null,
  p_notes text default null,
  p_photo_path text default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_asset public.assets%rowtype;
  v_cond text := public.normalize_condition(p_condition);
  v_id uuid;
begin
  perform set_config('app.via_rpc', '1', true);

  select * into v_asset from public.assets where id = p_asset_id for update;
  if not found then raise exception 'Aset tidak ditemukan.'; end if;
  if not public.is_staff_in_unit(v_asset.unit_id) then raise exception 'Anda tidak memiliki akses pada unit aset ini.'; end if;
  if v_asset.status = 'disposed' then raise exception 'Aset yang sudah dihapus tidak dapat diperbaiki.'; end if;

  insert into public.asset_maintenance (
    unit_id, asset_id, serviced_at, maintenance_type, status,
    estimated_cost, cost, technician, before_condition, notes, photo_path,
    reported_by, created_by
  ) values (
    v_asset.unit_id, v_asset.id, current_date, trim(p_maintenance_type), 'open',
    coalesce(p_estimated_cost, 0), 0, nullif(trim(p_technician), ''), v_cond,
    nullif(trim(p_notes), ''), nullif(trim(p_photo_path), ''),
    auth.uid(), auth.uid()
  ) returning id into v_id;

  if v_asset.status <> 'loaned' then
    update public.assets set status = 'in_repair', condition = v_cond where id = v_asset.id;
  end if;

  return v_id;
end;
$$;

create or replace function public.complete_maintenance(
  p_maintenance_id uuid,
  p_outcome public.maintenance_outcome,
  p_cost numeric,
  p_technician text default null,
  p_notes text default null,
  p_photo_path text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_m public.asset_maintenance%rowtype;
  v_asset public.assets%rowtype;
  v_next_status public.asset_status;
  v_next_cond text;
begin
  perform set_config('app.via_rpc', '1', true);

  select * into v_m from public.asset_maintenance where id = p_maintenance_id for update;
  if not found then raise exception 'Tiket perawatan tidak ditemukan.'; end if;
  if not public.can_operate_unit(v_m.unit_id) then raise exception 'Hanya PJ Unit terkait yang boleh menutup tiket perawatan.'; end if;

  select * into v_asset from public.assets where id = v_m.asset_id for update;

  if p_outcome = 'repaired' then
    v_next_status := case when v_asset.is_loanable then 'available'::public.asset_status else 'in_use'::public.asset_status end;
    v_next_cond := 'baik';
  else
    v_next_status := 'retired'::public.asset_status;
    v_next_cond := 'rusak_berat';
  end if;

  update public.asset_maintenance
  set status = 'completed',
      outcome = p_outcome,
      cost = greatest(0, coalesce(p_cost, 0)),
      technician = coalesce(nullif(trim(p_technician), ''), technician),
      notes = coalesce(nullif(trim(p_notes), ''), notes),
      photo_path = coalesce(nullif(trim(p_photo_path), ''), photo_path),
      after_condition = v_next_cond,
      completed_at = now(),
      completed_by = auth.uid()
  where id = p_maintenance_id;

  update public.assets set status = v_next_status, condition = v_next_cond where id = v_asset.id;

  return jsonb_build_object('asset_status', v_next_status, 'condition', v_next_cond);
end;
$$;

create or replace function public.record_stock_movement(
  p_unit_id uuid,
  p_item_id uuid,
  p_location_id uuid,
  p_movement_kind public.stock_movement_kind,
  p_quantity numeric,
  p_note text default null,
  p_occurred_at timestamptz default now()
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_delta numeric(14,3);
  v_balance numeric(14,3);
  v_id uuid;
begin
  if not public.can_operate_unit(p_unit_id) then raise exception 'Anda tidak memiliki akses operasional untuk unit ini.'; end if;
  if p_quantity is null or p_quantity = 0 then raise exception 'Jumlah mutasi tidak boleh nol.'; end if;

  if p_movement_kind in ('issue', 'transfer_out') then
    v_delta := -abs(p_quantity);
  elsif p_movement_kind in ('receipt', 'transfer_in') then
    v_delta := abs(p_quantity);
  else
    v_delta := p_quantity;
  end if;

  if v_delta < 0 then
    select coalesce(sum(quantity_delta), 0)
    into v_balance
    from public.stock_movements
    where unit_id = p_unit_id
      and item_id = p_item_id
      and (p_location_id is null or location_id = p_location_id);

    if v_balance + v_delta < 0 then
      raise exception 'Saldo BHP tidak cukup. Saldo saat ini: %, diminta: %.', v_balance, abs(v_delta);
    end if;
  end if;

  insert into public.stock_movements (
    unit_id, item_id, location_id, movement_kind, quantity_delta,
    occurred_at, budget_year, budget_month, note, created_by
  ) values (
    p_unit_id, p_item_id, p_location_id, p_movement_kind, v_delta,
    coalesce(p_occurred_at, now()),
    extract(year from coalesce(p_occurred_at, now()))::smallint,
    extract(month from coalesce(p_occurred_at, now()))::smallint,
    nullif(trim(p_note), ''), auth.uid()
  ) returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.transfer_stock(
  p_from_unit_id uuid,
  p_from_location_id uuid,
  p_to_unit_id uuid,
  p_to_location_id uuid,
  p_item_id uuid,
  p_quantity numeric,
  p_note text default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_ref uuid := gen_random_uuid();
  v_qty numeric(14,3) := abs(p_quantity);
  v_balance numeric(14,3);
begin
  if v_qty <= 0 then raise exception 'Jumlah transfer harus lebih dari 0.'; end if;
  if not public.can_operate_unit(p_from_unit_id) then raise exception 'Tidak punya akses pada unit asal.'; end if;
  if p_from_unit_id = p_to_unit_id and p_from_location_id is not distinct from p_to_location_id then
    raise exception 'Lokasi asal dan tujuan tidak boleh sama.';
  end if;

  select coalesce(sum(quantity_delta), 0)
  into v_balance
  from public.stock_movements
  where unit_id = p_from_unit_id
    and item_id = p_item_id
    and (p_from_location_id is null or location_id = p_from_location_id);

  if v_balance < v_qty then
    raise exception 'Saldo asal tidak cukup untuk transfer. Saldo: %, diminta: %.', v_balance, v_qty;
  end if;

  insert into public.stock_movements (unit_id, item_id, location_id, movement_kind, quantity_delta, reference_type, reference_id, note, created_by)
  values (p_from_unit_id, p_item_id, p_from_location_id, 'transfer_out', -v_qty, 'stock_transfer', v_ref, coalesce(p_note, 'Transfer keluar'), auth.uid());

  insert into public.stock_movements (unit_id, item_id, location_id, movement_kind, quantity_delta, reference_type, reference_id, note, created_by)
  values (p_to_unit_id, p_item_id, p_to_location_id, 'transfer_in', v_qty, 'stock_transfer', v_ref, coalesce(p_note, 'Transfer masuk'), auth.uid());

  return v_ref;
end;
$$;

create or replace function public.start_stocktake(
  p_unit_id uuid,
  p_title text,
  p_counted_at date,
  p_notes text default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_session_id uuid;
begin
  if not public.can_operate_unit(p_unit_id) then raise exception 'Tidak punya akses operasional pada unit ini.'; end if;

  insert into public.stocktake_sessions (unit_id, title, counted_at, status, notes, created_by)
  values (p_unit_id, trim(p_title), coalesce(p_counted_at, current_date), 'in_progress', nullif(trim(p_notes), ''), auth.uid())
  returning id into v_session_id;

  insert into public.stocktake_lines (unit_id, session_id, item_id, location_id, system_quantity, counted_quantity)
  select p_unit_id, v_session_id, b.item_id, b.location_id, b.balance, b.balance
  from public.stock_balances b
  where b.unit_id = p_unit_id;

  insert into public.stocktake_asset_lines (
    unit_id, session_id, asset_id, expected_location_id, found_location_id,
    system_condition, counted_condition, check_status
  )
  select p_unit_id, v_session_id, a.id, a.location_id, a.location_id,
         a.condition, a.condition, 'found'
  from public.assets a
  where a.unit_id = p_unit_id and a.status <> 'disposed';

  return v_session_id;
end;
$$;

create or replace function public.approve_stocktake(p_session_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_sess public.stocktake_sessions%rowtype;
  v_line public.stocktake_lines%rowtype;
  v_aline public.stocktake_asset_lines%rowtype;
  v_adj_count integer := 0;
  v_asset_count integer := 0;
begin
  perform set_config('app.via_rpc', '1', true);

  if not public.is_super_admin() then raise exception 'Persetujuan Stock Opname hanya boleh oleh Super Admin.'; end if;

  select * into v_sess from public.stocktake_sessions where id = p_session_id for update;
  if not found then raise exception 'Sesi opname tidak ditemukan.'; end if;
  if v_sess.status not in ('submitted', 'in_progress') then
    raise exception 'Sesi berstatus % tidak dapat disetujui.', v_sess.status;
  end if;

  for v_line in select * from public.stocktake_lines where session_id = p_session_id loop
    if v_line.counted_quantity <> v_line.system_quantity then
      insert into public.stock_movements (
        unit_id, item_id, location_id, movement_kind, quantity_delta,
        reference_type, reference_id, note, created_by
      ) values (
        v_sess.unit_id, v_line.item_id, v_line.location_id, 'adjustment',
        v_line.counted_quantity - v_line.system_quantity,
        'stocktake_session', p_session_id,
        'Penyesuaian otomatis Stock Opname: ' || v_sess.title,
        auth.uid()
      );
      v_adj_count := v_adj_count + 1;
    end if;
  end loop;

  for v_aline in select * from public.stocktake_asset_lines where session_id = p_session_id loop
    if v_aline.check_status = 'missing' then
      update public.assets set status = 'lost' where id = v_aline.asset_id and status <> 'disposed';
      v_asset_count := v_asset_count + 1;
    elsif v_aline.check_status = 'moved' then
      update public.assets set location_id = v_aline.found_location_id, condition = v_aline.counted_condition
      where id = v_aline.asset_id and status <> 'disposed';
      v_asset_count := v_asset_count + 1;
    elsif v_aline.counted_condition <> v_aline.system_condition then
      update public.assets set condition = v_aline.counted_condition
      where id = v_aline.asset_id and status <> 'disposed';
      v_asset_count := v_asset_count + 1;
    end if;
  end loop;

  update public.stocktake_sessions
  set status = 'approved', approved_by = auth.uid(), approved_at = now()
  where id = p_session_id;

  return jsonb_build_object('adjustments_created', v_adj_count, 'assets_updated', v_asset_count);
end;
$$;

create or replace function public.propose_disposal(
  p_asset_id uuid,
  p_disposed_at date,
  p_reason text,
  p_method text default null,
  p_book_value numeric default null,
  p_notes text default null,
  p_attachment_path text default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_asset public.assets%rowtype;
  v_id uuid;
begin
  select * into v_asset from public.assets where id = p_asset_id for update;
  if not found then raise exception 'Aset tidak ditemukan.'; end if;
  if not public.can_operate_unit(v_asset.unit_id) then raise exception 'Tidak punya akses operasional pada unit ini.'; end if;
  if v_asset.status not in ('retired', 'lost') then
    raise exception 'Hanya aset berstatus retired (usul hapus) atau lost (hilang) yang dapat diajukan penghapusan.';
  end if;

  insert into public.asset_disposals (
    unit_id, asset_id, disposed_at, reason, method, book_value,
    notes, attachment_path, status, created_by
  ) values (
    v_asset.unit_id, v_asset.id, coalesce(p_disposed_at, current_date),
    trim(p_reason), nullif(trim(p_method), ''), p_book_value,
    nullif(trim(p_notes), ''), nullif(trim(p_attachment_path), ''),
    'pending', auth.uid()
  ) returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.approve_disposal(
  p_disposal_id uuid,
  p_approved boolean,
  p_rejection_reason text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_d public.asset_disposals%rowtype;
begin
  perform set_config('app.via_rpc', '1', true);

  if not public.is_super_admin() then raise exception 'Persetujuan penghapusan hanya boleh oleh Super Admin.'; end if;

  select * into v_d from public.asset_disposals where id = p_disposal_id for update;
  if not found then raise exception 'Pengajuan penghapusan tidak ditemukan.'; end if;

  if not p_approved then
    update public.asset_disposals
    set status = 'rejected', approved_by = auth.uid(), approved_at = now(),
        rejection_reason = nullif(trim(p_rejection_reason), '')
    where id = p_disposal_id;
    return jsonb_build_object('status', 'rejected');
  end if;

  update public.asset_disposals
  set status = 'approved', approved_by = auth.uid(), approved_at = now()
  where id = p_disposal_id;

  update public.assets set status = 'disposed' where id = v_d.asset_id;

  return jsonb_build_object('status', 'approved', 'asset_status', 'disposed');
end;
$$;

-- ============================================================================
-- 8. RLS POLICIES FOR NEW TABLES & STORAGE BUCKET
-- ============================================================================
alter table public.asset_transfers enable row level security;
alter table public.stocktake_asset_lines enable row level security;
alter table public.notification_logs enable row level security;

drop policy if exists asset_transfers_view on public.asset_transfers;
create policy asset_transfers_view on public.asset_transfers for select to authenticated
  using (public.can_view_unit(from_unit_id) or public.can_view_unit(to_unit_id));
drop policy if exists asset_transfers_insert on public.asset_transfers;
create policy asset_transfers_insert on public.asset_transfers for insert to authenticated
  with check (public.can_operate_unit(from_unit_id));

drop policy if exists stocktake_asset_lines_view on public.stocktake_asset_lines;
create policy stocktake_asset_lines_view on public.stocktake_asset_lines for select to authenticated
  using (public.can_view_unit(unit_id));
drop policy if exists stocktake_asset_lines_insert on public.stocktake_asset_lines;
create policy stocktake_asset_lines_insert on public.stocktake_asset_lines for insert to authenticated
  with check (public.can_operate_unit(unit_id));
drop policy if exists stocktake_asset_lines_update on public.stocktake_asset_lines;
create policy stocktake_asset_lines_update on public.stocktake_asset_lines for update to authenticated
  using (public.can_operate_unit(unit_id)) with check (public.can_operate_unit(unit_id));

drop policy if exists notification_logs_view on public.notification_logs;
create policy notification_logs_view on public.notification_logs for select to authenticated
  using (public.is_super_admin() or recipient_user_id = auth.uid() or (unit_id is not null and public.can_view_unit(unit_id)));
drop policy if exists notification_logs_insert on public.notification_logs;
create policy notification_logs_insert on public.notification_logs for insert to authenticated
  with check (public.is_super_admin() or (unit_id is not null and public.can_operate_unit(unit_id)));

grant select, insert, update on public.asset_transfers, public.stocktake_asset_lines, public.notification_logs to authenticated;
grant execute on function
  public.receive_procurement(uuid, date, jsonb),
  public.transfer_asset(uuid, uuid, uuid, text, boolean, text),
  public.checkout_loan(uuid, text, text, text, text[], timestamptz, text, text, uuid),
  public.request_return(uuid, text, text),
  public.verify_return(uuid, boolean, text, text, text),
  public.open_maintenance(uuid, text, text, numeric, text, text, text),
  public.complete_maintenance(uuid, public.maintenance_outcome, numeric, text, text, text),
  public.record_stock_movement(uuid, uuid, uuid, public.stock_movement_kind, numeric, text, timestamptz),
  public.transfer_stock(uuid, uuid, uuid, uuid, uuid, numeric, text),
  public.start_stocktake(uuid, text, date, text),
  public.approve_stocktake(uuid),
  public.propose_disposal(uuid, date, text, text, numeric, text, text),
  public.approve_disposal(uuid, boolean, text)
to authenticated;

do $$ begin
  insert into storage.buckets (id, name, public)
  values ('inventory-docs', 'inventory-docs', false)
  on conflict (id) do nothing;
exception when others then null; end $$;

do $$ begin
  drop policy if exists inventory_docs_read on storage.objects;
  create policy inventory_docs_read on storage.objects for select to authenticated
    using (bucket_id = 'inventory-docs');
  drop policy if exists inventory_docs_upload on storage.objects;
  create policy inventory_docs_upload on storage.objects for insert to authenticated
    with check (bucket_id = 'inventory-docs');
exception when others then null; end $$;
