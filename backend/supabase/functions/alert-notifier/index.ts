// Supabase Edge Function: alert-notifier
// Triggered by Supabase Database Webhook on `cheat_alerts` INSERT (or Admin test POST).
// Relays critical/high security alerts to the Render Node backend SMTP mailer
// (`BACKEND_ALERT_WEBHOOK_URL`) and/or a Gmail Apps Script webhook (`GMAIL_ALERT_WEBHOOK_URL`).
// Supported Supabase Secrets:
//   - BACKEND_ALERT_WEBHOOK_URL (e.g. https://your-backend.onrender.com/api/webhooks/alert-notifier)
//   - WEBHOOK_SHARED_SECRET (must match backend WEBHOOK_SHARED_SECRET header `x-webhook-secret`)
//   - GMAIL_ALERT_WEBHOOK_URL (optional Apps Script / Gmail bridge endpoint)
//   - ALERT_WEBHOOK_SECRET (optional secret for incoming webhook verification)
//   - ALERT_ADMIN_EMAIL (fallback recipient if admin_emails lookup is unavailable)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface CheatAlertRecord {
  id?: string;
  email?: string;
  alert_type?: string;
  severity?: string;
  title?: string;
  description?: string;
  distance_meters?: number | null;
  created_at?: string;
}

interface WebhookPayload {
  type?: string;
  table?: string;
  record?: CheatAlertRecord;
  test?: boolean;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const expectedWebhookSecret = Deno.env.get('ALERT_WEBHOOK_SECRET') ?? '';
    const backendAlertUrl = Deno.env.get('BACKEND_ALERT_WEBHOOK_URL') ?? '';
    const backendSharedSecret = Deno.env.get('WEBHOOK_SHARED_SECRET') ?? '';
    const gmailWebhookUrl = Deno.env.get('GMAIL_ALERT_WEBHOOK_URL') ?? '';

    const providedSecret = req.headers.get('x-webhook-secret') ?? '';
    const authHeader = req.headers.get('Authorization') ?? '';

    let isAuthorized = Boolean(expectedWebhookSecret && providedSecret && providedSecret === expectedWebhookSecret);

    if (!isAuthorized && authHeader && supabaseUrl && supabaseAnonKey) {
      const userClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: isAdmin, error: adminErr } = await userClient.rpc('is_admin');
      if (!adminErr && isAdmin === true) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
      return new Response(JSON.stringify({ error: 'Unauthorized: Admin JWT or webhook secret required.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const payload = (await req.json().catch(() => ({}))) as WebhookPayload;
    const alert = payload.record ?? {
      alert_type: 'mock_gps_detected',
      severity: 'high',
      title: 'HSG Telangana Test Security Alert',
      description: 'Test notification triggered from Admin Setup & Connectors.',
      email: 'test@hsgtelangana.in',
      created_at: new Date().toISOString(),
    };

    const severity = (alert.severity ?? 'medium').toLowerCase();
    if (!payload.test && severity !== 'critical' && severity !== 'high') {
      return new Response(
        JSON.stringify({ ok: true, skipped: true, reason: `Severity '${severity}' below instant-email threshold.` }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let adminEmail = (Deno.env.get('ALERT_ADMIN_EMAIL') ?? '').trim().toLowerCase();
    if (!adminEmail && supabaseUrl && supabaseServiceRoleKey) {
      const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey);
      const { data: adminRow } = await adminClient
        .from('admin_emails')
        .select('email')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (adminRow?.email) {
        adminEmail = String(adminRow.email).trim().toLowerCase();
      }
    }

    const subject = `[HSG Telangana ${severity.toUpperCase()}] ${alert.title ?? alert.alert_type ?? 'Security Alert'}`;
    const textBody = [
      'Hindustan Scouts & Guides — Telangana State Headquarters',
      'Attendance Security & Anti-Cheat Alert',
      '------------------------------------------------------',
      `Severity: ${severity.toUpperCase()}`,
      `Alert Type: ${alert.alert_type ?? 'unknown'}`,
      `Staff Email: ${alert.email ?? 'unknown'}`,
      `Distance: ${alert.distance_meters != null ? `${Math.round(alert.distance_meters)} m` : 'N/A'}`,
      `Details: ${alert.description ?? ''}`,
      `Timestamp: ${alert.created_at ?? new Date().toISOString()}`,
    ].join('\n');

    const deliveries: string[] = [];

    if (backendAlertUrl) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (backendSharedSecret) {
        headers['x-webhook-secret'] = backendSharedSecret;
      }
      const smtpResp = await fetch(backendAlertUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          type: payload.type ?? 'INSERT',
          table: payload.table ?? 'cheat_alerts',
          test: payload.test ?? false,
          record: alert,
        }),
      });
      if (!smtpResp.ok) {
        const errBody = await smtpResp.text();
        throw new Error(`Backend SMTP relay error (${smtpResp.status}): ${errBody}`);
      }
      deliveries.push('backend_smtp');
    }

    if (gmailWebhookUrl) {
      const gmailResp = await fetch(gmailWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: adminEmail,
          subject,
          text: textBody,
          alert,
        }),
      });
      if (!gmailResp.ok) {
        const errBody = await gmailResp.text();
        throw new Error(`Gmail webhook error (${gmailResp.status}): ${errBody}`);
      }
      deliveries.push('gmail_webhook');
    }

    if (deliveries.length === 0) {
      return new Response(
        JSON.stringify({
          ok: true,
          configured: false,
          message: 'No notification channel configured (set BACKEND_ALERT_WEBHOOK_URL for SMTP or GMAIL_ALERT_WEBHOOK_URL).',
          recipient: adminEmail || null,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        configured: true,
        deliveries,
        recipient: adminEmail || null,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected alert-notifier error';
    return new Response(JSON.stringify({ ok: false, error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
