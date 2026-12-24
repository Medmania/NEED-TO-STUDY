/* NEED TO STUDY! — group Q&A chat (v2) */
(function () {
  'use strict';

  var CFG = window.APP_CONFIG;
  var sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function buzz(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { } }

  var deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferredPrompt = e;
    if (S.tab === 'me') render(true);
  });
  window.addEventListener('appinstalled', function () { deferredPrompt = null; toast('App installed'); render(true); });

  var STANDALONE = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;

  var S = {
    me: null,
    members: [],
    messages: [],
    reactions: [],
    dms: [],
    tab: 'chats',
    chatView: 'list',   // list | group | dm
    dmWith: null,
    qFilter: 'all',
    qOpen: null,
    personOpen: null,
    chatLimit: 60,
    qLimit: 80,
    pickFor: null,
    pendingImage: null,
    loading: true,
    seenAt: null,
    replyTo: null,
    sheet: null,
    typing: [],
    seenBoundary: null,
    lastRenderedId: 0,
    animateTab: false,
    newWhileAway: 0,
    composerMode: null,
    chatTailId: null,
    chatLastDay: ''
  };

  var REACTIONS = ['👍', '❤️', '😂', '✅', '🤔', '🔥', '🙏', '👏', '🫡', '💯', '🧠', '📚', '😅', '🥹', '🤯', '🫠'];

  var ICON = {
    clip: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21.4 11.05l-9.2 9.2a5 5 0 0 1-7.07-7.07l9.2-9.2a3.33 3.33 0 0 1 4.71 4.71l-9.2 9.2a1.67 1.67 0 0 1-2.36-2.36l8.5-8.5"/></svg>',
    mic: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>',
    stop: '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z"/></svg>',
    media: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2zM8.5 13.5l2.5 3 3.5-4.5 4.5 6H5l3.5-4.5z"/></svg>',
    clock: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 11h-4v-2h2V7h2z"/></svg>'
  };

  /* ---------------- theme ---------------- */
  function themePref() { return localStorage.getItem('nts_theme') || 'system'; }
  function applyTheme() {
    var pref = themePref();
    var dark = pref === 'dark' || (pref === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var mt = document.querySelector('meta[name="theme-color"]');
    if (mt) mt.setAttribute('content', dark ? '#202c33' : '#008069');
  }
  if (window.matchMedia) {
    try {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { if (themePref() === 'system') applyTheme(); });
    } catch (e) { }
  }

  /* ---------------- helpers ---------------- */
  function mem(id) {
    for (var i = 0; i < S.members.length; i++) if (S.members[i].id === id) return S.members[i];
    return { id: id, name: 'Unknown', color: '#888' };
  }
  function isAdmin() { return !!(S.me && S.me.is_admin); }
  function activeMembers() { return S.members.filter(function (m) { return m.active !== false; }); }
  function hashPin(pin, salt) {
    var txt = String(pin) + ':' + salt;
    if (window.crypto && window.crypto.subtle && window.crypto.subtle.digest) {
      return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      });
    }
    var h = 2166136261;
    for (var i = 0; i < txt.length; i++) { h ^= txt.charCodeAt(i); h = Math.imul(h, 16777619); }
    return Promise.resolve('f' + (h >>> 0).toString(16));
  }
  function loginAs(mm) {
    S.me = mm;
    localStorage.setItem('nts_me', String(mm.id));
    $('overlay').classList.add('hidden');
    S.adminSwitch = false;
    markSeen(); initPresence(); render();
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') subscribePush();
  }

  function shortName(name) {
    var p = String(name || '').trim().split(/\s+/);
    if (/^Dr\.?$/i.test(p[0]) && p[1]) return p[0] + ' ' + p[1];
    return p[0] || '';
  }
  function initials(name) {
    var p = String(name || '?').trim().split(/\s+/);
    return ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toUpperCase();
  }
  function fmtTime(iso) {
    var d = new Date(iso);
    return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase().replace(' ', '');
  }
  function dayKey(iso) { return new Date(iso).toDateString(); }
  function fmtDay(iso) {
    var d = new Date(iso), t = new Date();
    var y = new Date(t.getTime() - 86400000);
    if (d.toDateString() === t.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function ago(iso) {
    var ms = Date.now() - new Date(iso).getTime();
    if (ms < 60000) return 'just now';
    var m = Math.floor(ms / 60000); if (m < 60) return m + 'm ago';
    var h = Math.floor(m / 60); if (h < 24) return h + 'h ago';
    var d = Math.floor(h / 24); if (d < 30) return d + 'd ago';
    return fmtDay(iso);
  }
  function label(s) {
    return { unattempted: 'Unattempted', unanswered: 'Unanswered', discussion: 'In discussion', answered: 'Answered', forgotten: 'Forgotten' }[s] || s;
  }
  function toast(msg) {
    var t = $('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }
  function snippet(s, n) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  /* ---------------- data ---------------- */
  function reindex() {
    var ans = new Map(), rx = new Map(), i, m, r, byId = new Map();
    for (i = 0; i < S.messages.length; i++) {
      m = S.messages[i];
      byId.set(m.id, m);
      if (m.parent_id) {
        if (!ans.has(m.parent_id)) ans.set(m.parent_id, []);
        ans.get(m.parent_id).push(m);
      }
    }
    for (i = 0; i < S.reactions.length; i++) {
      r = S.reactions[i];
      var e = rx.get(r.message_id);
      if (!e) { e = new Map(); rx.set(r.message_id, e); }
      var cur = e.get(r.emoji) || { emoji: r.emoji, n: 0, mine: false };
      cur.n++;
      if (S.me && r.member_id === S.me.id) cur.mine = true;
      e.set(r.emoji, cur);
    }
    var rxOut = new Map();
    rx.forEach(function (v, k) { rxOut.set(k, Array.from(v.values())); });
    S.answersByQ = ans;
    S.rxByMsg = rxOut;
    S.byId = byId;
    S.dmById = new Map(S.dms.map(function (d) { return [d.id, d]; }));

    var st = new Map(), now = Date.now();
    for (i = 0; i < S.messages.length; i++) {
      m = S.messages[i];
      if (m.kind !== 'question') continue;
      var a = ans.get(m.id) || [];
      var s;
      if (a.some(function (x) { return x.accepted; })) s = 'answered';
      else if (a.length) s = 'discussion';
      else if ((rxOut.get(m.id) || []).length) s = 'unanswered';
      else if (now - new Date(m.bumped_at || m.created_at).getTime() > 7 * 86400000) s = 'forgotten';
      else s = 'unattempted';
      st.set(m.id, s);
    }
    S.status = st;
  }

  function answersOf(id) { return S.answersByQ.get(id) || []; }
  function rxOf(id) { return S.rxByMsg.get(id) || []; }
  function statusOf(id) { return S.status.get(id) || 'unattempted'; }

  function fetchAll(table, orderCol) {
    var rows = [], from = 0, step = 1000;
    function page() {
      return sb.from(table).select('*').order(orderCol, { ascending: true }).range(from, from + step - 1)
        .then(function (res) {
          if (res.error) throw res.error;
          rows = rows.concat(res.data);
          if (res.data.length === step) { from += step; return page(); }
          return rows;
        });
    }
    return page();
  }

  function loadAll() {
    return Promise.all([
      fetchAll('members', 'id'),
      fetchAll('messages', 'created_at'),
      fetchAll('reactions', 'id'),
      fetchAll('dm_messages', 'created_at')
    ]).then(function (r) {
      S.members = r[0]; S.messages = r[1]; S.reactions = r[2]; S.dms = r[3];
      var saved = localStorage.getItem('nts_me');
      if (saved) {
        var id = parseInt(saved, 10);
        S.me = S.members.filter(function (x) { return x.id === id; })[0] || null;
      }
      S.loading = false;
      reindex();
      render();
      if (!S.me) renderJoin();
    });
  }

  /* ---------------- realtime ---------------- */
  function subscribe() {
    sb.channel('nts-rt')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, function (p) {
        if (p.eventType === 'INSERT') {
          if (!S.messages.some(function (x) { return x.id === p.new.id; })) S.messages.push(p.new);
          if (S.chatView === 'group' && p.new.member_id !== S.me.id) S.newWhileAway++;
          if (document.hidden && !S.pushActive && p.new.member_id !== S.me.id &&
              typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
              new Notification(mem(p.new.member_id).name, {
                body: (p.new.body || 'Photo or file').slice(0, 140), icon: 'icon-192.png', tag: 'nts-' + p.new.id
              });
            } catch (e) { }
          }
        } else if (p.eventType === 'UPDATE') {
          var i = S.messages.findIndex(function (x) { return x.id === p.new.id; });
          if (i >= 0) S.messages[i] = p.new;
        } else if (p.eventType === 'DELETE') {
          S.messages = S.messages.filter(function (x) { return x.id !== p.old.id; });
        }
        S.messages.sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at) || a.id - b.id; });
        reindex(); render(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reactions' }, function (p) {
        if (p.eventType === 'INSERT') {
          if (!S.reactions.some(function (x) { return x.id === p.new.id; })) S.reactions.push(p.new);
        } else if (p.eventType === 'DELETE') {
          S.reactions = S.reactions.filter(function (x) { return x.id !== p.old.id; });
        }
        reindex(); render(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dm_messages' }, function (p) {
        if (p.eventType === 'INSERT') {
          if (!S.dms.some(function (x) { return x.id === p.new.id; })) S.dms.push(p.new);
        } else if (p.eventType === 'UPDATE') {
          var i = S.dms.findIndex(function (x) { return x.id === p.new.id; });
          if (i >= 0) S.dms[i] = p.new;
        }
        S.dms.sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); });
        reindex(); render(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, function (p) {
        if (p.eventType === 'INSERT') S.members.push(p.new);
        else if (p.eventType === 'UPDATE') {
          var i = S.members.findIndex(function (x) { return x.id === p.new.id; });
          if (i >= 0) S.members[i] = p.new;
          if (S.me && p.new.id === S.me.id) S.me = p.new;
        }
        render(true);
      })
      .subscribe();
  }

  /* ---------------- presence / typing ---------------- */
  var presence = null, typingTimer = null, myTyping = false;

  function initPresence() {
    if (!S.me) return;
    if (presence) {
      try { presence.unsubscribe(); } catch (e) { }
      presence = null; myTyping = false;
    }
    presence = sb.channel('nts-presence', { config: { presence: { key: String(S.me.id) } } });
    presence.on('presence', { event: 'sync' }, function () { syncPresence(); });
    presence.subscribe(function (status) {
      if (status === 'SUBSCRIBED' && presence && presence.track) { try { presence.track({ typing: false }); } catch (e) { } }
    });
  }
  function setTyping(on) {
    if (!presence) return;
    if (myTyping === on) return;
    myTyping = on;
    try { if (presence.track) presence.track({ typing: on }); } catch (e) { }
  }
  function syncPresence() {
    var state = presence && presence.presenceState ? presence.presenceState() : {};
    var typing = [], online = 0;
    Object.keys(state).forEach(function (k) {
      var metas = state[k] || [];
      if (metas.length) online++;
      metas.forEach(function (mt) {
        if (mt.typing && String(k) !== String(S.me && S.me.id)) {
          var u = mem(parseInt(k, 10));
          if (typing.indexOf(u.name) < 0) typing.push(u.name);
        }
      });
    });
    S.typing = typing; S.online = online;
    renderHeader();
  }

  /* ---------------- notifications ---------------- */
  function urlB64ToUint8Array(b64) {
    var pad = '='.repeat((4 - b64.length % 4) % 4);
    var base = (b64 + pad).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(base);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function askNotifications() {
    if (typeof Notification === 'undefined') { toast('Notifications not supported on this browser'); return; }
    if (Notification.permission === 'denied') { toast('Notifications are blocked in browser settings'); return; }
    Notification.requestPermission().then(function (p) {
      if (p !== 'granted') { toast('Permission not granted'); return; }
      toast('Notifications enabled');
      subscribePush();
      render(true);
    });
  }

  function subscribePush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !CFG.VAPID_PUBLIC) return;
    navigator.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.getSubscription().then(function (sub) {
        if (sub) return sub;
        return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(CFG.VAPID_PUBLIC) });
      });
    }).then(function (sub) {
      S.pushActive = true;
      var j = sub.toJSON();
      return sb.from('push_subscriptions').upsert({
        member_id: S.me.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth
      }, { onConflict: 'endpoint' });
    }).then(function (res) {
      if (res && res.error) toast('Push setup failed: ' + res.error.message);
    }).catch(function (e) { toast('Push setup failed: ' + (e.message || e)); });
  }

  function refreshPushState() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    navigator.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.getSubscription();
    }).then(function (sub) { S.pushActive = !!sub; }).catch(function () { });
  }

  /* ---------------- actions ---------------- */
  function markSeen() {
    if (!S.me) return;
    var now = new Date().toISOString();
    S.me.last_seen_at = now;
    sb.from('members').update({ last_seen_at: now }).eq('id', S.me.id).then(function () { });
  }

  function unseenCount() {
    if (!S.me || !S.me.last_seen_at) return 0;
    var t = new Date(S.me.last_seen_at).getTime();
    var n = 0;
    for (var i = 0; i < S.messages.length; i++) {
      var m = S.messages[i];
      if (m.member_id !== S.me.id && new Date(m.created_at).getTime() > t) n++;
    }
    return n;
  }
  function dmUnread() {
    if (!S.me) return 0;
    return S.dms.filter(function (d) { return d.to_id === S.me.id && !d.read_at; }).length;
  }

  function lastQuestion() {
    var cutoff = Date.now() - 6 * 3600000;
    for (var i = S.messages.length - 1; i >= 0; i--) {
      var m = S.messages[i];
      if (m.kind === 'question' && new Date(m.created_at).getTime() > cutoff) return m.id;
    }
    return null;
  }

  function uploadFile(file, forcedName) {
    var name = forcedName || file.name || ('file-' + Date.now());
    var ext = (name.split('.').pop() || 'bin').toLowerCase();
    var path = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
    var type = file.type || 'application/octet-stream';
    return sb.storage.from('media').upload(path, file, { contentType: type })
      .then(function (res) {
        if (res.error) throw res.error;
        return sb.storage.from('media').getPublicUrl(path).data.publicUrl;
      })
      .then(function (url) { return { url: url, name: name, type: type, isImage: type.indexOf('image/') === 0 }; });
  }

  function sendGroup(text, forceAnswerTo) {
    if (!S.me) return;
    var body = (text || '').trim();
    var file = S.pendingImage;
    if (!body && !file) return;
    var reply = S.replyTo;
    var kind = forceAnswerTo ? 'chat' : (/\?/.test(body) ? 'question' : 'chat');
    var parent = forceAnswerTo || (kind === 'chat' ? lastQuestion() : null);
    var replyTo = (reply && reply.kind === 'g') ? reply.id : null;

    var tmpId = -Date.now();
    var tmp = {
      id: tmpId, member_id: S.me.id, body: body, image_url: null, file_url: null,
      file_name: file ? file.name : null, file_type: file ? file.type : null,
      kind: kind, parent_id: parent, reply_to: replyTo,
      created_at: new Date().toISOString(), accepted: false, _pending: true
    };
    S.messages.push(tmp);
    S.pendingImage = null; S.replyTo = null;
    reindex(); renderStrips(); render(true);
    var ta = $('msgIn'); if (ta) { ta.value = ''; ta.style.height = 'auto'; }
    setTyping(false);

    (file ? uploadFile(file) : Promise.resolve(null)).then(function (att) {
      return sb.from('messages').insert({
        member_id: S.me.id, body: body,
        image_url: att && att.isImage ? att.url : null,
        file_url: att && !att.isImage ? att.url : null,
        file_name: att ? att.name : null,
        file_type: att ? att.type : null,
        kind: kind, parent_id: parent, reply_to: replyTo, created_at: tmp.created_at
      }).select().single();
    }).then(function (res) {
      if (res.error) throw res.error;
      S.messages = S.messages.filter(function (x) { return x.id !== tmpId; });
      if (!S.messages.some(function (x) { return x.id === res.data.id; })) S.messages.push(res.data);
      S.messages.sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at) || a.id - b.id; });
      reindex(); render(true);
    }).catch(function (e) {
      S.messages = S.messages.filter(function (x) { return x.id !== tmpId; });
      reindex(); render(true);
      toast('Could not send: ' + (e.message || e));
    });
  }

  function sendVoice(blob) {
    if (!S.me) return;
    var ext = blob.type.indexOf('mp4') >= 0 ? 'm4a' : 'webm';
    var name = 'voice-' + Date.now() + '.' + ext;
    var tmpId = -Date.now();
    var tmp = {
      id: tmpId, member_id: S.me.id, body: '', image_url: null, file_url: null,
      file_name: name, file_type: blob.type || 'audio/webm', kind: 'chat',
      parent_id: lastQuestion(), reply_to: null,
      created_at: new Date().toISOString(), accepted: false, _pending: true
    };
    S.messages.push(tmp); reindex(); render(true);
    uploadFile(blob, name).then(function (att) {
      return sb.from('messages').insert({
        member_id: S.me.id, body: '', file_url: att.url, file_name: name,
        file_type: att.type, kind: 'chat', parent_id: tmp.parent_id, created_at: tmp.created_at
      }).select().single();
    }).then(function (res) {
      if (res.error) throw res.error;
      S.messages = S.messages.filter(function (x) { return x.id !== tmpId; });
      if (!S.messages.some(function (x) { return x.id === res.data.id; })) S.messages.push(res.data);
      S.messages.sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at) || a.id - b.id; });
      reindex(); render(true);
    }).catch(function (e) {
      S.messages = S.messages.filter(function (x) { return x.id !== tmpId; });
      reindex(); render(true);
      toast('Voice message failed: ' + (e.message || e));
    });
  }

  function sendDm(text) {
    if (!S.me || !S.dmWith) return;
    var body = (text || '').trim(); if (!body) return;
    var reply = S.replyTo;
    var replyTo = (reply && reply.kind === 'd') ? reply.id : null;
    var tmpId = -Date.now();
    S.dms.push({ id: tmpId, from_id: S.me.id, to_id: S.dmWith, body: body, reply_to: replyTo,
      created_at: new Date().toISOString(), _pending: true });
    S.replyTo = null;
    reindex(); renderStrips(); render(true);
    var ta = $('msgIn'); if (ta) { ta.value = ''; ta.style.height = 'auto'; }
    setTyping(false);
    sb.from('dm_messages').insert({
      from_id: S.me.id, to_id: S.dmWith, body: body, reply_to: replyTo, created_at: new Date().toISOString()
    }).then(function (res) {
      if (res.error) {
        S.dms = S.dms.filter(function (x) { return x.id !== tmpId; });
        reindex(); render(true);
        toast('Could not send: ' + res.error.message);
      }
    });
  }

  function toggleReaction(mid, emoji) {
    if (!S.me) return;
    var mine = S.reactions.filter(function (r) {
      return r.message_id === mid && r.member_id === S.me.id && r.emoji === emoji;
    })[0];
    if (mine) {
      S.reactions = S.reactions.filter(function (r) { return r.id !== mine.id; });
      reindex(); render(true);
      sb.from('reactions').delete().eq('id', mine.id).then(function () { });
    } else {
      var tmpId = -Date.now();
      S.reactions.push({ id: tmpId, message_id: mid, member_id: S.me.id, emoji: emoji });
      reindex(); render(true);
      sb.from('reactions').insert({ message_id: mid, member_id: S.me.id, emoji: emoji }).then(function (res) {
        if (res.error) {
          S.reactions = S.reactions.filter(function (r) { return r.id !== tmpId; });
          reindex(); render(true);
          toast('Reaction failed: ' + res.error.message);
        }
      });
    }
    S.sheet = null; renderSheet(); render(true);
  }

  function deleteMessage(mid) {
    S.messages = S.messages.map(function (m) { return m.id === mid ? Object.assign({}, m, { deleted: true, body: '', image_url: null }) : m; });
    reindex(); render(true);
    sb.from('messages').update({ deleted: true, body: '', image_url: null }).eq('id', mid).then(function (res) {
      if (res.error) toast('Delete failed');
    });
  }

  function bumpQuestion(id) {
    sb.from('messages').update({ bumped_at: new Date().toISOString() }).eq('id', id).then(function (res) {
      if (res.error) toast('Bump failed'); else toast('Bumped to the top');
    });
  }

  function exportCSV(what) {
    var rows = [], i, m;
    if (what === 'questions') {
      rows.push(['id', 'asked_by', 'question', 'status', 'answers', 'asked_at']);
      for (i = 0; i < S.messages.length; i++) {
        m = S.messages[i];
        if (m.kind !== 'question') continue;
        rows.push([m.id, mem(m.member_id).name, m.body.replace(/\s+/g, ' '), statusOf(m.id), answersOf(m.id).length, m.created_at]);
      }
    } else if (what === 'answers') {
      rows.push(['id', 'question_id', 'answered_by', 'answer', 'accepted', 'answered_at']);
      for (i = 0; i < S.messages.length; i++) {
        m = S.messages[i];
        if (!m.parent_id) continue;
        rows.push([m.id, m.parent_id, mem(m.member_id).name, m.body.replace(/\s+/g, ' '), m.accepted ? 'yes' : 'no', m.created_at]);
      }
    } else {
      rows.push(['member', 'questions_asked', 'answers_given', 'reactions_received', 'messages']);
      var stats = peopleStats();
      stats.forEach(function (s) {
        rows.push([s.member.name, s.asked, s.answered, s.rx, s.msgs]);
      });
    }
    var csv = rows.map(function (r) {
      return r.map(function (c) {
        c = String(c == null ? '' : c);
        return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join(',');
    }).join('\n');
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'need-to-study-' + what + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
  }

  function peopleStats() {
    var by = {};
    S.members.forEach(function (m) {
      if (m.active === false) return;
      by[m.id] = { member: m, asked: 0, answered: 0, rx: 0, msgs: 0, last: null };
    });
    S.messages.forEach(function (m) {
      var s = by[m.member_id]; if (!s) return;
      s.msgs++;
      if (m.kind === 'question') s.asked++;
      if (m.parent_id) s.answered++;
      if (!s.last || new Date(m.created_at) > new Date(s.last)) s.last = m.created_at;
    });
    S.reactions.forEach(function (r) {
      var msg = S.byId ? S.byId.get(r.message_id) : null;
      if (msg && by[msg.member_id]) by[msg.member_id].rx++;
    });
    return Object.keys(by).map(function (k) { return by[k]; });
  }

  /* ---------------- render ---------------- */
  var TABS = [
    { id: 'chats', name: 'Chats', icon: '<svg viewBox="0 0 24 24"><path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z"/></svg>' },
    { id: 'questions', name: 'Questions', icon: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm.1 15.5a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4zm1.9-5.6c-.9.6-1.2 1-1.2 1.8v.4h-1.9v-.5c0-1.3.5-2 1.6-2.7.7-.5 1-.8 1-1.4 0-.8-.6-1.3-1.5-1.3-1 0-1.7.6-1.7 1.6H8.4c0-2 1.5-3.3 3.7-3.3 2.1 0 3.5 1.2 3.5 3 0 1.3-.6 2-1.6 2.7z"/></svg>' },
    { id: 'people', name: 'People', icon: '<svg viewBox="0 0 24 24"><path d="M16 11a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm-8 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm0 2c-2.3 0-7 1.2-7 3.5V19h7v-2.5c0-.9.4-1.8 1.1-2.5-.5-.1-1-.1-1.1-.1zm8 0c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4z"/></svg>' },
    { id: 'me', name: 'Me', icon: '<svg viewBox="0 0 24 24"><path d="M12 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5zm0 2c-3.3 0-10 1.7-10 5v3h20v-3c0-3.3-6.7-5-10-5z"/></svg>' }
  ];

  function render(keepScroll) {
    if (S.loading) { $('main').innerHTML = '<div class="sect" style="text-align:center;padding:40px">Loading…</div>'; return; }
    if (!S.me) { renderHeader(); renderTabs(); return; }
    var main = $('main');
    var prevTop = main.scrollTop;
    var atBottom = main.scrollHeight - main.scrollTop - main.clientHeight < 90;
    renderHeader();
    if (!keepScroll) main.scrollTop = 0;
    renderMain();
    renderComposer();
    renderTabs();
    if (keepScroll) {
      if (atBottom) main.scrollTop = main.scrollHeight; else main.scrollTop = prevTop;
    } else if (S.tab === 'chats' && (S.chatView === 'group' || (S.chatView === 'dm' && S.dmWith))) {
      main.scrollTop = main.scrollHeight;
    }
    updateScrollBtn();
  }

  function renderHeader() {
    var t = CFG.GROUP_NAME, sub = '', back = false, av = null;
    if (S.tab === 'chats') {
      if (S.chatView === 'group') {
        t = CFG.GROUP_NAME; back = true;
        if (S.typing.length) sub = S.typing[0].split(' ')[0] + ' is typing…';
        else sub = S.members.length + ' members' + (S.online ? ' · ' + S.online + ' online' : '');
        av = '<div class="av hdr-av" style="background:#0b7a6c">N</div>';
      }
      else if (S.chatView === 'dm' && S.dmWith) {
        var u = mem(S.dmWith);
        t = u.name; back = true; sub = 'Direct message';
        av = '<div class="av hdr-av" style="background:' + esc(u.color) + '">' + esc(initials(u.name)) + '</div>';
      }
      else { sub = S.members.length + ' members · ' + S.messages.length.toLocaleString('en-IN') + ' messages'; }
    } else if (S.tab === 'questions') {
      if (S.qOpen) { t = 'Question'; sub = 'asked ' + ago(S.qOpen.created_at); back = true; }
      else { t = 'Questions'; sub = S.status ? S.status.size + ' asked in total' : ''; }
    } else if (S.tab === 'people') {
      if (S.personOpen) { t = mem(S.personOpen).name; sub = 'Member'; back = true; }
      else { t = 'People'; sub = S.members.length + ' members'; }
    } else { t = 'Me'; sub = CFG.VERSION; }

    var tools = '';
    if (S.tab === 'chats' && (S.chatView === 'group' || (S.chatView === 'dm' && S.dmWith))) {
      tools = '<div class="hdr-tools">' +
        '<button class="icon-btn" data-act="open-search" aria-label="Search">' + ICON.search + '</button>' +
        '<button class="icon-btn" data-act="open-media" aria-label="Media and files">' + ICON.media + '</button>' +
        '<button class="icon-btn" data-act="open-dates" aria-label="Jump to date">' + ICON.clock + '</button>' +
        '</div>';
    }
    $('hdr').innerHTML = '<div class="hdr-in">' +
      (back ? '<button class="icon-btn" data-act="back">&#8249;</button>' : '') +
      (av || '') +
      '<div class="hdr-txt"><div class="hdr-t">' + esc(t) + '</div><div class="hdr-s">' + esc(sub) + '</div></div>' +
      tools +
      (!back && !STANDALONE ? '<button class="install-pill" data-act="install">Install</button>' : '') +
      '</div>';
  }

  function renderTabs() {
    var un = unseenCount(), du = dmUnread();
    var badge = { chats: un + du, questions: 0, people: 0, me: 0 };
    var html = TABS.map(function (tab) {
      var b = badge[tab.id];
      return '<button class="tab ' + (S.tab === tab.id ? 'on' : '') + '" data-act="tab" data-tab="' + tab.id + '">' +
        tab.icon + '<span>' + tab.name + '</span>' +
        (b ? '<span class="dot">' + (b > 99 ? '99+' : b) + '</span>' : '') + '</button>';
    }).join('');
    $('tabs').innerHTML = html;
  }

  function renderMain() {
    var main = $('main');
    if (S.tab === 'chats') {
      if (S.chatView === 'group') { renderGroupChat(); return; }
      if (S.chatView === 'dm' && S.dmWith) { renderDmChat(); return; }
      main.className = 'list'; main.innerHTML = chatsListHTML(); return;
    }
    if (S.tab === 'questions') {
      if (S.qOpen) { renderQuestionDetail(); return; }
      main.className = 'list'; main.innerHTML = questionsHTML(); return;
    }
    if (S.tab === 'people') {
      if (S.personOpen) { renderPerson(); return; }
      main.className = 'list'; main.innerHTML = peopleHTML(); return;
    }
    main.className = 'list'; main.innerHTML = meHTML();
  }

  /* ---------- chats list ---------- */
  function chatsListHTML() {
    var last = S.messages[S.messages.length - 1];
    var un = unseenCount();
    var html = '<button class="rowitem" data-act="open-group">' +
      '<div class="av" style="background:' + CFG_GROUP_COLOR + '">N</div>' +
      '<div class="ritem-main"><div class="ritem-t"><span>' + esc(CFG.GROUP_NAME) + '</span><span class="ritem-r">' + (last ? fmtTime(last.created_at) : '') + '</span></div>' +
      '<div class="ritem-s">' + (last ? esc((last.member_id === (S.me && S.me.id) ? 'You: ' : shortName(mem(last.member_id).name) + ': ') + (last.deleted ? 'message deleted' : (last.body || (last.image_url ? 'photo' : '')))) : '') + '</div></div>' +
      (un ? '<span class="badge">' + (un > 99 ? '99+' : un) + '</span>' : '') + '</button>';

    html += '<div class="sect">Direct messages</div>';
    var mine = activeMembers().filter(function (m) { return m.id !== S.me.id; });
    var rows = mine.map(function (m) {
      var lastDm = null, unread = 0;
      for (var i = S.dms.length - 1; i >= 0; i--) {
        var d = S.dms[i];
        if ((d.from_id === m.id && d.to_id === S.me.id) || (d.from_id === S.me.id && d.to_id === m.id)) {
          if (!lastDm) lastDm = d;
          if (d.to_id === S.me.id && !d.read_at) unread++;
        }
      }
      return { m: m, lastDm: lastDm, unread: unread };
    }).sort(function (a, b) {
      var ta = a.lastDm ? new Date(a.lastDm.created_at).getTime() : 0;
      var tb = b.lastDm ? new Date(b.lastDm.created_at).getTime() : 0;
      return tb - ta;
    });
    html += rows.map(function (r) {
      return '<button class="rowitem" data-act="open-dm" data-id="' + r.m.id + '">' +
        '<div class="av" style="background:' + esc(r.m.color) + '">' + esc(initials(r.m.name)) + '</div>' +
        '<div class="ritem-main"><div class="ritem-t"><span>' + esc(r.m.name) + '</span><span class="ritem-r">' + (r.lastDm ? fmtTime(r.lastDm.created_at) : '') + '</span></div>' +
        '<div class="ritem-s">' + (r.lastDm ? esc((r.lastDm.from_id === S.me.id ? 'You: ' : '') + r.lastDm.body) : 'Tap to message') + '</div></div>' +
        (r.unread ? '<span class="badge">' + r.unread + '</span>' : '') + '</button>';
    }).join('');
    return html;
  }
  var CFG_GROUP_COLOR = '#075e54';

  /* ---------- group chat ---------- */
  function quoteBlock(m, kind) {
    var id = m.reply_to;
    if (!id) return '';
    var src = kind === 'g' ? S.byId.get(id) : S.dmById.get(id);
    if (!src) return '';
    var who = kind === 'g' ? mem(src.member_id).name : (src.from_id === S.me.id ? 'You' : mem(src.from_id).name);
    var text = src.deleted ? 'Message deleted' : (src.body || (src.image_url ? 'Photo' : ''));
    return '<button class="quote" data-act="jump" data-jump="' + id + '" data-kind="' + kind + '">' +
      '<span class="qbar"></span><span class="qbody"><b style="color:' + esc(kind === 'g' ? mem(src.member_id).color : '#075e54') + '">' + esc(who) + '</b>' +
      '<span class="qtext">' + esc(snippet(text, 80)) + '</span></span></button>';
  }

  function docExt(name) {
    var p = String(name || '').split('.');
    return p.length > 1 ? p.pop().toUpperCase().slice(0, 4) : 'FILE';
  }
  function attachmentHTML(m) {
    var out = '';
    if (m.image_url) {
      out += '<img class="bub-img" src="' + esc(m.image_url) + '" loading="lazy" data-act="lightbox" data-src="' + esc(m.image_url) + '" alt="">';
    }
    if (m.file_url) {
      var t = m.file_type || '';
      if (t.indexOf('audio/') === 0) {
        out += '<div class="voice"><span class="voice-ic">🎤</span><audio controls preload="metadata" src="' + esc(m.file_url) + '"></audio></div>';
      } else if (t.indexOf('image/') === 0) {
        out += '<img class="bub-img" src="' + esc(m.file_url) + '" loading="lazy" data-act="lightbox" data-src="' + esc(m.file_url) + '" alt="">';
      } else {
        out += '<a class="doc" href="' + esc(m.file_url) + '" target="_blank" rel="noopener" download="' + esc(m.file_name || '') + '">' +
          '<span class="doc-ic">' + esc(docExt(m.file_name)) + '</span>' +
          '<span class="doc-meta"><b>' + esc(m.file_name || 'File') + '</b><i>tap to open</i></span></a>';
      }
    }
    return out;
  }

  function bubbleHTML(m, cont, isNew) {
    var u = mem(m.member_id);
    var mine = m.member_id === S.me.id;
    var rx = rxOf(m.id);
    var st = m.kind === 'question' ? statusOf(m.id) : null;
    var ans = m.kind === 'question' ? answersOf(m.id).length : 0;
    var q = m.parent_id ? S.byId.get(m.parent_id) : null;

    if (m.deleted) {
      return '<div class="row ' + (mine ? 'me ' : '') + (cont ? 'cont ' : '') + (isNew ? 'enter ' : '') + '">' +
        '<div class="bub deleted" data-mid="' + m.id + '" data-mk="g"><div class="txt">This message was deleted</div>' +
        '<div class="tm">' + fmtTime(m.created_at) + '</div></div></div>';
    }

    return '<div class="row ' + (mine ? 'me ' : '') + (cont ? 'cont ' : '') + (isNew ? 'enter ' : '') + '">' +
      '<div class="bub ' + (m.kind === 'question' ? 'q ' : '') + '" data-mid="' + m.id + '" data-mk="g">' +
      (mine || cont ? '' : '<div class="who" style="color:' + esc(u.color) + '">' + esc(u.name) + '</div>') +
      quoteBlock(m, 'g') +
      (q ? '<div class="quote ctx"><span class="qbar"></span><span class="qbody"><b>↳ question</b><span class="qtext">' + esc(snippet(q.body || 'photo', 70)) + '</span></span></div>' : '') +
      attachmentHTML(m) +
      (m.body ? '<div class="txt">' + esc(m.body) + '</div>' : '') +
      (st ? '<div class="qmeta"><span class="pill ' + st + '">' + label(st) + '</span>' +
        (ans ? '<span class="ansn">' + ans + ' answer' + (ans > 1 ? 's' : '') + '</span>' : '') + '</div>' : '') +
      '<div class="tm">' + fmtTime(m.created_at) + '</div>' +
      (rx.length ? '<div class="rx">' + rx.map(function (r) {
        return '<button class="rxchip ' + (r.mine ? 'mine' : '') + '" data-act="react" data-mid="' + m.id + '" data-emoji="' + esc(r.emoji) + '">' + esc(r.emoji) + ' ' + r.n + '</button>';
      }).join('') + '</div>' : '') +
      '</div></div>';
  }

  function renderGroupChat() {
    var main = $('main');
    var total = S.messages.length;
    var start = Math.max(0, total - S.chatLimit);
    var lastDay = S.chatLastDay || '';
    var prevM = null;
    var boundaryDone = false;

    // incremental append: only the new tail messages
    if (main.dataset.view === 'group' && S.chatTailId) {
      var idx = -1;
      for (var k = 0; k < total; k++) if (S.messages[k].id === S.chatTailId) { idx = k; break; }
      if (idx >= start && idx < total - 1) {
        var add = '';
        prevM = S.messages[idx];
        for (var i = idx + 1; i < total; i++) {
          var mm = S.messages[i];
          var dk2 = dayKey(mm.created_at);
          if (dk2 !== lastDay) { add += '<div class="daysep"><span>' + fmtDay(mm.created_at) + '</span></div>'; lastDay = dk2; }
          var cont2 = prevM && prevM.member_id === mm.member_id && mm.kind !== 'question' && prevM.kind !== 'question' &&
            (new Date(mm.created_at) - new Date(prevM.created_at)) < 3 * 60000 && !mm.reply_to && !prevM.reply_to;
          add += bubbleHTML(mm, cont2, mm.id > S.lastRenderedId);
          prevM = mm;
        }
        main.insertAdjacentHTML('beforeend', add);
        S.chatTailId = S.messages[total - 1].id;
        S.chatLastDay = lastDay;
        S.lastRenderedId = S.messages[total - 1].id;
        return;
      }
    }

    main.className = 'chat';
    main.dataset.view = 'group';
    var html = '';
    if (start > 0) html += '<button class="loadmore" data-act="load-older">Load older messages (' + start + ' more)</button>';
    for (var j = start; j < total; j++) {
      var m = S.messages[j];
      var dk = dayKey(m.created_at);
      if (dk !== lastDay) { html += '<div class="daysep"><span>' + fmtDay(m.created_at) + '</span></div>'; lastDay = dk; }
      if (!boundaryDone && S.seenBoundary && m.member_id !== S.me.id &&
          new Date(m.created_at).getTime() > new Date(S.seenBoundary).getTime()) {
        html += '<div class="unreadsep"><span>New messages</span></div>'; boundaryDone = true;
      }
      var cont = prevM && prevM.member_id === m.member_id && m.kind !== 'question' && prevM.kind !== 'question' &&
        (new Date(m.created_at) - new Date(prevM.created_at)) < 3 * 60000 && !m.reply_to && !prevM.reply_to;
      html += bubbleHTML(m, cont, m._pending);
      prevM = m;
    }
    main.innerHTML = html;
    S.chatTailId = total ? S.messages[total - 1].id : null;
    S.chatLastDay = lastDay;
    if (total) S.lastRenderedId = S.messages[total - 1].id;
  }

  function renderComposer() {
    var host = $('composerHost');
    if (!host) return;
    var mode = null;
    if (S.tab === 'chats' && S.chatView === 'group') mode = 'group';
    else if (S.tab === 'chats' && S.chatView === 'dm' && S.dmWith) mode = 'dm';
    else if (S.tab === 'questions' && S.qOpen) mode = 'answer';
    if (!mode) { host.innerHTML = ''; S.composerMode = null; return; }
    if (S.composerMode !== mode) {
      S.composerMode = mode;
      host.innerHTML = '<div id="strips"></div>' +
        '<div class="composer">' +
        (mode === 'group' ? '<label class="attach">' + ICON.clip + '<input type="file" id="fileIn" hidden></label>' : '') +
        '<textarea id="msgIn" rows="1" placeholder="' + (mode === 'group' ? 'Message ' + CFG.GROUP_NAME : 'Message') + '"></textarea>' +
        (mode === 'group' ? '<button class="mic" id="micBtn" data-act="mic" aria-label="Record voice">' + ICON.mic + '</button>' : '') +
        '<button class="send" id="sendBtn" data-act="send" data-mode="' + mode + '">&#10148;</button>' +
        '</div>';
    }
    renderStrips();
  }

  function renderStrips() {
    var el = $('strips'); if (!el) return;
    var html = '';
    if (S.replyTo) {
      html += '<div class="replystrip"><div class="rstrip-txt"><b>Replying to ' + esc(S.replyTo.who) + '</b><span>' + esc(S.replyTo.snippet) + '</span></div>' +
        '<button class="x" data-act="cancel-reply">&#10005;</button></div>';
    }
    if (S.pendingImage) {
      var isImg = (S.pendingImage.type || '').indexOf('image/') === 0;
      html += '<div class="attstrip">' +
        (isImg ? '<img src="' + URL.createObjectURL(S.pendingImage) + '" alt="">' : '<span class="doc-ic sm">' + esc(docExt(S.pendingImage.name)) + '</span>') +
        '<span>' + esc(S.pendingImage.name) + '</span><button class="x" data-act="clear-img">remove</button></div>';
    }
    if (S.recording) {
      html += '<div class="recstrip"><span class="recdot"></span>Recording <b id="recTime">0:00</b>' +
        '<span class="rec-hint">tap &#9209; to send</span></div>';
    }
    el.innerHTML = html;
    var mb = $('micBtn');
    if (mb) { mb.innerHTML = S.recording ? ICON.stop : ICON.mic; mb.classList.toggle('rec', !!S.recording); }
  }

  /* ---------- voice recording ---------- */
  var recorder = null, recChunks = [], recStart = 0, recTimer = null;

  function startRec() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      toast('Recording not supported on this browser'); return;
    }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      recChunks = [];
      var mime = '';
      if (window.MediaRecorder.isTypeSupported) {
        if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) mime = 'audio/webm;codecs=opus';
        else if (MediaRecorder.isTypeSupported('audio/mp4')) mime = 'audio/mp4';
      }
      try { recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream); }
      catch (e) { recorder = new MediaRecorder(stream); }
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) recChunks.push(e.data); };
      recorder.onstop = function () {
        try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { }
        var type = recorder.mimeType || 'audio/webm';
        var blob = new Blob(recChunks, { type: type });
        recorder = null; recChunks = [];
        S.recording = false; clearInterval(recTimer);
        renderStrips();
        if (blob.size < 800) { toast('Too short'); return; }
        sendVoice(blob);
      };
      recorder.start();
      S.recording = true; recStart = Date.now();
      recTimer = setInterval(function () {
        var el = $('recTime');
        if (el) el.textContent = '0:' + ('0' + Math.floor((Date.now() - recStart) / 1000)).slice(-2);
      }, 400);
      renderStrips();
    }).catch(function () { toast('Microphone permission needed'); });
  }
  function stopRec() { if (recorder && recorder.state !== 'inactive') recorder.stop(); }

  /* ---------- DM chat ---------- */
  function dmBubble(d, cont, isNew) {
    var mine = d.from_id === S.me.id;
    var ticks = mine ? (d.read_at ? '<span class="ticks read">✓✓</span>' : '<span class="ticks">✓</span>') : '';
    return '<div class="row ' + (mine ? 'me ' : '') + (cont ? 'cont ' : '') + (isNew ? 'enter ' : '') + '">' +
      '<div class="bub" data-mid="' + d.id + '" data-mk="d">' +
      quoteBlock(d, 'd') +
      attachmentHTML(d) +
      '<div class="txt">' + esc(d.body) + '</div>' +
      '<div class="tm">' + fmtTime(d.created_at) + ticks + '</div></div></div>';
  }

  function renderDmChat() {
    var main = $('main');
    main.className = 'chat';
    var list = S.dms.filter(function (d) {
      return (d.from_id === S.me.id && d.to_id === S.dmWith) || (d.from_id === S.dmWith && d.to_id === S.me.id);
    });
    var html = '';
    if (!list.length) html = '<div class="daysep"><span>No messages yet — say hi</span></div>';
    var lastDay = '', prev = null;
    list.forEach(function (d) {
      var dk = dayKey(d.created_at);
      if (dk !== lastDay) { html += '<div class="daysep"><span>' + fmtDay(d.created_at) + '</span></div>'; lastDay = dk; }
      var cont = prev && prev.from_id === d.from_id && (new Date(d.created_at) - new Date(prev.created_at)) < 3 * 60000 && !d.reply_to;
      html += dmBubble(d, cont, d.id > S.lastRenderedId);
      prev = d;
    });
    main.dataset.view = 'dm';
    main.innerHTML = html;
    if (list.length) S.lastRenderedId = list[list.length - 1].id;
    var ids = list.filter(function (d) { return d.to_id === S.me.id && !d.read_at; }).map(function (d) { return d.id; });
    if (ids.length) {
      var now = new Date().toISOString();
      S.dms.forEach(function (d) { if (ids.indexOf(d.id) >= 0) d.read_at = now; });
      sb.from('dm_messages').update({ read_at: now }).in('id', ids).then(function () { });
    }
  }

  /* ---------- questions ---------- */
  function questionsHTML() {
    var qs = S.messages.filter(function (m) { return m.kind === 'question'; });
    qs.sort(function (a, b) {
      return new Date(b.bumped_at || b.created_at) - new Date(a.bumped_at || a.created_at);
    });
    var counts = { all: qs.length, unattempted: 0, unanswered: 0, discussion: 0, answered: 0, forgotten: 0 };
    qs.forEach(function (q) { counts[statusOf(q.id)]++; });
    var filt = S.qFilter;
    var list = qs.filter(function (q) { return filt === 'all' || statusOf(q.id) === filt; });
    var chips = [['all', 'All'], ['unattempted', 'Unattempted'], ['unanswered', 'Unanswered'], ['discussion', 'In discussion'], ['answered', 'Answered'], ['forgotten', 'Forgotten']]
      .map(function (c) {
        return '<button class="chip ' + (filt === c[0] ? 'on' : '') + '" data-act="filter" data-f="' + c[0] + '">' + c[1] + ' · ' + counts[c[0]] + '</button>';
      }).join('');

    var html = '<div class="chips">' + chips + '</div>';
    if (!list.length) html += '<div class="sect" style="text-align:center;padding:30px">No questions here</div>';
    list.slice(0, S.qLimit).forEach(function (q) {
      var st = statusOf(q.id), a = answersOf(q.id).length;
      html += '<button class="qcard" data-act="open-q" data-id="' + q.id + '">' +
        '<div class="qtop"><span class="pill ' + st + '">' + label(st) + '</span><span class="ritem-r">' + ago(q.bumped_at || q.created_at) + '</span></div>' +
        '<div class="qbody">' + esc(q.body || 'photo') + '</div>' +
        '<div class="qfoot"><span>' + esc(mem(q.member_id).name) + '</span><span>' + (a ? a + ' answer' + (a > 1 ? 's' : '') : 'no answers') + '</span></div>' +
        '</button>';
    });
    if (list.length > S.qLimit) html += '<button class="loadmore" data-act="q-more">Show more (' + (list.length - S.qLimit) + ' more)</button>';
    return html;
  }

  function renderQuestionDetail() {
    var main = $('main');
    main.className = 'list';
    var q = S.byId.get(S.qOpen.id) || S.qOpen;
    var st = statusOf(q.id), ans = answersOf(q.id);
    var html = '<div class="qdetail">' +
      '<div class="qtop"><span class="pill ' + st + '">' + label(st) + '</span></div>' +
      (q.image_url ? '<img src="' + esc(q.image_url) + '" style="border-radius:10px;max-height:300px;margin-bottom:8px" data-act="lightbox" data-src="' + esc(q.image_url) + '" alt="">' : '') +
      '<div class="qbody">' + esc(q.body || '') + '</div>' +
      '<div class="qfoot">' + esc(mem(q.member_id).name) + ' · ' + fmtDay(q.created_at) + ' · ' + fmtTime(q.created_at) + '</div>' +
      '<div class="qmeta" style="margin-top:8px">' +
      rxOf(q.id).map(function (r) {
        return '<button class="rxchip ' + (r.mine ? 'mine' : '') + '" data-act="react" data-mid="' + q.id + '" data-emoji="' + esc(r.emoji) + '">' + esc(r.emoji) + ' ' + r.n + '</button>';
      }).join('') +
      '<button class="rxchip" data-act="pick" data-mid="' + q.id + '">+ react</button>' +
      '<button class="rxchip" data-act="bump" data-id="' + q.id + '">Bump</button>' +
      '</div></div>';

    html += '<div class="sect">' + (ans.length ? ans.length + ' answer' + (ans.length > 1 ? 's' : '') : 'No answers yet') + '</div>';
    ans.forEach(function (a) {
      html += '<div class="ans ' + (a.accepted ? 'accepted' : '') + '">' +
        '<div class="who" style="color:' + esc(mem(a.member_id).color) + '">' + esc(mem(a.member_id).name) + '</div>' +
        (a.image_url ? '<img src="' + esc(a.image_url) + '" style="border-radius:8px;max-height:220px;margin:4px 0" data-act="lightbox" data-src="' + esc(a.image_url) + '" alt="">' : '') +
        '<div class="txt">' + esc(a.body) + '</div>' +
        '<div class="foot"><span>' + fmtTime(a.created_at) + (a.accepted ? ' · ✅ accepted' : '') + '</span>' +
        '<span>' + rxOf(a.id).map(function (r) {
          return '<button class="rxchip ' + (r.mine ? 'mine' : '') + '" data-act="react" data-mid="' + a.id + '" data-emoji="' + esc(r.emoji) + '">' + esc(r.emoji) + ' ' + r.n + '</button>';
        }).join(' ') + ' <button class="rxchip" data-act="pick" data-mid="' + a.id + '">+ react</button></span></div>' +
        '</div>';
    });
    main.innerHTML = html;
    if (S.pickFor) {
      var p = document.createElement('div');
      p.className = 'picker';
      p.innerHTML = REACTIONS.map(function (e) {
        return '<button data-act="react" data-mid="' + S.pickFor + '" data-emoji="' + e + '">' + e + '</button>';
      }).join('');
      main.appendChild(p);
    }
  }

  /* ---------- people ---------- */
  function peopleHTML() {
    var stats = peopleStats().filter(function (s) { return s.member.active !== false; }).sort(function (a, b) { return b.asked - a.asked; });
    var head = isAdmin()
      ? '<button class="btn primary" data-act="admin-add">＋ Add member</button>'
      : '';
    var removed = isAdmin() ? S.members.filter(function (m) { return m.active === false; }) : [];
    var tail = '';
    if (removed.length) {
      tail = '<div class="sect">Removed from group</div>' + removed.map(function (m) {
        return '<button class="pcard" data-act="admin-restore" data-id="' + m.id + '">' +
          '<div class="av" style="background:#888">' + esc(initials(m.name)) + '</div>' +
          '<div class="ritem-main"><div class="ritem-t"><span>' + esc(m.name) + '</span><span class="ritem-r">tap to restore</span></div></div></button>';
      }).join('');
    }
    return head + stats.map(function (s) {
      return '<button class="pcard" data-act="open-person" data-id="' + s.member.id + '">' +
        '<div class="av" style="background:' + esc(s.member.color) + '">' + esc(initials(s.member.name)) + '</div>' +
        '<div class="ritem-main"><div class="ritem-t"><span>' + esc(s.member.name) + '</span><span class="ritem-r">' + (s.last ? ago(s.last) : '') + '</span></div>' +
        '<div class="stats">Asked <b>' + s.asked + '</b> · Answered <b>' + s.answered + '</b> · Reactions <b>' + s.rx + '</b></div></div></button>';
    }).join('') + tail;
  }

  function renderPerson() {
    var main = $('main');
    main.className = 'list';
    var u = mem(S.personOpen);
    var asked = S.messages.filter(function (m) { return m.kind === 'question' && m.member_id === u.id; });
    var answered = S.messages.filter(function (m) { return m.parent_id && m.member_id === u.id; });
    var rx = 0;
    S.reactions.forEach(function (r) {
      var msg = S.byId.get(r.message_id);
      if (msg && msg.member_id === u.id) rx++;
    });
    var html = '<div class="me-head"><div class="av" style="background:' + esc(u.color) + '">' + esc(initials(u.name)) + '</div>' +
      '<div><div style="font-weight:700;font-size:17px">' + esc(u.name) + '</div>' +
      '<div class="stats" style="font-size:12px;color:var(--muted)">' + (u.last_seen_at ? 'last seen ' + ago(u.last_seen_at) : '') + '</div></div></div>' +
      '<div class="statgrid"><div class="stat"><b>' + asked.length + '</b><span>asked</span></div>' +
      '<div class="stat"><b>' + answered.length + '</b><span>answered</span></div>' +
      '<div class="stat"><b>' + rx + '</b><span>reactions</span></div></div>' +
      '<button class="btn primary" data-act="dm-with" data-id="' + u.id + '">Message ' + esc(shortName(u.name)) + '</button>' +
      (isAdmin() && u.id !== S.me.id
        ? '<div class="sect">Admin</div>' +
          '<button class="btn" data-act="admin-switch" data-id="' + u.id + '">Switch to this profile</button>' +
          '<button class="btn" data-act="admin-toggle" data-id="' + u.id + '">' + (u.is_admin ? 'Remove admin' : 'Make admin') + '</button>' +
          '<button class="btn" data-act="admin-reset-pin" data-id="' + u.id + '">Reset their PIN</button>' +
          '<button class="btn danger" data-act="admin-remove" data-id="' + u.id + '">Remove from group</button>'
        : '') +
      (u.id === S.me.id && u.is_admin ? '<div class="sect">You are the admin</div>' : '');

    html += '<div class="sect">Questions asked</div>';
    if (!asked.length) html += '<div class="sect">none</div>';
    asked.slice().reverse().slice(0, 60).forEach(function (q) {
      var st = statusOf(q.id);
      html += '<button class="qcard" data-act="open-q" data-id="' + q.id + '"><div class="qtop"><span class="pill ' + st + '">' + label(st) + '</span><span class="ritem-r">' + ago(q.created_at) + '</span></div>' +
        '<div class="qbody">' + esc(q.body || 'photo') + '</div></button>';
    });

    html += '<div class="sect">Answers given</div>';
    if (!answered.length) html += '<div class="sect">none</div>';
    answered.slice().reverse().slice(0, 60).forEach(function (a) {
      html += '<button class="ans" data-act="open-q" data-id="' + a.parent_id + '" style="display:block;width:100%;text-align:left">' +
        '<div class="txt">' + esc(a.body) + '</div><div class="foot" style="font-size:10px;color:var(--muted);margin-top:3px">' + ago(a.created_at) + '</div></button>';
    });
    main.innerHTML = html;
  }

  /* ---------- me ---------- */
  function meHTML() {
    var u = S.me;
    var asked = S.messages.filter(function (m) { return m.kind === 'question' && m.member_id === u.id; }).length;
    var answered = S.messages.filter(function (m) { return m.parent_id && m.member_id === u.id; }).length;
    var rx = 0;
    S.reactions.forEach(function (r) {
      var msg = S.byId.get(r.message_id);
      if (msg && msg.member_id === u.id) rx++;
    });
    return '<div class="me-head"><div class="av" style="background:' + esc(u.color) + '">' + esc(initials(u.name)) + '</div>' +
      '<div><div style="font-weight:700;font-size:17px">' + esc(u.name) + '</div><div style="font-size:12px;color:var(--muted)">' + S.members.length + ' members in the group</div></div></div>' +
      '<div class="statgrid"><div class="stat"><b>' + asked + '</b><span>asked</span></div>' +
      '<div class="stat"><b>' + answered + '</b><span>answered</span></div>' +
      '<div class="stat"><b>' + rx + '</b><span>reactions</span></div></div>' +
      '<div class="sect">Data</div>' +
      '<button class="btn" data-act="export" data-what="questions">⬇ Export questions (CSV)</button>' +
      '<button class="btn" data-act="export" data-what="answers">⬇ Export answers (CSV)</button>' +
      '<button class="btn" data-act="export" data-what="people">⬇ Export people stats (CSV)</button>' +
      '<div class="sect">Theme</div>' +
      '<div class="seg">' +
      [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']].map(function (t) {
        return '<button class="' + (themePref() === t[0] ? 'on' : '') + '" data-act="theme" data-theme="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="sect">App</div>' +
      '<button class="btn primary" data-act="install">' + (deferredPrompt ? 'Install app' : 'Add to home screen') + '</button>' +
      '<button class="btn" data-act="notify">' +
      (typeof Notification !== 'undefined' && Notification.permission === 'granted' ? 'Notifications on ✓' : 'Enable notifications') + '</button>' +
      '<div class="sect">Settings</div>' +
      '<button class="btn" data-act="refresh-app">⟳ Refresh app (get latest update)</button>' +
      (isAdmin()
        ? '<button class="btn" data-act="switch">Switch user (admin)</button>'
        : '<button class="btn" data-act="signout">Sign out</button>') +
      '<div class="stamp">NEED TO STUDY! · ' + esc(CFG.VERSION) + '</div>';
  }

  /* ---------- join overlay ---------- */
  function renderJoin(adminMode) {
    var ov = $('overlay');
    ov.classList.remove('hidden');
    S.adminSwitch = !!adminMode;
    ov.innerHTML = '<div class="sheet"><h2>' + (S.adminSwitch ? 'Switch profile (admin)' : 'Who are you?') + '</h2>' +
      '<p>' + (S.adminSwitch
        ? 'Pick any profile. Admin can switch without a PIN.'
        : 'Pick your name. First time on a name? You will set a PIN so nobody else can post as you.') + '</p>' +
      '<div class="pick">' + activeMembers().map(function (m) {
        return '<button data-act="pick-me" data-id="' + m.id + '"><span class="av" style="background:' + esc(m.color) + '">' + esc(initials(m.name)) + '</span>' + esc(m.name) + (m.pin_hash ? ' 🔒' : '') + '</button>';
      }).join('') + '</div>' +
      (S.adminSwitch
        ? '<button class="btn" data-act="switch-cancel">Cancel</button>'
        : '<input id="newName" placeholder="New here? Type your name"><button class="btn primary" data-act="new-me">Add me</button>') +
      '</div>';
  }

  function askPin(member, mode) {
    var ov = $('overlay');
    ov.classList.remove('hidden');
    ov.innerHTML = '<div class="sheet">' +
      '<h2>' + (mode === 'verify' ? 'Enter your PIN' : 'Set a PIN for this name') + '</h2>' +
      '<p><b>' + esc(member.name) + '</b> — ' + (mode === 'verify' ? 'this name is locked.' : 'choose a 4–6 digit PIN so nobody else can post as you.') + '</p>' +
      '<input id="pinIn" type="password" inputmode="numeric" maxlength="6" placeholder="PIN">' +
      (mode === 'set' ? '<input id="pin2In" type="password" inputmode="numeric" maxlength="6" placeholder="Confirm PIN">' : '') +
      '<button class="btn primary" data-act="pin-submit" data-id="' + member.id + '" data-mode="' + mode + '">' + (mode === 'verify' ? 'Unlock' : 'Save PIN') + '</button>' +
      '<button class="btn" data-act="join-back">← Back</button></div>';
    setTimeout(function () { var i = $('pinIn'); if (i) i.focus(); }, 60);
  }

  function adminAddSheet() {
    var ov = $('overlay');
    ov.classList.remove('hidden');
    ov.innerHTML = '<div class="sheet"><h2>Add member</h2><p>They will set their own PIN on first sign-in.</p>' +
      '<input id="addName" placeholder="Name">' +
      '<button class="btn primary" data-act="admin-add-save">Add to group</button>' +
      '<button class="btn" data-act="overlay-close">Cancel</button></div>';
  }

  /* ---------- action sheet (long press) ---------- */
  function openActions(mid, kind) {
    pushNav();
    buzz(12);
    S.sheet = { mid: mid, kind: kind };
    renderSheet();
  }
  function renderSheet() {
    var el = $('sheet');
    if (!S.sheet) { el.classList.add('hidden'); el.innerHTML = ''; return; }
    if (S.sheet.type === 'media') {
      el.classList.remove('hidden');
      el.innerHTML = '<div class="sheet-backdrop" data-act="sheet-close"></div><div class="sheet-card tall">' + mediaSheetHTML() + '</div>';
      return;
    }
    if (S.sheet.type === 'dates') {
      el.classList.remove('hidden');
      el.innerHTML = '<div class="sheet-backdrop" data-act="sheet-close"></div><div class="sheet-card tall">' + datesSheetHTML() + '</div>';
      return;
    }
    var mid = S.sheet.mid, kind = S.sheet.kind;
    var m = kind === 'g' ? S.byId.get(mid) : S.dmById.get(mid);
    if (!m) { S.sheet = null; el.classList.add('hidden'); return; }
    var mine = kind === 'g' ? m.member_id === S.me.id : m.from_id === S.me.id;
    var who = kind === 'g' ? mem(m.member_id).name : (mine ? 'You' : mem(m.from_id).name);
    var readHtml = '';
    if (kind === 'g') {
      var readers = [], pending = [];
      S.members.forEach(function (u) {
        if (u.id === m.member_id) return;
        if (u.last_seen_at && new Date(u.last_seen_at) >= new Date(m.created_at)) readers.push(u); else pending.push(u);
      });
      readHtml = '<div class="readinfo">' +
        '<div><b>Read by (' + readers.length + '):</b> ' + (readers.length ? esc(readers.map(function (u) { return u.name; }).join(', ')) : 'no one yet') + '</div>' +
        '<div style="margin-top:4px"><b>Not yet (' + pending.length + '):</b> ' + (pending.length ? esc(pending.map(function (u) { return u.name; }).join(', ')) : 'everyone') + '</div>' +
        '</div>';
    } else if (mine) {
      readHtml = '<div class="readinfo">' + (m.read_at ? '<b>Read</b> ' + fmtDay(m.read_at) + ' ' + fmtTime(m.read_at) : '<b>Not read yet</b>') + '</div>';
    }
    var emojis = kind === 'g' ? REACTIONS : [];

    el.classList.remove('hidden');
    el.innerHTML = '<div class="sheet-backdrop" data-act="sheet-close"></div>' +
      '<div class="sheet-card">' +
      '<div class="sheet-head"><b>' + esc(who) + '</b><span>' + esc(snippet(m.body || (m.image_url ? 'Photo' : m.file_name || ''), 60)) + '</span></div>' + readHtml +
      (emojis.length ? '<div class="sheet-emojis">' + emojis.map(function (e) {
        var on = rxOf(mid).some(function (r) { return r.emoji === e && r.mine; });
        return '<button class="' + (on ? 'on' : '') + '" data-act="react" data-mid="' + mid + '" data-emoji="' + e + '">' + e + '</button>';
      }).join('') + '</div>' : '') +
      '<div class="sheet-actions">' +
      '<button data-act="sheet-reply">↩︎ Reply</button>' +
      (m.body ? '<button data-act="sheet-copy">⧉ Copy text</button>' : '') +
      (mine && kind === 'g' ? '<button class="danger" data-act="sheet-delete">🗑 Delete</button>' : '') +
      '</div></div>';
  }

  /* ---------- gestures: swipe to reply, long press to react ---------- */
  var press = null;

  function bubbleFrom(target) {
    return target && target.closest ? target.closest('.bub') : null;
  }
  function inChat() {
    return S.tab === 'chats' && (S.chatView === 'group' || S.chatView === 'dm');
  }

  document.addEventListener('pointerdown', function (e) {
    if (!inChat() || e.button > 0) return;
    var bub = bubbleFrom(e.target);
    if (!bub || !bub.getAttribute('data-mid')) return;
    if (e.target.closest('[data-act]') && !e.target.closest('.bub')) return;
    press = {
      mid: parseInt(bub.getAttribute('data-mid'), 10),
      kind: bub.getAttribute('data-mk') || 'g',
      x: e.clientX, y: e.clientY, el: bub, row: bub.closest('.row'),
      dir: bub.closest('.row').classList.contains('me') ? -1 : 1,
      moved: false, armed: false, long: false, dx: 0
    };
    press.timer = setTimeout(function () {
      if (!press || press.moved) return;
      press.long = true;
      openActions(press.mid, press.kind);
    }, 450);
  }, { passive: true });

  document.addEventListener('pointermove', function (e) {
    if (!press) return;
    var dx = e.clientX - press.x, dy = e.clientY - press.y;
    var d = dx * press.dir;   // right for others' bubbles, left for own
    if (!press.moved && d > 8 && Math.abs(dx) > Math.abs(dy)) {
      press.moved = true; clearTimeout(press.timer);
    }
    if (press.moved && d > 0) {
      press.dx = Math.min(d, 84);
      press.el.style.transition = 'none';
      press.el.style.transform = 'translateX(' + (press.dx * press.dir) + 'px)';
      var armed = press.dx > 46;
      if (armed !== press.armed) { press.armed = armed; press.row.classList.toggle('swipe-armed', armed); if (armed) buzz(8); }
    }
  }, { passive: true });

  function endPress() {
    if (!press) return;
    clearTimeout(press.timer);
    var p = press; press = null;
    if (p.moved) {
      p.el.style.transition = 'transform .18s ease';
      p.el.style.transform = '';
      if (p.row) p.row.classList.remove('swipe-armed');
      setTimeout(function () { if (p.el) p.el.style.transition = ''; }, 200);
      if (p.armed) startReply(p.mid, p.kind);
    }
  }
  document.addEventListener('pointerup', endPress);
  document.addEventListener('pointercancel', endPress);

  document.addEventListener('contextmenu', function (e) {
    if (!inChat()) return;
    var bub = bubbleFrom(e.target);
    if (!bub || !bub.getAttribute('data-mid')) return;
    e.preventDefault();
    openActions(parseInt(bub.getAttribute('data-mid'), 10), bub.getAttribute('data-mk') || 'g');
  });

  function startReply(mid, kind) {
    var m = kind === 'g' ? S.byId.get(mid) : S.dmById.get(mid);
    if (!m) return;
    var who = kind === 'g' ? mem(m.member_id).name : (m.from_id === S.me.id ? 'You' : mem(m.from_id).name);
    S.replyTo = { id: mid, kind: kind, who: who, snippet: snippet(m.body || (m.image_url ? 'Photo' : ''), 60) };
    S.sheet = null; renderSheet();
    renderStrips();
    var ta = $('msgIn'); if (ta) ta.focus();
  }

  function jumpTo(mid, kind) {
    var main = $('main');
    var el = main.querySelector('.bub[data-mid="' + mid + '"][data-mk="' + kind + '"]');
    if (!el) { toast('Message is older than the loaded chat'); return; }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('flash');
    setTimeout(function () { el.classList.remove('flash'); }, 1200);
  }


  /* ---------- search ---------- */
  function dmList() {
    return S.dms.filter(function (d) {
      return (d.from_id === S.me.id && d.to_id === S.dmWith) || (d.from_id === S.dmWith && d.to_id === S.me.id);
    });
  }
  function hl(text, tokens) {
    var out = esc(text);
    tokens.forEach(function (t) {
      try {
        var re = new RegExp('(' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
        out = out.replace(re, '<mark>$1</mark>');
      } catch (e) { }
    });
    return out;
  }
  function openSearch() {
    pushNav();
    var ov = $('searchOverlay');
    ov.classList.remove('hidden');
    $('searchIn').value = '';
    $('searchResults').innerHTML = '<div class="sect">Type to search — partial words, any case</div>';
    setTimeout(function () { $('searchIn').focus(); }, 60);
  }
  function closeSearch() { $('searchOverlay').classList.add('hidden'); }

  function runSearch(q) {
    var tokens = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    var el = $('searchResults');
    if (!tokens.length) { el.innerHTML = '<div class="sect">Type to search — partial words, any case</div>'; return; }
    var pool = S.chatView === 'dm' ? dmList() : S.messages;
    var res = [];
    for (var i = pool.length - 1; i >= 0 && res.length < 80; i--) {
      var m = pool[i];
      if (m.deleted) continue;
      var hay = ((m.body || '') + ' ' + (m.file_name || '')).toLowerCase();
      var ok = true;
      for (var t = 0; t < tokens.length; t++) if (hay.indexOf(tokens[t]) < 0) { ok = false; break; }
      if (ok) res.push(m);
    }
    if (!res.length) { el.innerHTML = '<div class="sect">No matches</div>'; return; }
    el.innerHTML = '<div class="sect">' + res.length + (res.length === 80 ? '+' : '') + ' result' + (res.length === 1 ? '' : 's') + '</div>' +
      res.map(function (m) {
        var who = S.chatView === 'dm'
          ? (m.from_id === S.me.id ? 'You' : mem(m.from_id).name)
          : mem(m.member_id).name;
        var txt = m.body || m.file_name || (m.image_url ? 'Photo' : '');
        return '<button class="sres" data-act="search-go" data-id="' + m.id + '">' +
          '<div class="sres-top"><b>' + esc(who) + '</b><span>' + fmtDay(m.created_at) + ' · ' + fmtTime(m.created_at) + '</span></div>' +
          '<div class="sres-txt">' + hl(snippet(txt, 150), tokens) + '</div></button>';
      }).join('');
  }

  function jumpToMessageId(id) {
    if (S.chatView === 'dm') {
      var e0 = document.querySelector('#main .bub[data-mk="d"][data-mid="' + id + '"]');
      if (e0) { e0.scrollIntoView({ block: 'center' }); e0.classList.add('flash'); setTimeout(function () { e0.classList.remove('flash'); }, 1200); }
      return;
    }
    var idx = -1, total = S.messages.length;
    for (var i = 0; i < total; i++) if (S.messages[i].id === id) { idx = i; break; }
    if (idx < 0) return;
    if (idx < total - S.chatLimit) { S.chatLimit = total - idx + 10; render(); }
    setTimeout(function () {
      var el = document.querySelector('#main .bub[data-mk="g"][data-mid="' + id + '"]');
      if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(function () { el.classList.remove('flash'); }, 1200); }
    }, 70);
  }

  /* ---------- media & files sheet ---------- */
  function openMediaSheet() { pushNav(); S.sheet = { type: 'media' }; renderSheet(); }
  function openDatesSheet() { pushNav(); S.sheet = { type: 'dates' }; renderSheet(); }

  function mediaSheetHTML() {
    var pool = S.chatView === 'dm' ? dmList() : S.messages;
    var imgs = [], files = [];
    pool.forEach(function (m) {
      if (m.deleted) return;
      if (m.image_url) imgs.push(m);
      else if (m.file_url) {
        if ((m.file_type || '').indexOf('image/') === 0) imgs.push(m); else files.push(m);
      }
    });
    imgs.reverse(); files.reverse();
    var html = '<div class="sheet-head"><b>Media</b><span>' + imgs.length + ' photos · ' + files.length + ' files</span><button class="sheet-x" data-act="sheet-close">&#10005;</button></div>';
    if (imgs.length) {
      html += '<div class="mgrid">' + imgs.map(function (m) {
        var src = m.image_url || m.file_url;
        return '<button class="mcell" data-act="lightbox" data-src="' + esc(src) + '"><img src="' + esc(src) + '" loading="lazy" alt=""></button>';
      }).join('') + '</div>';
    }
    if (files.length) {
      html += '<div class="sect">Files & voice</div>' + files.map(function (m) {
        var isVoice = (m.file_type || '').indexOf('audio/') === 0;
        return '<a class="frow" href="' + esc(m.file_url) + '" target="_blank" rel="noopener" download="' + esc(m.file_name || '') + '">' +
          '<span class="doc-ic sm">' + (isVoice ? '🎤' : esc(docExt(m.file_name))) + '</span>' +
          '<span class="doc-meta"><b>' + esc(m.file_name || 'File') + '</b><i>' + esc(mem(m.member_id || m.from_id).name) + ' · ' + fmtDay(m.created_at) + '</i></span></a>';
      }).join('');
    }
    if (!imgs.length && !files.length) html += '<div class="sect">Nothing shared yet</div>';
    return html;
  }

  /* ---------- jump to date sheet ---------- */
  function datesSheetHTML() {
    var pool = S.chatView === 'dm' ? dmList() : S.messages;
    var days = [], seen = {};
    pool.forEach(function (m, i) {
      var k = dayKey(m.created_at);
      if (!seen[k]) { seen[k] = { key: k, label: fmtDay(m.created_at), count: 0, idx: i }; days.push(seen[k]); }
      seen[k].count++;
    });
    days.reverse();
    return '<div class="sheet-head"><b>Jump to date</b><span>' + days.length + ' days of chat</span><button class="sheet-x" data-act="sheet-close">&#10005;</button></div>' +
      '<div class="dlist">' + days.map(function (d) {
        return '<button class="drow" data-act="date-go" data-idx="' + d.idx + '"><b>' + esc(d.label) + '</b><span>' + d.count + ' messages</span></button>';
      }).join('') + '</div>';
  }

  /* ---------- fast scroll scrubber ---------- */
  var scrubbing = false;
  function visibleRowDate() {
    var main = $('main');
    var rows = main.querySelectorAll('.row');
    if (!rows.length) return '';
    var top = main.scrollTop + 10, lo = 0, hi = rows.length - 1, ans = 0;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (rows[mid].offsetTop <= top) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    var bub = rows[ans].querySelector('.bub');
    var id = bub && parseInt(bub.getAttribute('data-mid'), 10);
    var m = S.chatView === 'dm' ? S.dmById.get(id) : S.byId.get(id);
    return m ? fmtDay(m.created_at) : '';
  }
  function scrubTo(clientY) {
    var tr = $('scrubTrack');
    if (!tr) return;
    var r = tr.getBoundingClientRect();
    var main = $('main');
    var f = Math.max(0, Math.min(1, (clientY - r.top) / Math.max(1, r.height)));
    main.scrollTop = f * (main.scrollHeight - main.clientHeight);
    var lbl = $('scrubLabel');
    lbl.textContent = visibleRowDate();
    lbl.classList.add('show');
  }
  function updateScrubber() {
    var sc = $('scrubber'); if (!sc) return;
    var chat = S.tab === 'chats' && (S.chatView === 'group' || S.chatView === 'dm');
    var total = S.chatView === 'dm' ? S.dms.length : S.messages.length;
    if (!chat || total < 30) { sc.classList.add('hidden'); return; }
    sc.classList.remove('hidden');
    var main = $('main');
    var max = main.scrollHeight - main.clientHeight;
    var f = max > 0 ? main.scrollTop / max : 1;
    var tr = $('scrubTrack'), th = $('scrubThumb');
    if (tr && th) th.style.top = (f * Math.max(0, tr.clientHeight - th.offsetHeight)) + 'px';
  }

  /* ---------------- history / back ---------------- */
  function pushNav() { try { history.pushState({ nts: 1 }, ''); } catch (e) { } }
  function handleBack() {
    if (S.sheet) { S.sheet = null; renderSheet(); return; }
    if (!$('searchOverlay').classList.contains('hidden')) { closeSearch(); return; }
    if (S.tab === 'chats' && S.chatView !== 'list') { S.chatView = 'list'; S.dmWith = null; S.replyTo = null; renderStrips(); render(); return; }
    if (S.tab === 'questions' && S.qOpen) { S.qOpen = null; render(); return; }
    if (S.tab === 'people' && S.personOpen) { S.personOpen = null; render(); return; }
    if (S.tab !== 'chats') { S.tab = 'chats'; render(); return; }
  }
  window.addEventListener('popstate', function () { handleBack(); });

  /* ---------------- auto update check ---------------- */
  var updateShown = false;
  function showUpdateBar(v) {
    if (updateShown) return;
    updateShown = true;
    var bar = $('updateBar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'updateBar'; document.body.appendChild(bar); }
    bar.classList.remove('hidden');
    bar.innerHTML = 'New version ready <button data-act="do-update">Update</button>';
  }
  function checkUpdate() {
    if (!window.fetch) return;
    fetch('config.js?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.text(); })
      .then(function (txt) {
        var m = /VERSION:\s*'([^']+)'/.exec(txt);
        if (m && m[1] !== CFG.VERSION) showUpdateBar(m[1]);
      })
      .catch(function () { });
  }
  setInterval(checkUpdate, 60000);
  setTimeout(checkUpdate, 3000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      checkUpdate();
      try { navigator.serviceWorker.getRegistration().then(function (r) { if (r) r.update(); }); } catch (e) { }
    }
  });

  /* ---------------- events ---------------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    var id = el.getAttribute('data-id');
    var mid = el.getAttribute('data-mid');

    if (act === 'tab') { if (el.getAttribute('data-tab') !== S.tab) pushNav(); S.replyTo = null; S.tab = el.getAttribute('data-tab'); S.qOpen = null; S.personOpen = null; S.chatView = 'list'; S.dmWith = null; S.pickFor = null; S.sheet = null; renderSheet(); render(); return; }
    if (act === 'back') { history.back(); return; }
    if (act === 'open-group') {
      pushNav();
      S.replyTo = null;
      S.chatView = 'group';
      S.seenBoundary = S.me.last_seen_at;
      S.chatLimit = Math.max(60, S.chatLimit);
      S.lastRenderedId = S.messages.length ? S.messages[S.messages.length - 1].id : 0;
      markSeen(); render(); return;
    }
    if (act === 'open-dm') { pushNav(); S.replyTo = null; S.chatView = 'dm'; S.dmWith = parseInt(id, 10); S.lastRenderedId = 0; render(); return; }
    if (act === 'dm-with') { pushNav(); S.tab = 'chats'; S.chatView = 'dm'; S.dmWith = parseInt(id, 10); S.personOpen = null; S.lastRenderedId = 0; render(); return; }
    if (act === 'open-q') { pushNav(); S.tab = 'questions'; S.qOpen = S.byId.get(parseInt(id, 10)) || null; render(); return; }
    if (act === 'filter') { S.qFilter = el.getAttribute('data-f'); S.qLimit = 80; render(); return; }
    if (act === 'q-more') { S.qLimit += 80; render(); return; }
    if (act === 'load-older') { S.chatLimit += 100; render(); return; }
    if (act === 'open-person') { pushNav(); S.tab = 'people'; S.personOpen = parseInt(id, 10); render(); return; }
    if (act === 'pick') { S.pickFor = parseInt(mid, 10); render(true); return; }
    if (act === 'react') { toggleReaction(parseInt(mid, 10), el.getAttribute('data-emoji')); return; }
    if (act === 'bump') { bumpQuestion(parseInt(id, 10)); return; }
    if (act === 'export') { exportCSV(el.getAttribute('data-what')); return; }
    if (act === 'open-search') { openSearch(); return; }
    if (act === 'search-close') { closeSearch(); return; }
    if (act === 'search-go') { closeSearch(); jumpToMessageId(parseInt(id, 10)); return; }
    if (act === 'open-media') { openMediaSheet(); return; }
    if (act === 'open-dates') { openDatesSheet(); return; }
    if (act === 'date-go') {
      var didx = parseInt(el.getAttribute('data-idx'), 10);
      S.sheet = null; renderSheet();
      if (S.chatView === 'dm') { render(); }
      else {
        var dtotal = S.messages.length;
        S.chatLimit = Math.max(S.chatLimit, dtotal - didx + 5);
        render();
        (function (idx) {
          setTimeout(function () {
            var tgt = S.messages[idx];
            var e2 = tgt && document.querySelector('#main .bub[data-mk="g"][data-mid="' + tgt.id + '"]');
            if (e2) { e2.scrollIntoView({ block: 'start' }); e2.classList.add('flash'); setTimeout(function () { e2.classList.remove('flash'); }, 1200); }
          }, 70);
        })(didx);
      }
      return;
    }
    if (act === 'mic') { if (S.recording) stopRec(); else startRec(); return; }
    if (act === 'theme') { localStorage.setItem('nts_theme', el.getAttribute('data-theme')); applyTheme(); render(true); return; }
    if (act === 'do-update' || act === 'refresh-app') { location.reload(); return; }
    if (act === 'notify') { askNotifications(); return; }
    if (act === 'install') {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function () { deferredPrompt = null; render(true); });
      } else {
        toast('Browser menu → Add to Home screen');
      }
      return;
    }
    if (act === 'switch') { if (!isAdmin()) return; S.me = null; localStorage.removeItem('nts_me'); renderJoin(true); return; }
    if (act === 'signout') { S.me = null; localStorage.removeItem('nts_me'); renderJoin(false); return; }
    if (act === 'join-back') { S.adminSwitch = false; renderJoin(false); return; }
    if (act === 'switch-cancel') { S.adminSwitch = false; $('overlay').classList.add('hidden'); S.me = S.members.filter(function (x) { return x.id === parseInt(localStorage.getItem('nts_me'), 10); })[0] || S.me; render(); return; }
    if (act === 'overlay-close') { $('overlay').classList.add('hidden'); return; }
    if (act === 'pick-me') {
      var mm = S.members.filter(function (x) { return x.id === parseInt(id, 10); })[0];
      if (!mm) return;
      if (S.adminSwitch) { loginAs(mm); return; }
      if (mm.pin_hash) askPin(mm, 'verify'); else askPin(mm, 'set');
      return;
    }
    if (act === 'pin-submit') {
      var pid = parseInt(id, 10);
      var pm = S.members.filter(function (x) { return x.id === pid; })[0];
      var pin = ($('pinIn') && $('pinIn').value || '').trim();
      if (!pm) return;
      if (pin.length < 4) { toast('PIN must be at least 4 digits'); return; }
      if (el.getAttribute('data-mode') === 'set') {
        var pin2 = ($('pin2In') && $('pin2In').value || '').trim();
        if (pin !== pin2) { toast('PINs do not match'); return; }
        hashPin(pin, pm.id).then(function (h) {
          return sb.from('members').update({ pin_hash: h }).eq('id', pm.id);
        }).then(function (res) {
          if (res && res.error) { toast('Could not save PIN: ' + res.error.message); return; }
          pm.pin_hash = 'set';
          loginAs(pm);
        });
      } else {
        hashPin(pin, pm.id).then(function (h) {
          if (h === pm.pin_hash) loginAs(pm); else toast('Wrong PIN');
        });
      }
      return;
    }
    if (act === 'admin-add') { adminAddSheet(); return; }
    if (act === 'admin-add-save') {
      var nm = ($('addName') && $('addName').value || '').trim();
      if (!nm) { toast('Type a name'); return; }
      var palette = ['#1f8a70', '#2d6cdf', '#c0392b', '#8e44ad', '#d68910', '#16a085', '#c2185b', '#5d4037', '#00796b', '#455a64'];
      sb.from('members').insert({ name: nm, color: palette[S.members.length % palette.length], active: true, is_admin: false })
        .select().single().then(function (res) {
          if (res.error) { toast('Could not add: ' + res.error.message); return; }
          S.members.push(res.data);
          $('overlay').classList.add('hidden');
          toast(nm + ' added');
          render(true);
        });
      return;
    }
    if (act === 'admin-remove') {
      var rid = parseInt(id, 10);
      sb.from('members').update({ active: false }).eq('id', rid).then(function (res) {
        if (res.error) { toast('Failed'); return; }
        S.members.forEach(function (m) { if (m.id === rid) m.active = false; });
        toast('Removed from group');
        S.personOpen = null;
        if (S.dmWith === rid) { S.dmWith = null; S.chatView = 'list'; }
        render();
      });
      return;
    }
    if (act === 'admin-restore') {
      var sid = parseInt(id, 10);
      sb.from('members').update({ active: true }).eq('id', sid).then(function (res) {
        if (res.error) { toast('Failed'); return; }
        S.members.forEach(function (m) { if (m.id === sid) m.active = true; });
        toast('Restored');
        render(true);
      });
      return;
    }
    if (act === 'admin-toggle') {
      var tid = parseInt(id, 10);
      var tm = S.members.filter(function (x) { return x.id === tid; })[0];
      if (!tm) return;
      var next = !tm.is_admin;
      sb.from('members').update({ is_admin: next }).eq('id', tid).then(function (res) {
        if (res.error) { toast('Failed'); return; }
        tm.is_admin = next;
        toast(next ? 'Now admin' : 'Admin removed');
        render(true);
      });
      return;
    }
    if (act === 'admin-reset-pin') {
      var qid = parseInt(id, 10);
      sb.from('members').update({ pin_hash: null }).eq('id', qid).then(function (res) {
        if (res.error) { toast('Failed'); return; }
        S.members.forEach(function (m) { if (m.id === qid) m.pin_hash = null; });
        toast('PIN cleared — they will set a new one on next sign-in');
      });
      return;
    }
    if (act === 'admin-switch') {
      var wid = parseInt(id, 10);
      var wm = S.members.filter(function (x) { return x.id === wid; })[0];
      if (wm) { S.personOpen = null; S.tab = 'chats'; loginAs(wm); }
      return;
    }
    if (act === 'new-me') {
      var name = ($('newName') && $('newName').value || '').trim();
      if (!name) { toast('Type your name first'); return; }
      sb.from('members').insert({ name: name, color: '#1f8a70', active: true }).select().single().then(function (res) {
        if (res.error) { toast('Could not add: ' + res.error.message); return; }
        S.members.push(res.data);
        askPin(res.data, 'set');
      });
      return;
    }
    if (act === 'send') {
      var ta = $('msgIn');
      if (!ta) return;
      var mode = el.getAttribute('data-mode');
      if (mode === 'dm') sendDm(ta.value);
      else if (mode === 'answer' && S.qOpen) sendGroup(ta.value, S.qOpen.id);
      else sendGroup(ta.value, null);
      return;
    }
    if (act === 'clear-img') { S.pendingImage = null; renderStrips(); return; }
    if (act === 'lightbox') { openLightbox(el.getAttribute('data-src')); return; }
    if (act === 'cancel-reply') { S.replyTo = null; renderStrips(); return; }
    if (act === 'scroll-bottom') { var mn = $('main'); mn.scrollTo({ top: mn.scrollHeight, behavior: 'smooth' }); return; }
    if (act === 'jump') { jumpTo(parseInt(el.getAttribute('data-jump'), 10), el.getAttribute('data-kind')); return; }
    if (act === 'sheet-close') { S.sheet = null; renderSheet(); return; }
    if (act === 'sheet-reply') { if (S.sheet) startReply(S.sheet.mid, S.sheet.kind); return; }
    if (act === 'sheet-copy') {
      if (S.sheet) {
        var mm2 = S.sheet.kind === 'g' ? S.byId.get(S.sheet.mid) : S.dmById.get(S.sheet.mid);
        if (mm2 && navigator.clipboard) navigator.clipboard.writeText(mm2.body || '').then(function () { toast('Copied'); });
      }
      S.sheet = null; renderSheet(); return;
    }
    if (act === 'sheet-delete') {
      if (S.sheet) deleteMessage(S.sheet.mid);
      S.sheet = null; renderSheet(); return;
    }
  });

  document.addEventListener('change', function (e) {
    if (e.target.id === 'fileIn') {
      var f = e.target.files && e.target.files[0];
      if (f) { S.pendingImage = f; renderStrips(); }
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.target && e.target.id === 'msgIn' && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      var btn = $('sendBtn');
      if (btn) btn.click();
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'searchIn') { runSearch(e.target.value); return; }
    if (e.target && e.target.id === 'msgIn') {
      e.target.style.height = 'auto';
      e.target.style.height = Math.min(110, e.target.scrollHeight) + 'px';
      setTyping(!!e.target.value.trim());
      clearTimeout(typingTimer);
      typingTimer = setTimeout(function () { setTyping(false); }, 2500);
    }
  });

  /* ---------------- scroll helpers ---------------- */
  function updateScrollBtn() {
    var btn = $('scrollBtn'), main = $('main');
    if (!btn) return;
    var chat = S.tab === 'chats' && (S.chatView === 'group' || S.chatView === 'dm');
    var far = main.scrollHeight - main.scrollTop - main.clientHeight > 260;
    if (chat && far) btn.classList.remove('hidden'); else btn.classList.add('hidden');
    updateScrubber();
  }
  document.addEventListener('scroll', function (e) {
    if (e.target && e.target.id === 'main') { updateScrollBtn(); updateScrubber(); }
  }, true);

  document.addEventListener('pointerdown', function (e) {
    if (!inChat()) return;
    if (!e.target.closest || !e.target.closest('#scrubber')) return;
    if (S.chatLimit < S.messages.length) { S.chatLimit = S.messages.length; render(true); }
    scrubbing = true;
    scrubTo(e.clientY);
    e.preventDefault();
  });
  document.addEventListener('pointermove', function (e) { if (scrubbing) scrubTo(e.clientY); });
  document.addEventListener('pointerup', function () {
    if (!scrubbing) return;
    scrubbing = false;
    var l = $('scrubLabel');
    if (l) setTimeout(function () { l.classList.remove('show'); }, 900);
  });

  function openLightbox(src) {
    var lb = document.createElement('div');
    lb.id = 'lightbox';
    lb.innerHTML = '<img src="' + esc(src) + '" alt="">';
    lb.onclick = function () { lb.remove(); };
    document.body.appendChild(lb);
  }

  /* ---------------- boot ---------------- */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        try { reg.update(); } catch (e) { }
      }).catch(function () { });
    });
    navigator.serviceWorker.addEventListener('message', function (e) {
      if (e.data && e.data.type === 'nts-reload') location.reload();
    });
  }
  applyTheme();
  render();
  loadAll().then(function () {
    subscribe();
    initPresence();
    refreshPushState();
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') subscribePush();
    setInterval(function () { if (S.tab === 'chats' && S.chatView === 'group') markSeen(); }, 60000);
  }).catch(function (e) {
    $('main').innerHTML = '<div class="sect" style="padding:30px;text-align:center">Could not load: ' + esc(e.message || e) + '</div>';
  });
})();
