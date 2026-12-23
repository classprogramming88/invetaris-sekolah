'use client';

import { useState } from 'react';
import {
  Activity, ArrowDownLeft, ArrowDownRight, ArrowRight, ArrowUpRight, Bell,
  Boxes, Building2, CalendarDays, Check, ChevronDown, ClipboardList, FileText,
  Grid2X2, HelpCircle, Home, Laptop, LogOut, Menu, Package, Plus, Search,
  Settings2, ShieldCheck, ShoppingBag, Sparkles, TrendingDown, TrendingUp,
  UserRound, Users, X, QrCode, Wrench, Clock3, Filter, Download, MoreHorizontal,
} from 'lucide-react';

type ModalKind = 'receipt' | 'opname' | null;

const navItems = [
  { label: 'Dashboard', icon: Home },
  { label: 'Aset Tetap', icon: Laptop, badge: '—' },
  { label: 'Barang Habis Pakai', icon: Boxes },
  { label: 'Pengadaan & Penerimaan', icon: ShoppingBag },
  { label: 'Stock Opname', icon: ClipboardList },
  { label: 'Peminjaman & Mutasi', icon: ArrowDownLeft },
  { label: 'Perawatan', icon: Wrench },
  { label: 'Laporan', icon: FileText },
];

const units = ['Semua unit', 'SMA', 'SMP', 'YPDK'];

const demoRows = [
  { name: 'Laptop Lenovo IdeaPad Slim 3', code: 'AST-IT-2026-0042', unit: 'SMA', kind: 'Aset tetap', status: 'Baik', tone: 'green', date: '12 Des 2026' },
  { name: 'Tinta Epson 003 Black', code: 'BHP-ATK-0018', unit: 'SMP', kind: 'Habis pakai', status: 'Stok menipis', tone: 'orange', date: '11 Des 2026' },
  { name: 'Proyektor Epson EB-X600', code: 'AST-ELK-2026-0011', unit: 'YPDK', kind: 'Aset tetap', status: 'Dipinjam', tone: 'blue', date: '10 Des 2026' },
  { name: 'Kertas HVS F4 80 gr', code: 'BHP-ATK-0026', unit: 'SMA', kind: 'Habis pakai', status: 'Aman', tone: 'green', date: '09 Des 2026' },
];

function BrandMark() {
  return <div className="brand-mark"><Boxes size={21} strokeWidth={2.4} /></div>;
}

function AppIcon({ icon: Icon, size = 18 }: { icon: React.ElementType; size?: number }) {
  return <Icon size={size} strokeWidth={1.9} />;
}

function Modal({ kind, onClose }: { kind: Exclude<ModalKind, null>; onClose: () => void }) {
  const isReceipt = kind === 'receipt';
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-top">
          <div className="modal-icon">{isReceipt ? <ArrowDownLeft size={20} /> : <ClipboardList size={20} />}</div>
          <button className="icon-button" onClick={onClose} aria-label="Tutup"><X size={19} /></button>
        </div>
        <p className="eyebrow">AKSI CEPAT · PREVIEW</p>
        <h2 id="modal-title">{isReceipt ? 'Catat penerimaan barang' : 'Mulai stock opname'}</h2>
        <p className="modal-description">{isReceipt ? 'Catat barang yang sudah diterima. Data pada preview ini belum disimpan ke database.' : 'Pilih unit dan tanggal hitung fisik. Selisih akan dicatat sebagai penyesuaian stok.'}</p>
        <div className="form-grid">
          <label>Unit<select defaultValue="SMA"><option>SMA</option><option>SMP</option><option>YPDK</option></select></label>
          {isReceipt ? <label>Bulan anggaran<select defaultValue="Desember 2026"><option>Desember 2026</option><option>November 2026</option><option>Oktober 2026</option></select></label> : <label>Tanggal opname<input type="date" defaultValue="2026-12-15" /></label>}
          {isReceipt ? <label className="full-field">Nama barang<input placeholder="Cari di katalog atau ajukan barang baru" /></label> : <label className="full-field">Lokasi / ruang<select defaultValue="Semua lokasi"><option>Semua lokasi</option><option>Gudang Utama</option><option>Perpustakaan</option></select></label>}
          {isReceipt ? <><label>Tanggal diterima<input type="date" defaultValue="2026-12-15" /></label><label>Jumlah diterima<input type="number" min="1" placeholder="0" /></label></> : <label className="full-field">Catatan<input placeholder="Opsional" /></label>}
        </div>
        {isReceipt && <div className="modal-note"><CalendarDays size={16} /><span><b>Bulan anggaran</b> dan <b>tanggal diterima</b> dicatat terpisah.</span></div>}
        <div className="modal-actions"><button className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" onClick={onClose}>{isReceipt ? 'Simpan sebagai draf' : 'Buat sesi opname'} <ArrowRight size={16} /></button></div>
      </div>
    </div>
  );
}

export default function HomePage() {
  const [activePage, setActivePage] = useState('Dashboard');
  const [unit, setUnit] = useState('Semua unit');
  const [unitOpen, setUnitOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modal, setModal] = useState<ModalKind>(null);
  const [period, setPeriod] = useState('Tahun ini');
  const [search, setSearch] = useState('');

  const isDashboard = activePage === 'Dashboard';
  const pageTitle = activePage;

  return (
    <div className="app-shell">
      {menuOpen && <button className="mobile-scrim" aria-label="Tutup menu" onClick={() => setMenuOpen(false)} />}
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-row"><BrandMark /><div className="brand-copy"><strong>Inventaris</strong><span>SEKOLAH</span></div><button className="sidebar-close icon-button" onClick={() => setMenuOpen(false)} aria-label="Tutup menu"><X size={18} /></button></div>
        <button className="workspace-switch" onClick={() => setUnitOpen(!unitOpen)}>
          <div className="workspace-icon"><Building2 size={17} /></div><span><small>RUANG KERJA</small><strong>{unit}</strong></span><ChevronDown size={16} className={unitOpen ? 'rotate' : ''} />
        </button>
        {unitOpen && <div className="unit-menu">{units.map((u) => <button key={u} className={u === unit ? 'selected' : ''} onClick={() => { setUnit(u); setUnitOpen(false); }}><span className="unit-dot" />{u}{u === unit && <Check size={15} />}</button>)}</div>}
        <div className="nav-label">MENU UTAMA</div>
        <nav className="main-nav">
          {navItems.map(({ label, icon: Icon, badge }) => <button key={label} onClick={() => { setActivePage(label); setMenuOpen(false); }} className={`nav-item ${activePage === label ? 'nav-active' : ''}`}><AppIcon icon={Icon} /><span>{label}</span>{badge && <em>{badge}</em>}</button>)}
        </nav>
        <div className="nav-label nav-label-settings">PREFERENSI</div>
        <nav className="main-nav"><button className="nav-item" onClick={() => setActivePage('Pengaturan')}><Settings2 size={18} /><span>Pengaturan</span></button><button className="nav-item" onClick={() => setActivePage('Bantuan')}><HelpCircle size={18} /><span>Pusat bantuan</span></button></nav>
        <div className="sidebar-bottom"><div className="help-card"><div className="help-art"><Sparkles size={18} /></div><strong>Butuh bantuan?</strong><p>Panduan singkat penggunaan aplikasi.</p><button onClick={() => setActivePage('Bantuan')}>Lihat panduan <ArrowRight size={14} /></button></div><div className="profile-row"><div className="avatar">GA</div><div className="profile-copy"><strong>Global Viewer</strong><span>Hanya melihat</span></div><button className="icon-button profile-more" aria-label="Menu profil"><MoreHorizontal size={19} /></button></div></div>
      </aside>

      <main className="main-area">
        <header className="topbar"><div className="topbar-left"><button className="mobile-menu icon-button" onClick={() => setMenuOpen(true)} aria-label="Buka menu"><Menu size={21} /></button><div className="breadcrumb"><span>Inventaris Sekolah</span><span className="crumb-slash">/</span><b>{pageTitle}</b></div></div><div className="topbar-actions"><div className="search-box"><Search size={17} /><input aria-label="Cari aset dan barang" placeholder="Cari aset, barang, kode..." value={search} onChange={e => setSearch(e.target.value)} /><kbd>⌘ K</kbd></div><button className="notification-button icon-button" aria-label="Notifikasi"><Bell size={19} /><i /></button><div className="top-divider" /><div className="top-user"><div className="avatar avatar-small">GA</div><div><b>Global Viewer</b><span>Global · read only</span></div><ChevronDown size={15} /></div></div></header>
        <div className="content-wrap">
          <div className="preview-banner"><div className="preview-dot" /><span><b>Preview UI</b><span className="banner-sep">·</span> Data simulasi, belum terhubung ke Supabase</span><button onClick={() => setActivePage('Pengaturan')}>Rencana koneksi <ArrowRight size={14} /></button></div>
          {isDashboard ? <>
            <section className="welcome-row"><div><p className="eyebrow">SELAMAT DATANG KEMBALI</p><h1>Dashboard <span className="title-spark">✳</span></h1><p className="welcome-sub">Ringkasan aset dan persediaan dari seluruh unit sekolah.</p></div><div className="welcome-actions"><div className="select-wrap"><CalendarDays size={16} /><select value={period} onChange={e => setPeriod(e.target.value)} aria-label="Pilih periode"><option>Tahun ini</option><option>30 hari terakhir</option><option>Semester ini</option></select><ChevronDown size={15} /></div><button className="button button-primary" onClick={() => setModal('receipt')}><Plus size={17} /> Catat penerimaan</button></div></section>
            <div className="unit-chips"><span className="chip-label">RINGKASAN UNIT</span>{units.slice(1).map((u, i) => <button key={u} onClick={() => setUnit(u)} className={`unit-chip ${unit === u ? 'unit-chip-active' : ''}`}><i className={`chip-dot chip-${i}`} />{u}</button>)}<button className={`unit-chip ${unit === 'Semua unit' ? 'unit-chip-active' : ''}`} onClick={() => setUnit('Semua unit')}>Semua unit</button></div>
            <section className="stat-grid">
              <article className="stat-card"><div className="stat-top"><span>Total aset terdaftar</span><span className="stat-icon purple"><Laptop size={18} /></span></div><div className="stat-value">— <small>unit</small></div><div className="stat-foot"><span className="muted-inline">Menunggu koneksi data</span><span className="trend-pill trend-neutral"><Activity size={13} /> Live</span></div><div className="stat-line stat-line-purple" /></article>
              <article className="stat-card"><div className="stat-top"><span>Nilai perolehan</span><span className="stat-icon blue"><TrendingUp size={18} /></span></div><div className="stat-value stat-currency">Rp —</div><div className="stat-foot"><span className="muted-inline">Aset tetap semua unit</span><span className="trend-pill trend-blue"><Building2 size={13} /> 3 unit</span></div><div className="stat-line stat-line-blue" /></article>
              <article className="stat-card"><div className="stat-top"><span>Jenis stok habis pakai</span><span className="stat-icon orange"><Package size={18} /></span></div><div className="stat-value">— <small>jenis</small></div><div className="stat-foot"><span className="muted-inline">Saldo dihitung dari transaksi</span><span className="trend-pill trend-orange"><Boxes size={13} /> BHP</span></div><div className="stat-line stat-line-orange" /></article>
              <article className="stat-card"><div className="stat-top"><span>Perlu perhatian</span><span className="stat-icon red"><Bell size={18} /></span></div><div className="stat-value">— <small>item</small></div><div className="stat-foot"><span className="muted-inline">Stok menipis & aset bermasalah</span><span className="trend-pill trend-red"><ArrowUpRight size={13} /> Pantau</span></div><div className="stat-line stat-line-red" /></article>
            </section>

            <section className="dashboard-grid">
              <article className="panel chart-panel"><div className="panel-heading"><div><div className="panel-title-row"><h2>Ringkasan pengadaan</h2><span className="demo-tag">ILUSTRASI</span></div><p>Contoh visual · pilih unit untuk memfilter</p></div><button className="select-wrap compact"><select aria-label="Pilih tampilan grafik" defaultValue="Per bulan"><option>Per bulan</option><option>Per kategori</option></select><ChevronDown size={14} /></button></div>
                <div className="chart-legend"><span><i className="legend-dot legend-purple" /> Aset</span><span><i className="legend-dot legend-light" /> Habis pakai</span><span className="chart-caption">Tidak mewakili data aktual</span></div>
                <div className="chart-area"><div className="y-labels"><span>100</span><span>75</span><span>50</span><span>25</span><span>0</span></div><div className="plot-area"><div className="grid-lines"><i/><i/><i/><i/><i/></div><div className="bar-group"><div className="bar-pair"><i className="bar bar-purple" style={{height:'36%'}}/><i className="bar bar-pale" style={{height:'22%'}}/></div><div className="bar-pair"><i className="bar bar-purple" style={{height:'51%'}}/><i className="bar bar-pale" style={{height:'30%'}}/></div><div className="bar-pair"><i className="bar bar-purple" style={{height:'42%'}}/><i className="bar bar-pale" style={{height:'40%'}}/></div><div className="bar-pair"><i className="bar bar-purple" style={{height:'67%'}}/><i className="bar bar-pale" style={{height:'36%'}}/></div><div className="bar-pair"><i className="bar bar-purple" style={{height:'55%'}}/><i className="bar bar-pale" style={{height:'49%'}}/></div><div className="bar-pair"><i className="bar bar-purple" style={{height:'79%'}}/><i className="bar bar-pale" style={{height:'52%'}}/></div><div className="bar-pair"><i className="bar bar-purple" style={{height:'63%'}}/><i className="bar bar-pale" style={{height:'42%'}}/></div><div className="bar-pair"><i className="bar bar-purple" style={{height:'88%'}}/><i className="bar bar-pale" style={{height:'62%'}}/></div><div className="bar-pair"><i className="bar bar-purple" style={{height:'70%'}}/><i className="bar bar-pale" style={{height:'55%'}}/></div><div className="bar-pair"><i className="bar bar-purple" style={{height:'95%'}}/><i className="bar bar-pale" style={{height:'71%'}}/></div><div className="bar-pair"><i className="bar bar-purple" style={{height:'82%'}}/><i className="bar bar-pale" style={{height:'68%'}}/></div><div className="bar-pair"><i className="bar bar-purple" style={{height:'100%'}}/><i className="bar bar-pale" style={{height:'77%'}}/></div></div><div className="x-labels"><span>Jan</span><span>Feb</span><span>Mar</span><span>Apr</span><span>Mei</span><span>Jun</span><span>Jul</span><span>Agu</span><span>Sep</span><span>Okt</span><span>Nov</span><span>Des</span></div></div></div>
                <div className="chart-footer"><div><small>UNIT TERPILIH</small><strong>{unit}</strong></div><div className="chart-footer-note"><span className="demo-pulse"/>Grafik aktif setelah data Supabase tersedia</div></div>
              </article>

              <article className="panel attention-panel"><div className="panel-heading"><div><div className="panel-title-row"><h2>Perlu perhatian</h2><span className="count-badge">3</span></div><p>Contoh jenis notifikasi operasional</p></div><button className="more-button" aria-label="Opsi"><MoreHorizontal size={20}/></button></div>
                <div className="attention-list"><div className="attention-item"><div className="attention-icon attention-orange"><TrendingDown size={17}/></div><div className="attention-copy"><strong>Stok di bawah minimum</strong><span>Tinta printer · SMA</span></div><span className="attention-count">Stok</span></div><div className="attention-item"><div className="attention-icon attention-blue"><Clock3 size={17}/></div><div className="attention-copy"><strong>Peminjaman mendekati jatuh tempo</strong><span>Proyektor · SMP</span></div><span className="attention-count">Aset</span></div><div className="attention-item"><div className="attention-icon attention-red"><Wrench size={17}/></div><div className="attention-copy"><strong>Aset perlu pemeriksaan</strong><span>Printer ruang TU · YPDK</span></div><span className="attention-count">Aset</span></div></div>
                <button className="panel-link" onClick={() => setActivePage('Laporan')}>Lihat semua notifikasi <ArrowRight size={15}/></button>
              </article>
            </section>

            <section className="panel activity-panel"><div className="panel-heading activity-heading"><div><div className="panel-title-row"><h2>Aktivitas terbaru</h2><span className="demo-tag">DATA CONTOH</span></div><p>Contoh tampilan riwayat penerimaan dan perubahan aset</p></div><div className="table-actions"><div className="mini-search"><Search size={15}/><input placeholder="Cari barang..." value={search} onChange={e => setSearch(e.target.value)} /></div><button className="button button-outline" onClick={() => setActivePage('Pengadaan & Penerimaan')}><Filter size={15}/><span>Filter</span></button></div></div>
              <div className="table-scroll"><table><thead><tr><th>NAMA BARANG</th><th>UNIT</th><th>JENIS</th><th>STATUS</th><th>TANGGAL</th><th></th></tr></thead><tbody>{demoRows.filter(r => !search || r.name.toLowerCase().includes(search.toLowerCase()) || r.code.toLowerCase().includes(search.toLowerCase())).map((r) => <tr key={r.code}><td><div className="item-cell"><span className={`item-type-icon ${r.kind === 'Aset tetap' ? 'item-asset' : 'item-stock'}`}>{r.kind === 'Aset tetap' ? <Laptop size={16}/> : <Package size={16}/>}</span><span><b>{r.name}</b><small>{r.code}</small></span></div></td><td><span className="unit-label"><i className={`tiny-dot ${r.unit === 'SMA' ? 'dot-purple' : r.unit === 'SMP' ? 'dot-blue' : 'dot-green'}`}/>{r.unit}</span></td><td><span className="kind-text">{r.kind}</span></td><td><span className={`status-pill status-${r.tone}`}><i/>{r.status}</span></td><td className="date-cell">{r.date}</td><td><button className="row-more" aria-label="Lihat detail"><MoreHorizontal size={18}/></button></td></tr>)}</tbody></table>{demoRows.filter(r => !search || r.name.toLowerCase().includes(search.toLowerCase()) || r.code.toLowerCase().includes(search.toLowerCase())).length === 0 && <div className="empty-search">Tidak ada barang contoh yang cocok.</div>}</div>
              <div className="table-bottom"><span>Contoh baris · data belum tersambung</span><button onClick={() => setActivePage('Aset Tetap')}>Buka daftar <ArrowRight size={14}/></button></div>
            </section>

            <section className="bottom-grid"><article className="panel quick-panel"><div className="panel-heading"><div><h2>Aksi cepat</h2><p>Catat aktivitas tanpa berpindah jauh.</p></div><Sparkles size={19} className="quick-spark"/></div><div className="quick-actions"><button onClick={() => setModal('receipt')}><span className="quick-icon quick-purple"><ArrowDownLeft size={18}/></span><span><b>Penerimaan barang</b><small>Barang masuk ke unit</small></span><ArrowRight size={16}/></button><button onClick={() => setModal('opname')}><span className="quick-icon quick-blue"><ClipboardList size={18}/></span><span><b>Stock opname</b><small>Hitung stok fisik</small></span><ArrowRight size={16}/></button><button onClick={() => setActivePage('Peminjaman & Mutasi')}><span className="quick-icon quick-orange"><QrCode size={18}/></span><span><b>Pindai kode aset</b><small>Mutasi atau peminjaman</small></span><ArrowRight size={16}/></button></div></article><article className="panel unit-panel"><div className="panel-heading"><div><div className="panel-title-row"><h2>Ringkasan per unit</h2><span className="demo-tag">SIMULASI</span></div><p>Perbandingan akan tampil setelah migrasi data.</p></div><button className="panel-link-button" onClick={() => setActivePage('Laporan')}>Laporan <ArrowRight size={14}/></button></div><div className="unit-summary-list"><div><span className="unit-bubble bubble-purple">SMA</span><div className="unit-summary-copy"><b>SMA</b><span>Aset dan stok</span></div><div className="summary-placeholder"><i style={{width:'76%'}}/><small>—</small></div></div><div><span className="unit-bubble bubble-blue">SMP</span><div className="unit-summary-copy"><b>SMP</b><span>Aset dan stok</span></div><div className="summary-placeholder"><i style={{width:'56%'}}/><small>—</small></div></div><div><span className="unit-bubble bubble-green">YPDK</span><div className="unit-summary-copy"><b>YPDK</b><span>Aset dan stok</span></div><div className="summary-placeholder"><i style={{width:'66%'}}/><small>—</small></div></div></div></article></section>
          </> : <section className="empty-page panel"><div className="empty-illustration"><Grid2X2 size={30}/></div><p className="eyebrow">MODUL APLIKASI</p><h1>{pageTitle}</h1><p>Halaman ini akan dibangun setelah alur dan skema data disepakati. Preview sekarang berfokus pada rancangan dashboard responsif.</p><button className="button button-primary" onClick={() => setActivePage('Dashboard')}><ArrowRight size={16}/> Kembali ke dashboard</button></section>}
          <footer className="page-footer"><span>Inventaris Sekolah <span className="footer-sep">·</span> Preview desain</span><span><ShieldCheck size={14}/> Akses berbasis peran <span className="footer-sep">·</span> SMA · SMP · YPDK</span></footer>
        </div>
      </main>
      {modal && <Modal kind={modal} onClose={() => setModal(null)} />}
    </div>
  );
}
