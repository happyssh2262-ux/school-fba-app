// FBA(학교 현장용) 서비스 워커: 앱 설치 + 오프라인 시작 지원
// index.html 은 "인터넷이 되면 항상 최신본"을 쓰고, 인터넷이 없을 때만 저장본을 씁니다.
const SHELL = 'fba-shell-v2';
const RUNTIME = 'fba-runtime-v2';
// 앱 설정 파일과 아이콘은 바꿔도 바로 반영되도록 "인터넷 우선"으로 가져옴
const FRESH_FIRST = /(?:manifest\.webmanifest|icon-[\w-]+\.png|apple-touch-icon\.png)$/;
const SHELL_FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

// 로그인·데이터 통신은 절대 저장/가로채지 않음
const NETWORK_ONLY = ['firestore.googleapis.com', 'identitytoolkit.googleapis.com', 'securetoken.googleapis.com',
  'firebaseapp.com', 'accounts.google.com', 'apis.google.com', 'api.qrserver.com', 'firebaseinstallations.googleapis.com'];
// 화면 구성에 쓰이는 외부 파일은 한 번 받아 두었다가 다음부터 빠르게 사용
const CACHEABLE = ['cdn.tailwindcss.com', 'cdn.jsdelivr.net', 'esm.sh', 'fonts.googleapis.com', 'fonts.gstatic.com', 'www.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(SHELL)
      .then((c) => Promise.all(SHELL_FILES.map((f) => c.add(f).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== RUNTIME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (NETWORK_ONLY.some((h) => url.hostname === h || url.hostname.endsWith('.' + h))) return;

  // 화면(HTML) 요청: 네트워크 우선 → 실패하면 저장본
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(SHELL).then((c) => c.put('index.html', copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  // 설정 파일·아이콘: 인터넷 우선(항상 최신) → 실패하면 저장본
  if (url.origin === self.location.origin && FRESH_FIRST.test(url.pathname)) {
    e.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok) { const copy = res.clone(); caches.open(RUNTIME).then((c) => c.put(req, copy)).catch(() => {}); }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  const sameOrigin = url.origin === self.location.origin;
  const cacheable = sameOrigin || CACHEABLE.some((h) => url.hostname === h);
  if (!cacheable) return;

  // 그 외 파일: 저장본을 먼저 보여 주고, 뒤에서 최신본으로 갱신
  e.respondWith(
    caches.open(RUNTIME).then((cache) =>
      cache.match(req).then((cached) => {
        const fresh = fetch(req)
          .then((res) => { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; })
          .catch(() => cached);
        return cached || fresh;
      })
    )
  );
});
