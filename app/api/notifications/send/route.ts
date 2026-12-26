import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { normalizeWaPhone } from '@/lib/validation';

type NotifyBody = {
  channel?: 'whatsapp' | 'email';
  target?: string;
  message?: string;
  event_type?: string;
  unit_id?: string | null;
  reference_type?: string | null;
  reference_id?: string | null;
  recipient_user_id?: string | null;
};

/**
 * Authenticated notification endpoint for WhatsApp (Fonnte) / logging.
 * Keeps FONNTE_TOKEN strictly on the server and records every attempt in notification_logs.
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: 'Harus login untuk mengirim notifikasi.' }, { status: 401 });
    }

    const body = (await request.json()) as NotifyBody;
    const message = String(body.message ?? '').trim();
    const channel = body.channel === 'email' ? 'email' : 'whatsapp';
    const eventType = String(body.event_type ?? 'manual').trim();
    const target = channel === 'whatsapp' ? normalizeWaPhone(body.target) : String(body.target ?? '').trim();

    if (!message) {
      return NextResponse.json({ error: 'Pesan tidak boleh kosong.' }, { status: 400 });
    }

    let status: 'sent' | 'failed' | 'skipped' = 'skipped';
    let errorMessage: string | null = null;
    let sentAt: string | null = null;

    if (channel === 'whatsapp') {
      const fonnteToken = process.env.FONNTE_TOKEN;
      if (!fonnteToken) {
        status = 'skipped';
        errorMessage = 'FONNTE_TOKEN belum dikonfigurasi di environment server.';
      } else if (!target) {
        status = 'skipped';
        errorMessage = 'Nomor WhatsApp penerima kosong.';
      } else {
        const res = await fetch('https://api.fonnte.com/send', {
          method: 'POST',
          headers: { Authorization: fonnteToken },
          body: new URLSearchParams({ target, message }),
        });
        if (!res.ok) {
          status = 'failed';
          errorMessage = `Fonnte HTTP ${res.status}`;
        } else {
          const json = (await res.json().catch(() => ({}))) as { status?: boolean; reason?: string };
          if (json.status === false) {
            status = 'failed';
            errorMessage = json.reason || 'Fonnte menolak pengiriman.';
          } else {
            status = 'sent';
            sentAt = new Date().toISOString();
          }
        }
      }
    } else {
      status = 'skipped';
      errorMessage = 'Integrasi Email belum dikonfigurasi (log tersimpan).';
    }

    await supabase.from('notification_logs').insert({
      unit_id: body.unit_id ?? null,
      channel,
      event_type: eventType,
      recipient_user_id: body.recipient_user_id ?? null,
      recipient_target: target || null,
      reference_type: body.reference_type ?? null,
      reference_id: body.reference_id ?? null,
      message,
      status,
      error_message: errorMessage,
      sent_at: sentAt,
    });

    return NextResponse.json({ status, error_message: errorMessage });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Gagal memproses notifikasi.' },
      { status: 500 },
    );
  }
}
