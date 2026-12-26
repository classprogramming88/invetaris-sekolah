'use client';

import { useMemo, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Modal } from './Modal';
import { CONDITION_OPTIONS, STATUS_LABELS, statusTone } from '@/lib/constants';
import { fmtDate, todayISO } from '@/lib/validation';
import type { Location, StocktakeAssetLine, StocktakeLine, StocktakeSession, Unit } from '@/lib/types';
import { CheckCircle2, ClipboardCheck, Plus, Send } from 'lucide-react';

type StocktakeViewProps = {
  supabase: SupabaseClient;
  sessions: StocktakeSession[];
  bhpLines: StocktakeLine[];
  assetLines: StocktakeAssetLine[];
  units: Unit[];
  locations: Location[];
  canOperate: boolean;
  isSuperAdmin: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
};

export function StocktakeView({
  supabase,
  sessions,
  bhpLines,
  assetLines,
  units,
  locations,
  canOperate,
  isSuperAdmin,
  loading,
  onRefresh,
  onError,
  onNotice,
}: StocktakeViewProps) {
  const [selectedSessionId, setSelectedSessionId] = useState<string>(sessions[0]?.id ?? '');
  const [innerTab, setInnerTab] = useState<'bhp' | 'assets'>('bhp');
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newForm, setNewForm] = useState({
    unit_id: units[0]?.id ?? '',
    title: '',
    counted_at: todayISO(),
    notes: '',
  });

  const activeId = selectedSessionId && sessions.some((s) => s.id === selectedSessionId)
    ? selectedSessionId
    : sessions[0]?.id ?? '';
  const activeSession = sessions.find((s) => s.id === activeId) ?? null;

  const currentBhp = useMemo(() => bhpLines.filter((l) => l.session_id === activeId), [bhpLines, activeId]);
  const currentAssets = useMemo(() => assetLines.filter((l) => l.session_id === activeId), [assetLines, activeId]);

  async function submitStart(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError('');
    const { data, error } = await supabase.rpc('start_stocktake', {
      p_unit_id: newForm.unit_id,
      p_title: newForm.title,
      p_counted_at: newForm.counted_at,
      p_notes: newForm.notes || null,
    });
    if (error) onError(error.message);
    else {
      setCreateOpen(false);
      if (data) setSelectedSessionId(String(data));
      onNotice('Sesi opname dimulai! Snapshot saldo BHP dan daftar aset tetap berhasil dibuat otomatis.');
      await onRefresh();
    }
    setSaving(false);
  }

  async function updateBhpCount(lineId: string, value: string) {
    const qty = Number(value);
    if (Number.isNaN(qty) || qty < 0) return;
    const { error } = await supabase.from('stocktake_lines').update({ counted_quantity: qty }).eq('id', lineId);
    if (error) onError(error.message);
    else await onRefresh();
  }

  async function updateAssetLine(line: StocktakeAssetLine, patch: Partial<StocktakeAssetLine>) {
    const { error } = await supabase
      .from('stocktake_asset_lines')
      .update({
        ...patch,
        checked_at: new Date().toISOString(),
      })
      .eq('id', line.id);
    if (error) onError(error.message);
    else await onRefresh();
  }

  async function submitForApproval(s: StocktakeSession) {
    const { error } = await supabase
      .from('stocktake_sessions')
      .update({ status: 'submitted', submitted_at: new Date().toISOString() })
      .eq('id', s.id);
    if (error) onError(error.message);
    else { onNotice('Sesi opname diajukan ke Super Admin untuk persetujuan & jurnal otomatis.'); await onRefresh(); }
  }

  async function approveSession(s: StocktakeSession) {
    if (!window.confirm(`Setujui "${s.title}"? Selisih BHP akan otomatis menjadi jurnal adjustment dan kondisi/lokasi aset akan diperbarui.`)) return;
    const { data, error } = await supabase.rpc('approve_stocktake', { p_session_id: s.id });
    if (error) onError(error.message);
    else {
      const res = data as { adjustments_created?: number; assets_updated?: number } | null;
      onNotice(`Opname disetujui! ${res?.adjustments_created ?? 0} jurnal penyesuaian BHP & ${res?.assets_updated ?? 0} aset diperbarui.`);
      await onRefresh();
    }
  }

  const editable = activeSession && (activeSession.status === 'draft' || activeSession.status === 'in_progress') && canOperate;

  return (
    <>
      <section className="panel">
        <div className="panel-top">
          <div>
            <h2>Sesi Stock Opname Semesteran <span className="count-pill">{sessions.length}</span></h2>
            <p>Mulai sesi dengan 1 klik (<span className="mono">start_stocktake()</span>) untuk mengunci snapshot BHP &amp; aset per ruang.</p>
          </div>
          {canOperate && (
            <button type="button" className="primary-btn" onClick={() => setCreateOpen(true)}>
              <Plus size={15} /> Mulai Sesi Opname
            </button>
          )}
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>JUDUL</th><th>UNIT</th><th>TANGGAL</th><th>STATUS</th><th>AKSI</th></tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id} className={s.id === activeId ? 'row-selected' : ''}>
                  <td><button type="button" className="text-btn" onClick={() => setSelectedSessionId(s.id)}><b>{s.title}</b></button></td>
                  <td>{s.units?.code ?? '—'}</td>
                  <td>{fmtDate(s.counted_at)}</td>
                  <td><span className={`pill ${statusTone(s.status)}`}>{STATUS_LABELS[s.status] ?? s.status}</span></td>
                  <td className="actions">
                    <button type="button" onClick={() => setSelectedSessionId(s.id)}><ClipboardCheck size={13} /> Buka</button>
                    {canOperate && (s.status === 'draft' || s.status === 'in_progress') && (
                      <button type="button" className="small-btn accent" onClick={() => void submitForApproval(s)}>
                        <Send size={12} /> Ajukan
                      </button>
                    )}
                    {isSuperAdmin && (s.status === 'submitted' || s.status === 'in_progress') && (
                      <button type="button" className="small-btn ok" onClick={() => void approveSession(s)}>
                        <CheckCircle2 size={12} /> Setujui
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!sessions.length && <div className="empty-state">{loading ? 'Memuat sesi opname…' : 'Belum ada sesi opname. Klik "Mulai Sesi Opname" untuk auto-snapshot.'}</div>}
        </div>
      </section>

      {activeSession && (
        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>Rincian Opname · {activeSession.title}</h2>
              <p>Status: <b>{STATUS_LABELS[activeSession.status] ?? activeSession.status}</b></p>
            </div>
            <div className="subtabs" style={{ marginBottom: 0 }}>
              <button type="button" className={innerTab === 'bhp' ? 'active' : ''} onClick={() => setInnerTab('bhp')}>
                BHP ({currentBhp.length})
              </button>
              <button type="button" className={innerTab === 'assets' ? 'active' : ''} onClick={() => setInnerTab('assets')}>
                Aset Tetap QR ({currentAssets.length})
              </button>
            </div>
          </div>

          {innerTab === 'bhp' && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>BARANG</th><th>LOKASI</th><th>SALDO SISTEM</th><th>HITUNG FISIK</th><th>SELISIH</th></tr>
                </thead>
                <tbody>
                  {currentBhp.map((l) => {
                    const diff = Number(l.counted_quantity) - Number(l.system_quantity);
                    return (
                      <tr key={l.id}>
                        <td><b>{l.item_catalog?.name ?? '—'}</b><small>{l.item_catalog?.item_code}</small></td>
                        <td>{l.locations?.name ?? 'Umum unit'}</td>
                        <td className="mono">{Number(l.system_quantity).toLocaleString('id-ID')}</td>
                        <td>
                          {editable ? (
                            <input
                              type="number"
                              step="any"
                              min="0"
                              defaultValue={l.counted_quantity}
                              className="inline-num"
                              onBlur={(e) => {
                                if (Number(e.target.value) !== Number(l.counted_quantity)) {
                                  void updateBhpCount(l.id, e.target.value);
                                }
                              }}
                            />
                          ) : (
                            <span className="mono">{Number(l.counted_quantity).toLocaleString('id-ID')}</span>
                          )}
                        </td>
                        <td className="mono" style={{ color: diff === 0 ? '#157a4c' : '#b82936', fontWeight: 700 }}>
                          {diff > 0 ? `+${diff}` : diff}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!currentBhp.length && <div className="empty-state">Tidak ada saldo BHP pada snapshot sesi ini.</div>}
            </div>
          )}

          {innerTab === 'assets' && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>ASET</th><th>LOKASI ASAL</th><th>STATUS CEK</th><th>LOKASI DITEMUKAN</th><th>KONDISI FISIK</th></tr>
                </thead>
                <tbody>
                  {currentAssets.map((a) => (
                    <tr key={a.id}>
                      <td><b>{a.assets?.item_catalog?.name ?? '—'}</b><small className="mono">{a.assets?.asset_code}</small></td>
                      <td>{a.expected_loc?.name ?? '—'}</td>
                      <td>
                        {editable ? (
                          <select
                            value={a.check_status}
                            onChange={(e) => void updateAssetLine(a, { check_status: e.target.value })}
                          >
                            <option value="found">Ada</option>
                            <option value="moved">Pindah Ruang</option>
                            <option value="missing">Hilang</option>
                          </select>
                        ) : (
                          <span className={`pill ${statusTone(String(a.check_status))}`}>{STATUS_LABELS[String(a.check_status)] ?? a.check_status}</span>
                        )}
                      </td>
                      <td>
                        {editable ? (
                          <select
                            value={a.found_location_id ?? ''}
                            onChange={(e) => void updateAssetLine(a, { found_location_id: e.target.value || null })}
                          >
                            <option value="">Belum diatur</option>
                            {locations.filter((loc) => loc.unit_id === activeSession.unit_id).map((loc) => (
                              <option key={loc.id} value={loc.id}>{loc.name}</option>
                            ))}
                          </select>
                        ) : (
                          a.found_loc?.name ?? '—'
                        )}
                      </td>
                      <td>
                        {editable ? (
                          <select
                            value={a.counted_condition}
                            onChange={(e) => void updateAssetLine(a, { counted_condition: e.target.value })}
                          >
                            {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        ) : (
                          <span className={`pill ${statusTone(String(a.counted_condition))}`}>{a.counted_condition}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!currentAssets.length && <div className="empty-state">Belum ada baris aset pada snapshot sesi ini.</div>}
            </div>
          )}
        </section>
      )}

      {createOpen && (
        <Modal eyebrow="RPC ATOMIK · start_stocktake()" title="Mulai Sesi Stock Opname" onClose={() => setCreateOpen(false)}>
          <form onSubmit={submitStart}>
            <p className="notice info-msg">
              Sistem akan mengambil snapshot otomatis dari saldo BHP terkini dan semua aset aktif (kecuali <i>disposed</i>) di unit yang dipilih.
            </p>
            <div className="form-grid">
              <label>
                Unit
                <select value={newForm.unit_id} required onChange={(e) => setNewForm((v) => ({ ...v, unit_id: e.target.value }))}>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}</option>)}
                </select>
              </label>
              <label>Tanggal Hitung<input type="date" required value={newForm.counted_at} onChange={(e) => setNewForm((v) => ({ ...v, counted_at: e.target.value }))} /></label>
              <label className="span-2">Judul Sesi<input required value={newForm.title} placeholder="Stock Opname Semester Ganjil 2026" onChange={(e) => setNewForm((v) => ({ ...v, title: e.target.value }))} /></label>
              <label className="span-2">Catatan<textarea value={newForm.notes} onChange={(e) => setNewForm((v) => ({ ...v, notes: e.target.value }))} /></label>
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setCreateOpen(false)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Membuat snapshot…' : 'Mulai & Snapshot'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
