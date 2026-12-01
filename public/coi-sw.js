/*
 * Cross-origin isolation service worker.
 *
 * The on-device database (expo-sqlite on web) needs SharedArrayBuffer, which
 * browsers only allow on "cross-origin isolated" pages. Free static hosting
 * can't add the two required response headers, so this worker adds them to
 * the app's own (same-origin) responses. Cross-origin requests (currency and
 * gold prices) pass through untouched; they are CORS requests, which
 * `require-corp` allows. Safari supports `require-corp` but not
 * `credentialless`, so `require-corp` is used here.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (new URL(request.url).origin !== self.location.origin) return;
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;

  event.respondWith(
    fetch(request).then((response) => {
      if (response.status === 0) return response;
      const headers = new Headers(response.headers);
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Resource-Policy', 'same-origin');
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    })
  );
});
