// GroundLink Service Worker
// index.html: network-first, 5 minute cache max
// Mapbox libraries: cache-first (they never change)
// Firebase + map tiles: always network

// Cache name auto-versions from the ?v=<build> query the page registers us with, so every
// deploy gets a brand-new cache and the activate handler purges all the old ones. This is
// what stops an installed PWA from getting stuck on an old build.
const SW_V = (function(){ try { return new URL(self.location).searchParams.get('v') || '12'; } catch (e) { return '12'; } })();
const CACHE = 'groundlink-' + SW_V;
const NAV_TIMEOUT_MS = 3500; // fall back to the cached page if the network is slower than this
const MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes
// 986: the app page, kept across builds. It is not tied to one build's cache, because the page
// is what tells the phone a newer build exists -- dropping it on every update would make the
// first open after each deploy a slow one again.
const PAGE_CACHE = 'gl-page';
function _buildOf(html) { var m = /var APP_BUILD = (\d+);/.exec(html || ''); return m ? +m[1] : 0; }

const CACHE_FOREVER = [
  'https://api.mapbox.com/mapbox-gl-js/v3.3.0/mapbox-gl.css',
  'https://api.mapbox.com/mapbox-gl-js/v3.3.0/mapbox-gl.js'
];

const ALWAYS_NETWORK = [
  'firebaseio.com',
  'googleapis.com',
  'gstatic.com',
  'mapbox.com'  // tiles and API calls — not the library files above
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(CACHE_FOREVER)
        // Also precache the home page so there's always an offline fallback.
        .then(() => c.add(new Request('/', { cache: 'reload' })).catch(function(){})))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(function(k){ return k !== CACHE && k.indexOf('gltiles_') !== 0 && k !== 'gl-offline-tiles' && k !== PAGE_CACHE && k !== 'gl-meta'; }).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Let the page tell a waiting worker to take over immediately (used by the in-app updater).
self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

// Saved map pictures (Offline Photo): any gltiles_* cache, or the old single cache.
async function _savedTile(u) {
  try { var any = await caches.match(u); if (any) return any; } catch (e) {}
  return null;
}
// 1075: the piece of a saved wider-zoom picture that covers this tile, enlarged to full size.
async function _stretchedTile(u) {
  var m = /\/tile\/(\d+)\/(\d+)\/(\d+)(\?.*)?$/.exec(u);
  if (!m || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  var z = +m[1], y = +m[2], x = +m[3];
  for (var dz = 1; dz <= 7 && z - dz >= 0; dz++) {
    var pz = z - dz, px = x >> dz, py = y >> dz;
    var hit = await _savedTile(u.slice(0, m.index) + '/tile/' + pz + '/' + py + '/' + px);
    if (!hit) continue;
    var bmp = await createImageBitmap(await hit.blob());
    var part = bmp.width / (1 << dz), sx = (x - (px << dz)) * part, sy = (y - (py << dz)) * part;
    var cv = new OffscreenCanvas(256, 256), cx = cv.getContext('2d');
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(bmp, sx, sy, part, part, 0, 0, 256, 256);
    var blob = await cv.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    return new Response(blob, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' } });
  }
  return null;
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  const href = e.request.url;

  // DOWNLOADS NEVER GO THROUGH THE SERVICE WORKER.
  //
  // Reported 2026-10-10: a new Android phone tapped "Install the Android app" and nothing
  // happened -- nothing in Chrome's download tray either, while the server returned the file
  // correctly (200, 4.5 MB, application/vnd.android.package-archive). The catch-all handler
  // at the bottom of this file was answering the request, and two things go wrong when it
  // does. A download started by <a download> that is served from a ServiceWorker can lose its
  // Content-Disposition filename and be dropped silently by Chrome, and the generic branch
  // ALSO does `clone.blob()` on the way past, buffering the entire 4.5 MB APK into the app
  // cache on every single tap.
  //
  // Returning without calling respondWith() hands the request back to the browser, which
  // fetches and saves it natively -- the behaviour it had before this app was a PWA at all.
  if (/\.(apk|aab|ipa|zip|gpx|csv)$/i.test(url.pathname) || url.searchParams.has('dl')) return;
  // Range requests are for media seeking and partial downloads. A SW that answers one with a
  // full 200 body breaks the player (or the resume) outright; let those through too.
  if (e.request.headers.get('range')) return;

  // Offline-downloaded map tiles (USGS National Map) — serve from the offline-tiles
  // cache first so a downloaded hunting area works with NO signal; otherwise fall
  // through to the network (un-downloaded areas still load online).
  if (url.hostname.indexOf('basemap.nationalmap.gov') !== -1) {
    // 1076: ?saved=1 is the saved-pictures layer under every map. Answer from the phone only --
    // the saved picture, or a wider one enlarged -- and never touch the network.
    if (url.searchParams.has('saved')) {
      e.respondWith((async function () {
        var bare = e.request.url.replace(/\?.*$/, '');
        try { var h = await _savedTile(bare); if (h) return h; } catch (e2) {}
        try { var up = await _stretchedTile(bare); if (up) return up; } catch (e3) {}
        return new Response('', { status: 404 });
      })());
      return;
    }
    e.respondWith((async function() {
      try { var hit = await _savedTile(e.request.url); if (hit) return hit; } catch (e2) {}
      // 1075: zoomed in past what was saved, or outside it, with no or weak signal, the map went
      // black (Jace, Apalachicola NF, 2026-11-24). Give the network 6 s; then stretch the nearest
      // saved picture from a wider zoom. Blurry beats black.
      try {
        return await Promise.race([
          fetch(e.request).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r; }),
          new Promise(function (_, rej) { setTimeout(function () { rej(new Error('slow')); }, 6000); })
        ]);
      } catch (err) {
        try { var up = await _stretchedTile(e.request.url); if (up) return up; } catch (e3) {}
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  // Mapbox libraries — cache forever, they never change
  if (CACHE_FOREVER.includes(href)) {
    e.respondWith(
      caches.match(e.request).then(cached => cached || fetch(e.request))
    );
    return;
  }

  // Firebase, map tiles, API — always network, no caching
  if (ALWAYS_NETWORK.some(h => url.hostname.includes(h))) {
    e.respondWith(fetch(e.request));
    return;
  }

  // 986: THE APP PAGE ('/' with any query) opens from the copy on the phone at once, every
  // time, and the newest page is fetched behind it. Before this, every open waited on a
  // 630 KB download (2.1 MB unpacked) because the server marks the page no-store -- on one bar
  // in the woods that was most of the wait. When the fetch brings a different build, the open
  // pages are told, and one that was opened in the last few seconds switches to it.
  if (e.request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')) {
    var nativeNav = false;
    try { nativeNav = /GroundLinkNative/i.test(e.request.headers.get('user-agent') || ''); } catch (e4) {}
    var fresh = fetch(e.request, { cache: 'no-store' }).then(async function (resp) {
      try {
        if (!resp || !resp.ok) return resp;
        var text = await resp.clone().text();
        var b = _buildOf(text);
        if (!b) return resp;                      // not the app page (an error page) -- never keep it
        var c = await caches.open(PAGE_CACHE);
        var old = await c.match('/');
        var oldB = old ? _buildOf(await old.text()) : 0;
        await c.put('/', new Response(text, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
        if (oldB && b !== oldB) {
          var list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
          list.forEach(function (cl) { try { cl.postMessage({ type: 'gl-new-build', build: b }); } catch (e3) {} });
        }
      } catch (e2) {}
      return resp;
    });
    e.waitUntil(fresh.catch(function () {}));
    e.respondWith((async function () {
      // The Android WebView must not stay on a cached older build after a ducking fix
      // ships. LOAD_NO_CACHE on the WebView does not bypass this worker, so native
      // navigations are network-first. Browser/PWA opens still use the saved page.
      if (nativeNav) {
        try { return await fresh; } catch (err) {
          var cachedNative = null;
          try { cachedNative = await (await caches.open(PAGE_CACHE)).match('/'); } catch (e5) {}
          return cachedNative || new Response('Offline — open GroundLink again once you have signal.', { status: 503 });
        }
      }
      var have = null;
      try { have = await (await caches.open(PAGE_CACHE)).match('/'); } catch (e2) {}
      if (have) return have;
      // Nothing saved yet (first open on this phone): the network, as before, with the old
      // per-build copy as the fallback when there is no signal.
      try { return await fresh; } catch (err) {
        var home = await caches.match('/');
        return home || new Response('Offline — open GroundLink again once you have signal.', { status: 503 });
      }
    })());
    return;
  }

  // The app page itself (navigation) — NETWORK-FIRST with no-store so a good connection
  // always loads the latest build, but with a TIMEOUT: if the network is slow or down,
  // fall back to the cached page within a few seconds instead of hanging forever (so the
  // app still opens on poor service; live data fills in once signal returns).
  if (e.request.mode === 'navigate') {
    e.respondWith((async function() {
      try {
        var resp = await Promise.race([
          fetch(e.request, { cache: 'no-store' }),
          new Promise(function(_, reject) { setTimeout(function() { reject(new Error('slow-network')); }, NAV_TIMEOUT_MS); })
        ]);
        // Cache under THIS page's own URL (not always '/'), so /test888 and / can't
        // overwrite each other. The old code served the cached home for ANY page,
        // which bounced /test888 back to the production home screen when its fetch
        // got interrupted (e.g. right as a new build's worker took over).
        try { var clone = resp.clone(); caches.open(CACHE).then(function(c) { c.put(e.request, clone); }).catch(function(){}); } catch (e2) {}
        return resp;
      } catch (err) {
        // Slow/offline — serve the cached copy of THIS page; only fall back to the
        // home page if we have nothing cached for this exact URL.
        var here = await caches.match(e.request);
        if (here) return here;
        var home = await caches.match('/');
        return home || fetch(e.request);
      }
    })());
    return;
  }

  // Hashed split assets never change under the same URL.
  if (/\/(css|js|dist)\//.test(url.pathname) && /[?&]v=|\.[a-f0-9]{10}\./.test(href)) {
    e.respondWith(
      caches.match(e.request).then(cached => cached || fetch(e.request).then(resp => {
        try { var clone = resp.clone(); caches.open(CACHE).then(c => c.put(e.request, clone)); } catch (e2) {}
        return resp;
      }))
    );
    return;
  }

  // County overlays are large and almost never change. Keep the last copy for a week
  // so a second look at parcels does not pull another megabyte on one bar of signal.
  if (/\.geojson$/i.test(url.pathname)) {
    e.respondWith((async function () {
      var cached = await caches.match(e.request);
      var cachedAt = cached ? parseInt(cached.headers.get('sw-cached-at') || '0', 10) : 0;
      if (cached && Date.now() - cachedAt < 7 * 24 * 60 * 60 * 1000) return cached;
      try {
        var resp = await fetch(e.request);
        try {
          var clone = resp.clone();
          var headers = new Headers(clone.headers);
          headers.set('sw-cached-at', Date.now().toString());
          var body = await clone.blob();
          var c = await caches.open(CACHE);
          await c.put(e.request, new Response(body, { status: clone.status, statusText: clone.statusText, headers: headers }));
        } catch (e2) {}
        return resp;
      } catch (err) {
        return cached || new Response('', { status: 504 });
      }
    })());
    return;
  }

  // Other same-origin assets — network-first, 5 min cache fallback
  e.respondWith(
    fetch(e.request)
      .then(response => {
        // Store with a timestamp header so we can check age
        const clone = response.clone();
        caches.open(CACHE).then(c => {
          // Wrap response with a custom header to track cache time
          const headers = new Headers(clone.headers);
          headers.append('sw-cached-at', Date.now().toString());
          clone.blob().then(body => {
            c.put(e.request, new Response(body, {
              status: clone.status,
              statusText: clone.statusText,
              headers
            }));
          });
        });
        return response;
      })
      .catch(async () => {
        // Network failed — serve from cache if not too old
        const cached = await caches.match(e.request);
        if (!cached) return new Response('Offline — no cached version available', { status: 503 });
        const cachedAt = parseInt(cached.headers.get('sw-cached-at') || '0');
        if (Date.now() - cachedAt > MAX_AGE_MS) {
          // Cache is stale but we have no network — serve it anyway with a warning
          console.warn('Serving stale cache (>5min) due to no network');
        }
        return cached;
      })
  );
});

// ── Web Push — shows a notification even when the app is closed ──────
// The server (server.js /push) sends these via VAPID to each member's
// subscription. iOS only delivers them to an installed home-screen PWA.
self.addEventListener('push', function(e) {
  var data = {};
  try { data = e.data ? e.data.json() : {}; }
  catch (err) { try { data = { title: 'GroundLink', body: e.data.text() }; } catch (e2) {} }

  e.waitUntil((async function () {
    // Never notify the device that caused this. "Jace left home" is not news on Jace's own
    // phone.
    //
    // The server already tries to skip the sender by uid / FCM token / push endpoint, but all
    // three depend on the sender's subscription being filed under the uid it reports and on the
    // FCM token having reached the web layer — neither survives a device-id change. The payload
    // now carries the originating uid, and a device can know its own for certain.
    if (data.fromUid) {
      var mine = await _glMyUid();
      if (mine && mine === data.fromUid) return;   // self-triggered — stay quiet
    }
    var isSOS = data.type === 'sos';
    var title = data.title || 'GroundLink';
    // 1122: if GroundLink is on screen, the page shows the incoming-talk banner.
    // A second OS notification on top of that is noise.
    if (data.type === 'voice' && (data.kind === 'call' || data.kind === 'channel' || data.voiceRoom)) {
      var vis = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (var vi = 0; vi < vis.length; vi++) {
        if (vis[vi].visibilityState === 'visible' || vis[vi].focused) {
          try { vis[vi].postMessage({ __glIncomingTalk: data }); } catch (e3) {}
          return;
        }
      }
    }
    var opts = {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: (data.type || 'groundlink') + (data.group ? '-' + data.group : ''),
      renotify: true,
      // 1029: a Talk call stays on screen until it's answered or dismissed, and buzzes harder.
      requireInteraction: isSOS || data.kind === 'call',
      vibrate: isSOS ? [200, 100, 200, 100, 200] : (data.kind === 'call' ? [300, 150, 300, 150, 300] : [100, 50, 100]),
      data: { url: data.url || '/', group: data.group || '', type: data.type || '', kind: data.kind || '',
              voiceRoom: data.voiceRoom || '', fromName: data.fromName || '', ts: data.ts || 0 }
    };
    return self.registration.showNotification(title, opts);
  })());
});

// This device's own uid, readable with no page open.
//
// Deliberately NOT a plain variable: the worker is torn down and restarted between pushes, so
// anything held in memory is gone exactly when a push arrives with the app closed — which is
// the only case that matters. The Cache API survives restarts and is readable synchronously
// enough inside the push handler. localStorage is unavailable to a worker, which is why the
// uid can't simply be read the way the page reads it.
var _glUidMem = null;
async function _glMyUid() {
  if (_glUidMem) return _glUidMem;
  try {
    var c = await caches.open('gl-meta');
    var r = await c.match('/__gl_uid');
    if (r) { _glUidMem = (await r.text()) || ''; return _glUidMem; }
  } catch (err) {}
  return '';
}
self.addEventListener('message', function (e) {
  try {
    if (!e || !e.data || e.data.type !== 'gl-uid' || !e.data.uid) return;
    _glUidMem = String(e.data.uid);
    e.waitUntil(caches.open('gl-meta').then(function (c) {
      return c.put('/__gl_uid', new Response(String(e.data.uid)));
    }).catch(function () {}));
  } catch (err) {}
});

self.addEventListener('notificationclick', function(e) {
  e.notification.close();
  var data = (e.notification && e.notification.data) || {};
  var grp = data.group || '';
  // Deep-link into the room (and flag a voice ping so the app opens the transmission log).
  // A pin notification's own link already names the room and the spot, so use it as-is.
  var url = (data.url && data.url.indexOf('pin=') !== -1) ? data.url
    : grp ? ('/?room=' + encodeURIComponent(grp) + (data.type === 'voice' ? '&notif=voice' : '')) : (data.url || '/');
  // 1029: a Talk notification opens the answer prompt (or the voice messages), wherever you are.
  if (data.type === 'voice' && (data.kind || data.voiceRoom)) {
    url = '/?vtalk=' + encodeURIComponent(data.kind || 'call') + '&vroom=' + encodeURIComponent(data.voiceRoom || '') +
      '&vfrom=' + encodeURIComponent(data.fromName || '') + '&vts=' + encodeURIComponent(data.ts || '') + '&vgrp=' + encodeURIComponent(grp);
  }
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if ('focus' in c) {
          c.focus();
          // App is open → let it route in place (open the room / voice log) without a reload.
          try { c.postMessage({ __glNotif: data }); } catch (e2) {}
          return;
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});
