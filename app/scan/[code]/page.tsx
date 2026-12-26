'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { CONDITION_LABELS, CONDITION_OPTIONS, STATUS_LABELS, normalizeCondition, normalizeRole, statusTone } from '@/lib/constants';
import { fmtDate, fmtDateTime } from '@/lib/validation';
import type { AppRole, Asset, AssetCondition, Loan } from '@/lib/types';
import type { User } from '@supabase/supabase-js';
import { ArrowLeft, CheckCircle2, CircleAlert, LogIn, QrCode, Undo2, Wrench, ArrowDownLeft } from 'lucide-react';

export default function ScanAssetDetailPage() {
  const params = useParams<{ code: string }>();
  const assetCode = decodeURIComponent(String(params?.code ?? '')).trim();
  const supabase = useMemo(() => createClient(), []);

  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [profileName, setProfileName] = useState('');
  const [asset, setAsset] = useState<Asset | null>(null);
  const [activeLoan, setActiveLoan] = useState<Loan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<'none' | 'return' | 'repair' | 'checkout'>('none');
  const [saving, setSaving] = useState(false);

  // Action forms
  const [cond, setCond] = useState<AssetCondition>('baik');
  const [notes, setNotes] = useState('');
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerPhone, setBorrowerPhone] = useState('');
  const [purpose, setPurpose] = useState('');
  const [useLoc, setUseLoc] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [maintType, setMaintType] = useState('Laporan kerusakan dari QR');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data: sessionData } = await supabase.auth.getSession();
    const curUser = sessionData.session?.user ?? null;
    setUser(curUser);

    if (curUser) {
      const { data: prof } = await supabase
        .from('profiles')
        .select('role,full_name,is_active')
        .eq('id', curUser.id)
        .maybeSingle();
      if (prof?.is_active) {
        setRole(prof.role as AppRole);
        setProfileName(prof.full_name || curUser.email || '');
        setBorrowerName((prev) => prev || prof.full_name || curUser.email || '');
      }
    }

    const { data: found, error: assetErr } = await supabase
      .from('assets')
      .select('id,unit_id,item_id,asset_code,serial_number,acquired_at,acquisition_cost,location_id,custodian_name,is_loanable,condition,status,notes,units(code,name),item_catalog(name,item_code),locations(name)')
      .ilike('asset_code', assetCode)
      .maybeSingle();

    if (assetErr) {
      // Fallback for databases before migration 006 (is_loanable missing)
      const fallback = await supabase
        .from('assets')
        .select('id,unit_id,item_id,asset_code,serial_number,acquired_at,acquisition_cost,location_id,custodian_name,condition,status,notes,units(code,name),item_catalog(name,item_code),locations(name)')
        .ilike('asset_code', assetCode)
        .maybeSingle();
      if (fallback.data) {
        setAsset(fallback.data as unknown as Asset);
      } else {
        setError(curUser ? 'Aset tidak ditemukan atau di luar akses unit Anda.' : 'Silakan masuk untuk melihat detail dan aksi aset.');
      }
      setLoading(false);
      return;
    }

    if (!found) {
      setAsset(null);
      setError(curUser ? `Aset dengan kode "${assetCode}" tidak ditemukan.` : 'Masuk ke akun sekolah untuk melihat detail aset ini.');
      setLoading(false);
      return;
    }

    setAsset(found as unknown as Asset);
    const { data: loanData } = await supabase
      .from('asset_loans')
      .select('id,unit_id,asset_id,borrower_name,purpose,use_location,borrowed_at,due_at,returned_at,return_condition,notes,status,requested_return_at')
      .eq('asset_id', found.id)
      .is('returned_at', null)
      .order('borrowed_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    setActiveLoan((loanData as unknown as Loan) ?? null);
    setLoading(false);
  }, [assetCode, supabase]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const targetRole = normalizeRole(role);
  const canOperate = targetRole === 'super_admin' || targetRole === 'pj_unit';
  const canStaffAct = canOperate || targetRole === 'staff';

  async function submitReturn(e: FormEvent) {
    e.preventDefault();
    if (!activeLoan) return;
    setSaving(true);
    setError('');
    const { error: rpcErr } = await supabase.rpc('request_return', {
      p_loan_id: activeLoan.id,
      p_reported_condition: cond,
      p_notes: notes || null,
    });
    if (rpcErr) setError(rpcErr.message);
    else {
      setNotice('Pengajuan pengembalian terkirim. SLA Anda telah dikunci; menunggu verifikasi fisik PJ.');
      setMode('none');
      await loadData();
    }
    setSaving(false);
  }

  async function submitRepair(e: FormEvent) {
    e.preventDefault();
    if (!asset) return;
    setSaving(true);
    setError('');
    const { error: rpcErr } = await supabase.rpc('open_maintenance', {
      p_asset_id: asset.id,
      p_maintenance_type: maintType,
      p_condition: cond,
      p_estimated_cost: 0,
      p_technician: null,
      p_notes: notes || null,
      p_photo_path: null,
    });
    if (rpcErr) setError(rpcErr.message);
    else {
      setNotice('Laporan kerusakan tersimpan. Tiket perawatan telah dibuka.');
      setMode('none');
      await loadData();
    }
    setSaving(false);
  }

  async function submitCheckout(e: FormEvent) {
    e.preventDefault();
    if (!asset) return;
    setSaving(true);
    setError('');
    const locs = useLoc
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);
    const { error: rpcErr } = await supabase.rpc('checkout_loan', {
      p_asset_id: asset.id,
      p_borrower_name: borrowerName.trim(),
      p_borrower_phone: borrowerPhone.trim() || null,
      p_purpose: purpose.trim() || null,
      p_use_locations: locs.length ? locs : null,
      p_due_at: dueAt ? new Date(dueAt).toISOString() : null,
      p_initial_condition: normalizeCondition(asset.condition),
      p_notes: notes || null,
      p_borrower_user_id: null,
    });
    if (rpcErr) setError(rpcErr.message);
    else {
      setNotice('Serah terima peminjaman berhasil dicatat.');
      setMode('none');
      await loadData();
    }
    setSaving(false);
  }

  return (
    <main className="scan-shell">
      <div className="scan-card">
        <div className="scan-head">
          <Link href="/scan" className="secondary-btn">
            <ArrowLeft size={16} /> Scan Lain
          </Link>
          <Link href="/" className="secondary-btn">
            Portal Utama
          </Link>
        </div>

        <div className="scan-code-badge">
          <QrCode size={16} />
          <span className="mono">{assetCode}</span>
        </div>

        {loading && <p className="subtle">Memuat info aset…</p>}
        {error && (
          <div className="notice error-msg">
            <CircleAlert size={16} /> {error}
          </div>
        )}
        {notice && (
          <div className="notice success-msg">
            <CheckCircle2 size={16} /> {notice}
          </div>
        )}

        {!user && !loading && (
          <div className="scan-auth-prompt">
            <p className="subtle">
              Kode QR ini tidak menyimpan data pribadi. Masuk menggunakan akun sekolah untuk melihat detail barang, mengajukan pengembalian, atau melapor kerusakan.
            </p>
            <Link href="/" className="primary-btn full">
              <LogIn size={16} /> Masuk ke Portal Inventaris
            </Link>
          </div>
        )}

        {asset && (
          <>
            <h1>{asset.item_catalog?.name ?? 'Aset'}</h1>
            <div className="scan-badges">
              <span className={`pill ${statusTone(String(asset.status))}`}>
                Status: {STATUS_LABELS[String(asset.status)] ?? asset.status}
              </span>
              <span className={`pill ${statusTone(normalizeCondition(asset.condition))}`}>
                Kondisi: {CONDITION_LABELS[normalizeCondition(asset.condition)] ?? asset.condition}
              </span>
              <span className="pill neutral">
                {asset.is_loanable ? 'Pool Pinjam' : 'Terpasang'}
              </span>
            </div>

            <div className="scan-meta-grid">
              <div><small>Unit</small><b>{asset.units?.code ?? '—'}</b></div>
              <div><small>Lokasi</small><b>{asset.locations?.name ?? '—'}</b></div>
              <div><small>Penanggung Jawab</small><b>{asset.custodian_name ?? '—'}</b></div>
              <div><small>No. Seri</small><b>{asset.serial_number ?? '—'}</b></div>
              <div><small>Tanggal Perolehan</small><b>{fmtDate(asset.acquired_at)}</b></div>
              <div><small>Login Sebagai</small><b>{profileName || '—'}</b></div>
            </div>

            {activeLoan && (
              <div className="scan-active-loan">
                <strong>Sedang dipinjam oleh {activeLoan.borrower_name}</strong>
                <small>
                  Pinjam: {fmtDateTime(activeLoan.borrowed_at)} · Batas: {fmtDateTime(activeLoan.due_at)}
                </small>
                <small>Status pinjam: {STATUS_LABELS[String(activeLoan.status)] ?? activeLoan.status}</small>
              </div>
            )}

            {canStaffAct && mode === 'none' && (
              <div className="scan-actions">
                {canOperate && asset.status === 'available' && asset.is_loanable && (
                  <button type="button" className="primary-btn full" onClick={() => setMode('checkout')}>
                    <ArrowDownLeft size={16} /> Serah Terima Pinjaman
                  </button>
                )}
                {activeLoan && ['active', 'overdue', 'rejected'].includes(String(activeLoan.status ?? 'active')) && (
                  <button type="button" className="primary-btn full" onClick={() => { setCond(normalizeCondition(asset.condition)); setMode('return'); }}>
                    <Undo2 size={16} /> Ajukan Kembali
                  </button>
                )}
                {asset.status !== 'disposed' && (
                  <button type="button" className="secondary-btn full" onClick={() => { setCond('rusak_sedang'); setMode('repair'); }}>
                    <Wrench size={16} /> Lapor Kerusakan
                  </button>
                )}
              </div>
            )}

            {mode === 'return' && (
              <form className="scan-action-form" onSubmit={submitReturn}>
                <h3>Ajukan Pengembalian</h3>
                <p className="subtle">Waktu kirim ini mengunci skor ketepatan SLA peminjam.</p>
                <label>
                  Kondisi barang saat dikembalikan
                  <select value={cond} onChange={(e) => setCond(e.target.value as AssetCondition)}>
                    {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
                <label>
                  Catatan pengembalian
                  <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Contoh: Kabel HDMI lengkap, kondisi normal." />
                </label>
                <div className="scan-form-btns">
                  <button type="button" className="secondary-btn" onClick={() => setMode('none')}>Batal</button>
                  <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Mengirim…' : 'Kirim Permintaan'}</button>
                </div>
              </form>
            )}

            {mode === 'repair' && (
              <form className="scan-action-form" onSubmit={submitRepair}>
                <h3>Lapor Kerusakan (Buka Tiket Perawatan)</h3>
                <label>
                  Jenis kerusakan / keluhan
                  <input value={maintType} onChange={(e) => setMaintType(e.target.value)} required />
                </label>
                <label>
                  Tingkat kondisi
                  <select value={cond} onChange={(e) => setCond(e.target.value as AssetCondition)}>
                    {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
                <label>
                  Detail masalah
                  <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Jelaskan gejala kerusakan..." />
                </label>
                <div className="scan-form-btns">
                  <button type="button" className="secondary-btn" onClick={() => setMode('none')}>Batal</button>
                  <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Menyimpan…' : 'Buat Tiket'}</button>
                </div>
              </form>
            )}

            {mode === 'checkout' && (
              <form className="scan-action-form" onSubmit={submitCheckout}>
                <h3>Serah Terima Pinjaman (Pool)</h3>
                <label>Nama peminjam<input value={borrowerName} onChange={(e) => setBorrowerName(e.target.value)} required /></label>
                <label>No. WhatsApp peminjam<input value={borrowerPhone} onChange={(e) => setBorrowerPhone(e.target.value)} placeholder="08..." /></label>
                <label>Keperluan<input value={purpose} onChange={(e) => setPurpose(e.target.value)} /></label>
                <label>Lokasi pakai (pisah koma, maks 5)<input value={useLoc} onChange={(e) => setUseLoc(e.target.value)} placeholder="R. 11 IPA 2, Lab 1" /></label>
                <label>Rencana kembali<input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} /></label>
                <div className="scan-form-btns">
                  <button type="button" className="secondary-btn" onClick={() => setMode('none')}>Batal</button>
                  <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Menyimpan…' : 'Serahkan Aset'}</button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
