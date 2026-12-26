'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SummaryRow } from '@/lib/types';
import { fmtMoney } from '@/lib/validation';
import { Boxes, LogIn, LogOut, QrCode } from 'lucide-react';

type AuthGateProps = {
  supabase: SupabaseClient;
  publicMode: boolean;
  setPublicMode: (v: boolean) => void;
  summary: SummaryRow[];
  loading: boolean;
  error: string;
  notice: string;
  setError: (v: string) => void;
  setNotice: (v: string) => void;
  signedInWithoutRole?: boolean;
  onSignOut?: () => void;
};

export function AuthGate({
  supabase,
  publicMode,
  setPublicMode,
  summary,
  loading,
  error,
  notice,
  setError,
  setNotice,
  signedInWithoutRole = false,
  onSignOut,
}: AuthGateProps) {
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [signupName, setSignupName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (signedInWithoutRole) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <div className="brand-symbol"><Boxes /></div>
          <p className="eyebrow">INVENTARIS SEKOLAH</p>
          <h1>Memeriksa akses…</h1>
          <p className="subtle">Menyiapkan profil dan batas akses unit.</p>
          {error && <p className="notice error-msg">{error}</p>}
          {onSignOut && (
            <button type="button" className="secondary-btn full" onClick={onSignOut}>
              <LogOut size={16} /> Keluar
            </button>
          )}
        </section>
      </main>
    );
  }

  if (publicMode) {
    const totalAssets = summary.reduce((s, r) => s + Number(r.total_assets || 0), 0);
    const totalValue = summary.reduce((s, r) => s + Number(r.acquisition_value || 0), 0);
    const totalLoaned = summary.reduce((s, r) => s + Number(r.loaned_assets || 0), 0);

    return (
      <main className="public-shell">
        <header className="topbar">
          <div className="brand-row">
            <div className="brand-mark"><Boxes size={20} /></div>
            <b>Inventaris Sekolah</b>
          </div>
          <div className="head-actions">
            <Link href="/scan" className="secondary-btn"><QrCode size={16} /> Scan QR</Link>
            {onSignOut ? (
              <button type="button" className="secondary-btn" onClick={onSignOut}>
                <LogOut size={16} /> Keluar
              </button>
            ) : (
              <button type="button" className="primary-btn" onClick={() => setPublicMode(false)}>
                <LogIn size={16} /> Masuk
              </button>
            )}
          </div>
        </header>
        <section className="public-content">
          <p className="eyebrow">RINGKASAN PUBLIK · SINGLE SOURCE OF TRUTH</p>
          <h1>Inventaris Sekolah Terpadu</h1>
          <p className="subtle">Ringkasan agregat per unit (SMA, SMP, YPDK). Rincian aset dan transaksi memerlukan akun terautentikasi.</p>
          <div className="stat-grid">
            <article className="stat-card"><span>Total aset tetap</span><strong>{loading ? '…' : totalAssets.toLocaleString('id-ID')}</strong></article>
            <article className="stat-card"><span>Nilai perolehan tercatat</span><strong>{loading ? '…' : fmtMoney(totalValue)}</strong></article>
            <article className="stat-card"><span>Aset sedang dipinjam</span><strong>{loading ? '…' : totalLoaned.toLocaleString('id-ID')}</strong></article>
          </div>
          <section className="panel">
            <h2>Ringkasan per unit</h2>
            {summary.map((r) => (
              <div className="summary-row" key={r.unit_code}>
                <b>{r.unit_code} · {r.unit_name}</b>
                <span>{Number(r.total_assets).toLocaleString('id-ID')} aset</span>
                <span>{fmtMoney(Number(r.acquisition_value || 0))}</span>
              </div>
            ))}
            {!summary.length && <div className="empty-state">{loading ? 'Memuat ringkasan…' : 'Ringkasan belum tersedia.'}</div>}
          </section>
        </section>
      </main>
    );
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get('email') ?? '').trim();
    const password = String(fd.get('password') ?? '');
    if (authMode === 'login') {
      const { error: e2 } = await supabase.auth.signInWithPassword({ email, password });
      if (e2) setError(e2.message);
    } else {
      const { data, error: e2 } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: signupName.trim() } },
      });
      if (e2) setError(e2.message);
      else if (!data.session) setNotice('Akun Viewer dibuat. Cek inbox email untuk verifikasi.');
      else setNotice('Akun Viewer berhasil dibuat.');
    }
    setSubmitting(false);
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="brand-symbol"><Boxes /></div>
        <p className="eyebrow">INVENTARIS SEKOLAH · SSOT</p>
        <h1>{authMode === 'login' ? 'Masuk ke portal aset' : 'Daftar akun Viewer'}</h1>
        <p className="subtle">
          {authMode === 'login'
            ? 'Satu portal terpadu untuk unit SMA, SMP, dan YPDK.'
            : 'Pendaftaran baru mendapat akses baca (Viewer) hingga dinaikkan oleh Super Admin.'}
        </p>
        <form className="auth-form" onSubmit={handleSubmit}>
          {authMode === 'signup' && (
            <label>
              Nama lengkap
              <input value={signupName} onChange={(e) => setSignupName(e.target.value)} required autoComplete="name" />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" required autoComplete="email" />
          </label>
          <label>
            Kata sandi
            <input name="password" type="password" required minLength={8} autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} />
          </label>
          {error && <p className="notice error-msg">{error}</p>}
          {notice && <p className="notice success-msg">{notice}</p>}
          <button type="submit" className="primary-btn full" disabled={submitting}>
            <LogIn size={16} />
            {submitting ? 'Memproses…' : authMode === 'login' ? 'Masuk' : 'Daftar sebagai Viewer'}
          </button>
        </form>
        <div className="auth-links">
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              setAuthMode(authMode === 'login' ? 'signup' : 'login');
              setError('');
              setNotice('');
            }}
          >
            {authMode === 'login' ? 'Belum punya akun? Daftar Viewer' : 'Sudah punya akun? Masuk'}
          </button>
          <button type="button" className="text-btn" onClick={() => { setPublicMode(true); setError(''); setNotice(''); }}>
            Lihat ringkasan publik
          </button>
          <Link href="/scan" className="text-btn">
            Buka Scanner QR
          </Link>
        </div>
      </section>
    </main>
  );
}
