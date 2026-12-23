// ============================================================
// SERVICE WORKER — محطة الدهار الجديدة
// ============================================================
const CACHE_NAME = 'dahar-v2';
const CACHE_DURATION = 7 * 24 * 60 * 60 * 1000; // 7 أيام

// الملفات اللي هتتحفظ أوف لاين
const STATIC_ASSETS = [
  './',
  './shiftlog.html',
  './dashboard.html',
  'https://cdn.jsdelivr.net/npm/chart.js',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  'https://fonts.googleapis.com/css2?family=Cairo:wght@300;400;600;700;900&family=Rajdhani:wght@500;600;700&display=swap'
];

// ── INSTALL: كاش كل الملفات الأساسية ──
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return Promise.allSettled(
        STATIC_ASSETS.map(url => cache.add(url).catch(e => console.warn('Cache miss:', url)))
      );
    }).then(() => self.skipWaiting())
  );
});

// ── ACTIVATE: امسح الكاش القديم ──
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// ── FETCH ──
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // طلبات الـ Google Apps Script — مش بنكاشها
  if (url.hostname.includes('script.google.com')) {
    event.respondWith(
      fetch(req).catch(() => {
        return new Response(JSON.stringify({ status: 'offline', message: 'لا يوجد إنترنت' }), {
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }

  // شيتات جوجل (CSV المنشور) — من الإنترنت فقط، لا تُخزَّن أبداً
  if (url.hostname === 'docs.google.com' || url.hostname.endsWith('googleusercontent.com')) {
    event.respondWith(fetch(req));
    return;
  }

  // طلبات الـ Google Fonts — Network First مع Cache Fallback
  if (url.hostname.includes('fonts.googleapis.com') || url.hostname.includes('fonts.gstatic.com')) {
    event.respondWith(
      fetch(req)
        .then(res => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, clone));
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // صفحات وسكريبتات الموقع نفسه — Network First (التحديث يوصل فوراً) مع Cache Fallback أوف لاين
  if (url.origin === self.location.origin &&
      (req.destination === 'document' || req.destination === 'script' || /\.(html|js)$/.test(url.pathname))) {
    event.respondWith(
      fetch(req, { cache: 'no-cache' }).then(res => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, clone));
        }
        return res;
      }).catch(() =>
        caches.match(req).then(cached => cached || (req.destination === 'document' ? caches.match('./shiftlog.html') : undefined))
      )
    );
    return;
  }

  // باقي الطلبات — Cache First
  event.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(res => {
        if (res && res.status === 200 && res.type !== 'opaque') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, clone));
        }
        return res;
      }).catch(() => {
        // لو كل حاجة فشلت — رد بصفحة أوف لاين
        if (req.destination === 'document') {
          return caches.match('./shiftlog.html');
        }
      });
    })
  );
});

// ── BACKGROUND SYNC: مزامنة السجلات المعلقة لما النت يرجع ──
self.addEventListener('sync', event => {
  if (event.tag === 'sync-pending-records') {
    event.waitUntil(syncPendingRecords());
  }
});

async function syncPendingRecords() {
  // البيانات موجودة في localStorage — الـ SW مش بيوصلها مباشرة
  // الـ sync بيتم من الصفحة نفسها عن طريق autoSyncPending()
  const clients = await self.clients.matchAll();
  clients.forEach(client => client.postMessage({ type: 'SYNC_NOW' }));
}

// ── MESSAGE: تواصل مع الصفحة ──
self.addEventListener('message', event => {
  if (event.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data.type === 'CACHE_URLS') {
    caches.open(CACHE_NAME).then(cache => cache.addAll(event.data.urls));
  }
});
