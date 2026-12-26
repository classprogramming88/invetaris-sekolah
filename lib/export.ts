import { escapeHtml, fmtDate, fmtMoney } from './validation';
import type { Row } from './types';

function csvCell(val: unknown): string {
  let s = String(val ?? '');
  // Guard against spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replaceAll('"', '""')}"`;
}

/**
 * Exports rows as UTF-8 BOM CSV (safe for Excel & Indonesian characters).
 * Delays URL revocation so downloads never get aborted mid-tick.
 */
export function exportCsv(rows: Row[], filename: string): boolean {
  if (!rows.length) return false;
  const keys = Object.keys(rows[0]);
  const csv = [keys.join(','), ...rows.map((r) => keys.map((k) => csvCell(r[k])).join(','))].join('\r\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}

export type PrintReportOptions = {
  title: string;
  subtitle: string;
  unitLabel: string;
  headers: string[];
  rows: (string | number | null | undefined)[][];
  signatures?: { role: string; name?: string }[];
  summaryCards?: { label: string; value: string }[];
};

/**
 * Opens a clean print-ready official school report window (Buku Inventaris,
 * Kartu Barang Bulanan, Lampiran Stock Opname, Kartu Pemeliharaan, Berita Acara).
 */
export function printOfficialReport(opts: PrintReportOptions): void {
  const win = window.open('', '_blank', 'width=1024,height=768');
  if (!win) {
    window.alert('Popup diblokir browser. Izinkan popup untuk mencetak laporan resmi.');
    return;
  }

  const summaryHtml = opts.summaryCards?.length
    ? `<div class="summary">${opts.summaryCards
        .map((c) => `<div class="s-card"><span>${escapeHtml(c.label)}</span><strong>${escapeHtml(c.value)}</strong></div>`)
        .join('')}</div>`
    : '';

  const tbodyHtml = opts.rows.length
    ? opts.rows
        .map(
          (r) =>
            `<tr>${r.map((cell) => `<td>${escapeHtml(cell == null ? '—' : String(cell))}</td>`).join('')}</tr>`,
        )
        .join('')
    : `<tr><td colspan="${opts.headers.length}" style="text-align:center;color:#64748b;padding:18px">Tidak ada data untuk filter ini.</td></tr>`;

  const sigs = opts.signatures ?? [
    { role: 'Mengetahui, Kepala Sekolah' },
    { role: 'Wakabid Sarana & Prasarana' },
    { role: 'Penanggung Jawab Unit' },
  ];

  const sigHtml = `<div class="sigs">${sigs
    .map(
      (s) =>
        `<div class="sig"><div class="sig-role">${escapeHtml(s.role)}</div><div class="sig-line"></div><div class="sig-name">${escapeHtml(s.name ?? '( ..................................... )')}</div></div>`,
    )
    .join('')}</div>`;

  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(opts.title)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; font-size: 11px; color: #111827; padding: 16px; }
  .head { border-bottom: 2px solid #1e3a8a; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
  .head h1 { margin: 0 0 3px; font-size: 18px; letter-spacing: -.3px; color: #0f172a; }
  .head p { margin: 0; color: #475569; font-size: 11px; }
  .meta { text-align: right; font-size: 10px; color: #475569; line-height: 1.5; }
  .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; margin-bottom: 14px; }
  .s-card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
  .s-card span { display: block; font-size: 9px; text-transform: uppercase; letter-spacing: .04em; color: #64748b; }
  .s-card strong { font-size: 14px; color: #0f172a; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 7px; text-align: left; vertical-align: top; }
  th { background: #eff6ff; font-size: 9px; text-transform: uppercase; letter-spacing: .03em; color: #1e3a8a; }
  tr:nth-child(even) td { background: #f8fafc; }
  .sigs { display: grid; grid-template-columns: repeat(${sigs.length}, 1fr); gap: 20px; margin-top: 28px; page-break-inside: avoid; }
  .sig { text-align: center; font-size: 10px; }
  .sig-role { font-weight: 600; color: #334155; }
  .sig-line { height: 54px; }
  .sig-name { border-top: 1px solid #94a3b8; display: inline-block; padding-top: 4px; min-width: 170px; color: #475569; }
  .toolbar { margin-bottom: 12px; display: flex; justify-content: flex-end; gap: 8px; }
  .toolbar button { padding: 7px 14px; border-radius: 6px; border: 1px solid #1d4ed8; background: #1d4ed8; color: #fff; font-weight: 600; cursor: pointer; }
  @media print { .toolbar { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <div class="toolbar"><button onclick="window.print()">Cetak / Simpan PDF</button></div>
  <div class="head">
    <div>
      <h1>${escapeHtml(opts.title)}</h1>
      <p>${escapeHtml(opts.subtitle)}</p>
    </div>
    <div class="meta">
      <div><strong>Unit:</strong> ${escapeHtml(opts.unitLabel)}</div>
      <div><strong>Dicetak:</strong> ${escapeHtml(fmtDate(new Date().toISOString()))}</div>
      <div><strong>Sumber:</strong> Sistem Inventaris Sekolah (SSOT)</div>
    </div>
  </div>
  ${summaryHtml}
  <table>
    <thead><tr>${opts.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
    <tbody>${tbodyHtml}</tbody>
  </table>
  ${sigHtml}
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}

export function fmtReportMoney(v: number | null | undefined): string {
  return v == null ? '—' : fmtMoney(v);
}
