/* 牛牛复习 Service Worker：离线缓存与自动更新 */
const CACHE_NAME = 'niuniu-review-v12';
const INDEX_URL = new URL('./index.html', self.location).href;
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css?v=12',
  './data.js?v=12',
  './quiz.js?v=12',
  './app.js?v=12',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

/* 绕过 HTTP 缓存取最新资源，避免新版本装进旧文件 */
function freshRequest(url) {
  return new Request(url, { cache: 'no-store' });
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.all(CORE_ASSETS.map(url =>
        fetch(freshRequest(url))
          .then(res => (res && res.ok ? cache.put(url, res) : null))
          .catch(() => null)
      ))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(freshRequest(req.url))
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(INDEX_URL, copy));
          }
          return res;
        })
        .catch(() => caches.match(INDEX_URL).then(r => r || caches.match('./')))
    );
    return;
  }

  // 资源采用「网络优先，离线回退缓存」：有网永远拿最新版，断网照常可用
  event.respondWith(
    fetch(freshRequest(req.url))
      .then(res => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
