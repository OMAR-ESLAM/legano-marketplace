// الطبقة الاجتماعية: منشورات (بجمهور محدد)، ريأكشنز، كومنتات وردود، متابعة، إشعارات، مشاهدات، وتقييم المحامين.
// بتشتغل فوق جداول Supabase والـ RLS الموجودة، ومفيش أي صلاحية بتتفرض من هنا (الحماية على السيرفر).
(() => {
  const SB = 'https://qlboprdqnjvsmcwfpjwl.supabase.co';
  const KEY = 'sb_publishable_i-9FiXSNKe5xf_mEawmEfQ_PjSjf2_i';
  const SKEY = 'lg_s'; // نفس مفتاح الجلسة اللي بتستخدمه لوحة المحامي
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const TOPICS = [
    ['rent', 'إيجارات وعقارات'], ['labor', 'عمالي'], ['criminal', 'جنائي'], ['family', 'أحوال شخصية'],
    ['contracts', 'عقود وتحكيم'], ['commercial', 'تجاري وشركات'], ['other', 'حاجة تانية'],
  ];
  const topicLabel = k => (TOPICS.find(t => t[0] === k) || [])[1] || '';
  // جمهور المنشور: مين يقدر يشوفه (السيرفر هو اللي بيفرض ده)
  const AUDIENCES = [
    ['lawyers', 'المحامين فقط', 'زمايلك المحامين بس هما اللي هيشوفوه.'],
    ['clients', 'الموكلين فقط', 'هيظهر للموكلين وسط نتايج البحث، ومش هيظهر لزمايلك.'],
    ['all', 'المحامين والموكلين', 'الكل يقدر يشوفه.'],
  ];
  const audLabel = k => (AUDIENCES.find(a => a[0] === k) || [])[1] || '';
  const REACTIONS = [
    ['like', '👍', 'إعجاب'], ['love', '❤️', 'أحببته'], ['insightful', '💡', 'مفيد'], ['support', '🤝', 'دعم'], ['celebrate', '👏', 'برافو'],
  ];
  const RX = Object.fromEntries(REACTIONS.map(r => [r[0], r]));

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get() { try { return JSON.parse(localStorage.getItem(SKEY)); } catch { return null; } },
    set(v) { try { v ? localStorage.setItem(SKEY, JSON.stringify(v)) : localStorage.removeItem(SKEY); if (v && v.refresh_token) { const b = JSON.parse(localStorage.getItem('lg_bio') || 'null'); if (b && b.rt !== v.refresh_token) localStorage.setItem('lg_bio', JSON.stringify({ ...b, rt: v.refresh_token })); } } catch {} },
  };
  const pref = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };
  let S = store.get();
  const TOUR_DEMO_ID = 'c0f5364b-fdff-43c2-8fde-9b1bfb45b06c';
  try {
    // لو لاقينا حساب الجولة التجريبية متسجل من جلسة قديمة والجولة نفسها مش شغالة دلوقتي
    // (مثلاً الزائر قفل التاب من غير ما يضغط "تخطّي" أو "سجّل")، نطلّعه بصمت من غير ما يحس.
    if (S && S.user && S.user.id === TOUR_DEMO_ID && sessionStorage.getItem('lg_tour_active') !== '1') { S = null; store.set(null); }
  } catch {}
  const me = () => (S && S.user ? S.user.id : null);
  const meMeta = () => (S && S.user && S.user.user_metadata) || {};

  // ---------- الجلسة والطلبات ----------
  let refreshing = null;
  async function freshToken() {
    if (!S) return KEY;
    const exp = S.expires_at ? S.expires_at * 1000 : 0;
    if (exp && exp - Date.now() < 60000 && S.refresh_token) {
      refreshing = refreshing || (async () => {
        try {
          const r = await fetch(`${SB}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: S.refresh_token }) });
          const j = await r.json();
          if (r.ok && j.access_token) { S = j; store.set(j); } else { S = null; store.set(null); }
        } catch {}
        refreshing = null;
      })();
      await refreshing;
    }
    return S ? S.access_token : KEY;
  }
  async function call(path, o = {}) {
    const tok = await freshToken();
    const headers = { apikey: KEY, Authorization: 'Bearer ' + tok, ...(o.json ? { 'Content-Type': 'application/json' } : {}), ...(o.headers || {}) };
    const r = await fetch(SB + path, { method: o.method || 'GET', headers, body: o.json ? JSON.stringify(o.json) : o.body });
    const t = await r.text();
    let j = null; if (t) { try { j = JSON.parse(t); } catch { j = t; } }
    if (!r.ok) {
      const e = new Error((j && (j.message || j.msg || j.error_description || j.error)) || 'HTTP ' + r.status);
      e.status = r.status; e.code = j && j.code; throw e;
    }
    return o.raw ? { data: j, res: r } : j;
  }
  function friendly(e) {
    const m = String((e && e.message) || '');
    if (/referral_limit/.test(m)) return 'عندك 10 إنابات مفتوحة. اقفل أو الغي واحدة قبل ما تضيف.';
    if (/locked/.test(m)) return 'الإنابة اتسندت، ما ينفعش تعدّل تفاصيلها.';
    if (/no_offer/.test(m)) return 'العرض ده مش موجود (يمكن اتسحب).';
    if (/bad_status/.test(m)) return 'الحالة اتغيّرت. حدّث الصفحة.';
    if (/wallet_low/.test(m)) return 'رصيد المحفظة مش كفاية للاستشارة دي.';
    if (/pay_required/.test(m)) return 'الدفع من المحفظة بس: سجّل دخول، واشحن رصيدك من «حسابي»، وبعدين ابعت الطلب.';
    if (/wallet_login/.test(m)) return 'سجّل دخول بحسابك الأول علشان تدفع من المحفظة.';
    if (/lawyer_offline/.test(m)) return 'المحامي مش أونلاين دلوقتي. جرّب محامي تاني.';
    if (/lawyer_busy/.test(m)) return 'المحامي في استشارة دلوقتي. جرّب محامي تاني أو استنى شوية.';
    if (/rate_limited/.test(m)) return 'عدد كبير من الطلبات. جرّب كمان شوية.';
    if (/contact_warned/.test(m)) return '⚠️ إنذار: كتابة بيانات تواصل برّه المنصة ممنوعة. المرة الجاية حسابك هيتحظر.';
    if (/contact_banned/.test(m)) return '⛔ حسابك اتحظر بسبب تكرار محاولة التواصل برّه المنصة.';
    if (/contact_blocked/.test(m)) return 'ممنوع كتابة أرقام تليفون أو إيميلات أو روابط أو حسابات تواصل. الاستشارة كلها جوه ليجانو علشان حقك محفوظ.';
    if (/bad_message/.test(m)) return 'الرسالة فاضية أو أطول من 1000 حرف.';
    if (/bad_summary/.test(m)) return 'الملخص لازم يكون من 20 لـ 4000 حرف.';
    if (/already_sent/.test(m)) return 'الملخص اتبعت قبل كده ومينفعش يتعدّل.';
    if (/consent_required/.test(m)) return 'لازم توافق على الشروط الأول.';
    if (/bad_file/.test(m)) return 'نوع الملف مش مسموح. المسموح: PDF وصور وWord ونص.';
    if (/file_too_big/.test(m)) return 'الملف كبير. الحد الأقصى 4 ميجا.';
    if (/too_many_files/.test(m)) return 'وصلت للحد الأقصى: 10 ملفات.';
    if (/insufficient_balance/.test(m)) return 'الرصيد المتاح أقل من المبلغ (الحد الأدنى للسحب 100 ج).';
    if (/bad_price/.test(m)) return 'السعر خارج الحدود المسموحة.';
    if (/not_verified/.test(m)) return 'الاستشارات الفورية للمحامين الموثّقين بس.';
    if (/case_open/.test(m)) return 'التقييم بيفتح لما المحامي يقفل القضية.';
    if (/case_too_new/.test(m)) return 'التقييم بيتاح بعد يومين من بداية القضية.';
    if (/already_rated/.test(m)) return 'القضية دي اتقيّمت قبل كده.';
    if (/case_limit/.test(m)) return 'وصلت للحد الأقصى من القضايا.';
    if (/not_owner/.test(m)) return 'الصلاحية دي لمؤسس الجروب بس.';
    if (/demo_readonly/.test(m)) return 'حساب الجولة التجريبية للعرض بس، سجّل حسابك الحقيقي عشان تقدر تنشر وتتفاعل.';
    if (/group_limit/.test(m)) return 'وصلت للحد الأقصى: 5 جروبات لكل محامي.';
    if (/not_completed/.test(m)) return 'التقييم بيتفتح بعد ما الإنابة تتقفل كمكتملة.';
    if (/not_party/.test(m)) return 'العملية دي متاحة لأطرافها بس.';
    if (/not_member/.test(m)) return 'لازم تنضم للجروب الأول علشان تنشر فيه.';
    if (/contact_first/.test(m)) return 'تقدر تقيّم المحامي بعد ما تتصل بيه أو تبعتله واتساب من هنا.';
    if (/lawyers_cannot_rate/.test(m)) return 'التقييم للموكلين بس.';
    if (e && (e.code === '42501' || /row-level security|permission denied/i.test(m))) return 'علشان تتفاعل لازم بروفايلك يكون ظاهر للزوار. فعّله من لوحتك.';
    if (/rate|limit|too many|تجاوزت/i.test(m)) return 'بتعمل حاجات كتير بسرعة، استنى شوية وحاول تاني.';
    if (/JWT|expired/i.test(m)) return 'الجلسة خلصت، سجّل دخول تاني.';
    if (e && e.message === 'big') return 'الصورة أكبر من 5MB.';
    return 'حصل خطأ، حاول تاني.';
  }

  // ---------- عناصر مشتركة ----------
  let toastEl, toastT;
  function toast(msg) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'soc-toast'; toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }
  function needLogin() { toast('سجّل دخول الأول علشان تتفاعل.'); setTimeout(() => { if (confirm('تروح لصفحة الدخول؟')) location.href = 'dashboard.html'; }, 300); }

  const badge = (cls = '') => `<svg class="vbadge ${cls}" viewBox="0 0 24 24" role="img" aria-label="حساب موثّق"><title>حساب موثّق</title><path d="M12 1.6l2.5 1.8 3.1-.1.9 3 2.5 1.9-1 2.9 1 2.9-2.5 1.9-.9 3-3.1-.1L12 22.4l-2.5-1.8-3.1.1-.9-3-2.5-1.9 1-2.9-1-2.9 2.5-1.9.9-3 3.1.1z" fill="#1D9BF0"/><path d="M7.7 12.3l3 3 5.6-6" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const photoUrl = p => (p ? `${SB}/storage/v1/object/public/lawyer-photos/${p.split('/').map(encodeURIComponent).join('/')}` : '');
  const imageUrl = p => `${SB}/storage/v1/object/public/post-images/${p.split('/').map(encodeURIComponent).join('/')}`;
  function avatar(a, size = '') {
    const name = (a && a.display_name) || '';
    const init = esc(name.replace(/^(أ\.?|د\.?|المستشار)\s*/, '').trim().charAt(0) || '؟');
    const u = a && photoUrl(a.photo_path);
    return `<span class="avatar ${size}" aria-hidden="true">${u ? `<img src="${esc(u)}" alt="" loading="lazy">` : init}</span>`;
  }
  function ago(d) {
    const s = (Date.now() - new Date(d).getTime()) / 1000;
    if (s < 60) return 'دلوقتي';
    const m = s / 60; if (m < 60) return `من ${Math.floor(m)} دقيقة`;
    const h = m / 60; if (h < 24) return `من ${Math.floor(h)} ساعة`;
    const dd = h / 24; if (dd < 30) return `من ${Math.floor(dd)} يوم`;
    return new Date(d).toLocaleDateString('ar-EG');
  }
  const badges = o => o ? `${o.top_rated ? '<span class="bdg bdg-top" title="تقييم 4.5+ من 5 تقييمات أو أكتر">🏆 الأعلى تقييماً</span>' : ''}${o.fast ? '<span class="bdg bdg-fast" title="بيرد على الطلبات في أقل من 90 ثانية">⚡ الأسرع ردّاً</span>' : ''}` : '';
  const nameHTML = a => `<a class="who" href="lawyer.html?id=${esc(a.id)}">${esc(a.display_name || 'محامي')}${a.verified ? badge() : ''}</a>`;
  const num = n => Number(n || 0).toLocaleString('ar-EG');

  // نجوم التقييم (كسور النجمة بتتحسب بالـ CSS من --p)
  function stars(avg, count, big) {
    const c = Number(count || 0), a = Number(avg || 0);
    if (!c) return '<span class="rate-new">جديد على المنصة</span>';
    const f = a.toLocaleString('ar-EG', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return `<span class="rate ${big ? 'lg' : ''}"><span class="starbar" style="--p:${Math.max(0, Math.min(100, a / 5 * 100))}%" aria-hidden="true">★★★★★</span><b>${f}</b><span class="rate-c">(${num(c)})</span><span class="sr-only">تقييم ${f} من 5 من ${num(c)} موكل</span></span>`;
  }

  // ---------- قراءة ----------
  async function authors(ids) {
    ids = [...new Set(ids.filter(x => UUID.test(x || '')))];
    if (!ids.length) return {};
    const rows = await call(`/rest/v1/public_lawyers?select=id,display_name,city,specialties,photo_path,verified&id=in.(${ids.join(',')})`);
    return Object.fromEntries(rows.map(r => [r.id, r]));
  }
  const EMPTY = () => ({ posts: [], authors: {}, liked: new Map() });
  async function listPosts({ authorId, groupId, withGroups, mode, topic, before, id, limit = 10 } = {}) {
    let q = `/rest/v1/posts?select=*&status=eq.visible&order=created_at.desc&limit=${limit}`;
    if (id) { if (!UUID.test(id)) return EMPTY(); q += `&id=eq.${id}`; }
    else if (groupId) { if (!UUID.test(groupId)) return EMPTY(); q += `&group_id=eq.${groupId}`; }
    else if (!withGroups) q += '&group_id=is.null'; // منشورات الجروبات بتظهر بس لما الصفحة تطلبها (الفيد)
    if (authorId) { if (!UUID.test(authorId)) return EMPTY(); q += `&author_id=eq.${authorId}`; }
    if (topic && TOPICS.some(t => t[0] === topic)) q += `&topic=eq.${topic}`;
    if (before) q += `&created_at=lt.${encodeURIComponent(before)}`;
    if (mode === 'following') {
      if (!me()) return EMPTY();
      const f = await call(`/rest/v1/follows?select=following_id&follower_id=eq.${me()}`);
      if (!f.length) return EMPTY();
      q += `&author_id=in.(${f.map(x => x.following_id).join(',')})`;
    }
    const raw = await call(q);
    const au = await authors(raw.map(p => p.author_id));
    const posts = raw.filter(p => au[p.author_id]); // بنخفي منشورات الحسابات الموقوفة/المخفية
    const gids = [...new Set(posts.map(p => p.group_id).filter(x => UUID.test(x || '')))];
    if (gids.length) { try { const gs = await call(`/rest/v1/groups?select=id,name&id=in.(${gids.join(',')})`); const gm = Object.fromEntries(gs.map(g => [g.id, g])); posts.forEach(p => { if (p.group_id) p._group = gm[p.group_id] || null; }); } catch {} }
    const liked = new Map();
    if (me() && posts.length) {
      try { (await call(`/rest/v1/post_likes?select=post_id,reaction&post_id=in.(${posts.map(p => p.id).join(',')})`)).forEach(x => liked.set(x.post_id, x.reaction)); } catch {}
    }
    return { posts, authors: au, liked, last: raw.length ? raw[raw.length - 1].created_at : null, more: raw.length === limit };
  }

  // ---------- كتابة ----------
  async function createPost({ body, topic, file, audience, groupId }) {
    let image_path = null;
    if (file) {
      if (!/^image\//.test(file.type)) throw new Error('type');
      if (file.size > 5e6) throw new Error('big');
      const ext = ((file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg').slice(0, 5);
      image_path = `${me()}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      await call(`/storage/v1/object/post-images/${image_path}`, { method: 'POST', body: file, headers: { 'Content-Type': file.type } });
    }
    const aud = AUDIENCES.some(a => a[0] === audience) ? audience : 'all';
    const rows = await call('/rest/v1/posts', { method: 'POST', json: { author_id: me(), body, topic: topic || null, image_path, audience: groupId ? 'lawyers' : aud, ...(groupId ? { group_id: groupId } : {}) }, headers: { Prefer: 'return=representation' } });
    return rows[0];
  }
  async function deletePost(p) {
    await call(`/rest/v1/posts?id=eq.${p.id}`, { method: 'DELETE' });
    if (p.image_path) call(`/storage/v1/object/post-images/${p.image_path}`, { method: 'DELETE' }).catch(() => {});
  }
  // next = null يعني شيل التفاعل. prev = التفاعل الحالي (لو فيه)
  async function setReaction(postId, next, prev) {
    const row = `/rest/v1/post_likes?post_id=eq.${postId}&user_id=eq.${me()}`;
    if (!next) return call(row, { method: 'DELETE' });
    if (prev) return call(row, { method: 'PATCH', json: { reaction: next }, headers: { Prefer: 'return=minimal' } });
    try { await call('/rest/v1/post_likes', { method: 'POST', json: { post_id: postId, user_id: me(), reaction: next }, headers: { Prefer: 'return=minimal' } }); }
    catch (e) { if (e.code === '23505') return call(row, { method: 'PATCH', json: { reaction: next }, headers: { Prefer: 'return=minimal' } }); throw e; }
  }
  const follow = id => call('/rest/v1/follows', { method: 'POST', json: { follower_id: me(), following_id: id }, headers: { Prefer: 'return=minimal' } }).catch(e => { if (e.code !== '23505') throw e; });
  const unfollow = id => call(`/rest/v1/follows?follower_id=eq.${me()}&following_id=eq.${id}`, { method: 'DELETE' });
  const report = (post_id, comment_id, reason) => call('/rest/v1/post_reports', { method: 'POST', json: { post_id, comment_id: comment_id || null, reporter_id: me(), reason: reason ? reason.slice(0, 300) : null }, headers: { Prefer: 'return=minimal' } });
  async function listComments(post_id) {
    const rows = await call(`/rest/v1/post_comments?select=*&post_id=eq.${post_id}&order=created_at.asc&limit=300`);
    return { rows, authors: await authors(rows.map(r => r.author_id)) };
  }
  async function addComment(post_id, body, extra = {}) {
    const json = { post_id, author_id: me(), body };
    if (extra.parent_id) json.parent_id = extra.parent_id;
    if (extra.reply_to_id) json.reply_to_id = extra.reply_to_id;
    const r = await call('/rest/v1/post_comments', { method: 'POST', json, headers: { Prefer: 'return=representation' } });
    return r[0];
  }
  const deleteComment = id => call(`/rest/v1/post_comments?id=eq.${id}`, { method: 'DELETE' });
  const profileSocial = id => call('/rest/v1/rpc/get_profile_social', { method: 'POST', json: { p_lawyer: id } });

  // ---------- التقييم (للموكلين بس، بعد التواصل مع المحامي) ----------
  let devMem = null;
  function deviceId() {
    let d = pref.get('lg_dev');
    if (!d || d.length < 16) {
      d = devMem || (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join(''));
      pref.set('lg_dev', d);
    }
    devMem = d; return d;
  }
  const ratingStatus = id => call('/rest/v1/rpc/rating_status', { method: 'POST', json: { p_lawyer: id, p_device: deviceId() } });
  const rate = (id, n) => call('/rest/v1/rpc/rate_lawyer', { method: 'POST', json: { p_lawyer: id, p_stars: n, p_device: deviceId() } });

  // ---------- المشاهدات: نجمّع الـ ids ونبعتها دفعة واحدة ----------
  const seen = new Set(); let pending = new Set(), flushT;
  function flushViews() {
    if (!pending.size) return;
    const ids = [...pending]; pending = new Set();
    call('/rest/v1/rpc/track_post_views', { method: 'POST', json: { p_ids: ids } }).catch(() => {});
  }
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => {
    es.forEach(e => {
      if (!e.isIntersecting) return;
      const id = e.target.dataset.id; io.unobserve(e.target);
      if (id && !seen.has(id)) { seen.add(id); pending.add(id); clearTimeout(flushT); flushT = setTimeout(flushViews, 1500); }
    });
  }, { threshold: 0.6 }) : null;
  addEventListener('pagehide', flushViews);

  // ---------- الإشعارات ----------
  async function unreadCount() {
    if (!me()) return 0;
    try {
      const { res } = await call('/rest/v1/notifications?select=id&read=eq.false', { raw: true, headers: { Prefer: 'count=exact', Range: '0-0' } });
      return Number((res.headers.get('content-range') || '').split('/')[1]) || 0;
    } catch { return 0; }
  }
  async function listNotifications() {
    const rows = await call('/rest/v1/notifications?select=*&order=created_at.desc&limit=60');
    const au = await authors(rows.map(r => r.actor_id));
    const pids = [...new Set(rows.map(r => r.post_id).filter(Boolean))];
    let posts = {};
    if (pids.length) { try { posts = Object.fromEntries((await call(`/rest/v1/posts?select=id,body&id=in.(${pids.join(',')})`)).map(p => [p.id, p.body])); } catch {} }
    const rids = [...new Set(rows.map(r => r.referral_id).filter(Boolean))], gids = [...new Set(rows.map(r => r.group_id).filter(Boolean))];
    let refs = {}, groups = {};
    if (rids.length) { try { refs = Object.fromEntries((await call(`/rest/v1/referrals?select=id,title&id=in.(${rids.join(',')})`)).map(p => [p.id, p.title])); } catch {} }
    if (gids.length) { try { groups = Object.fromEntries((await call(`/rest/v1/groups?select=id,name&id=in.(${gids.join(',')})`)).map(p => [p.id, p.name])); } catch {} }
    return { rows, authors: au, posts, refs, groups };
  }
  const markAllRead = () => call('/rest/v1/notifications?read=eq.false', { method: 'PATCH', json: { read: true }, headers: { Prefer: 'return=minimal' } });

  const BELL = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0"/></svg>';
  // الزائر (الموكل) مفيش له منشورات ولا إشعارات. المحامي بيشوف المنشورات وسوق المحامين والجرس ولوحته.
  const IC = {
    home: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg>',
    groups: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M2.8 20c.4-3.6 3-5.6 6.2-5.6s5.8 2 6.2 5.6"/><circle cx="17.2" cy="9" r="2.5"/><path d="M17 14.3c2.6.1 4.1 1.8 4.4 4.7"/></svg>',
    cases: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7"/><path d="M3 13h18"/></svg>',
    ref: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h12"/><path d="M12 7l5 5-5 5"/><path d="M20 5v14"/></svg>',
    cal: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    cons: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="M15.5 10.5l6-3.5v10l-6-3.5"/></svg>',
    tools: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    msg: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.8 7L3 20.5l1.6-5.1A8 8 0 1 1 21 12z"/></svg>',
  };
  // الزائر (الموكل) مفيش له منشورات ولا إشعارات. المحامي: 4 أيقونات + قايمة حسابه، وعلى الموبايل شريط سفلي.
  // ---------- شريط الموكل (بعد التسجيل): صورته ورصيده وقايمة حسابه ----------
  function clientMount(el) {
    let ses = null; try { ses = JSON.parse(localStorage.getItem('lg_c')); } catch {}
    if (!ses || !ses.access_token) return false;
    const rd = () => { try { return JSON.parse(localStorage.getItem('lg_cp')) || {}; } catch { return {}; } };
    const out = () => { try { localStorage.removeItem('lg_c'); localStorage.removeItem('lg_cp'); } catch {} location.href = '/index.html'; };
    function draw(p) {
      const nm = (p.name || (ses.user && ses.user.email) || 'حسابي').trim(), ini = esc([...nm][0] || 'ح'), bal = p.balance == null ? '' : Number(p.balance).toLocaleString('ar-EG', { maximumFractionDigits: 0 }) + ' ج';
      const av = p.avatar ? `<img class="avatar sm" src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar sm">${ini}</span>`;
      el.innerHTML = `<a href="/qa" class="btn-ghost-link cl-hide">اسأل محامي</a><a href="/docs.html" class="btn-ghost-link cl-hide">مستندات</a><a href="/consult.html" class="btn-ghost-link">استشارة</a>
        <a href="/account.html" class="cl-chip" aria-label="محفظتي">👛 <b>${bal || 'محفظتي'}</b></a>
        <div class="nav-me"><button type="button" class="nav-av" id="clAv" aria-haspopup="menu" aria-expanded="false" aria-label="حسابي">${av}</button>
        <div class="nav-menu" id="clMenu" role="menu" hidden><div class="cl-who"><b>${esc(nm)}</b>${ses.user && ses.user.email ? `<small>${esc(ses.user.email)}</small>` : ''}</div>
          <a role="menuitem" href="/account.html">👛 محفظتي وحسابي</a><a role="menuitem" href="/account.html#topup">➕ اشحن رصيدك</a><a role="menuitem" href="/consult.html">🎥 اطلب استشارة</a><a role="menuitem" href="/account.html#consults">🗂️ استشاراتي</a><a role="menuitem" href="/docs.html">📄 مستندات جاهزة</a><a role="menuitem" href="/qa">❓ اسأل محامي مجاناً</a>
          <button role="menuitem" type="button" id="clOut">تسجيل الخروج</button></div></div>`;
      const m = el.querySelector('#clMenu'), b = el.querySelector('#clAv');
      b.onclick = e => { e.stopPropagation(); m.hidden = !m.hidden; b.setAttribute('aria-expanded', String(!m.hidden)); };
      document.addEventListener('click', e => { if (!m.contains(e.target)) { m.hidden = true; b.setAttribute('aria-expanded', 'false'); } });
      el.querySelector('#clOut').onclick = out;
    }
    draw(rd());
    const go = async () => { try { const d = await window.ClientAuth.me(); const p = { name: d.name, avatar: d.avatar, balance: d.balance }; try { localStorage.setItem('lg_cp', JSON.stringify(p)); } catch {} draw(p); } catch (e) { if (/not_client|not_authenticated/.test(e.message) || e.status === 401) { try { localStorage.removeItem('lg_c'); localStorage.removeItem('lg_cp'); } catch {} el.innerHTML = '<a href="/register.html" class="btn-ghost-link">سجّل كمحامي</a><a href="/dashboard.html" class="btn-ghost-link">دخول المحامين</a>'; } } };
    if (window.ClientAuth) go(); else { const s = document.createElement('script'); s.src = '/js/client.js'; s.onload = go; document.head.appendChild(s); }
    return true;
  }
  async function mountNav(el) {
    if (!el) return;
    if (!me() && clientMount(el)) return;
    if (!me()) { if (!el.children.length) { const R = location.pathname.includes('/tools/') ? '../' : ''; el.innerHTML = `<a href="${R}register.html" class="btn-ghost-link">سجّل كمحامي</a><a href="${R}dashboard.html" class="btn-ghost-link">دخول المحامين</a>`; }; return; }
    const here = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    const inTools = location.pathname.includes('/tools/'), P = inTools ? '../' : '';
    const act = h => (h === here || (h === 'groups.html' && here === 'group.html') || (h === 'tools.html' && inTools)) ? ' on' : '';
    const item = (h, label, icon, extra = '') => `<a href="${h}" class="nav-ic${act(h)}" aria-label="${label}" title="${label}"${act(h) ? ' aria-current="page"' : ''}>${icon}<span class="nav-lb">${label}</span>${extra}</a>`;
    el.innerHTML = item('feed.html', 'المنشورات', IC.home) + item('groups.html', 'الجروبات', IC.groups) + item('/office/case-file.html', 'قضاياي', IC.cases) + item('referrals.html', 'الإنابات', IC.ref) + item('calendar.html', 'المفكرة', IC.cal) + item('tools.html', 'الأدوات', IC.tools)
      + item('consultations.html', 'استشارات', IC.cons, '<span class="nav-live" aria-hidden="true"></span><span class="nav-earn">اكسب 💰</span>').replace('class="nav-ic','class="nav-ic nav-hot')
      + item('messages.html', 'الرسائل', IC.msg, '<span class="nav-dot nav-dot-msg" hidden></span>')
      + item('notifications.html', 'الإشعارات', BELL, '<span class="nav-dot" hidden></span>')
      + `<div class="nav-me"><button type="button" class="nav-av" id="navAv" aria-haspopup="menu" aria-expanded="false" aria-label="حسابي"><span class="avatar sm">${esc('؟')}</span></button>
        <div class="nav-menu" id="navMenu" role="menu" hidden>
          <a role="menuitem" href="/office/dashboard.html">🚪 ادخل مكتبك</a><a role="menuitem" href="lawyer.html?id=${esc(me())}">بروفايلي</a><a role="menuitem" href="dashboard.html?panel=1">لوحتي وإحصائياتي</a><a role="menuitem" href="doc-orders.html">📄 طلبات المستندات</a><a role="menuitem" href="index.html?browse=1">سوق المحامين</a>
          <button role="menuitem" type="button" id="navOut">تسجيل الخروج</button></div></div>`;
    const menu = el.querySelector('#navMenu'), btn = el.querySelector('#navAv');
    const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', e => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); });
    document.addEventListener('click', e => { if (!menu.contains(e.target)) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    el.querySelector('#navOut').addEventListener('click', () => { store.set(null); location.href = P + 'index.html'; });

    // شريط سفلي للموبايل
    if (!document.getElementById('tabbar')) {
      const tb = document.createElement('nav');
      tb.id = 'tabbar'; tb.className = 'tabbar'; tb.setAttribute('aria-label', 'التنقل');
      const t = (h, label, icon, extra = '') => `<a href="${h}" class="tb-i${act(h)}" aria-label="${label}">${icon}<span>${label}</span>${extra}</a>`;
      tb.innerHTML = t('feed.html', 'الرئيسية', IC.home) + t('groups.html', 'الجروبات', IC.groups)
        + `<a href="feed.html?compose=1" class="tb-plus" id="tbPlus" aria-label="منشور جديد">${IC.plus}</a>`
        + t('consultations.html', 'استشارات', IC.cons, '<span class="nav-live"></span>').replace('class="tb-i','class="tb-i nav-hot') + t('/office/case-file.html', 'قضاياي', IC.cases) + t('messages.html', 'الرسائل', IC.msg, '<span class="nav-dot nav-dot-msg tb-dot" hidden></span>') + t('notifications.html', 'الإشعارات', BELL, '<span class="nav-dot tb-dot" hidden></span>') + t('referrals.html', 'الإنابات', IC.ref) + t('calendar.html', 'المفكرة', IC.cal) + t('tools.html', 'الأدوات', IC.tools);
      document.body.appendChild(tb); document.body.classList.add('has-tabbar');
      tb.querySelector('#tbPlus').addEventListener('click', e => { const c = document.querySelector('.comp-input'); if (c) { e.preventDefault(); c.click(); } });
    }
    if (P) document.querySelectorAll('#navSlot a[href], #tabbar a[href]').forEach(a => { const h = a.getAttribute('href'); if (!/^(\/|https?:|#|\.\.)/.test(h)) a.setAttribute('href', P + h); });
    // صورتي + عدّاد الإشعارات
    authors([me()]).then(m => { const a = m[me()]; if (a) btn.innerHTML = avatar(a, 'sm'); }).catch(() => {});
    const n = await unreadCount();
    if (n) document.querySelectorAll('.nav-dot:not(.nav-dot-msg)').forEach(d => { d.textContent = n > 99 ? '99+' : n; d.hidden = false; });
    try { const dn = await DM.unreadCount(); if (dn) document.querySelectorAll('.nav-dot-msg').forEach(d => { d.textContent = dn > 99 ? '99+' : dn; d.hidden = false; }); } catch {}
  }

  // ---------- كارت المنشور ----------
  const SHORT = 320;
  const THUMB = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 11v9H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM7 11l4-8a2.5 2.5 0 0 1 2.500 2.800L13 9h6a2 2 0 0 1 2 2.300l-1.300 7A2 2 0 0 1 17.700 20H7"/></svg>';
  const CHAT = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.800 7L3 20.500l1.600-5.100A8 8 0 1 1 21 12z"/></svg>';
  const SHARE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13"/></svg>';

  function rxSummary(p) {
    if (!p.likes_count) return '';
    const rx = p.reactions || {};
    const keys = Object.keys(rx).filter(k => RX[k] && rx[k] > 0).sort((a, b) => rx[b] - rx[a]);
    const tip = keys.map(k => `${RX[k][2]} ${num(rx[k])}`).join('، ');
    return `<span class="rx-sum" title="${esc(tip)}"><span class="rx-emo" aria-hidden="true">${keys.slice(0, 3).map(k => RX[k][1]).join('')}</span><span>${num(p.likes_count)}</span><span class="sr-only"> تفاعل</span></span>`;
  }
  function reactBtnHTML(cur) {
    const r = cur ? RX[cur] : null;
    return r ? `<span class="rx-e" aria-hidden="true">${r[1]}</span>${r[2]}` : `${THUMB}إعجاب`;
  }
  function cardHTML(p, a, st, o) {
    const mine = p.author_id === me();
    const long = p.body.length > SHORT;
    const text = esc(long ? p.body.slice(0, SHORT).trimEnd() + '…' : p.body);
    const sub = [a.city, topicLabel(p.topic)].filter(Boolean).map(esc).join(' • ');
    const cur = st.liked.get(p.id);
    const audChip = p.group_id && p._group ? `<a class="aud-chip grp-chip" href="group.html?id=${esc(p.group_id)}" title="منشور داخل جروب">👥 ${esc(p._group.name)}</a>` : mine && p.audience && p.audience !== 'all' ? `<span class="aud-chip" title="مين يشوف المنشور">${esc(audLabel(p.audience))}</span>` : (mine ? '<span class="aud-chip all" title="مين يشوف المنشور">للكل</span>' : (p.audience === 'lawyers' ? '<span class="aud-chip" title="المنشور ده للمحامين بس">للمحامين</span>' : ''));
    const actions = o.readonly
      ? `<button type="button" data-act="comments">${CHAT}تعليقات</button><button type="button" data-act="share">${SHARE}مشاركة</button>${o.noProfileLink ? '' : `<a class="act-link" href="lawyer.html?id=${esc(a.id)}">عرض البروفايل والتواصل</a>`}`
      : `<div class="rx-wrap"><button type="button" data-act="react" class="rx-main ${cur ? 'on' : ''}" aria-haspopup="menu" aria-pressed="${!!cur}" aria-label="تفاعل (اضغط مطولاً أو مرّر الماوس لاختيار تفاعل تاني)">${reactBtnHTML(cur)}</button>
          <div class="rx-pop" role="menu" aria-label="اختار تفاعل" hidden>${REACTIONS.map(x => `<button type="button" role="menuitem" data-act="pick" data-rx="${x[0]}" aria-label="${x[2]}"><span>${x[1]}</span><i>${x[2]}</i></button>`).join('')}</div></div>
        <button type="button" data-act="comments">${CHAT}تعليق</button>
        <button type="button" data-act="share">${SHARE}مشاركة</button>
        ${mine ? '<button type="button" data-act="delete" class="danger">حذف</button>' : '<button type="button" data-act="report" class="danger">إبلاغ</button>'}`;
    return `<article class="post-card" data-id="${p.id}" data-author="${p.author_id}">
      <header class="post-head">
        <a href="lawyer.html?id=${esc(a.id)}">${avatar(a)}</a>
        <div class="post-meta">${nameHTML(a)}<div class="post-sub">${sub ? sub + ' • ' : ''}<time datetime="${esc(p.created_at)}">${ago(p.created_at)}</time></div></div>
        ${audChip}
      </header>
      <div class="post-body" data-full="${esc(p.body)}">${text}</div>${long ? '<button type="button" class="more" data-act="expand">اقرأ المزيد</button>' : ''}
      ${p.image_path ? `<img class="post-img" src="${esc(imageUrl(p.image_path))}" alt="" loading="lazy">` : ''}
      <div class="post-stats"><span data-r="likes">${rxSummary(p)}</span><span data-r="comments">${num(p.comments_count)} تعليق</span>${mine ? `<span title="المشاهدات تظهر لصاحب المنشور بس">${num(p.views_count)} مشاهدة</span>` : ''}</div>
      <div class="post-actions ${o.readonly ? 'ro' : ''}">${actions}</div>
      <section class="cm" hidden></section>
    </article>`;
  }

  // ---------- الكومنتات والردود ----------
  const authOf = (au, c) => au[c.author_id] || { id: c.author_id, display_name: 'محامي' };
  function commentHTML(c, a, ctx) {
    const can = me() && (c.author_id === me() || ctx.postAuthor === me());
    const tools = [
      ctx.readonly ? '' : '<button type="button" data-act="creply">رد</button>',
      !me() ? '' : (can ? '<button type="button" data-act="cdel">حذف</button>' : '<button type="button" data-act="crep">إبلاغ</button>'),
    ].join('');
    return `<div class="cmt ${ctx.reply ? 'reply' : ''}" data-cid="${c.id}">${avatar(a, 'sm')}<div class="cmt-b"><div class="cmt-h">${nameHTML(a)}<time>${ago(c.created_at)}</time></div><div class="cmt-t">${esc(c.body)}</div><div class="cmt-a">${tools}</div></div></div>`;
  }
  function threadHTML(root, replies, au, ctx) {
    return `<div class="cmt-thread" data-root="${root.id}">${commentHTML(root, authOf(au, root), ctx)}<div class="cmt-replies">${replies.map(r => commentHTML(r, authOf(au, r), { ...ctx, reply: true })).join('')}</div><div class="cmt-rform" hidden></div></div>`;
  }
  function threadsHTML(rows, au, ctx) {
    const kids = {};
    rows.filter(r => r.parent_id).forEach(r => { (kids[r.parent_id] = kids[r.parent_id] || []).push(r); });
    return rows.filter(r => !r.parent_id).map(r => threadHTML(r, kids[r.id] || [], au, ctx)).join('');
  }

  // ---------- تحديث الكارت ----------
  function applyLocal(p, prev, next) {
    const rx = p.reactions = { ...(p.reactions || {}) };
    if (prev) { rx[prev] = (rx[prev] || 1) - 1; if (rx[prev] <= 0) delete rx[prev]; }
    if (next) rx[next] = (rx[next] || 0) + 1;
    p.likes_count = Math.max(0, (p.likes_count || 0) + (next ? 1 : 0) - (prev ? 1 : 0));
  }
  function paintReaction(card, p, st) {
    const cur = st.liked.get(p.id), btn = card.querySelector('.rx-main');
    if (btn) { btn.innerHTML = reactBtnHTML(cur); btn.classList.toggle('on', !!cur); btn.setAttribute('aria-pressed', !!cur); }
    card.querySelector('[data-r=likes]').innerHTML = rxSummary(p);
  }
  const paintCount = (card, p) => { card.querySelector('[data-r=comments]').textContent = `${num(p.comments_count)} تعليق`; };
  const showPop = w => { const pop = w.querySelector('.rx-pop'); if (pop) pop.hidden = false; };
  const hidePop = w => { const pop = w.querySelector('.rx-pop'); if (pop) pop.hidden = true; };
  document.addEventListener('click', e => { document.querySelectorAll('.rx-pop:not([hidden])').forEach(p => { if (!p.parentNode.contains(e.target)) p.hidden = true; }); });

  // بيضيف الكروت للـ container ويربط الأحداث مرة واحدة بالتفويض
  function mount(container, data, opts = {}) {
    const st = container.__st = container.__st || { authors: {}, liked: new Map(), posts: {} };
    const o = { readonly: opts.readonly !== undefined ? opts.readonly : !me(), noProfileLink: !!opts.noProfileLink };
    container.__o = o;
    Object.assign(st.authors, data.authors); (data.liked || new Map()).forEach((v, k) => st.liked.set(k, v));
    const html = data.posts.map(p => { st.posts[p.id] = p; return cardHTML(p, st.authors[p.author_id], st, o); }).join('');
    container.insertAdjacentHTML(opts.prepend ? 'afterbegin' : 'beforeend', html);
    if (io) container.querySelectorAll('.post-card').forEach(c => io.observe(c));
    if (container.__bound) return;
    container.__bound = true;

    // فتح قايمة التفاعلات: ماوس (تأخير بسيط) / ضغطة مطوّلة على الموبايل / سهم لفوق بالكيبورد
    container.addEventListener('mouseover', e => { const w = e.target.closest('.rx-wrap'); if (!w || w.contains(e.relatedTarget)) return; clearTimeout(w._h); w._s = setTimeout(() => showPop(w), 320); });
    container.addEventListener('mouseout', e => { const w = e.target.closest('.rx-wrap'); if (!w || w.contains(e.relatedTarget)) return; clearTimeout(w._s); w._h = setTimeout(() => hidePop(w), 260); });
    container.addEventListener('touchstart', e => { const w = e.target.closest('.rx-main') && e.target.closest('.rx-wrap'); if (!w) return; w._lp = false; w._t = setTimeout(() => { w._lp = true; showPop(w); }, 420); }, { passive: true });
    ['touchend', 'touchmove', 'touchcancel'].forEach(t => container.addEventListener(t, e => { const w = e.target.closest('.rx-wrap'); if (w) clearTimeout(w._t); }, { passive: true }));
    container.addEventListener('contextmenu', e => { if (e.target.closest('.rx-main')) e.preventDefault(); });
    container.addEventListener('keydown', e => {
      const w = e.target.closest('.rx-wrap'); if (!w) return;
      if (e.key === 'ArrowUp' && e.target.classList.contains('rx-main')) { e.preventDefault(); showPop(w); w.querySelector('.rx-pop button')?.focus(); }
      else if (e.key === 'Escape') { hidePop(w); w.querySelector('.rx-main')?.focus(); }
    });

    container.addEventListener('click', async ev => {
      const btn = ev.target.closest('[data-act]'); if (!btn) return;
      const card = btn.closest('.post-card'); const p = st.posts[card.dataset.id]; const act = btn.dataset.act;
      try {
        if (act === 'expand') { card.querySelector('.post-body').textContent = p.body; btn.remove(); }
        else if (act === 'react' || act === 'pick') {
          if (!me()) return needLogin();
          const w = btn.closest('.rx-wrap');
          if (act === 'react' && w._lp) { w._lp = false; return; } // الضغطة المطوّلة فتحت القايمة بس
          const prev = st.liked.get(p.id) || null;
          const next = act === 'pick' ? btn.dataset.rx : (prev ? null : 'like');
          hidePop(w);
          if (next === prev) return;
          // تحديث فوري، وبنرجّعه لو السيرفر رفض
          const undo = () => { applyLocal(p, next, prev); prev ? st.liked.set(p.id, prev) : st.liked.delete(p.id); paintReaction(card, p, st); };
          applyLocal(p, prev, next); next ? st.liked.set(p.id, next) : st.liked.delete(p.id); paintReaction(card, p, st);
          try { await setReaction(p.id, next, prev); } catch (e) { undo(); toast(friendly(e)); }
        }
        else if (act === 'comments') openComments(card, p, st, o);
        else if (act === 'share') {
          const url = new URL(`${me() ? 'feed' : 'lawyer'}.html?${me() ? 'post=' + p.id : 'id=' + p.author_id}`, location.href).href;
          if (navigator.share) { try { await navigator.share({ url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
          try { await navigator.clipboard.writeText(url); toast('تم نسخ الرابط'); } catch { toast(url); }
        }
        else if (act === 'delete') {
          if (!confirm('تحذف المنشور ده نهائياً؟')) return;
          await deletePost(p); card.remove(); toast('اتحذف المنشور');
          if (opts.onDelete) opts.onDelete(p);
        }
        else if (act === 'report') {
          if (!me()) return needLogin();
          const r = prompt('سبب الإبلاغ (اختياري):'); if (r === null) return;
          await report(p.id, null, r.trim()); toast('وصلنا بلاغك، شكراً');
        }
        else if (act === 'cdel') {
          const row = btn.closest('.cmt'); const thread = btn.closest('.cmt-thread');
          if (!confirm('تحذف التعليق؟')) return;
          await deleteComment(row.dataset.cid);
          // حذف تعليق رئيسي بيمسح الردود اللي عليه كمان
          const gone = thread && !row.classList.contains('reply') ? thread.querySelectorAll('.cmt').length : 1;
          if (thread && !row.classList.contains('reply')) thread.remove(); else row.remove();
          p.comments_count = Math.max(0, p.comments_count - gone); paintCount(card, p);
        }
        else if (act === 'crep') {
          if (!me()) return needLogin();
          const r = prompt('سبب الإبلاغ (اختياري):'); if (r === null) return;
          await report(p.id, btn.closest('.cmt').dataset.cid, r.trim()); toast('وصلنا بلاغك، شكراً');
        }
        else if (act === 'creply') openReplyForm(btn, card, p, st);
      } catch (e) { toast(friendly(e)); }
    });
  }

  async function myAuthor(st) {
    if (st.me) return st.me;
    st.me = (await authors([me()]).catch(() => ({})))[me()] || { id: me(), display_name: (S.user.user_metadata || {}).display_name || 'أنا' };
    return st.me;
  }

  async function openComments(card, p, st, o) {
    const box = card.querySelector('.cm');
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false;
    if (box.dataset.ready) return;
    box.dataset.ready = '1'; box.innerHTML = '<div class="cm-load">بنحمّل التعليقات…</div>';
    try {
      const { rows, authors: au } = await listComments(p.id);
      Object.assign(st.authors, au);
      const ctx = { postAuthor: p.author_id, readonly: o.readonly };
      const list = threadsHTML(rows, au, ctx);
      box.innerHTML = `<div class="cm-list">${list || '<div class="cm-empty">مفيش تعليقات لسه.</div>'}</div>
        ${o.readonly ? '<div class="cm-empty ro-note">التعليق متاح للمحامين المسجّلين بس.</div>' : (me() ? '<div class="cm-form"><textarea rows="1" maxlength="1000" placeholder="اكتب تعليقك…" aria-label="تعليقك"></textarea><button type="button" class="soc-btn primary">نشر</button></div>' : '<div class="cm-empty"><a href="dashboard.html">سجّل دخول</a> علشان تعلّق.</div>')}`;
      const ta = box.querySelector('.cm-form textarea'), go = box.querySelector('.cm-form .soc-btn');
      if (!ta) return;
      const send = async () => {
        const body = ta.value.trim(); if (!body) return;
        go.disabled = true;
        try {
          const c = await addComment(p.id, body);
          const l = box.querySelector('.cm-list'); l.querySelector('.cm-empty')?.remove();
          l.insertAdjacentHTML('beforeend', threadHTML(c, [], { [me()]: await myAuthor(st) }, ctx));
          ta.value = ''; p.comments_count++; paintCount(card, p);
        } catch (e) { toast(friendly(e)); }
        go.disabled = false;
      };
      go.onclick = send;
      ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    } catch (e) { box.dataset.ready = ''; box.innerHTML = `<div class="cm-empty">${esc(friendly(e))}</div>`; }
  }

  // الرد على كومنت: الرد دايماً بيتحط تحت الكومنت الرئيسي (زي فيسبوك)، والإشعار بيروح لصاحب الكومنت اللي اتردّ عليه
  function openReplyForm(btn, card, p, st) {
    if (!me()) return needLogin();
    const thread = btn.closest('.cmt-thread'), target = btn.closest('.cmt'), form = thread.querySelector('.cmt-rform');
    const isReply = target.classList.contains('reply');
    const tName = target.querySelector('.who')?.firstChild?.textContent || '';
    form.dataset.to = isReply ? target.dataset.cid : '';
    form.hidden = false;
    form.innerHTML = `<div class="cm-form"><textarea rows="1" maxlength="1000" placeholder="رد على ${esc(tName.trim())}…" aria-label="اكتب ردك"></textarea><button type="button" class="soc-btn primary">رد</button><button type="button" class="soc-btn" data-x>إلغاء</button></div>`;
    const ta = form.querySelector('textarea'), go = form.querySelector('.primary'); ta.focus();
    form.querySelector('[data-x]').onclick = () => { form.hidden = true; form.innerHTML = ''; };
    const send = async () => {
      const body = ta.value.trim(); if (!body) return;
      go.disabled = true;
      try {
        const c = await addComment(p.id, body, { parent_id: thread.dataset.root, reply_to_id: form.dataset.to || null });
        thread.querySelector('.cmt-replies').insertAdjacentHTML('beforeend', commentHTML(c, await myAuthor(st), { postAuthor: p.author_id, readonly: false, reply: true }));
        form.hidden = true; form.innerHTML = ''; p.comments_count++; paintCount(card, p);
      } catch (e) { toast(friendly(e)); go.disabled = false; }
    };
    go.onclick = send;
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } else if (e.key === 'Escape') form.querySelector('[data-x]').click(); });
  }

  // ---------- صندوق كتابة المنشور (شريط مختصر + نافذة زي فيسبوك) ----------
  const lastAud = () => { const v = pref.get('lg_aud'); return AUDIENCES.some(a => a[0] === v) ? v : 'all'; };

  function openComposeModal(meA, onPosted, opener, grp) {
    const ov = document.createElement('div'); ov.className = 'modal-ov';
    ov.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mTitle">
      <div class="modal-h"><h2 id="mTitle">إنشاء منشور</h2><button type="button" class="modal-x" aria-label="إغلاق">×</button></div>
      <div class="modal-b">
        <div class="m-who">${avatar(meA)}<b>${esc(meA.display_name || '')}${meA.verified ? badge() : ''}</b></div>
        ${grp ? `<p class="m-grp">بتنشر في جروب <b>${esc(grp.name)}</b>. المنشور هيظهر لأعضاء الجروب بس.</p>` : `<fieldset class="aud"><legend>مين يشوف المنشور ده؟</legend>
          ${AUDIENCES.map(a => `<label class="aud-opt"><input type="radio" name="aud" value="${a[0]}" ${a[0] === lastAud() ? 'checked' : ''}><span><b>${a[1]}</b><small>${a[2]}</small></span></label>`).join('')}
        </fieldset>`}
        <textarea id="mBody" rows="5" maxlength="3000" placeholder="شارك معلومة قانونية أو خبرة من شغلك…" aria-label="نص المنشور"></textarea>
        <div id="mPrev" class="c-prev" hidden><img alt=""><button type="button" aria-label="شيل الصورة">×</button></div>
        <div class="composer-bar">
          <label class="soc-btn attach"><input id="mFile" type="file" accept="image/*" hidden>إضافة صورة</label>
          <select id="mTopic" aria-label="التصنيف"><option value="">التصنيف (اختياري)</option>${TOPICS.map(t => `<option value="${t[0]}">${t[1]}</option>`).join('')}</select>
          <span id="mCount" class="c-count">0 / 3000</span>
        </div>
        <p id="mNote" class="m-note" hidden>المنشورات اللي الموكلين بيشوفوها لازم تلتزم بقواعد نقابة المحامين في الإعلان: من غير مبالغة ولا وعود بنتايج.</p>
      </div>
      <div class="modal-f"><button id="mGo" type="button" class="soc-btn primary" disabled>نشر</button></div>
    </div>`;
    document.body.appendChild(ov);
    const prevOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const $ = s => ov.querySelector(s), body = $('#mBody'), go = $('#mGo'), file = $('#mFile'), prev = $('#mPrev');
    const close = () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; ov.remove(); opener && opener.focus(); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    $('.modal-x').onclick = close;
    const aud = () => grp ? 'lawyers' : (ov.querySelector('input[name=aud]:checked') || {}).value || 'all';
    const sync = () => { $('#mCount').textContent = `${body.value.length} / 3000`; go.disabled = !body.value.trim(); $('#mNote').hidden = aud() === 'lawyers'; };
    ov.querySelectorAll('input[name=aud]').forEach(r => r.addEventListener('change', sync));
    body.addEventListener('input', sync); sync();
    file.addEventListener('change', () => {
      const f = file.files[0]; if (!f) return;
      if (f.size > 5e6 || !/^image\//.test(f.type)) { file.value = ''; return toast('اختار صورة أقل من 5MB'); }
      prev.querySelector('img').src = URL.createObjectURL(f); prev.hidden = false;
    });
    prev.querySelector('button').onclick = () => { file.value = ''; prev.hidden = true; };
    go.onclick = async () => {
      go.disabled = true; go.textContent = 'بننشر…';
      try {
        const a = aud(); if (!grp) pref.set('lg_aud', a);
        const p = await createPost({ body: body.value.trim(), topic: $('#mTopic').value, file: file.files[0], audience: a, groupId: grp && grp.id });
        toast('اتنشر المنشور'); close(); onPosted && onPosted(p, meA);
      } catch (e) { toast(friendly(e)); go.textContent = 'نشر'; sync(); }
    };
    body.focus();
  }

  async function mountComposer(el, onPosted, grp) {
    if (!me()) {
      el.innerHTML = '<div class="composer-guest"><b>شارك خبرتك مع زمايلك المحامين.</b><span>سجّل دخول علشان تنشر وتعلّق وتتابع.</span><a class="soc-btn primary" href="dashboard.html">دخول المحامين</a><a class="soc-btn" href="register.html">سجّل كمحامي</a></div>';
      return;
    }
    const meA = (await authors([me()]).catch(() => ({})))[me()] || { id: me(), display_name: (S.user.user_metadata || {}).display_name || '' };
    const first = (meA.display_name || '').replace(/^(أ\.?|د\.?|المستشار)\s*/, '').trim().split(/\s+/)[0] || '';
    el.innerHTML = `<div class="comp-trig">${avatar(meA)}<button type="button" class="comp-input">بتفكر في إيه${first ? ' يا أستاذ ' + esc(first) : ''}؟</button><button type="button" class="comp-photo" aria-label="إضافة صورة للمنشور">${'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/></svg>'}</button></div>`;
    el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => openComposeModal(meA, onPosted, b, grp)));
  }

  // ---------- منشورات بروفايل المحامي ----------
  async function mountProfilePosts(root, lawyer) {
    if (!root) return;
    const isMe = me() === lawyer.id;
    root.innerHTML = `${isMe ? '<div id="pComposer" class="soc-card composer-card"></div>' : ''}<div id="profPosts"></div><div class="feed-foot"><button id="profMore" type="button" class="soc-btn" hidden>عرض المزيد</button></div>`;
    const list = root.querySelector('#profPosts'), more = root.querySelector('#profMore'); let cur = null;
    const mo = { noProfileLink: true };
    if (isMe) mountComposer(root.querySelector('#pComposer'), p => {
      list.querySelector('.empty')?.remove();
      listPosts({ id: p.id, limit: 1 }).then(d => mount(list, d, { ...mo, prepend: true }));
    });
    async function page() {
      more.disabled = true;
      try {
        const d = await listPosts({ authorId: lawyer.id, before: cur, limit: 8 });
        if (!d.posts.length && !cur) list.innerHTML = `<div class="empty">${isMe ? 'لسه منشرتش حاجة. اكتب أول منشور من الشريط اللي فوق.' : 'المحامي ده لسه منشرش حاجة.'}</div>`;
        else mount(list, d, mo);
        cur = d.last; more.hidden = !d.more;
      } catch { list.insertAdjacentHTML('beforeend', '<div class="empty">تعذر تحميل المنشورات.</div>'); }
      more.disabled = false;
    }
    more.onclick = page; page();
  }

  // ---------- الجروبات ----------
  const GCOLS = 'id,name,description,owner_id,member_count,created_at,join_mode';
  const listGroups = async ({ q } = {}) => {
    let url = `/rest/v1/groups?select=${GCOLS}&order=member_count.desc,created_at.desc&limit=60`;
    const t = (q || '').trim().replace(/[^\p{L}\p{N} ]/gu, '').slice(0, 40);
    if (t) url += `&name=ilike.*${encodeURIComponent(t)}*`;
    return call(url);
  };
  const myGroups = async () => {
    if (!me()) return [];
    const m = await call(`/rest/v1/group_members?select=group_id&lawyer_id=eq.${me()}`);
    if (!m.length) return [];
    return call(`/rest/v1/groups?select=${GCOLS}&id=in.(${m.map(x => x.group_id).join(',')})&order=member_count.desc`);
  };
  const getGroup = async id => UUID.test(id || '') ? (await call(`/rest/v1/groups?select=${GCOLS}&id=eq.${id}`))[0] || null : null;
  const createGroup = async ({ name, description, join_mode }) => (await call('/rest/v1/groups', { method: 'POST', json: { name: name.trim(), description: (description || '').trim() || null, owner_id: me(), join_mode: join_mode === 'approval' ? 'approval' : 'open' }, headers: { Prefer: 'return=representation' } }))[0];
  const joinGroup = id => call('/rest/v1/group_members', { method: 'POST', json: { group_id: id, lawyer_id: me() } });
  const leaveGroup = id => call(`/rest/v1/group_members?group_id=eq.${id}&lawyer_id=eq.${me()}`, { method: 'DELETE' });
  const deleteGroup = id => call(`/rest/v1/groups?id=eq.${id}`, { method: 'DELETE' });
  // ---------- تتبّع القضايا ----------
  const STAGES = [
    ['filed', 'تم رفع الدعوى', '📄'], ['hearing', 'جلسة', '⚖️'], ['adjourned', 'تأجيل الجلسة', '📅'], ['expert', 'إنابة لخبير', '🔎'],
    ['reserved', 'حجز للحكم', '⏳'], ['judgment', 'صدر الحكم', '🏛️'], ['appeal', 'طعن / استئناف', '📤'], ['settled', 'صلح / تسوية', '🤝'],
    ['note', 'مستجد', '📝'], ['closed', 'إقفال القضية', '✅'],
  ];
  const CCOLS = 'id,title,case_type,court,case_number,client_label,token,status,views,last_viewed_at,created_at,updated_at,closed_at';
  const listCases = async () => {
    const cs = await call(`/rest/v1/cases?select=${CCOLS}&lawyer_id=eq.${me()}&order=updated_at.desc&limit=200`);
    const ups = cs.length ? await call(`/rest/v1/case_updates?select=id,case_id,stage,title,note,next_date,created_at&case_id=in.(${cs.map(c => c.id).join(',')})&order=created_at.desc&limit=1000`) : [];
    const by = {}; ups.forEach(u => (by[u.case_id] = by[u.case_id] || []).push(u));
    return cs.map(c => ({ ...c, updates: by[c.id] || [] }));
  };
  const createCase = async f => (await call('/rest/v1/cases', { method: 'POST', json: { lawyer_id: me(), title: f.title.trim(), case_type: f.case_type || null, court: (f.court || '').trim() || null, case_number: (f.case_number || '').trim() || null, client_label: (f.client_label || '').trim() || null }, headers: { Prefer: 'return=representation' } }))[0];
  const updateCase = (id, patch) => call(`/rest/v1/cases?id=eq.${id}`, { method: 'PATCH', json: patch });
  const deleteCase = id => call(`/rest/v1/cases?id=eq.${id}`, { method: 'DELETE' });
  const addCaseUpdate = (case_id, u) => call('/rest/v1/case_updates', { method: 'POST', json: { case_id, stage: u.stage, title: u.title.trim(), note: (u.note || '').trim() || null, next_date: u.next_date || null } });
  const deleteCaseUpdate = id => call(`/rest/v1/case_updates?id=eq.${id}`, { method: 'DELETE' });
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // ميعاد الجلسة الجاية: آخر مستجد غير "ملاحظة" هو اللي بيحدد (لو فيه تاريخ يبقى جلسة، لو مفيش يبقى مفيش جلسة معلّقة)
  const nextHearing = c => { if (!c || c.status !== 'active') return null; const u = (c.updates || []).find(x => x.stage !== 'note'); return (u && u.next_date) || null; };
  const caseLink = token => new URL('track.html?t=' + token, location.href).href;
  const getCaseByToken = t => call('/rest/v1/rpc/get_case', { method: 'POST', json: { p_token: t } });
  const rateCase = (t, stars) => call('/rest/v1/rpc/rate_case', { method: 'POST', json: { p_token: t, p_stars: stars } });

  // ---------- سوق الإنابات ----------
  const RCOLS = 'id,author_id,title,case_type,city,court,description,deadline,arrangement,status,assigned_to,assigned_at,offers_count,created_at';
  const lawyersInfo = async ids => {
    ids = [...new Set(ids.filter(x => UUID.test(x || '')))];
    if (!ids.length) return {};
    const [r, ps] = await Promise.all([
      call(`/rest/v1/public_lawyers?select=id,display_name,city,photo_path,verified,specialties,rating_avg,rating_count&id=in.(${ids.join(',')})`),
      call(`/rest/v1/peer_stats?select=lawyer_id,avg,count&count=gt.0&lawyer_id=in.(${ids.join(',')})`).catch(() => []),
    ]);
    const pm = Object.fromEntries(ps.map(x => [x.lawyer_id, x]));
    return Object.fromEntries(r.map(x => [x.id, { ...x, peer: pm[x.id] ? { avg: Number(pm[x.id].avg), count: pm[x.id].count } : null }]));
  };
  const listMarket = async ({ q, type, city } = {}) => {
    let u = `/rest/v1/referrals?select=${RCOLS}&status=eq.open&author_id=neq.${me()}&or=(deadline.is.null,deadline.gte.${todayISO()})&order=created_at.desc&limit=60`;
    if (type) u += `&case_type=eq.${encodeURIComponent(type)}`;
    const c = (city || '').trim().replace(/[^\p{L}\p{N} ]/gu, '').slice(0, 40); if (c) u += `&city=ilike.*${encodeURIComponent(c)}*`;
    const t = (q || '').trim().replace(/[^\p{L}\p{N} ]/gu, '').slice(0, 40); if (t) u += `&or=(title.ilike.*${encodeURIComponent(t)}*,description.ilike.*${encodeURIComponent(t)}*)`;
    const [rows, mine] = await Promise.all([call(u), call(`/rest/v1/referral_offers?select=referral_id&lawyer_id=eq.${me()}`)]);
    const au = await lawyersInfo(rows.map(r => r.author_id)), mo = new Set(mine.map(x => x.referral_id));
    return rows.map(r => ({ ...r, a: au[r.author_id] || null, offered: mo.has(r.id) }));
  };
  const listMyReferrals = async () => {
    const rows = await call(`/rest/v1/referrals?select=${RCOLS}&author_id=eq.${me()}&order=created_at.desc&limit=100`);
    const open = rows.filter(r => r.offers_count > 0 && r.status === 'open').map(r => r.id);
    const offers = open.length ? await call(`/rest/v1/referral_offers?select=referral_id,lawyer_id,message,created_at&referral_id=in.(${open.join(',')})&order=created_at.asc`) : [];
    const info = await lawyersInfo([...offers.map(o => o.lawyer_id), ...rows.map(r => r.assigned_to)]);
    return rows.map(r => ({ ...r, offers: offers.filter(o => o.referral_id === r.id).map(o => ({ ...o, a: info[o.lawyer_id] || null })).filter(o => o.a), assignee: info[r.assigned_to] || null }));
  };
  const listTaken = async () => {
    const [mine, assigned] = await Promise.all([
      call(`/rest/v1/referral_offers?select=referral_id,message,created_at&lawyer_id=eq.${me()}&order=created_at.desc&limit=100`),
      call(`/rest/v1/referrals?select=${RCOLS}&assigned_to=eq.${me()}&order=assigned_at.desc&limit=100`),
    ]);
    const ids = mine.map(o => o.referral_id).filter(id => !assigned.some(a => a.id === id));
    const vis = ids.length ? await call(`/rest/v1/referrals?select=${RCOLS}&id=in.(${ids.join(',')})`) : [];
    const info = await lawyersInfo([...assigned.map(r => r.author_id), ...vis.map(r => r.author_id)]);
    return {
      assigned: assigned.map(r => ({ ...r, a: info[r.author_id] || null })),
      pending: vis.filter(r => r.status === 'open').map(r => ({ ...r, a: info[r.author_id] || null, msg: (mine.find(o => o.referral_id === r.id) || {}).message })),
      lost: mine.length - assigned.length - vis.filter(r => r.status === 'open').length,
    };
  };
  const createReferral = async f => (await call('/rest/v1/referrals', { method: 'POST', json: { author_id: me(), title: f.title.trim(), case_type: f.case_type || null, city: (f.city || '').trim() || null, court: (f.court || '').trim() || null, description: f.description.trim(), deadline: f.deadline || null, arrangement: (f.arrangement || '').trim() || null }, headers: { Prefer: 'return=representation' } }))[0];
  const setReferralStatus = (id, status) => call(`/rest/v1/referrals?id=eq.${id}`, { method: 'PATCH', json: { status } });
  const deleteReferral = id => call(`/rest/v1/referrals?id=eq.${id}`, { method: 'DELETE' });
  const makeOffer = (id, message) => call('/rest/v1/referral_offers', { method: 'POST', json: { referral_id: id, lawyer_id: me(), message: (message || '').trim() || null } });
  const withdrawOffer = id => call(`/rest/v1/referral_offers?referral_id=eq.${id}&lawyer_id=eq.${me()}`, { method: 'DELETE' });
  const acceptOffer = (id, lawyer) => call('/rest/v1/rpc/accept_offer', { method: 'POST', json: { p_referral: id, p_lawyer: lawyer } });
  const referralContact = id => call('/rest/v1/rpc/referral_contact', { method: 'POST', json: { p_referral: id } });
  const reviewPeer = (id, stars) => call('/rest/v1/rpc/review_peer', { method: 'POST', json: { p_referral: id, p_stars: stars } });
  const myPeerReviews = async () => Object.fromEntries((await call(`/rest/v1/referral_reviews?select=reviewee_id,stars&reviewer_id=eq.${me()}`).catch(() => [])).map(x => [x.reviewee_id, x.stars]));
  const peerChip = p => p ? `<span class="peer-chip" title="تقييم الزملاء المحامين (ظاهر للمحامين بس)">زملاء ★${p.avg.toFixed(1)} · ${p.count}</span>` : '';
  const referralStats = async () => {
    const r = await call(`/rest/v1/referrals?select=id,title,status,offers_count,author_id,assigned_to&or=(author_id.eq.${me()},assigned_to.eq.${me()})&status=in.(open,assigned)&limit=60`);
    return { offers: r.filter(x => x.author_id === me() && x.status === 'open').reduce((n, x) => n + x.offers_count, 0), tasks: r.filter(x => x.assigned_to === me() && x.status === 'assigned') };
  };

  const setJoinMode = (id, mode) => call(`/rest/v1/groups?id=eq.${id}`, { method: 'PATCH', json: { join_mode: mode === 'approval' ? 'approval' : 'open' } });
  const requestJoin = id => call('/rest/v1/group_join_requests', { method: 'POST', json: { group_id: id, lawyer_id: me() } });
  const cancelRequest = id => call(`/rest/v1/group_join_requests?group_id=eq.${id}&lawyer_id=eq.${me()}`, { method: 'DELETE' });
  const myRequests = async () => me() ? call(`/rest/v1/group_join_requests?select=group_id&lawyer_id=eq.${me()}`) : [];
  const listRequests = async id => {
    const r = await call(`/rest/v1/group_join_requests?select=lawyer_id,created_at&group_id=eq.${id}&order=created_at.asc&limit=100`);
    const au = await authors(r.map(x => x.lawyer_id));
    return r.map(x => ({ ...x, a: au[x.lawyer_id] })).filter(x => x.a);
  };
  const reviewRequest = (g, l, ok) => call('/rest/v1/rpc/review_join_request', { method: 'POST', json: { p_group: g, p_lawyer: l, p_approve: !!ok } });
  const addGroupMember = (gid, lid) => call('/rest/v1/group_members', { method: 'POST', json: { group_id: gid, lawyer_id: lid } });
  const removeGroupMember = (gid, lid) => call(`/rest/v1/group_members?group_id=eq.${gid}&lawyer_id=eq.${lid}`, { method: 'DELETE' });
  const searchLawyers = async q => {
    const t = (q || '').trim().replace(/[^\p{L}\p{N} ]/gu, '').slice(0, 40);
    if (t.length < 2) return [];
    return call(`/rest/v1/public_lawyers?select=id,display_name,city,photo_path,verified&display_name=ilike.*${encodeURIComponent(t)}*&limit=8`);
  };
  const groupMembers = async id => {
    const m = await call(`/rest/v1/group_members?select=lawyer_id,role&group_id=eq.${id}&order=joined_at.asc&limit=100`);
    const au = await authors(m.map(x => x.lawyer_id));
    return m.map(x => ({ ...x, a: au[x.lawyer_id] })).filter(x => x.a);
  };


  // ---------- الاستشارات الفورية ----------
  // الموكل ما عندوش حساب: بيتعرّف بتوكن سرّي. المحامي بحسابه. كل العمليات عن طريق دوال بتتحقق من الطرف.
  const rpc = (fn, json) => call('/rest/v1/rpc/' + fn, { method: 'POST', json: json || {} });
  const CONSULT_COLS = 'id,client_name,client_topic,price,minutes,fee_pct,fee_flat,status,pay_status,room_name,created_at,accepted_at,started_at,ended_at,confirm_deadline,released_at,client_consent_at,lawyer_consent_at,overlap_seconds,short_session,dispute_reason';
  const Consult = {
    online: () => call('/rest/v1/online_lawyers?select=id,display_name,city,photo_path,specialties,experience_years,rating_avg,rating_count,verified,price,minutes,top_rated,fast&order=rating_avg.desc&limit=60'),
    request: (lawyer, name, topic) => rpc('consult_request', { p_lawyer: lawyer, p_name: name, p_topic: topic }),
    clientGet: token => rpc('consult_client_get', { p_token: token }),
    lawyerGet: id => rpc('consult_lawyer_get', { p_id: id }),
    consent: (id, token, tx) => rpc('consult_consent', { p_id: id, p_token: token || null, p_tx: !!tx }),
    txPut: (id, token, items) => rpc('consult_tx_put', { p_id: id, p_token: token || null, p_items: items }),
    join: (id, token) => rpc('consult_join', { p_id: id, p_token: token || null }),
    ping: (id, token) => rpc('consult_ping', { p_id: id, p_token: token || null }),
    end: (id, token) => rpc('consult_end', { p_id: id, p_token: token || null }),
    confirm: (token, stars, note) => rpc('consult_confirm', { p_token: token, p_stars: stars || null, p_note: note || null }),
    rate: (token, stars, note) => rpc('consult_rate', { p_token: token, p_stars: stars, p_note: note || null }),
    dispute: (token, reason) => rpc('consult_dispute', { p_token: token, p_reason: reason || null }),
    respond: (id, ok) => rpc('consult_lawyer_respond', { p_id: id, p_accept: !!ok }),
    files: (id, token) => rpc('consult_files_list', { p_id: id, p_token: token || null }),
    filePut: (id, token, name, mime, b64) => rpc('consult_file_put', { p_id: id, p_token: token || null, p_name: name, p_mime: mime, p_b64: b64 }),
    fileGet: (id, file, token) => rpc('consult_file_get', { p_id: id, p_file: file, p_token: token || null }),
    signalSend: (id, token, payload) => rpc('consult_signal_send', { p_id: id, p_token: token || null, p_payload: payload }),
    signalPoll: (id, token, after) => rpc('consult_signal_poll', { p_id: id, p_token: token || null, p_after: after || 0 }),
    msgSend: async (id, token, body, mid) => { const r = await rpc('consult_msg_send', { p_id: id, p_token: token || null, p_body: body, p_mid: mid }); if (r === 'warned') throw new Error('contact_warned'); if (r === 'banned') throw new Error('contact_banned'); if (r === 'blocked') throw new Error('contact_blocked'); return r; },
    flag: (id, token, reason) => rpc('consult_flag', { p_id: id, p_token: token || null, p_reason: reason || null }),
    myViolations: () => rpc('lawyer_my_violations', {}),
    msgs: (id, token) => rpc('consult_msgs_list', { p_id: id, p_token: token || null }),
    notesGet: id => rpc('consult_notes_get', { p_id: id }),
    notesSave: (id, notes, summary) => rpc('consult_notes_save', { p_id: id, p_notes: notes, p_summary: summary }),
    summarySend: (id, summary) => rpc('consult_summary_send', { p_id: id, p_summary: summary }),
    summaryGet: (id, token) => rpc('consult_summary_get', { p_id: id, p_token: token || null }),
    heartbeat: () => rpc('consult_heartbeat'),
    mySettings: async () => (await call(`/rest/v1/lawyer_consult?select=enabled,price,minutes,last_seen&lawyer_id=eq.${me()}`))[0] || null,
    saveSettings: f => rpc('consult_save_settings', { p_enabled: !!f.enabled, p_price: Number(f.price), p_minutes: Number(f.minutes) }),
    mine: () => call(`/rest/v1/consultations?select=${CONSULT_COLS}&order=created_at.desc&limit=60`),
    limits: async () => (await call('/rest/v1/consult_settings?select=fee_pct,fee_flat,min_price,max_price,min_minutes,confirm_hours,retain_hours,request_secs&id=eq.1'))[0],
    wallet: () => rpc('wallet_summary'),
    withdrawalProof: id => rpc('withdrawal_proof', { p_id: id }),
    inviteInfo: () => rpc('my_invite_info', {}),
    withdrawals: () => call('/rest/v1/withdrawal_requests?select=id,amount,method,status,created_at,paid_from&order=created_at.desc&limit=20'),
    withdraw: (amount, method, account) => rpc('request_withdrawal', { p_amount: Number(amount), p_method: method, p_account: account }),
    // الغرفة: دالة السيرفر بتتأكد إنك طرف وإن الاتنين وافقوا، وبترجّع رابط الفيديو
    room: async (id, token) => {
      const tok = await freshToken();
      const r = await fetch('/api/room', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? {} : { Authorization: 'Bearer ' + tok }) }, body: JSON.stringify({ id, token: token || null }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { const e = new Error(j.error || 'room_error'); e.status = r.status; throw e; }
      return j;
    },
    ST: { requested: 'في انتظار رد المحامي', accepted: 'مقبولة: في انتظار الموافقة والدخول', live: 'جارية', awaiting_confirm: 'في انتظار تأكيد الموكل', confirmed: 'الموكل أكّد، في انتظار تحويل المنصة لمحفظتك', released: 'تمّت وتحوّلت للمحفظة', disputed: 'قيد المراجعة', refunded: 'اتردّت للموكل', cancelled: 'اتلغت', expired: 'انتهت من غير رد' },
  };

  // ---------- رسائل بين زميل وزميل (بدون أي قيود على المحتوى) ----------
  const DM = {
    start: other => rpc('dm_start', { p_other: other }),
    send: async (conv, body, mid) => { await rpc('dm_send', { p_conv: conv, p_body: body, p_mid: mid }); },
    conversations: () => rpc('dm_conversations', {}),
    messages: conv => call(`/rest/v1/lawyer_dm_messages?select=id,sender_id,body,created_at,kind,mime,media_name,media_duration&conversation_id=eq.${conv}&order=id.asc&limit=500`),
    markRead: conv => rpc('dm_mark_read', { p_conv: conv }),
    unreadCount: () => rpc('dm_unread_count', {}),
    sendMedia: (conv, kind, mime, name, b64, duration, mid) => rpc('dm_send_media', { p_conv: conv, p_kind: kind, p_mime: mime, p_name: name, p_b64: b64, p_duration: duration || null, p_mid: mid }),
    media: (conv, msgId) => rpc('dm_media_get', { p_conv: conv, p_msg_id: msgId }),
  };

  try { const r = new URLSearchParams(location.search).get('ref'); if (r && /^[0-9a-f]{8}$/i.test(r)) localStorage.setItem('lg_ref', r.toLowerCase()); } catch {}

  // ---------- ترويسة المكتب (تظهر فوق أي مستند مطبوع من أدوات الصياغة) ----------
  const LH_KEY = 'lg_letterhead';
  function getLetterhead() {
    try { return JSON.parse(localStorage.getItem(LH_KEY) || 'null'); } catch { return null; }
  }
  function setLetterhead(o) {
    try { localStorage.setItem(LH_KEY, JSON.stringify(o || {})); } catch {}
    return o;
  }
  function editLetterhead() {
    const cur = getLetterhead() || {};
    const office = prompt('اسم المكتب أو اسمك الكامل (هيظهر فوق كل مستند تطبعه):', cur.office || '');
    if (office === null) return cur;
    const lawyer = prompt('صفتك (مثال: المحامي / المحامية):', cur.lawyer || 'المحامي');
    if (lawyer === null) return cur;
    const phone = prompt('رقم تليفون للتواصل (اختياري - سيب فاضي لو مش عايز):', cur.phone || '');
    const o = { office: (office || '').trim(), lawyer: (lawyer || '').trim(), phone: (phone === null ? (cur.phone || '') : phone).trim() };
    setLetterhead(o);
    return o;
  }
  function letterheadHTML(subject) {
    const l = getLetterhead() || {};
    const office = esc(l.office || '');
    const lawyer = esc(l.lawyer || '');
    const phone = esc(l.phone || '');
    const head = (office || lawyer || phone) ? `
      <div class="lh-head">
        ${office ? `<div class="lh-office">${office}</div>` : ''}
        ${lawyer ? `<div class="lh-lawyer">${lawyer}</div>` : ''}
        ${phone ? `<div class="lh-phone">ت: ${phone}</div>` : ''}
      </div>
      <div class="lh-rule"></div>` : '';
    const box = subject ? `<div class="lh-subject"><span class="lh-subject-label">الموضوع</span><span class="lh-subject-text">${esc(subject)}</span></div>` : '';
    return head + box;
  }
  const LH_CSS = `
    .lh-head{text-align:center;margin-bottom:10px}
    .lh-office{font-weight:900;font-size:19px;color:#111}
    .lh-lawyer{font-size:13px;color:#444;margin-top:2px}
    .lh-phone{font-size:12px;color:#777;margin-top:2px}
    .lh-rule{height:3px;background:linear-gradient(90deg,#B08D57,#E8C784,#B08D57);border-radius:3px;margin:10px 0 24px}
    .lh-subject{border:1.5px solid #B08D57;border-radius:8px;padding:10px 16px;margin-bottom:24px;display:flex;gap:8px;align-items:baseline;background:#FBF7EF}
    .lh-subject-label{font-weight:900;font-size:14px;color:#8A6A2E;white-space:nowrap}
    .lh-subject-text{font-size:14px;font-weight:700;color:#222}`;

  // ---------- فتح أدوات المساعدة القانونية مدى الحياة (دفعة واحدة عبر كاشير) ----------
  const TOOLS_PRICE = 70;
  async function toolsUnlocked() {
    try { return !!(await rpc('lawyer_tools_unlocked')); } catch { return false; }
  }
  async function toolsUnlockPay() {
    const pay = await rpc('lawyer_tools_unlock_create');
    const tok = await freshToken();
    const r = await fetch('/api/kashier?action=session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
      body: JSON.stringify({ payment_id: pay.id, return_to: location.pathname + location.search }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || !j.sessionUrl) throw new Error('kashier_session_failed');
    location.href = j.sessionUrl;
  }
  function renderToolsPaywall(el) {
    el.innerHTML = `<div class="tools-pw">
      <div class="tools-pw-badge">🔒</div>
      <h3>افتح كل أدوات المساعدة القانونية</h3>
      <p>دفعة واحدة بس <b>${TOOLS_PRICE} جنيه</b>، وبعدها تستخدم كل الأدوات (صياغة العقود، الدعاوى، الإنذارات، وكل الأدوات التانية) <b>مدى الحياة</b> من غير أي اشتراك شهري.</p>
      <div class="tools-pw-msg" id="toolsPwMsg" role="alert"></div>
      <button type="button" class="soc-btn primary tools-pw-btn" id="toolsPwBtn">💳 ادفع ${TOOLS_PRICE} جنيه وافتح الأدوات</button>
    </div>`;
    const btn = document.getElementById('toolsPwBtn');
    const msg = document.getElementById('toolsPwMsg');
    btn.onclick = async () => {
      btn.disabled = true; msg.textContent = '';
      try { await toolsUnlockPay(); }
      catch (e) {
        msg.textContent = e.message === 'already_unlocked' ? 'الأدوات مفتوحة عندك بالفعل، حدّث الصفحة.' : 'مقدرناش نفتح صفحة الدفع، جرّب تاني.';
        btn.disabled = false;
      }
    };
  }
  const TOOLS_PW_CSS = `
    .tools-pw{max-width:420px;margin:60px auto;text-align:center;padding:32px 24px;border:1.5px solid rgba(176,141,87,.35);border-radius:16px;background:rgba(255,255,255,.03)}
    .tools-pw-badge{font-size:34px;margin-bottom:10px}
    .tools-pw h3{font-weight:900;font-size:19px;margin-bottom:10px}
    .tools-pw p{font-size:14px;line-height:1.9;opacity:.85;margin-bottom:18px}
    .tools-pw-btn{width:100%;padding:13px;font-size:15px}
    .tools-pw-msg{color:#e05;font-size:13px;margin-bottom:10px;min-height:18px}`;

  // ---------- جولة سبوتلايت تجريبية (بعد مسح QR البوستر) ----------
  // كل خطوة بتنوّر عنصر حقيقي في الصفحة وتشرحه، وبعدين تكمل، لحد ما توديه للتسجيل.
  const TOUR_SEQ = [
    { url: '/feed.html', sel: '#today', title: 'شغلك النهارده', text: 'أول ما تدخل بتشوف ملخص سريع لشغلك وإشعاراتك.' },
    { url: '/feed.html', sel: '#composer', title: 'شارك مع زمايلك', text: 'اكتب منشور، اسأل سؤال، أو شارك خبر مع محامين تانيين على المنصة.' },
    { url: '/feed.html', sel: '.office-btn', title: 'مكتبك الخاص', text: 'من هنا بتدخل على قضاياك واستشاراتك ومحفظتك، كله في مكان واحد.' },
    { url: '/tools.html', sel: '#q', title: 'دوّر على أي أداة', text: 'عقد، إنذار، دعوى... اكتب اللي محتاجه ويظهرلك فورًا.' },
    { url: '/tools.html', sel: '#out', title: 'أدوات جاهزة ومجانية', text: 'عشرات الأدوات القانونية الجاهزة، تستخدمها وقت ما تحتاجها.' },
    { url: '/tools/dawawi.html', sel: '#workspaceCenter', title: 'مستند جاهز في ثواني', text: 'تملى البيانات، وهتستلم مستند قانوني كامل التنسيق فورًا.' },
    { url: '/lawyer.html?id=a1640cda-c124-42b7-b90d-823dc07adc30', sel: '#app', title: 'بروفايلك إزاي هيبان للعملاء', text: 'ده شكل بروفايل محامي حقيقي على المنصة، زي اللي هيبقى عندك.' },
  ];
  function logTourEvent(evt, step) {
    try {
      let sid = sessionStorage.getItem('lg_tour_sid');
      if (!sid) { sid = (crypto.randomUUID ? crypto.randomUUID() : (Date.now() + '-' + Math.random().toString(36).slice(2))); sessionStorage.setItem('lg_tour_sid', sid); }
      const src = sessionStorage.getItem('lg_tour_src') || null;
      fetch(SB + '/rest/v1/tour_events', {
        method: 'POST', keepalive: true,
        headers: { apikey: KEY, Authorization: 'Bearer ' + (S ? S.access_token : KEY), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ session_id: sid, event: evt, step: step == null ? null : step, source: src }),
      }).catch(() => {});
    } catch (e) {}
  }
  let tourReflow = null;
  function endTour() {
    try {
      sessionStorage.removeItem('lg_tour_active'); sessionStorage.removeItem('lg_tour_step');
      store.set(null);
      if (tourReflow) { window.removeEventListener('resize', tourReflow); tourReflow = null; }
      ['lgTourHole', 'lgTourTip', 'lgTourStyle'].forEach(id => { const e = document.getElementById(id); if (e) e.remove(); });
    } catch (e) {}
  }
  function initTourBar() {
    try {
      if (sessionStorage.getItem('lg_tour_active') !== '1') return;
      let step = parseInt(sessionStorage.getItem('lg_tour_step') || '0', 10);
      if (!(step >= 0) || step >= TOUR_SEQ.length) step = 0;

      const st = document.createElement('style');
      st.id = 'lgTourStyle';
      st.textContent = `
        #lgTourHole{position:fixed;z-index:99998;border-radius:14px;pointer-events:none;transition:left .25s,top .25s,width .25s,height .25s}
        #lgTourTip{position:fixed;z-index:99999;max-width:300px;background:#0F172A;color:#fff;border-radius:14px;padding:16px 18px;box-shadow:0 18px 40px rgba(0,0,0,.4);font-family:'Cairo',sans-serif;transition:left .25s,top .25s}
        #lgTourTip .lgt-step{font-size:11px;font-weight:800;color:#B8860B;margin-bottom:6px}
        #lgTourTip h4{font-size:15px;font-weight:900;margin:0 0 6px}
        #lgTourTip p{font-size:13px;color:#C9D3E3;line-height:1.7;margin:0 0 14px}
        #lgTourTip .lgt-btns{display:flex;gap:8px;justify-content:space-between}
        #lgTourTip button{font-family:'Cairo',sans-serif;font-weight:800;font-size:12.5px;border:none;border-radius:9px;padding:8px 14px;cursor:pointer}
        #lgTourTip #lgTourSkip{background:transparent;color:#9FB0C9;border:1px solid rgba(255,255,255,.25)}
        #lgTourTip #lgTourBack{background:transparent;color:#9FB0C9;border:1px solid rgba(255,255,255,.25)}
        #lgTourTip #lgTourNext{background:#B8860B;color:#1A1200}`;
      document.head.appendChild(st);

      function waitForRect(sel, cb, tries) {
        tries = tries == null ? 30 : tries;
        const el = sel ? document.querySelector(sel) : null;
        if (el && el.offsetParent !== null) {
          try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
          setTimeout(() => cb(el), 320);
          return;
        }
        if (tries <= 0) { cb(el || null); return; }
        setTimeout(() => waitForRect(sel, cb, tries - 1), 150);
      }
      function place(el, hole, tip) {
        const vw = window.innerWidth, vh = window.innerHeight;
        const tw = tip.offsetWidth, th = tip.offsetHeight;
        if (el && el.getBoundingClientRect().width === 0 && el.getBoundingClientRect().height === 0) el = null;
        if (!el) {
          hole.style.boxShadow = '0 0 0 9999px rgba(10,14,24,.78)';
          hole.style.left = '-9999px'; hole.style.top = '-9999px'; hole.style.width = '0'; hole.style.height = '0';
          tip.style.top = ((vh - th) / 2) + 'px'; tip.style.left = ((vw - tw) / 2) + 'px';
          return;
        }
        const r = el.getBoundingClientRect();
        hole.style.left = (r.left - 8) + 'px'; hole.style.top = (r.top - 8) + 'px';
        hole.style.width = (r.width + 16) + 'px'; hole.style.height = (r.height + 16) + 'px';
        hole.style.boxShadow = '0 0 0 9999px rgba(10,14,24,.78), 0 0 0 3px #B8860B, 0 0 24px 4px rgba(184,134,11,.55)';
        const GAP = 16, MARGIN = 10;
        const roomRight = vw - r.right - GAP, roomLeft = r.left - GAP;
        const roomBelow = vh - r.bottom - GAP, roomAbove = r.top - GAP;
        let top, left;
        if (roomRight >= tw + MARGIN) {
          left = r.right + GAP;
          top = Math.min(Math.max(r.top + r.height / 2 - th / 2, MARGIN), vh - th - MARGIN);
        } else if (roomLeft >= tw + MARGIN) {
          left = r.left - GAP - tw;
          top = Math.min(Math.max(r.top + r.height / 2 - th / 2, MARGIN), vh - th - MARGIN);
        } else if (roomBelow >= th + MARGIN) {
          top = r.bottom + GAP;
          left = Math.min(Math.max(r.left + r.width / 2 - tw / 2, MARGIN), vw - tw - MARGIN);
        } else if (roomAbove >= th + MARGIN) {
          top = r.top - GAP - th;
          left = Math.min(Math.max(r.left + r.width / 2 - tw / 2, MARGIN), vw - tw - MARGIN);
        } else {
          // العنصر المنور كبير جدًا (بياخد مساحة الشاشة كلها تقريبًا): حطّ الصندوق في أبعد ركن عنه
          const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          left = cx < vw / 2 ? vw - tw - MARGIN : MARGIN;
          top = cy < vh / 2 ? vh - th - MARGIN : MARGIN;
        }
        tip.style.top = top + 'px'; tip.style.left = left + 'px';
      }
      function render(idx) {
        const s = TOUR_SEQ[idx];
        const last = idx + 1 >= TOUR_SEQ.length;
        let hole = document.getElementById('lgTourHole');
        let tip = document.getElementById('lgTourTip');
        if (!hole) { hole = document.createElement('div'); hole.id = 'lgTourHole'; document.body.appendChild(hole); }
        if (!tip) { tip = document.createElement('div'); tip.id = 'lgTourTip'; document.body.appendChild(tip); }
        tip.innerHTML = `<div class="lgt-step">${idx + 1} / ${TOUR_SEQ.length}</div><h4>${esc(s.title)}</h4><p>${esc(s.text)}</p>
          <div class="lgt-btns">${idx > 0 ? '<button type="button" id="lgTourBack">رجوع</button>' : ''}<button type="button" id="lgTourSkip">تخطّي وسجّل</button><button type="button" id="lgTourNext">${last ? 'سجّل حسابك الآن' : 'التالي'}</button></div>`;
        document.getElementById('lgTourSkip').onclick = () => { logTourEvent('skip', idx); endTour(); location.href = '/register.html'; };
        document.getElementById('lgTourNext').onclick = () => goTo(idx + 1);
        const backBtn = document.getElementById('lgTourBack');
        if (backBtn) backBtn.onclick = () => goTo(idx - 1);
        waitForRect(s.sel, el => place(el, hole, tip));
        if (tourReflow) window.removeEventListener('resize', tourReflow);
        tourReflow = () => { const el = s.sel && document.querySelector(s.sel); place(el, hole, tip); };
        window.addEventListener('resize', tourReflow);
        logTourEvent('step', idx);
      }
      function goTo(idx) {
        if (idx >= TOUR_SEQ.length) { logTourEvent('complete', TOUR_SEQ.length); endTour(); location.href = '/register.html'; return; }
        if (idx < 0) idx = 0;
        sessionStorage.setItem('lg_tour_step', String(idx));
        const s = TOUR_SEQ[idx];
        const stepPath = s.url.split('?')[0];
        if (location.pathname !== stepPath) { location.href = s.url; return; }
        render(idx);
      }
      if (document.body) render(step); else document.addEventListener('DOMContentLoaded', () => render(step));
    } catch (e) {}
  }
  initTourBar();

  // ───────── Legano AI — مساعد المنصة العائم ─────────
  function initAiWidget() {
    try {
      if (!me()) return;
      if (document.getElementById('lgAiFab')) return;

      const style = document.createElement('style');
      style.id = 'lgAiStyle';
      style.textContent = `
        #lgAiFab{position:fixed;left:18px;bottom:20px;z-index:9000;width:58px;height:58px;border-radius:50%;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:26px;background:linear-gradient(135deg,#14233C,#8A6A1F);box-shadow:0 10px 28px rgba(20,35,60,.35);color:#fff;transition:transform .2s;}
        #lgAiFab:active{transform:scale(.92);}
        #lgAiFab .lg-ai-ring{position:absolute;inset:-6px;border-radius:50%;border:2px solid rgba(138,106,31,.55);animation:lgAiPulse 2.2s ease-out infinite;}
        @keyframes lgAiPulse{0%{transform:scale(.85);opacity:.9;}70%{transform:scale(1.35);opacity:0;}100%{opacity:0;}}
        @media (prefers-reduced-motion: reduce){#lgAiFab .lg-ai-ring{animation:none;}}
        body.has-tabbar #lgAiFab{bottom:86px;}
        #lgAiPanel{position:fixed;left:18px;bottom:88px;z-index:9001;width:min(360px,calc(100vw - 36px));height:min(520px,calc(100vh - 140px));background:#fff;border-radius:18px;box-shadow:0 24px 60px rgba(15,23,42,.28);display:flex;flex-direction:column;overflow:hidden;opacity:0;transform:translateY(16px) scale(.97);pointer-events:none;transition:opacity .22s,transform .22s;font-family:'Cairo',sans-serif;direction:rtl;}
        body.has-tabbar #lgAiPanel{bottom:154px;}
        #lgAiPanel.open{opacity:1;transform:translateY(0) scale(1);pointer-events:auto;}
        #lgAiPanel .lg-ai-head{background:linear-gradient(135deg,#14233C,#8A6A1F);color:#fff;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;}
        #lgAiPanel .lg-ai-head b{font-size:14.5px;}
        #lgAiPanel .lg-ai-head small{display:block;font-size:11px;opacity:.85;font-weight:600;}
        #lgAiPanel .lg-ai-close{background:rgba(255,255,255,.18);border:none;color:#fff;width:26px;height:26px;border-radius:50%;cursor:pointer;font-size:14px;line-height:1;}
        #lgAiPanel .lg-ai-warn{background:#FFF8E6;color:#7A5200;font-size:11px;line-height:1.7;padding:8px 14px;border-bottom:1px solid #F1D48A;}
        #lgAiPanel .lg-ai-log{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;background:#F8FAFB;}
        #lgAiPanel .lg-ai-msg{max-width:85%;padding:9px 13px;border-radius:13px;font-size:13px;line-height:1.8;white-space:pre-wrap;}
        #lgAiPanel .lg-ai-msg.user{align-self:flex-end;background:#14233C;color:#fff;border-bottom-left-radius:3px;}
        #lgAiPanel .lg-ai-msg.assistant{align-self:flex-start;background:#fff;border:1px solid #E2E8F0;border-bottom-right-radius:3px;}
        #lgAiPanel .lg-ai-dots{align-self:flex-start;display:flex;gap:4px;padding:10px 14px;background:#fff;border:1px solid #E2E8F0;border-radius:13px;}
        #lgAiPanel .lg-ai-dots span{width:6px;height:6px;border-radius:50%;background:#94A3B8;animation:lgAiDot 1.1s infinite;}
        #lgAiPanel .lg-ai-dots span:nth-child(2){animation-delay:.15s;}
        #lgAiPanel .lg-ai-dots span:nth-child(3){animation-delay:.3s;}
        @keyframes lgAiDot{0%,60%,100%{opacity:.3;transform:translateY(0);}30%{opacity:1;transform:translateY(-3px);}}
        #lgAiPanel .lg-ai-row{display:flex;gap:8px;padding:10px;border-top:1px solid #E2E8F0;background:#fff;}
        #lgAiPanel .lg-ai-row textarea{flex:1;resize:none;height:40px;border:1px solid #E2E8F0;border-radius:10px;padding:9px 12px;font-family:'Cairo',sans-serif;font-size:13px;direction:rtl;}
        #lgAiPanel .lg-ai-row button{background:linear-gradient(135deg,#14233C,#8A6A1F);color:#fff;border:none;border-radius:10px;padding:0 16px;font-weight:800;font-size:13px;cursor:pointer;font-family:'Cairo',sans-serif;}
        #lgAiPanel .lg-ai-row button:disabled{opacity:.6;}
      `;
      document.head.appendChild(style);

      const fab = document.createElement('button');
      fab.id = 'lgAiFab'; fab.type = 'button'; fab.setAttribute('aria-label', 'Legano AI');
      fab.innerHTML = '<span class="lg-ai-ring" aria-hidden="true"></span><span aria-hidden="true">✨</span>';
      document.body.appendChild(fab);

      const panel = document.createElement('div');
      panel.id = 'lgAiPanel';
      panel.innerHTML = `
        <div class="lg-ai-head"><div><b>✨ Legano AI</b><small>مساعدك القانوني الذكي</small></div><button type="button" class="lg-ai-close" aria-label="قفل">✕</button></div>
        <div class="lg-ai-warn">بيساعدك في أي استفسار قانوني عام أو استخدام أدوات المنصة — مش بديل عن تقييمك القانوني الكامل. لتحليل قضية بعينها، استخدم "مساعد القضية" جوه ملفها.</div>
        <div class="lg-ai-log" id="lgAiLog"></div>
        <div class="lg-ai-row"><textarea id="lgAiInput" placeholder="اسأل Legano AI..."></textarea><button type="button" id="lgAiSend">ابعت</button></div>`;
      document.body.appendChild(panel);

      const log = panel.querySelector('#lgAiLog');
      const input = panel.querySelector('#lgAiInput');
      const sendBtn = panel.querySelector('#lgAiSend');
      let history = [];
      try { history = JSON.parse(sessionStorage.getItem('lg_ai_chat') || '[]'); } catch (e) { history = []; }
      function renderMsg(role, text) {
        const d = document.createElement('div');
        d.className = 'lg-ai-msg ' + role;
        d.textContent = text;
        log.appendChild(d);
        log.scrollTop = log.scrollHeight;
        return d;
      }
      history.forEach(h => renderMsg(h.role === 'assistant' ? 'assistant' : 'user', h.text));

      function openPanel() { panel.classList.add('open'); setTimeout(() => input.focus(), 150); }
      function closePanel() { panel.classList.remove('open'); }
      fab.addEventListener('click', () => { panel.classList.contains('open') ? closePanel() : openPanel(); });
      panel.querySelector('.lg-ai-close').addEventListener('click', closePanel);

      async function send() {
        const q = input.value.trim();
        if (!q) return;
        input.value = '';
        renderMsg('user', q);
        const dots = document.createElement('div');
        dots.className = 'lg-ai-dots';
        dots.innerHTML = '<span></span><span></span><span></span>';
        log.appendChild(dots); log.scrollTop = log.scrollHeight;
        sendBtn.disabled = true;
        try {
          const tok = await freshToken();
          const r = await fetch('/api/ai?action=general_qa', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
            body: JSON.stringify({ question: q, history }),
          });
          const j = await r.json().catch(() => null);
          dots.remove();
          if (!r.ok || !j || !j.answer) {
            const msg = (j && j.error === 'ai_busy') ? 'المساعد مزنوق شوية (ضغط عالي)، جرّب تاني بعد شوية.' : 'حصل خطأ، حاول تاني.';
            renderMsg('assistant', msg);
            return;
          }
          renderMsg('assistant', j.answer);
          history.push({ role: 'user', text: q }, { role: 'assistant', text: j.answer });
          history = history.slice(-10);
          try { sessionStorage.setItem('lg_ai_chat', JSON.stringify(history)); } catch (e) {}
        } catch (e) {
          dots.remove();
          renderMsg('assistant', 'حصل خطأ في الاتصال، حاول تاني.');
        } finally {
          sendBtn.disabled = false;
        }
      }
      sendBtn.addEventListener('click', send);
      input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
    } catch (e) {}
  }
  if (document.body) initAiWidget(); else document.addEventListener('DOMContentLoaded', initAiWidget);

  window.Social = {
    Consult, DM,
    listMarket, listMyReferrals, listTaken, createReferral, setReferralStatus, deleteReferral, makeOffer, withdrawOffer, acceptOffer, referralContact, referralStats, reviewPeer, myPeerReviews, peerChip, lawyersInfo, STAGES, todayISO, nextHearing, listCases, createCase, updateCase, deleteCase, addCaseUpdate, deleteCaseUpdate, caseLink, getCaseByToken, rateCase,
    setJoinMode, requestJoin, cancelRequest, myRequests, listRequests, reviewRequest, addGroupMember, removeGroupMember, searchLawyers, listGroups, myGroups, getGroup, createGroup, joinGroup, leaveGroup, deleteGroup, groupMembers,
    me, meMeta, call, esc, badge, badges, avatar, ago, num, stars, toast, needLogin, friendly, TOPICS, AUDIENCES, REACTIONS, topicLabel, audLabel,
    listPosts, mount, mountComposer, mountNav, mountProfilePosts, profileSocial, follow, unfollow,
    unreadCount, listNotifications, markAllRead, nameHTML, ratingStatus, rate, deviceId, photoUrl, authors,
    getLetterhead, setLetterhead, editLetterhead, letterheadHTML, LH_CSS,
    rpc, token: freshToken, toolsUnlocked, toolsUnlockPay, renderToolsPaywall, TOOLS_PW_CSS,
  };
})();
