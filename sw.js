/* NEED TO STUDY! service worker — cache shell + web push + reply from notification */
importScripts('config.js');

var CACHE = 'nts-v9';
var SHELL = ['./', 'index.html', 'style.css', 'app.js', 'config.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    var wasUpdate = keys.some(function (k) { return k !== CACHE; });
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }))
      .then(function () { return self.clients.claim(); })
      .then(function () {
        if (!wasUpdate) return;
        return self.clients.matchAll({ type: 'window' }).then(function (list) {
          list.forEach(function (c) { c.postMessage({ type: 'nts-reload' }); });
        });
      });
  }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    fetch(req).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
      return res;
    }).catch(function () { return caches.match(req); })
  );
});

/* ---------------- push ---------------- */
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: 'NEED TO STUDY!', body: e.data ? e.data.text() : '' }; }
  var options = {
    body: d.body || '',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: 'nts-' + (d.message_id || Date.now()),
    renotify: true,
    data: d,
    actions: [
      { action: 'reply', type: 'text', title: 'Reply', placeholder: 'Type a reply…' },
      { action: 'open', title: 'Open' }
    ]
  };
  e.waitUntil(self.registration.showNotification(d.title || 'NEED TO STUDY!', options));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var d = e.notification.data || {};
  if (e.action === 'reply' && e.reply) {
    e.waitUntil(replyFromNotification(d, e.reply));
    return;
  }
  e.waitUntil((self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { if ('focus' in list[i]) return list[i].focus(); }
    return self.clients.openWindow('./');
  })));
});

function replyFromNotification(d, text) {
  var cfg = self.APP_CONFIG || {};
  if (!cfg.SUPABASE_URL) return Promise.resolve();
  var body = String(text || '').trim();
  if (!body) return Promise.resolve();
  var payload = {
    member_id: d.member_id,
    body: body,
    kind: /\?/.test(body) ? 'question' : 'chat',
    created_at: new Date().toISOString()
  };
  return fetch(cfg.SUPABASE_URL + '/rest/v1/messages', {
    method: 'POST',
    headers: {
      'apikey': cfg.SUPABASE_KEY,
      'Authorization': 'Bearer ' + cfg.SUPABASE_KEY,
      'Content-Type': 'application/json',
      'Prefer': 'return=minimal'
    },
    body: JSON.stringify(payload)
  }).then(function () { }, function () { });
}
