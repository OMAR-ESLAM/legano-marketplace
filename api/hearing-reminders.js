// مهمة مجدولة (Vercel Cron): بتبعت إشعار Push يومي للمحامي قبل أي جلسة قضائية بيوم واحد.
// بتعتمد على حقل nextHearingDate المسجّل في بيانات القضية (office_docs, coll='cases').
// محتاجة CRON_SECRET (بروتكشن الكرون بتاع Vercel) و PUSH_SECRET/VAPID_* (نفس المتغيرات المستخدمة في api/push.js).
const SU = 'https://qlboprdqnjvsmcwfpjwl.supabase.co';
const SK = 'sb_publishable_i-9FiXSNKe5xf_mEawmEfQ_PjSjf2_i';
const rpc = (fn, body) => fetch(`${SU}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SK, Authorization: 'Bearer ' + SK, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const T = (x, n) => String(x == null ? '' : x).slice(0, n);
function fmtDate(iso) {
  try { return new Date(iso + 'T00:00:00').toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }); }
  catch { return iso; }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const cronSecret = process.env.CRON_SECRET;
  const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!cronSecret || got !== cronSecret) { res.statusCode = 401; return res.end('unauthorized'); }

  const pushSecret = process.env.PUSH_SECRET, pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pushSecret || !pub || !priv) { res.statusCode = 200; return res.end(JSON.stringify({ skipped: 'not_configured' })); }

  try {
    const r = await rpc('hearing_reminder_scan', { p_secret: pushSecret });
    if (!r.ok) { res.statusCode = 502; return res.end(JSON.stringify({ error: 'scan_failed' })); }
    const targets = await r.json();
    if (!Array.isArray(targets) || !targets.length) { res.statusCode = 200; return res.end(JSON.stringify({ sent: 0, dropped: 0, cases: 0 })); }

    const webpush = require('web-push');
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@legano.site', pub, priv);

    let sent = 0, dropped = 0;
    const caseIds = new Set();
    await Promise.all(targets.map(async t => {
      caseIds.add(t.case_id);
      const payload = JSON.stringify({
        title: '⏰ تذكير بجلسة بكرة',
        body: `${T(t.title || 'قضية', 50)}${t.court_name ? ' — ' + T(t.court_name, 40) : ''} • ${fmtDate(t.hearing_date)}`,
        url: '/office/case-file.html', tag: 'hearing-' + t.case_id, urgent: true,
      });
      try {
        await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, { TTL: 3600, urgency: 'high' });
        sent++;
      } catch (e) {
        if (e && (e.statusCode === 404 || e.statusCode === 410)) {
          dropped++;
          try { await rpc('push_drop', { p_secret: pushSecret, p_endpoint: t.endpoint }); } catch {}
        }
      }
    }));
    res.statusCode = 200; res.end(JSON.stringify({ sent, dropped, cases: caseIds.size }));
  } catch (e) {
    res.statusCode = 500; res.end(JSON.stringify({ error: 'failed' }));
  }
};
