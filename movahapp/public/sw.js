/* Movah — service worker seguro.
   Cacheia só a casca pública do app e arquivos estáticos versionados.
   NUNCA cacheia: dados privados, respostas de API, URLs assinadas de
   mídia, páginas de conta/Admin nem qualquer coisa de outro domínio
   (Supabase incluso). */
const VERSION = "movah-shell-v100";
const SHELL = ["/", "/login", "/instalar", "/manifest.webmanifest", "/movah-icon-192-v2.png", "/movah-icon-v2.png"];

self.addEventListener("install", (event) => {
  // Versão nova assume na hora, sem esperar fechar o app: ninguém
  // fica preso numa versão velha guardada no aparelho.
  self.skipWaiting();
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

/* Push de verdade: a função movah-push no Supabase envia assinado com
   VAPID e o aviso chega aqui mesmo com o app fechado/tela bloqueada —
   quem toca o som é o sistema do aparelho. Só abre caminho interno.
   Se a pessoa já está com aquela conversa aberta na frente, não mostra:
   o som interno já tocou e o aviso do sistema só duplicaria. */
function viewingConversation(clients, conversationId) {
  if (!conversationId && !clients.length) return Promise.resolve({ viewing: false, foreground: false });
  return Promise.all(
    clients.map(
      (client) =>
        new Promise((resolve) => {
          const channel = new MessageChannel();
          const timer = setTimeout(() => resolve({ viewing: false, foreground: false }), 350);
          channel.port1.onmessage = (event) => {
            clearTimeout(timer);
            resolve({
              viewing: Boolean(event.data && event.data.viewing),
              foreground: Boolean(event.data && event.data.foreground),
            });
          };
          try {
            client.postMessage({ type: "MOVAH_PUSH_CHECK", conversationId }, [channel.port2]);
          } catch {
            clearTimeout(timer);
            resolve({ viewing: false, foreground: false });
          }
        }),
    ),
  ).then((answers) => ({
    viewing: answers.some((answer) => answer.viewing),
    foreground: answers.some((answer) => answer.foreground),
  }));
}

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }
  const title = typeof payload.title === "string" && payload.title ? payload.title : "Movah";
  const body = typeof payload.body === "string" && payload.body ? payload.body : "Você tem uma novidade na Movah.";
  const rawUrl = typeof payload.url === "string" ? payload.url : "/";
  const url = rawUrl.startsWith("/") && !rawUrl.startsWith("//") ? rawUrl : "/";
  const tag = typeof payload.tag === "string" && payload.tag ? payload.tag : "movah-aviso";
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => viewingConversation(clients, payload.conversationId))
      .then(({ viewing: alreadyViewing, foreground }) => {
        if (alreadyViewing) return undefined;
        return self.registration.showNotification(title, {
          body,
          icon: "/movah-icon-192-v2.png",
          // Badge é a silhueta monocromática transparente: no Android ela
          // vira o símbolozinho da barra de status. O ícone colorido com
          // fundo opaco viraria um quadrado branco ali.
          badge: "/movah-badge.png",
          // Agrupa por conversa/assunto: dez mensagens viram um aviso só,
          // que toca de novo a cada mensagem nova (renotify).
          tag,
          renotify: true,
          // Com o app aberto na frente, o som interno já tocou: o
          // aviso entra mudo pra não duplicar. Fechado/bloqueado,
          // som e vibração sempre. O volume final é o do aparelho.
          silent: foreground,
          vibrate: foreground ? [] : [180, 80, 180],
          timestamp: Date.now(),
          data: { url },
        });
      }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || "/";
  let url = rawUrl.startsWith("/") && !rawUrl.startsWith("//") ? rawUrl : "/";
  // Aviso genérico/de teste: abre o aplicativo, nunca a página de
  // baixar (a raiz limpa no navegador é a página de baixar).
  if (url === "/") url = "/#/inicio";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clients) => {
      const sameOrigin = clients.filter(
        (client) => new URL(client.url).origin === self.location.origin && "focus" in client,
      );
      // Reaproveita a janela/aba já aberta (inclusive o app instalado no
      // computador): navega direto pra conversa e só então foca nela.
      const client =
        sameOrigin.find((candidate) => new URL(candidate.url).pathname === "/") || sameOrigin[0];
      if (client) {
        try {
          // Já na raiz (app aberto): destino de hash só troca o hash
          // e o aplicativo troca a tela. Vindo de outra página
          // (Admin), marca a origem pra não cair na página de baixar.
          const clientPath = new URL(client.url).pathname;
          const target = url.startsWith("/#") && clientPath !== "/"
            ? "/?origem=push" + url.slice(1)
            : url;
          await client.navigate(target);
        } catch {
          // Se a navegação falhar, focar a janela existente ainda ajuda.
        }
        return client.focus();
      }
      // Janela nova vinda de aviso: marca a origem pra tela com
      // hash abrir o aplicativo, sem cair na página de baixar.
      const openUrl = url.startsWith("/#") ? "/?origem=push" + url.slice(1) : url;
      return self.clients.openWindow(openUrl);
    }),
  );
});
