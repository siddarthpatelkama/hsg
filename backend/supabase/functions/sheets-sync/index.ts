// Supabase Edge Function: sheets-sync
// Syncs verified attendance records to a configured Google Sheets Apps Script Webhook.
// Required Supabase Secrets:
//   - GOOGLE_SHEETS_WEBHOOK_URL (Apps Script Web App URL or Sheets bridge endpoint)
// Optional Secrets:
//   - SHEETS_SYNC_SECRET (for scheduled cron / server-to-server invocations)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface SheetsSyncPayload {
  fromDate?: string;
  toDate?: string;
  records?: Array<Record<string, unknown>>;
}

function getIstDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatIstTimestamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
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
    const expectedSecret = Deno.env.get('SHEETS_SYNC_SECRET') ?? '';
    const sheetsWebhookUrl = Deno.env.get('GOOGLE_SHEETS_WEBHOOK_URL') ?? '';

    const providedSecret = req.headers.get('x-sync-secret') ?? '';
    const authHeader = req.headers.get('Authorization') ?? '';

    let isAuthorized = Boolean(expectedSecret && providedSecret && providedSecret === expectedSecret);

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
      return new Response(JSON.stringify({ error: 'Unauthorized: Admin JWT or sync secret required.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json().catch(() => ({}))) as SheetsSyncPayload;
    const todayIst = getIstDate();
    const fromDate = body.fromDate || todayIst;
    const toDate = body.toDate || todayIst;

    let formattedRows: Array<Record<string, unknown>> = [];

    if (Array.isArray(body.records) && body.records.length > 0) {
      formattedRows = body.records;
    } else if (supabaseUrl && supabaseServiceRoleKey) {
      const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey);
      const { data: records, error } = await adminClient
        .from('attendance_records')
        .select(`
          id,
          attendance_date,
          attendance_type,
          checkin_at,
          checkin_distance_m,
          checkin_geofence_status,
          checkout_at,
          checkout_distance_m,
          checkout_geofence_status,
          risk_score,
          is_demo,
          employees:employee_id (full_name, hsg_id, email, designation),
          schools:school_id (name, district)
        `)
        .gte('attendance_date', fromDate)
        .lte('attendance_date', toDate)
        .eq('is_demo', false)
        .order('attendance_date', { ascending: false });

      if (error) {
        throw error;
      }

      formattedRows = (records ?? []).map((rec: Record<string, unknown>) => {
        const emp = (rec.employees as Record<string, unknown> | null) ?? {};
        const school = (rec.schools as Record<string, unknown> | null) ?? {};
        return {
          record_id: rec.id,
          attendance_date: rec.attendance_date,
          hsg_id: emp.hsg_id ?? '',
          full_name: emp.full_name ?? '',
          email: emp.email ?? '',
          designation: emp.designation ?? '',
          school_name: school.name ?? '',
          district: school.district ?? '',
          attendance_type: rec.attendance_type,
          checkin_ist: formatIstTimestamp(rec.checkin_at as string | null),
          checkin_distance_m: rec.checkin_distance_m ?? '',
          checkin_geofence_status: rec.checkin_geofence_status ?? '',
          checkout_ist: formatIstTimestamp(rec.checkout_at as string | null),
          checkout_distance_m: rec.checkout_distance_m ?? '',
          checkout_geofence_status: rec.checkout_geofence_status ?? '',
          risk_score: rec.risk_score ?? 0,
        };
      });
    }

    if (!sheetsWebhookUrl) {
      return new Response(
        JSON.stringify({
          ok: true,
          configured: false,
          message: 'GOOGLE_SHEETS_WEBHOOK_URL secret is not configured yet.',
          fromDate,
          toDate,
          rowCount: formattedRows.length,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const forwardResp = await fetch(sheetsWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'hsg-telangana-attendance',
        fromDate,
        toDate,
        syncedAtIso: new Date().toISOString(),
        rows: formattedRows,
      }),
    });

    const responseText = await forwardResp.text();
    if (!forwardResp.ok) {
      return new Response(
        JSON.stringify({
          ok: false,
          configured: true,
          status: forwardResp.status,
          error: responseText || 'Google Sheets webhook returned an error.',
        }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        configured: true,
        fromDate,
        toDate,
        syncedCount: formattedRows.length,
        upstreamResponse: responseText,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected sheets-sync error';
    return new Response(JSON.stringify({ ok: false, error: message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
