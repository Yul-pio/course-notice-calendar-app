/*
 * 离线缓存：让工具在没有网络时也能用（宿舍断网、教室信号差）。
 * 策略：页面与脚本用「网络优先，失败回退缓存」；vendor 里的大文件用「缓存优先」。
 * 重要：只有同源 GET 请求会被缓存，不涉及任何用户内容上传。
 */
const CACHE = 'keli-v2';
const CORE = ['./', './index.html', './timetable.html', './assignment.html', './guide.html',
  './styles.css', './timetable.css', './assignment.css',
  './keli.js', './app.js', './timetable.js', './assignment.js',
  './favicon.svg', './manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(CORE).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isVendor = url.pathname.includes('/vendor/');
  if (isVendor) {
    // 大文件（OCR 模型、PDF.js）：缓存优先，避免每次重新下载十几 MB
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      }))
    );
    return;
  }

  // 页面与脚本：网络优先，保证更新能及时生效；断网时回退缓存
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
  );
});
