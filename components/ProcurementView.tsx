'use client';

import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Modal } from './Modal';
import { MONTH_NAMES, STATUS_LABELS, statusTone } from '@/lib/constants';
import { exportCsv } from '@/lib/export';
import { getInventoryDocSignedUrl, uploadInventoryDoc } from '@/lib/supabase/data';
import { fmtDate, fmtMoney, todayISO } from '@/lib/validation';
import type { CatalogItem, Location, Procurement, ProcurementLine, Supplier, Unit } from '@/lib/types';
import { Download, ExternalLink, PackageCheck, Plus, Trash2 } from 'lucide-react';

type DraftLine = {
  item_id: string;
  proposed_item_name: string;
  description: string;
  quantity_ordered: string;
  unit_cost: string;
  is_loanable: boolean;
  location_id: string;
};

type ReceiveEntry = {
  line_id: string;
  description: string;
  kind: 'asset' | 'consumable' | 'unknown';
  remaining: number;
  quantity_to_receive: string;
  location_id: string;
  is_loanable: boolean;
  asset_code_prefix: string;
};

type ProcurementViewProps = {
  supabase: SupabaseClient;
  procurements: Procurement[];
  units: Unit[];
  suppliers: Supplier[];
  catalog: CatalogItem[];
  locations: Location[];
  canOperate: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
};

export function ProcurementView({
  supabase,
  procurements,
  units,
  suppliers,
  catalog,
  locations,
  canOperate,
  loading,
  onRefresh,
  onError,
  onNotice,
}: ProcurementViewProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [receiveDoc, setReceiveDoc] = useState<Procurement | null>(null);
  const [saving, setSaving] = useState(false);
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);

  const now = new Date();
  const [header, setHeader] = useState({
    unit_id: units[0]?.id ?? '',
    supplier_id: '',
    document_number: '',
    document_kind: 'invoice',
    status: 'pending_review',
    budget_year: String(now.getFullYear()),
    budget_month: String(now.getMonth() + 1),
    document_date: todayISO(),
    notes: '',
  });
  const [lines, setLines] = useState<DraftLine[]>([
    { item_id: '', proposed_item_name: '', description: '', quantity_ordered: '1', unit_cost: '0', is_loanable: false, location_id: '' },
  ]);
  const [receiveEntries, setReceiveEntries] = useState<ReceiveEntry[]>([]);
  const [receiveDate, setReceiveDate] = useState(todayISO());

  function addLine() {
    setLines((prev) => [
      ...prev,
      { item_id: '', proposed_item_name: '', description: '', quantity_ordered: '1', unit_cost: '0', is_loanable: false, location_id: '' },
    ]);
  }

  function updateLine(idx: number, patch: Partial<DraftLine>) {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }

  function openReceive(doc: Procurement) {
    const entries: ReceiveEntry[] = (doc.procurement_lines ?? []).map((l: ProcurementLine) => {
      const cat = catalog.find((c) => c.id === l.item_id);
      const remaining = Math.max(0, Number(l.quantity_ordered) - Number(l.quantity_received));
      return {
        line_id: l.id,
        description: l.description,
        kind: cat?.kind ?? 'unknown',
        remaining,
        quantity_to_receive: String(remaining),
        location_id: l.location_id ?? '',
        is_loanable: !!l.is_loanable,
        asset_code_prefix: l.asset_code_prefix ?? '',
      };
    });
    setReceiveEntries(entries);
    setReceiveDate(todayISO());
    setReceiveDoc(doc);
  }

  async function submitCreate(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    onError('');

    const validLines = lines.filter((l) => l.description.trim() && Number(l.quantity_ordered) > 0);
    if (!validLines.length) {
      onError('Tambahkan minimal 1 baris item pengadaan.');
      setSaving(false);
      return;
    }

    let attachmentPath: string | null = null;
    if (invoiceFile) {
      const unitCode = units.find((u) => u.id === header.unit_id)?.code ?? 'GEN';
      const up = await uploadInventoryDoc(supabase, unitCode, 'invoices', invoiceFile);
      if (up.error) {
        onError(`Gagal unggah PDF invoice: ${up.error}`);
        setSaving(false);
        return;
      }
      attachmentPath = up.path;
    }

    const total = validLines.reduce((s, l) => s + Number(l.quantity_ordered || 0) * Number(l.unit_cost || 0), 0);

    const { data: doc, error: docErr } = await supabase
      .from('procurement_documents')
      .insert({
        unit_id: header.unit_id,
        supplier_id: header.supplier_id || null,
        document_number: header.document_number.trim() || null,
        document_kind: header.document_kind,
        status: header.status,
        budget_year: Number(header.budget_year) || null,
        budget_month: Number(header.budget_month) || null,
        document_date: header.document_date || null,
        total_amount: total,
        attachment_path: attachmentPath,
        notes: header.notes.trim() || null,
      })
      .select('id')
      .single();

    if (docErr || !doc) {
      onError(docErr?.message ?? 'Gagal menyimpan dokumen pengadaan.');
      setSaving(false);
      return;
    }

    const linePayloads = validLines.map((l) => ({
      unit_id: header.unit_id,
      document_id: doc.id,
      item_id: l.item_id || null,
      proposed_item_name: l.item_id ? null : l.proposed_item_name.trim() || l.description.trim(),
      description: l.description.trim(),
      quantity_ordered: Number(l.quantity_ordered),
      quantity_received: 0,
      unit_cost: Number(l.unit_cost || 0),
      is_loanable: l.is_loanable,
      location_id: l.location_id || null,
    }));

    const { error: lineErr } = await supabase.from('procurement_lines').insert(linePayloads);
    if (lineErr) {
      await supabase.from('procurement_documents').delete().eq('id', doc.id);
      onError(lineErr.message);
    } else {
      setCreateOpen(false);
      setInvoiceFile(null);
      setLines([{ item_id: '', proposed_item_name: '', description: '', quantity_ordered: '1', unit_cost: '0', is_loanable: false, location_id: '' }]);
      onNotice('Dokumen pengadaan multi-item tersimpan. Klik "Terima Barang" saat fisik tiba untuk membuat Aset/Stok BHP otomatis.');
      await onRefresh();
    }
    setSaving(false);
  }

  async function submitReceive(e: FormEvent) {
    e.preventDefault();
    if (!receiveDoc) return;
    setSaving(true);
    onError('');

    const payload = receiveEntries
      .filter((r) => Number(r.quantity_to_receive) > 0)
      .map((r) => ({
        line_id: r.line_id,
        quantity_to_receive: Number(r.quantity_to_receive),
        location_id: r.location_id || null,
        is_loanable: r.is_loanable,
        asset_code_prefix: r.asset_code_prefix.trim() || null,
      }));

    if (!payload.length) {
      onError('Isi minimal 1 baris dengan jumlah diterima > 0.');
      setSaving(false);
      return;
    }

    const { data, error } = await supabase.rpc('receive_procurement', {
      p_document_id: receiveDoc.id,
      p_received_at: receiveDate,
      p_lines: payload,
    });

    if (error) onError(error.message);
    else {
      const res = data as { created_assets?: number; created_movements?: number } | null;
      setReceiveDoc(null);
      onNotice(`Penerimaan selesai! ${res?.created_assets ?? 0} aset tetap dibuat otomatis, ${res?.created_movements ?? 0} mutasi BHP tercatat.`);
      await onRefresh();
    }
    setSaving(false);
  }

  async function viewAttachment(path: string) {
    const url = await getInventoryDocSignedUrl(supabase, path);
    if (url) window.open(url, '_blank', 'noopener');
    else onError('Gagal membuka file lampiran invoice.');
  }

  const grandTotal = lines.reduce((s, l) => s + Number(l.quantity_ordered || 0) * Number(l.unit_cost || 0), 0);

  return (
    <>
      <section className="panel">
        <div className="panel-top">
          <div>
            <h2>Dokumen Pengadaan Multi-Item <span className="count-pill">{procurements.length}</span></h2>
            <p>Dari pembelian hingga penerimaan 1-klik (<span className="mono">receive_procurement()</span>) yang otomatis mengisi Aset Tetap atau Ledger BHP.</p>
          </div>
          <div className="head-actions">
            <button
              type="button"
              className="secondary-btn"
              onClick={() =>
                exportCsv(
                  procurements.map((p) => ({
                    nomor: p.document_number,
                    unit: p.units?.code,
                    pemasok: p.suppliers?.name,
                    jenis: p.document_kind,
                    status: STATUS_LABELS[p.status] ?? p.status,
                    tahun_anggaran: p.budget_year,
                    bulan_anggaran: p.budget_month,
                    tanggal_dokumen: p.document_date,
                    tanggal_diterima: p.received_at,
                    total: p.total_amount,
                    jumlah_baris: p.procurement_lines?.length ?? 0,
                  })),
                  'pengadaan-sekolah.csv',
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
                  setHeader((h) => ({ ...h, unit_id: h.unit_id || units[0]?.id || '' }));
                  setCreateOpen(true);
                }}
              >
                <Plus size={15} /> Buat Pengadaan
              </button>
            )}
          </div>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>NOMOR</th>
                <th>UNIT</th>
                <th>ANGGARAN</th>
                <th>PEMASOK</th>
                <th>STATUS</th>
                <th>NILAI</th>
                <th>BARIS</th>
                <th>LAMPIRAN</th>
                <th>AKSI</th>
              </tr>
            </thead>
            <tbody>
              {procurements.map((p) => {
                const hasRemaining = (p.procurement_lines ?? []).some(
                  (l) => Number(l.quantity_received) < Number(l.quantity_ordered),
                );
                return (
                  <tr key={p.id}>
                    <td className="code-cell">{p.document_number || '—'}<small>{fmtDate(p.document_date)}</small></td>
                    <td>{p.units?.code ?? '—'}</td>
                    <td>{p.budget_year ? `${p.budget_month ? MONTH_NAMES[p.budget_month - 1]?.slice(0, 3) + ' ' : ''}${p.budget_year}` : '—'}</td>
                    <td>{p.suppliers?.name ?? '—'}</td>
                    <td><span className={`pill ${statusTone(p.status)}`}>{STATUS_LABELS[p.status] ?? p.status}</span></td>
                    <td>{fmtMoney(Number(p.total_amount))}</td>
                    <td>{p.procurement_lines?.length ?? 0} item</td>
                    <td>
                      {p.attachment_path ? (
                        <button type="button" className="text-btn" onClick={() => void viewAttachment(p.attachment_path!)}>
                          <ExternalLink size={13} /> PDF
                        </button>
                      ) : '—'}
                    </td>
                    <td className="actions">
                      {canOperate && p.status !== 'cancelled' && (p.procurement_lines?.length ?? 0) > 0 && hasRemaining && (
                        <button type="button" className="small-btn accent" onClick={() => openReceive(p)}>
                          <PackageCheck size={13} /> Terima Barang
                        </button>
                      )}
                      {p.status === 'received' && <span className="subtle">Selesai {fmtDate(p.received_at)}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!procurements.length && <div className="empty-state">{loading ? 'Memuat pengadaan…' : 'Belum ada dokumen pengadaan.'}</div>}
        </div>
      </section>

      {createOpen && (
        <Modal title="Buat Dokumen Pengadaan Multi-Item" onClose={() => setCreateOpen(false)} wide>
          <form onSubmit={submitCreate}>
            <div className="form-grid">
              <label>
                Unit
                <select value={header.unit_id} required onChange={(e) => setHeader((h) => ({ ...h, unit_id: e.target.value }))}>
                  <option value="">Pilih…</option>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}</option>)}
                </select>
              </label>
              <label>
                Pemasok
                <select value={header.supplier_id} onChange={(e) => setHeader((h) => ({ ...h, supplier_id: e.target.value }))}>
                  <option value="">Opsional…</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label>No. Faktur / Dokumen<input value={header.document_number} onChange={(e) => setHeader((h) => ({ ...h, document_number: e.target.value }))} placeholder="INV/2026/001" /></label>
              <label>
                Jenis Dokumen
                <select value={header.document_kind} onChange={(e) => setHeader((h) => ({ ...h, document_kind: e.target.value }))}>
                  <option value="invoice">Invoice / Faktur</option>
                  <option value="proforma">Proforma</option>
                  <option value="other">Lainnya</option>
                </select>
              </label>
              <label>Tanggal Dokumen<input type="date" value={header.document_date} onChange={(e) => setHeader((h) => ({ ...h, document_date: e.target.value }))} /></label>
              <div className="inline-2">
                <label>Thn Anggaran<input type="number" min="2000" max="2200" value={header.budget_year} onChange={(e) => setHeader((h) => ({ ...h, budget_year: e.target.value }))} /></label>
                <label>Bln Anggaran<input type="number" min="1" max="12" value={header.budget_month} onChange={(e) => setHeader((h) => ({ ...h, budget_month: e.target.value }))} /></label>
              </div>
              <label className="span-2">
                Upload Invoice PDF / Foto (opsional · Supabase Storage)
                <input type="file" accept="application/pdf,image/*" onChange={(e) => setInvoiceFile(e.target.files?.[0] ?? null)} />
              </label>
            </div>

            <div className="lines-head">
              <p className="form-section-label">Daftar Item Pengadaan ({lines.length})</p>
              <button type="button" className="small-btn" onClick={addLine}><Plus size={13} /> Tambah Baris</button>
            </div>

            <div className="lines-stack">
              {lines.map((l, idx) => {
                const cat = catalog.find((c) => c.id === l.item_id);
                return (
                  <div className="line-box" key={idx}>
                    <div className="form-grid">
                      <label>
                        Katalog (opsional)
                        <select
                          value={l.item_id}
                          onChange={(e) => {
                            const found = catalog.find((c) => c.id === e.target.value);
                            updateLine(idx, {
                              item_id: e.target.value,
                              description: found && !l.description ? found.name : l.description,
                            });
                          }}
                        >
                          <option value="">Usul item baru…</option>
                          {catalog.map((c) => <option key={c.id} value={c.id}>[{c.kind === 'asset' ? 'ASET' : 'BHP'}] {c.item_code} · {c.name}</option>)}
                        </select>
                      </label>
                      <label>Deskripsi Barang<input required value={l.description} onChange={(e) => updateLine(idx, { description: e.target.value })} /></label>
                      <label>Jumlah Dipesan<input type="number" step="any" min="0.001" required value={l.quantity_ordered} onChange={(e) => updateLine(idx, { quantity_ordered: e.target.value })} /></label>
                      <label>Harga Satuan (Rp)<input type="number" min="0" required value={l.unit_cost} onChange={(e) => updateLine(idx, { unit_cost: e.target.value })} /></label>
                      <label>
                        Lokasi Simpan Awal
                        <select value={l.location_id} onChange={(e) => updateLine(idx, { location_id: e.target.value })}>
                          <option value="">Pilih saat terima…</option>
                          {locations.filter((loc) => !header.unit_id || loc.unit_id === header.unit_id).map((loc) => (
                            <option key={loc.id} value={loc.id}>{loc.code} · {loc.name}</option>
                          ))}
                        </select>
                      </label>
                      {cat?.kind === 'asset' && (
                        <label>
                          Jalur Aset Tetap
                          <select value={l.is_loanable ? 'true' : 'false'} onChange={(e) => updateLine(idx, { is_loanable: e.target.value === 'true' })}>
                            <option value="false">Terpasang (in_use)</option>
                            <option value="true">Pool Pinjam (available)</option>
                          </select>
                        </label>
                      )}
                    </div>
                    {lines.length > 1 && (
                      <button type="button" className="text-btn danger-link" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}>
                        <Trash2 size={13} /> Hapus baris
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="total-bar">Total Estimasi: <strong>{fmtMoney(grandTotal)}</strong></div>
            <label className="span-2" style={{ display: 'grid', gap: 6, marginTop: 10 }}>
              <span className="subtle">Catatan</span>
              <textarea value={header.notes} onChange={(e) => setHeader((h) => ({ ...h, notes: e.target.value }))} />
            </label>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setCreateOpen(false)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan Dokumen'}</button>
            </div>
          </form>
        </Modal>
      )}

      {receiveDoc && (
        <Modal eyebrow="RPC ATOMIK · receive_procurement()" title={`Terima Barang · ${receiveDoc.document_number || 'Dokumen'}`} onClose={() => setReceiveDoc(null)} wide>
          <form onSubmit={submitReceive}>
            <p className="notice info-msg">
              Aset Tetap otomatis dibuat sebanyak N baris dengan kode unik (status Pool/Terpasang). BHP otomatis masuk sebagai mutasi <b>receipt (+)</b>.
            </p>
            <label style={{ display: 'grid', gap: 6, maxWidth: 220, marginBottom: 12 }}>
              <span className="subtle">Tanggal Terima Fisik</span>
              <input type="date" required value={receiveDate} onChange={(e) => setReceiveDate(e.target.value)} />
            </label>

            <div className="lines-stack">
              {receiveEntries.map((r, idx) => (
                <div className="line-box" key={r.line_id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <b>{r.description}</b>
                    <span className={`pill ${r.kind === 'asset' ? 'accent' : 'violet'}`}>
                      {r.kind === 'asset' ? 'Aset Tetap' : r.kind === 'consumable' ? 'BHP' : 'Tanpa Katalog'} · Sisa {r.remaining}
                    </span>
                  </div>
                  <div className="form-grid">
                    <label>
                      Jumlah Diterima Sekarang
                      <input
                        type="number"
                        step={r.kind === 'asset' ? '1' : 'any'}
                        min="0"
                        max={r.remaining}
                        value={r.quantity_to_receive}
                        onChange={(e) => setReceiveEntries((prev) => prev.map((x, i) => (i === idx ? { ...x, quantity_to_receive: e.target.value } : x)))}
                      />
                    </label>
                    <label>
                      Lokasi Simpan
                      <select
                        value={r.location_id}
                        onChange={(e) => setReceiveEntries((prev) => prev.map((x, i) => (i === idx ? { ...x, location_id: e.target.value } : x)))}
                      >
                        <option value="">Belum ditentukan</option>
                        {locations.filter((l) => l.unit_id === receiveDoc.unit_id).map((l) => (
                          <option key={l.id} value={l.id}>{l.code} · {l.name}</option>
                        ))}
                      </select>
                    </label>
                    {r.kind === 'asset' && (
                      <>
                        <label>
                          Jalur Aset
                          <select
                            value={r.is_loanable ? 'true' : 'false'}
                            onChange={(e) => setReceiveEntries((prev) => prev.map((x, i) => (i === idx ? { ...x, is_loanable: e.target.value === 'true' } : x)))}
                          >
                            <option value="false">Terpasang (in_use)</option>
                            <option value="true">Pool Pinjam (available)</option>
                          </select>
                        </label>
                        <label>
                          Prefix Kode Aset (opsional)
                          <input
                            value={r.asset_code_prefix}
                            placeholder="Otomatis: UNIT-KODE"
                            onChange={(e) => setReceiveEntries((prev) => prev.map((x, i) => (i === idx ? { ...x, asset_code_prefix: e.target.value } : x)))}
                          />
                        </label>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setReceiveDoc(null)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Memproses…' : 'Terima & Buat Inventaris'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
