import type { Metadata } from 'next';
import './globals.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Inventaris Sekolah · SSOT',
  description: 'Dashboard aset tetap, peminjaman 2-tahap, perawatan, stok BHP, stock opname, dan penghapusan sekolah (SMA, SMP, YPDK)',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
