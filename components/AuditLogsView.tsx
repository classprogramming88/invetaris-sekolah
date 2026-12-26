'use client';

import { useState } from 'react';
import { statusTone } from '@/lib/constants';
import { fmtDateTime } from '@/lib/validation';
import type { AuditLog, NotificationLog } from '@/lib/types';

type AuditLogsViewProps = {
  auditLogs: AuditLog[];
  notificationLogs: NotificationLog[];
  loading: boolean;
};

export function AuditLogsView({ auditLogs, notificationLogs, loading }: AuditLogsViewProps) {
  const [tab, setTab] = useState<'audit' | 'notif'>('audit');

  return (
    <>
      <div className="subtabs">
        <button type="button" className={tab === 'audit' ? 'active' : ''} onClick={() => setTab('audit')}>
          Jejak Audit Database ({auditLogs.length})
        </button>
        <button type="button" className={tab === 'notif' ? 'active' : ''} onClick={() => setTab('notif')}>
          Log Notifikasi WA / Sistem ({notificationLogs.length})
        </button>
      </div>

      {tab === 'audit' && (
        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>Audit Log Otomatis (Trigger PostgreSQL)</h2>
              <p>Merekam perubahan before/after pada transaksi aset, peminjaman, perawatan, BHP, opname, penghapusan, dan akun.</p>
            </div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>WAKTU</th><th>AKSI</th><th>TABEL</th><th>UNIT</th><th>RINGKASAN</th></tr>
              </thead>
              <tbody>
                {auditLogs.map((l) => {
                  const data = l.after_data || l.before_data || {};
                  const hint = String(data.asset_code ?? data.document_number ?? data.title ?? data.borrower_name ?? l.entity_id ?? '—');
                  return (
                    <tr key={l.id}>
                      <td>{fmtDateTime(l.created_at)}</td>
                      <td><span className={`pill ${l.action === 'delete' ? 'danger' : l.action === 'insert' ? 'ok' : 'accent'}`}>{l.action}</span></td>
                      <td className="mono">{l.entity_type}</td>
                      <td>{l.units?.code ?? '—'}</td>
                      <td>
                        <details>
                          <summary className="mono" style={{ cursor: 'pointer' }}>{hint}</summary>
                          <pre className="json-preview">{JSON.stringify({ before: l.before_data, after: l.after_data }, null, 2)}</pre>
                        </details>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!auditLogs.length && <div className="empty-state">{loading ? 'Memuat audit log…' : 'Belum ada catatan audit. Pastikan migration 006 sudah dijalankan.'}</div>}
          </div>
        </section>
      )}

      {tab === 'notif' && (
        <section className="panel">
          <div className="panel-top">
            <div>
              <h2>Log Notifikasi WhatsApp (Fonnte) &amp; Pengingat Anti-Spam</h2>
              <p>Seluruh notifikasi pengembalian, overdue milestone, dan alert stok minimum BHP tercatat di sini.</p>
            </div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>WAKTU</th><th>KANAL</th><th>EVENT</th><th>PENERIMA</th><th>STATUS</th><th>PESAN</th></tr>
              </thead>
              <tbody>
                {notificationLogs.map((n) => (
                  <tr key={n.id}>
                    <td>{fmtDateTime(n.created_at)}</td>
                    <td><span className="pill neutral">{n.channel}</span></td>
                    <td className="mono">{n.event_type}</td>
                    <td>{n.recipient_target || '—'}</td>
                    <td>
                      <span className={`pill ${n.status === 'sent' ? 'ok' : n.status === 'failed' ? 'danger' : statusTone('pending')}`}>
                        {n.status}
                      </span>
                      {n.error_message && <small>{n.error_message}</small>}
                    </td>
                    <td style={{ maxWidth: 320, whiteSpace: 'normal' }}>{n.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!notificationLogs.length && <div className="empty-state">Belum ada log notifikasi.</div>}
          </div>
        </section>
      )}
    </>
  );
}
