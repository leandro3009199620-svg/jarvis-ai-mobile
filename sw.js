const CACHE = 'jarvis-live-v1.1';
const FILES = [
  './index.html', './manifest.json', './icon.png',
  './src/interface.css', './src/live.mjs', './src/protocol.mjs', './src/audio.mjs', './src/orb.mjs',
  './src/agent.mjs', './src/memory.mjs', './src/panels.mjs'
];
const urls = new Set(FILES.map(file => new URL(file, self.registration.scope).href));
const shell = new URL('./index.html', self.registration.scope).href;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(
    FILES.map(file => new Request(new URL(file, self.registration.scope), { cache: 'reload' }))
  )));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('jarvis-live-') && key !== CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const navigation = request.mode === 'navigate' &&
    (request.url === self.registration.scope || request.url === shell);
  if (!navigation && !urls.has(request.url)) return;
  event.respondWith(caches.open(CACHE).then(async cache =>
    await cache.match(navigation ? shell : request) || fetch(request)
  ));
});
