'use client';

import { useMemo, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Modal } from './Modal';
import { CONDITION_LABELS, CONDITION_OPTIONS, STATUS_LABELS, normalizeCondition, statusTone } from '@/lib/constants';
import { exportCsv } from '@/lib/export';
import { evaluatePjSla, evaluateUserSla, formatDuration, pjCategoryLabel } from '@/lib/sla';
import { fmtDateTime, nowLocalInput } from '@/lib/validation';
import type { Asset, AssetCondition, Loan, Unit } from '@/lib/types';
import { CheckCircle2, Clock, Download, Plus, Send, ShieldAlert, Undo2, XCircle } from 'lucide-react';

type LoansViewProps = {
  supabase: SupabaseClient;
  loans: Loan[];
  assets: Asset[];
  units: Unit[];
  currentUserId: string | null;
  currentUserName: string;
  canOperate: boolean;
  isSuperAdmin: boolean;
  canStaff: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
};

export function LoansView({
  supabase,
  loans,
  assets,
  units,
  currentUserId,
  currentUserName,
  canOperate,
  isSuperAdmin,
  canStaff,
  loading,
  onRefresh,
  onError,
  onNotice,
}: LoansViewProps) {
  const [tab, setTab] = useState<'active' | 'verify' | 'history' | 'sla'>('active');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [returnLoan, setReturnLoan] = useState<Loan | null>(null);
  const [verifyLoan, setVerifyLoan] = useState<Loan | null>(null);
  const [saving, setSaving] = useState(false);

  // Checkout state (1–5 multi-locations, Pool assets only)
  const [co, setCo] = useState({
    unit_id: units[0]?.id ?? '',
    asset_id: '',
    borrower_name: currentUserName,
    borrower_phone: '',
    purpose: '',
    locations: [''] as string[],
    due_at: '',
    initial_condition: 'baik' as AssetCondition,
    notes: '',
  });

  // Request return state
  const [retCond, setRetCond] = useState<AssetCondition>('baik');
  const [retNotes, setRetNotes] = useState('');

  // Verify return state
  const [verApproved, setVerApproved] = useState(true);
  const [verCond, setVerCond] = useState<AssetCondition>('baik');
  const [verNotes, setVerNotes] = useState('');
  const [verRejectReason, setVerRejectReason] = useState('');

  // Interactive SLA simulator state (matches blueprint)
  const [simPlan, setSimPlan] = useState('2026-12-26T14:00');
  const [simReq, setSimReq] = useState('2026-12-26T13:45');
  const [simProc, setSimProc] = useState('2026-12-26T14:20');

  const poolAvailable = useMemo(
    () =>
      assets.filter(
        (a) =>
          a.status === 'available' &&
          (a.is_loanable !== false) &&
          (!co.unit_id || a.unit_id === co.unit_id),
      ),
    [assets, co.unit_id],
  );

  const activeLoans = useMemo(
    () => loans.filter((l) => !l.returned_at && l.status !== 'cancelled' && l.status !== 'return_requested'),
    [loans],
  );
  const pendingVerify = useMemo(
    () => loans.filter((l) => !l.returned_at && l.status === 'return_requested'),
    [loans],
  );
  const returnedLoans = useMemo(() => loans.filter((l) => !!l.returned_at || l.status === 'returned'), [loans]);

  const slaSummary = useMemo(() => {
    const uEval = loans.filter((l) => l.user_sla_status === 'on_time' || l.user_sla_status === 'late');
    const uOk = uEval.filter((l) => l.user_sla_status === 'on_time').length;
    const pEval = loans.filter((l) => l.pj_sla_seconds != null);
    const pAvg = pEval.length ? (pEval.reduce((s, l) => s + Number(l.pj_sla_seconds || 0), 0) / pEval.length) * 1000 : null;
    const buckets = {
      cepat: pEval.filter((l) => l.pj_sla_category === 'cepat').length,
      normal: pEval.filter((l) => l.pj_sla_category === 'normal').length,
      lambat: pEval.filter((l) => l.pj_sla_category === 'lambat').length,
      sangat_lambat: pEval.filter((l) => l.pj_sla_category === 'sangat_lambat').length,
    };
    return { uTotal: uEval.length, uOk, uLate: uEval.length - uOk, pTotal: pEval.length, pAvg, buckets };
  }, [loans]);

  const simUserRes = useMemo(() => evaluateUserSla(simPlan, simReq), [simPlan, simReq]);
  const simPjRes = useMemo(() => evaluatePjSla(simReq, simProc), [simReq, simProc]);

  function displayLoanStatus(l: Loan): string {
    if (l.returned_at || l.status === 'returned') return 'returned';
    if (l.status === 'return_requested') return 'return_requested';
    if (l.due_at && new Date(l.due_at).getTime() < Date.now()) return 'overdue';
    return l.status || 'active';
  }

  async function notifyServer(payload: {
    target?: string | null;
    message: string;
    event_type: string;
    unit_id: string;
    reference_id: string;
  }) {
    try {
      await fetch('/api/notifications/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'whatsapp',
          target: payload.target ?? '',
          message: payload.message,
          event_type: payload.event_type,
          unit_id: payload.unit_id,
          reference_type: 'asset_loan',
          reference_id: payload.reference_id,
        }),
      });
    } catch {
      // Non-blocking notification failure; DB transaction already committed.
    }
  }

  async function submitCheckout(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError('');
    const locs = co.locations.map((s) => s.trim()).filter(Boolean).slice(0, 5);
    const { data: loanId, error } = await supabase.rpc('checkout_loan', {
      p_asset_id: co.asset_id,
      p_borrower_name: co.borrower_name.trim(),
      p_borrower_phone: co.borrower_phone.trim() || null,
      p_purpose: co.purpose.trim() || null,
      p_use_locations: locs.length ? locs : null,
      p_due_at: co.due_at ? new Date(co.due_at).toISOString() : null,
      p_initial_condition: co.initial_condition,
      p_notes: co.notes.trim() || null,
      p_borrower_user_id: null,
    });
    if (error) onError(error.message);
    else {
      const assetObj = assets.find((a) => a.id === co.asset_id);
      if (co.borrower_phone && loanId) {
        void notifyServer({
          target: co.borrower_phone,
          event_type: 'loan_checkout',
          unit_id: co.unit_id,
          reference_id: String(loanId),
          message: `Peminjaman tercatat: ${assetObj?.asset_code ?? ''} ${assetObj?.item_catalog?.name ?? ''}. Lokasi: ${locs.join(', ') || '-'}. Rencana kembali: ${co.due_at ? fmtDateTime(new Date(co.due_at).toISOString()) : '-'}.`,
        });
      }
      setCheckoutOpen(false);
      onNotice('Peminjaman dicatat & aset dikunci menjadi Dipinjam (checkout_loan).');
      await onRefresh();
    }
    setSaving(false);
  }

  async function submitRequestReturn(e: FormEvent) {
    e.preventDefault();
    if (!returnLoan) return;
    setSaving(true);
    onError('');
    const { data, error } = await supabase.rpc('request_return', {
      p_loan_id: returnLoan.id,
      p_reported_condition: retCond,
      p_notes: retNotes.trim() || null,
    });
    if (error) onError(error.message);
    else {
      const res = data as { user_sla_status?: string } | null;
      setReturnLoan(null);
      onNotice(
        `Pengembalian diajukan! SLA Peminjam terkunci: ${res?.user_sla_status === 'late' ? 'Terlambat' : 'Tepat Waktu'}. Menunggu verifikasi fisik PJ.`,
      );
      await onRefresh();
    }
    setSaving(false);
  }

  async function submitVerify(e: FormEvent) {
    e.preventDefault();
    if (!verifyLoan) return;
    setSaving(true);
    onError('');
    const { data, error } = await supabase.rpc('verify_return', {
      p_loan_id: verifyLoan.id,
      p_approved: verApproved,
      p_verified_condition: verCond,
      p_notes: verNotes.trim() || null,
      p_reject_reason: verApproved ? null : verRejectReason.trim(),
    });
    if (error) onError(error.message);
    else {
      const res = data as {
        approved?: boolean;
        maintenance_ticket_id?: string | null;
        pj_sla_category?: string;
      } | null;
      setVerifyLoan(null);
      if (!res?.approved) {
        onNotice('Pengembalian ditolak dengan alasan tercatat; aset kembali berstatus Dipinjam.');
      } else if (res.maintenance_ticket_id) {
        onNotice(
          `Verifikasi selesai (SLA PJ: ${pjCategoryLabel(res.pj_sla_category)}). Kondisi rusak terdeteksi — tiket Perawatan DIBUAT OTOMATIS!`,
        );
      } else {
        onNotice(`Verifikasi fisik disetujui (SLA PJ: ${pjCategoryLabel(res.pj_sla_category)}). Aset kembali tersedia di Pool.`);
      }
      await onRefresh();
    }
    setSaving(false);
  }

  function renderLoanRows(rows: Loan[], mode: 'active' | 'verify' | 'history') {
    if (!rows.length) {
      return (
        <tr>
          <td colSpan={8} className="empty-state">
            {loading
              ? 'Memuat data peminjaman…'
              : mode === 'verify'
              ? 'Tidak ada pengajuan kembali yang menunggu verifikasi PJ.'
              : 'Tidak ada data peminjaman pada tab ini.'}
          </td>
        </tr>
      );
    }
    return rows.map((l) => {
      const st = displayLoanStatus(l);
      const isOwnerPj = isSuperAdmin || canOperate || (l.lender_pj_id && l.lender_pj_id === currentUserId);
      const locsText = l.use_locations?.length ? l.use_locations.join(', ') : l.use_location || '—';
      return (
        <tr key={l.id}>
          <td>
            <b>{l.assets?.item_catalog?.name ?? '—'}</b>
            <small className="mono">{l.assets?.asset_code ?? '—'}</small>
          </td>
          <td>{l.units?.code ?? '—'}</td>
          <td>
            <b>{l.borrower_name}</b>
            <small>{l.borrower_phone || l.purpose || '—'}</small>
          </td>
          <td>{locsText}</td>
          <td>
            {fmtDateTime(l.borrowed_at)}
            <small>Batas: {fmtDateTime(l.due_at)}</small>
          </td>
          <td>
            <span className={`pill ${statusTone(st)}`}>{STATUS_LABELS[st] ?? st}</span>
            {l.reject_reason && <small style={{ color: '#b82936' }}>Ditolak: {l.reject_reason}</small>}
          </td>
          <td>
            {mode === 'history' ? (
              <>
                <span className={`pill ${l.user_sla_status === 'late' ? 'danger' : 'ok'}`}>
                  User: {l.user_sla_status === 'late' ? 'Terlambat' : l.user_sla_status === 'on_time' ? 'Tepat' : '—'}
                </span>
                <small>
                  PJ: {pjCategoryLabel(l.pj_sla_category)}
                  {l.pj_sla_seconds != null ? ` (${formatDuration(l.pj_sla_seconds * 1000)})` : ''}
                </small>
              </>
            ) : (
              <>
                <small>Awal: {CONDITION_LABELS[normalizeCondition(l.initial_condition)]}</small>
                {l.requested_return_condition && (
                  <small>Lapor: {CONDITION_LABELS[normalizeCondition(l.requested_return_condition)]}</small>
                )}
              </>
            )}
          </td>
          <td className="actions">
            {mode === 'active' && canStaff && (
              <button
                type="button"
                className="small-btn accent"
                onClick={() => {
                  setRetCond(normalizeCondition(l.initial_condition));
                  setRetNotes('');
                  setReturnLoan(l);
                }}
              >
                <Undo2 size={13} /> Ajukan Kembali
              </button>
            )}
            {mode === 'verify' && isOwnerPj && (
              <button
                type="button"
                className="small-btn ok"
                onClick={() => {
                  setVerApproved(true);
                  setVerCond(normalizeCondition(l.requested_return_condition || l.initial_condition));
                  setVerNotes('');
                  setVerRejectReason('');
                  setVerifyLoan(l);
                }}
              >
                <CheckCircle2 size={13} /> Verifikasi PJ
              </button>
            )}
            {mode === 'active' && isOwnerPj && (
              <button
                type="button"
                onClick={() => {
                  setVerApproved(true);
                  setVerCond('baik');
                  setVerNotes('Verifikasi langsung oleh PJ');
                  setVerRejectReason('');
                  setVerifyLoan(l);
                }}
              >
                Verifikasi Langsung
              </button>
            )}
            {mode === 'history' && (
              <small>{CONDITION_LABELS[normalizeCondition(l.verified_condition || l.return_condition)]}</small>
            )}
          </td>
        </tr>
      );
    });
  }

  return (
    <>
      <div className="subtabs">
        <button type="button" className={tab === 'active' ? 'active' : ''} onClick={() => setTab('active')}>
          Sedang Dipinjam ({activeLoans.length})
        </button>
        <button type="button" className={tab === 'verify' ? 'active' : ''} onClick={() => setTab('verify')}>
          Menunggu Verifikasi PJ ({pendingVerify.length})
        </button>
        <button type="button" className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>
          Riwayat Selesai ({returnedLoans.length})
        </button>
        <button type="button" className={tab === 'sla' ? 'active' : ''} onClick={() => setTab('sla')}>
          Kinerja &amp; Simulator SLA
        </button>
      </div>

      {tab !== 'sla' && (
        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>
                {tab === 'active'
                  ? 'Peminjaman Aktif & Overdue'
                  : tab === 'verify'
                  ? 'Panel Verifikasi Fisik PJ Pemberi'
                  : 'Riwayat Peminjaman & Skor SLA'}
              </h2>
              <p>
                {tab === 'verify'
                  ? 'PJ dapat mengoreksi kondisi. Jika rusak sedang/berat, tiket Perawatan otomatis dibuat.'
                  : 'Alur 2-tahap: Peminjam klik Ajukan Kembali (kunci SLA User) → PJ Verifikasi Fisik (hitung SLA PJ).'}
              </p>
            </div>
            <div className="head-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() =>
                  exportCsv(
                    loans.map((l) => ({
                      aset: l.assets?.asset_code,
                      nama: l.assets?.item_catalog?.name,
                      unit: l.units?.code,
                      peminjam: l.borrower_name,
                      lokasi: l.use_locations?.join('; ') || l.use_location,
                      pinjam: l.borrowed_at,
                      batas: l.due_at,
                      ajukan_kembali: l.requested_return_at,
                      verifikasi_pj: l.verified_at,
                      status: STATUS_LABELS[displayLoanStatus(l)] ?? l.status,
                      kondisi_akhir: l.verified_condition || l.return_condition,
                      sla_user: l.user_sla_status,
                      sla_pj: l.pj_sla_category,
                    })),
                    'peminjaman-sla.csv',
                  )
                }
              >
                <Download size={15} /> CSV
              </button>
              {canOperate && (
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    setCo({
                      unit_id: units[0]?.id ?? '',
                      asset_id: '',
                      borrower_name: '',
                      borrower_phone: '',
                      purpose: '',
                      locations: [''],
                      due_at: nowLocalInput(),
                      initial_condition: 'baik',
                      notes: '',
                    });
                    setCheckoutOpen(true);
                  }}
                >
                  <Plus size={15} /> Pinjamkan Aset
                </button>
              )}
            </div>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>ASET</th>
                  <th>UNIT</th>
                  <th>PEMINJAM</th>
                  <th>LOKASI PAKAI</th>
                  <th>WAKTU</th>
                  <th>STATUS</th>
                  <th>{tab === 'history' ? 'SKOR SLA' : 'KONDISI'}</th>
                  <th>AKSI</th>
                </tr>
              </thead>
              <tbody>
                {renderLoanRows(
                  tab === 'active' ? activeLoans : tab === 'verify' ? pendingVerify : returnedLoans,
                  tab,
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'sla' && (
        <>
          <div className="stat-grid">
            <article className="stat-card">
              <span>Peminjam Tepat Waktu</span>
              <strong>{slaSummary.uTotal ? `${Math.round((slaSummary.uOk / slaSummary.uTotal) * 100)}%` : '—'}</strong>
              <small>{slaSummary.uOk} tepat · {slaSummary.uLate} terlambat</small>
            </article>
            <article className="stat-card">
              <span>Rata-rata Respon PJ</span>
              <strong>{slaSummary.pAvg != null ? formatDuration(slaSummary.pAvg) : '—'}</strong>
              <small>{slaSummary.pTotal} verifikasi dievaluasi</small>
            </article>
            <article className="stat-card">
              <span>Respon Cepat / Normal</span>
              <strong>{slaSummary.buckets.cepat + slaSummary.buckets.normal}</strong>
              <small>{slaSummary.buckets.cepat} cepat (≤1j) · {slaSummary.buckets.normal} normal (≤6j)</small>
            </article>
            <article className="stat-card">
              <span>Respon Lambat / Sangat Lambat</span>
              <strong>{slaSummary.buckets.lambat + slaSummary.buckets.sangat_lambat}</strong>
              <small>{slaSummary.buckets.lambat} lambat · {slaSummary.buckets.sangat_lambat} &gt;24j</small>
            </article>
          </div>

          <section className="panel">
            <div className="panel-top">
              <div>
                <h2>Simulator Rumus Keadilan SLA</h2>
                <p>Uji perhitungan SLA Peminjam (K vs G) dan Respon PJ (M − K) sebagaimana blueprint.</p>
              </div>
              <div className="head-actions">
                <button type="button" className="small-btn" onClick={() => { setSimPlan('2026-12-26T14:00'); setSimReq('2026-12-26T13:45'); setSimProc('2026-12-26T14:20'); }}>Tepat &amp; PJ Cepat</button>
                <button type="button" className="small-btn" onClick={() => { setSimPlan('2026-12-26T14:00'); setSimReq('2026-12-26T13:50'); setSimProc('2026-12-26T21:30'); }}>User Tepat, PJ Lambat</button>
                <button type="button" className="small-btn" onClick={() => { setSimPlan('2026-12-26T14:00'); setSimReq('2026-12-26T16:30'); setSimProc('2026-12-26T16:50'); }}>User Telat, PJ Cepat</button>
              </div>
            </div>
            <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              <label>Rencana Kembali (G)<input type="datetime-local" value={simPlan} onChange={(e) => setSimPlan(e.target.value)} /></label>
              <label>Permintaan Kembali (K)<input type="datetime-local" value={simReq} onChange={(e) => setSimReq(e.target.value)} /></label>
              <label>Verifikasi PJ (M)<input type="datetime-local" value={simProc} onChange={(e) => setSimProc(e.target.value)} /></label>
            </div>
            <div className="sla-result-grid">
              <div className="metric-card">
                <small><Clock size={13} /> Ketepatan Peminjam (K vs G)</small>
                <strong className={`tone-${simUserRes.status === 'on_time' ? 'ok' : 'danger'}`}>{simUserRes.label}</strong>
                <span>{simUserRes.detail}</span>
              </div>
              <div className="metric-card">
                <small><ShieldAlert size={13} /> Kecepatan Respon PJ (M − K)</small>
                <strong className={`tone-${simPjRes.tone}`}>{simPjRes.label}</strong>
                <span>{simPjRes.detail}</span>
              </div>
            </div>
          </section>
        </>
      )}

      {checkoutOpen && (
        <Modal eyebrow="RPC ATOMIK · checkout_loan()" title="Serah Terima Peminjaman (Pool)" onClose={() => setCheckoutOpen(false)}>
          <form onSubmit={submitCheckout}>
            <div className="form-grid">
              <label>
                Unit
                <select value={co.unit_id} required onChange={(e) => setCo((v) => ({ ...v, unit_id: e.target.value, asset_id: '' }))}>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}</option>)}
                </select>
              </label>
              <label>
                Aset Pool Tersedia ({poolAvailable.length})
                <select value={co.asset_id} required onChange={(e) => setCo((v) => ({ ...v, asset_id: e.target.value }))}>
                  <option value="">Pilih aset…</option>
                  {poolAvailable.map((a) => <option key={a.id} value={a.id}>{a.asset_code} · {a.item_catalog?.name ?? ''}</option>)}
                </select>
              </label>
              <label>Nama Peminjam<input required value={co.borrower_name} onChange={(e) => setCo((v) => ({ ...v, borrower_name: e.target.value }))} /></label>
              <label>No. WhatsApp (untuk notif)<input value={co.borrower_phone} placeholder="0812..." onChange={(e) => setCo((v) => ({ ...v, borrower_phone: e.target.value }))} /></label>
              <label>Keperluan<input value={co.purpose} onChange={(e) => setCo((v) => ({ ...v, purpose: e.target.value }))} /></label>
              <label>Rencana Kembali (G)<input type="datetime-local" value={co.due_at} onChange={(e) => setCo((v) => ({ ...v, due_at: e.target.value }))} /></label>
              <label>
                Kondisi Awal
                <select value={co.initial_condition} onChange={(e) => setCo((v) => ({ ...v, initial_condition: e.target.value as AssetCondition }))}>
                  {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <div className="span-2">
                <div className="lines-head">
                  <span className="subtle"><b>Lokasi Penggunaan</b> (1–5 ruang)</span>
                  {co.locations.length < 5 && (
                    <button type="button" className="small-btn" onClick={() => setCo((v) => ({ ...v, locations: [...v.locations, ''] }))}>
                      <Plus size={12} /> Tambah Lokasi
                    </button>
                  )}
                </div>
                <div className="multi-loc-list">
                  {co.locations.map((loc, idx) => (
                    <div className="scan-input-row" key={idx}>
                      <input
                        value={loc}
                        placeholder={`Lokasi ${idx + 1} (mis. R. 11 IPA 2)`}
                        onChange={(e) => setCo((v) => ({ ...v, locations: v.locations.map((x, i) => (i === idx ? e.target.value : x)) }))}
                      />
                      {co.locations.length > 1 && (
                        <button type="button" className="secondary-btn" onClick={() => setCo((v) => ({ ...v, locations: v.locations.filter((_, i) => i !== idx) }))}>×</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              <label className="span-2">Catatan<textarea value={co.notes} onChange={(e) => setCo((v) => ({ ...v, notes: e.target.value }))} /></label>
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setCheckoutOpen(false)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Memproses…' : 'Serahkan Aset'}</button>
            </div>
          </form>
        </Modal>
      )}

      {returnLoan && (
        <Modal eyebrow="TAHAP 1 · request_return()" title={`Ajukan Kembali · ${returnLoan.assets?.asset_code ?? ''}`} onClose={() => setReturnLoan(null)}>
          <form onSubmit={submitRequestReturn}>
            <p className="notice info-msg">
              Mengklik kirim akan <b>mengunci waktu permintaan kembali (K)</b> untuk menilai ketepatan peminjam secara adil, dan mengirim notifikasi ke PJ Pemberi.
            </p>
            <div className="form-grid">
              <label className="span-2">
                Kondisi Barang Menurut Peminjam
                <select value={retCond} onChange={(e) => setRetCond(e.target.value as AssetCondition)}>
                  {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="span-2">Catatan / Kelengkapan<textarea value={retNotes} onChange={(e) => setRetNotes(e.target.value)} placeholder="Mis. Remote & kabel HDMI lengkap." /></label>
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setReturnLoan(null)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}><Send size={14} /> {saving ? 'Mengirim…' : 'Ajukan Kembali'}</button>
            </div>
          </form>
        </Modal>
      )}

      {verifyLoan && (
        <Modal eyebrow="TAHAP 2 · verify_return()" title={`Verifikasi Fisik PJ · ${verifyLoan.assets?.asset_code ?? ''}`} onClose={() => setVerifyLoan(null)}>
          <form onSubmit={submitVerify}>
            <div className="verify-decision">
              <button type="button" className={`decision-btn ${verApproved ? 'ok active' : ''}`} onClick={() => setVerApproved(true)}>
                <CheckCircle2 size={16} /> Setujui Pengembalian
              </button>
              <button type="button" className={`decision-btn ${!verApproved ? 'danger active' : ''}`} onClick={() => setVerApproved(false)}>
                <XCircle size={16} /> Tolak (Kurang / Belum Sesuai)
              </button>
            </div>
            <div className="form-grid" style={{ marginTop: 12 }}>
              {verApproved ? (
                <>
                  <label className="span-2">
                    Kondisi Hasil Cek Fisik PJ (boleh koreksi)
                    <select value={verCond} onChange={(e) => setVerCond(e.target.value as AssetCondition)}>
                      {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  {(verCond === 'rusak_sedang' || verCond === 'rusak_berat') && (
                    <p className="notice warn-msg span-2">
                      Aset akan otomatis berubah menjadi <b>in_repair</b> dan <b>tiket Perawatan akan dibuat otomatis</b>!
                    </p>
                  )}
                  <label className="span-2">Catatan Pemeriksaan PJ<textarea value={verNotes} onChange={(e) => setVerNotes(e.target.value)} /></label>
                </>
              ) : (
                <label className="span-2">
                  Alasan Penolakan (Wajib)
                  <textarea required value={verRejectReason} onChange={(e) => setVerRejectReason(e.target.value)} placeholder="Contoh: Kabel HDMI belum dikembalikan." />
                </label>
              )}
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setVerifyLoan(null)}>Batal</button>
              <button type="submit" className={verApproved ? 'primary-btn' : 'danger-btn'} disabled={saving}>
                {saving ? 'Memproses…' : verApproved ? 'Simpan Verifikasi' : 'Tolak Pengembalian'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
