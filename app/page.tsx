'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { fetchAllRows, isSchemaUpgradeMissingError } from '@/lib/supabase/data';
import { ROLE_LABELS, normalizeRole } from '@/lib/constants';
import type {
  AppRole,
  Asset,
  AssetDisposal,
  AssetTransfer,
  AuditLog,
  CatalogItem,
  Category,
  Loan,
  Location,
  MaintenanceTicket,
  ManagedProfile,
  NotificationLog,
  PageId,
  Procurement,
  StockBalance,
  StockMovement,
  StocktakeAssetLine,
  StocktakeLine,
  StocktakeSession,
  SummaryRow,
  Supplier,
  Unit,
} from '@/lib/types';
import { AuthGate } from '@/components/AuthGate';
import { DashboardView } from '@/components/DashboardView';
import { AssetsView } from '@/components/AssetsView';
import { ProcurementView } from '@/components/ProcurementView';
import { LoansView } from '@/components/LoansView';
import { MaintenanceView } from '@/components/MaintenanceView';
import { ConsumablesView } from '@/components/ConsumablesView';
import { StocktakeView } from '@/components/StocktakeView';
import { DisposalsView } from '@/components/DisposalsView';
import { MasterDataView } from '@/components/MasterDataView';
import { ReportsView } from '@/components/ReportsView';
import { QrPrintView } from '@/components/QrPrintView';
import { AuditLogsView } from '@/components/AuditLogsView';
import { UsersView } from '@/components/UsersView';
import {
  Activity,
  ArrowDownLeft,
  Boxes,
  Building2,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  ClipboardList,
  Database,
  FileText,
  History,
  Home,
  LogOut,
  Package,
  QrCode,
  Search,
  ShoppingBag,
  Trash2,
  Users,
  Wrench,
} from 'lucide-react';

const NAV_ITEMS: { label: PageId; icon: typeof Home; group: 'main' | 'ops' | 'admin'; superOnly?: boolean }[] = [
  { label: 'Dashboard', icon: Home, group: 'main' },
  { label: 'Pengadaan', icon: ShoppingBag, group: 'main' },
  { label: 'Aset Tetap', icon: Boxes, group: 'main' },
  { label: 'Peminjaman', icon: ArrowDownLeft, group: 'main' },
  { label: 'Perawatan', icon: Wrench, group: 'main' },
  { label: 'Kartu Stok BHP', icon: Package, group: 'main' },
  { label: 'Stock Opname', icon: ClipboardList, group: 'ops' },
  { label: 'Penghapusan', icon: Trash2, group: 'ops' },
  { label: 'Master Data', icon: Database, group: 'ops' },
  { label: 'Laporan', icon: FileText, group: 'ops' },
  { label: 'Cetak QR', icon: QrCode, group: 'ops' },
  { label: 'Audit Log', icon: History, group: 'admin' },
  { label: 'Pengguna & Peran', icon: Users, group: 'admin', superOnly: true },
];

export default function HomePage() {
  const supabase = useMemo(() => createClient(), []);
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [profileName, setProfileName] = useState('');
  const [publicMode, setPublicMode] = useState(false);

  const [page, setPage] = useState<PageId>('Dashboard');
  const [mobileMenu, setMobileMenu] = useState(false);
  const [unitFilter, setUnitFilter] = useState('all');
  const [query, setQuery] = useState('');

  const [units, setUnits] = useState<Unit[]>([]);
  const [assignedUnitIds, setAssignedUnitIds] = useState<string[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [transfers, setTransfers] = useState<AssetTransfer[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [procurements, setProcurements] = useState<Procurement[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [stockBalances, setStockBalances] = useState<StockBalance[]>([]);
  const [stocktakes, setStocktakes] = useState<StocktakeSession[]>([]);
  const [stocktakeLines, setStocktakeLines] = useState<StocktakeLine[]>([]);
  const [stocktakeAssetLines, setStocktakeAssetLines] = useState<StocktakeAssetLine[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceTicket[]>([]);
  const [disposals, setDisposals] = useState<AssetDisposal[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [notificationLogs, setNotificationLogs] = useState<NotificationLog[]>([]);
  const [managed, setManaged] = useState<ManagedProfile[]>([]);
  const [unitAccess, setUnitAccess] = useState<Record<string, string[]>>({});
  const [summary, setSummary] = useState<SummaryRow[]>([]);

  const [selectedQr, setSelectedQr] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needsMigration, setNeedsMigration] = useState(false);

  const effRole = normalizeRole(role);
  const isSuperAdmin = effRole === 'super_admin';
  const canOperate = isSuperAdmin || effRole === 'pj_unit';
  const canStaff = canOperate || effRole === 'staff';

  const loadSession = useCallback(async (current: User | null) => {
    setUser(current);
    setRole(null);
    setProfileName('');
    if (!current) return;
    const { data, error: pError } = await supabase
      .from('profiles')
      .select('role,full_name,is_active')
      .eq('id', current.id)
      .maybeSingle();
    if (pError || !data?.is_active) {
      setError('Profil tidak aktif atau tidak dapat dibaca.');
      return;
    }
    setRole(data.role as AppRole);
    setProfileName(data.full_name || current.email || '');
  }, [supabase]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    let upgradeMissing = false;

    const [
      unitRes,
      sumRes,
    ] = await Promise.all([
      supabase.from('units').select('id,code,name').order('code'),
      supabase.from('public_dashboard_summary').select('*').order('unit_code'),
    ]);

    const unitData = (unitRes.data ?? []) as Unit[];
    setUnits(unitData);
    setSummary((sumRes.data ?? []) as SummaryRow[]);

    if (!user) {
      setLoading(false);
      return;
    }

    // Determine assigned units
    if (role && (normalizeRole(role) === 'pj_unit' || normalizeRole(role) === 'staff') && role !== 'admin') {
      const { data: access } = await supabase.from('user_unit_access').select('unit_id').eq('user_id', user.id);
      setAssignedUnitIds((access ?? []).map((x: { unit_id: string }) => x.unit_id));
    } else {
      setAssignedUnitIds(unitData.map((u) => u.id));
    }

    // Paginated fetches eliminate the 1,000-row / 2,000-row silent truncation bug!
    const [
      assetsRes,
      catRes,
      cgRes,
      locRes,
      supRes,
      loanRes,
      procRes,
      moveRes,
      balRes,
      stRes,
      stLineRes,
      stAssetRes,
      maintRes,
      dispRes,
      tfRes,
      auditRes,
      notifRes,
    ] = await Promise.all([
      fetchAllRows<Asset>((from, to) =>
        supabase
          .from('assets')
          .select('id,unit_id,item_id,procurement_line_id,asset_code,serial_number,acquired_at,acquisition_cost,location_id,custodian_name,is_loanable,condition,status,notes,units(code,name),item_catalog(name,item_code,brand,model),locations(name,code)')
          .order('asset_code')
          .range(from, to),
      ),
      fetchAllRows<CatalogItem>((from, to) =>
        supabase
          .from('item_catalog')
          .select('id,item_code,name,kind,unit_of_measure,minimum_stock,brand,model,specification,status,category_id,requested_unit_id,item_categories(name)')
          .order('name')
          .range(from, to),
      ),
      supabase.from('item_categories').select('id,code,name,kind,is_active').order('name'),
      supabase.from('locations').select('id,unit_id,code,name,parent_location_id,is_active,units(code)').order('code'),
      supabase.from('suppliers').select('id,name,phone,email,tax_id,notes,is_active').order('name'),
      fetchAllRows<Loan>((from, to) =>
        supabase
          .from('asset_loans')
          .select('id,unit_id,asset_id,borrower_name,borrower_user_id,borrower_phone,lender_pj_id,purpose,use_location,use_locations,borrowed_at,due_at,returned_at,initial_condition,return_condition,status,requested_return_at,requested_return_condition,verified_at,verified_by,verified_condition,reject_reason,return_notes,overdue_milestone,user_sla_status,pj_sla_seconds,pj_sla_category,notes,assets(asset_code,is_loanable,item_catalog(name)),units(code)')
          .order('borrowed_at', { ascending: false })
          .range(from, to),
      ),
      fetchAllRows<Procurement>((from, to) =>
        supabase
          .from('procurement_documents')
          .select('id,unit_id,supplier_id,document_number,document_kind,status,budget_year,budget_month,document_date,received_at,total_amount,attachment_path,notes,units(code),suppliers(name),procurement_lines(id,unit_id,description,quantity_ordered,quantity_received,unit_cost,item_id,proposed_item_name,location_id,is_loanable,asset_code_prefix,item_catalog(name,item_code,kind))')
          .order('document_date', { ascending: false, nullsFirst: false })
          .range(from, to),
      ),
      fetchAllRows<StockMovement>((from, to) =>
        supabase
          .from('stock_movements')
          .select('id,unit_id,item_id,location_id,movement_kind,quantity_delta,occurred_at,budget_year,budget_month,reference_type,reference_id,note,item_catalog(name,item_code,unit_of_measure),units(code),locations(name)')
          .order('occurred_at', { ascending: false })
          .range(from, to),
      ),
      supabase.from('stock_balances').select('unit_id,item_id,location_id,balance,movement_count,last_movement_at'),
      supabase.from('stocktake_sessions').select('id,unit_id,title,counted_at,status,notes,submitted_at,approved_at,units(code)').order('counted_at', { ascending: false }),
      supabase.from('stocktake_lines').select('id,unit_id,session_id,item_id,location_id,system_quantity,counted_quantity,note,item_catalog(name,item_code,unit_of_measure),locations(name),stocktake_sessions(title,counted_at,units(code))').order('created_at', { ascending: false }),
      supabase.from('stocktake_asset_lines').select('id,unit_id,session_id,asset_id,expected_location_id,found_location_id,system_condition,counted_condition,check_status,checked_at,note,assets(asset_code,item_catalog(name)),expected_loc:locations!stocktake_asset_lines_expected_location_id_fkey(name),found_loc:locations!stocktake_asset_lines_found_location_id_fkey(name)'),
      supabase.from('asset_maintenance').select('id,unit_id,asset_id,serviced_at,maintenance_type,status,outcome,source_loan_id,estimated_cost,cost,technician,before_condition,after_condition,completed_at,photo_path,notes,assets(asset_code,status,item_catalog(name)),units(code)').order('serviced_at', { ascending: false }),
      supabase.from('asset_disposals').select('id,unit_id,asset_id,disposed_at,reason,method,book_value,notes,status,rejection_reason,attachment_path,approved_at,assets(asset_code,acquisition_cost,item_catalog(name)),units(code)').order('disposed_at', { ascending: false }),
      supabase.from('asset_transfers').select('id,asset_id,from_unit_id,to_unit_id,from_location_id,to_location_id,from_custodian,to_custodian,from_is_loanable,to_is_loanable,reason,transferred_at,assets(asset_code,item_catalog(name)),from_unit:units!asset_transfers_from_unit_id_fkey(code),to_unit:units!asset_transfers_to_unit_id_fkey(code),from_loc:locations!asset_transfers_from_location_id_fkey(name),to_loc:locations!asset_transfers_to_location_id_fkey(name)').order('transferred_at', { ascending: false }),
      supabase.from('audit_logs').select('id,unit_id,actor_id,action,entity_type,entity_id,before_data,after_data,created_at,units(code)').order('created_at', { ascending: false }).limit(200),
      supabase.from('notification_logs').select('*').order('created_at', { ascending: false }).limit(150),
    ]);

    // Check graceful fallback if migration 005/006 hasn't been run on connected Supabase DB
    if (
      isSchemaUpgradeMissingError(assetsRes.error) ||
      isSchemaUpgradeMissingError(balRes.error) ||
      isSchemaUpgradeMissingError(loanRes.error) ||
      isSchemaUpgradeMissingError(tfRes.error)
    ) {
      upgradeMissing = true;
    }

    if (assetsRes.error && isSchemaUpgradeMissingError(assetsRes.error)) {
      const legacyAssets = await fetchAllRows<Asset>((from, to) =>
        supabase
          .from('assets')
          .select('id,unit_id,item_id,asset_code,serial_number,acquired_at,acquisition_cost,location_id,custodian_name,condition,status,notes,units(code,name),item_catalog(name,item_code),locations(name)')
          .order('asset_code')
          .range(from, to),
      );
      setAssets(legacyAssets.data);
    } else {
      setAssets(assetsRes.data);
    }

    if (loanRes.error && isSchemaUpgradeMissingError(loanRes.error)) {
      const legacyLoans = await fetchAllRows<Loan>((from, to) =>
        supabase
          .from('asset_loans')
          .select('id,unit_id,asset_id,borrower_name,purpose,use_location,borrowed_at,due_at,returned_at,return_condition,notes,assets(asset_code,item_catalog(name)),units(code)')
          .order('borrowed_at', { ascending: false })
          .range(from, to),
      );
      setLoans(legacyLoans.data);
    } else {
      setLoans(loanRes.data);
    }

    if (procRes.error && isSchemaUpgradeMissingError(procRes.error)) {
      const legacyProc = await fetchAllRows<Procurement>((from, to) =>
        supabase
          .from('procurement_documents')
          .select('id,unit_id,supplier_id,document_number,document_kind,status,document_date,received_at,total_amount,notes,units(code),suppliers(name),procurement_lines(id,description,quantity_ordered,quantity_received,unit_cost,item_id)')
          .order('document_date', { ascending: false, nullsFirst: false })
          .range(from, to),
      );
      setProcurements(legacyProc.data);
    } else {
      setProcurements(procRes.data);
    }

    if (maintRes.error && isSchemaUpgradeMissingError(maintRes.error)) {
      const legacyMaint = await supabase
        .from('asset_maintenance')
        .select('id,unit_id,asset_id,serviced_at,maintenance_type,cost,technician,notes,assets(asset_code,item_catalog(name)),units(code)')
        .order('serviced_at', { ascending: false });
      setMaintenance((legacyMaint.data ?? []) as unknown as MaintenanceTicket[]);
    } else {
      setMaintenance((maintRes.data ?? []) as unknown as MaintenanceTicket[]);
    }

    setCatalog(catRes.data);
    setCategories((cgRes.data ?? []) as Category[]);
    setLocations((locRes.data ?? []) as unknown as Location[]);
    setSuppliers((supRes.data ?? []) as Supplier[]);
    setMovements(moveRes.data);

    // If SQL view stock_balances doesn't exist yet, fall back cleanly to paginated movements summation
    if (balRes.error) {
      const map = new Map<string, StockBalance>();
      for (const m of moveRes.data) {
        const key = `${m.unit_id}:${m.item_id}:${m.location_id ?? ''}`;
        const prev = map.get(key);
        map.set(key, {
          unit_id: m.unit_id,
          item_id: m.item_id,
          location_id: m.location_id ?? null,
          balance: (prev?.balance ?? 0) + Number(m.quantity_delta || 0),
        });
      }
      setStockBalances(Array.from(map.values()));
    } else {
      setStockBalances((balRes.data ?? []) as StockBalance[]);
    }

    setStocktakes((stRes.data ?? []) as unknown as StocktakeSession[]);
    setStocktakeLines((stLineRes.data ?? []) as unknown as StocktakeLine[]);
    setStocktakeAssetLines((stAssetRes.data ?? []) as unknown as StocktakeAssetLine[]);
    setDisposals((dispRes.data ?? []) as unknown as AssetDisposal[]);
    setTransfers((tfRes.data ?? []) as unknown as AssetTransfer[]);
    setAuditLogs((auditRes.data ?? []) as unknown as AuditLog[]);
    setNotificationLogs((notifRes.data ?? []) as NotificationLog[]);

    if (role === 'super_admin') {
      const { data: pData, error: pErr } = await supabase
        .from('profiles')
        .select('id,email,full_name,phone,role,is_active')
        .order('email');
      if (pErr && isSchemaUpgradeMissingError(pErr)) {
        const { data: legacyP } = await supabase.from('profiles').select('id,email,full_name,role,is_active').order('email');
        setManaged((legacyP ?? []) as ManagedProfile[]);
      } else {
        setManaged((pData ?? []) as ManagedProfile[]);
      }
      const { data: access } = await supabase.from('user_unit_access').select('user_id,unit_id');
      const map: Record<string, string[]> = {};
      for (const row of access ?? []) (map[row.user_id] ??= []).push(row.unit_id);
      setUnitAccess(map);
    }

    setNeedsMigration(upgradeMissing);
    setLoading(false);
  }, [supabase, user, role]);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => loadSession(data.session?.user ?? null));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => {
      window.setTimeout(() => void loadSession(session?.user ?? null), 0);
    });
    return () => subscription.unsubscribe();
  }, [supabase, loadSession]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function signOut() {
    const { error: e } = await supabase.auth.signOut();
    if (e) setError(e.message);
    else {
      setUser(null);
      setRole(null);
      setProfileName('');
      setPage('Dashboard');
      setNotice('Anda sudah keluar.');
    }
  }

  const availableUnits = useMemo(
    () => (role === 'user' || role === 'operator' || role === 'pj_unit' || role === 'staff')
      ? units.filter((u) => assignedUnitIds.includes(u.id))
      : units,
    [role, units, assignedUnitIds],
  );

  const belongs = useCallback(
    (unitId: string) => assignedUnitIds.includes(unitId) && (unitFilter === 'all' || unitFilter === unitId),
    [assignedUnitIds, unitFilter],
  );

  const q = query.trim().toLowerCase();
  const filteredAssets = useMemo(
    () => assets.filter((a) => belongs(a.unit_id) && (!q || `${a.asset_code} ${a.item_catalog?.name ?? ''} ${a.serial_number ?? ''} ${a.custodian_name ?? ''} ${a.locations?.name ?? ''}`.toLowerCase().includes(q))),
    [assets, belongs, q],
  );
  const filteredLoans = useMemo(
    () => loans.filter((l) => belongs(l.unit_id) && (!q || `${l.borrower_name} ${l.assets?.asset_code ?? ''} ${l.assets?.item_catalog?.name ?? ''} ${l.purpose ?? ''}`.toLowerCase().includes(q))),
    [loans, belongs, q],
  );
  const filteredProc = useMemo(
    () => procurements.filter((p) => belongs(p.unit_id) && (!q || `${p.document_number ?? ''} ${p.suppliers?.name ?? ''}`.toLowerCase().includes(q))),
    [procurements, belongs, q],
  );
  const filteredMovements = useMemo(
    () => movements.filter((m) => belongs(m.unit_id) && (!q || `${m.item_catalog?.name ?? ''} ${m.note ?? ''} ${m.movement_kind}`.toLowerCase().includes(q))),
    [movements, belongs, q],
  );
  const filteredMaintenance = useMemo(
    () => maintenance.filter((m) => belongs(m.unit_id) && (!q || `${m.assets?.asset_code ?? ''} ${m.maintenance_type} ${m.technician ?? ''}`.toLowerCase().includes(q))),
    [maintenance, belongs, q],
  );
  const filteredStocktakes = useMemo(() => stocktakes.filter((s) => belongs(s.unit_id)), [stocktakes, belongs]);
  const filteredStLines = useMemo(() => stocktakeLines.filter((l) => belongs(l.unit_id)), [stocktakeLines, belongs]);
  const filteredStAssetLines = useMemo(() => stocktakeAssetLines.filter((l) => belongs(l.unit_id)), [stocktakeAssetLines, belongs]);
  const filteredDisposals = useMemo(() => disposals.filter((d) => belongs(d.unit_id)), [disposals, belongs]);
  const filteredTransfers = useMemo(
    () => transfers.filter((t) => belongs(t.from_unit_id) || belongs(t.to_unit_id)),
    [transfers, belongs],
  );
  const filteredAudit = useMemo(
    () => auditLogs.filter((l) => !l.unit_id || belongs(l.unit_id)),
    [auditLogs, belongs],
  );
  const filteredSummary = useMemo(
    () => summary.filter((s) => units.some((u) => u.code === s.unit_code && belongs(u.id))),
    [summary, units, belongs],
  );
  const unitLabel = unitFilter === 'all' ? 'Semua Unit' : units.find((u) => u.id === unitFilter)?.code ?? 'Unit';

  // Auth states
  if (user && !role) {
    return (
      <AuthGate
        supabase={supabase}
        publicMode={false}
        setPublicMode={setPublicMode}
        summary={summary}
        loading={loading}
        error={error}
        notice={notice}
        setError={setError}
        setNotice={setNotice}
        signedInWithoutRole
        onSignOut={() => void signOut()}
      />
    );
  }

  if (!user) {
    return (
      <AuthGate
        supabase={supabase}
        publicMode={publicMode}
        setPublicMode={setPublicMode}
        summary={summary}
        loading={loading}
        error={error}
        notice={notice}
        setError={setError}
        setNotice={setNotice}
      />
    );
  }

  const visibleNav = NAV_ITEMS.filter((n) => !n.superOnly || isSuperAdmin);

  return (
    <main className="app-shell">
      {mobileMenu && <button type="button" className="mobile-scrim" onClick={() => setMobileMenu(false)} aria-label="Tutup menu" />}
      <aside className={`sidebar ${mobileMenu ? 'sidebar-open' : ''}`}>
        <div className="brand-row">
          <div className="brand-mark"><Boxes size={20} /></div>
          <div className="brand-copy"><b>Inventaris</b><small>SEKOLAH · SSOT</small></div>
          <button type="button" className="sidebar-close" onClick={() => setMobileMenu(false)}>×</button>
        </div>

        <label className="unit-switch">
          <Building2 size={16} />
          <select value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)}>
            <option value="all">Semua unit</option>
            {availableUnits.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}
          </select>
          <ChevronDown size={14} />
        </label>

        <p className="nav-label">6 ALUR UTAMA</p>
        <nav className="main-nav">
          {visibleNav.filter((n) => n.group === 'main').map(({ label, icon: Icon }) => (
            <button
              type="button"
              key={label}
              className={`nav-item ${page === label ? 'active' : ''}`}
              onClick={() => { setPage(label); setMobileMenu(false); setQuery(''); }}
            >
              <Icon size={18} /><span>{label}</span>
            </button>
          ))}
        </nav>

        <p className="nav-label pref-label">KONTROL &amp; OUTPUT</p>
        <nav className="main-nav">
          {visibleNav.filter((n) => n.group === 'ops').map(({ label, icon: Icon }) => (
            <button
              type="button"
              key={label}
              className={`nav-item ${page === label ? 'active' : ''}`}
              onClick={() => { setPage(label); setMobileMenu(false); setQuery(''); }}
            >
              <Icon size={18} /><span>{label}</span>
            </button>
          ))}
        </nav>

        <p className="nav-label pref-label">SISTEM &amp; AKSES</p>
        <nav className="main-nav">
          {visibleNav.filter((n) => n.group === 'admin').map(({ label, icon: Icon }) => (
            <button
              type="button"
              key={label}
              className={`nav-item ${page === label ? 'active' : ''}`}
              onClick={() => { setPage(label); setMobileMenu(false); setQuery(''); }}
            >
              <Icon size={18} /><span>{label}</span>
            </button>
          ))}
          <Link href="/scan" className="nav-item">
            <QrCode size={18} /><span>Buka Scanner QR</span>
          </Link>
        </nav>

        <div className="sidebar-user">
          <span className="avatar">{(profileName || user.email || 'U').slice(0, 2).toUpperCase()}</span>
          <span className="user-meta">
            <b>{profileName || user.email}</b>
            <small>{ROLE_LABELS[effRole] ?? 'Viewer'}</small>
          </span>
          <button type="button" title="Keluar" className="logout-icon" onClick={() => void signOut()}>
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <section className="work-area">
        <header className="topbar">
          <button type="button" className="mobile-menu" onClick={() => setMobileMenu(true)} aria-label="Buka menu">☰</button>
          <div className="crumb">Inventaris Sekolah <span>/</span> <b>{page}</b></div>
          <div className="top-actions">
            <label className="searchbox">
              <Search size={16} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari kode, nama, peminjam…" />
            </label>
            <button type="button" className="secondary-btn" onClick={() => void loadAll()} title="Segarkan data">
              <Activity size={16} /> Segarkan
            </button>
          </div>
        </header>

        <div className="page-wrap">
          <div className="page-head">
            <div>
              <p className="eyebrow">SINGLE SOURCE OF TRUTH · SUPABASE ({unitLabel.toUpperCase()})</p>
              <h1>{page}</h1>
            </div>
            <div className="head-actions">
              <span className={`pill ${effRole === 'super_admin' ? 'accent' : effRole === 'pj_unit' ? 'ok' : effRole === 'staff' ? 'violet' : 'neutral'}`}>
                {ROLE_LABELS[effRole]}
              </span>
            </div>
          </div>

          {needsMigration && (
            <div className="notice warn-msg">
              <CircleAlert size={16} />
              <span>
                Database Supabase yang terhubung belum menjalankan migrasi terbaru. Jalankan <span className="mono">005_extend_enums.sql</span> lalu <span className="mono">006_unified_ssot_workflow.sql</span> di Supabase SQL Editor untuk mengaktifkan seluruh transaksi RPC, SQL View saldo BHP, dan trigger audit otomatis.
              </span>
            </div>
          )}
          {error && <div className="notice error-msg"><CircleAlert size={16} />{error}<button type="button" onClick={() => setError('')}>×</button></div>}
          {notice && <div className="notice success-msg"><CheckCircle2 size={16} />{notice}<button type="button" onClick={() => setNotice('')}>×</button></div>}

          {page === 'Dashboard' && (
            <DashboardView
              loading={loading}
              assets={filteredAssets}
              loans={filteredLoans}
              procurements={filteredProc}
              catalog={catalog}
              stockBalances={stockBalances.filter((b) => belongs(b.unit_id))}
              maintenance={filteredMaintenance}
              auditLogs={filteredAudit}
              summary={filteredSummary}
              assignedUnitIds={assignedUnitIds}
              unitFilter={unitFilter}
              onNavigate={setPage}
            />
          )}

          {page === 'Pengadaan' && (
            <ProcurementView
              supabase={supabase}
              procurements={filteredProc}
              units={availableUnits}
              suppliers={suppliers}
              catalog={catalog}
              locations={locations}
              canOperate={canOperate}
              loading={loading}
              onRefresh={loadAll}
              onError={setError}
              onNotice={setNotice}
            />
          )}

          {page === 'Aset Tetap' && (
            <AssetsView
              supabase={supabase}
              assets={filteredAssets}
              transfers={filteredTransfers}
              units={isSuperAdmin ? units : availableUnits}
              locations={locations}
              catalog={catalog}
              canOperate={canOperate}
              isSuperAdmin={isSuperAdmin}
              canStaff={canStaff}
              loading={loading}
              onRefresh={loadAll}
              onError={setError}
              onNotice={setNotice}
              onQuickQr={(id) => {
                setSelectedQr((prev) => (prev.includes(id) ? prev : [...prev, id]));
                setPage('Cetak QR');
              }}
            />
          )}

          {page === 'Peminjaman' && (
            <LoansView
              supabase={supabase}
              loans={filteredLoans}
              assets={filteredAssets}
              units={availableUnits}
              currentUserId={user.id}
              currentUserName={profileName}
              canOperate={canOperate}
              isSuperAdmin={isSuperAdmin}
              canStaff={canStaff}
              loading={loading}
              onRefresh={loadAll}
              onError={setError}
              onNotice={setNotice}
            />
          )}

          {page === 'Perawatan' && (
            <MaintenanceView
              supabase={supabase}
              tickets={filteredMaintenance}
              assets={filteredAssets}
              units={availableUnits}
              canOperate={canOperate}
              canStaff={canStaff}
              loading={loading}
              onRefresh={loadAll}
              onError={setError}
              onNotice={setNotice}
            />
          )}

          {page === 'Kartu Stok BHP' && (
            <ConsumablesView
              supabase={supabase}
              catalog={catalog}
              movements={filteredMovements}
              stockBalances={stockBalances}
              units={availableUnits}
              allUnits={units}
              locations={locations}
              unitFilter={unitFilter}
              canOperate={canOperate}
              loading={loading}
              onRefresh={loadAll}
              onError={setError}
              onNotice={setNotice}
            />
          )}

          {page === 'Stock Opname' && (
            <StocktakeView
              supabase={supabase}
              sessions={filteredStocktakes}
              bhpLines={filteredStLines}
              assetLines={filteredStAssetLines}
              units={availableUnits}
              locations={locations}
              canOperate={canOperate}
              isSuperAdmin={isSuperAdmin}
              loading={loading}
              onRefresh={loadAll}
              onError={setError}
              onNotice={setNotice}
            />
          )}

          {page === 'Penghapusan' && (
            <DisposalsView
              supabase={supabase}
              disposals={filteredDisposals}
              assets={filteredAssets}
              units={availableUnits}
              canOperate={canOperate}
              isSuperAdmin={isSuperAdmin}
              loading={loading}
              onRefresh={loadAll}
              onError={setError}
              onNotice={setNotice}
            />
          )}

          {page === 'Master Data' && (
            <MasterDataView
              supabase={supabase}
              catalog={catalog}
              categories={categories}
              locations={locations.filter((l) => belongs(l.unit_id))}
              suppliers={suppliers}
              units={availableUnits}
              isSuperAdmin={isSuperAdmin}
              canOperate={canOperate}
              onRefresh={loadAll}
              onError={setError}
              onNotice={setNotice}
            />
          )}

          {page === 'Laporan' && (
            <ReportsView
              unitLabel={unitLabel}
              assets={filteredAssets}
              procurements={filteredProc}
              loans={filteredLoans}
              maintenance={filteredMaintenance}
              catalog={catalog}
              stockBalances={stockBalances}
              movements={filteredMovements}
              stocktakes={filteredStocktakes}
              stocktakeLines={filteredStLines}
              unitFilter={unitFilter}
              assignedUnitIds={assignedUnitIds}
            />
          )}

          {page === 'Cetak QR' && (
            <QrPrintView
              assets={filteredAssets}
              allAssets={assets}
              selectedQr={selectedQr}
              setSelectedQr={setSelectedQr}
            />
          )}

          {page === 'Audit Log' && (
            <AuditLogsView
              auditLogs={filteredAudit}
              notificationLogs={notificationLogs.filter((n) => !n.unit_id || belongs(n.unit_id))}
              loading={loading}
            />
          )}

          {page === 'Pengguna & Peran' && (
            <UsersView
              supabase={supabase}
              currentUserId={user.id}
              isSuperAdmin={isSuperAdmin}
              profiles={managed}
              units={units}
              unitAccess={unitAccess}
              onRefresh={loadAll}
              onError={setError}
              onNotice={setNotice}
            />
          )}
        </div>
      </section>
    </main>
  );
}
