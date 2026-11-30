// fs-shim.js — Firestore-compatible API over Supabase (table office_docs), so the original
// office pages/logic (case-widget.js, office-gate.js) run unchanged on the new backend.
const S = () => window.Social;
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(15)), b => 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'[b % 62]).join('');
const isPublic = () => !!window.__OFFICE_PUBLIC;
const COLS = 'path,id,data,created_at';

export const initializeApp = () => ({ name: 'office' });
export const getApps = () => [];
export const getFirestore = () => ({ __db: 1 });
export const serverTimestamp = () => Date.now();
export const increment = n => ({ __inc: n });

const segs = a => a.filter(x => typeof x === 'string');
export const collection = (_db, ...p) => ({ __col: 1, path: segs(p).join('/') });
export const doc = (a, ...p) => {
  if (a && a.__col) p = [a.path, ...p.length ? p : [rid()]];
  const s = segs(p); return { __doc: 1, path: s.join('/'), id: s[s.length - 1], coll: s.slice(0, -1).join('/') };
};
export const where = (field, op, value) => ({ t: 'w', field, op, value });
export const orderBy = (field, dir = 'asc') => ({ t: 'o', field, dir });
export const limit = n => ({ t: 'l', n });
export const query = (col, ...c) => ({ __q: 1, path: col.path, c });

const snap = (r) => ({ id: r.id, ref: doc(null, ...r.path.split('/')), exists: () => true, data: () => r.data });
const missing = (ref) => ({ id: ref.id, ref, exists: () => false, data: () => undefined });
const jpath = f => { const p = f.split('.'); return 'data' + p.slice(0, -1).map(x => '->' + x).join('') + '->>' + p[p.length - 1]; };
const jord = f => 'data' + f.split('.').map(x => '->' + x).join('');

// ---- public (client portal) mode: reads via RPC only ----
const pubCache = {};
async function pub(caseId) {
  if (!pubCache[caseId]) pubCache[caseId] = S().call('/rest/v1/rpc/office_public_case', { method: 'POST', json: { p_case: caseId } });
  return pubCache[caseId];
}
const mk = (coll, id, data) => ({ path: coll + '/' + id, id, data });

export async function getDoc(ref) {
  if (isPublic()) {
    const m = ref.path.match(/^cases\/([^/]+)$/); if (!m) return missing(ref);
    const r = await pub(m[1]); return r ? snap(mk('cases', m[1], r.case)) : missing(ref);
  }
  const rows = await S().call(`/rest/v1/office_docs?select=${COLS}&path=eq.${encodeURIComponent(ref.path)}&limit=1`);
  return rows.length ? snap(rows[0]) : missing(ref);
}

export async function getDocs(q) {
  const col = q.__q ? q : { path: q.path, c: [] };
  let rows;
  if (isPublic()) {
    const m = col.path.match(/^cases\/([^/]+)\/([^/]+)$/); if (!m) rows = [];
    else { const r = await pub(m[1]); rows = ((r && r.subs[m[2]]) || []).map(d => { const { id, ...rest } = d; return mk(col.path, id, rest); }); }
  } else {
    let url = `/rest/v1/office_docs?select=${COLS}&coll=eq.${encodeURIComponent(col.path)}`;
    for (const c of col.c) {
      if (c.t === 'w') url += `&${jpath(c.field)}=eq.${encodeURIComponent(String(c.value))}`;
      if (c.t === 'o') url += `&order=${jord(c.field)}.${c.dir === 'desc' ? 'desc' : 'asc'}`;
      if (c.t === 'l') url += `&limit=${c.n}`;
    }
    rows = await S().call(url);
  }
  const docs = rows.map(snap);
  return { docs, size: docs.length, empty: !docs.length, forEach: f => docs.forEach(f) };
}

async function put(ref, data, merge) {
  if (isPublic()) throw new Error('read_only');
  const body = { path: ref.path, coll: ref.coll, id: ref.id, data, updated_at: new Date().toISOString() };
  await S().call('/rest/v1/office_docs?on_conflict=lawyer_id,path', { method: 'POST', json: body, headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } });
}
const clean = o => JSON.parse(JSON.stringify(o, (k, v) => (v === undefined ? null : v)));

export async function setDoc(ref, data, opts) {
  if (opts && opts.merge) {
    const cur = await getDoc(ref); const base = cur.exists() ? cur.data() : {};
    return put(ref, clean(deepMerge(base, data)));
  }
  return put(ref, clean(data));
}
function deepMerge(a, b) { const o = { ...a }; for (const k in b) { const v = b[k]; o[k] = v && typeof v === 'object' && !Array.isArray(v) && typeof o[k] === 'object' && o[k] && !Array.isArray(o[k]) ? deepMerge(o[k], v) : v; } return o; }

export async function addDoc(col, data) {
  const id = rid(); const ref = doc(null, col.path, id);
  if (isPublic()) {
    const m = col.path.match(/^cases\/([^/]+)\/messages$/);
    if (m) { await S().call('/rest/v1/rpc/office_public_message', { method: 'POST', json: { p_case: m[1], p_text: data.text } }); return ref; }
    throw new Error('read_only');
  }
  await put(ref, clean(data)); return ref;
}

export async function updateDoc(ref, fields) {
  if (isPublic()) {
    const m = ref.path.match(/^cases\/([^/]+)\/portalRequests\/([^/]+)$/);
    if (m && fields.status === 'uploaded') { await S().call('/rest/v1/rpc/office_public_upload', { method: 'POST', json: { p_case: m[1], p_req: m[2], p_name: fields.fileName, p_mime: fields.mimeType, p_data: fields.data } }); return; }
    throw new Error('read_only');
  }
  const cur = await getDoc(ref); if (!cur.exists()) throw new Error('not_found');
  const d = JSON.parse(JSON.stringify(cur.data()));
  for (const k in fields) {
    let v = fields[k]; const p = k.split('.'); let o = d;
    for (let i = 0; i < p.length - 1; i++) { if (typeof o[p[i]] !== 'object' || !o[p[i]]) o[p[i]] = {}; o = o[p[i]]; }
    const last = p[p.length - 1];
    o[last] = v && v.__inc !== undefined ? (Number(o[last]) || 0) + v.__inc : v;
  }
  await put(ref, clean(d));
}

export async function deleteDoc(ref) {
  if (isPublic()) throw new Error('read_only');
  await S().call(`/rest/v1/office_docs?path=eq.${encodeURIComponent(ref.path)}`, { method: 'DELETE' });
}

export function writeBatch() {
  const ops = [];
  return { delete: r => ops.push(() => deleteDoc(r)), set: (r, d, o) => ops.push(() => setDoc(r, d, o)), update: (r, f) => ops.push(() => updateDoc(r, f)), commit: async () => { for (const f of ops) await f(); } };
}
