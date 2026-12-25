// مساعد القضية بالذكاء الاصطناعي (Gemini) — بيرد على أسئلة المحامي عن قضية معيّنة بالاستناد
// لبيانات القضية نفسها (مراحل، جلسات) ولمكتبة الدفوع الجاهزة على المنصة (_data/dafou.json)،
// من غير ما يختلق نصوص قانونية مش موجودة في المصدرين دول.
const SU = 'https://qlboprdqnjvsmcwfpjwl.supabase.co';
const SK = 'sb_publishable_i-9FiXSNKe5xf_mEawmEfQ_PjSjf2_i';
const GEMINI_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
// لو الموديل الأساسي مزنوق (503 ضغط عالي)، نجرّب موديل أخف بديل قبل ما نسيب المحامي من غير رد
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-flash-lite-latest';
const DAFOU = require('./_data/dafou.json');

// أقسام جنائية عامة تنفع في أي قضية جنائية (دفوع إجرائية/بطلان/طعن عامة)
const CORE_CRIMINAL = ['butlan', 'jnayat', 'jonah', 'taaan', 'ettiraf', 'mabani'];
const CORE_CIVIL = ['ikhtisas', 'qabool', 'motanawia'];
// كلمات مفتاحية بتضيف قسم دفوع متخصص لو ظهرت في بيانات القضية أو سؤال المحامي
const KEYWORD_MAP = {
  cheque: ['شيك'],
  katl: ['قتل'],
  darb: ['ضرب'],
  aaha: ['عاهة'],
  masalha: ['مصلحة عامة', 'رشوة', 'تزوير محررات'],
  ikhtilas: ['اختلاس'],
  erd: ['هتك عرض', 'اغتصاب', 'عرض'],
  hatk: ['هتك عرض'],
  khatf: ['خطف'],
  ijhad: ['إجهاض', 'اجهاض'],
  amwal: ['سرقة', 'نهب', 'إتلاف', 'اتلاف'],
  sanadat: ['تزوير', 'سندات', 'توقيع'],
  nasb: ['نصب'],
  tashriaat: ['مخدرات', 'سلاح', 'أسلحة', 'مرور', 'بيئة', 'جمارك', 'آثار'],
};

function pickSectionIds(caseType, blob) {
  const ids = new Set(caseType === 'جنائي' ? CORE_CRIMINAL : CORE_CIVIL);
  for (const [id, kws] of Object.entries(KEYWORD_MAP)) {
    if (kws.some(k => blob.includes(k))) ids.add(id);
  }
  // لو مفيش تطابق قوي وقضية مدنية/تجارية، ضيف فهرس مختصر لعناوين الأقسام الجنائية كمان
  // عشان المساعد يقدر يقول للمحامي "ده نوعه قضية جنائية" لو حس إن ده مناسب أكتر.
  return [...ids].filter(id => DAFOU[id]);
}

function dafouText(ids) {
  return ids.map(id => {
    const sec = DAFOU[id];
    return `### ${sec.title}\n` + (sec.groups || []).map(g =>
      `${g.title}:\n` + (g.items || []).map(i => '- ' + i).join('\n')
    ).join('\n');
  }).join('\n\n');
}

async function callGeminiModel(model, body, attempt = 1, maxAttempts = 2) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const rawText = await r.text();
  let j = null; try { j = rawText ? JSON.parse(rawText) : null; } catch {}
  const transient = r.status === 503 || r.status === 429;
  if (!r.ok && transient && attempt < maxAttempts) {
    await new Promise(res => setTimeout(res, 700 * attempt));
    return callGeminiModel(model, body, attempt + 1, maxAttempts);
  }
  return { ok: r.ok, status: r.status, rawText, j };
}

// بيجرب الموديل الأساسي (مع إعادة محاولة)، ولو لسه مزنوق (503/429) يجرب موديل بديل أخف قبل ما يسيب المحامي من غير رد
async function callGemini(body) {
  const first = await callGeminiModel(MODEL, body, 1, 3);
  if (first.ok) return first;
  const transient = first.status === 503 || first.status === 429;
  if (!transient || !FALLBACK_MODEL || FALLBACK_MODEL === MODEL) return first;
  console.error('gemini primary model busy, trying fallback', MODEL, '->', FALLBACK_MODEL);
  const fallback = await callGeminiModel(FALLBACK_MODEL, body, 1, 2);
  return fallback.ok ? fallback : first;
}

async function sbGet(path, token) {
  const r = await fetch(SU + path, { headers: { apikey: SK, Authorization: 'Bearer ' + token } });
  if (!r.ok) return null;
  return r.json().catch(() => null);
}

// فهرس أدوات المنصة عشان المساعد العام يرشّح أداة مناسبة في رده
const PLATFORM_TOOLS = `- مكتبة الدفوع الجاهزة (23 قسم: بطلان، شيك، قتل، خطف...) — /tools/dafou.html
- أحكام النقض الجنائية والمدنية — /tools/ahkam.html و /tools/ahkam_madaniya.html
- مكتبة التشريعات (نص القوانين كامل) — /tools/tashrieat.html
- قانون الإجراءات الجنائية كامل — /tools/igraat-jnaeya.html
- مرجع الطب الشرعي (تصنيف الإصابات) — /tools/tibb-shar3y.html
- صياغة العقود — /tools/3oqood.html
- صيغ الدعاوى والإعلانات — /tools/dawawi.html
- صيغ الجنح المباشرة — /tools/junah.html
- صياغة الإنذارات — /tools/inzarat.html
- حاسبة المواريث — /tools/mawareeth.html
- حاسبة المواعيد القانونية (أكتر من 48 ميعاد) — /tools/mawaeed.html
- دليل المحاكم والنيابات على الخريطة — /tools/mahakem.html
- خريطة القاعات والأدوار — /tools/qaat.html
- رول الجلسات (روابط استعلام مباشرة) — /tools/rol.html
- تحصيل أتعاب أونلاين من الموكلين — /office/fees.html
- سوق الإنابات (تحويل/استلام قضايا من محامين تانيين) — /referrals.html
- مساعد القضية (تحليل مرتبط بقضية مسجّلة بالذات) — تاب داخل ملف أي قضية في /office/case-file.html`;

function pickSectionIdsGeneral(blob) {
  const ids = new Set([...CORE_CRIMINAL, ...CORE_CIVIL]);
  for (const [id, kws] of Object.entries(KEYWORD_MAP)) {
    if (kws.some(k => blob.includes(k))) ids.add(id);
  }
  return [...ids].filter(id => DAFOU[id]);
}

module.exports = async (req, res) => {
  const action = req.query.action;
  try {
    if (action === 'case_qa') return await caseQA(req, res);
    if (action === 'general_qa') return await generalQA(req, res);
    if (action === 'diag_think') return await diagThink(req, res);
    res.status(400).json({ error: 'unknown_action' });
  } catch (e) {
    console.error('ai error', e);
    res.status(e.status || 500).json({ error: e.message || 'server_error' });
  }
};

// تشخيص مؤقت: بنتأكد هل الموديل بيستهلك جزء من maxOutputTokens في "تفكير" داخلي
// قبل الرد، وده اللي بيخلي الرد يتقطع فجأة. هيتشال بعد ما نتأكد من السبب.
async function diagThink(req, res) {
  const variants = [
    { label: 'no_thinking_config', generationConfig: { temperature: 0.3, maxOutputTokens: 1200 } },
    { label: 'thinking_budget_0', generationConfig: { temperature: 0.3, maxOutputTokens: 1200, thinkingConfig: { thinkingBudget: 0 } } },
    { label: 'higher_tokens', generationConfig: { temperature: 0.3, maxOutputTokens: 4096 } },
  ];
  const prompt = 'اشرحلي بالتفصيل إيه هي خطوات رفع دعوى مطالبة بأتعاب محاماة في مصر، واذكر المستندات المطلوبة.';
  const out = [];
  for (const v of variants) {
    const r = await callGeminiModel(MODEL, {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: v.generationConfig,
    }, 1, 1);
    const cand = r.j && r.j.candidates && r.j.candidates[0];
    const text = ((cand && cand.content && cand.content.parts) || []).map(p => p.text || '').join('');
    out.push({ label: v.label, ok: r.ok, status: r.status, finishReason: cand && cand.finishReason, usage: r.j && r.j.usageMetadata, textLen: text.length, text: text.slice(0, 300) });
  }
  res.status(200).json({ model: MODEL, out });
}

async function caseQA(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'method_not_allowed' }); return; }
  if (!GEMINI_KEY) { res.status(503).json({ error: 'ai_not_configured' }); return; }

  const auth = req.headers.authorization || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) { res.status(401).json({ error: 'missing_token' }); return; }

  const caseId = (req.body && req.body.case_id) || '';
  const question = (req.body && String(req.body.question || '').trim() || '').slice(0, 2000);
  const history = Array.isArray(req.body && req.body.history) ? req.body.history.slice(-6) : [];
  if (!caseId || !question) { res.status(400).json({ error: 'bad_input' }); return; }

  const caseRows = await sbGet(`/rest/v1/office_docs?select=data&path=eq.${encodeURIComponent('cases/' + caseId)}`, token);
  if (!caseRows || !caseRows.length) { res.status(404).json({ error: 'case_not_found' }); return; }
  const c = caseRows[0].data || {};

  const stageRows = await sbGet(`/rest/v1/office_docs?select=data&coll=eq.${encodeURIComponent('cases/' + caseId + '/stages')}`, token);
  const hearingRows = await sbGet(`/rest/v1/office_docs?select=data&coll=eq.${encodeURIComponent('cases/' + caseId + '/hearings')}`, token);

  const caseSummary = [
    `نوع القضية: ${c.caseType || '—'}`,
    `الحالة: ${c.status || '—'}`,
    c.court ? `المحكمة: ${c.court}` : '',
    c.caseNumber ? `رقم القضية: ${c.caseNumber}` : '',
    c.policeStation ? `القسم/مركز الشرطة: ${c.policeStation}` : '',
    c.quickNotes ? `ملاحظات المحامي: ${c.quickNotes}` : '',
  ].filter(Boolean).join('\n');

  const stagesText = (stageRows || []).map(r => r.data).filter(Boolean)
    .map(s => `- ${s.title || ''} (${s.status || ''})${s.note ? ': ' + s.note : ''}`).join('\n') || 'لا يوجد';

  const hearingsText = (hearingRows || []).map(r => r.data).filter(Boolean)
    .map(h => `- جلسة ${h.date || ''}: ${h.notes || ''}${h.decision ? ' (القرار: ' + h.decision + ')' : ''}`).join('\n') || 'لا يوجد';

  const blob = [c.caseType, c.quickNotes, stagesText, hearingsText, question].filter(Boolean).join(' ');
  const sectionIds = pickSectionIds(c.caseType, blob);

  const sys = `انت مساعد قانوني داخلي لمحامي مصري على منصة Legano، بتساعده يفكر في قضيته وترشحله دفوع مناسبة من "مكتبة الدفوع" المرفقة تحت (مرفق جزء منها حسب نوع القضية وتفاصيلها).
قواعد مهمة:
- اتكلم باللهجة المصرية باحترافية ووضوح، وخلّي إجاباتك مركزة.
- استند بس على بيانات القضية المرفقة وعلى مكتبة الدفوع المرفقة. ممنوع تختلق نص قانوني أو حكم نقض مش موجود في المكتبة دي.
- لو رشّحت دفع معين، اذكر اسمه بالظبط زي ما هو مكتوب في المكتبة.
- لو السؤال محتاج معلومة مش متوفرة عندك في البيانات دي، قول كده صراحة وما تخمّنش.
- في آخر كل رد، فكّر المحامي إن ده اقتراح مبدئي للمساعدة، والتقييم القانوني الكامل والقرار النهائي رجوعه هو.

بيانات القضية:
${caseSummary}

مراحل القضية:
${stagesText}

الجلسات:
${hearingsText}

مكتبة الدفوع المتاحة على المنصة (جزء مرتبط بنوع القضية دي):
${dafouText(sectionIds)}`;

  const contents = [];
  for (const h of history) {
    if (h && h.role && h.text) contents.push({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(h.text).slice(0, 3000) }] });
  }
  contents.push({ role: 'user', parts: [{ text: question }] });

  const { ok, status, rawText, j } = await callGemini({
    systemInstruction: { role: 'system', parts: [{ text: sys }] },
    contents,
    generationConfig: { temperature: 0.3, maxOutputTokens: 1200 },
  });
  if (!ok) {
    console.error('gemini error', status, rawText.slice(0, 500));
    const code = status === 503 || status === 429 ? 'ai_busy' : 'ai_failed';
    res.status(502).json({ error: code });
    return;
  }
  const parts = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
  const answer = (parts || []).map(p => p.text || '').join('').trim();
  if (!answer) { res.status(502).json({ error: 'ai_empty' }); return; }
  res.status(200).json({ answer });
}

// المساعد العام "Legano AI" — موجود في كل صفحات المنصة، بيرد على أي سؤال قانوني عام
// أو استفسار عن استخدام أدوات المنصة، من غير ما يكون مربوط بقضية بعينها.
async function generalQA(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'method_not_allowed' }); return; }
  if (!GEMINI_KEY) { res.status(503).json({ error: 'ai_not_configured' }); return; }

  const auth = req.headers.authorization || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) { res.status(401).json({ error: 'missing_token' }); return; }

  const question = (req.body && String(req.body.question || '').trim() || '').slice(0, 2000);
  const history = Array.isArray(req.body && req.body.history) ? req.body.history.slice(-6) : [];
  if (!question) { res.status(400).json({ error: 'bad_input' }); return; }

  const blob = [question, ...history.map(h => (h && h.text) || '')].join(' ');
  const sectionIds = pickSectionIdsGeneral(blob);

  const sys = `انت "Legano AI"، المساعد الذكي العام لمنصة Legano (سوق المحامين في مصر). بتظهر في كل صفحات المنصة كأيقونة عائمة، وبتساعد أي محامي مستخدم للمنصة في أي استفسار أو مشكلة قانونية عامة — مش مربوط بقضية مسجّلة بعينها.
قواعد مهمة:
- اتكلم باللهجة المصرية باحترافية ووضوح، وخلّي إجاباتك مركزة ومنظمة.
- لو السؤال قانوني وليه علاقة بمكتبة الدفوع المرفقة تحت، استند عليها واذكر اسم الدفع بالظبط زي ما هو مكتوب فيها. ممنوع تختلق نص قانوني أو حكم نقض مش موجود فيها.
- لو السؤال عن استخدام المنصة نفسها أو عايز أداة معينة، رشّح له الأداة المناسبة من قايمة أدوات المنصة المرفقة تحت مع رابطها.
- لو السؤال عن تحليل قضية معينة بتفاصيلها (مراحل، جلسات، مستندات)، قوله يفتح تاب "مساعد القضية" جوه ملف القضية دي في قسم "قضاياي"، عشان هناك المساعد بيشتغل بالسياق الكامل بتاع القضية.
- لو المعلومة مش متوفرة عندك في المصادر دي، قول كده صراحة وما تخمّنش.
- في آخر أي رد قانوني فيه ترشيح أو تحليل، فكّر المحامي إن ده اقتراح مبدئي، والتقييم القانوني الكامل والقرار النهائي رجوعه هو.

أدوات المنصة المتاحة:
${PLATFORM_TOOLS}

مكتبة الدفوع (جزء مرتبط بالسؤال):
${dafouText(sectionIds)}`;

  const contents = [];
  for (const h of history) {
    if (h && h.role && h.text) contents.push({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(h.text).slice(0, 3000) }] });
  }
  contents.push({ role: 'user', parts: [{ text: question }] });

  const { ok, status, rawText, j } = await callGemini({
    systemInstruction: { role: 'system', parts: [{ text: sys }] },
    contents,
    generationConfig: { temperature: 0.4, maxOutputTokens: 1200 },
  });
  if (!ok) {
    console.error('gemini error (general)', status, rawText.slice(0, 500));
    const code = status === 503 || status === 429 ? 'ai_busy' : 'ai_failed';
    res.status(502).json({ error: code });
    return;
  }
  const parts = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
  const answer = (parts || []).map(p => p.text || '').join('').trim();
  if (!answer) { res.status(502).json({ error: 'ai_empty' }); return; }
  res.status(200).json({ answer });
}
