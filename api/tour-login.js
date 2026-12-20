// بيولّد جلسة دخول لحساب "جولة تجريبية" (الديمو اللي بيتفتح من QR البوستر)، عن طريق السيرفر بس،
// عشان إيميل وباسورد الحساب ميبقوش ظاهرين في كود العميل (join.html). الحساب نفسه محدود الصلاحيات
// فعليًا من قاعدة البيانات (تريجر block_demo_account_writes بيمنعه ينشر/يتابع/يبعت رسايل...).
// متغيرات Vercel المطلوبة: TOUR_DEMO_EMAIL و TOUR_DEMO_PASSWORD.
const SU = 'https://qlboprdqnjvsmcwfpjwl.supabase.co';
const SK = 'sb_publishable_i-9FiXSNKe5xf_mEawmEfQ_PjSjf2_i';

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.status(405).json({ error: 'method_not_allowed' }); return; }
  const email = process.env.TOUR_DEMO_EMAIL, password = process.env.TOUR_DEMO_PASSWORD;
  if (!email || !password) { res.status(500).json({ error: 'not_configured' }); return; }
  try {
    const r = await fetch(`${SU}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: SK, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(8000),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || !j.access_token) { res.status(502).json({ error: 'auth_failed' }); return; }
    res.status(200).json(j);
  } catch (e) {
    res.status(502).json({ error: 'auth_failed' });
  }
};
