'use client';

import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Modal } from './Modal';
import { STATUS_LABELS, statusTone } from '@/lib/constants';
import { printOfficialReport } from '@/lib/export';
import { uploadInventoryDoc } from '@/lib/supabase/data';
import { fmtDate, fmtMoney, todayISO } from '@/lib/validation';
import type { Asset, AssetDisposal, Unit } from '@/lib/types';
import { CheckCircle2, FileText, Plus, XCircle } from 'lucide-react';

type DisposalsViewProps = {
  supabase: SupabaseClient;
  disposals: AssetDisposal[];
  assets: Asset[];
  units: Unit[];
  canOperate: boolean;
  isSuperAdmin: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
};

export function DisposalsView({
  supabase,
  disposals,
  assets,
  units,
  canOperate,
  isSuperAdmin,
  loading,
  onRefresh,
  onError,
  onNotice,
}: DisposalsViewProps) {
  const [proposeOpen, setProposeOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [baFile, setBaFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    asset_id: '',
    disposed_at: todayISO(),
    reason: '',
    method: 'Dihapus / Afkir',
    book_value: '0',
    notes: '',
  });

  const eligibleAssets = assets.filter((a) => a.status === 'retired' || a.status === 'lost');

  async function submitProposal(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError('');
    const asset = assets.find((a) => a.id === form.asset_id);
    let attachmentPath: string | null = null;
    if (baFile && asset) {
      const unitCode = units.find((u) => u.id === asset.unit_id)?.code ?? 'GEN';
      const up = await uploadInventoryDoc(supabase, unitCode, 'disposals', baFile);
      if (up.error) { onError(up.error); setSaving(false); return; }
      attachmentPath = up.path;
    }

    const { error } = await supabase.rpc('propose_disposal', {
      p_asset_id: form.asset_id,
      p_disposed_at: form.disposed_at,
      p_reason: form.reason,
      p_method: form.method || null,
      p_book_value: form.book_value === '' ? null : Number(form.book_value),
      p_notes: form.notes || null,
      p_attachment_path: attachmentPath,
    });
    if (error) onError(error.message);
    else {
      setProposeOpen(false);
      setBaFile(null);
      onNotice('Pengajuan penghapusan tercatat. Menunggu persetujuan Super Admin.');
      await onRefresh();
    }
    setSaving(false);
  }

  async function decide(d: AssetDisposal, approved: boolean) {
    let reason: string | null = null;
    if (!approved) {
      reason = window.prompt('Alasan penolakan penghapusan:');
      if (!reason) return;
    } else if (!window.confirm(`Setujui penghapusan ${d.assets?.asset_code ?? 'aset'}? Data aset akan terkunci permanen sebagai disposed (tidak pernah dihapus dari arsip).`)) {
      return;
    }
    const { error } = await supabase.rpc('approve_disposal', {
      p_disposal_id: d.id,
      p_approved: approved,
      p_rejection_reason: reason,
    });
    if (error) onError(error.message);
    else {
      onNotice(approved ? 'Penghapusan disetujui. Aset terkunci permanen (disposed).' : 'Pengajuan penghapusan ditolak.');
      await onRefresh();
    }
  }

  function printBa(d: AssetDisposal) {
    printOfficialReport({
      title: 'BERITA ACARA PENGHAPUSAN ASET',
      subtitle: `Usulan Penghapusan · Status: ${STATUS_LABELS[String(d.status ?? 'pending')] ?? d.status}`,
      unitLabel: d.units?.code ?? '—',
      headers: ['Kode Aset', 'Nama Barang', 'Tgl Usulan', 'Metode', 'Nilai Buku', 'Alasan'],
      rows: [[d.assets?.asset_code, d.assets?.item_catalog?.name, fmtDate(d.disposed_at), d.method, fmtMoney(d.book_value), d.reason]],
      signatures: [
        { role: 'Menyetujui, Kepala Sekolah / Yayasan' },
        { role: 'Super Admin / Wakapras' },
        { role: 'PJ Unit Pengusul' },
      ],
    });
  }

  return (
    <>
      <section className="panel">
        <div className="panel-top">
          <div>
            <h2>Penghapusan Aset (Disposal) <span className="count-pill">{disposals.length}</span></h2>
            <p>Aset <b>retired</b> / <b>lost</b> diajukan dengan alasan &amp; Berita Acara. Setelah disetujui, baris aset dikunci permanen sebagai <b>disposed</b> (soft-lock).</p>
          </div>
          {canOperate && (
            <button type="button" className="primary-btn" onClick={() => setProposeOpen(true)} disabled={!eligibleAssets.length}>
              <Plus size={15} /> Ajukan Penghapusan ({eligibleAssets.length})
            </button>
          )}
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>TANGGAL</th><th>ASET</th><th>UNIT</th><th>METODE</th><th>NILAI BUKU</th><th>STATUS</th><th>ALASAN</th><th>AKSI</th></tr>
            </thead>
            <tbody>
              {disposals.map((d) => {
                const st = d.status || 'pending';
                return (
                  <tr key={d.id}>
                    <td>{fmtDate(d.disposed_at)}</td>
                    <td><b>{d.assets?.item_catalog?.name ?? '—'}</b><small className="mono">{d.assets?.asset_code}</small></td>
                    <td>{d.units?.code ?? '—'}</td>
                    <td>{d.method ?? '—'}</td>
                    <td>{fmtMoney(d.book_value)}</td>
                    <td>
                      <span className={`pill ${statusTone(st)}`}>{STATUS_LABELS[st] ?? st}</span>
                      {d.rejection_reason && <small style={{ color: '#b82936' }}>{d.rejection_reason}</small>}
                    </td>
                    <td>{d.reason}</td>
                    <td className="actions">
                      <button type="button" onClick={() => printBa(d)}><FileText size={12} /> BA</button>
                      {isSuperAdmin && st === 'pending' && (
                        <>
                          <button type="button" className="small-btn ok" onClick={() => void decide(d, true)}><CheckCircle2 size={12} /> Setujui</button>
                          <button type="button" className="danger-link" onClick={() => void decide(d, false)}><XCircle size={12} /> Tolak</button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!disposals.length && <div className="empty-state">{loading ? 'Memuat data penghapusan…' : 'Belum ada pengajuan penghapusan aset.'}</div>}
        </div>
      </section>

      {proposeOpen && (
        <Modal eyebrow="RPC ATOMIK · propose_disposal()" title="Ajukan Penghapusan Aset" onClose={() => setProposeOpen(false)}>
          <form onSubmit={submitProposal}>
            <div className="form-grid">
              <label className="span-2">
                Aset (hanya status Usul Hapus / Hilang)
                <select
                  required
                  value={form.asset_id}
                  onChange={(e) => {
                    const a = assets.find((x) => x.id === e.target.value);
                    setForm((f) => ({ ...f, asset_id: e.target.value, book_value: String(a?.acquisition_cost ?? 0) }));
                  }}
                >
                  <option value="">Pilih aset…</option>
                  {eligibleAssets.map((a) => (
                    <option key={a.id} value={a.id}>{a.asset_code} · {a.item_catalog?.name} ({STATUS_LABELS[String(a.status)]})</option>
                  ))}
                </select>
              </label>
              <label>Tanggal Usulan<input type="date" required value={form.disposed_at} onChange={(e) => setForm((f) => ({ ...f, disposed_at: e.target.value }))} /></label>
              <label>Metode<input value={form.method} onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))} /></label>
              <label>Nilai Buku (Rp)<input type="number" min="0" value={form.book_value} onChange={(e) => setForm((f) => ({ ...f, book_value: e.target.value }))} /></label>
              <label>Dokumen / Foto BA (opsional)<input type="file" accept="application/pdf,image/*" onChange={(e) => setBaFile(e.target.files?.[0] ?? null)} /></label>
              <label className="span-2">Alasan Penghapusan (Wajib)<textarea required value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} /></label>
              <label className="span-2">Catatan<textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} /></label>
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setProposeOpen(false)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Mengajukan…' : 'Ajukan ke Super Admin'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
