# Inventaris Sekolah — Unified SSOT

Sistem manajemen aset tetap & barang habis pakai (BHP) terpadu untuk unit **SMA, SMP, dan YPDK**, diselaraskan penuh dengan blueprint `alur-sistem-aset-sekolah.html`.

## Arsitektur & Alur Kerja (6 Modul Terhubung)
1. **Pengadaan & Penerimaan**: Multi-item, tahun/bulan anggaran, upload PDF invoice (Supabase Storage), dan terima barang 1-klik (`receive_procurement()`) yang otomatis membuat Aset Tetap berkode unik atau mutasi BHP `receipt (+)`.
2. **Penempatan & Mutasi Aset**: Pemisahan `is_loanable` (Terpasang `in_use` vs Pool Pinjam `available`), kondisi 4 tingkat (`baik`, `rusak_ringan`, `rusak_sedang`, `rusak_berat`), label QR menuju `/scan/[kode]`, dan mutasi `transfer_asset()`.
3. **Peminjaman & Kembali 2-Tahap**: Multi-lokasi (1–5 ruang), `checkout_loan()` anti bentrok, `request_return()` (mengunci SLA peminjam), `verify_return()` oleh PJ Pemberi (koreksi kondisi + hitung SLA PJ + otomatis buat tiket perawatan jika rusak sedang/berat).
4. **Perawatan & Perbaikan**: Tiket `open → in_progress → completed` (`repaired` atau `retired`), foto/nota servis, terkunci sampai tiket ditutup.
5. **Kartu Stok BHP (Ledger)**: `stock_movements` bersifat **append-only** (tidak boleh diubah/dihapus), validasi tanda (`transfer_out` negatif), saldo dihitung via SQL View `stock_balances` (bebas limit 1.000 baris), dan transfer antar gudang/unit atomik (`transfer_stock()`).
6. **Stock Opname & Penghapusan**: Auto-snapshot BHP & aset tetap (`start_stocktake()`), approval Super Admin (`approve_stocktake()`) menghasilkan jurnal adjustment otomatis, dan disposal `retired/lost → pending → disposed` (soft-lock permanen).

## Peran (4 Role Bersih via RLS)
- `super_admin` — Penuh lintas unit, katalog, approval SO/disposal, audit, kelola akun.
- `pj_unit` — Operasional unit yang ditugaskan & verifikasi fisik peminjaman.
- `staff` — Scan QR, ajukan pinjam/kembali, lapor kerusakan.
- `viewer` — Baca dashboard & laporan sesuai unit (Kepsek / Yayasan).

*(Role legacy `admin`, `operator`, `user`, `guest`, `global_viewer` tetap didukung dan otomatis dipetakan agar akun lama tidak terganggu.)*

## Migrasi Database Supabase
Urutan wajib di **Supabase SQL Editor** (jangan gabungkan 005 & 006 dalam 1 transaksi):
1. `supabase/migrations/001_initial_schema.sql` — `004_allow_scoped_operational_deletes.sql` *(sudah terpasang di produksi)*
2. **`supabase/migrations/005_extend_enums.sql`** — *run & commit lebih dulu*
3. **`supabase/migrations/006_unified_ssot_workflow.sql`** — *enum baru, kolom, tabel `asset_transfers`, `stocktake_asset_lines`, `notification_logs`, SQL Views, trigger audit & state guard, 13 RPC atomik, RLS & Storage bucket `inventory-docs`*

## Menjalankan Lokal
```bash
npm install
cp .env.example .env.local
npm run dev
```

## Endpoint Tambahan
- `/scan` & `/scan/[kode]` — Scanner & halaman aksi QR mobile-first.
- `POST /api/notifications/send` — Kirim notif WhatsApp via Fonnte (token hanya di server) + log ke `notification_logs`.
- `GET /api/cron/overdue` — Cek peminjaman jatuh tempo dengan milestone anti-spam (H+0, +2 jam, H+1 hari) & alert stok minimum BHP. Dilindungi header `Authorization: Bearer <CRON_SECRET>`.
