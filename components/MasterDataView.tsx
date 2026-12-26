'use client';

import { useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Modal } from './Modal';
import { STATUS_LABELS, statusTone } from '@/lib/constants';
import type { CatalogItem, Category, Location, Supplier, Unit } from '@/lib/types';
import { CheckCircle2, Plus } from 'lucide-react';

type MasterDataViewProps = {
  supabase: SupabaseClient;
  catalog: CatalogItem[];
  categories: Category[];
  locations: Location[];
  suppliers: Supplier[];
  units: Unit[];
  isSuperAdmin: boolean;
  canOperate: boolean;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
};

type Tab = 'catalog' | 'locations' | 'categories' | 'suppliers';

export function MasterDataView({
  supabase,
  catalog,
  categories,
  locations,
  suppliers,
  units,
  isSuperAdmin,
  canOperate,
  onRefresh,
  onError,
  onNotice,
}: MasterDataViewProps) {
  const [tab, setTab] = useState<Tab>('catalog');
  const [modal, setModal] = useState<{ kind: Tab; id: string | null } | null>(null);
  const [saving, setSaving] = useState(false);

  const [catForm, setCatForm] = useState({ item_code: '', name: '', kind: 'asset' as 'asset' | 'consumable', unit_of_measure: 'unit', minimum_stock: '0', brand: '', model: '', specification: '', category_id: '', status: 'active' });
  const [locForm, setLocForm] = useState({ unit_id: units[0]?.id ?? '', code: '', name: '', is_active: true });
  const [cgForm, setCgForm] = useState({ code: '', name: '', kind: 'asset' as 'asset' | 'consumable', is_active: true });
  const [supForm, setSupForm] = useState({ name: '', phone: '', email: '', tax_id: '', notes: '', is_active: true });

  async function approveCatalogItem(item: CatalogItem) {
    const { error } = await supabase.from('item_catalog').update({ status: 'active' }).eq('id', item.id);
    if (error) onError(error.message);
    else { onNotice(`Item katalog "${item.name}" diaktifkan.`); await onRefresh(); }
  }

  async function saveModal(e: FormEvent) {
    e.preventDefault();
    if (!modal) return;
    setSaving(true);
    onError('');
    let err: { message: string } | null = null;

    if (modal.kind === 'catalog') {
      const payload = {
        item_code: catForm.item_code.trim(),
        name: catForm.name.trim(),
        kind: catForm.kind,
        unit_of_measure: catForm.unit_of_measure.trim() || 'pcs',
        minimum_stock: Number(catForm.minimum_stock || 0),
        brand: catForm.brand.trim() || null,
        model: catForm.model.trim() || null,
        specification: catForm.specification.trim() || null,
        category_id: catForm.category_id || null,
        status: isSuperAdmin ? catForm.status : 'pending_review',
        ...(modal.id ? {} : !isSuperAdmin ? { requested_unit_id: units[0]?.id ?? null } : {}),
      };
      ({ error: err } = modal.id
        ? await supabase.from('item_catalog').update(payload).eq('id', modal.id)
        : await supabase.from('item_catalog').insert(payload));
    } else if (modal.kind === 'locations') {
      const payload = { unit_id: locForm.unit_id, code: locForm.code.trim(), name: locForm.name.trim(), is_active: locForm.is_active };
      ({ error: err } = modal.id
        ? await supabase.from('locations').update(payload).eq('id', modal.id)
        : await supabase.from('locations').insert(payload));
    } else if (modal.kind === 'categories') {
      const payload = { code: cgForm.code.trim(), name: cgForm.name.trim(), kind: cgForm.kind, is_active: cgForm.is_active };
      ({ error: err } = modal.id
        ? await supabase.from('item_categories').update(payload).eq('id', modal.id)
        : await supabase.from('item_categories').insert(payload));
    } else {
      const payload = { name: supForm.name.trim(), phone: supForm.phone.trim() || null, email: supForm.email.trim() || null, tax_id: supForm.tax_id.trim() || null, notes: supForm.notes.trim() || null, is_active: supForm.is_active };
      ({ error: err } = modal.id
        ? await supabase.from('suppliers').update(payload).eq('id', modal.id)
        : await supabase.from('suppliers').insert(payload));
    }

    if (err) onError(err.message);
    else {
      setModal(null);
      onNotice('Data master berhasil disimpan.');
      await onRefresh();
    }
    setSaving(false);
  }

  return (
    <>
      <div className="subtabs">
        <button type="button" className={tab === 'catalog' ? 'active' : ''} onClick={() => setTab('catalog')}>Katalog Barang ({catalog.length})</button>
        <button type="button" className={tab === 'locations' ? 'active' : ''} onClick={() => setTab('locations')}>Lokasi / Ruangan ({locations.length})</button>
        <button type="button" className={tab === 'categories' ? 'active' : ''} onClick={() => setTab('categories')}>Kategori ({categories.length})</button>
        <button type="button" className={tab === 'suppliers' ? 'active' : ''} onClick={() => setTab('suppliers')}>Pemasok ({suppliers.length})</button>
      </div>

      {tab === 'catalog' && (
        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>Katalog Barang (Aset Tetap &amp; BHP)</h2>
              <p>PJ Unit dapat mengajukan item baru (<span className="mono">pending_review</span>); Super Admin menyetujui &amp; mengaktifkan.</p>
            </div>
            {(isSuperAdmin || canOperate) && (
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  setCatForm({ item_code: '', name: '', kind: 'asset', unit_of_measure: 'unit', minimum_stock: '0', brand: '', model: '', specification: '', category_id: '', status: 'active' });
                  setModal({ kind: 'catalog', id: null });
                }}
              >
                <Plus size={15} /> {isSuperAdmin ? 'Tambah Katalog' : 'Ajukan Katalog Baru'}
              </button>
            )}
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>KODE</th><th>NAMA</th><th>JENIS</th><th>KATEGORI</th><th>SATUAN</th><th>STOK MIN</th><th>STATUS</th><th>AKSI</th></tr></thead>
              <tbody>
                {catalog.map((c) => (
                  <tr key={c.id}>
                    <td className="code-cell">{c.item_code}</td>
                    <td><b>{c.name}</b><small>{[c.brand, c.model].filter(Boolean).join(' ') || '—'}</small></td>
                    <td><span className={`pill ${c.kind === 'asset' ? 'accent' : 'violet'}`}>{c.kind === 'asset' ? 'Aset Tetap' : 'BHP'}</span></td>
                    <td>{c.item_categories?.name || categories.find((x) => x.id === c.category_id)?.name || '—'}</td>
                    <td>{c.unit_of_measure}</td>
                    <td>{Number(c.minimum_stock).toLocaleString('id-ID')}</td>
                    <td><span className={`pill ${statusTone(c.status)}`}>{STATUS_LABELS[c.status] ?? c.status}</span></td>
                    <td className="actions">
                      {isSuperAdmin && c.status === 'pending_review' && (
                        <button type="button" className="small-btn ok" onClick={() => void approveCatalogItem(c)}>
                          <CheckCircle2 size={12} /> Aktifkan
                        </button>
                      )}
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setCatForm({
                              item_code: c.item_code,
                              name: c.name,
                              kind: c.kind,
                              unit_of_measure: c.unit_of_measure,
                              minimum_stock: String(c.minimum_stock),
                              brand: c.brand ?? '',
                              model: c.model ?? '',
                              specification: c.specification ?? '',
                              category_id: c.category_id ?? '',
                              status: c.status,
                            });
                            setModal({ kind: 'catalog', id: c.id });
                          }}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'locations' && (
        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>Master Lokasi &amp; Ruangan</h2>
              <p>Ruang kelas, lab, gudang BHP, dan pool sarpras per unit.</p>
            </div>
            {canOperate && (
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  setLocForm({ unit_id: units[0]?.id ?? '', code: '', name: '', is_active: true });
                  setModal({ kind: 'locations', id: null });
                }}
              >
                <Plus size={15} /> Tambah Lokasi
              </button>
            )}
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>KODE</th><th>NAMA RUANGAN</th><th>UNIT</th><th>STATUS</th><th>AKSI</th></tr></thead>
              <tbody>
                {locations.map((l) => (
                  <tr key={l.id}>
                    <td className="code-cell">{l.code}</td>
                    <td><b>{l.name}</b></td>
                    <td>{l.units?.code || units.find((u) => u.id === l.unit_id)?.code || '—'}</td>
                    <td><span className={`pill ${l.is_active ? 'ok' : 'neutral'}`}>{l.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
                    <td className="actions">
                      {canOperate && (
                        <button type="button" onClick={() => { setLocForm({ unit_id: l.unit_id, code: l.code, name: l.name, is_active: l.is_active }); setModal({ kind: 'locations', id: l.id }); }}>Edit</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!locations.length && <div className="empty-state">Belum ada lokasi ruangan.</div>}
          </div>
        </section>
      )}

      {tab === 'categories' && (
        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>Master Kategori Barang</h2>
              <p>Pengelompokan katalog Aset Tetap &amp; Barang Habis Pakai.</p>
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                className="primary-btn"
                onClick={() => { setCgForm({ code: '', name: '', kind: 'asset', is_active: true }); setModal({ kind: 'categories', id: null }); }}
              >
                <Plus size={15} /> Tambah Kategori
              </button>
            )}
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>KODE</th><th>NAMA KATEGORI</th><th>JENIS</th><th>STATUS</th><th>AKSI</th></tr></thead>
              <tbody>
                {categories.map((c) => (
                  <tr key={c.id}>
                    <td className="code-cell">{c.code}</td>
                    <td><b>{c.name}</b></td>
                    <td><span className={`pill ${c.kind === 'asset' ? 'accent' : 'violet'}`}>{c.kind === 'asset' ? 'Aset Tetap' : 'BHP'}</span></td>
                    <td><span className={`pill ${c.is_active ? 'ok' : 'neutral'}`}>{c.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
                    <td className="actions">
                      {isSuperAdmin && (
                        <button type="button" onClick={() => { setCgForm({ code: c.code, name: c.name, kind: c.kind, is_active: c.is_active }); setModal({ kind: 'categories', id: c.id }); }}>Edit</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!categories.length && <div className="empty-state">Belum ada kategori barang.</div>}
          </div>
        </section>
      )}

      {tab === 'suppliers' && (
        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>Master Pemasok / Vendor</h2>
              <p>Daftar toko, rekanan pengadaan, dan vendor perawatan.</p>
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                className="primary-btn"
                onClick={() => { setSupForm({ name: '', phone: '', email: '', tax_id: '', notes: '', is_active: true }); setModal({ kind: 'suppliers', id: null }); }}
              >
                <Plus size={15} /> Tambah Pemasok
              </button>
            )}
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>NAMA</th><th>TELEPON</th><th>EMAIL</th><th>NPWP</th><th>STATUS</th><th>AKSI</th></tr></thead>
              <tbody>
                {suppliers.map((s) => (
                  <tr key={s.id}>
                    <td><b>{s.name}</b></td>
                    <td>{s.phone || '—'}</td>
                    <td>{s.email || '—'}</td>
                    <td>{s.tax_id || '—'}</td>
                    <td><span className={`pill ${s.is_active ? 'ok' : 'neutral'}`}>{s.is_active ? 'Aktif' : 'Nonaktif'}</span></td>
                    <td className="actions">
                      {isSuperAdmin && (
                        <button type="button" onClick={() => { setSupForm({ name: s.name, phone: s.phone ?? '', email: s.email ?? '', tax_id: s.tax_id ?? '', notes: s.notes ?? '', is_active: s.is_active }); setModal({ kind: 'suppliers', id: s.id }); }}>Edit</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!suppliers.length && <div className="empty-state">Belum ada data pemasok.</div>}
          </div>
        </section>
      )}

      {modal && (
        <Modal
          title={`${modal.id ? 'Ubah' : 'Tambah'} ${modal.kind === 'catalog' ? 'Item Katalog' : modal.kind === 'locations' ? 'Lokasi' : modal.kind === 'categories' ? 'Kategori' : 'Pemasok'}`}
          onClose={() => setModal(null)}
        >
          <form onSubmit={saveModal}>
            <div className="form-grid">
              {modal.kind === 'catalog' && (
                <>
                  <label>Kode Item<input required value={catForm.item_code} onChange={(e) => setCatForm((f) => ({ ...f, item_code: e.target.value }))} placeholder="PRJ-01" /></label>
                  <label>Nama Barang<input required value={catForm.name} onChange={(e) => setCatForm((f) => ({ ...f, name: e.target.value }))} /></label>
                  <label>
                    Jenis
                    <select value={catForm.kind} onChange={(e) => setCatForm((f) => ({ ...f, kind: e.target.value as 'asset' | 'consumable' }))}>
                      <option value="asset">Aset Tetap</option>
                      <option value="consumable">Barang Habis Pakai</option>
                    </select>
                  </label>
                  <label>
                    Kategori
                    <select value={catForm.category_id} onChange={(e) => setCatForm((f) => ({ ...f, category_id: e.target.value }))}>
                      <option value="">Tanpa kategori</option>
                      {categories.map((cg) => <option key={cg.id} value={cg.id}>{cg.name}</option>)}
                    </select>
                  </label>
                  <label>Satuan<input required value={catForm.unit_of_measure} onChange={(e) => setCatForm((f) => ({ ...f, unit_of_measure: e.target.value }))} /></label>
                  <label>Stok Minimum (BHP)<input type="number" min="0" value={catForm.minimum_stock} onChange={(e) => setCatForm((f) => ({ ...f, minimum_stock: e.target.value }))} /></label>
                  <label>Merek<input value={catForm.brand} onChange={(e) => setCatForm((f) => ({ ...f, brand: e.target.value }))} /></label>
                  <label>Model<input value={catForm.model} onChange={(e) => setCatForm((f) => ({ ...f, model: e.target.value }))} /></label>
                  <label className="span-2">Spesifikasi<input value={catForm.specification} onChange={(e) => setCatForm((f) => ({ ...f, specification: e.target.value }))} /></label>
                  {isSuperAdmin && (
                    <label>
                      Status
                      <select value={catForm.status} onChange={(e) => setCatForm((f) => ({ ...f, status: e.target.value }))}>
                        <option value="active">Aktif</option>
                        <option value="pending_review">Menunggu Tinjauan</option>
                        <option value="archived">Arsip</option>
                      </select>
                    </label>
                  )}
                </>
              )}
              {modal.kind === 'locations' && (
                <>
                  <label>
                    Unit
                    <select value={locForm.unit_id} required onChange={(e) => setLocForm((f) => ({ ...f, unit_id: e.target.value }))}>
                      {units.map((u) => <option key={u.id} value={u.id}>{u.code} · {u.name}</option>)}
                    </select>
                  </label>
                  <label>Kode Lokasi<input required value={locForm.code} placeholder="R-11IPA2" onChange={(e) => setLocForm((f) => ({ ...f, code: e.target.value }))} /></label>
                  <label className="span-2">Nama Ruangan<input required value={locForm.name} placeholder="Ruang 11 IPA 2" onChange={(e) => setLocForm((f) => ({ ...f, name: e.target.value }))} /></label>
                </>
              )}
              {modal.kind === 'categories' && (
                <>
                  <label>Kode Kategori<input required value={cgForm.code} placeholder="ELK" onChange={(e) => setCgForm((f) => ({ ...f, code: e.target.value }))} /></label>
                  <label>Nama Kategori<input required value={cgForm.name} placeholder="Elektronik" onChange={(e) => setCgForm((f) => ({ ...f, name: e.target.value }))} /></label>
                  <label>
                    Jenis
                    <select value={cgForm.kind} onChange={(e) => setCgForm((f) => ({ ...f, kind: e.target.value as 'asset' | 'consumable' }))}>
                      <option value="asset">Aset Tetap</option>
                      <option value="consumable">Barang Habis Pakai</option>
                    </select>
                  </label>
                </>
              )}
              {modal.kind === 'suppliers' && (
                <>
                  <label className="span-2">Nama Pemasok<input required value={supForm.name} onChange={(e) => setSupForm((f) => ({ ...f, name: e.target.value }))} /></label>
                  <label>Telepon<input value={supForm.phone} onChange={(e) => setSupForm((f) => ({ ...f, phone: e.target.value }))} /></label>
                  <label>Email<input type="email" value={supForm.email} onChange={(e) => setSupForm((f) => ({ ...f, email: e.target.value }))} /></label>
                  <label>NPWP<input value={supForm.tax_id} onChange={(e) => setSupForm((f) => ({ ...f, tax_id: e.target.value }))} /></label>
                  <label className="span-2">Catatan<textarea value={supForm.notes} onChange={(e) => setSupForm((f) => ({ ...f, notes: e.target.value }))} /></label>
                </>
              )}
            </div>
            <div className="form-footer">
              <button type="button" className="secondary-btn" onClick={() => setModal(null)}>Batal</button>
              <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
