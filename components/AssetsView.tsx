'use client';

import { useMemo, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Modal } from './Modal';
import { CONDITION_LABELS, CONDITION_OPTIONS, STATUS_LABELS, normalizeCondition, statusTone } from '@/lib/constants';
import { exportCsv } from '@/lib/export';
import { fmtDate, fmtMoney } from '@/lib/validation';
import type { Asset, AssetCondition, AssetTransfer, CatalogItem, Location, Unit } from '@/lib/types';
import { ArrowRightLeft, Download, Plus, QrCode, Trash2, Wrench } from 'lucide-react';

type AssetsViewProps = {
  supabase: SupabaseClient;
  assets: Asset[];
  transfers: AssetTransfer[];
  units: Unit[];
  locations: Location[];
  catalog: CatalogItem[];
  canOperate: boolean;
  isSuperAdmin: boolean;
  canStaff: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  onQuickQr: (assetId: string) => void;
};

export function AssetsView({
  supabase,
  assets,
  transfers,
  units,
  locations,
  catalog,
  canOperate,
  isSuperAdmin,
  canStaff,
  loading,
  onRefresh,
  onError,
  onNotice,
  onQuickQr,
}: AssetsViewProps) {
  const [tab, setTab] = useState<'list' | 'transfers'>('list');
  const [poolFilter, setPoolFilter] = useState<'all' | 'pool' | 'installed'>('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [condFilter, setCondFilter] = useState('all');

  const [editModal, setEditModal] = useState<Asset | null | 'new'>(null);
  const [transferAsset, setTransferAsset] = useState<Asset | null>(null);
  const [reportAsset, setReportAsset] = useState<Asset | null>(null);
  const [disposalAsset, setDisposalAsset] = useState<Asset | null>(null);
  const [saving, setSaving] = useState(false);

  // Asset form state
  const [form, setForm] = useState({
    unit_id: '',
    item_id: '',
    asset_code: '',
    serial_number: '',
    acquired_at: '',
    acquisition_cost: '',
    location_id: '',
    custodian_name: '',
    is_loanable: false,
    condition: 'baik' as AssetCondition,
    notes: '',
  });

  // Transfer form state
  const [tf, setTf] = useState({ to_unit_id: '', to_location_id: '', to_custodian: '', to_is_loanable: false, reason: '' });
  // Damage report form state
  const [rp, setRp] = useState({ maintenance_type: 'Laporan kerusakan', condition: 'rusak_sedang' as AssetCondition, notes: '' });
  // Disposal proposal state
  const [dp, setDp] = useState({ disposed_at: new Date().toISOString().slice(0, 10), reason: '', method: 'Dihapus/Afkit', book_value: '', notes: '' });

  const filtered = useMemo(() => {
    return assets.filter((a) => {
      if (poolFilter === 'pool' && !a.is_loanable) return false;
      if (poolFilter === 'installed' && a.is_loanable) return false;
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (condFilter !== 'all' && normalizeCondition(a.condition) !== condFilter) return false;
      return true;
    });
  }, [assets, poolFilter, statusFilter, condFilter]);

  function openNew() {
    setForm({
      unit_id: units[0]?.id ?? '',
      item_id: '',
      asset_code: '',
      serial_number: '',
      acquired_at: '',
      acquisition_cost: '',
      location_id: '',
      custodian_name: '',
      is_loanable: false,
      condition: 'baik',
      notes: '',
    });
    setEditModal('new');
  }

  function openEdit(a: Asset) {
    setForm({
      unit_id: a.unit_id,
      item_id: a.item_id,
      asset_code: a.asset_code,
      serial_number: a.serial_number ?? '',
      acquired_at: a.acquired_at ?? '',
      acquisition_cost: a.acquisition_cost == null ? '' : String(a.acquisition_cost),
      location_id: a.location_id ?? '',
      custodian_name: a.custodian_name ?? '',
      is_loanable: !!a.is_loanable,
      condition: normalizeCondition(a.condition),
      notes: a.notes ?? '',
    });
    setEditModal(a);
  }

  async function saveAsset(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError('');
    const isNew = editModal === 'new';
    const payload: Record<string, unknown> = {
      unit_id: form.unit_id,
      item_id: form.item_id,
      asset_code: form.asset_code.trim(),
      serial_number: form.serial_number.trim() || null,
      acquired_at: form.acquired_at || null,
      acquisition_cost: form.acquisition_cost === '' ? null : Number(form.acquisition_cost),
      location_id: form.location_id || null,
      custodian_name: form.custodian_name.trim() || null,
      is_loanable: form.is_loanable,
      condition: form.condition,
      notes: form.notes.trim() || null,
    };
    // Status is strictly controlled by transactions — never overwritten on edit!
    if (isNew) {
      payload.status = form.is_loanable ? 'available' : 'in_use';
    }
    const { error } = isNew
      ? await supabase.from('assets').insert(payload)
      : await supabase.from('assets').update(payload).eq('id', (editModal as Asset).id);

    if (error) onError(error.message);
    else {
      setEditModal(null);
      onNotice(isNew ? 'Aset baru berhasil dicatat.' : 'Metadata aset diperbarui (status tetap terkunci oleh transaksi).');
      await onRefresh();
    }
    setSaving(false);
  }

  async function submitTransfer(e: FormEvent) {
    e.preventDefault();
    if (!transferAsset) return;
    setSaving(true);
    onError('');
    const { error } = await supabase.rpc('transfer_asset', {
      p_asset_id: transferAsset.id,
      p_to_unit_id: tf.to_unit_id,
      p_to_location_id: tf.to_location_id || null,
      p_to_custodian: tf.to_custodian || null,
      p_to_is_loanable: tf.to_is_loanable,
      p_reason: tf.reason,
    });
    if (error) onError(error.message);
    else {
      setTransferAsset(null);
      onNotice('Mutasi aset berhasil dicatat dan riwayat lokasi diperbarui.');
      await onRefresh();
    }
    setSaving(false);
  }

  async function submitReport(e: FormEvent) {
    e.preventDefault();
    if (!reportAsset) return;
    setSaving(true);
    onError('');
    const { error } = await supabase.rpc('open_maintenance', {
      p_asset_id: reportAsset.id,
      p_maintenance_type: rp.maintenance_type,
      p_condition: rp.condition,
      p_estimated_cost: 0,
      p_technician: null,
      p_notes: rp.notes || null,
      p_photo_path: null,
    });
    if (error) onError(error.message);
    else {
      setReportAsset(null);
      onNotice('Tiket perawatan dibuka; aset dikunci ke status Perawatan.');
      await onRefresh();
    }
    setSaving(false);
  }

  async function submitDisposal(e: FormEvent) {
    e.preventDefault();
    if (!disposalAsset) return;
    setSaving(true);
    onError('');
    const { error } = await supabase.rpc('propose_disposal', {
      p_asset_id: disposalAsset.id,
      p_disposed_at: dp.disposed_at,
      p_reason: dp.reason,
      p_method: dp.method || null,
      p_book_value: dp.book_value === '' ? null : Number(dp.book_value),
      p_notes: dp.notes || null,
      p_attachment_path: null,
    });
    if (error) onError(error.message);
    else {
      setDisposalAsset(null);
      onNotice('Usulan penghapusan diajukan. Menunggu persetujuan Super Admin.');
      await onRefresh();
    }
    setSaving(false);
  }

  return (
    <>
      <div className="subtabs">
        <button type="button" className={tab === 'list' ? 'active' : ''} onClick={() => setTab('list')}>
          Daftar Aset Tetap ({filtered.length})
        </button>
        <button type="button" className={tab === 'transfers' ? 'active' : ''} onClick={() => setTab('transfers')}>
          Riwayat Mutasi ({transfers.length})
        </button>
      </div>

      {tab === 'list' && (
        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>Inventaris Aset Tetap <span className="count-pill">{filtered.length}</span></h2>
              <p>Klasifikasi Terpasang (ruangan) vs Pool Pinjam. Status hanya berubah melalui transaksi resmi (RPC).</p>
            </div>
            <div className="head-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() =>
                  exportCsv(
                    filtered.map((a) => ({
                      kode: a.asset_code,
                      nama: a.item_catalog?.name,
                      unit: a.units?.code,
                      jalur: a.is_loanable ? 'Pool Pinjam' : 'Terpasang',
                      lokasi: a.locations?.name,
                      penanggung_jawab: a.custodian_name,
                      kondisi: CONDITION_LABELS[normalizeCondition(a.condition)],
                      status: STATUS_LABELS[String(a.status)] ?? a.status,
                      tanggal: a.acquired_at,
                      nilai: a.acquisition_cost,
                    })),
                    'aset-tetap.csv',
                  )
                }
              >
                <Download size={15} /> CSV
              </button>
              {canOperate && (
                <button type="button" className="primary-btn" onClick={openNew}>
                  <Plus size={15} /> Tambah Aset
                </button>
              )}
            </div>
          </div>

          <div className="filter-bar">
            <select value={poolFilter} onChange={(e) => setPoolFilter(e.target.value as 'all' | 'pool' | 'installed')}>
              <option value="all">Semua jalur</option>
              <option value="pool">Pool Pinjam</option>
              <option value="installed">Terpasang (Ruang)</option>
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">Semua status</option>
              {['available', 'in_use', 'loaned', 'in_repair', 'retired', 'disposed', 'lost'].map((s) => (
                <option key={s} value={s}>{STATUS_LABELS[s] ?? s}</option>
              ))}
            </select>
            <select value={condFilter} onChange={(e) => setCondFilter(e.target.value)}>
              <option value="all">Semua kondisi</option>
              {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>KODE</th>
                  <th>NAMA BARANG</th>
                  <th>JALUR</th>
                  <th>UNIT / LOKASI</th>
                  <th>KONDISI</th>
                  <th>STATUS</th>
                  <th>NILAI</th>
                  <th>AKSI</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((a) => {
                  const locked = a.status === 'disposed';
                  const canMutate = canOperate && !['loaned', 'in_repair', 'disposed', 'lost'].includes(String(a.status));
                  return (
                    <tr key={a.id}>
                      <td className="code-cell">{a.asset_code}</td>
                      <td>
                        <b>{a.item_catalog?.name ?? '—'}</b>
                        <small>{a.custodian_name ? `PJ: ${a.custodian_name}` : a.serial_number || 'No. seri —'}</small>
                      </td>
                      <td>
                        <span className={`pill ${a.is_loanable ? 'accent' : 'neutral'}`}>
                          {a.is_loanable ? 'Pool Pinjam' : 'Terpasang'}
                        </span>
                      </td>
                      <td>
                        <b>{a.units?.code ?? '—'}</b>
                        <small>{a.locations?.name ?? 'Lokasi belum diatur'}</small>
                      </td>
                      <td>
                        <span className={`pill ${statusTone(normalizeCondition(a.condition))}`}>
                          {CONDITION_LABELS[normalizeCondition(a.condition)]}
                        </span>
                      </td>
                      <td>
                        <span className={`pill ${statusTone(String(a.status))}`}>
                          {STATUS_LABELS[String(a.status)] ?? a.status}
                        </span>
                      </td>
                      <td>{fmtMoney(a.acquisition_cost)}</td>
                      <td className="actions">
                        <button type="button" onClick={() => onQuickQr(a.id)} title="Siapkan label QR">
                          <QrCode size={13} /> QR
                        </button>
                        {canOperate && !locked && (
                          <button type="button" onClick={() => openEdit(a)}>Edit</button>
                        )}
                        {canMutate && (
                          <button
                            type="button"
                            onClick={() => {
                              setTf({
                                to_unit_id: a.unit_id,
                                to_location_id: a.location_id ?? '',
                                to_custodian: a.custodian_name ?? '',
                                to_is_loanable: !!a.is_loanable,
                                reason: '',
                              });
                              setTransferAsset(a);
                            }}
                          >
                            <ArrowRightLeft size={13} /> Mutasi
                          </button>
                        )}
                        {canStaff && !locked && a.status !== 'in_repair' && (
                          <button type="button" onClick={() => { setRp({ maintenance_type: 'Laporan kerusakan', condition: 'rusak_sedang', notes: '' }); setReportAsset(a); }}>
                            <Wrench size={13} /> Rusak
                          </button>
                        )}
                        {canOperate && (a.status === 'retired' || a.status === 'lost') && (
                          <button
                            type="button"
                            className="danger-link"
                            onClick={() => {
                              setDp({ disposed_at: new Date().toISOString().slice(0, 10), reason: '', method: 'Dihapus/Afkit', book_value: String(a.acquisition_cost ?? 0), notes: '' });
                              setDisposalAsset(a);
                            }}
                          >
                            <Trash2 size={13} /> Hapus
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!filtered.length && (
              <div className="empty-state">{loading ? 'Memuat aset…' : 'Tidak ada aset sesuai filter saat ini.'}</div>
            )}
          </div>
        </section>
      )}

      {tab === 'transfers' && (
        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>Riwayat Mutasi Aset</h2>
              <p>Jejak permanen perpindahan ruangan, penanggung jawab, jalur Pool/Terpasang, dan unit.</p>
            </div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>TANGGAL</th><th>ASET</th><th>DARI</th><th>KE</th><th>PERUBAHAN JALUR</th><th>ALASAN</th></tr>
              </thead>
              <tbody>
                {transfers.map((t) => (
                  <tr key={t.id}>
                    <td>{fmtDate(t.transferred_at)}</td>
                    <td><b>{t.assets?.item_catalog?.name ?? '—'}</b><small>{t.assets?.asset_code}</small></td>
                    <td>{t.from_unit?.code ?? '—'} · {t.from_loc?.name ?? '—'}<small>{t.from_custodian ?? '—'}</small></td>
                    <td>{t.to_unit?.code ?? '—'} · {t.to_loc?.name ?? '—'}<small>{t.to_custodian ?? '—'}</small></td>
                    <td>{t.from_is_loanable ? 'Pool' : 'Terpasang'} → {t.to_is_loanable ? 'Pool' : 'Terpasang'}</td>
                    <td>{t.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!transfers.length && <div className="empty-state">Belum ada riwayat mutasi aset.</div>}
          </div>
        </section>
      )}

      {editModal && (
        <Modal title={editModal === 'new' ? 'Tambah Aset Tetap' : `Edit Metadata · ${(editModal as Asset).asset_code}`} onClose={() => setEditModal(null)}>
          <form onSubmit={saveAsset}>
            <div className="form-grid">
              <label>
                Unit
                <select value={form.unit_id} required disabled={editModal !== 'new'} onChange={(e) => setForm((f) => ({ ...f, unit_id: e.target.value, location_id: '' }))}>
                  <option value="">Pilih…</option>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}</option>)}
                </select>
              </label>
              <label>
                Katalog Aset
                <select value={form.item_id} required onChange={(e) => setForm((f) => ({ ...f, item_id: e.target.value }))}>
                  <option value="">Pilih…</option>
                  {catalog.filter((c) => c.kind === 'asset').map((c) => <option key={c.id} value={c.id}>{c.item_code} · {c.name}</option>)}
                </select>
              </label>
              <label>Kode Aset<input value={form.asset_code} required onChange={(e) => setForm((f) => ({ ...f, asset_code: e.target.value }))} placeholder="SMA-PRJ-014" /></label>
              <label>No. Seri<input value={form.serial_number} onChange={(e) => setForm((f) => ({ ...f, serial_number: e.target.value }))} /></label>
              <label>Tanggal Perolehan<input type="date" value={form.acquired_at} onChange={(e) => setForm((f) => ({ ...f, acquired_at: e.target.value }))} /></label>
              <label>Nilai Perolehan (Rp)<input type="number" min="0" value={form.acquisition_cost} onChange={(e) => setForm((f) => ({ ...f, acquisition_cost: e.target.value }))} /></label>
              <label>
                Lokasi / Ruangan
                <select value={form.location_id} onChange={(e) => setForm((f) => ({ ...f, location_id: e.target.value }))}>
                  <option value="">Belum ditentukan</option>
                  {locations.filter((l) => !form.unit_id || l.unit_id === form.unit_id).map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
                </select>
              </label>
              <label>Penanggung Jawab<input value={form.custodian_name} onChange={(e) => setForm((f) => ({ ...f, custodian_name: e.target.value }))} /></label>
              <label>
                Kondisi Fisik (4 Tingkat)
                <select value={form.condition} onChange={(e) => setForm((f) => ({ ...f, condition: e.target.value as AssetCondition }))}>
                  {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label>
                Jalur Pengelolaan
                <select value={form.is_loanable ? 'true' : 'false'} disabled={editModal !== 'new'} onChange={(e) => setForm((f) => ({ ...f, is_loanable: e.target.value === 'true' }))}>
                  <option value="false">Terpasang di Ruang (in_use)</option>
                  <option value="true">Pool Pinjam (available)</option>
                </select>
              </label>
              <label className="span-2">Catatan<textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} /></label>
            </div>
            {editModal !== 'new' && (
              <p className="notice info-msg">Untuk memindahkan ruang, mengubah Pool/Terpasang, atau mengubah status, gunakan tombol <b>Mutasi</b>, <b>Rusak</b>, atau menu <b>Peminjaman / Penghapusan</b>.</p>
            )}
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setEditModal(null)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</button>
            </div>
          </form>
        </Modal>
      )}

      {transferAsset && (
        <Modal eyebrow="RPC ATOMIK · transfer_asset()" title={`Mutasi · ${transferAsset.asset_code}`} onClose={() => setTransferAsset(null)}>
          <form onSubmit={submitTransfer}>
            <div className="form-grid">
              <label>
                Unit Tujuan {isSuperAdmin ? '' : '(lintas unit: Super Admin)'}
                <select value={tf.to_unit_id} disabled={!isSuperAdmin} onChange={(e) => setTf((v) => ({ ...v, to_unit_id: e.target.value, to_location_id: '' }))}>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}</option>)}
                </select>
              </label>
              <label>
                Lokasi Tujuan
                <select value={tf.to_location_id} onChange={(e) => setTf((v) => ({ ...v, to_location_id: e.target.value }))}>
                  <option value="">Tidak ditentukan</option>
                  {locations.filter((l) => l.unit_id === tf.to_unit_id).map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
                </select>
              </label>
              <label>Penanggung Jawab Baru<input value={tf.to_custodian} onChange={(e) => setTf((v) => ({ ...v, to_custodian: e.target.value }))} /></label>
              <label>
                Klasifikasi Baru
                <select value={tf.to_is_loanable ? 'true' : 'false'} onChange={(e) => setTf((v) => ({ ...v, to_is_loanable: e.target.value === 'true' }))}>
                  <option value="false">Terpasang (in_use)</option>
                  <option value="true">Pool Pinjam (available)</option>
                </select>
              </label>
              <label className="span-2">Alasan Mutasi (Wajib)<textarea required value={tf.reason} onChange={(e) => setTf((v) => ({ ...v, reason: e.target.value }))} placeholder="Mis. Pindah dari Lab 1 ke Pool Sarpras untuk peminjaman guru." /></label>
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setTransferAsset(null)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Memproses…' : 'Catat Mutasi'}</button>
            </div>
          </form>
        </Modal>
      )}

      {reportAsset && (
        <Modal eyebrow="RPC ATOMIK · open_maintenance()" title={`Lapor Kerusakan · ${reportAsset.asset_code}`} onClose={() => setReportAsset(null)}>
          <form onSubmit={submitReport}>
            <div className="form-grid">
              <label>Jenis Kerusakan<input required value={rp.maintenance_type} onChange={(e) => setRp((v) => ({ ...v, maintenance_type: e.target.value }))} /></label>
              <label>
                Kondisi Saat Dilaporkan
                <select value={rp.condition} onChange={(e) => setRp((v) => ({ ...v, condition: e.target.value as AssetCondition }))}>
                  {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="span-2">Detail Masalah<textarea required value={rp.notes} onChange={(e) => setRp((v) => ({ ...v, notes: e.target.value }))} placeholder="Jelaskan kerusakan fisik / fungsi..." /></label>
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setReportAsset(null)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Membuka tiket…' : 'Buka Tiket Perawatan'}</button>
            </div>
          </form>
        </Modal>
      )}

      {disposalAsset && (
        <Modal eyebrow="RPC ATOMIK · propose_disposal()" title={`Ajukan Penghapusan · ${disposalAsset.asset_code}`} onClose={() => setDisposalAsset(null)}>
          <form onSubmit={submitDisposal}>
            <div className="form-grid">
              <label>Tanggal Usulan<input type="date" required value={dp.disposed_at} onChange={(e) => setDp((v) => ({ ...v, disposed_at: e.target.value }))} /></label>
              <label>Metode<input value={dp.method} onChange={(e) => setDp((v) => ({ ...v, method: e.target.value }))} placeholder="Dihapus / Lelang / Hibah" /></label>
              <label>Nilai Buku (Rp)<input type="number" min="0" value={dp.book_value} onChange={(e) => setDp((v) => ({ ...v, book_value: e.target.value }))} /></label>
              <label className="span-2">Alasan Penghapusan (Wajib)<textarea required value={dp.reason} onChange={(e) => setDp((v) => ({ ...v, reason: e.target.value }))} /></label>
              <label className="span-2">Catatan<textarea value={dp.notes} onChange={(e) => setDp((v) => ({ ...v, notes: e.target.value }))} /></label>
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setDisposalAsset(null)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Mengajukan…' : 'Ajukan ke Super Admin'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
