import type { AppRole, AssetCondition, TargetRole } from './types';

export const TARGET_ROLES: TargetRole[] = ['super_admin', 'pj_unit', 'staff', 'viewer'];

export function normalizeRole(role: AppRole | string | null | undefined): TargetRole {
  switch (role) {
    case 'super_admin':
      return 'super_admin';
    case 'pj_unit':
    case 'admin':
    case 'operator':
    case 'user':
      return 'pj_unit';
    case 'staff':
      return 'staff';
    case 'viewer':
    case 'global_viewer':
    case 'guest':
    default:
      return 'viewer';
  }
}

export const ROLE_LABELS: Record<string, string> = {
  super_admin: 'Super Admin',
  pj_unit: 'PJ Unit',
  staff: 'Staf / Guru',
  viewer: 'Viewer / Kepsek',
  admin: 'PJ Unit (Admin)',
  operator: 'PJ Unit (Operator)',
  user: 'PJ Unit (User)',
  global_viewer: 'Viewer (Global)',
  guest: 'Viewer (Guest)',
};

export const ROLE_DESCRIPTIONS: Record<TargetRole, string> = {
  super_admin: 'Akses penuh lintas unit, master katalog, persetujuan SO & disposal, audit, dan manajemen pengguna.',
  pj_unit: 'Operasional harian unit yang ditugaskan: pengadaan, aset, verifikasi pengembalian, perawatan, BHP, dan opname.',
  staff: 'Scan QR aset, ajukan peminjaman & pengembalian, serta laporkan kerusakan di unitnya.',
  viewer: 'Akses baca dashboard, laporan resmi, dan riwayat sesuai cakupan unit (Kepsek / Yayasan).',
};

export const CONDITION_OPTIONS: { value: AssetCondition; label: string; tone: 'ok' | 'warn' | 'danger' }[] = [
  { value: 'baik', label: 'Baik', tone: 'ok' },
  { value: 'rusak_ringan', label: 'Rusak Ringan', tone: 'warn' },
  { value: 'rusak_sedang', label: 'Rusak Sedang (Auto Servis)', tone: 'warn' },
  { value: 'rusak_berat', label: 'Rusak Berat (Auto Servis)', tone: 'danger' },
];

export function normalizeCondition(raw: string | null | undefined): AssetCondition {
  const v = String(raw ?? 'baik').toLowerCase().trim().replace(/\s+/g, '_');
  if (v === 'rusak_ringan' || v === 'minor') return 'rusak_ringan';
  if (v === 'rusak_sedang' || v === 'moderate' || v === 'perlu_perbaikan') return 'rusak_sedang';
  if (v === 'rusak_berat' || v === 'berat' || v === 'severe' || v === 'tidak_layak') return 'rusak_berat';
  return 'baik';
}

export const CONDITION_LABELS: Record<string, string> = {
  baik: 'Baik',
  rusak_ringan: 'Rusak Ringan',
  rusak_sedang: 'Rusak Sedang',
  rusak_berat: 'Rusak Berat',
};

export const STATUS_LABELS: Record<string, string> = {
  available: 'Tersedia (Pool)',
  in_use: 'Terpasang',
  loaned: 'Dipinjam',
  in_repair: 'Perawatan',
  retired: 'Usul Hapus',
  disposed: 'Dihapus',
  lost: 'Hilang',
  // Loans
  active: 'Dipinjam',
  overdue: 'Terlambat',
  return_requested: 'Menunggu Verifikasi PJ',
  returned: 'Dikembalikan',
  rejected: 'Ditolak',
  // Documents & Stocktake
  draft: 'Draft',
  pending_review: 'Menunggu Tinjauan',
  partially_received: 'Diterima Sebagian',
  received: 'Diterima',
  cancelled: 'Dibatalkan',
  in_progress: 'Berjalan',
  submitted: 'Diajukan',
  approved: 'Disetujui',
  // Maintenance & Disposal
  open: 'Terbuka',
  completed: 'Selesai',
  pending: 'Menunggu Persetujuan',
  repaired: 'Normal (Diperbaiki)',
  // Catalog
  archived: 'Arsip',
  // Stocktake Asset
  found: 'Ada',
  moved: 'Pindah Ruang',
  missing: 'Hilang',
};

export function statusTone(status: string): 'ok' | 'accent' | 'violet' | 'warn' | 'danger' | 'neutral' {
  switch (status) {
    case 'available':
    case 'returned':
    case 'approved':
    case 'received':
    case 'completed':
    case 'repaired':
    case 'active':
    case 'found':
      return 'ok';
    case 'in_use':
    case 'submitted':
    case 'partially_received':
      return 'accent';
    case 'loaned':
      return 'violet';
    case 'return_requested':
    case 'in_repair':
    case 'overdue':
    case 'pending_review':
    case 'pending':
    case 'open':
    case 'in_progress':
    case 'moved':
    case 'rusak_ringan':
    case 'rusak_sedang':
      return 'warn';
    case 'retired':
    case 'disposed':
    case 'lost':
    case 'rejected':
    case 'missing':
    case 'rusak_berat':
    case 'cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
}

export const MOVEMENT_LABELS: Record<string, { label: string; sign: '+' | '-' | '±' }> = {
  receipt: { label: 'Penerimaan', sign: '+' },
  issue: { label: 'Pengeluaran', sign: '-' },
  adjustment: { label: 'Penyesuaian Opname', sign: '±' },
  transfer_in: { label: 'Transfer Masuk', sign: '+' },
  transfer_out: { label: 'Transfer Keluar', sign: '-' },
};

export const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
