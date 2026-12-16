/**
 * Hindustan Scouts & Guides — Telangana State Headquarters
 * Free Gmail HTTPS Port-443 Relay (Google Apps Script Web App)
 *
 * WHY THIS EXISTS:
 * Render Free Tier web services block outbound SMTP TCP ports 25, 465 & 587
 * ("Connection timeout"). Deploying this 35-line script under your official
 * Gmail account sends emails over standard HTTPS port 443 using MailApp.
 *
 * SETUP (1 minute):
 * 1. Go to https://script.google.com while signed into hindustanscoutsandguidestg@gmail.com
 * 2. Create New Project -> paste this entire file into Code.gs -> Save.
 * 3. (Recommended) Project Settings -> Script Properties -> Add property:
 *      Key: WEBHOOK_SECRET   Value: <exact same value as WEBHOOK_SHARED_SECRET on Render>
 * 4. Click Deploy -> New deployment -> Type: Web app
 *      Execute as: Me (hindustanscoutsandguidestg@gmail.com)
 *      Who has access: Anyone
 * 5. Authorize Gmail permission -> copy the Web app URL (ends with /exec)
 * 6. Set GMAIL_ALERT_WEBHOOK_URL=<copied /exec URL> in Render Environment Variables.
 */

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var expectedSecret = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET') || '';

    if (expectedSecret && payload.secret !== expectedSecret) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, error: 'Unauthorized relay secret.' })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var to = String(payload.to || '').trim();
    var subject = String(payload.subject || 'HSG Telangana Notification').trim();
    var text = String(payload.text || '');
    var html = payload.html ? String(payload.html) : '';

    if (!to) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, error: 'Missing recipient email address.' })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    MailApp.sendEmail({
      to: to,
      subject: subject,
      body: text,
      htmlBody: html || undefined,
      name: 'Hindustan Scouts & Guides Telangana HQ',
    });

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, deliveredTo: to })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: err && err.message ? err.message : String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
