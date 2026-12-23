/**
 * Abertura e carregamento de atualização da Movah.
 *
 * Abertura (só ao abrir o aplicativo depois de fechado): o M sozinho,
 * grande no centro, afasta pra trás e "movah" aparece escrito embaixo
 * dele, parado um tempo bom pra ler, com som curto de revelação.
 * Cerca de 3,3 segundos; tocar pula.
 *
 * Atualizar (puxar pra atualizar / recarregar): NUNCA a abertura.
 * O M bem grande com o brilho correndo na moldura e "movah" escrito
 * embaixo, fixo no centro exato da tela, sem bloco/card atrás da
 * logo, por cerca de 2 segundos. O fundo é sólido da identidade:
 * nada de animação girando transparente na frente do app já aberto.
 * Quando o conteúdo fica pronto (sinal do aplicativo), a camada
 * sai de vez, respeitando os ~2 segundos pedidos.
 *
 * As duas camadas nascem ESCONDIDAS e com o visual crítico embutido
 * aqui mesmo (estilo inline), sem depender do CSS externo: assim,
 * mesmo se o aparelho estiver com CSS velho guardado, nada aparece
 * no topo, pequeno ou fora de ordem. O scriptzinho logo depois
 * decide na hora e mostra uma camada só.
 *
 * Som: um único contexto de áudio compartilhado. Se o aparelho
 * bloquear som automático na abertura, o som fica pendente e toca
 * no primeiro toque, assim que o áudio destravar. O mesmo contexto
 * vivo toca a descida curta ao sair/fechar/bloquear a tela.
 */
const CRITICAL_CSS = `
#movah-splash{position:fixed;inset:0;z-index:9999;display:none;place-items:center;background:radial-gradient(circle at 50% 42%,rgba(124,0,255,.38),transparent 55%),radial-gradient(circle at 78% 78%,rgba(255,106,0,.16),transparent 45%),#050308;animation:movah-splash-out .4s ease 2.95s forwards}
#movah-splash.movah-show{display:grid}
#movah-splash.movah-done{animation:movah-splash-out .3s ease forwards}
@keyframes movah-splash-out{to{opacity:0;visibility:hidden}}
#movah-splash .splash-logo{width:min(78vw,380px);height:auto;display:block;overflow:visible}
#movah-splash .splash-mark,#movah-splash .splash-word{transform-box:fill-box;transform-origin:center}
#movah-splash .splash-mark{animation:movah-splash-mark 2.9s cubic-bezier(.22,1,.36,1) both}
@keyframes movah-splash-mark{0%{transform:translateY(46px) scale(1.55);opacity:0}10%{transform:translateY(46px) scale(1.62);opacity:1}38%{transform:translateY(46px) scale(1.55);opacity:1}62%{transform:translateY(0) scale(.97);opacity:1}70%{transform:translateY(0) scale(1.03);opacity:1}78%,100%{transform:translateY(0) scale(1);opacity:1}}
#movah-splash .splash-word{animation:movah-splash-word 2.9s cubic-bezier(.22,1,.36,1) both}
@keyframes movah-splash-word{0%,40%{transform:translateY(30px);opacity:0}64%{transform:translateY(-4px);opacity:1}72%{transform:translateY(2px);opacity:1}80%,100%{transform:translateY(0);opacity:1}}
#movah-refresh-loading{position:fixed;inset:0;z-index:9999;display:none;place-items:center;background:radial-gradient(circle at 50% 42%,rgba(124,0,255,.30),transparent 55%),radial-gradient(circle at 78% 78%,rgba(255,106,0,.12),transparent 45%),#050308;pointer-events:auto}
#movah-refresh-loading.movah-show{display:grid}
#movah-refresh-loading.movah-done{animation:movah-splash-out .3s ease forwards}
#movah-refresh-loading .movah-refresh-inner{display:flex;flex-direction:column;align-items:center;gap:.9rem}
#movah-refresh-loading .movah-refresh-mark{width:min(52vw,240px);height:min(52vw,240px);display:block}
#movah-refresh-loading .movah-refresh-word{color:#fff;font-weight:800;letter-spacing:-.03em;line-height:1;font-size:clamp(2.2rem,11vw,3.6rem)}
#movah-refresh-loading .movah-refresh-mark svg{width:100%;height:100%;display:block;overflow:visible;filter:drop-shadow(0 0 26px rgba(236,0,140,.55))}
#movah-refresh-loading .movah-loader-runner{animation:movah-loader-run 1.15s linear infinite}
@keyframes movah-loader-run{from{stroke-dashoffset:0}to{stroke-dashoffset:-100}}
html.movah-refreshing .movah-loading,html.movah-opening .movah-loading{visibility:hidden!important}
@media (prefers-reduced-motion:reduce){#movah-splash{animation:movah-splash-out .3s ease 1.6s forwards}#movah-splash .splash-mark,#movah-splash .splash-word{animation:none}#movah-refresh-loading .movah-loader-runner{animation:none}}
`;

export default function SplashIntro() {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CRITICAL_CSS }} />
      <div className="splash-intro" id="movah-splash" aria-hidden="true" style={{ display: "none" }}>
        <svg className="splash-logo" viewBox="0 0 320 300" preserveAspectRatio="xMidYMid meet">
          <defs>
            <linearGradient id="splash-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#7c00ff" />
              <stop offset="38%" stopColor="#c026d3" />
              <stop offset="68%" stopColor="#ec008c" />
              <stop offset="100%" stopColor="#ff6a00" />
            </linearGradient>
            <radialGradient id="splash-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ec008c" stopOpacity="0.55" />
              <stop offset="60%" stopColor="#7c00ff" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#7c00ff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <g className="splash-mark">
            <g transform="translate(105 42) scale(1.1)">
              <circle cx="50" cy="50" r="66" fill="url(#splash-glow)" />
              <rect x="7" y="7" width="86" height="86" rx="24" fill="#050308" stroke="url(#splash-grad)" strokeWidth="4" />
              <path
                d="M30.0 72.3 Q26 76 26.0 70.5 L26.0 31.8 Q26 28 29.8 28.0 L37.1 28.0 Q39 28 40.1 29.6 L46.9 38.8 Q50 43 53.1 38.8 L59.9 29.6 Q61 28 62.9 28.0 L70.2 28.0 Q74 28 74.0 31.8 L74.0 70.5 Q74 76 70.0 72.3 L61.2 64.1 Q60 63 60.0 61.3 L60.0 50.5 Q60 45 56.5 49.2 L52.9 53.5 Q50 57 47.1 53.5 L43.5 49.2 Q40 45 40.0 50.5 L40.0 61.3 Q40 63 38.8 64.1 L30.0 72.3 Z"
                fill="url(#splash-grad)"
              />
            </g>
          </g>
          <g className="splash-word">
            <text
              x="160"
              y="228"
              textAnchor="middle"
              fill="#ffffff"
              fontSize="62"
              fontWeight="800"
              letterSpacing="-2"
              textLength="196"
              lengthAdjust="spacingAndGlyphs"
              style={{ fontFamily: "inherit" }}
            >
              movah
            </text>
          </g>
        </svg>
      </div>
      {/* Carregamento de atualização: M bem grande no centro com o
          brilho correndo na moldura e "movah" embaixo, sem bloco
          atrás da logo. */}
      <div id="movah-refresh-loading" role="status" aria-label="Atualizando" style={{ display: "none" }}>
        <span className="movah-refresh-inner" aria-hidden="true">
        <span className="movah-refresh-mark">
          <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
            <defs>
              <linearGradient id="refresh-loader-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#7c00ff" />
                <stop offset="38%" stopColor="#c026d3" />
                <stop offset="68%" stopColor="#ec008c" />
                <stop offset="100%" stopColor="#ff6a00" />
              </linearGradient>
            </defs>
            <rect x="7" y="7" width="86" height="86" rx="24" fill="#050308" stroke="url(#refresh-loader-grad)" strokeWidth="4" opacity="0.35" />
            <rect
              className="movah-loader-runner"
              x="7"
              y="7"
              width="86"
              height="86"
              rx="24"
              fill="none"
              stroke="url(#refresh-loader-grad)"
              strokeWidth="6"
              strokeLinecap="round"
              pathLength="100"
              strokeDasharray="30 70"
            />
            <path
              d="M30.0 72.3 Q26 76 26.0 70.5 L26.0 31.8 Q26 28 29.8 28.0 L37.1 28.0 Q39 28 40.1 29.6 L46.9 38.8 Q50 43 53.1 38.8 L59.9 29.6 Q61 28 62.9 28.0 L70.2 28.0 Q74 28 74.0 31.8 L74.0 70.5 Q74 76 70.0 72.3 L61.2 64.1 Q60 63 60.0 61.3 L60.0 50.5 Q60 45 56.5 49.2 L52.9 53.5 Q50 57 47.1 53.5 L43.5 49.2 Q40 45 40.0 50.5 L40.0 61.3 Q40 63 38.8 64.1 L30.0 72.3 Z"
              fill="url(#refresh-loader-grad)"
            />
          </svg>
        </span>
        <span className="movah-refresh-word">movah</span>
        </span>
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: `
(function () {
  var splash = document.getElementById("movah-splash");
  var refresh = document.getElementById("movah-refresh-loading");
  if (!splash || !refresh) return;
  function show(el) { el.style.display = "grid"; el.classList.add("movah-show"); }
  function hide(el) { el.style.display = "none"; el.classList.remove("movah-show"); }

  // Preferência relida a cada som: desligar nas configurações vale
  // na hora, sem precisar fechar e abrir o app.
  function soundsOff() {
    try { return window.localStorage.getItem("movah-notification-sounds") === "off"; } catch (e) { return false; }
  }

  // Um único contexto de áudio, compartilhado e vivo: é ele que toca
  // a abertura e, depois, a descida ao fechar. Criar contexto novo a
  // cada som (e fechar em seguida) era parte do "sem som nenhum".
  var audioCtx = null;
  function getCtx() {
    if (audioCtx) return audioCtx;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    } catch (e) {}
    return audioCtx;
  }
  function masterGain(ctx, value) {
    var master = ctx.createGain();
    master.gain.value = value;
    var compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 8;
    master.connect(compressor).connect(ctx.destination);
    return master;
  }
  function note(ctx, master, freq, at, duration, peak) {
    [["sine", peak], ["triangle", peak * 0.55], ["sine", peak * 0.25, 2]].forEach(function (part) {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = part[0];
      osc.frequency.value = freq * (part[2] || 1);
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(part[1], at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
      osc.connect(gain).connect(master);
      osc.start(at);
      osc.stop(at + duration + 0.05);
    });
  }
  var openingPendingAt = 0;
  var openingPlayed = false;
  function playOpening() {
    if (openingPlayed || soundsOff()) return;
    var ctx = getCtx();
    if (!ctx) return;
    if (ctx.state !== "running") { openingPendingAt = Date.now(); return; }
    openingPlayed = true;
    openingPendingAt = 0;
    try {
      var start = ctx.currentTime + 0.02;
      var master = masterGain(ctx, 0.95);
      var sweep = ctx.createOscillator();
      var sweepGain = ctx.createGain();
      sweep.type = "sine";
      sweep.frequency.setValueAtTime(392, start);
      sweep.frequency.exponentialRampToValueAtTime(1567.98, start + 1.15);
      sweepGain.gain.setValueAtTime(0, start);
      sweepGain.gain.linearRampToValueAtTime(0.12, start + 0.4);
      sweepGain.gain.exponentialRampToValueAtTime(0.001, start + 1.3);
      sweep.connect(sweepGain).connect(master);
      sweep.start(start);
      sweep.stop(start + 1.4);
      [[523.25, 1.05], [659.25, 1.25], [783.99, 1.45], [1046.5, 1.7]].forEach(function (n, i) {
        note(ctx, master, n[0], start + n[1], i === 3 ? 0.7 : 0.36, 0.55);
      });
    } catch (e) {}
  }
  var closePlayed = false;
  function playClosing() {
    if (closePlayed || soundsOff()) return;
    var ctx = getCtx();
    if (!ctx) return;
    closePlayed = true;
    try {
      if (ctx.state === "suspended") ctx.resume().catch(function () {});
      var start = ctx.currentTime + 0.01;
      var master = masterGain(ctx, 0.9);
      [[783.99, 0], [659.25, 0.13], [523.25, 0.26], [392, 0.4]].forEach(function (n, i) {
        note(ctx, master, n[0], start + n[1], i === 3 ? 0.5 : 0.28, 0.5);
      });
    } catch (e) {}
  }
  // Destrava o áudio no primeiro toque/tecla e, se o som de abertura
  // ficou pendente porque o aparelho bloqueou som automático, toca
  // ele assim que liberar.
  function unlockAudio() {
    var ctx = getCtx();
    if (!ctx) return;
    var done = function () {
      // Som pendente só vale durante a própria abertura: toque muito
      // depois não dispara a revelação fora de hora.
      if (openingPendingAt && Date.now() - openingPendingAt < 3400 &&
          splash.classList.contains("movah-show")) playOpening();
      else openingPendingAt = 0;
    };
    if (ctx.state === "running") { done(); return; }
    ctx.resume().then(done).catch(function () {});
  }
  window.addEventListener("pointerdown", unlockAudio, true);
  window.addEventListener("touchstart", unlockAudio, true);
  window.addEventListener("keydown", unlockAudio, true);

  // Como a página chegou: abrir o app é uma coisa, atualizar é outra.
  var navType = "";
  try {
    var entries = window.performance.getEntriesByType("navigation");
    if (entries && entries[0]) navType = entries[0].type || "";
  } catch (e) {}
  if (!navType && window.performance && window.performance.navigation) {
    navType = window.performance.navigation.type === 1 ? "reload"
      : window.performance.navigation.type === 2 ? "back_forward" : "navigate";
  }
  var sessionSeen = false;
  try { sessionSeen = window.sessionStorage.getItem("movah-splash-seen") === "1"; } catch (e) {}

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") {
      closePlayed = false;
      unlockAudio();
      return;
    }
    // Saiu de cena (fechou, trocou de app, bloqueou): libera a próxima
    // abertura e toca a descida curta. Exceção: galeria/câmera do
    // aparelho/compartilhar/Google abrem tela de fora e escondem a
    // página sem a pessoa fechar a Movah — aí não toca. Limite
    // honesto: matar o app arrastando dos recentes pode cortar o som.
    try { window.sessionStorage.removeItem("movah-splash-seen"); } catch (e) {}
    var externalAt = window.__movahExternalUiAt || 0;
    if (Date.now() - externalAt < 15000) return;
    playClosing();
  });
  // Escolher arquivo (galeria/câmera do aparelho) esconde a página:
  // marca pra descida não tocar, em qualquer tela do app.
  document.addEventListener("click", function (event) {
    var target = event.target;
    if (target && target.closest && target.closest('input[type="file"]')) {
      window.__movahExternalUiAt = Date.now();
    }
  }, true);

  // Abertura animada é só do aplicativo instalado: tocando no ícone,
  // ela entra logo depois da telinha estática do aparelho — logado
  // (cai no feed) ou deslogado (cai no login), inclusive se o ícone
  // passar por /instalar ou /login antes de redirecionar. No
  // navegador, a página de baixar abre direto, sem abertura prendendo.
  // Captura o "?origem=app" do ícone pra sessão e tira da URL já na
  // largada, antes de qualquer tela montar.
  var fromIcon = false;
  try {
    var params = new URLSearchParams(window.location.search);
    if (params.get("origem") === "app") {
      window.sessionStorage.setItem("movah-from-app", "1");
      params.delete("origem");
      var query = params.toString();
      window.history.replaceState(window.history.state, "",
        window.location.pathname + (query ? "?" + query : "") + window.location.hash);
      fromIcon = true;
    } else {
      fromIcon = window.sessionStorage.getItem("movah-from-app") === "1";
    }
  } catch (e) {}
  var fromInstalledApp = false;
  try {
    fromInstalledApp =
      window.matchMedia("(display-mode: fullscreen)").matches ||
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: minimal-ui)").matches ||
      window.navigator.standalone === true ||
      fromIcon;
  } catch (e) {}
  var openingPath = window.location.pathname === "/" ||
    window.location.pathname === "/instalar" ||
    window.location.pathname === "/login";
  // Voltou do segundo plano e o sistema recarregou a página
  // descartada: isso não é abrir o app de novo — sem abertura
  // repetida (document.wasDiscarded é o sinal dessa restauração).
  var wasDiscarded = document.wasDiscarded === true;
  var isOpening = fromInstalledApp && openingPath &&
    navType !== "reload" && navType !== "back_forward" && !sessionSeen && !wasDiscarded;
  // Atualizar/recarregar nunca é abertura: só o carregamento do M —
  // e só dentro do aplicativo (instalado, tela do app no hash ou
  // destino compartilhado). Recarregar a página de baixar/login no
  // navegador abre direto, sem prender 2s no carregamento.
  var inAppSurface = fromInstalledApp ||
    window.location.hash.indexOf("#/") === 0 ||
    /[?&](conversa|post|profile|programa|produto|story|desafio)=/.test(window.location.search);
  var isRefresh = !isOpening && navType === "reload" && inAppSurface;

  if (isRefresh) {
    hide(splash);
    try { window.sessionStorage.setItem("movah-splash-seen", "1"); } catch (e) {}
    document.documentElement.classList.add("movah-refreshing");
    show(refresh);
    var startedAt = Date.now();
    var pageLoaded = document.readyState === "complete";
    window.addEventListener("load", function () { pageLoaded = true; });
    // O aplicativo avisa quando o conteúdo ficou pronto; aí a camada
    // sai de vez (respeitando os ~2s), sem sobrar girando na frente
    // do app já aberto esperando imagem/recurso lento da página.
    var appReady = document.documentElement.getAttribute("data-movah-ready") === "1";
    window.addEventListener("movah:app-ready", function () { appReady = true; });
    // Na raiz quem manda é o sinal de pronto do aplicativo (conteúdo
    // de verdade na tela); nas outras telas do app, o fim do
    // carregamento da página. Mínimo de ~2s, teto de 6s.
    var readySignalRequired = window.location.pathname === "/";
    var check = window.setInterval(function () {
      var elapsed = Date.now() - startedAt;
      var ready = readySignalRequired ? appReady : (appReady || pageLoaded);
      if ((elapsed >= 2000 && ready) || elapsed >= 6000) {
        window.clearInterval(check);
        refresh.classList.add("movah-done");
        window.setTimeout(function () {
          refresh.remove();
          document.documentElement.classList.remove("movah-refreshing");
        }, 320);
      }
    }, 100);
    return;
  }
  refresh.remove();
  if (!isOpening) { splash.remove(); return; }
  try { window.sessionStorage.setItem("movah-splash-seen", "1"); } catch (e) {}
  document.documentElement.classList.add("movah-opening");
  show(splash);
  // Tenta o som já na abertura; se o aparelho bloquear, fica pendente
  // pro primeiro toque (unlockAudio) em vez de se perder.
  var ctx0 = getCtx();
  if (ctx0 && ctx0.state !== "running") {
    openingPendingAt = Date.now();
    ctx0.resume().then(function () {
      if (ctx0.state === "running") playOpening();
    }).catch(function () {});
  } else {
    playOpening();
  }
  var gone = false;
  function dismiss() {
    if (gone) return;
    gone = true;
    openingPendingAt = 0;
    splash.classList.add("movah-done");
    window.setTimeout(function () {
      splash.remove();
      document.documentElement.classList.remove("movah-opening");
    }, 320);
  }
  splash.addEventListener("pointerdown", dismiss);
  window.setTimeout(dismiss, 3350);
})();
`,
        }}
      />
    </>
  );
}
