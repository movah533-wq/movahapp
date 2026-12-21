/* Movah — service worker seguro.
   Cacheia só a casca pública do app e arquivos estáticos versionados.
   NUNCA cacheia: dados privados, respostas de API, URLs assinadas de
   mídia, páginas de conta/Admin nem qualquer coisa de outro domínio
   (Supabase incluso). */
const VERSION = "movah-shell-v1";
const SHELL = ["/", "/login", "/manifest.webmanifest", "/movah-icon-192.png", "/movah-icon.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(SHELL)).catch(() => undefined),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function isPrivateOrSigned(url) {
  return (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/admin") ||
    url.pathname.includes("/storage/") ||
    url.searchParams.has("token") ||
    url.searchParams.has("access_token") ||
    url.searchParams.has("code")
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Outro domínio (Supabase, Google etc.): nunca intercepta nem cacheia.
  if (url.origin !== self.location.origin) return;
  if (isPrivateOrSigned(url)) return;

  // Navegação: rede primeiro (app sempre atual); sem rede, casca salva.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match("/").then((cached) => cached || caches.match("/login")),
      ),
    );
    return;
  }

  // Arquivos estáticos versionados do Next e ícones públicos: cache primeiro.
  if (url.pathname.startsWith("/_next/static/") || SHELL.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(VERSION).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      }),
    );
    return;
  }
  // Todo o resto: rede, sem guardar.
});

/* Base de push: quando o servidor de envio do dono estiver ativo com as
   chaves VAPID, a notificação chega aqui. Só abre caminho interno. */
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }
  const title = typeof payload.title === "string" && payload.title ? payload.title : "Movah";
  const body = typeof payload.body === "string" ? payload.body : "Você tem uma novidade na Movah.";
  const rawUrl = typeof payload.url === "string" ? payload.url : "/";
  const url = rawUrl.startsWith("/") && !rawUrl.startsWith("//") ? rawUrl : "/";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/movah-icon-192.png",
      badge: "/movah-icon-192.png",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
