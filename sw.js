// Service worker لليجانو: بيستقبل إشعارات الدفع (طلبات الاستشارة) ويفتح الصفحة لما المحامي يدوس عليها.
// مقصود إنه مايعملش تخزين مؤقت (cache) للصفحات، عشان أي تحديث ينزل فوراً.
const SW_SU = 'https://qlboprdqnjvsmcwfpjwl.supabase.co';
const SW_SK = 'sb_publishable_i-9FiXSNKe5xf_mEawmEfQ_PjSjf2_i';
self.addEventListener('install', () => self.skipWaiting());
// معالج fetch فاضي: بعض نسخ كروم على أندرويد بتشترطه عشان تعتبر الموقع قابل للتثبيت. مابيعملش تخزين ولا بيغيّر أي طلب.
self.addEventListener('fetch', () => {});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {}; }
  const title = String(d.title || 'ليجانو').slice(0, 80);
  e.waitUntil(self.registration.showNotification(title, {
    body: String(d.body || '').slice(0, 200),
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: String(d.tag || 'legano'),
    renotify: true,
    requireInteraction: !!d.urgent,
    vibrate: d.urgent ? [300, 120, 300, 120, 500] : [120],
    data: { url: typeof d.url === 'string' && d.url.startsWith('/') ? d.url : '/consultations.html', lawyerId: typeof d.lawyerId === 'string' ? d.lawyerId : null }
  }));
});

// بتسجّل في push_click_log إن المحامي فعلاً دوس على إشعار بعتله الأدمن (tips)، عشان تظهر في لوحة الأدمن.
// فاشلة بصمت لو النت مقطوع أو الطلب فشل — مش بتوقف فتح الصفحة.
function logPushClick(lawyerId, tag, url) {
  return fetch(`${SW_SU}/rest/v1/rpc/push_log_click`, {
    method: 'POST',
    headers: { apikey: SW_SK, Authorization: 'Bearer ' + SW_SK, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_lawyer_id: lawyerId, p_tag: tag, p_url: url })
  }).catch(() => {});
}

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const data = e.notification.data || {};
  const url = new URL(data.url || '/consultations.html', self.location.origin).href;
  const tasks = [(async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if (new URL(c.url).origin === self.location.origin && 'focus' in c) { await c.focus(); if ('navigate' in c) { try { await c.navigate(url); } catch {} } return; } }
    await self.clients.openWindow(url);
  })()];
  if (data.lawyerId) tasks.push(logPushClick(data.lawyerId, e.notification.tag, data.url));
  e.waitUntil(Promise.all(tasks));
});
