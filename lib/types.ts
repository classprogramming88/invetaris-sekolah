export type LegacyRole = 'global_viewer' | 'operator' | 'admin' | 'user' | 'guest';
export type TargetRole = 'super_admin' | 'pj_unit' | 'staff' | 'viewer';
export type AppRole = TargetRole | LegacyRole;

export type AssetCondition = 'baik' | 'rusak_ringan' | 'rusak_sedang' | 'rusak_berat';
export type AssetStatus =
  | 'available'
  | 'in_use'
  | 'loaned'
  | 'in_repair'
  | 'retired'
  | 'disposed'
  | 'lost';

export type LoanStatus =
  | 'active'
  | 'overdue'
  | 'return_requested'
  | 'returned'
  | 'rejected'
  | 'cancelled';

export type MaintenanceStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';
export type MaintenanceOutcome = 'repaired' | 'retired';
export type DisposalStatus = 'pending' | 'approved' | 'rejected';
export type StockMovementKind = 'receipt' | 'issue' | 'adjustment' | 'transfer_in' | 'transfer_out';
export type StocktakeStatus = 'draft' | 'in_progress' | 'submitted' | 'approved' | 'cancelled';
export type StocktakeAssetStatus = 'found' | 'moved' | 'missing';

export type Unit = { id: string; code: string; name: string };
export type Category = { id: string; code: string; name: string; kind: 'asset' | 'consumable'; is_active: boolean };
export type Location = { id: string; unit_id: string; code: string; name: string; parent_location_id?: string | null; is_active: boolean; units?: { code: string } | null };
export type Supplier = { id: string; name: string; phone: string | null; email: string | null; tax_id?: string | null; notes?: string | null; is_active: boolean };

export type CatalogItem = {
  id: string;
  item_code: string;
  name: string;
  kind: 'asset' | 'consumable';
  unit_of_measure: string;
  minimum_stock: number;
  brand: string | null;
  model: string | null;
  specification: string | null;
  status: 'pending_review' | 'active' | 'archived' | string;
  category_id: string | null;
  requested_unit_id?: string | null;
  item_categories?: { name: string } | null;
};

export type Asset = {
  id: string;
  unit_id: string;
  item_id: string;
  procurement_line_id?: string | null;
  asset_code: string;
  serial_number: string | null;
  acquired_at: string | null;
  acquisition_cost: number | null;
  useful_life_months?: number | null;
  location_id: string | null;
  custodian_name: string | null;
  is_loanable?: boolean;
  condition: string;
  status: AssetStatus | string;
  notes: string | null;
  units?: { code: string; name: string } | null;
  item_catalog?: { name: string; item_code: string; brand?: string | null; model?: string | null } | null;
  locations?: { name: string; code?: string } | null;
};

export type AssetTransfer = {
  id: string;
  asset_id: string;
  from_unit_id: string;
  to_unit_id: string;
  from_location_id: string | null;
  to_location_id: string | null;
  from_custodian: string | null;
  to_custodian: string | null;
  from_is_loanable: boolean | null;
  to_is_loanable: boolean | null;
  reason: string;
  transferred_at: string;
  assets?: { asset_code: string; item_catalog?: { name: string } | null } | null;
  from_unit?: { code: string } | null;
  to_unit?: { code: string } | null;
  from_loc?: { name: string } | null;
  to_loc?: { name: string } | null;
};

export type ProcurementLine = {
  id: string;
  unit_id?: string;
  description: string;
  quantity_ordered: number;
  quantity_received: number;
  unit_cost: number;
  item_id: string | null;
  proposed_item_name?: string | null;
  location_id?: string | null;
  is_loanable?: boolean;
  asset_code_prefix?: string | null;
  item_catalog?: { name: string; item_code: string; kind: 'asset' | 'consumable' } | null;
};

export type Procurement = {
  id: string;
  unit_id: string;
  supplier_id: string | null;
  document_number: string | null;
  document_kind: 'proforma' | 'invoice' | 'other' | string;
  status: string;
  budget_year?: number | null;
  budget_month?: number | null;
  document_date: string | null;
  received_at: string | null;
  total_amount: number;
  attachment_path?: string | null;
  notes: string | null;
  units?: { code: string } | null;
  suppliers?: { name: string } | null;
  procurement_lines?: ProcurementLine[] | null;
};

export type Loan = {
  id: string;
  unit_id: string;
  asset_id: string;
  borrower_name: string;
  borrower_user_id?: string | null;
  borrower_phone?: string | null;
  lender_pj_id?: string | null;
  purpose: string | null;
  use_location: string | null;
  use_locations?: string[] | null;
  borrowed_at: string;
  due_at: string | null;
  returned_at: string | null;
  initial_condition?: string | null;
  return_condition: string | null;
  status?: LoanStatus | string;
  requested_return_at?: string | null;
  requested_return_condition?: string | null;
  verified_at?: string | null;
  verified_by?: string | null;
  verified_condition?: string | null;
  reject_reason?: string | null;
  return_notes?: string | null;
  overdue_milestone?: number | null;
  user_sla_status?: 'on_time' | 'late' | string | null;
  pj_sla_seconds?: number | null;
  pj_sla_category?: 'cepat' | 'normal' | 'lambat' | 'sangat_lambat' | string | null;
  notes: string | null;
  assets?: { asset_code: string; item_catalog?: { name: string } | null; is_loanable?: boolean } | null;
  units?: { code: string } | null;
};

export type StockMovement = {
  id: string;
  unit_id: string;
  item_id: string;
  location_id?: string | null;
  movement_kind: StockMovementKind | string;
  quantity_delta: number;
  occurred_at: string;
  budget_year?: number | null;
  budget_month?: number | null;
  reference_type?: string | null;
  reference_id?: string | null;
  note: string | null;
  item_catalog?: { name: string; item_code: string; unit_of_measure: string } | null;
  units?: { code: string } | null;
  locations?: { name: string } | null;
};

export type StockBalance = {
  unit_id: string;
  item_id: string;
  location_id: string | null;
  balance: number;
  movement_count?: number;
  last_movement_at?: string | null;
};

export type StocktakeSession = {
  id: string;
  unit_id: string;
  title: string;
  counted_at: string;
  status: StocktakeStatus | string;
  notes: string | null;
  submitted_at?: string | null;
  approved_at?: string | null;
  units?: { code: string } | null;
};

export type StocktakeLine = {
  id: string;
  unit_id: string;
  session_id: string;
  item_id: string;
  location_id: string | null;
  system_quantity: number;
  counted_quantity: number;
  note: string | null;
  item_catalog?: { name: string; item_code: string; unit_of_measure: string } | null;
  locations?: { name: string } | null;
  stocktake_sessions?: { title: string; counted_at: string; units?: { code: string } | null } | null;
};

export type StocktakeAssetLine = {
  id: string;
  unit_id: string;
  session_id: string;
  asset_id: string;
  expected_location_id: string | null;
  found_location_id: string | null;
  system_condition: string;
  counted_condition: AssetCondition | string;
  check_status: StocktakeAssetStatus | string;
  checked_at: string | null;
  note: string | null;
  assets?: { asset_code: string; item_catalog?: { name: string } | null } | null;
  expected_loc?: { name: string } | null;
  found_loc?: { name: string } | null;
};

export type MaintenanceTicket = {
  id: string;
  unit_id: string;
  asset_id: string;
  serviced_at: string;
  maintenance_type: string;
  status?: MaintenanceStatus | string;
  outcome?: MaintenanceOutcome | string | null;
  source_loan_id?: string | null;
  estimated_cost?: number | null;
  cost: number;
  technician: string | null;
  before_condition?: string | null;
  after_condition?: string | null;
  completed_at?: string | null;
  photo_path?: string | null;
  notes: string | null;
  assets?: { asset_code: string; item_catalog?: { name: string } | null; status?: string } | null;
  units?: { code: string } | null;
};

export type AssetDisposal = {
  id: string;
  unit_id: string;
  asset_id: string;
  disposed_at: string;
  reason: string;
  method: string | null;
  book_value: number | null;
  notes: string | null;
  status?: DisposalStatus | string;
  rejection_reason?: string | null;
  attachment_path?: string | null;
  approved_at?: string | null;
  assets?: { asset_code: string; acquisition_cost?: number | null; item_catalog?: { name: string } | null } | null;
  units?: { code: string } | null;
};

export type AuditLog = {
  id: number;
  unit_id: string | null;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  created_at: string;
  units?: { code: string } | null;
  profiles?: { full_name: string; email: string | null } | null;
};

export type NotificationLog = {
  id: string;
  unit_id: string | null;
  channel: 'whatsapp' | 'email' | 'system' | string;
  event_type: string;
  recipient_user_id: string | null;
  recipient_target: string | null;
  reference_type: string | null;
  reference_id: string | null;
  message: string;
  status: string;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
};

export type ManagedProfile = {
  id: string;
  email: string | null;
  full_name: string;
  phone?: string | null;
  role: AppRole;
  is_active: boolean;
};

export type SummaryRow = {
  unit_code: string;
  unit_name: string;
  total_assets: number;
  acquisition_value: number;
  loaned_assets: number;
  in_use_assets?: number;
  available_assets?: number;
  in_repair_assets?: number;
  asset_types?: number;
  consumable_types?: number;
};

export type PageId =
  | 'Dashboard'
  | 'Pengadaan'
  | 'Aset Tetap'
  | 'Peminjaman'
  | 'Perawatan'
  | 'Kartu Stok BHP'
  | 'Stock Opname'
  | 'Penghapusan'
  | 'Master Data'
  | 'Laporan'
  | 'Cetak QR'
  | 'Audit Log'
  | 'Pengguna & Peran';

export type Row = Record<string, any>;
