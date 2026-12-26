'use client';

import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Modal } from './Modal';
import { CONDITION_LABELS, CONDITION_OPTIONS, STATUS_LABELS, normalizeCondition, statusTone } from '@/lib/constants';
import { getInventoryDocSignedUrl, uploadInventoryDoc } from '@/lib/supabase/data';
import { fmtDate, fmtMoney } from '@/lib/validation';
import type { Asset, AssetCondition, MaintenanceOutcome, MaintenanceTicket, Unit } from '@/lib/types';
import { CheckCircle2, ExternalLink, Plus, Wrench } from 'lucide-react';

type MaintenanceViewProps = {
  supabase: SupabaseClient;
  tickets: MaintenanceTicket[];
  assets: Asset[];
  units: Unit[];
  canOperate: boolean;
  canStaff: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
};

export function MaintenanceView({
  supabase,
  tickets,
  assets,
  units,
  canOperate,
  canStaff,
  loading,
  onRefresh,
  onError,
  onNotice,
}: MaintenanceViewProps) {
  const [openModal, setOpenModal] = useState(false);
  const [closeTicket, setCloseTicket] = useState<MaintenanceTicket | null>(null);
  const [saving, setSaving] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);

  const [createForm, setCreateForm] = useState({
    unit_id: units[0]?.id ?? '',
    asset_id: '',
    maintenance_type: '',
    condition: 'rusak_sedang' as AssetCondition,
    estimated_cost: '0',
    technician: '',
    notes: '',
  });
  const [closeForm, setCloseForm] = useState({
    outcome: 'repaired' as MaintenanceOutcome,
    cost: '0',
    technician: '',
    notes: '',
  });

  async function submitOpen(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError('');
    let photoPath: string | null = null;
    if (photoFile) {
      const unitCode = units.find((u) => u.id === createForm.unit_id)?.code ?? 'GEN';
      const up = await uploadInventoryDoc(supabase, unitCode, 'maintenance', photoFile);
      if (up.error) { onError(up.error); setSaving(false); return; }
      photoPath = up.path;
    }

    const { error } = await supabase.rpc('open_maintenance', {
      p_asset_id: createForm.asset_id,
      p_maintenance_type: createForm.maintenance_type,
      p_condition: createForm.condition,
      p_estimated_cost: Number(createForm.estimated_cost || 0),
      p_technician: createForm.technician || null,
      p_notes: createForm.notes || null,
      p_photo_path: photoPath,
    });
    if (error) onError(error.message);
    else {
      setOpenModal(false);
      setPhotoFile(null);
      onNotice('Tiket perawatan dibuka & aset terkunci di status Perawatan.');
      await onRefresh();
    }
    setSaving(false);
  }

  async function markInProgress(t: MaintenanceTicket) {
    const { error } = await supabase.from('asset_maintenance').update({ status: 'in_progress' }).eq('id', t.id);
    if (error) onError(error.message);
    else { onNotice('Tiket ditandai sedang dikerjakan.'); await onRefresh(); }
  }

  async function submitClose(e: FormEvent) {
    e.preventDefault();
    if (!closeTicket) return;
    setSaving(true);
    onError('');
    let photoPath: string | null = null;
    if (photoFile) {
      const unitCode = closeTicket.units?.code ?? 'GEN';
      const up = await uploadInventoryDoc(supabase, unitCode, 'maintenance', photoFile);
      if (up.error) { onError(up.error); setSaving(false); return; }
      photoPath = up.path;
    }
    const { error } = await supabase.rpc('complete_maintenance', {
      p_maintenance_id: closeTicket.id,
      p_outcome: closeForm.outcome,
      p_cost: Number(closeForm.cost || 0),
      p_technician: closeForm.technician || null,
      p_notes: closeForm.notes || null,
      p_photo_path: photoPath,
    });
    if (error) onError(error.message);
    else {
      setCloseTicket(null);
      setPhotoFile(null);
      onNotice(
        closeForm.outcome === 'repaired'
          ? 'Perbaikan selesai! Aset kembali normal dan siap digunakan/dipinjam.'
          : 'Aset ditandai tidak ekonomis (retired) — siap diajukan ke Penghapusan.',
      );
      await onRefresh();
    }
    setSaving(false);
  }

  async function viewPhoto(path: string) {
    const url = await getInventoryDocSignedUrl(supabase, path);
    if (url) window.open(url, '_blank', 'noopener');
    else onError('Gagal membuka lampiran foto/nota.');
  }

  return (
    <>
      <section className="panel">
        <div className="panel-top">
          <div>
            <h2>Tiket Perawatan &amp; Perbaikan <span className="count-pill">{tickets.length}</span></h2>
            <p>Aset berstatus Perawatan selalu terhubung ke tiket teknisi, biaya, dan keputusan akhir (Normal vs Usul Hapus).</p>
          </div>
          {canStaff && (
            <button type="button" className="primary-btn" onClick={() => setOpenModal(true)}>
              <Plus size={15} /> Buka Tiket
            </button>
          )}
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>TANGGAL</th>
                <th>ASET</th>
                <th>PEKERJAAN</th>
                <th>STATUS</th>
                <th>KONDISI</th>
                <th>BIAYA</th>
                <th>TEKNISI</th>
                <th>AKSI</th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((t) => {
                const st = t.status || 'open';
                return (
                  <tr key={t.id}>
                    <td>{fmtDate(t.serviced_at)}</td>
                    <td>
                      <b>{t.assets?.item_catalog?.name ?? '—'}</b>
                      <small className="mono">{t.assets?.asset_code} · {t.units?.code}</small>
                    </td>
                    <td>
                      {t.maintenance_type}
                      {t.source_loan_id && <small className="pill warn">Auto dari return rusak</small>}
                      {t.notes && <small>{t.notes}</small>}
                    </td>
                    <td>
                      <span className={`pill ${statusTone(st)}`}>{STATUS_LABELS[st] ?? st}</span>
                      {t.outcome && <small>{STATUS_LABELS[t.outcome] ?? t.outcome}</small>}
                    </td>
                    <td>
                      <small>Sebelum: {CONDITION_LABELS[normalizeCondition(t.before_condition)]}</small>
                      {t.after_condition && <small>Sesudah: {CONDITION_LABELS[normalizeCondition(t.after_condition)]}</small>}
                    </td>
                    <td>
                      {fmtMoney(Number(t.cost || 0))}
                      {Number(t.estimated_cost || 0) > 0 && st !== 'completed' && (
                        <small>Est: {fmtMoney(Number(t.estimated_cost))}</small>
                      )}
                    </td>
                    <td>{t.technician || '—'}</td>
                    <td className="actions">
                      {t.photo_path && (
                        <button type="button" onClick={() => void viewPhoto(t.photo_path!)}>
                          <ExternalLink size={12} /> Nota
                        </button>
                      )}
                      {canOperate && st === 'open' && (
                        <button type="button" onClick={() => void markInProgress(t)}>
                          <Wrench size={12} /> Proses
                        </button>
                      )}
                      {canOperate && st !== 'completed' && st !== 'cancelled' && (
                        <button
                          type="button"
                          className="small-btn ok"
                          onClick={() => {
                            setCloseForm({ outcome: 'repaired', cost: String(t.cost || t.estimated_cost || 0), technician: t.technician ?? '', notes: '' });
                            setCloseTicket(t);
                          }}
                        >
                          <CheckCircle2 size={12} /> Selesaikan
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!tickets.length && <div className="empty-state">{loading ? 'Memuat tiket perawatan…' : 'Belum ada tiket perawatan.'}</div>}
        </div>
      </section>

      {openModal && (
        <Modal eyebrow="RPC ATOMIK · open_maintenance()" title="Buka Tiket Perawatan Baru" onClose={() => setOpenModal(false)}>
          <form onSubmit={submitOpen}>
            <div className="form-grid">
              <label>
                Unit
                <select value={createForm.unit_id} required onChange={(e) => setCreateForm((f) => ({ ...f, unit_id: e.target.value, asset_id: '' }))}>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}</option>)}
                </select>
              </label>
              <label>
                Aset
                <select value={createForm.asset_id} required onChange={(e) => setCreateForm((f) => ({ ...f, asset_id: e.target.value }))}>
                  <option value="">Pilih aset…</option>
                  {assets.filter((a) => (!createForm.unit_id || a.unit_id === createForm.unit_id) && a.status !== 'disposed').map((a) => (
                    <option key={a.id} value={a.id}>{a.asset_code} · {a.item_catalog?.name ?? ''}</option>
                  ))}
                </select>
              </label>
              <label>Jenis Kerusakan / Servis<input required value={createForm.maintenance_type} onChange={(e) => setCreateForm((f) => ({ ...f, maintenance_type: e.target.value }))} placeholder="Ganti lampu proyektor" /></label>
              <label>
                Kondisi Saat Ini
                <select value={createForm.condition} onChange={(e) => setCreateForm((f) => ({ ...f, condition: e.target.value as AssetCondition }))}>
                  {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label>Estimasi Biaya (Rp)<input type="number" min="0" value={createForm.estimated_cost} onChange={(e) => setCreateForm((f) => ({ ...f, estimated_cost: e.target.value }))} /></label>
              <label>Teknisi / Vendor<input value={createForm.technician} onChange={(e) => setCreateForm((f) => ({ ...f, technician: e.target.value }))} /></label>
              <label className="span-2">Foto Kerusakan (opsional)<input type="file" accept="image/*,application/pdf" onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} /></label>
              <label className="span-2">Catatan<textarea value={createForm.notes} onChange={(e) => setCreateForm((f) => ({ ...f, notes: e.target.value }))} /></label>
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setOpenModal(false)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Menyimpan…' : 'Buka Tiket'}</button>
            </div>
          </form>
        </Modal>
      )}

      {closeTicket && (
        <Modal eyebrow="RPC ATOMIK · complete_maintenance()" title={`Selesaikan Tiket · ${closeTicket.assets?.asset_code ?? ''}`} onClose={() => setCloseTicket(null)}>
          <form onSubmit={submitClose}>
            <div className="form-grid">
              <label className="span-2">
                Keputusan Akhir
                <select value={closeForm.outcome} onChange={(e) => setCloseForm((f) => ({ ...f, outcome: e.target.value as MaintenanceOutcome }))}>
                  <option value="repaired">A. Perbaikan Berhasil → Normal (baik, kembali tersedia/terpasang)</option>
                  <option value="retired">B. Tidak Ekonomis → Usul Hapus (retired)</option>
                </select>
              </label>
              <label>Biaya Akhir (Rp)<input type="number" min="0" required value={closeForm.cost} onChange={(e) => setCloseForm((f) => ({ ...f, cost: e.target.value }))} /></label>
              <label>Teknisi / Vendor<input value={closeForm.technician} onChange={(e) => setCloseForm((f) => ({ ...f, technician: e.target.value }))} /></label>
              <label className="span-2">Foto Nota Servis (opsional)<input type="file" accept="image/*,application/pdf" onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} /></label>
              <label className="span-2">Hasil Pengerjaan<textarea value={closeForm.notes} onChange={(e) => setCloseForm((f) => ({ ...f, notes: e.target.value }))} /></label>
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setCloseTicket(null)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Menyimpan…' : 'Tutup Tiket'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
