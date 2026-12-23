# Inventaris Sekolah

Prototype web inventaris untuk tiga unit: SMA, SMP, dan YPDK.

## Stack
- Next.js App Router
- Argon-inspired responsive dashboard styling (custom UI; not the official Argon package)
- Supabase Auth, PostgreSQL, Storage (Storage upload integration is a later step)

## Status
- Dashboard responsive dan alur modal demo sudah tersedia.
- Tombol/form pada preview belum menyimpan data; UI masih memakai data contoh.
- Supabase project `Inventaris Sekolah` sudah dibuat di `ap-southeast-1`.
- Migration `supabase/migrations/001_initial_schema.sql` sudah diterapkan. Struktur mencakup unit, profil/peran, katalog, pengadaan, aset, transaksi stok, stock opname, peminjaman, perawatan, penghapusan, dan audit log.
- Unit SMA, SMP, dan YPDK sudah di-seed.
- Row Level Security aktif. Belum ada akun super admin, data master, aset, transaksi, ataupun riwayat lama yang diimpor.
- Google Sheets dan PDF Drive tetap utuh; migrasi ditunda sampai mapping dan validasi data disepakati.

## Menjalankan lokal
```bash
npm install
cp .env.example .env.local
npm run dev
```
Isi `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` dari project Supabase. Jangan taruh secret/service-role key di browser atau commit `.env.local`.

## Keputusan data penting
- `budget_year` dan `budget_month` berbeda dari `document_date` dan `received_at`.
- Kartu stok dibentuk dari `stock_movements`, bukan saldo yang diedit manual.
- Aset dicatat per unit; stok habis pakai per unit dan lokasi.
- Barang katalog baru dapat berstatus `pending_review`.
- Operator hanya mengelola unit yang ditugaskan; global viewer baca lintas-unit; super admin mengelola semua.
