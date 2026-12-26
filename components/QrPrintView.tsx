'use client';

import { QRCodeSVG } from 'qrcode.react';
import { getQrScanUrl } from '@/lib/validation';
import type { Asset } from '@/lib/types';
import { Printer } from 'lucide-react';

type QrPrintViewProps = {
  assets: Asset[];
  allAssets: Asset[];
  selectedQr: string[];
  setSelectedQr: (ids: string[]) => void;
};

export function QrPrintView({ assets, allAssets, selectedQr, setSelectedQr }: QrPrintViewProps) {
  function toggle(id: string) {
    setSelectedQr(selectedQr.includes(id) ? selectedQr.filter((x) => x !== id) : [...selectedQr, id]);
  }

  return (
    <section className="panel qr-panel">
      <div className="panel-top">
        <div>
          <h2>Label QR Aset (Menuju <span className="mono">/scan/[kode]</span>)</h2>
          <p>Scan dari kamera HP langsung membuka halaman info, pinjam, ajukan kembali, &amp; lapor rusak. Tidak berisi data pribadi.</p>
        </div>
        <div className="head-actions">
          <button type="button" className="secondary-btn" onClick={() => setSelectedQr(assets.map((a) => a.id))}>
            Pilih hasil filter ({assets.length})
          </button>
          <button type="button" className="text-btn" onClick={() => setSelectedQr([])}>Kosongkan</button>
          <button type="button" className="primary-btn" disabled={!selectedQr.length} onClick={() => window.print()}>
            <Printer size={15} /> Cetak {selectedQr.length || ''} Label
          </button>
        </div>
      </div>

      <div className="qr-pick-list">
        {assets.map((a) => (
          <label key={a.id}>
            <input type="checkbox" checked={selectedQr.includes(a.id)} onChange={() => toggle(a.id)} />
            <span>
              <b className="mono">{a.asset_code}</b> · {a.item_catalog?.name ?? '—'} · {a.units?.code ?? '—'}
            </span>
          </label>
        ))}
      </div>

      <div className="print-sheet">
        {allAssets
          .filter((a) => selectedQr.includes(a.id))
          .map((a) => (
            <article className="qr-label" key={a.id}>
              <QRCodeSVG value={getQrScanUrl(a.asset_code)} size={84} level="M" includeMargin />
              <div>
                <b>{a.item_catalog?.name ?? 'Aset'}</b>
                <strong className="mono">{a.asset_code}</strong>
                <small>{a.units?.code ?? '—'} · {a.locations?.name || 'Lokasi belum dicatat'}</small>
                <small>{a.is_loanable ? 'Pool Pinjam' : 'Terpasang'}</small>
              </div>
            </article>
          ))}
      </div>
      {!selectedQr.length && <div className="empty-state">Pilih satu atau lebih aset di atas untuk menyiapkan label cetak A4.</div>}
    </section>
  );
}
