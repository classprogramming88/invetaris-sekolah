'use client';

import { useMemo, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Modal } from './Modal';
import { MOVEMENT_LABELS } from '@/lib/constants';
import { exportCsv } from '@/lib/export';
import { fmtDateTime, nowLocalInput } from '@/lib/validation';
import type { CatalogItem, Location, StockBalance, StockMovement, StockMovementKind, Unit } from '@/lib/types';
import { AlertTriangle, ArrowRightLeft, Download, Lock, Plus } from 'lucide-react';

type ConsumablesViewProps = {
  supabase: SupabaseClient;
  catalog: CatalogItem[];
  movements: StockMovement[];
  stockBalances: StockBalance[];
  units: Unit[];
  allUnits: Unit[];
  locations: Location[];
  unitFilter: string;
  canOperate: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
};

export function ConsumablesView({
  supabase,
  catalog,
  movements,
  stockBalances,
  units,
  allUnits,
  locations,
  unitFilter,
  canOperate,
  loading,
  onRefresh,
  onError,
  onNotice,
}: ConsumablesViewProps) {
  const [moveOpen, setMoveOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [mv, setMv] = useState({
    unit_id: units[0]?.id ?? '',
    item_id: '',
    location_id: '',
    movement_kind: 'receipt' as StockMovementKind,
    quantity: '',
    occurred_at: nowLocalInput(),
    note: '',
  });
  const [tr, setTr] = useState({
    item_id: '',
    from_unit_id: units[0]?.id ?? '',
    from_location_id: '',
    to_unit_id: allUnits[0]?.id ?? '',
    to_location_id: '',
    quantity: '',
    note: '',
  });

  // Server-aggregated balances from SQL View stock_balances (fixes 1,000-row bug!)
  const balanceByUnitItem = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of stockBalances) {
      const key = `${b.unit_id}:${b.item_id}`;
      m.set(key, (m.get(key) ?? 0) + Number(b.balance || 0));
    }
    return m;
  }, [stockBalances]);

  const consumables = useMemo(() => catalog.filter((c) => c.kind === 'consumable'), [catalog]);

  function getItemBalance(itemId: string): number {
    if (unitFilter !== 'all') return balanceByUnitItem.get(`${unitFilter}:${itemId}`) ?? 0;
    return units.reduce((sum, u) => sum + (balanceByUnitItem.get(`${u.id}:${itemId}`) ?? 0), 0);
  }

  async function submitMovement(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError('');
    const qty = Number(mv.quantity);
    if (!qty || qty === 0) {
      onError('Jumlah mutasi tidak boleh nol.');
      setSaving(false);
      return;
    }

    const { error } = await supabase.rpc('record_stock_movement', {
      p_unit_id: mv.unit_id,
      p_item_id: mv.item_id,
      p_location_id: mv.location_id || null,
      p_movement_kind: mv.movement_kind,
      p_quantity: qty,
      p_note: mv.note.trim() || null,
      p_occurred_at: mv.occurred_at ? new Date(mv.occurred_at).toISOString() : new Date().toISOString(),
    });
    if (error) onError(error.message);
    else {
      setMoveOpen(false);
      onNotice('Mutasi BHP tersimpan ke buku besar (append-only).');
      await onRefresh();
    }
    setSaving(false);
  }

  async function submitTransfer(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError('');
    const { error } = await supabase.rpc('transfer_stock', {
      p_from_unit_id: tr.from_unit_id,
      p_from_location_id: tr.from_location_id || null,
      p_to_unit_id: tr.to_unit_id,
      p_to_location_id: tr.to_location_id || null,
      p_item_id: tr.item_id,
      p_quantity: Number(tr.quantity),
      p_note: tr.note.trim() || null,
    });
    if (error) onError(error.message);
    else {
      setTransferOpen(false);
      onNotice('Transfer BHP atomik selesai (pasangan transfer_out (−) & transfer_in (+) tercatat).');
      await onRefresh();
    }
    setSaving(false);
  }

  return (
    <>
      <div className="notice info-msg">
        <Lock size={16} />
        Ledger BHP bersifat <b>append-only</b> (tidak dapat diubah/dihapus). Saldo dihitung di server lewat SQL View <span className="mono">stock_balances</span> — bebas batas 1.000 baris dan tanda <span className="mono">transfer_out (−)</span> sudah diperbaiki.
      </div>

      <section className="panel">
        <div className="panel-top">
          <div>
            <h2>Saldo Barang Habis Pakai <span className="count-pill">{consumables.length}</span></h2>
            <p>Koreksi salah input hanya dilakukan lewat jurnal <b>adjustment</b> dengan catatan tertulis.</p>
          </div>
          <div className="head-actions">
            <button
              type="button"
              className="secondary-btn"
              onClick={() =>
                exportCsv(
                  consumables.map((c) => ({
                    kode: c.item_code,
                    nama: c.name,
                    satuan: c.unit_of_measure,
                    saldo: getItemBalance(c.id),
                    stok_minimum: c.minimum_stock,
                    status_stok: getItemBalance(c.id) <= Number(c.minimum_stock) && Number(c.minimum_stock) > 0 ? 'MENIPIS' : 'AMAN',
                  })),
                  'kartu-stok-bhp.csv',
                )
              }
            >
              <Download size={15} /> CSV
            </button>
            {canOperate && (
              <>
                <button type="button" className="secondary-btn" onClick={() => setTransferOpen(true)}>
                  <ArrowRightLeft size={15} /> Transfer Antar Gudang/Unit
                </button>
                <button type="button" className="primary-btn" onClick={() => setMoveOpen(true)}>
                  <Plus size={15} /> Catat Mutasi
                </button>
              </>
            )}
          </div>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>KODE</th>
                <th>NAMA BARANG</th>
                <th>SATUAN</th>
                <th>SALDO SERVER</th>
                <th>MINIMUM</th>
                <th>STATUS</th>
                <th>AKSI</th>
              </tr>
            </thead>
            <tbody>
              {consumables.map((c) => {
                const bal = getItemBalance(c.id);
                const isLow = Number(c.minimum_stock) > 0 && bal <= Number(c.minimum_stock);
                return (
                  <tr key={c.id}>
                    <td className="code-cell">{c.item_code}</td>
                    <td><b>{c.name}</b><small>{c.brand || c.specification || '—'}</small></td>
                    <td>{c.unit_of_measure}</td>
                    <td><strong>{bal.toLocaleString('id-ID')}</strong></td>
                    <td>{Number(c.minimum_stock).toLocaleString('id-ID')}</td>
                    <td>
                      {isLow ? (
                        <span className="pill danger"><AlertTriangle size={11} /> Restock</span>
                      ) : (
                        <span className="pill ok">Normal</span>
                      )}
                    </td>
                    <td className="actions">
                      {canOperate && (
                        <button
                          type="button"
                          onClick={() => {
                            setMv({
                              unit_id: unitFilter !== 'all' ? unitFilter : units[0]?.id ?? '',
                              item_id: c.id,
                              location_id: '',
                              movement_kind: 'issue',
                              quantity: '',
                              occurred_at: nowLocalInput(),
                              note: '',
                            });
                            setMoveOpen(true);
                          }}
                        >
                          Mutasi
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!consumables.length && <div className="empty-state">{loading ? 'Memuat katalog BHP…' : 'Belum ada item BHP.'}</div>}
        </div>
      </section>

      <section className="panel">
        <div className="panel-top">
          <div>
            <h2>Buku Besar Mutasi Terbaru (Immutable)</h2>
            <p>Menampilkan {movements.length} baris mutasi dalam filter unit aktif.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>WAKTU</th><th>BARANG</th><th>UNIT / LOKASI</th><th>JENIS</th><th>DELTA</th><th>CATATAN</th></tr>
            </thead>
            <tbody>
              {movements.slice(0, 100).map((m) => {
                const isNeg = Number(m.quantity_delta) < 0;
                return (
                  <tr key={m.id}>
                    <td>{fmtDateTime(m.occurred_at)}</td>
                    <td><b>{m.item_catalog?.name ?? '—'}</b><small>{m.item_catalog?.item_code}</small></td>
                    <td>{m.units?.code ?? '—'}{m.locations?.name ? ` · ${m.locations.name}` : ''}</td>
                    <td><span className={`pill ${isNeg ? 'warn' : 'ok'}`}>{MOVEMENT_LABELS[m.movement_kind]?.label ?? m.movement_kind}</span></td>
                    <td className="mono" style={{ color: isNeg ? '#b82936' : '#157a4c', fontWeight: 700 }}>
                      {isNeg ? '' : '+'}{Number(m.quantity_delta).toLocaleString('id-ID')} {m.item_catalog?.unit_of_measure ?? ''}
                    </td>
                    <td>{m.note || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!movements.length && <div className="empty-state">Belum ada mutasi stok tercatat.</div>}
        </div>
      </section>

      {moveOpen && (
        <Modal eyebrow="RPC ATOMIK · record_stock_movement()" title="Catat Mutasi BHP" onClose={() => setMoveOpen(false)}>
          <form onSubmit={submitMovement}>
            <div className="form-grid">
              <label>
                Unit
                <select value={mv.unit_id} required onChange={(e) => setMv((v) => ({ ...v, unit_id: e.target.value, location_id: '' }))}>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}</option>)}
                </select>
              </label>
              <label>
                Barang Habis Pakai
                <select value={mv.item_id} required onChange={(e) => setMv((v) => ({ ...v, item_id: e.target.value }))}>
                  <option value="">Pilih barang…</option>
                  {consumables.map((c) => <option key={c.id} value={c.id}>{c.item_code} · {c.name}</option>)}
                </select>
              </label>
              <label>
                Jenis Mutasi
                <select value={mv.movement_kind} onChange={(e) => setMv((v) => ({ ...v, movement_kind: e.target.value as StockMovementKind }))}>
                  <option value="receipt">Penerimaan / Saldo Awal (+)</option>
                  <option value="issue">Pengeluaran Pemakaian (−)</option>
                  <option value="adjustment">Penyesuaian / Koreksi (+/−)</option>
                </select>
              </label>
              <label>
                Jumlah {mv.movement_kind === 'adjustment' ? '(isi − untuk kurangi)' : '(angka positif)'}
                <input type="number" step="any" required value={mv.quantity} onChange={(e) => setMv((v) => ({ ...v, quantity: e.target.value }))} />
              </label>
              <label>
                Gudang / Lokasi
                <select value={mv.location_id} onChange={(e) => setMv((v) => ({ ...v, location_id: e.target.value }))}>
                  <option value="">Umum unit</option>
                  {locations.filter((l) => !mv.unit_id || l.unit_id === mv.unit_id).map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
                </select>
              </label>
              <label>Waktu<input type="datetime-local" value={mv.occurred_at} onChange={(e) => setMv((v) => ({ ...v, occurred_at: e.target.value }))} /></label>
              <label className="span-2">Catatan / Alasan (wajib untuk koreksi)<textarea required={mv.movement_kind === 'adjustment'} value={mv.note} onChange={(e) => setMv((v) => ({ ...v, note: e.target.value }))} /></label>
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setMoveOpen(false)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Menyimpan…' : 'Catat ke Ledger'}</button>
            </div>
          </form>
        </Modal>
      )}

      {transferOpen && (
        <Modal eyebrow="RPC ATOMIK · transfer_stock()" title="Transfer BHP Antar Gudang / Unit" onClose={() => setTransferOpen(false)}>
          <form onSubmit={submitTransfer}>
            <p className="notice info-msg">
              Sistem otomatis mencatat pasangan <b>transfer_out (−)</b> di lokasi asal dan <b>transfer_in (+)</b> di tujuan dalam 1 transaksi atomik.
            </p>
            <div className="form-grid">
              <label className="span-2">
                Barang Habis Pakai
                <select value={tr.item_id} required onChange={(e) => setTr((v) => ({ ...v, item_id: e.target.value }))}>
                  <option value="">Pilih barang…</option>
                  {consumables.map((c) => <option key={c.id} value={c.id}>{c.item_code} · {c.name}</option>)}
                </select>
              </label>
              <label>
                Unit Asal
                <select value={tr.from_unit_id} required onChange={(e) => setTr((v) => ({ ...v, from_unit_id: e.target.value, from_location_id: '' }))}>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}
                </select>
              </label>
              <label>
                Gudang Asal
                <select value={tr.from_location_id} onChange={(e) => setTr((v) => ({ ...v, from_location_id: e.target.value }))}>
                  <option value="">Umum unit</option>
                  {locations.filter((l) => l.unit_id === tr.from_unit_id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </label>
              <label>
                Unit Tujuan
                <select value={tr.to_unit_id} required onChange={(e) => setTr((v) => ({ ...v, to_unit_id: e.target.value, to_location_id: '' }))}>
                  {allUnits.map((u) => <option key={u.id} value={u.id}>{u.code}</option>)}
                </select>
              </label>
              <label>
                Gudang Tujuan
                <select value={tr.to_location_id} onChange={(e) => setTr((v) => ({ ...v, to_location_id: e.target.value }))}>
                  <option value="">Umum unit</option>
                  {locations.filter((l) => l.unit_id === tr.to_unit_id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </label>
              <label>Jumlah Transfer<input type="number" step="any" min="0.001" required value={tr.quantity} onChange={(e) => setTr((v) => ({ ...v, quantity: e.target.value }))} /></label>
              <label>Catatan<input value={tr.note} onChange={(e) => setTr((v) => ({ ...v, note: e.target.value }))} placeholder="Distribusi ke unit tujuan" /></label>
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setTransferOpen(false)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Memproses…' : 'Transfer Sekarang'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
