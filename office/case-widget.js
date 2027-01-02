// case-widget.js — v2
// ══════════════════════════════════════════════════════════════════════════
// نفس الواجهة البرمجية (API) بالظبط اللي كانت مبنية فوق fs-shim/office_docs،
// لكن دلوقتي بتتكلم مباشرة مع السكيما الجديدة الحقيقية في Postgres:
//   office_firms          — مكتب واحد لكل محامي (هيتبقى فيه أكتر من محامي لاحقًا)
//   office_matters        — "القضايا"، بنفس شكل بيانات Firestore القديم بالظبط
//                            جوه عمود data jsonb (zero-risk field migration)
//   office_matter_items   — كل الـ subcollections القديمة (stages/hearings/
//                            payments/documents/analyses/evidence/portalRequests/
//                            messages/expenses/bailiffPapers وأي حاجة تانية)
//                            كصفوف مرتبطة بـ matter_id حقيقي (FK + cascade delete)
//   office_staff / office_tasks / office_salary_payments / office_leads
//
// الصفحات اللي بتستخدم الملف ده (case-file.html, staff.html, staff-portal.html,
// case-status.html, dashboard.html) محتاجتش تتغيّر خالص — العقد البرمجي واحد.
// ══════════════════════════════════════════════════════════════════════════

const S = () => window.Social;
const call = (path, o) => S().call(path, o);
const isPublic = () => !!window.__OFFICE_PUBLIC;

// ═══ ثوابت (زي ما هي بالظبط) ═══
const CASE_TYPES = ['مدني', 'جنائي', 'تجاري', 'أحوال شخصية', 'عمالي', 'إداري', 'أخرى'];
const CASE_STATUSES = ['نشطة', 'معلّقة', 'مغلقة'];
const DEADLINE_SOON_DAYS = 3;

const LEAD_CATEGORIES = [
  { key: 'rent',      label: 'إيجارات وعقارات',   emoji: '🏠' },
  { key: 'labor',     label: 'عمالي',              emoji: '💼' },
  { key: 'criminal',  label: 'جنائي',              emoji: '⚖️' },
  { key: 'family',    label: 'أحوال شخصية',        emoji: '👪' },
  { key: 'contracts', label: 'عقود وتحكيم',        emoji: '📄' },
  { key: 'commercial',label: 'تجاري وشركات',       emoji: '🏢' },
  { key: 'other',     label: 'حاجة تانية',         emoji: '❓' },
];

const EGYPT_GOVERNORATES = [
  'القاهرة', 'الجيزة', 'الإسكندرية', 'القليوبية', 'الشرقية', 'الدقهلية', 'الغربية',
  'المنوفية', 'البحيرة', 'كفر الشيخ', 'دمياط', 'بورسعيد', 'الإسماعيلية', 'السويس',
  'شمال سيناء', 'جنوب سيناء', 'الفيوم', 'بني سويف', 'المنيا', 'أسيوط', 'سوهاج',
  'قنا', 'الأقصر', 'أسوان', 'البحر الأحمر', 'الوادي الجديد', 'مطروح',
];

const STAFF_ROLES = [
  { key: 'partner',          label: 'محامي شريك',            emoji: '🤝', tabs: ['كل القضايا', 'التقارير المالية', 'إدارة الموظفين', 'الجلسات القادمة', 'المواعيد القانونية', 'المرتب'] },
  { key: 'lawyer',           label: 'محامي',                  emoji: '⚖️', tabs: ['قضاياي', 'الجلسات القادمة', 'المستندات', 'بوابة العميل', 'مهامي اليوم', 'المرتب'] },
  { key: 'trainee',          label: 'محامي تحت التمرين',       emoji: '🎓', tabs: ['مهامي اليوم', 'الجلسات اللي هحضرها', 'تجهيز المستندات', 'مشاويري بالمحاكم', 'المرتب'] },
  { key: 'secretary',        label: 'سكرتير / سكرتيرة المكتب', emoji: '🗂️', tabs: ['جدول المواعيد', 'رسائل العملاء', 'تنبيهات المواعيد', 'بيانات العملاء', 'المرتب'] },
  { key: 'accountant',       label: 'محاسب المكتب',           emoji: '💰', tabs: ['الأتعاب والدفعات', 'المصروفات', 'الفواتير', 'المرتب'] },
  { key: 'office_manager',   label: 'مدير المكتب',            emoji: '🧭', tabs: ['نظرة عامة على القضايا', 'إدارة الموظفين', 'التقارير', 'المرتب'] },
  { key: 'court_clerk',      label: 'مندوب محاكم',            emoji: '🏛️', tabs: ['مشاويري اليوم', 'مواعيد التسليم والاستلام', 'الجلسات القريبة', 'المرتب'] },
  { key: 'legal_researcher', label: 'باحث قانوني',            emoji: '🔍', tabs: ['التحليل والدفوع', 'المرفقات والأدلة', 'مهامي اليوم', 'المرتب'] },
  { key: 'client_relations', label: 'مسؤول علاقات العملاء',   emoji: '💬', tabs: ['بوابة العميل', 'طلبات جديدة', 'رسائل العملاء', 'المرتب'] },
  { key: 'reviewer',         label: 'مراجع مستندات',          emoji: '📝', tabs: ['مستندات للمراجعة', 'مهامي اليوم', 'المرتب'] },
];
function getRoleDef(roleKey) { return STAFF_ROLES.find(r => r.key === roleKey) || null; }

const DECISION_STAGE_TITLE = 'قرار النيابة: حفظ التحقيق أم الإحالة إلى المحكمة؟';
const STAGE_TEMPLATES = {
  'مدني': [
    'فحص المستندات والوقائع وتحديد سند الدعوى',
    'تحرير وتقديم صحيفة الدعوى وقيدها بالمحكمة المختصة',
    'سداد الرسوم القضائية وإعلان الخصم بالصحيفة',
    'الجلسة الأولى ومتابعة الحضور والغياب',
    'تبادل المذكرات والمستندات بين الخصوم',
    'ندب خبير (إن لزم) ومتابعة تقرير الخبرة',
    'سماع الشهود (إن وجد)',
    'المرافعة الختامية وحجز القضية للحكم',
    'صدور الحكم',
    'التنفيذ الجبري أو الطعن بالاستئناف خلال المواعيد القانونية',
  ],
  'جنائي': [
    'تحرير المحضر بمعرفة الشرطة أو تقديم البلاغ للنيابة مباشرة',
    'عرض المحضر على النيابة العامة والتحقيق (استجواب، سماع شهود، معاينة)',
    DECISION_STAGE_TITLE,
  ],
  'تجاري': [
    'فحص العقد والمستندات التجارية وتحديد سند المطالبة',
    'توجيه إنذار رسمي على يد محضر (إجراء غالبًا لازم قبل رفع الدعوى التجارية)',
    'تحرير وتقديم صحيفة الدعوى التجارية وقيدها',
    'إعلان الخصم ومتابعة الجلسة الأولى',
    'ندب خبير حسابي/فني (شائع جدًا في المنازعات التجارية)',
    'تبادل المذكرات والمرافعة',
    'صدور الحكم',
    'التنفيذ أو الطعن بالاستئناف',
  ],
  'أحوال شخصية': [
    'فحص وثائق الحالة (عقد الزواج، قسائم الطلاق، مستندات النسب أو النفقة)',
    'التوجه للجنة تسوية المنازعات الأسرية (إجراء إلزامي قبل رفع أغلب دعاوى الأسرة)',
    'محضر عدم التسوية (لو فشلت المحاولة) وتقديم الدعوى لمحكمة الأسرة',
    'الجلسة الأولى ومتابعة الإعلانات',
    'التحقيق ومحاضر الجلسات (سماع شهود، مأمورية إن لزم)',
    'صدور الحكم',
    'الطعن أمام محكمة استئناف الأسرة (إن لزم)',
  ],
  'عمالي': [
    'فحص عقد العمل والمستندات (تأمينات، مفردات مرتب، إنذارات)',
    'التقدم بشكوى لمكتب العمل المختص ومحاولة التسوية الودية',
    'محضر عدم التسوية (لو فشلت التسوية الودية) خلال المدة القانونية',
    'تقديم الدعوى العمالية للمحكمة العمالية المختصة',
    'الجلسة الأولى ومتابعة الحضور',
    'تبادل المذكرات والمرافعة',
    'صدور الحكم',
  ],
  'إداري': [
    'فحص القرار الإداري المطعون فيه وتاريخ العلم اليقيني به',
    'التظلم الإداري (اختياري، وبيوقف ميعاد الطعن القضائي مؤقتًا)',
    'تقديم دعوى الإلغاء أو التعويض أمام مجلس الدولة خلال المواعيد القانونية',
    'عرض الدعوى على هيئة مفوضي الدولة وإعداد التقرير',
    'الجلسة أمام المحكمة الإدارية المختصة',
    'صدور الحكم',
    'الطعن بالنقض أمام المحكمة الإدارية العليا (إن لزم)',
  ],
  'أخرى': ['فحص الموقف القانوني وتحديد الجهة المختصة', 'تحديد الإجراء المناسب واتخاذه', 'المتابعة حتى الحل'],
};
const BRANCH_TEMPLATES = {
  referral: [
    'الإحالة إلى المحكمة المختصة وقيد الجنحة/الجناية',
    'الجلسة الأولى ومتابعة الحضور',
    'تقديم مذكرة الدفاع والدفوع',
    'سماع الشهود والمرافعة',
    'صدور الحكم',
    'الطعن بالاستئناف خلال المواعيد القانونية (إن لزم)',
  ],
  dismissal: [
    'كتابة وتقديم التظلم من قرار الحفظ لرئاسة النيابة المختصة',
    'متابعة الرد على التظلم',
    'تحريك الدعوى الجنائية بطريق الادعاء المباشر (لو استمر الحفظ ورأى المحامي أن الأدلة كافية)',
  ],
};
function getStageTemplate(caseType) { return STAGE_TEMPLATES[caseType] || STAGE_TEMPLATES['أخرى']; }

// ═══ أدوات مساعدة عامة (زي ما هي) ═══
function escapeHTML(str) {
  if (str === undefined || str === null) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}
function ensureToastEl() {
  let t = document.getElementById('cwToast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'cwToast';
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#1A1A2E;color:#fff;padding:12px 22px;border-radius:10px;font-size:13px;font-weight:700;font-family:Cairo,sans-serif;z-index:99999;opacity:0;pointer-events:none;transition:opacity .25s, transform .25s;white-space:nowrap;max-width:90vw;text-align:center;';
    document.body.appendChild(t);
  }
  return t;
}
function toast(msg) {
  const t = ensureToastEl();
  t.textContent = msg; t.style.opacity = '1'; t.style.transform = 'translateX(-50%) translateY(-6px)';
  clearTimeout(window._cwToastTimer);
  window._cwToastTimer = setTimeout(() => { t.style.opacity = '0'; t.style.transform = 'translateX(-50%) translateY(0)'; }, 2600);
}
function toMillis(v) {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  return v;
}
function computeDeadlineInfo(stage) {
  if (!stage || !stage.deadlineDays || !stage.startedAt) return null;
  const start = toMillis(stage.startedAt);
  const dueDate = start + stage.deadlineDays * 86400000;
  const now = Date.now();
  const daysLeft = Math.ceil((dueDate - now) / 86400000);
  let status = 'ok';
  if (now > dueDate) status = 'overdue';
  else if (daysLeft <= DEADLINE_SOON_DAYS) status = 'soon';
  return { dueDate, daysLeft, status };
}

// ═══ تحويل صف Postgres لنفس شكل مستند Firestore القديم ═══
function rowToObj(r) {
  const d = r.data || {};
  return {
    ...d,
    id: r.id,
    createdAt: r.created_at ? +new Date(r.created_at) : (d.createdAt || 0),
    updatedAt: r.updated_at ? +new Date(r.updated_at) : d.updatedAt,
  };
}

// ═══ المكتب (firm) — كيان واحد لكل محامي، هيتربط بيه أكتر من حساب لاحقًا ═══
let _firmIdCache = null;
async function ensureFirm() {
  if (_firmIdCache) return _firmIdCache;
  let rows = await call('/rest/v1/office_firms?select=id&limit=1');
  if (!rows.length) {
    rows = await call('/rest/v1/office_firms', { method: 'POST', json: { owner_lawyer_id: S().me() }, headers: { Prefer: 'return=representation' } });
  }
  _firmIdCache = rows[0].id;
  return _firmIdCache;
}

// ═══ CASES (matters) ═══

async function listCases(_ownerEmail) {
  try {
    const rows = await call('/rest/v1/office_matters?select=id,data,created_at,updated_at&order=updated_at.desc');
    return rows.map(rowToObj);
  } catch (e) {
    console.error('CaseWidget.listCases error', e);
    toast('تعذّر تحميل القضايا');
    return [];
  }
}

const pubCache = {};
async function pub(caseId) {
  if (!pubCache[caseId]) pubCache[caseId] = call('/rest/v1/rpc/office_public_case_v2', { method: 'POST', json: { p_case: caseId } });
  return pubCache[caseId];
}

async function getCase(caseId) {
  if (isPublic()) {
    try { const r = await pub(caseId); return r ? { id: caseId, ...r.case } : null; } catch (e) { return null; }
  }
  try {
    const rows = await call(`/rest/v1/office_matters?id=eq.${caseId}&select=id,data,created_at,updated_at`);
    return rows.length ? rowToObj(rows[0]) : null;
  } catch (e) {
    console.error('CaseWidget.getCase error', e);
    return null;
  }
}

async function createCase({ title, caseType, clientName, opponentName, courtName, caseNumber, policeStation, status, tags }) {
  const firmId = await ensureFirm();
  const now = Date.now();
  const data = {
    title: (title || 'قضية بدون عنوان').trim(),
    caseType: caseType || CASE_TYPES[0],
    status: status || 'نشطة',
    clientName: clientName || '', opponentName: opponentName || '', courtName: courtName || '',
    caseNumber: caseNumber || '', policeStation: policeStation || '',
    tags: tags || [], quickNotes: '', feeAgreed: 0, paymentsTotal: 0, nextHearingDate: '',
    createdAt: now, updatedAt: now,
  };
  const rows = await call('/rest/v1/office_matters', { method: 'POST', json: { firm_id: firmId, data }, headers: { Prefer: 'return=representation' } });
  toast('تم إنشاء القضية ✓');
  const created = rowToObj(rows[0]);
  logTimelineEvent(created.id, 'create', 'اتفتح ملف القضية');
  return created;
}

async function updateCase(caseId, fields) {
  try {
    const cur = await call(`/rest/v1/office_matters?id=eq.${caseId}&select=data`);
    if (!cur.length) return false;
    const merged = { ...cur[0].data, ...fields, updatedAt: Date.now() };
    await call(`/rest/v1/office_matters?id=eq.${caseId}`, { method: 'PATCH', json: { data: merged }, headers: { Prefer: 'return=minimal' } });
    return true;
  } catch (e) {
    console.error('CaseWidget.updateCase error', e);
    toast('حصل خطأ أثناء الحفظ');
    return false;
  }
}

async function setCasePinned(caseId, pinned) {
  try {
    const cur = await call(`/rest/v1/office_matters?id=eq.${caseId}&select=data`);
    if (!cur.length) return false;
    const merged = { ...cur[0].data, pinned: !!pinned };
    await call(`/rest/v1/office_matters?id=eq.${caseId}`, { method: 'PATCH', json: { data: merged }, headers: { Prefer: 'return=minimal' } });
    return true;
  } catch (e) {
    console.error('CaseWidget.setCasePinned error', e);
    toast('حصل خطأ أثناء التثبيت');
    return false;
  }
}

async function deleteCaseFully(caseId) {
  try {
    await call(`/rest/v1/office_matters?id=eq.${caseId}`, { method: 'DELETE' }); // cascade deletes all matter_items
    toast('تم حذف القضية ✓');
    return true;
  } catch (e) {
    console.error('CaseWidget.deleteCaseFully error', e);
    toast('حصل خطأ أثناء حذف القضية');
    return false;
  }
}

// ═══ SUBCOLLECTIONS (matter items) ═══

// ═══ السجل الزمني (Timeline) ═══

function logTimelineEvent(caseId, kind, text) {
  // fire-and-forget — ميهمناش لو فشل، مش جزء من العملية الأساسية
  addSubDoc(caseId, 'timeline', { kind, text, at: Date.now() }).catch(() => {});
}

async function listTimeline(caseId) {
  const rows = await listSub(caseId, 'timeline');
  return rows.sort((a, b) => toMillis(b.createdAt || b.at) - toMillis(a.createdAt || a.at));
}

// ═══ فريق العمل المعيّن على القضية ═══

async function assignStaffToCase(caseId, staffIds) {
  await updateCase(caseId, { assignedStaff: Array.isArray(staffIds) ? staffIds : [] });
  logTimelineEvent(caseId, 'team', 'اتغيّر فريق العمل المعيّن على القضية');
  return true;
}

async function getCaseStaff(caseId) {
  const c = await getCase(caseId);
  const ids = (c && c.assignedStaff) || [];
  if (!ids.length) return [];
  const all = await listStaff();
  return all.filter(s => ids.includes(s.id));
}

async function touchMatter(caseId) {
  try {
    const cur = await call(`/rest/v1/office_matters?id=eq.${caseId}&select=data`);
    if (!cur.length) return;
    await call(`/rest/v1/office_matters?id=eq.${caseId}`, { method: 'PATCH', json: { data: { ...cur[0].data, updatedAt: Date.now() } }, headers: { Prefer: 'return=minimal' } });
  } catch (e) {}
}

async function listSub(caseId, subName) {
  if (isPublic()) {
    try { const r = await pub(caseId); return (r && r.subs && r.subs[subName]) || []; } catch (e) { return []; }
  }
  try {
    const rows = await call(`/rest/v1/office_matter_items?select=id,data,created_at&matter_id=eq.${caseId}&coll=eq.${encodeURIComponent(subName)}&order=created_at.desc`);
    return rows.map(rowToObj);
  } catch (e) {
    console.error('CaseWidget.listSub error', e);
    return [];
  }
}

const TIMELINE_LOGGED_COLLS = { stages: 'مرحلة', payments: 'دفعة', hearings: 'جلسة', documents: 'مستند', evidence: 'دليل' };

async function addSubDoc(caseId, subName, data) {
  const payload = { ...data, createdAt: Date.now() };
  const rows = await call('/rest/v1/office_matter_items', { method: 'POST', json: { matter_id: caseId, coll: subName, data: payload }, headers: { Prefer: 'return=representation' } });
  touchMatter(caseId).catch(() => {});
  if (TIMELINE_LOGGED_COLLS[subName]) {
    logTimelineEvent(caseId, subName, `إضافة ${TIMELINE_LOGGED_COLLS[subName]}${data.title ? ': ' + data.title : ''}`);
  }
  return rowToObj(rows[0]);
}

async function updateSubDoc(caseId, subName, docId, fields) {
  try {
    const cur = await call(`/rest/v1/office_matter_items?id=eq.${docId}&select=data`);
    if (!cur.length) return false;
    const merged = { ...cur[0].data, ...fields };
    await call(`/rest/v1/office_matter_items?id=eq.${docId}`, { method: 'PATCH', json: { data: merged, updated_at: new Date().toISOString() }, headers: { Prefer: 'return=minimal' } });
    if (subName === 'stages' && fields.status) {
      logTimelineEvent(caseId, 'stage_status', `تحديث حالة مرحلة "${merged.title || ''}" إلى ${fields.status}`);
    }
    return true;
  } catch (e) {
    console.error('CaseWidget.updateSubDoc error', e);
    return false;
  }
}

async function deleteSubDoc(caseId, subName, docId) {
  try {
    await call(`/rest/v1/office_matter_items?id=eq.${docId}`, { method: 'DELETE' });
    return true;
  } catch (e) {
    console.error('CaseWidget.deleteSubDoc error', e);
    return false;
  }
}

// ═══ خطة المراحل (workflow) ═══

async function seedStagesFromTemplate(caseId, caseType) {
  const titles = getStageTemplate(caseType);
  const now = Date.now();
  const created = [];
  for (let i = 0; i < titles.length; i++) {
    const row = await addSubDoc(caseId, 'stages', {
      title: titles[i], order: i, status: i === 0 ? 'جارية' : 'لسه',
      isAuto: false, note: '', isDecision: titles[i] === DECISION_STAGE_TITLE,
      deadlineDays: null, startedAt: i === 0 ? now : null,
    });
    created.push(row);
  }
  return created;
}

async function advanceAfterStage(caseId, finishedOrder) {
  const stages = await listSub(caseId, 'stages');
  stages.sort((a, b) => a.order - b.order);
  const next = stages.find(s => s.order > finishedOrder && s.status === 'لسه');
  if (next) await updateSubDoc(caseId, 'stages', next.id, { status: 'جارية', startedAt: Date.now() });
}

async function branchStagesAfterDecision(caseId, decisionOrder, branchKey) {
  const titles = BRANCH_TEMPLATES[branchKey] || [];
  const existing = await listSub(caseId, 'stages');
  const stale = existing.filter(s => s.order > decisionOrder);
  for (const s of stale) await deleteSubDoc(caseId, 'stages', s.id);
  const now = Date.now();
  const created = [];
  for (let i = 0; i < titles.length; i++) {
    const row = await addSubDoc(caseId, 'stages', {
      title: titles[i], order: decisionOrder + i + 1, status: i === 0 ? 'جارية' : 'لسه',
      isAuto: false, note: '', branch: branchKey, deadlineDays: null, startedAt: i === 0 ? now : null,
    });
    created.push(row);
  }
  return created;
}

// ═══ لوحة التحكم (Dashboard) ═══
async function getDashboardSummary(_ownerEmail) {
  const cases = await listCases();
  const openCases = cases.filter(c => c.status !== 'مغلقة');

  const deadlines = openCases
    .filter(c => c.deadlineStatus === 'overdue' || c.deadlineStatus === 'soon')
    .map(c => ({ caseId: c.id, caseTitle: c.title, stageTitle: c.deadlineStageTitle || c.currentStageTitle || '', dueDate: c.deadlineDate || null, status: c.deadlineStatus }))
    .sort((a, b) => (a.status === b.status ? (a.dueDate || 0) - (b.dueDate || 0) : (a.status === 'overdue' ? -1 : 1)));

  const now = Date.now();
  const upcomingHearings = openCases
    .filter(c => c.nextHearingDate && new Date(c.nextHearingDate).getTime() >= now - 86400000)
    .map(c => ({ caseId: c.id, caseTitle: c.title, date: c.nextHearingDate }))
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  const recentlyUpdated = [...cases].sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt)).slice(0, 8);

  return {
    totalActive: cases.filter(c => c.status === 'نشطة').length,
    totalPending: cases.filter(c => c.status === 'معلّقة').length,
    deadlines, upcomingHearings, recentlyUpdated,
  };
}

// ═══ اختصارات الأدوات الأربعة ═══
function saveDocumentToCase(caseId, { sourceTool, templateName, content }) {
  return addSubDoc(caseId, 'documents', { sourceTool: sourceTool || '', templateName: templateName || '', content: content || '' });
}
function saveAnalysisToCase(caseId, analysisData) {
  return addSubDoc(caseId, 'analyses', { ...analysisData, selectedDefenses: analysisData.selectedDefenses || [] });
}
function saveEvidenceToCase(caseId, { kind, name, mimeType, data, notes, gapAnalysis }) {
  return addSubDoc(caseId, 'evidence', { kind: kind || 'أخرى', name: name || '', mimeType: mimeType || '', data: data || '', notes: notes || '', gapAnalysis: gapAnalysis || null });
}

// ═══ بوابة العميل (Client Portal) ═══
function requestDocumentFromClient(caseId, { title, note }) {
  return addSubDoc(caseId, 'portalRequests', { title: (title || '').trim(), note: (note || '').trim(), status: 'pending', fileName: '', mimeType: '', data: '', uploadedAt: null });
}
async function uploadClientDocument(caseId, requestId, { fileName, mimeType, data }) {
  if (isPublic()) {
    await call('/rest/v1/rpc/office_public_upload_v2', { method: 'POST', json: { p_case: caseId, p_req: requestId, p_name: fileName, p_mime: mimeType, p_data: data } });
    return true;
  }
  return updateSubDoc(caseId, 'portalRequests', requestId, { status: 'uploaded', fileName: fileName || '', mimeType: mimeType || '', data: data || '', uploadedAt: Date.now() });
}
async function sendPortalMessage(caseId, { sender, text }) {
  if (!text || !text.trim()) return null;
  if (isPublic()) {
    await call('/rest/v1/rpc/office_public_message_v2', { method: 'POST', json: { p_case: caseId, p_text: text.trim() } });
    return { sender: 'client', text: text.trim() };
  }
  return addSubDoc(caseId, 'messages', { sender: sender === 'client' ? 'client' : 'lawyer', text: text.trim() });
}

async function openSaveToCasePicker({ ownerEmail, onSave }) {
  if (!S().me()) { toast('سجّل الدخول أولاً عشان تقدر تحفظ في ملف قضية'); return null; }
  const cases = await listCases();
  const listText = cases.length
    ? 'قضاياك الحالية:\n' + cases.map((c, i) => `${i + 1}. ${c.title}`).join('\n') + '\n\nاكتب رقم القضية اللي هتحفظ فيها، أو اكتب اسم جديد عشان تتعمل قضية جديدة تلقائي:'
    : 'مفيش قضايا محفوظة لسه. اكتب اسم أول قضية عشان تتعمل تلقائي:';
  const choice = prompt(listText);
  if (!choice || !choice.trim()) return null;
  let caseId;
  const asIndex = parseInt(choice.trim(), 10);
  if (!isNaN(asIndex) && cases[asIndex - 1]) caseId = cases[asIndex - 1].id;
  else { const created = await createCase({ title: choice.trim() }); caseId = created.id; }
  if (onSave) await onSave(caseId);
  return caseId;
}

// ═══ الموظفين (Staff) ═══
function staffRowToObj(r) {
  return { id: r.id, officeEmail: '', name: r.name, role: r.role, phone: r.phone, salary: Number(r.salary) || 0, createdAt: +new Date(r.created_at) };
}
async function createStaff(_officeEmail, { name, role, phone }) {
  const firmId = await ensureFirm();
  const rows = await call('/rest/v1/office_staff', { method: 'POST', json: { firm_id: firmId, name: (name || '').trim(), role: role || STAFF_ROLES[0].key, phone: (phone || '').trim() }, headers: { Prefer: 'return=representation' } });
  toast('تم إضافة الموظف ✓');
  return staffRowToObj(rows[0]);
}
async function listStaff(_officeEmail) {
  try {
    const rows = await call('/rest/v1/office_staff?select=*&order=created_at.desc');
    return rows.map(staffRowToObj);
  } catch (e) {
    console.error('CaseWidget.listStaff error', e);
    return [];
  }
}
async function getStaff(staffId) {
  try {
    const rows = await call(`/rest/v1/office_staff?id=eq.${staffId}&select=*`);
    return rows.length ? staffRowToObj(rows[0]) : null;
  } catch (e) {
    console.error('CaseWidget.getStaff error', e);
    return null;
  }
}
async function updateStaff(staffId, fields) {
  try {
    const patch = {};
    if ('name' in fields) patch.name = fields.name;
    if ('role' in fields) patch.role = fields.role;
    if ('phone' in fields) patch.phone = fields.phone;
    if ('salary' in fields) patch.salary = fields.salary;
    await call(`/rest/v1/office_staff?id=eq.${staffId}`, { method: 'PATCH', json: patch, headers: { Prefer: 'return=minimal' } });
    return true;
  } catch (e) {
    console.error('CaseWidget.updateStaff error', e);
    toast('حصل خطأ أثناء الحفظ');
    return false;
  }
}
async function deleteStaff(staffId) {
  try {
    await call(`/rest/v1/office_staff?id=eq.${staffId}`, { method: 'DELETE' });
    toast('تم حذف الموظف ✓');
    return true;
  } catch (e) {
    console.error('CaseWidget.deleteStaff error', e);
    toast('حصل خطأ أثناء الحذف');
    return false;
  }
}

// ═══ سوق العملاء (Lead Marketplace) — لسه مفيش واجهة تستخدمها ═══
async function submitLeadRequest({ name, phone, city, category, description }) {
  const rows = await call('/rest/v1/office_leads', { method: 'POST', json: { name: (name || '').trim(), phone: (phone || '').trim(), city: city || '', category: category || 'other', description: (description || '').trim(), status: 'new' }, headers: { Prefer: 'return=representation' } });
  const r = rows[0];
  return { id: r.id, name: r.name, phone: r.phone, city: r.city, category: r.category, description: r.description, status: r.status, assignedTo: null, createdAt: +new Date(r.created_at) };
}
async function listAllPublicLawyers() { return []; }
async function findMatchingLawyers(_args) { return []; }
async function assignLeadToLawyer(leadId, _officeEmail) {
  try {
    const firmId = await ensureFirm();
    await call(`/rest/v1/office_leads?id=eq.${leadId}`, { method: 'PATCH', json: { assigned_firm_id: firmId, status: 'assigned' }, headers: { Prefer: 'return=minimal' } });
    return true;
  } catch (e) { return false; }
}
async function listLeadsForOffice(_officeEmail) {
  try {
    const rows = await call('/rest/v1/office_leads?select=*&order=created_at.desc');
    return rows.map(r => ({ id: r.id, name: r.name, phone: r.phone, city: r.city, category: r.category, description: r.description, status: r.status, createdAt: +new Date(r.created_at) }));
  } catch (e) { return []; }
}
async function getPublicProfile(_email) { return null; }
async function setPublicProfile(_email, _publicProfile) { return true; }
async function incrementProfileImpression(_email) { return true; }

// ═══ المرتبات (salary) ═══
async function listSalaryPayments(staffId) {
  if (!staffId) return [];
  try {
    const rows = await call(`/rest/v1/office_salary_payments?select=*&staff_id=eq.${staffId}&order=created_at.desc`);
    return rows.map(r => ({ id: r.id, staffId, amount: Number(r.amount) || 0, note: r.note || '', createdAt: +new Date(r.created_at) }));
  } catch (e) {
    console.error('CaseWidget.listSalaryPayments error', e);
    return [];
  }
}
async function addSalaryPayment(staffId, { amount, note }) {
  const rows = await call('/rest/v1/office_salary_payments', { method: 'POST', json: { staff_id: staffId, amount: Number(amount) || 0, note: (note || '').trim() }, headers: { Prefer: 'return=representation' } });
  toast('تم تسجيل الدفعة ✓');
  const r = rows[0];
  return { id: r.id, staffId, amount: Number(r.amount) || 0, note: r.note || '', createdAt: +new Date(r.created_at) };
}
async function deleteSalaryPayment(paymentId) {
  try { await call(`/rest/v1/office_salary_payments?id=eq.${paymentId}`, { method: 'DELETE' }); return true; } catch (e) { return false; }
}

// ═══ مهام يومية (Personal Tasks) ═══
function isEmailLike(v) { return typeof v === 'string' && v.includes('@'); }
async function listTasks(ownerId) {
  if (!ownerId) return [];
  try {
    const filt = isEmailLike(ownerId) ? 'staff_id=is.null' : `staff_id=eq.${ownerId}`;
    const rows = await call(`/rest/v1/office_tasks?select=*&${filt}&order=created_at.asc`);
    return rows.map(r => ({ id: r.id, ownerId, text: r.body, done: r.done, createdAt: +new Date(r.created_at) }));
  } catch (e) {
    console.error('CaseWidget.listTasks error', e);
    return [];
  }
}
async function addTask(ownerId, text) {
  if (!text || !text.trim()) return null;
  const firmId = await ensureFirm();
  const body = { firm_id: firmId, body: text.trim(), staff_id: isEmailLike(ownerId) ? null : ownerId };
  const rows = await call('/rest/v1/office_tasks', { method: 'POST', json: body, headers: { Prefer: 'return=representation' } });
  const r = rows[0];
  return { id: r.id, ownerId, text: r.body, done: r.done, createdAt: +new Date(r.created_at) };
}
async function toggleTask(taskId, done) {
  try { await call(`/rest/v1/office_tasks?id=eq.${taskId}`, { method: 'PATCH', json: { done: !!done }, headers: { Prefer: 'return=minimal' } }); return true; } catch (e) { return false; }
}
async function deleteTask(taskId) {
  try { await call(`/rest/v1/office_tasks?id=eq.${taskId}`, { method: 'DELETE' }); return true; } catch (e) { return false; }
}

// ═══ الفوترة والمحاسبة (Billing & Invoicing) ═══

function invoiceRowToObj(r) {
  return {
    id: r.id, matterId: r.matter_id, invoiceNo: Number(r.invoice_no), clientName: r.client_name || '',
    status: r.status, subtotal: Number(r.subtotal) || 0, taxPct: Number(r.tax_pct) || 0,
    total: Number(r.total) || 0, paidTotal: Number(r.paid_total) || 0,
    remaining: Math.max(0, (Number(r.total) || 0) - (Number(r.paid_total) || 0)),
    dueDate: r.due_date, notes: r.notes || '',
    createdAt: +new Date(r.created_at), updatedAt: +new Date(r.updated_at),
  };
}
function invoiceItemRowToObj(r) {
  return { id: r.id, invoiceId: r.invoice_id, description: r.description, qty: Number(r.qty), unitPrice: Number(r.unit_price), amount: Number(r.amount), order: r.item_order };
}
function invoicePaymentRowToObj(r) {
  return { id: r.id, invoiceId: r.invoice_id, amount: Number(r.amount), method: r.method || '', note: r.note || '', paidAt: +new Date(r.paid_at) };
}

async function listInvoices(matterId) {
  try {
    const filter = matterId ? `&matter_id=eq.${matterId}` : '';
    const rows = await call(`/rest/v1/office_invoices?select=*${filter}&order=invoice_no.desc`);
    return rows.map(invoiceRowToObj);
  } catch (e) {
    console.error('CaseWidget.listInvoices error', e);
    return [];
  }
}

async function getInvoice(invoiceId) {
  const [invRows, items, payments] = await Promise.all([
    call(`/rest/v1/office_invoices?id=eq.${invoiceId}&select=*`),
    call(`/rest/v1/office_invoice_items?invoice_id=eq.${invoiceId}&order=item_order.asc`),
    call(`/rest/v1/office_invoice_payments?invoice_id=eq.${invoiceId}&order=paid_at.desc`),
  ]);
  if (!invRows.length) return null;
  return {
    invoice: invoiceRowToObj(invRows[0]),
    items: items.map(invoiceItemRowToObj),
    payments: payments.map(invoicePaymentRowToObj),
  };
}

async function nextInvoiceNo(firmId) {
  const rows = await call(`/rest/v1/office_invoices?firm_id=eq.${firmId}&select=invoice_no&order=invoice_no.desc&limit=1`);
  return rows.length ? Number(rows[0].invoice_no) + 1 : 1001;
}

function calcInvoiceTotals(items, taxPct) {
  const subtotal = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0);
  const total = subtotal * (1 + (Number(taxPct) || 0) / 100);
  return { subtotal, total };
}

async function createInvoice({ matterId, clientName, dueDate, notes, taxPct, items }) {
  const firmId = await ensureFirm();
  const invoiceNo = await nextInvoiceNo(firmId);
  const cleanItems = (items || []).filter(it => it.description && Number(it.qty) > 0);
  const { subtotal, total } = calcInvoiceTotals(cleanItems, taxPct);
  const invRows = await call('/rest/v1/office_invoices', {
    method: 'POST',
    json: { firm_id: firmId, matter_id: matterId || null, invoice_no: invoiceNo, client_name: clientName || '', status: 'draft', subtotal, tax_pct: taxPct || 0, total, paid_total: 0, due_date: dueDate || null, notes: notes || '' },
    headers: { Prefer: 'return=representation' },
  });
  const invoice = invRows[0];
  for (let i = 0; i < cleanItems.length; i++) {
    const it = cleanItems[i];
    await call('/rest/v1/office_invoice_items', {
      method: 'POST',
      json: { invoice_id: invoice.id, description: it.description, qty: Number(it.qty), unit_price: Number(it.unitPrice) || 0, amount: Number(it.qty) * (Number(it.unitPrice) || 0), item_order: i },
      headers: { Prefer: 'return=minimal' },
    });
  }
  if (matterId) logTimelineEvent(matterId, 'invoice', `اتعمل فاتورة رقم #${invoiceNo} بقيمة ${fmtMoneyPlain(total)}`);
  toast('تم إنشاء الفاتورة ✓');
  return invoiceRowToObj(invoice);
}

async function recalcInvoiceTotals(invoiceId) {
  const [invRows, items] = await Promise.all([
    call(`/rest/v1/office_invoices?id=eq.${invoiceId}&select=tax_pct,paid_total`),
    call(`/rest/v1/office_invoice_items?invoice_id=eq.${invoiceId}&select=qty,unit_price`),
  ]);
  if (!invRows.length) return;
  const taxPct = Number(invRows[0].tax_pct) || 0;
  const { subtotal, total } = calcInvoiceTotals(items.map(it => ({ qty: it.qty, unitPrice: it.unit_price })), taxPct);
  const paidTotal = Number(invRows[0].paid_total) || 0;
  const status = paidTotal <= 0 ? 'draft' : (paidTotal >= total ? 'paid' : 'partial');
  await call(`/rest/v1/office_invoices?id=eq.${invoiceId}`, { method: 'PATCH', json: { subtotal, total, status }, headers: { Prefer: 'return=minimal' } });
}

async function addInvoiceItem(invoiceId, { description, qty, unitPrice }) {
  const existing = await call(`/rest/v1/office_invoice_items?invoice_id=eq.${invoiceId}&select=item_order&order=item_order.desc&limit=1`);
  const order = existing.length ? existing[0].item_order + 1 : 0;
  await call('/rest/v1/office_invoice_items', {
    method: 'POST',
    json: { invoice_id: invoiceId, description: description || '', qty: Number(qty) || 1, unit_price: Number(unitPrice) || 0, amount: (Number(qty) || 1) * (Number(unitPrice) || 0), item_order: order },
    headers: { Prefer: 'return=minimal' },
  });
  await recalcInvoiceTotals(invoiceId);
  return true;
}

async function deleteInvoiceItem(itemId, invoiceId) {
  await call(`/rest/v1/office_invoice_items?id=eq.${itemId}`, { method: 'DELETE' });
  await recalcInvoiceTotals(invoiceId);
  return true;
}

async function recordInvoicePayment(invoiceId, { amount, method, note }) {
  const amt = Number(amount) || 0;
  if (amt <= 0) return false;
  await call('/rest/v1/office_invoice_payments', {
    method: 'POST',
    json: { invoice_id: invoiceId, amount: amt, method: method || '', note: note || '' },
    headers: { Prefer: 'return=minimal' },
  });
  const cur = await call(`/rest/v1/office_invoices?id=eq.${invoiceId}&select=paid_total,total,matter_id,invoice_no`);
  if (!cur.length) return false;
  const paidTotal = (Number(cur[0].paid_total) || 0) + amt;
  const total = Number(cur[0].total) || 0;
  const status = paidTotal >= total ? 'paid' : 'partial';
  await call(`/rest/v1/office_invoices?id=eq.${invoiceId}`, { method: 'PATCH', json: { paid_total: paidTotal, status }, headers: { Prefer: 'return=minimal' } });
  if (cur[0].matter_id) logTimelineEvent(cur[0].matter_id, 'invoice_payment', `اتسجّلت دفعة ${fmtMoneyPlain(amt)} على الفاتورة #${cur[0].invoice_no}`);
  toast('تم تسجيل الدفعة ✓');
  return true;
}

async function updateInvoiceStatus(invoiceId, status) {
  await call(`/rest/v1/office_invoices?id=eq.${invoiceId}`, { method: 'PATCH', json: { status }, headers: { Prefer: 'return=minimal' } });
  return true;
}

async function deleteInvoice(invoiceId) {
  try {
    await call(`/rest/v1/office_invoices?id=eq.${invoiceId}`, { method: 'DELETE' }); // cascade deletes items + payments
    toast('تم حذف الفاتورة ✓');
    return true;
  } catch (e) {
    console.error('CaseWidget.deleteInvoice error', e);
    toast('حصل خطأ أثناء حذف الفاتورة');
    return false;
  }
}

function fmtMoneyPlain(n) { return (Number(n) || 0).toLocaleString('ar-EG') + ' ج.م'; }

// ═══ تتبع الوقت (Time Tracking) ═══

function timeEntryRowToObj(r) {
  const minutes = Number(r.minutes) || 0, rate = Number(r.hourly_rate) || 0;
  return {
    id: r.id, matterId: r.matter_id, staffId: r.staff_id, minutes, billable: !!r.billable,
    hourlyRate: rate, amount: (minutes / 60) * rate, description: r.description || '',
    invoiceItemId: r.invoice_item_id, createdAt: +new Date(r.created_at),
  };
}

async function listTimeEntries(matterId) {
  try {
    const rows = await call(`/rest/v1/office_time_entries?matter_id=eq.${matterId}&select=*&order=created_at.desc`);
    return rows.map(timeEntryRowToObj);
  } catch (e) {
    console.error('CaseWidget.listTimeEntries error', e);
    return [];
  }
}

async function addTimeEntry(matterId, { staffId, minutes, billable, hourlyRate, description } = {}) {
  const firmId = await ensureFirm();
  const rows = await call('/rest/v1/office_time_entries', {
    method: 'POST',
    json: { firm_id: firmId, matter_id: matterId || null, staff_id: staffId || null, minutes: Number(minutes) || 0, billable: billable !== false, hourly_rate: Number(hourlyRate) || 0, description: description || '' },
    headers: { Prefer: 'return=representation' },
  });
  if (matterId) logTimelineEvent(matterId, 'time_entry', `اتسجّل وقت: ${Math.round(Number(minutes) || 0)} دقيقة${description ? ' — ' + description : ''}`);
  toast('تم تسجيل الوقت ✓');
  return timeEntryRowToObj(rows[0]);
}

async function deleteTimeEntry(entryId) {
  try { await call(`/rest/v1/office_time_entries?id=eq.${entryId}`, { method: 'DELETE' }); return true; } catch (e) { return false; }
}

async function billTimeEntries(matterId, entryIds, { clientName, dueDate, taxPct } = {}) {
  const entries = await call(`/rest/v1/office_time_entries?matter_id=eq.${matterId}&select=*`);
  const chosen = entries.filter(e => entryIds.includes(e.id) && !e.invoice_item_id).map(timeEntryRowToObj);
  if (!chosen.length) return null;
  const items = chosen.map(e => ({ description: e.description || 'أتعاب وقت', qty: +(e.minutes / 60).toFixed(2) || 0.01, unitPrice: e.hourlyRate }));
  const invoice = await createInvoice({ matterId, clientName, dueDate, taxPct, items });
  const invItems = await call(`/rest/v1/office_invoice_items?invoice_id=eq.${invoice.id}&select=id&order=item_order.asc`);
  for (let i = 0; i < chosen.length && i < invItems.length; i++) {
    await call(`/rest/v1/office_time_entries?id=eq.${chosen[i].id}`, { method: 'PATCH', json: { invoice_item_id: invItems[i].id }, headers: { Prefer: 'return=minimal' } });
  }
  return invoice;
}

window.CaseWidget = {
  CASE_TYPES, CASE_STATUSES, STAGE_TEMPLATES, BRANCH_TEMPLATES, DECISION_STAGE_TITLE, DEADLINE_SOON_DAYS,
  STAFF_ROLES, getRoleDef,
  LEAD_CATEGORIES, EGYPT_GOVERNORATES,
  escapeHTML, toast, toMillis,
  listCases, getCase, createCase, updateCase, setCasePinned, deleteCaseFully,
  listSub, addSubDoc, updateSubDoc, deleteSubDoc,
  listTimeline, assignStaffToCase, getCaseStaff,
  saveDocumentToCase, saveAnalysisToCase, saveEvidenceToCase, openSaveToCasePicker,
  getStageTemplate, seedStagesFromTemplate, advanceAfterStage, branchStagesAfterDecision,
  computeDeadlineInfo, getDashboardSummary,
  requestDocumentFromClient, uploadClientDocument, sendPortalMessage,
  createStaff, listStaff, getStaff, updateStaff, deleteStaff,
  listTasks, addTask, toggleTask, deleteTask,
  listSalaryPayments, addSalaryPayment, deleteSalaryPayment,
  listInvoices, getInvoice, createInvoice, addInvoiceItem, deleteInvoiceItem,
  recordInvoicePayment, updateInvoiceStatus, deleteInvoice,
  listTimeEntries, addTimeEntry, deleteTimeEntry, billTimeEntries,
  submitLeadRequest, findMatchingLawyers, assignLeadToLawyer, listLeadsForOffice, listAllPublicLawyers,
  getPublicProfile, setPublicProfile, incrementProfileImpression,
};
