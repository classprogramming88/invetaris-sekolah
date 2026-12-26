'use client';

import { useMemo } from 'react';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { CONDITION_LABELS, STATUS_LABELS, statusTone } from '@/lib/constants';
import { formatDuration } from '@/lib/sla';
import { fmtDateTime, fmtMoney } from '@/lib/validation';
import type { Asset, AuditLog, CatalogItem, Loan, MaintenanceTicket, PageId, Procurement, StockBalance, SummaryRow } from '@/lib/types';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, PackageCheck, ShieldCheck, Wrench } from 'lucide-react';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, PointElement, LineElement, Tooltip, Legend, Filler);

type DashboardViewProps = {
  loading: boolean;
  assets: Asset[];
  loans: Loan[];
  procurements: Procurement[];
  catalog: CatalogItem[];
  stockBalances: StockBalance[];
  maintenance: MaintenanceTicket[];
  auditLogs: AuditLog[];
  summary: SummaryRow[];
  assignedUnitIds: string[];
  unitFilter: string;
  onNavigate: (p: PageId) => void;
};

export function DashboardView({
  loading,
  assets,
  loans,
  procurements,
  catalog,
  stockBalances,
  maintenance,
  auditLogs,
  summary,
  onNavigate,
}: DashboardViewProps) {
  const totalAssets = assets.length;
  const totalValue = assets.reduce((s, a) => s + Number(a.acquisition_cost || 0), 0);
  const activeLoans = loans.filter((l) => !l.returned_at && l.status !== 'cancelled');
  const pendingReturns = activeLoans.filter((l) => l.status === 'return_requested');
  const overdueLoans = activeLoans.filter(
    (l) => l.status === 'overdue' || (l.due_at && new Date(l.due_at).getTime() < Date.now() && l.status !== 'return_requested'),
  );
  const openTickets = maintenance.filter((m) => m.status !== 'completed' && m.status !== 'cancelled');

  // Low stock BHP alerts computed from server-aggregated stockBalances
  const lowStockItems = useMemo(() => {
    const unitItemMap = new Map<string, number>();
    for (const b of stockBalances) {
      const key = `${b.unit_id}:${b.item_id}`;
      unitItemMap.set(key, (unitItemMap.get(key) ?? 0) + Number(b.balance || 0));
    }
    const alerts: { id: string; name: string; unitId: string; balance: number; min: number; uom: string }[] = [];
    for (const c of catalog.filter((x) => x.kind === 'consumable' && Number(x.minimum_stock) > 0)) {
      let totalBal = 0;
      let hasMovement = false;
      for (const [k, bal] of unitItemMap.entries()) {
        if (k.endsWith(`:${c.id}`)) {
          totalBal += bal;
          hasMovement = true;
        }
      }
      if (hasMovement && totalBal <= Number(c.minimum_stock)) {
        alerts.push({ id: c.id, name: c.name, unitId: 'all', balance: totalBal, min: Number(c.minimum_stock), uom: c.unit_of_measure });
      }
    }
    return alerts;
  }, [catalog, stockBalances]);

  // SLA snapshot (fair formula: User K vs G; PJ M - K)
  const slaStats = useMemo(() => {
    const userEval = loans.filter((l) => l.user_sla_status === 'on_time' || l.user_sla_status === 'late');
    const userOnTime = userEval.filter((l) => l.user_sla_status === 'on_time').length;
    const pjEval = loans.filter((l) => l.pj_sla_seconds != null);
    const avgPjMs = pjEval.length
      ? (pjEval.reduce((s, l) => s + Number(l.pj_sla_seconds || 0), 0) / pjEval.length) * 1000
      : null;
    const pjFast = pjEval.filter((l) => l.pj_sla_category === 'cepat').length;
    return {
      userTotal: userEval.length,
      userOnTime,
      userRate: userEval.length ? Math.round((userOnTime / userEval.length) * 100) : null,
      pjTotal: pjEval.length,
      avgPjMs,
      pjFast,
    };
  }, [loans]);

  // Charts strictly respect filtered unit assets & procurements
  const unitChartData = useMemo(
    () => ({
      labels: summary.map((r) => r.unit_code),
      datasets: [
        { label: 'Total aset', data: summary.map((r) => Number(r.total_assets || 0)), backgroundColor: '#1d5bbf', borderRadius: 7 },
        { label: 'Dipinjam', data: summary.map((r) => Number(r.loaned_assets || 0)), backgroundColor: '#d97706', borderRadius: 7 },
      ],
    }),
    [summary],
  );

  const statusChartData = useMemo(() => {
    const keys = ['available', 'in_use', 'loaned', 'in_repair', 'retired', 'disposed', 'lost'];
    const labels = ['Tersedia (Pool)', 'Terpasang', 'Dipinjam', 'Perawatan', 'Usul Hapus', 'Dihapus', 'Hilang'];
    const colors = ['#157a4c', '#1d5bbf', '#5b43c4', '#b36200', '#e11d48', '#64748b', '#991b1b'];
    return {
      labels,
      datasets: [{ data: keys.map((k) => assets.filter((a) => a.status === k).length), backgroundColor: colors, borderWidth: 0, hoverOffset: 5 }],
    };
  }, [assets]);

  const monthlyChartData = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - 5 + i, 1));
    const labels = months.map((d) => new Intl.DateTimeFormat('id-ID', { month: 'short', year: '2-digit' }).format(d));
    const keys = months.map((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    const vals = keys.map((k) =>
      procurements.filter((p) => p.document_date?.slice(0, 7) === k).reduce((sum, p) => sum + Number(p.total_amount || 0), 0),
    );
    return {
      labels,
      datasets: [
        {
          label: 'Nilai pengadaan',
          data: vals,
          borderColor: '#1d5bbf',
          backgroundColor: 'rgba(29,91,191,.14)',
          fill: true,
          tension: 0.35,
          pointRadius: 3,
        },
      ],
    };
  }, [procurements]);

  return (
    <>
      <div className="stat-grid">
        <article className="stat-card">
          <span>Total aset tetap</span>
          <strong>{loading ? '…' : totalAssets.toLocaleString('id-ID')}</strong>
          <small>{assets.filter((a) => a.is_loanable).length} Pool Pinjam · {assets.filter((a) => !a.is_loanable).length} Terpasang</small>
        </article>
        <article className="stat-card">
          <span>Nilai perolehan tercatat</span>
          <strong>{loading ? '…' : fmtMoney(totalValue)}</strong>
          <small>Dalam cakupan filter unit</small>
        </article>
        <article className="stat-card">
          <span>Peminjaman aktif</span>
          <strong>{loading ? '…' : activeLoans.length.toLocaleString('id-ID')}</strong>
          <small>{pendingReturns.length} tunggu verifikasi PJ · {overdueLoans.length} terlambat</small>
        </article>
        <article className="stat-card">
          <span>Tiket perawatan terbuka</span>
          <strong>{loading ? '…' : openTickets.length.toLocaleString('id-ID')}</strong>
          <small>{lowStockItems.length} BHP di bawah stok minimum</small>
        </article>
      </div>

      {/* Actionable Workflow Alerts */}
      {(pendingReturns.length > 0 || overdueLoans.length > 0 || openTickets.length > 0 || lowStockItems.length > 0) && (
        <div className="alert-strip">
          {pendingReturns.length > 0 && (
            <button type="button" className="alert-chip warn" onClick={() => onNavigate('Peminjaman')}>
              <CheckCircle2 size={15} /> {pendingReturns.length} pengembalian menunggu verifikasi PJ <ArrowRight size={13} />
            </button>
          )}
          {overdueLoans.length > 0 && (
            <button type="button" className="alert-chip danger" onClick={() => onNavigate('Peminjaman')}>
              <Clock size={15} /> {overdueLoans.length} peminjaman melewati jatuh tempo <ArrowRight size={13} />
            </button>
          )}
          {openTickets.length > 0 && (
            <button type="button" className="alert-chip warn" onClick={() => onNavigate('Perawatan')}>
              <Wrench size={15} /> {openTickets.length} tiket perawatan aktif <ArrowRight size={13} />
            </button>
          )}
          {lowStockItems.length > 0 && (
            <button type="button" className="alert-chip danger" onClick={() => onNavigate('Kartu Stok BHP')}>
              <AlertTriangle size={15} /> {lowStockItems.length} item BHP menipis <ArrowRight size={13} />
            </button>
          )}
        </div>
      )}

      {/* Keadilan SLA Snapshot */}
      <section className="panel sla-banner">
        <div className="sla-banner-item">
          <div className="sla-icon ok"><ShieldCheck size={18} /></div>
          <div>
            <small>Ketepatan Peminjam (K vs G)</small>
            <strong>{slaStats.userRate == null ? 'Belum ada evaluasi' : `${slaStats.userRate}% Tepat Waktu`}</strong>
            <span>{slaStats.userOnTime} dari {slaStats.userTotal} pengembalian terverifikasi</span>
          </div>
        </div>
        <div className="sla-banner-item">
          <div className="sla-icon accent"><Clock size={18} /></div>
          <div>
            <small>Rata-rata Respon PJ (M − K)</small>
            <strong>{slaStats.avgPjMs == null ? 'Belum ada evaluasi' : formatDuration(slaStats.avgPjMs)}</strong>
            <span>{slaStats.pjFast} respon Cepat (≤1 jam) dari {slaStats.pjTotal} verifikasi</span>
          </div>
        </div>
        <button type="button" className="secondary-btn" onClick={() => onNavigate('Peminjaman')}>
          <PackageCheck size={16} /> Buka Panel SLA
        </button>
      </section>

      <div className="dashboard-charts">
        <section className="panel chart-card">
          <div className="panel-top">
            <div>
              <h2>Aset &amp; peminjaman per unit</h2>
              <p>Ringkasan unit yang berada dalam cakupan akun</p>
            </div>
          </div>
          <div className="chart-wrap">
            <Bar
              data={unitChartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { mode: 'index', intersect: false } },
                scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#edf0f5' } } },
              }}
            />
          </div>
        </section>

        <section className="panel chart-card">
          <div className="panel-top">
            <div>
              <h2>Status operasional aset</h2>
              <p>Mengikuti filter unit aktif ({totalAssets} aset)</p>
            </div>
          </div>
          <div className="chart-wrap chart-donut">
            <Doughnut
              data={statusChartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                cutout: '66%',
                plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8, padding: 10 } } },
              }}
            />
          </div>
        </section>

        <section className="panel chart-card chart-wide">
          <div className="panel-top">
            <div>
              <h2>Nilai pengadaan · 6 bulan terakhir</h2>
              <p>Dokumen pengadaan bertanggal dalam filter unit aktif</p>
            </div>
          </div>
          <div className="chart-wrap">
            <Line
              data={monthlyChartData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { display: false },
                  tooltip: { callbacks: { label: (ctx) => fmtMoney(Number(ctx.parsed.y || 0)) } },
                },
                scales: {
                  x: { grid: { display: false } },
                  y: { beginAtZero: true, ticks: { callback: (v) => new Intl.NumberFormat('id-ID', { notation: 'compact' }).format(Number(v)) }, grid: { color: '#edf0f5' } },
                },
              }}
            />
          </div>
        </section>
      </div>

      <div className="panel-grid">
        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>Ringkasan per unit</h2>
              <p>Single Source of Truth · PostgreSQL</p>
            </div>
          </div>
          {summary.map((r) => (
            <div className="summary-row" key={r.unit_code}>
              <b>{r.unit_code} · {r.unit_name}</b>
              <span>{Number(r.total_assets).toLocaleString('id-ID')} aset</span>
              <span>{fmtMoney(Number(r.acquisition_value || 0))}</span>
            </div>
          ))}
        </section>

        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>Jejak audit terbaru</h2>
              <p>Tercatat otomatis via trigger database</p>
            </div>
            <button type="button" className="text-btn" onClick={() => onNavigate('Audit Log')}>Lihat semua</button>
          </div>
          {auditLogs.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>WAKTU</th><th>AKSI</th><th>TABEL</th><th>UNIT</th></tr>
                </thead>
                <tbody>
                  {auditLogs.slice(0, 6).map((l) => (
                    <tr key={l.id}>
                      <td>{fmtDateTime(l.created_at)}</td>
                      <td><span className="pill neutral">{l.action}</span></td>
                      <td className="mono">{l.entity_type}</td>
                      <td>{l.units?.code ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>KODE</th><th>NAMA</th><th>KONDISI</th><th>STATUS</th></tr>
                </thead>
                <tbody>
                  {assets.slice(0, 6).map((a) => (
                    <tr key={a.id}>
                      <td className="code-cell">{a.asset_code}</td>
                      <td>{a.item_catalog?.name ?? '—'}</td>
                      <td>{CONDITION_LABELS[a.condition] ?? a.condition}</td>
                      <td><span className={`pill ${statusTone(String(a.status))}`}>{STATUS_LABELS[String(a.status)] ?? a.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
