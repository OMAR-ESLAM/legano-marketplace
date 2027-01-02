// office-gate.js — قفل باصورد اختياري على أدوات المكتب (dashboard.html / case-file.html / staff.html)
// دلوقتي الدخول لكل المكتب أصلاً وراه تسجيل دخول بالإيميل والباسورد بتاع الحساب نفسه، فالقفل ده
// بقى طبقة إضافية اختيارية بس (مش إجبارية على أول دخول): لو المحامي ما فعّلهاش (ماعندوش officePasswordHash)
// بيدخل على طول من غير أي شاشة إضافية. لو حب يفعّلها من صفحة "بياناتي"، بيتطلب منه بعد كده في كل زيارة.
// على الموبايل، بعد أول فتح ناجح، بيعرض تفعيل بصمة الجهاز عشان الزيارات الجاية تتفتح بالبصمة بدل
// الباصورد على نفس التليفون بس (ده قفل جهاز، مش تحقق سيرفر حقيقي بالبصمة).

// v2: القفل ده بقى بيتخزن في office_firms.office_password_hash (سكيما حقيقية) بدل office_docs القديمة.
const call = (path, o) => window.Social.call(path, o);
async function ensureFirmId() {
  let rows = await call('/rest/v1/office_firms?select=id&limit=1');
  if (!rows.length) rows = await call('/rest/v1/office_firms', { method: 'POST', json: { owner_lawyer_id: window.Social.me() }, headers: { Prefer: 'return=representation' } });
  return rows[0].id;
}
async function getHash() {
  const rows = await call('/rest/v1/office_firms?select=office_password_hash&limit=1');
  return rows.length ? rows[0].office_password_hash : null;
}
async function setHash(hash) {
  const firmId = await ensureFirmId();
  await call(`/rest/v1/office_firms?id=eq.${firmId}`, { method: 'PATCH', json: { office_password_hash: hash }, headers: { Prefer: 'return=minimal' } });
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function unlockKey(email) { return 'legista_office_unlocked_' + email; }
function credKey(email) { return 'legista_office_cred_' + email; }

function isMobile() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

async function biometricAvailable() {
  try {
    return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch (e) {
    return false;
  }
}

function injectStyles() {
  if (document.getElementById('officeGateStyles')) return;
  const s = document.createElement('style');
  s.id = 'officeGateStyles';
  s.textContent = `
  #officeGateOverlay{position:fixed;inset:0;background:#0A0A0D;display:flex;align-items:center;justify-content:center;z-index:9999;padding:20px;}
  .og-card{max-width:360px;width:100%;background:#121217;border:1px solid rgba(212,175,55,0.18);border-radius:18px;padding:32px 26px;text-align:center;font-family:'Cairo',sans-serif;color:#fff;}
  .og-icon{font-size:34px;margin-bottom:10px;}
  .og-title{font-size:16px;font-weight:900;margin-bottom:6px;}
  .og-sub{font-size:12px;color:#8A8A8F;margin-bottom:18px;line-height:1.7;}
  .og-input{width:100%;background:#1A1A22;border:1px solid rgba(212,175,55,0.15);border-radius:10px;padding:12px 14px;color:#fff;font-family:'Cairo',sans-serif;font-size:14px;text-align:center;outline:none;margin-bottom:10px;direction:ltr;}
  .og-input:focus{border-color:#00E5FF;}
  .og-btn{width:100%;background:linear-gradient(90deg,#D4AF37,#F4E5A6);color:#0A0A0D;border:none;padding:12px;border-radius:10px;font-weight:800;font-size:13.5px;cursor:pointer;font-family:'Cairo',sans-serif;margin-bottom:8px;}
  .og-btn.secondary{background:transparent;border:1px solid rgba(0,229,255,0.25);color:#00E5FF;}
  .og-err{font-size:11.5px;color:#ff6b6b;margin-bottom:8px;min-height:14px;}
  .og-divider{font-size:10.5px;color:#8A8A8F;margin:10px 0;}
  `;
  document.head.appendChild(s);
}

/**
 * initOfficeGate(user, onUnlocked)
 * user: { email, ... } من legista_user
 * onUnlocked: تُستدعى لما يعدي القفل (أو لو كان متفتوح بالفعل على الجهاز/الجلسة ده)
 */
export async function initOfficeGate(user, onUnlocked) {
  const email = user.email;

  if (sessionStorage.getItem(unlockKey(email)) === '1') {
    onUnlocked();
    return;
  }

  let cachedHash = await getHash();
  const hasPassword = !!cachedHash;

  // القفل اختياري: لو المحامي ماعملوش لحد دلوقتي، يدخل على طول من غير أي شاشة وسط.
  if (!hasPassword) {
    onUnlocked();
    return;
  }

  injectStyles();
  const overlay = document.createElement('div');
  overlay.id = 'officeGateOverlay';
  document.body.appendChild(overlay);

  const canUseBiometric = hasPassword && !!localStorage.getItem(credKey(email));

  function render(mode, errMsg) {
    if (mode === 'biometric') {
      overlay.innerHTML = `
        <div class="og-card">
          <div class="og-icon">👆</div>
          <div class="og-title">قفل أدوات المكتب</div>
          <p class="og-sub">استخدم بصمتك لفتح إدارة قضاياك وموظفيك على الجهاز ده.</p>
          <div class="og-err">${errMsg || ''}</div>
          <button class="og-btn" id="ogBio">👆 دخول بالبصمة</button>
          <button class="og-btn secondary" id="ogUsePass">استخدم الباصورد بدلاً منها</button>
        </div>`;
      document.getElementById('ogBio').addEventListener('click', handleBiometric);
      document.getElementById('ogUsePass').addEventListener('click', () => render('password'));
      handleBiometric(true);
      return;
    }

    overlay.innerHTML = `
      <div class="og-card">
        <div class="og-icon">🔒</div>
        <div class="og-title">${hasPassword ? 'قفل أدوات المكتب' : 'إنشاء باصورد لأدوات المكتب'}</div>
        <p class="og-sub">${hasPassword ? 'دخّل باصورد المكتب عشان تفتح إدارة قضاياك وموظفيك.' : 'أول مرة تدخل أدوات المكتب — اعمل باصورد خاص بيك تستخدمه بعد كده.'}</p>
        <div class="og-err">${errMsg || ''}</div>
        <input type="password" id="ogPass" class="og-input" placeholder="${hasPassword ? 'الباصورد' : 'اختار باصورد (4 حروف/أرقام فأكتر)'}">
        ${!hasPassword ? `<input type="password" id="ogPass2" class="og-input" placeholder="أكد الباصورد">` : ''}
        <button class="og-btn" id="ogSubmit">${hasPassword ? 'دخول' : 'حفظ وفتح'}</button>
        ${canUseBiometric ? `<div class="og-divider">أو</div><button class="og-btn secondary" id="ogGoBio">👆 دخول بالبصمة</button>` : ''}
      </div>`;

    document.getElementById('ogSubmit').addEventListener('click', handleSubmit);
    document.getElementById('ogPass').addEventListener('keydown', e => { if (e.key === 'Enter') handleSubmit(); });
    document.getElementById('ogGoBio')?.addEventListener('click', () => render('biometric'));
  }

  async function handleSubmit() {
    const pass = document.getElementById('ogPass').value;
    if (!pass || pass.length < 4) { render(hasPassword ? 'password' : 'setup', 'الباصورد لازم يكون 4 حروف/أرقام على الأقل'); return; }

    if (!hasPassword) {
      const pass2 = document.getElementById('ogPass2').value;
      if (pass !== pass2) { render('setup', 'الباصوردين مش متطابقين'); return; }
      const hash = await sha256(email + ':' + pass);
      await setHash(hash);
      cachedHash = hash;
      afterUnlock();
      return;
    }

    const hash = await sha256(email + ':' + pass);
    const freshHash = await getHash();
    if (freshHash === hash) {
      afterUnlock();
    } else {
      render('password', 'الباصورد غلط، حاول تاني');
    }
  }

  async function afterUnlock() {
    sessionStorage.setItem(unlockKey(email), '1');
    if (isMobile() && !localStorage.getItem(credKey(email)) && await biometricAvailable()) {
      renderBiometricOffer();
    } else {
      finish();
    }
  }

  function renderBiometricOffer() {
    overlay.innerHTML = `
      <div class="og-card">
        <div class="og-icon">👆</div>
        <div class="og-title">تفعيل الدخول بالبصمة؟</div>
        <p class="og-sub">تقدر تخلي الدخول الجاي على التليفون ده ببصمتك بدل ما تكتب الباصورد تاني.</p>
        <button class="og-btn" id="ogEnableBio">فعّل البصمة على الجهاز ده</button>
        <button class="og-btn secondary" id="ogSkipBio">لأ، شكراً</button>
      </div>`;
    document.getElementById('ogSkipBio').addEventListener('click', finish);
    document.getElementById('ogEnableBio').addEventListener('click', async () => {
      try {
        const cred = await navigator.credentials.create({
          publicKey: {
            challenge: crypto.getRandomValues(new Uint8Array(32)),
            rp: { name: 'Legano' },
            user: { id: new TextEncoder().encode(email), name: email, displayName: email },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
            authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
            timeout: 60000
          }
        });
        localStorage.setItem(credKey(email), btoa(String.fromCharCode(...new Uint8Array(cred.rawId))));
      } catch (e) { /* لو المستخدم رفض أو الجهاز مش بيدعم، نتجاهل ونكمل بالباصورد بس */ }
      finish();
    });
  }

  async function handleBiometric(silentFail) {
    try {
      const credIdB64 = localStorage.getItem(credKey(email));
      await navigator.credentials.get({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          allowCredentials: [{ id: Uint8Array.from(atob(credIdB64), c => c.charCodeAt(0)), type: 'public-key' }],
          userVerification: 'required',
          timeout: 60000
        }
      });
      sessionStorage.setItem(unlockKey(email), '1');
      finish();
    } catch (e) {
      if (!silentFail) render('biometric', 'مقدرنا نتحقق من البصمة، جرّب تاني أو استخدم الباصورد');
    }
  }

  function finish() {
    overlay.remove();
    onUnlocked();
  }

  render(canUseBiometric ? 'biometric' : (hasPassword ? 'password' : 'setup'));
}

/** هل المحامي مفعّل عنده القفل الإضافي؟ */
export async function hasOfficeLock(email) {
  const hash = await getHash();
  return !!hash;
}

/** يلغي القفل الإضافي (المحامي قرر يرجع للدخول العادي بس) */
export async function removeOfficeLock(email) {
  await setHash(null);
  sessionStorage.removeItem(unlockKey(email));
  localStorage.removeItem(credKey(email));
}

/** تفعيل القفل الإضافي اختيارياً من صفحة إعدادات المحامي. بيرجع Promise تتحل لما يخلص (true) أو يقفل من غير ما يكمل (false) */
export function setupOfficeLock(email) {
  return new Promise(resolve => {
    injectStyles();
    const overlay = document.createElement('div');
    overlay.id = 'officeGateOverlay';
    document.body.appendChild(overlay);
    overlay.innerHTML = `
      <div class="og-card">
        <div class="og-icon">🔒</div>
        <div class="og-title">تفعيل قفل إضافي على أدوات المكتب</div>
        <p class="og-sub">باصورد تاني غير باصورد حسابك، هيتطلب منك كل ما تدخل قضاياك على الجهاز ده.</p>
        <div class="og-err" id="ogErr2"></div>
        <input type="password" id="ogPassSetup" class="og-input" placeholder="اختار باصورد (4 حروف/أرقام فأكتر)">
        <input type="password" id="ogPassSetup2" class="og-input" placeholder="أكد الباصورد">
        <button class="og-btn" id="ogSaveLock">حفظ وتفعيل</button>
        <button class="og-btn secondary" id="ogCancelLock">إلغاء</button>
      </div>`;
    const close = ok => { overlay.remove(); resolve(ok); };
    document.getElementById('ogCancelLock').addEventListener('click', () => close(false));
    document.getElementById('ogSaveLock').addEventListener('click', async () => {
      const p1 = document.getElementById('ogPassSetup').value, p2 = document.getElementById('ogPassSetup2').value;
      const err = document.getElementById('ogErr2');
      if (!p1 || p1.length < 4) { err.textContent = 'الباصورد لازم يكون 4 حروف/أرقام على الأقل'; return; }
      if (p1 !== p2) { err.textContent = 'الباصوردين مش متطابقين'; return; }
      const hash = await sha256(email + ':' + p1);
      await setHash(hash);
      sessionStorage.setItem(unlockKey(email), '1');
      close(true);
    });
  });
}
