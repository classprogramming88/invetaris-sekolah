import { NextResponse } from 'next/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { computeLoanOverdueMilestone } from '@/lib/sla';
import { normalizeWaPhone } from '@/lib/validation';

const MILESTONE_LABELS: Record<number, string> = {
  1: 'H+0 (lewat batas kembali)',
  2: '+2 jam keterlambatan',
  3: 'H+1 hari keterlambatan',
};

/**
 * Anti-spam overdue reminder & low-stock BHP check cron endpoint.
 * Protect with CRON_SECRET header: Authorization: Bearer <CRON_SECRET>
 * Configure Vercel Cron or external scheduler to call GET /api/cron/overdue hourly.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi untuk cron.' },
      { status: 503 },
    );
  }

  const admin = createServiceClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const fonnteToken = process.env.FONNTE_TOKEN;
  const nowMs = Date.now();
  let overdueUpdated = 0;
  let remindersSent = 0;
  let lowStockAlerts = 0;

  // 1. Check overdue loans with milestone anti-spam (1=H+0, 2=+2h, 3=H+1d)
  const { data: loans, error: loanErr } = await admin
    .from('asset_loans')
    .select('id,unit_id,borrower_name,borrower_phone,due_at,status,overdue_milestone,assets(asset_code,item_catalog(name))')
    .is('returned_at', null)
    .in('status', ['active', 'overdue']);

  if (loanErr) {
    return NextResponse.json({ error: loanErr.message }, { status: 500 });
  }

  for (const loan of loans ?? []) {
    const nextMilestone = computeLoanOverdueMilestone(loan.due_at, nowMs);
    const currentMilestone = Number(loan.overdue_milestone ?? 0);
    if (nextMilestone > currentMilestone) {
      await admin
        .from('asset_loans')
        .update({ status: 'overdue', overdue_milestone: nextMilestone })
        .eq('id', loan.id);
      overdueUpdated++;

      const assetRef = loan.assets as unknown as { asset_code?: string; item_catalog?: { name?: string } } | null;
      const assetLabel = `${assetRef?.asset_code ?? ''} ${assetRef?.item_catalog?.name ?? ''}`.trim();
      const target = normalizeWaPhone(loan.borrower_phone);
      const message = `Pengingat (${MILESTONE_LABELS[nextMilestone]}): Aset ${assetLabel} yang dipinjam oleh ${loan.borrower_name} telah melewati rencana kembali. Mohon segera ajukan pengembalian di portal Inventaris Sekolah.`;

      let status: 'sent' | 'failed' | 'skipped' = 'skipped';
      let errMsg: string | null = null;
      let sentAt: string | null = null;

      if (fonnteToken && target) {
        const res = await fetch('https://api.fonnte.com/send', {
          method: 'POST',
          headers: { Authorization: fonnteToken },
          body: new URLSearchParams({ target, message }),
        });
        if (res.ok) {
          status = 'sent';
          sentAt = new Date().toISOString();
          remindersSent++;
        } else {
          status = 'failed';
          errMsg = `Fonnte HTTP ${res.status}`;
        }
      } else {
        errMsg = !fonnteToken ? 'FONNTE_TOKEN belum dikonfigurasi' : 'Nomor WA peminjam kosong';
      }

      await admin.from('notification_logs').insert({
        unit_id: loan.unit_id,
        channel: 'whatsapp',
        event_type: `overdue_milestone_${nextMilestone}`,
        recipient_target: target || null,
        reference_type: 'asset_loan',
        reference_id: loan.id,
        message,
        status,
        error_message: errMsg,
        sent_at: sentAt,
      });
    }
  }

  // 2. Check BHP minimum stock alerts (at most once per item per day)
  const { data: lowItems } = await admin
    .from('stock_balances_by_unit')
    .select('unit_id,unit_code,item_id,item_name,balance,minimum_stock,unit_of_measure')
    .eq('is_low_stock', true);

  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);

  for (const item of lowItems ?? []) {
    if (Number(item.minimum_stock) <= 0) continue;
    const { data: existing } = await admin
      .from('notification_logs')
      .select('id')
      .eq('event_type', 'bhp_low_stock')
      .eq('reference_id', item.item_id)
      .eq('unit_id', item.unit_id)
      .gte('created_at', dayStart.toISOString())
      .limit(1);

    if (!existing?.length) {
      await admin.from('notification_logs').insert({
        unit_id: item.unit_id,
        channel: 'system',
        event_type: 'bhp_low_stock',
        reference_type: 'item_catalog',
        reference_id: item.item_id,
        message: `Stok minimum BHP tercapai (${item.unit_code}): ${item.item_name} tersisa ${item.balance} ${item.unit_of_measure} (min: ${item.minimum_stock}).`,
        status: 'sent',
        sent_at: new Date().toISOString(),
      });
      lowStockAlerts++;
    }
  }

  return NextResponse.json({
    ok: true,
    overdue_updated: overdueUpdated,
    reminders_sent: remindersSent,
    low_stock_alerts: lowStockAlerts,
  });
}
