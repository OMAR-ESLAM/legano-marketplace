// مساعد القضية بالذكاء الاصطناعي (Gemini) — بيرد على أسئلة المحامي عن قضية معيّنة بالاستناد
// لبيانات القضية نفسها (مراحل، جلسات) ولمكتبة الدفوع الجاهزة على المنصة (_data/dafou.json)،
// من غير ما يختلق نصوص قانونية مش موجودة في المصدرين دول.
const SU = 'https://qlboprdqnjvsmcwfpjwl.supabase.co';
const SK = 'sb_publishable_i-9FiXSNKe5xf_mEawmEfQ_PjSjf2_i';
const GEMINI_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const DAFOU = require('./_data/dafou.json');

let DAFOU_TEXT = null;
function dafouText() {
  if (DAFOU_TEXT) return DAFOU_TEXT;
  DAFOU_TEXT = Object.values(DAFOU).map(sec =>
    `### ${sec.title}\n` + (sec.groups || []).map(g =>
      `${g.title}:\n` + (g.items || []).map(i => '- ' + i).join('\n')
    ).join('\n')
  ).join('\n\n');
  return DAFOU_TEXT;
}

async function sbGet(path, token) {
  const r = await fetch(SU + path, { headers: { apikey: SK, Authorization: 'Bearer ' + token } });
  if (!r.ok) return null;
  return r.json().catch(() => null);
}

module.exports = async (req, res) => {
  const action = req.query.action;
  try {
    if (action === 'case_qa') return await caseQA(req, res);
    if (action === 'ping') return await ping(req, res);
    res.status(400).json({ error: 'unknown_action' });
  } catch (e) {
    console.error('ai error', e);
    res.status(e.status || 500).json({ error: e.message || 'server_error' });
  }
};

// فحص مؤقت لسلامة مفتاح Gemini - من غير أي بيانات حساسة. هيتشال بعد التأكد.
async function ping(req, res) {
  if (!GEMINI_KEY) { res.status(503).json({ error: 'ai_not_configured' }); return; }
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'قول: تمام' }] }] }),
  });
  const rawText = await r.text();
  res.status(200).json({ upstream_status: r.status, upstream_body: rawText.slice(0, 800) });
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

  const sys = `انت مساعد قانوني داخلي لمحامي مصري على منصة Legano، بتساعده يفكر في قضيته وترشحله دفوع مناسبة من "مكتبة الدفوع" المرفقة تحت.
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

مكتبة الدفوع المتاحة على المنصة:
${dafouText()}`;

  const contents = [];
  for (const h of history) {
    if (h && h.role && h.text) contents.push({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(h.text).slice(0, 3000) }] });
  }
  contents.push({ role: 'user', parts: [{ text: question }] });

  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { role: 'system', parts: [{ text: sys }] },
      contents,
      generationConfig: { temperature: 0.3, maxOutputTokens: 1200 },
    }),
  });
  const rawText = await r.text();
  let j = null; try { j = rawText ? JSON.parse(rawText) : null; } catch {}
  if (!r.ok) {
    console.error('gemini error', r.status, rawText.slice(0, 500));
    res.status(502).json({ error: 'ai_failed' });
    return;
  }
  const parts = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
  const answer = (parts || []).map(p => p.text || '').join('').trim();
  if (!answer) { res.status(502).json({ error: 'ai_empty' }); return; }
  res.status(200).json({ answer });
}
