// شحن المحفظة أوتوماتيك عن طريق كاشير (محافظ إلكترونية محلية فقط - مفيش كروت بنوك حاليًا).
// action=session  : العميل (لازم يكون مسجل دخول) بيطلب فتح صفحة دفع لعملية شحن اتعملها قبل كده (kashier_topup_create).
// action=webhook  : كاشير بتبعت هنا تأكيد الدفع؛ بنتحقق من التوقيع وبعدين نزوّد رصيد المحفظة مرة واحدة بس.
const SU = 'https://qlboprdqnjvsmcwfpjwl.supabase.co';
const SK = 'sb_publishable_i-9FiXSNKe5xf_mEawmEfQ_PjSjf2_i';
const crypto = require('crypto');

const MODE = process.env.KASHIER_MODE === 'live' ? 'live' : 'test';
const API_BASE = MODE === 'live' ? 'https://api.kashier.io' : 'https://test-api.kashier.io';
const MERCHANT_ID = process.env.KASHIER_MERCHANT_ID;
const API_KEY = process.env.KASHIER_API_KEY;
const SECRET_KEY = process.env.KASHIER_SECRET_KEY;
const CANON = process.env.CANONICAL_ORIGIN || 'https://legano.site';
const WEBHOOK_SECRET = process.env.KASHIER_WEBHOOK_SECRET;

async function sbRpc(fn, body, bearer) {
  const r = await fetch(`${SU}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SK, Authorization: `Bearer ${bearer || SK}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error((j && j.message) || 'supabase_rpc_failed'); e.status = r.status; e.body = j; throw e; }
  return j;
}

function buildSignedString(data, keys) {
  return keys.slice().sort().map(k => `${k}=${encodeURIComponent(String(data[k] ?? '')).replace(/%20/g, '%20').replace(/\|/g, '%7C')}`).join('&');
}

module.exports = async (req, res) => {
  const action = req.query.action;
  try {
    if (action === 'session') return await createSession(req, res);
    if (action === 'fee_session') return await createFeeSession(req, res);
    if (action === 'webhook') return await handleWebhook(req, res);
    res.status(400).json({ error: 'unknown_action' });
  } catch (e) {
    console.error('kashier error', e);
    res.status(e.status || 500).json({ error: e.message || 'server_error' });
  }
};

async function createSession(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'method_not_allowed' }); return; }
  const auth = req.headers.authorization || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) { res.status(401).json({ error: 'missing_token' }); return; }

  const paymentId = (req.body && req.body.payment_id) || '';
  if (!/^[0-9a-f-]{36}$/i.test(paymentId)) { res.status(400).json({ error: 'bad_payment_id' }); return; }

  const pay = await sbRpc('kashier_payment_get_own', { p_id: paymentId }, token);
  if (!pay || pay.status !== 'pending') { res.status(400).json({ error: 'payment_not_pending' }); return; }

  const returnTo = typeof req.body.return_to === 'string' && /^\/[\w\-./]*$/.test(req.body.return_to) ? req.body.return_to : '/account.html';
  const sep = returnTo.includes('?') ? '&' : '?';
  const isUnlock = pay.purpose === 'tools_unlock';

  const body = {
    merchantId: MERCHANT_ID,
    order: pay.id,
    amount: Number(pay.amount).toFixed(2),
    currency: pay.currency || 'EGP',
    type: 'one-time',
    allowedMethods: 'wallet',
    defaultMethod: 'wallet',
    display: 'ar',
    merchantRedirect: `${CANON}${returnTo}${sep}topup=${pay.id}`,
    serverWebhook: `${CANON}/api/kashier?action=webhook`,
    description: isUnlock ? 'فتح أدوات Legano مدى الحياة' : 'شحن محفظة Legano',
    customer: { reference: pay.id },
    maxFailureAttempts: 3,
    expireAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  };

  const r = await fetch(`${API_BASE}/v3/payment/sessions`, {
    method: 'POST',
    headers: {
      Authorization: SECRET_KEY,
      'api-key': API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'Legano/1.0 (+https://legano.site)',
    },
    body: JSON.stringify(body),
  });
  const rawText = await r.text();
  let j = null; try { j = rawText ? JSON.parse(rawText) : null; } catch {}
  const sessionUrl = j && (j.sessionUrl || (j.data && j.data.sessionUrl));
  if (!r.ok || !sessionUrl) {
    console.error('kashier session create failed', r.status, rawText.slice(0, 500));
    res.status(502).json({ error: 'kashier_session_failed' });
    return;
  }
  res.status(200).json({ sessionUrl });
}

// صفحة دفع عامة (من غير تسجيل دخول) لرابط أتعاب بعته محامي لموكله.
async function createFeeSession(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'method_not_allowed' }); return; }
  const feeId = (req.body && req.body.fee_id) || '';
  if (!/^[0-9a-f-]{36}$/i.test(feeId)) { res.status(400).json({ error: 'bad_fee_id' }); return; }

  const fee = await sbRpc('fee_request_public', { p_id: feeId });
  if (!fee || !fee.id) { res.status(404).json({ error: 'fee_not_found' }); return; }
  if (fee.status !== 'pending') { res.status(400).json({ error: 'fee_not_pending' }); return; }

  const body = {
    merchantId: MERCHANT_ID,
    order: fee.id,
    amount: Number(fee.amount).toFixed(2),
    currency: 'EGP',
    type: 'one-time',
    allowedMethods: 'wallet',
    defaultMethod: 'wallet',
    display: 'ar',
    merchantRedirect: `${CANON}/fee-pay.html?fee=${fee.id}`,
    serverWebhook: `${CANON}/api/kashier?action=webhook`,
    description: `دفع أتعاب: ${fee.title}`,
    customer: { reference: fee.id },
    maxFailureAttempts: 3,
    expireAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  };

  const r = await fetch(`${API_BASE}/v3/payment/sessions`, {
    method: 'POST',
    headers: {
      Authorization: SECRET_KEY,
      'api-key': API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'Legano/1.0 (+https://legano.site)',
    },
    body: JSON.stringify(body),
  });
  const rawText = await r.text();
  let j = null; try { j = rawText ? JSON.parse(rawText) : null; } catch {}
  const sessionUrl = j && (j.sessionUrl || (j.data && j.data.sessionUrl));
  if (!r.ok || !sessionUrl) {
    console.error('kashier fee session create failed', r.status, rawText.slice(0, 500));
    res.status(502).json({ error: 'kashier_session_failed' });
    return;
  }
  res.status(200).json({ sessionUrl });
}

async function handleWebhook(req, res) {
  if (req.method !== 'POST') { res.status(405).end(); return; }
  const payload = req.body;
  const data = payload && payload.data;
  if (!data || !Array.isArray(data.signatureKeys)) { res.status(400).json({ error: 'bad_payload' }); return; }

  const toSign = buildSignedString(data, data.signatureKeys);
  const expected = crypto.createHmac('sha256', API_KEY).update(toSign).digest('hex');
  const given = String(req.headers['x-kashier-signature'] || '');
  const ok = given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given.toLowerCase()), Buffer.from(expected.toLowerCase()));
  if (!ok) { res.status(401).json({ error: 'bad_signature' }); return; }

  const paymentId = data.merchantOrderId;
  if (payload.event === 'pay' && data.status === 'SUCCESS') {
    await sbRpc('kashier_credit_combined', { p_id: paymentId, p_transaction_id: data.transactionId || null, p_raw: payload, p_secret: WEBHOOK_SECRET });
  } else if (data.status === 'FAILURE') {
    await sbRpc('kashier_mark_failed_combined', { p_id: paymentId, p_secret: WEBHOOK_SECRET });
  }
  res.status(200).json({ ok: true });
}
