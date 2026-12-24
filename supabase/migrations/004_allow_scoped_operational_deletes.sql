-- Allow authenticated operators to delete operational records only within units
-- they are authorized to operate. Super Admin/Admin cross-unit access continues
-- to be governed by can_operate_unit().
create policy assets_delete on public.assets
  for delete to authenticated using (public.can_operate_unit(unit_id));
create policy asset_loans_delete on public.asset_loans
  for delete to authenticated using (public.can_operate_unit(unit_id));
create policy procurement_documents_delete on public.procurement_documents
  for delete to authenticated using (public.can_operate_unit(unit_id));
create policy procurement_lines_delete on public.procurement_lines
  for delete to authenticated using (public.can_operate_unit(unit_id));
create policy stock_movements_delete on public.stock_movements
  for delete to authenticated using (public.can_operate_unit(unit_id));
create policy stocktake_sessions_delete on public.stocktake_sessions
  for delete to authenticated using (public.can_operate_unit(unit_id));
create policy stocktake_lines_delete on public.stocktake_lines
  for delete to authenticated using (public.can_operate_unit(unit_id));
create policy asset_maintenance_delete on public.asset_maintenance
  for delete to authenticated using (public.can_operate_unit(unit_id));
