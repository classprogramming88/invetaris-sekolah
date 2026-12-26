'use client';

import { CONDITION_LABELS, MOVEMENT_LABELS, STATUS_LABELS, normalizeCondition } from '@/lib/constants';
import { exportCsv, printOfficialReport } from '@/lib/export';
import { pjCategoryLabel } from '@/lib/sla';
import { fmtDate, fmtMoney } from '@/lib/validation';
import type { Asset, CatalogItem, Loan, MaintenanceTicket, Procurement, StockBalance, StockMovement, StocktakeLine, StocktakeSession } from '@/lib/types';
import { Download, Printer } from 'lucide-react';

type ReportsViewProps = {
  unitLabel: string;
  assets: Asset[];
  procurements: Procurement[];
  loans: Loan[];
  maintenance: MaintenanceTicket[];
  catalog: CatalogItem[];
  stockBalances: StockBalance[];
  movements: StockMovement[];
  stocktakes: StocktakeSession[];
  stocktakeLines: StocktakeLine[];
  unitFilter: string;
  assignedUnitIds: string[];
};

export function ReportsView({
  unitLabel,
  assets,
  procurements,
  loans,
  maintenance,
  catalog,
  stockBalances,
  movements,
  stocktakes,
  stocktakeLines,
  unitFilter,
  assignedUnitIds,
}: ReportsViewProps) {
  function printBukuInventaris() {
    const totalVal = assets.reduce((s, a) => s + Number(a.acquisition_cost || 0), 0);
    printOfficialReport({
      title: 'BUKU INVENTARIS ASET SEKOLAH',
      subtitle: 'Daftar resmi seluruh aset tetap aktif dan arsip berdasarkan data live Supabase (SSOT)',
      unitLabel,
      summaryCards: [
        { label: 'Total Unit Aset', value: String(assets.length) },
        { label: 'Pool Pinjam', value: String(assets.filter((a) => a.is_loanable).length) },
        { label: 'Terpasang', value: String(assets.filter((a) => !a.is_loanable).length) },
        { label: 'Total Nilai Perolehan', value: fmtMoney(totalVal) },
      ],
      headers: ['No', 'Kode Aset', 'Nama Barang', 'Unit', 'Ruang / Lokasi', 'Jalur', 'Kondisi', 'Status', 'Tgl Perolehan', 'Nilai'],
      rows: assets.map((a, i) => [
        i + 1,
        a.asset_code,
        a.item_catalog?.name ?? '—',
        a.units?.code ?? '—',
        a.locations?.name ?? '—',
        a.is_loanable ? 'Pool Pinjam' : 'Terpasang',
        CONDITION_LABELS[normalizeCondition(a.condition)],
        STATUS_LABELS[String(a.status)] ?? a.status,
        fmtDate(a.acquired_at),
        fmtMoney(a.acquisition_cost),
      ]),
    });
  }

  function printKartuBarang() {
    const balMap = new Map<string, number>();
    for (const b of stockBalances) {
      if (unitFilter !== 'all' && b.unit_id !== unitFilter) continue;
      if (!assignedUnitIds.includes(b.unit_id)) continue;
      balMap.set(b.item_id, (balMap.get(b.item_id) ?? 0) + Number(b.balance || 0));
    }
    const bhp = catalog.filter((c) => c.kind === 'consumable');
    printOfficialReport({
      title: 'KARTU BARANG HABIS PAKAI (BHP)',
      subtitle: 'Saldo terhitung otomatis dari buku besar mutasi (SQL View stock_balances)',
      unitLabel,
      summaryCards: [
        { label: 'Jumlah Jenis BHP', value: String(bhp.length) },
        { label: 'Total Transaksi Mutasi', value: String(movements.length) },
      ],
      headers: ['Kode', 'Nama Barang', 'Satuan', 'Saldo Saat Ini', 'Stok Minimum', 'Status'],
      rows: bhp.map((c) => {
        const bal = balMap.get(c.id) ?? 0;
        const low = Number(c.minimum_stock) > 0 && bal <= Number(c.minimum_stock);
        return [c.item_code, c.name, c.unit_of_measure, bal, Number(c.minimum_stock), low ? 'MENIPIS' : 'AMAN'];
      }),
    });
  }

  function printOpname() {
    const latest = stocktakes[0];
    const lines = latest ? stocktakeLines.filter((l) => l.session_id === latest.id) : [];
    printOfficialReport({
      title: 'LAMPIRAN STOCK OPNAME SEMESTERAN',
      subtitle: latest ? `${latest.title} · Tanggal: ${fmtDate(latest.counted_at)} · Status: ${STATUS_LABELS[latest.status] ?? latest.status}` : 'Belum ada sesi opname',
      unitLabel,
      headers: ['Kode', 'Nama Barang', 'Lokasi', 'Saldo Sistem', 'Fisik', 'Selisih', 'Catatan'],
      rows: lines.map((l) => [
        l.item_catalog?.item_code,
        l.item_catalog?.name,
        l.locations?.name ?? 'Umum unit',
        l.system_quantity,
        l.counted_quantity,
        Number(l.counted_quantity) - Number(l.system_quantity),
        l.note,
      ]),
    });
  }

  function printPemeliharaan() {
    const totalCost = maintenance.reduce((s, m) => s + Number(m.cost || 0), 0);
    printOfficialReport({
      title: 'KARTU PEMELIHARAAN BARANG',
      subtitle: 'Rekap riwayat perbaikan, teknisi, dan biaya servis aset',
      unitLabel,
      summaryCards: [
        { label: 'Total Tiket', value: String(maintenance.length) },
        { label: 'Total Biaya Servis', value: fmtMoney(totalCost) },
      ],
      headers: ['Tanggal', 'Kode Aset', 'Nama Barang', 'Jenis Pekerjaan', 'Status', 'Teknisi', 'Biaya', 'Hasil'],
      rows: maintenance.map((m) => [
        fmtDate(m.serviced_at),
        m.assets?.asset_code,
        m.assets?.item_catalog?.name,
        m.maintenance_type,
        STATUS_LABELS[String(m.status ?? 'open')] ?? m.status,
        m.technician,
        fmtMoney(m.cost),
        m.outcome ? (STATUS_LABELS[m.outcome] ?? m.outcome) : '—',
      ]),
    });
  }

  const cards = [
    {
      title: 'Buku Inventaris Aset Tahunan',
      desc: 'Pengganti rekap manual Buku Inventaris PDF. Berisi seluruh aset terpasang & pool beserta nilai perolehan.',
      print: printBukuInventaris,
      csv: () =>
        exportCsv(
          assets.map((a) => ({
            kode: a.asset_code,
            nama: a.item_catalog?.name,
            unit: a.units?.code,
            lokasi: a.locations?.name,
            jalur: a.is_loanable ? 'Pool Pinjam' : 'Terpasang',
            kondisi: CONDITION_LABELS[normalizeCondition(a.condition)],
            status: STATUS_LABELS[String(a.status)] ?? a.status,
            tanggal: a.acquired_at,
            nilai: a.acquisition_cost,
          })),
          'buku-inventaris-aset.csv',
        ),
    },
    {
      title: 'Kartu Barang Bulanan (BHP)',
      desc: 'Pengganti Excel Kartu Barang bulanan. Saldo langsung dari server SQL View stock_balances.',
      print: printKartuBarang,
      csv: () =>
        exportCsv(
          movements.map((m) => ({
            waktu: m.occurred_at,
            barang: m.item_catalog?.name,
            unit: m.units?.code,
            jenis: MOVEMENT_LABELS[m.movement_kind]?.label ?? m.movement_kind,
            delta: m.quantity_delta,
            catatan: m.note,
          })),
          'kartu-barang-mutasi.csv',
        ),
    },
    {
      title: 'Lampiran Stock Opname Semesteran',
      desc: 'Menampilkan sesi opname terbaru beserta saldo sistem, hitungan fisik, dan selisih.',
      print: printOpname,
      csv: () =>
        exportCsv(
          stocktakeLines.map((l) => ({
            sesi: l.stocktake_sessions?.title,
            barang: l.item_catalog?.name,
            lokasi: l.locations?.name,
            sistem: l.system_quantity,
            fisik: l.counted_quantity,
            selisih: Number(l.counted_quantity) - Number(l.system_quantity),
          })),
          'lampiran-stock-opname.csv',
        ),
    },
    {
      title: 'Kartu Pemeliharaan Barang',
      desc: 'Rekap seluruh tiket perbaikan, teknisi, biaya servis, dan rekomendasi disposal.',
      print: printPemeliharaan,
      csv: () =>
        exportCsv(
          maintenance.map((m) => ({
            tanggal: m.serviced_at,
            aset: m.assets?.asset_code,
            barang: m.assets?.item_catalog?.name,
            jenis: m.maintenance_type,
            status: m.status,
            teknisi: m.technician,
            biaya: m.cost,
            hasil: m.outcome,
          })),
          'kartu-pemeliharaan.csv',
        ),
    },
    {
      title: 'Rekap Pengadaan & Anggaran',
      desc: 'Dokumen pengadaan berdasarkan filter unit aktif untuk laporan Wakapras & Yayasan.',
      print: () =>
        printOfficialReport({
          title: 'REKAP PENGADAAN BARANG SEKOLAH',
          subtitle: 'Dokumen pembelian dalam cakupan filter unit aktif',
          unitLabel,
          headers: ['No. Dokumen', 'Unit', 'Pemasok', 'Thn/Bln Anggaran', 'Tanggal', 'Status', 'Total'],
          rows: procurements.map((p) => [
            p.document_number,
            p.units?.code,
            p.suppliers?.name,
            p.budget_year ? `${p.budget_year}-${String(p.budget_month ?? '').padStart(2, '0')}` : '—',
            fmtDate(p.document_date),
            STATUS_LABELS[p.status] ?? p.status,
            fmtMoney(p.total_amount),
          ]),
        }),
      csv: () =>
        exportCsv(
          procurements.map((p) => ({
            nomor: p.document_number,
            unit: p.units?.code,
            pemasok: p.suppliers?.name,
            status: p.status,
            tahun: p.budget_year,
            bulan: p.budget_month,
            tanggal: p.document_date,
            total: p.total_amount,
          })),
          'rekap-pengadaan.csv',
        ),
    },
    {
      title: 'Laporan Peminjaman & SLA',
      desc: 'Riwayat peminjaman beserta evaluasi adil SLA Peminjam vs kecepatan respon PJ.',
      print: () =>
        printOfficialReport({
          title: 'LAPORAN PEMINJAMAN & KINERJA SLA',
          subtitle: 'Ketepatan peminjam (K vs G) dan kecepatan verifikasi PJ (M − K)',
          unitLabel,
          headers: ['Kode Aset', 'Peminjam', 'Unit', 'Lokasi', 'Tgl Pinjam', 'Status', 'SLA User', 'SLA PJ'],
          rows: loans.map((l) => [
            l.assets?.asset_code,
            l.borrower_name,
            l.units?.code,
            l.use_locations?.join(', ') || l.use_location,
            fmtDate(l.borrowed_at),
            STATUS_LABELS[String(l.status ?? 'active')] ?? l.status,
            l.user_sla_status === 'on_time' ? 'Tepat Waktu' : l.user_sla_status === 'late' ? 'Terlambat' : '—',
            pjCategoryLabel(l.pj_sla_category),
          ]),
        }),
      csv: () =>
        exportCsv(
          loans.map((l) => ({
            aset: l.assets?.asset_code,
            peminjam: l.borrower_name,
            unit: l.units?.code,
            pinjam: l.borrowed_at,
            batas: l.due_at,
            ajukan_kembali: l.requested_return_at,
            verifikasi: l.verified_at,
            sla_user: l.user_sla_status,
            sla_pj: l.pj_sla_category,
          })),
          'laporan-peminjaman-sla.csv',
        ),
    },
  ];

  return (
    <section className="report-grid">
      {cards.map((c) => (
        <article className="panel report-card" key={c.title}>
          <h2>{c.title}</h2>
          <p className="subtle">{c.desc}</p>
          <div className="report-actions">
            <button type="button" className="primary-btn" onClick={c.print}>
              <Printer size={14} /> Cetak / PDF Resmi
            </button>
            <button type="button" className="secondary-btn" onClick={c.csv}>
              <Download size={14} /> Ekspor CSV
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
