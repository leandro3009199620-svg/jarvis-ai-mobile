const scopeCache = 'jarvis-live:' + self.registration.scope + ':';
const CACHE = scopeCache + 'v1.8.1';
const FILES = [
  './index.html', './manifest.json', './icon.png',
  './src/interface.css', './src/workspace.mjs', './src/research-workspace.mjs', './src/live.mjs', './src/deepseek.mjs', './src/live-transport.mjs', './src/protocol.mjs', './src/credentials.mjs', './src/page-reader.mjs', './src/grounding.mjs', './src/camera.mjs', './src/device.mjs', './src/audio.mjs', './src/orb.mjs',
  './src/controller.mjs', './src/controller-panel.mjs', './src/agent.mjs', './src/memory.mjs', './src/panels.mjs'
];
const urls = new Set(FILES.map(file => new URL(file, self.registration.scope).href));
const shell = new URL('./index.html', self.registration.scope).href;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(
    FILES.map(file => new Request(new URL(file, self.registration.scope), { cache: 'reload' }))
  )));
});

self.addEventListener('message', event => {
  if (event.data?.type === 'ACTIVATE_JARVIS_UPDATE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(scopeCache) && key !== CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // A callback uses the same app shell and carries only the Shortcuts receipt.
  const route = url.origin + url.pathname;
  const navigation = request.mode === 'navigate' && (route === self.registration.scope || route === shell);
  if (!navigation && !urls.has(request.url)) return;
  event.respondWith(caches.open(CACHE).then(async cache =>
    await cache.match(navigation ? shell : request) || fetch(request)
  ));
});
