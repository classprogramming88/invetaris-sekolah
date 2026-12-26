export type UserSlaResult = {
  status: 'on_time' | 'late' | 'pending';
  label: string;
  diffMs: number;
  detail: string;
};

export type PjSlaCategory = 'cepat' | 'normal' | 'lambat' | 'sangat_lambat' | 'invalid';

export type PjSlaResult = {
  category: PjSlaCategory;
  label: string;
  diffMs: number;
  tone: 'ok' | 'accent' | 'warn' | 'danger';
  detail: string;
};

export function formatDuration(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h >= 24) {
    const days = Math.floor(h / 24);
    const remH = h % 24;
    return remH > 0 ? `${days} hari ${remH} jam` : `${days} hari`;
  }
  if (h > 0) return m > 0 ? `${h} jam ${m} menit` : `${h} jam`;
  return `${m} menit`;
}

/**
 * Keadilan SLA (adopsi terbaik dari Web-Peminjaman-Aset GAS):
 * - Ketepatan peminjam diukur dari Permintaan Kembali (K) vs Rencana Kembali (G).
 *   Tidak terpengaruh jika PJ lambat memverifikasi fisik.
 * - Kecepatan respon PJ diukur dari Waktu Verifikasi PJ (M) − Permintaan Kembali (K).
 */
export function evaluateUserSla(dueAt: string | null | undefined, requestedAt: string | null | undefined): UserSlaResult {
  if (!requestedAt) {
    return { status: 'pending', label: 'Belum diajukan', diffMs: 0, detail: 'Menunggu peminjam mengajukan pengembalian.' };
  }
  if (!dueAt) {
    return { status: 'on_time', label: 'Tepat Waktu', diffMs: 0, detail: 'Tidak ada batas waktu pengembalian.' };
  }
  const g = new Date(dueAt).getTime();
  const k = new Date(requestedAt).getTime();
  if (Number.isNaN(g) || Number.isNaN(k)) {
    return { status: 'pending', label: 'Data waktu tidak valid', diffMs: 0, detail: '' };
  }
  if (k <= g) {
    const diff = g - k;
    return {
      status: 'on_time',
      label: 'Tepat Waktu',
      diffMs: diff,
      detail: `Permintaan dikirim ${formatDuration(diff)} sebelum rencana kembali.`,
    };
  }
  const diff = k - g;
  return {
    status: 'late',
    label: `Terlambat ${formatDuration(diff)}`,
    diffMs: diff,
    detail: 'Permintaan kembali melewati rencana kembali (K > G).',
  };
}

export function evaluatePjSla(requestedAt: string | null | undefined, verifiedAt: string | null | undefined): PjSlaResult {
  if (!requestedAt || !verifiedAt) {
    return { category: 'invalid', label: '—', diffMs: 0, tone: 'accent', detail: 'Menunggu verifikasi PJ.' };
  }
  const k = new Date(requestedAt).getTime();
  const m = new Date(verifiedAt).getTime();
  if (Number.isNaN(k) || Number.isNaN(m) || m < k) {
    return {
      category: 'invalid',
      label: 'Waktu tidak valid',
      diffMs: 0,
      tone: 'danger',
      detail: 'Waktu verifikasi PJ (M) harus sesudah permintaan kembali (K).',
    };
  }
  const diff = m - k;
  if (diff <= 3600000) {
    return { category: 'cepat', label: `Cepat (${formatDuration(diff)})`, diffMs: diff, tone: 'ok', detail: 'Respon PJ ≤ 1 jam.' };
  }
  if (diff <= 6 * 3600000) {
    return { category: 'normal', label: `Normal (${formatDuration(diff)})`, diffMs: diff, tone: 'accent', detail: 'Respon PJ 1–6 jam.' };
  }
  if (diff <= 24 * 3600000) {
    return { category: 'lambat', label: `Lambat (${formatDuration(diff)})`, diffMs: diff, tone: 'warn', detail: 'Respon PJ 6–24 jam.' };
  }
  return { category: 'sangat_lambat', label: `Sangat Lambat (${formatDuration(diff)})`, diffMs: diff, tone: 'danger', detail: 'Respon PJ > 24 jam.' };
}

export function pjCategoryLabel(cat: string | null | undefined): string {
  switch (cat) {
    case 'cepat': return 'Cepat';
    case 'normal': return 'Normal';
    case 'lambat': return 'Lambat';
    case 'sangat_lambat': return 'Sangat Lambat';
    default: return '—';
  }
}

export function computeLoanOverdueMilestone(dueAt: string | null | undefined, nowMs = Date.now()): number {
  if (!dueAt) return 0;
  const dueMs = new Date(dueAt).getTime();
  if (Number.isNaN(dueMs) || nowMs <= dueMs) return 0;
  const overdueMs = nowMs - dueMs;
  if (overdueMs >= 24 * 3600000) return 3; // H+1 hari
  if (overdueMs >= 2 * 3600000) return 2;  // +2 jam
  return 1;                                // H+0 lewat jatuh tempo
}
