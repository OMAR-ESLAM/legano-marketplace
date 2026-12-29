// office-boot.js — bridges the new site's lawyer session to the office pages' "legista_user".
(function () {
  if (window.__OFFICE_PUBLIC) return;
  var s = null; try { s = JSON.parse(localStorage.getItem('lg_s')); } catch (e) {}
  var u = s && s.user;
  if (!u || !u.email) { try { localStorage.removeItem('legista_user'); } catch (e) {} return; }
  var m = u.user_metadata || {};
  try { localStorage.setItem('legista_user', JSON.stringify({ email: String(u.email).toLowerCase(), name: m.full_name || m.name || u.email.split('@')[0], uid: u.id })); } catch (e) {}
})();
// Browser push (old Firebase Messaging) is not part of the new backend: keep the API, hide the banner.
window.LegistaNotifications = window.LegistaNotifications || {
  getNotificationPermissionState: function () { return 'granted'; },
  enableNotifications: function () { return Promise.resolve(false); },
  listenForegroundMessages: function () {}
};

// Block access to office tools until the lawyer finishes their basic profile (photo/bio/fee/experience).
(function () {
  if (window.__OFFICE_PUBLIC) return;
  var s = null; try { s = JSON.parse(localStorage.getItem('lg_s')); } catch (e) {}
  if (!s || !s.access_token || !s.user || !s.user.id || !window.Social) return;
  window.Social.call('/rest/v1/lawyers?id=eq.' + s.user.id + '&select=photo_path,bio,consultation_fee,experience_years').then(function (rows) {
    var l = rows && rows[0];
    if (!l) return;
    var complete = !!(l.photo_path && l.bio && String(l.bio).trim() && l.consultation_fee && String(l.consultation_fee).trim() && l.experience_years);
    if (!complete) location.replace('../dashboard.html?panel=1&force=1');
  }).catch(function () {});
})();

// One-time automatic claim of data staged for this lawyer's confirmed email (legacy system migration).
(function () {
  if (window.__OFFICE_PUBLIC) return;
  var s = null; try { s = JSON.parse(localStorage.getItem('lg_s')); } catch (e) {}
  if (!s || !s.access_token || !window.Social) return;
  var k = 'office_claim_' + s.user.id;
  try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch (e) {}
  window.Social.call('/rest/v1/rpc/office_claim_import', { method: 'POST', json: {} }).then(function (r) {
    if (r && r.cases > 0) { alert('تم نقل ' + r.cases + ' قضية من نظامك القديم لحسابك ✓'); location.reload(); }
  }).catch(function () {});
})();
