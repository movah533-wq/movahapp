"use client";

/**
 * MODO LOCAL DE TESTE da Movah.
 *
 * Rota isolada (/local) para o dono abrir no próprio computador, sem Supabase,
 * e navegar pelas telas do front-end. Todos os dados aqui são de exemplo,
 * ficam só no localStorage deste navegador e NÃO representam usuários,
 * pagamentos ou vendas reais. O app real (Supabase) não usa este arquivo:
 * para remover o modo local, basta apagar app/local/ e este componente.
 */

import MovahLogo from "@/components/MovahLogo";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import FullscreenButton from "@/components/FullscreenButton";
import { ActionMenu, Icon, IconButton } from "@/components/icons";

const STORAGE_KEY = "movah-local-teste-v1";

/* ---------------------------------- tipos --------------------------------- */

type LocalUser = {
  id: string;
  username: string;
  name: string;
  bio: string;
  hue: number;
  followers: number;
  following: boolean;
  role: string;
  joined: string;
  totalSpent: number;
};

type LocalComment = { id: string; author: string; text: string };

type LocalPost = {
  id: string;
  authorId: string;
  caption: string;
  gradient: string;
  mediaLabel: string;
  image?: string;
  likes: number;
  liked: boolean;
  saved: boolean;
  shares: number;
  official?: boolean;
  comments: LocalComment[];
};

type LocalStory = { id: string; authorId: string; label: string; gradient: string; viewed: boolean; liked?: boolean };

type LocalReel = {
  id: string;
  authorId: string;
  caption: string;
  gradient: string;
  likes: number;
  liked: boolean;
  saved: boolean;
  comments: LocalComment[];
};

type EvolutionEntry = {
  id: string;
  date: string;
  weight: string;
  waist: string;
  arm: string;
  note: string;
  photo?: string;
  shared: boolean;
};

type Program = {
  id: string;
  title: string;
  desc: string;
  price: number; // centavos
  gradient: string;
  level: string;
  modules: Array<{ title: string; lessons: Array<{ title: string; duration: string; free: boolean }> }>;
};

type Product = {
  id: string;
  name: string;
  category: string;
  desc: string;
  price: number; // centavos
  stock: number;
  gradient: string;
  emojiLabel: string;
};

type OrderStatus =
  | "Aguardando Pix"
  | "Pix confirmado"
  | "Preparando"
  | "Enviado"
  | "Entregue"
  | "Acesso liberado"
  | "Cancelado / expirado";

type LocalOrder = {
  id: string;
  code: string;
  kind: "programa" | "loja";
  title: string;
  total: number; // centavos
  status: OrderStatus;
  customer: string;
  mine: boolean;
  createdLabel: string;
};

type Conversation = {
  id: string;
  title: string;
  group: boolean;
  messages: Array<{ from: string; text: string }>;
};

type LocalNotification = { id: string; text: string; read: boolean };

type LocalReport = { id: string; target: string; reason: string; status: string };

type LocalState = {
  users: LocalUser[];
  posts: LocalPost[];
  stories: LocalStory[];
  reels: LocalReel[];
  evolution: EvolutionEntry[];
  programs: Program[];
  products: Product[];
  orders: LocalOrder[];
  conversations: Conversation[];
  notifications: LocalNotification[];
  reports: LocalReport[];
  audit: string[];
  cart: Record<string, number>;
  enrolled: string[];
  settings: { name: string; bio: string; goal: string; privateProfile: boolean; notifLikes: boolean; notifMessages: boolean };
};

type View =
  | "feed" | "explorar" | "publicar" | "reels" | "perfil" | "evolucao"
  | "programas" | "loja" | "carrinho" | "mensagens" | "notificacoes"
  | "compras" | "config" | "admin";

/* ------------------------------- dados seed -------------------------------- */
/* Exemplos apenas para visualizar as telas. Nada aqui é real. */

const GRADIENTS = [
  "linear-gradient(150deg,#7c3aed,#d946ef 55%,#f97316)",
  "linear-gradient(150deg,#312e81,#7c3aed 55%,#ec4899)",
  "linear-gradient(150deg,#831843,#db2777 55%,#fb923c)",
  "linear-gradient(150deg,#1e1b4b,#6d28d9 60%,#f59e0b)",
  "linear-gradient(150deg,#4a044e,#a21caf 55%,#f97316)",
  "linear-gradient(150deg,#111827,#7c3aed 60%,#fb7185)",
];

function seedState(): LocalState {
  return {
    users: [
      { id: "eu", username: "voce", name: "Você (dono)", bio: "Testando a Movah no modo local.", hue: 275, followers: 128, following: false, role: "Admin (local)", joined: "dez/2026", totalSpent: 0 },
      { id: "ana", username: "ana.treina", name: "Ana (exemplo)", bio: "Musculação e corrida.", hue: 320, followers: 4820, following: true, role: "Usuária", joined: "dez/2026", totalSpent: 37960 },
      { id: "leo", username: "leo.fit", name: "Leo (exemplo)", bio: "Hipertrofia sem enrolação.", hue: 25, followers: 9100, following: true, role: "Moderador", joined: "dez/2026", totalSpent: 4990 },
      { id: "mia", username: "mia.movah", name: "Mia (exemplo)", bio: "Yoga e bem-estar.", hue: 190, followers: 1320, following: false, role: "Usuária", joined: "dez/2026", totalSpent: 23970 },
      { id: "rafa", username: "rafa.run", name: "Rafa (exemplo)", bio: "Corrida de rua 10k.", hue: 140, followers: 760, following: false, role: "Usuário", joined: "dez/2026", totalSpent: 0 },
    ],
    posts: [
      {
        id: "p-oficial", authorId: "eu", official: true,
        caption: "Bem-vindo à Movah! Publicação oficial de exemplo — no app real, ela aparece para todos, não só para seguidores. #movah #fitness",
        gradient: GRADIENTS[0], mediaLabel: "Oficial Movah (exemplo)", likes: 342, liked: false, saved: false, shares: 18,
        comments: [{ id: "c1", author: "ana.treina", text: "Ansiosa pelo lançamento!" }],
      },
      {
        id: "p1", authorId: "ana",
        caption: "Treino de pernas concluído. Constância vence motivação. #treino #pernas #movah",
        gradient: GRADIENTS[1], mediaLabel: "Foto de exemplo", likes: 128, liked: false, saved: false, shares: 4,
        comments: [{ id: "c2", author: "leo.fit", text: "Boa! Amanhã é costas." }],
      },
      {
        id: "p2", authorId: "leo",
        caption: "3 erros que travam sua hipertrofia: pouco sono, pouca proteína e treinar sem progressão. #hipertrofia #dicas",
        gradient: GRADIENTS[2], mediaLabel: "Carrossel de exemplo", likes: 256, liked: true, saved: true, shares: 31,
        comments: [],
      },
      {
        id: "p3", authorId: "mia",
        caption: "Alongamento de 10 minutos para começar o dia. #yoga #bemestar",
        gradient: GRADIENTS[3], mediaLabel: "Foto de exemplo", likes: 89, liked: false, saved: false, shares: 2,
        comments: [{ id: "c3", author: "ana.treina", text: "Vou testar amanhã cedo." }],
      },
    ],
    stories: [
      { id: "s1", authorId: "ana", label: "Treino de hoje", gradient: GRADIENTS[1], viewed: false },
      { id: "s2", authorId: "leo", label: "Dica rápida", gradient: GRADIENTS[2], viewed: false },
      { id: "s3", authorId: "mia", label: "Bom dia", gradient: GRADIENTS[4], viewed: true },
      { id: "s4", authorId: "rafa", label: "Corrida 6h", gradient: GRADIENTS[5], viewed: false },
    ],
    reels: [
      {
        id: "r1", authorId: "ana", caption: "Agachamento perfeito em 30 segundos #treino",
        gradient: GRADIENTS[0], likes: 1204, liked: false, saved: false,
        comments: [{ id: "rc1", author: "mia.movah", text: "Salvei para o treino de amanhã." }],
      },
      {
        id: "r2", authorId: "leo", caption: "Supino: pegada certa, ombro seguro #hipertrofia",
        gradient: GRADIENTS[2], likes: 986, liked: false, saved: false, comments: [],
      },
      {
        id: "r3", authorId: "mia", caption: "Respiração para baixar o estresse #bemestar",
        gradient: GRADIENTS[4], likes: 432, liked: false, saved: false, comments: [],
      },
    ],
    evolution: [
      { id: "e1", date: "2026-11-20", weight: "84,0", waist: "92", arm: "36", note: "Início do acompanhamento (exemplo).", shared: false },
      { id: "e2", date: "2026-12-05", weight: "82,4", waist: "89", arm: "36,5", note: "Treinando 4x por semana.", shared: false },
      { id: "e3", date: "2026-12-18", weight: "81,1", waist: "87", arm: "37", note: "Evolução visível nas fotos.", shared: true },
    ],
    programs: [
      {
        id: "prog1", title: "Desafio Movah 30 dias", desc: "Programa de exemplo: 30 dias de treinos guiados para criar o hábito.",
        price: 4990, gradient: GRADIENTS[0], level: "Iniciante",
        modules: [
          { title: "Semana 1 — Base", lessons: [
              { title: "Boas-vindas e como funciona", duration: "6 min", free: true },
              { title: "Treino A — corpo todo", duration: "32 min", free: false },
              { title: "Treino B — mobilidade", duration: "18 min", free: false },
          ]},
          { title: "Semana 2 — Progressão", lessons: [
              { title: "Treino C — força", duration: "38 min", free: false },
              { title: "Nutrição simples do desafio", duration: "12 min", free: false },
          ]},
        ],
      },
      {
        id: "prog2", title: "Hipertrofia Movah", desc: "Programa de exemplo: 8 semanas de musculação com progressão de carga.",
        price: 9990, gradient: GRADIENTS[2], level: "Intermediário",
        modules: [
          { title: "Módulo 1 — Fundamentos", lessons: [
              { title: "Como montar sua semana", duration: "10 min", free: true },
              { title: "Peito e tríceps", duration: "45 min", free: false },
          ]},
          { title: "Módulo 2 — Volume", lessons: [
              { title: "Costas e bíceps", duration: "48 min", free: false },
              { title: "Pernas completo", duration: "52 min", free: false },
          ]},
        ],
      },
      {
        id: "prog3", title: "Comece a se mover (grátis)", desc: "Programa gratuito de exemplo para conhecer a Movah.",
        price: 0, gradient: GRADIENTS[3], level: "Todos",
        modules: [
          { title: "Primeiros passos", lessons: [
              { title: "Caminhada guiada de 15 min", duration: "15 min", free: true },
              { title: "Alongamento completo", duration: "12 min", free: true },
          ]},
        ],
      },
    ],
    products: [
      { id: "prod1", name: "Whey Protein 900g (exemplo)", category: "Suplementos", desc: "Produto de exemplo da loja Movah.", price: 14990, stock: 24, gradient: GRADIENTS[1], emojiLabel: "WHEY" },
      { id: "prod2", name: "Camiseta Movah (exemplo)", category: "Roupas", desc: "Camiseta de treino de exemplo.", price: 7990, stock: 58, gradient: GRADIENTS[0], emojiLabel: "MOVAH" },
      { id: "prod3", name: "Creatina 300g (exemplo)", category: "Suplementos", desc: "Produto de exemplo da loja Movah.", price: 8990, stock: 8, gradient: GRADIENTS[4], emojiLabel: "CREATINA" },
      { id: "prod4", name: "Garrafa térmica 1L (exemplo)", category: "Acessórios", desc: "Acessório de exemplo.", price: 5990, stock: 40, gradient: GRADIENTS[5], emojiLabel: "1L" },
    ],
    orders: [
      { id: "o1", code: "MOV-L-LOCAL1", kind: "loja", title: "Whey Protein 900g", total: 14990, status: "Aguardando Pix", customer: "@ana.treina", mine: false, createdLabel: "há 3 h (exemplo)" },
      { id: "o2", code: "MOV-P-LOCAL2", kind: "programa", title: "Desafio Movah 30 dias", total: 4990, status: "Aguardando Pix", customer: "@leo.fit", mine: false, createdLabel: "há 27 h (exemplo)" },
      { id: "o3", code: "MOV-L-LOCAL3", kind: "loja", title: "Camiseta Movah", total: 7990, status: "Pix confirmado", customer: "@mia.movah", mine: false, createdLabel: "ontem (exemplo)" },
      { id: "o4", code: "MOV-L-LOCAL4", kind: "loja", title: "Whey + camiseta", total: 22980, status: "Preparando", customer: "@rafa.run", mine: false, createdLabel: "ontem (exemplo)" },
      { id: "o5", code: "MOV-P-LOCAL5", kind: "programa", title: "Hipertrofia Movah", total: 9990, status: "Acesso liberado", customer: "@ana.treina", mine: false, createdLabel: "há 2 dias (exemplo)" },
      { id: "o6", code: "MOV-L-LOCAL6", kind: "loja", title: "Garrafa térmica 1L", total: 5990, status: "Entregue", customer: "@mia.movah", mine: false, createdLabel: "há 4 dias (exemplo)" },
    ],
    conversations: [
      {
        id: "conv1", title: "ana.treina", group: false,
        messages: [
          { from: "ana.treina", text: "Oi! Vi seu post oficial, quando abre o Desafio?" },
          { from: "voce", text: "Oi, Ana! Em breve — estou testando a plataforma." },
        ],
      },
      {
        id: "conv2", title: "Grupo Treino 6h (exemplo)", group: true,
        messages: [
          { from: "leo.fit", text: "Amanhã treino de costas, quem vem?" },
          { from: "mia.movah", text: "Eu vou! Levo o alongamento no final." },
        ],
      },
    ],
    notifications: [
      { id: "n1", text: "@ana.treina curtiu sua publicação oficial. (exemplo)", read: false },
      { id: "n2", text: "@leo.fit começou a seguir você. (exemplo)", read: false },
      { id: "n3", text: "Novo pedido aguardando Pix no Admin local. (exemplo)", read: true },
    ],
    reports: [
      { id: "rep1", target: "Comentário de @usuario (exemplo)", reason: "Spam", status: "Aberta" },
      { id: "rep2", target: "Post de @conta.nova (exemplo)", reason: "Conteúdo inadequado", status: "Em análise" },
      { id: "rep3", target: "Story de @perfil.x (exemplo)", reason: "Propaganda", status: "Resolvida" },
    ],
    audit: [
      "Pedido MOV-L-LOCAL1 criado (exemplo)",
      "Pix do pedido MOV-L-LOCAL3 confirmado no teste local (exemplo)",
      "Nova matrícula em Hipertrofia Movah (exemplo)",
      "Denúncia aberta aguardando revisão (exemplo)",
    ],
    cart: {},
    enrolled: [],
    settings: {
      name: "Você (dono)", bio: "Testando a Movah no modo local.", goal: "Lançar a Movah",
      privateProfile: false, notifLikes: true, notifMessages: true,
    },
  };
}

/* --------------------------------- helpers --------------------------------- */

function money(cents: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function initials(name: string): string {
  return name.replace(/[^A-Za-zÀ-ÿ ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "M";
}

/** Lê uma imagem do aparelho e reduz para caber no localStorage. */
function readImage(file: File, done: (dataUrl: string) => void) {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const max = 900;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) { done(String(reader.result)); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      done(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.src = String(reader.result);
  };
  reader.readAsDataURL(file);
}

const ORDER_COLUMNS: OrderStatus[] = [
  "Aguardando Pix", "Pix confirmado", "Preparando", "Enviado", "Entregue", "Acesso liberado", "Cancelado / expirado",
];
const REPORT_COLUMNS = ["Aberta", "Em análise", "Resolvida", "Descartada"];

/* ------------------------------- componente -------------------------------- */

export default function LocalMode() {
  const [state, setState] = useState<LocalState>(() => seedState());
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<View>("feed");
  const [drawer, setDrawer] = useState(false);
  const [toast, setToast] = useState("");
  const [storyOpen, setStoryOpen] = useState<LocalStory | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  // Hidratação a partir do localStorage: só existe no navegador, por isso o
  // estado inicial é o seed e a leitura acontece uma vez, após montar.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (raw) setState({ ...seedState(), ...(JSON.parse(raw) as LocalState) });
    } catch { /* mantém o seed */ }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* cheio: segue sem salvar */ }
  }, [state, loaded]);

  function showToast(text: string) {
    setToast(text);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 3400);
  }

  function update(fn: (s: LocalState) => LocalState, auditText?: string) {
    setState((s) => {
      const next = fn(s);
      return auditText ? { ...next, audit: [auditText, ...next.audit].slice(0, 60) } : next;
    });
  }

  function resetLocal() {
    if (!window.confirm("Reiniciar os dados do modo local de teste? Suas alterações locais serão apagadas.")) return;
    window.localStorage.removeItem(STORAGE_KEY);
    setState(seedState());
    setView("feed");
    showToast("Dados locais reiniciados.");
  }

  const me = state.users[0];
  const userById = (id: string) => state.users.find((u) => u.id === id) ?? me;
  const unread = state.notifications.filter((n) => !n.read).length;
  const cartCount = Object.values(state.cart).reduce((a, b) => a + b, 0);

  function go(next: View) {
    setView(next);
    setDrawer(false);
    window.scrollTo({ top: 0 });
  }

  const navSections: Array<{ title: string; items: Array<{ view: View; label: string; badge?: number }> }> = [
    { title: "Principal", items: [
      { view: "feed", label: "Início" },
      { view: "explorar", label: "Explorar" },
      { view: "publicar", label: "Publicar" },
      { view: "reels", label: "Vídeos curtos" },
      { view: "mensagens", label: "Mensagens" },
      { view: "notificacoes", label: "Notificações", badge: unread },
    ]},
    { title: "Minha jornada", items: [
      { view: "perfil", label: "Meu perfil" },
      { view: "evolucao", label: "Evolução" },
      { view: "programas", label: "Programas" },
      { view: "loja", label: "Loja" },
      { view: "carrinho", label: "Carrinho", badge: cartCount },
      { view: "compras", label: "Minhas compras" },
    ]},
    { title: "Conta", items: [
      { view: "config", label: "Configurações" },
      { view: "admin", label: "Admin / CRM (local)" },
    ]},
  ];

  const navList = (
    <div className="nav-sections">
      {navSections.map((section) => (
        <div className="nav-section" key={section.title}>
          <div className="nav-section-title">{section.title}</div>
          <nav className="nav">
            {section.items.map((item) => (
              <button key={item.view} className={view === item.view ? "active" : ""} onClick={() => go(item.view)}>
                <span className="nav-item-main">{item.label}</span>
                {item.badge ? <span className="badge">{item.badge}</span> : null}
              </button>
            ))}
          </nav>
        </div>
      ))}
    </div>
  );

  return (
    <div className="local-root">
      <div className="local-banner" role="note">
        <strong>Modo de teste da Movah.</strong>
        <span>Exemplos só neste aparelho. Nada aqui é usuário, venda ou pagamento real.</span>
        <FullscreenButton />
        <button className="btn secondary small" onClick={resetLocal}>Reiniciar dados locais</button>
        <Link className="btn secondary small" href="/">Sair do modo local</Link>
      </div>

      {view === "reels" ? (
        <ReelsLocal state={state} update={update} userById={userById} go={go} showToast={showToast} />
      ) : view === "admin" ? (
        <AdminLocal state={state} update={update} go={go} showToast={showToast} />
      ) : (
        <div className="shell local-shell">
          <aside className="sidebar">
            <MovahLogo className="brand-logo local-logo" />
            {navList}
            <p className="muted small">Modo local: suas alterações ficam salvas neste navegador.</p>
          </aside>

          <main className="main">
            <header className="local-topbar">
              <button className="round-icon-btn" aria-label="Abrir menu" title="Menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
              <MovahLogo className="local-logo-small local-topbar-mark" markOnly />
              <button className="round-icon-btn" aria-label="Notificações" onClick={() => go("notificacoes")}>
                <Icon name="bell" />{unread ? <span className="icon-badge">{unread}</span> : null}
              </button>
            </header>

            {view === "feed" && (
              <FeedLocal state={state} update={update} userById={userById} go={go} showToast={showToast}
                openStory={(story) => {
                  setStoryOpen(story);
                  update((s) => ({ ...s, stories: s.stories.map((x) => x.id === story.id ? { ...x, viewed: true } : x) }));
                }} />
            )}
            {view === "explorar" && <ExploreLocal state={state} update={update} userById={userById} showToast={showToast} />}
            {view === "publicar" && <PublishLocal update={update} go={go} showToast={showToast} />}
            {view === "perfil" && <ProfileLocal state={state} update={update} go={go} showToast={showToast} />}
            {view === "evolucao" && <EvolutionLocal state={state} update={update} showToast={showToast} />}
            {view === "programas" && <ProgramsLocal state={state} update={update} go={go} showToast={showToast} />}
            {view === "loja" && <ShopLocal state={state} update={update} go={go} showToast={showToast} />}
            {view === "carrinho" && <CartLocal state={state} update={update} go={go} showToast={showToast} />}
            {view === "mensagens" && <MessagesLocal state={state} update={update} showToast={showToast} />}
            {view === "notificacoes" && <NotificationsLocal state={state} update={update} />}
            {view === "compras" && <PurchasesLocal state={state} go={go} />}
            {view === "config" && <SettingsLocal state={state} update={update} showToast={showToast} resetLocal={resetLocal} />}
          </main>

          <aside className="rightbar">
            <section className="card panel">
              <h3>Sugestões de exemplo</h3>
              {state.users.slice(1).map((u) => (
                <div className="row" key={u.id} style={{ marginTop: ".7rem" }}>
                  <Avatar user={u} />
                  <div className="grow">
                    <div className="username">@{u.username}</div>
                    <div className="muted small">{u.followers.toLocaleString("pt-BR")} seguidores</div>
                  </div>
                  <FollowButton user={u} update={update} showToast={showToast} />
                </div>
              ))}
            </section>
            <section className="card panel">
              <h3>Para valer de verdade</h3>
              <p className="muted small">
                Este modo é só para você ver as telas, com exemplos neste aparelho.
              </p>
            </section>
          </aside>
        </div>
      )}

      {drawer && (
        <div className="drawer-layer">
          <button className="drawer-backdrop" aria-label="Fechar menu" onClick={() => setDrawer(false)} />
          <aside className="drawer">
            <div className="drawer-head">
              <MovahLogo className="brand-logo" />
              <button className="round-icon-btn" aria-label="Fechar" title="Fechar" onClick={() => setDrawer(false)}><Icon name="close" /></button>
            </div>
            <div className="drawer-scroll">{navList}</div>
          </aside>
        </div>
      )}

      {storyOpen && (
        <div className="modal-backdrop" onClick={() => setStoryOpen(null)}>
          <div className="local-story-viewer" style={{ background: storyOpen.gradient }} onClick={(e) => e.stopPropagation()}>
            <div className="row">
              <strong>@{userById(storyOpen.authorId).username}</strong>
              <span className="grow" />
              <button className="round-icon-btn" aria-label="Fechar story" title="Fechar" onClick={() => setStoryOpen(null)}><Icon name="close" /></button>
            </div>
            <p className="local-story-label">{storyOpen.label}</p>
            <p className="small">Story de exemplo do modo local. No app real, stories somem em 24 horas.</p>
            <button
              type="button"
              className="round-icon-btn"
              aria-label={storyOpen.liked ? "Descurtir story" : "Curtir story"}
              aria-pressed={Boolean(storyOpen.liked)}
              title="Curtir"
              style={storyOpen.liked ? { color: "#f43f5e" } : undefined}
              onClick={() => {
                const liked = !storyOpen.liked;
                setStoryOpen({ ...storyOpen, liked });
                update((state) => ({ ...state, stories: state.stories.map((x) => x.id === storyOpen.id ? { ...x, liked } : x) }));
              }}
            >
              <Icon name="heart" filled={Boolean(storyOpen.liked)} />
            </button>
          </div>
        </div>
      )}

      <nav className="local-bottombar" aria-label="Navegação principal">
        <button aria-label="Início" title="Início" className={view === "feed" ? "active" : ""} onClick={() => go("feed")}><Icon name="home" /></button>
        <button aria-label="Explorar" title="Explorar" className={view === "explorar" ? "active" : ""} onClick={() => go("explorar")}><Icon name="compass" /></button>
        <button aria-label="Publicar" title="Publicar" className="local-publish-btn" onClick={() => go("publicar")}><Icon name="create" /></button>
        <button aria-label="Vídeos curtos" title="Vídeos curtos" className={view === "reels" ? "active" : ""} onClick={() => go("reels")}><Icon name="reels" /></button>
        <button aria-label="Perfil" title="Perfil" className={view === "perfil" ? "active" : ""} onClick={() => go("perfil")}><Icon name="profile" /></button>
      </nav>

      {toast && <div className="local-toast" role="status">{toast}</div>}
    </div>
  );
}

/* ------------------------------ peças comuns ------------------------------- */

type UpdateFn = (fn: (s: LocalState) => LocalState, auditText?: string) => void;

function Avatar({ user, big }: { user: LocalUser; big?: boolean }) {
  return (
    <span className="avatar" style={{
      background: `linear-gradient(135deg, hsl(${user.hue} 80% 45%), hsl(${(user.hue + 60) % 360} 85% 55%))`,
      ...(big ? { width: 96, height: 96, fontSize: "2rem" } : {}),
    }} aria-hidden="true">{initials(user.name)}</span>
  );
}

function FollowButton({ user, update, showToast }: { user: LocalUser; update: UpdateFn; showToast: (t: string) => void }) {
  if (user.id === "eu") return null;
  return (
    <button className={user.following ? "btn secondary small" : "btn small"}
      onClick={() => {
        update((s) => ({ ...s, users: s.users.map((u) => u.id === user.id
          ? { ...u, following: !u.following, followers: u.followers + (u.following ? -1 : 1) } : u) }));
        showToast(user.following ? `Você deixou de seguir @${user.username} (local).` : `Agora você segue @${user.username} (local).`);
      }}>
      {user.following ? "Seguindo" : "Seguir"}
    </button>
  );
}

function PostCardLocal({ post, author, update, showToast }: {
  post: LocalPost; author: LocalUser; update: UpdateFn; showToast: (t: string) => void;
}) {
  const [comment, setComment] = useState("");
  const [showComments, setShowComments] = useState(false);

  const patch = (fn: (p: LocalPost) => LocalPost, audit?: string) =>
    update((s) => ({ ...s, posts: s.posts.map((p) => p.id === post.id ? fn(p) : p) }), audit);

  return (
    <article className="card post">
      <div className="post-head">
        <Avatar user={author} />
        <div className="grow">
          <div className="username">@{author.username} {post.official && <span className="badge green">Oficial Movah</span>}</div>
          <div className="muted small">{author.name} · modo local</div>
        </div>
        <FollowButton user={author} update={update} showToast={showToast} />
      </div>
      <div className="media-box local-media" style={post.image ? undefined : { background: post.gradient }}>
        {post.image
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={post.image} alt="Imagem publicada no modo local" />
          : <span className="local-media-label">{post.mediaLabel}</span>}
      </div>
      <div className="post-body">
        <div className="post-actions">
          <IconButton icon="heart" label={post.liked ? "Descurtir" : "Curtir"} count={post.likes} active={post.liked} filled={post.liked}
            onClick={() => patch((p) => ({ ...p, liked: !p.liked, likes: p.likes + (p.liked ? -1 : 1) }))} />
          <IconButton icon="comment" label="Comentários" count={post.comments.length} active={showComments} onClick={() => setShowComments((v) => !v)} />
          <IconButton icon="share" label="Compartilhar" count={post.shares}
            onClick={() => { patch((p) => ({ ...p, shares: p.shares + 1 })); showToast("Compartilhado no modo local (sem link real)."); }} />
          <IconButton icon="bookmark" label={post.saved ? "Remover dos salvos" : "Salvar"} active={post.saved} filled={post.saved} className="save-action"
            onClick={() => { patch((p) => ({ ...p, saved: !p.saved })); showToast(post.saved ? "Removido dos salvos (local)." : "Salvo."); }} />
          <ActionMenu label="Opções da publicação" items={[{
            icon: "flag", label: "Denunciar publicação",
            onClick: () => {
              update((s) => ({ ...s, reports: [{ id: uid("rep"), target: `Post de @${author.username} (local)`, reason: "Denunciado no modo local", status: "Aberta" }, ...s.reports] }),
                `Denúncia local criada para post de @${author.username}`);
              showToast("Denúncia registrada no Admin local.");
            },
          }]} />
        </div>
        <p className="caption"><strong>@{author.username}</strong> {post.caption}</p>
        {showComments && (
          <div className="comments">
            {post.comments.map((c) => (
              <div className="comment" key={c.id}>
                <span className="avatar" style={{ width: 32, height: 32, fontSize: ".8rem" }}>{initials(c.author)}</span>
                <p className="caption"><strong>@{c.author}</strong> {c.text}</p>
              </div>
            ))}
            <form className="inline-form" onSubmit={(e) => {
              e.preventDefault();
              if (!comment.trim()) return;
              patch((p) => ({ ...p, comments: [...p.comments, { id: uid("c"), author: "voce", text: comment.trim() }] }));
              setComment("");
            }}>
              <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comentar no modo local…" aria-label="Comentário" />
              <IconButton icon="send" label="Enviar" className="comment-send" type="submit" />
            </form>
          </div>
        )}
      </div>
    </article>
  );
}

/* ---------------------------------- feed ----------------------------------- */

function FeedLocal({ state, update, userById, go, showToast, openStory }: {
  state: LocalState; update: UpdateFn; userById: (id: string) => LocalUser;
  go: (v: View) => void; showToast: (t: string) => void; openStory: (s: LocalStory) => void;
}) {
  return (
    <>
      <section className="card stories" aria-label="Stories de exemplo">
        {state.stories.map((story) => {
          const author = userById(story.authorId);
          return (
            <button className="story" key={story.id} onClick={() => openStory(story)}>
              <span className={`story-ring ${story.viewed ? "viewed" : ""}`}><Avatar user={author} /></span>
              <span className="small">@{author.username}</span>
            </button>
          );
        })}
      </section>
      <div className="row">
        <h2 className="grow" style={{ margin: 0 }}>Feed</h2>
        <button className="btn small" onClick={() => go("publicar")}>Publicar</button>
      </div>
      {state.posts.map((post) => (
        <PostCardLocal key={post.id} post={post} author={userById(post.authorId)} update={update} showToast={showToast} />
      ))}
      <p className="muted small">Fim do feed local. No app real, aqui entram posts de quem você segue + oficiais da Movah.</p>
    </>
  );
}

/* -------------------------------- explorar --------------------------------- */

function ExploreLocal({ state, update, userById, showToast }: {
  state: LocalState; update: UpdateFn; userById: (id: string) => LocalUser; showToast: (t: string) => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase().replace(/^#/, "");
  const tags = useMemo(() => {
    const found = new Set<string>();
    state.posts.forEach((p) => (p.caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).forEach((t) => found.add(t)));
    return [...found];
  }, [state.posts]);
  const posts = state.posts.filter((p) => !q || p.caption.toLowerCase().includes(q) || userById(p.authorId).username.includes(q));
  const people = state.users.filter((u) => u.id !== "eu" && (!q || u.username.includes(q) || u.name.toLowerCase().includes(q)));

  return (
    <>
      <h2 style={{ margin: 0 }}>Explorar</h2>
      <input className="searchbar" value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder="Buscar pessoas, legendas ou #hashtag (local)" aria-label="Buscar" />
      <div className="tabs">
        {tags.map((tag) => (
          <button key={tag} className={q === tag.slice(1) ? "active" : ""} onClick={() => setQuery(tag)}>{tag}</button>
        ))}
        {query && <button onClick={() => setQuery("")}>Limpar</button>}
      </div>
      <section className="card panel">
        <h3>Pessoas de exemplo</h3>
        {people.length === 0 && <p className="muted">Ninguém encontrado nesta busca local.</p>}
        {people.map((u) => (
          <div className="row" key={u.id} style={{ marginTop: ".7rem" }}>
            <Avatar user={u} />
            <div className="grow">
              <div className="username">@{u.username}</div>
              <div className="muted small">{u.bio}</div>
            </div>
            <FollowButton user={u} update={update} showToast={showToast} />
          </div>
        ))}
      </section>
      <div className="grid">
        {posts.map((p) => (
          <button className="grid-item" key={p.id} style={{ background: p.gradient }}
            onClick={() => showToast(`@${userById(p.authorId).username}: ${p.caption.slice(0, 80)}…`)}>
            {p.image
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={p.image} alt="" />
              : <span>{p.mediaLabel}</span>}
          </button>
        ))}
      </div>
      {posts.length === 0 && <p className="muted">Nenhuma publicação local para “{query}”.</p>}
    </>
  );
}

/* --------------------------------- publicar -------------------------------- */

function PublishLocal({ update, go, showToast }: { update: UpdateFn; go: (v: View) => void; showToast: (t: string) => void }) {
  const [caption, setCaption] = useState("");
  const [image, setImage] = useState<string | undefined>(undefined);
  const [official, setOfficial] = useState(false);

  return (
    <section className="card panel">
      <h2 style={{ marginTop: 0 }}>Publicar (local)</h2>
      <p className="muted">A publicação entra no feed deste navegador. Foto escolhida do seu aparelho fica só aqui.</p>
      <div className="form">
        <label>
          Legenda
          <textarea rows={4} value={caption} onChange={(e) => setCaption(e.target.value)}
            placeholder="Como foi o treino de hoje? Use #hashtags se quiser." />
        </label>
        <label>
          Foto do aparelho (opcional)
          <input type="file" accept="image/*" onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) readImage(file, setImage);
          }} />
        </label>
        {image && (
          <div className="media-box local-media">
            <img src={image} alt="Prévia da foto escolhida" />
          </div>
        )}
        <label className="checkbox">
          <input type="checkbox" checked={official} onChange={(e) => setOfficial(e.target.checked)} />
          Publicação oficial da Movah (para todos) — no app real, só o admin faz isso
        </label>
        <button className="btn" disabled={!caption.trim() && !image}
          onClick={() => {
            const post: LocalPost = {
              id: uid("p"), authorId: "eu", caption: caption.trim() || "Nova publicação local.",
              gradient: GRADIENTS[Math.floor(Math.random() * GRADIENTS.length)],
              mediaLabel: "Sua publicação local", image, likes: 0, liked: false, saved: false,
              shares: 0, official, comments: [],
            };
            update((s) => ({ ...s, posts: [post, ...s.posts] }),
              official ? "Publicação oficial local criada" : "Publicação local criada");
            showToast("Publicado no modo local. Veja no feed.");
            go("feed");
          }}>
          Publicar no modo local
        </button>
        <p className="muted small">Aqui dá para testar texto e foto.</p>
      </div>
    </section>
  );
}

/* ---------------------------------- perfil --------------------------------- */

function ProfileLocal({ state, update, go, showToast }: {
  state: LocalState; update: UpdateFn; go: (v: View) => void; showToast: (t: string) => void;
}) {
  const [tab, setTab] = useState<"posts" | "salvos">("posts");
  const myPosts = state.posts.filter((p) => p.authorId === "eu");
  const saved = state.posts.filter((p) => p.saved);
  const shown = tab === "posts" ? myPosts : saved;
  const followingCount = state.users.filter((u) => u.following).length;

  return (
    <>
      <section className="card profile-head">
        <div className="profile-top">
          <Avatar user={state.users[0]} big />
          <div className="grow">
            <h2 style={{ margin: "0 0 .2rem" }}>@voce <span className="badge green">Admin (local)</span></h2>
            <div className="muted">{state.settings.name}</div>
            <p className="caption" style={{ margin: ".5rem 0" }}>{state.settings.bio}</p>
            <div className="muted small">Meta: {state.settings.goal} · Perfil {state.settings.privateProfile ? "privado" : "público"} (local)</div>
          </div>
        </div>
        <div className="stats">
          <span><strong>{myPosts.length}</strong> publicações</span>
          <span><strong>{state.users[0].followers}</strong> seguidores</span>
          <span><strong>{followingCount}</strong> seguindo</span>
          <span><strong>{state.evolution.length}</strong> registros de evolução</span>
        </div>
        <div className="row">
          <button className="btn secondary small" onClick={() => go("config")}>Editar perfil</button>
          <button className="btn secondary small" onClick={() => go("evolucao")}>Minha evolução</button>
          <button className="btn secondary small" onClick={() => go("compras")}>Minhas compras</button>
        </div>
      </section>
      <div className="tabs icon-tabs" role="tablist" aria-label="Seções do perfil">
        <button role="tab" aria-selected={tab === "posts"} aria-label="Publicações" title="Publicações" className={tab === "posts" ? "active" : ""} onClick={() => setTab("posts")}><Icon name="grid" /></button>
        <button role="tab" aria-selected={tab === "salvos"} aria-label="Salvos" title="Salvos" className={tab === "salvos" ? "active" : ""} onClick={() => setTab("salvos")}><Icon name="bookmark" filled={tab === "salvos"} /></button>
      </div>
      {shown.length === 0 && <p className="muted">{tab === "posts" ? "Você ainda não publicou no modo local." : "Nada salvo ainda. Suas publicações salvas aparecem aqui."}</p>}
      <div className="grid">
        {shown.map((p) => (
          <button className="grid-item" key={p.id} style={{ background: p.gradient }}
            onClick={() => showToast(p.caption.slice(0, 90))}>
            {p.image
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={p.image} alt="" />
              : <span>{p.mediaLabel}</span>}
          </button>
        ))}
      </div>
      <section className="card panel">
        <h3>Quem você segue (local)</h3>
        {state.users.slice(1).map((u) => (
          <div className="row" key={u.id} style={{ marginTop: ".7rem" }}>
            <Avatar user={u} />
            <div className="grow"><div className="username">@{u.username}</div><div className="muted small">{u.bio}</div></div>
            <FollowButton user={u} update={update} showToast={showToast} />
          </div>
        ))}
      </section>
    </>
  );
}

/* --------------------------------- evolução -------------------------------- */

function EvolutionLocal({ state, update, showToast }: { state: LocalState; update: UpdateFn; showToast: (t: string) => void }) {
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), weight: "", waist: "", arm: "", note: "" });
  const [photo, setPhoto] = useState<string | undefined>(undefined);
  const entries = [...state.evolution].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <h2 style={{ margin: 0 }}>Minha evolução</h2>
      <div className="notice">Privada por padrão: no app real, nem o admin vê suas fotos e medidas. Aqui fica só neste navegador.</div>
      <section className="card panel">
        <h3 style={{ marginTop: 0 }}>Novo registro local</h3>
        <div className="form">
          <div className="form-row">
            <label>Data<input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
            <label>Peso (kg)<input inputMode="decimal" value={form.weight} onChange={(e) => setForm({ ...form, weight: e.target.value })} placeholder="81,1" /></label>
          </div>
          <div className="form-row">
            <label>Cintura (cm)<input inputMode="decimal" value={form.waist} onChange={(e) => setForm({ ...form, waist: e.target.value })} placeholder="87" /></label>
            <label>Braço (cm)<input inputMode="decimal" value={form.arm} onChange={(e) => setForm({ ...form, arm: e.target.value })} placeholder="37" /></label>
          </div>
          <label>Foto do aparelho (opcional)
            <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) readImage(f, setPhoto); }} />
          </label>
          {photo && (
            <div className="media-box local-media">
              <img src={photo} alt="Prévia da foto de evolução" />
            </div>
          )}
          <label>Observação<textarea rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
          <button className="btn" disabled={!form.weight.trim()}
            onClick={() => {
              update((s) => ({ ...s, evolution: [...s.evolution, { id: uid("e"), ...form, photo, shared: false }] }));
              setForm({ ...form, weight: "", waist: "", arm: "", note: "" });
              setPhoto(undefined);
              showToast("Registro de evolução salvo localmente (privado).");
            }}>
            Salvar registro privado
          </button>
        </div>
      </section>
      <section className="card panel timeline">
        <h3 style={{ marginTop: 0 }}>Linha do tempo</h3>
        {entries.map((entry) => (
          <div className="timeline-item" key={entry.id}>
            {entry.photo
              // eslint-disable-next-line @next/next/no-img-element
              ? <img className="local-evolution-photo" src={entry.photo} alt="Foto de evolução local" />
              : <span className="local-evolution-photo local-evolution-placeholder">sem foto</span>}
            <div className="grow">
              <strong>{new Date(`${entry.date}T12:00:00`).toLocaleDateString("pt-BR")}</strong>
              <div className="muted small">Peso {entry.weight} kg · Cintura {entry.waist || "—"} cm · Braço {entry.arm || "—"} cm</div>
              {entry.note && <p className="caption" style={{ margin: ".3rem 0" }}>{entry.note}</p>}
              <span className="badge">{entry.shared ? "Compartilhado (local)" : "Privado"}</span>
            </div>
            <ActionMenu label="Opções do registro de evolução" items={[
              {
                icon: entry.shared ? "lock" : "users",
                label: entry.shared ? "Tornar privado" : "Compartilhar",
                onClick: () => update((s) => ({ ...s, evolution: s.evolution.map((x) => x.id === entry.id ? { ...x, shared: !x.shared } : x) })),
              },
              {
                icon: "trash", label: "Excluir registro", danger: true,
                onClick: () => { update((s) => ({ ...s, evolution: s.evolution.filter((x) => x.id !== entry.id) })); showToast("Registro local excluído."); },
              },
            ]} />
          </div>
        ))}
      </section>
    </>
  );
}

/* ------------------------------ vídeos curtos ------------------------------ */

function ReelsLocal({ state, update, userById, go, showToast }: {
  state: LocalState; update: UpdateFn; userById: (id: string) => LocalUser;
  go: (v: View) => void; showToast: (t: string) => void;
}) {
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const patch = (id: string, fn: (r: LocalReel) => LocalReel) =>
    update((s) => ({ ...s, reels: s.reels.map((r) => r.id === id ? fn(r) : r) }));

  return (
    <div className="local-reels">
      <button className="local-reels-back" onClick={() => go("feed")}>← Voltar</button>
      <span className="local-reels-tag">Vídeos curtos — fundos de exemplo, sem internet</span>
      {state.reels.map((reel) => {
        const author = userById(reel.authorId);
        return (
          <section className="local-reel" key={reel.id} style={{ background: reel.gradient }}>
            <span className="local-reel-play" aria-hidden="true"><Icon name="play" size={30} /></span>
            <div className="local-reel-info">
              <div className="row">
                <Avatar user={author} />
                <strong>@{author.username}</strong>
                <FollowButton user={author} update={update} showToast={showToast} />
              </div>
              <p className="caption">{reel.caption}</p>
              <p className="small">No app real, aqui toca o vídeo de verdade, um por vez, em tela cheia.</p>
            </div>
            <div className="local-reel-actions">
              <button aria-label="Curtir" className={reel.liked ? "active" : ""}
                onClick={() => patch(reel.id, (r) => ({ ...r, liked: !r.liked, likes: r.likes + (r.liked ? -1 : 1) }))}>
                <Icon name="heart" filled={reel.liked} /><span>{reel.likes.toLocaleString("pt-BR")}</span>
              </button>
              <button aria-label="Comentários" onClick={() => setCommentsFor(commentsFor === reel.id ? null : reel.id)}>
                <Icon name="comment" /><span>{reel.comments.length}</span>
              </button>
              <button aria-label="Salvar" className={reel.saved ? "active" : ""}
                onClick={() => { patch(reel.id, (r) => ({ ...r, saved: !r.saved })); showToast(reel.saved ? "Removido dos salvos (local)." : "Vídeo salvo localmente."); }}>
                <Icon name="bookmark" filled={reel.saved} />
              </button>
              <button aria-label="Compartilhar" onClick={() => showToast("Compartilhamento local: no app real gera o link do vídeo.")}>
                <Icon name="share" />
              </button>
            </div>
            {commentsFor === reel.id && (
              <div className="local-reel-comments">
                <div className="row"><strong>Comentários</strong><span className="grow" />
                  <button className="round-icon-btn" aria-label="Fechar comentários" title="Fechar" onClick={() => setCommentsFor(null)}><Icon name="close" /></button></div>
                {reel.comments.map((c) => <p key={c.id} className="caption"><strong>@{c.author}</strong> {c.text}</p>)}
                {reel.comments.length === 0 && <p className="muted">Seja o primeiro a comentar (local).</p>}
                <form className="inline-form" onSubmit={(e) => {
                  e.preventDefault();
                  if (!comment.trim()) return;
                  patch(reel.id, (r) => ({ ...r, comments: [...r.comments, { id: uid("rc"), author: "voce", text: comment.trim() }] }));
                  setComment("");
                }}>
                  <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comentar…" aria-label="Comentário do vídeo" />
                  <IconButton icon="send" label="Enviar" className="comment-send" type="submit" />
                </form>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/* -------------------------------- programas -------------------------------- */

function ProgramsLocal({ state, update, go, showToast }: {
  state: LocalState; update: UpdateFn; go: (v: View) => void; showToast: (t: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [lesson, setLesson] = useState<string | null>(null);
  const open = state.programs.find((p) => p.id === openId) ?? null;

  function buyLocal(program: Program) {
    const existing = state.orders.find((o) => o.mine && o.kind === "programa" && o.title === program.title && o.status === "Aguardando Pix");
    if (existing) { showToast(`Você já tem o pedido local ${existing.code} aguardando. Veja em Minhas compras.`); go("compras"); return; }
    const code = `MOV-P-LOCAL${Math.floor(100 + Math.random() * 900)}`;
    update((s) => ({ ...s, orders: [{
      id: uid("o"), code, kind: "programa" as const, title: program.title, total: program.price,
      status: "Aguardando Pix" as OrderStatus, customer: "@voce", mine: true, createdLabel: "agora (teste local)",
    }, ...s.orders] }), `Pedido local ${code} criado para ${program.title}`);
    showToast(`Pedido de teste ${code} criado. No app real, abriria seu WhatsApp Business — aqui não abre nada.`);
    go("compras");
  }

  if (open) {
    const enrolled = state.enrolled.includes(open.id);
    return (
      <>
        <button className="btn secondary small" onClick={() => setOpenId(null)}>← Programas</button>
        <section className="card panel">
          <div className="local-cover" style={{ background: open.gradient }}><span>{open.title}</span></div>
          <h2>{open.title}</h2>
          <p className="muted">{open.desc}</p>
          <p><span className="badge">{open.level}</span>{" "}
            <strong className="price">{open.price === 0 ? "Grátis" : money(open.price)}</strong></p>
          {enrolled
            ? <div className="success">Você está matriculado neste programa (local). Aulas liberadas abaixo.</div>
            : open.price === 0
              ? <button className="btn" onClick={() => {
                  update((s) => ({ ...s, enrolled: [...s.enrolled, open.id] }), `Matrícula local em ${open.title}`);
                  showToast("Matrícula gratuita feita no modo local.");
                }}>Matricular grátis (local)</button>
              : <button className="btn" onClick={() => buyLocal(open)}>Comprar pelo WhatsApp (teste local)</button>}
          <p className="muted small">
            No app real: o botão cria o pedido pendente com código e prazo de 48 horas, abre seu
            WhatsApp Business e o acesso só libera depois que você confirmar o Pix no Admin.
          </p>
          {open.modules.map((mod) => (
            <div key={mod.title}>
              <h3>{mod.title}</h3>
              {mod.lessons.map((item) => {
                const unlocked = item.free || enrolled;
                return (
                  <div className="row local-lesson" key={item.title}>
                    <span>{unlocked ? <Icon name="play" size={18} /> : <Icon name="lock" size={18} />}</span>
                    <div className="grow">
                      <div>{item.title}</div>
                      <div className="muted small">{item.duration}{item.free ? " · prévia gratuita" : ""}</div>
                    </div>
                    <button className="btn secondary small" disabled={!unlocked}
                      onClick={() => setLesson(item.title)}>
                      {unlocked ? "Assistir" : "Bloqueada"}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </section>
        {lesson && (
          <div className="modal-backdrop" onClick={() => setLesson(null)}>
            <div className="card panel local-modal" onClick={(e) => e.stopPropagation()}>
              <h3>{lesson}</h3>
              <div className="local-cover" style={{ background: open.gradient }}><span>▶ Aula de exemplo</span></div>
              <p className="muted">No app real, aqui toca o vídeo da aula, com progresso salvo na sua conta.</p>
              <button className="btn" onClick={() => setLesson(null)}>Fechar</button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <h2 style={{ margin: 0 }}>Programas de treinamento</h2>
      <p className="muted">Somente você, dono da Movah, publica programas pagos. Exemplos abaixo.</p>
      <div className="cards-grid">
        {state.programs.map((program) => (
          <article className="card product-card" key={program.id}>
            <div className="local-cover" style={{ background: program.gradient }}><span>{program.title}</span></div>
            <div className="card-body">
              <h3 style={{ margin: ".2rem 0" }}>{program.title}</h3>
              <p className="muted small">{program.desc}</p>
              <p><span className="badge">{program.level}</span>{" "}
                <strong className="price">{program.price === 0 ? "Grátis" : money(program.price)}</strong>
                {state.enrolled.includes(program.id) && <> <span className="badge green">Matriculado</span></>}</p>
              <button className="btn small" onClick={() => setOpenId(program.id)}>Ver programa</button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

/* ----------------------------------- loja ---------------------------------- */

function ShopLocal({ state, update, go, showToast }: {
  state: LocalState; update: UpdateFn; go: (v: View) => void; showToast: (t: string) => void;
}) {
  const [category, setCategory] = useState("Todas");
  const categories = ["Todas", ...new Set(state.products.map((p) => p.category))];
  const products = state.products.filter((p) => category === "Todas" || p.category === category);
  const cartCount = Object.values(state.cart).reduce((a, b) => a + b, 0);

  return (
    <>
      <div className="row">
        <h2 className="grow" style={{ margin: 0 }}>Loja Movah</h2>
        <button className="btn small" onClick={() => go("carrinho")}>Carrinho ({cartCount})</button>
      </div>
      <p className="muted">Somente você vende na loja. Produtos de exemplo do modo local.</p>
      <div className="tabs">
        {categories.map((c) => (
          <button key={c} className={category === c ? "active" : ""} onClick={() => setCategory(c)}>{c}</button>
        ))}
      </div>
      <div className="cards-grid">
        {products.map((product) => (
          <article className="card product-card" key={product.id}>
            <div className="local-cover" style={{ background: product.gradient }}><span>{product.emojiLabel}</span></div>
            <div className="card-body">
              <h3 style={{ margin: ".2rem 0" }}>{product.name}</h3>
              <p className="muted small">{product.desc}</p>
              <p><strong className="price">{money(product.price)}</strong>{" "}
                <span className="muted small">estoque local: {product.stock}</span></p>
              <button className="btn small" disabled={product.stock <= 0}
                onClick={() => {
                  update((s) => ({ ...s, cart: { ...s.cart, [product.id]: (s.cart[product.id] ?? 0) + 1 } }));
                  showToast(`${product.name} entrou no carrinho local.`);
                }}>
                {product.stock <= 0 ? "Sem estoque" : "Adicionar ao carrinho"}
              </button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

function CartLocal({ state, update, go, showToast }: {
  state: LocalState; update: UpdateFn; go: (v: View) => void; showToast: (t: string) => void;
}) {
  const [form, setForm] = useState({ name: "", phone: "", cep: "", address: "", city: "", uf: "" });
  const items = Object.entries(state.cart)
    .map(([id, qty]) => ({ product: state.products.find((p) => p.id === id), qty }))
    .filter((x): x is { product: Product; qty: number } => Boolean(x.product) && x.qty > 0);
  const total = items.reduce((sum, x) => sum + x.product.price * x.qty, 0);

  function setQty(id: string, qty: number) {
    update((s) => {
      const cart = { ...s.cart };
      if (qty <= 0) delete cart[id]; else cart[id] = qty;
      return { ...s, cart };
    });
  }

  if (items.length === 0) {
    return (
      <section className="card panel">
        <h2 style={{ marginTop: 0 }}>Carrinho vazio</h2>
        <p className="muted">Adicione produtos de exemplo na loja para testar o pedido local.</p>
        <button className="btn" onClick={() => go("loja")}>Ir para a loja</button>
      </section>
    );
  }

  return (
    <>
      <h2 style={{ margin: 0 }}>Carrinho (local)</h2>
      <section className="card panel">
        {items.map(({ product, qty }) => (
          <div className="row local-lesson" key={product.id}>
            <div className="grow">
              <div>{product.name}</div>
              <div className="muted small">{money(product.price)} cada</div>
            </div>
            <button className="icon-btn" aria-label="Diminuir quantidade" title="Diminuir" onClick={() => setQty(product.id, qty - 1)}><Icon name="minus" size={19} /></button>
            <strong>{qty}</strong>
            <button className="icon-btn" aria-label="Aumentar" onClick={() => setQty(product.id, Math.min(product.stock, qty + 1))}><Icon name="create" /></button>
            <strong>{money(product.price * qty)}</strong>
          </div>
        ))}
        <p className="row"><span className="grow">Total dos produtos</span><strong className="price">{money(total)}</strong></p>
        <p className="muted small">Frete a combinar no WhatsApp, igual ao fluxo real.</p>
      </section>
      <section className="card panel">
        <h3 style={{ marginTop: 0 }}>Dados de entrega (teste)</h3>
        <div className="form">
          <div className="form-row">
            <label>Nome<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label>Telefone<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          </div>
          <div className="form-row">
            <label>CEP<input value={form.cep} onChange={(e) => setForm({ ...form, cep: e.target.value })} /></label>
            <label>Endereço e número<input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
          </div>
          <div className="form-row">
            <label>Cidade<input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></label>
            <label>UF<input maxLength={2} value={form.uf} onChange={(e) => setForm({ ...form, uf: e.target.value.toUpperCase() })} /></label>
          </div>
          <button className="btn" disabled={!form.name.trim() || !form.city.trim()}
            onClick={() => {
              const code = `MOV-L-LOCAL${Math.floor(100 + Math.random() * 900)}`;
              const title = items.map((x) => `${x.qty}x ${x.product.name.replace(" (exemplo)", "")}`).join(", ");
              update((s) => ({ ...s, cart: {}, orders: [{
                id: uid("o"), code, kind: "loja" as const, title, total,
                status: "Aguardando Pix" as OrderStatus, customer: "@voce", mine: true,
                createdLabel: "agora (teste local)",
              }, ...s.orders] }), `Pedido local ${code} criado na loja`);
              showToast(`Pedido de teste ${code} criado. No app real abriria seu WhatsApp Business — aqui não abre nada.`);
              go("compras");
            }}>
            Finalizar pelo WhatsApp (teste local)
          </button>
          <p className="muted small">Nenhum WhatsApp real é aberto e nenhum pagamento acontece neste modo.</p>
        </div>
      </section>
    </>
  );
}

function PurchasesLocal({ state, go }: { state: LocalState; go: (v: View) => void }) {
  const mine = state.orders.filter((o) => o.mine);
  return (
    <>
      <h2 style={{ margin: 0 }}>Minhas compras (local)</h2>
      {mine.length === 0 && (
        <section className="card panel">
          <p className="muted">Nenhum pedido de teste ainda. Compre um programa ou produto de exemplo para ver esta tela funcionando.</p>
          <div className="row">
            <button className="btn small" onClick={() => go("programas")}>Ver programas</button>
            <button className="btn secondary small" onClick={() => go("loja")}>Ver loja</button>
          </div>
        </section>
      )}
      {mine.map((order) => (
        <section className="card panel" key={order.id}>
          <div className="row">
            <strong className="purchase-code">{order.code}</strong>
            <span className="grow" />
            <span className="badge">{order.status}</span>
          </div>
          <p style={{ margin: ".5rem 0" }}>{order.title}</p>
          <p className="muted small">
            {money(order.total)} · {order.kind === "programa" ? "Programa" : "Loja"} · {order.createdLabel}
          </p>
          {order.status === "Aguardando Pix" && (
            <p className="notice">Teste local: no app real, você pagaria via Pix na conversa do WhatsApp Business e o dono confirmaria no Admin. Para ver o fluxo andar, mova este pedido no Admin local.</p>
          )}
          {order.status === "Acesso liberado" && <p className="success">Acesso liberado neste teste local. Veja o programa em Programas.</p>}
          <button className="btn secondary small" onClick={() => go("admin")}>Ver no Admin local</button>
        </section>
      ))}
    </>
  );
}

/* -------------------------------- mensagens -------------------------------- */

function MessagesLocal({ state, update, showToast }: { state: LocalState; update: UpdateFn; showToast: (t: string) => void }) {
  const [openId, setOpenId] = useState(state.conversations[0]?.id ?? "");
  const [text, setText] = useState("");
  const open = state.conversations.find((c) => c.id === openId) ?? state.conversations[0];

  function send() {
    if (!text.trim() || !open) return;
    const message = text.trim();
    setText("");
    update((s) => ({ ...s, conversations: s.conversations.map((c) => c.id === open.id
      ? { ...c, messages: [...c.messages, { from: "voce", text: message }] } : c) }));
    window.setTimeout(() => {
      update((s) => ({ ...s, conversations: s.conversations.map((c) => c.id === open.id
        ? { ...c, messages: [...c.messages, { from: c.group ? "leo.fit" : c.title, text: "Recebido! (resposta automática do modo local)" }] } : c) }));
    }, 900);
  }

  return (
    <>
      <h2 style={{ margin: 0 }}>Mensagens (local)</h2>
      <p className="muted">Conversas de exemplo, só neste aparelho.</p>
      <div className="tabs">
        {state.conversations.map((c) => (
          <button key={c.id} className={open?.id === c.id ? "active" : ""} onClick={() => setOpenId(c.id)}>
            {c.group ? "Grupo: " : "@"}{c.title}
          </button>
        ))}
        <button onClick={() => {
          const title = window.prompt("Nome do grupo local:");
          if (!title?.trim()) return;
          const conv: Conversation = { id: uid("conv"), title: title.trim(), group: true, messages: [{ from: "voce", text: "Grupo criado no modo local." }] };
          update((s) => ({ ...s, conversations: [...s.conversations, conv] }));
          setOpenId(conv.id);
          showToast("Grupo local criado.");
        }}>＋ Novo grupo</button>
      </div>
      {open && (
        <section className="card chat">
          <div className="chat-head"><strong>{open.group ? open.title : `@${open.title}`}</strong></div>
          <div className="chat-messages">
            {open.messages.map((m, i) => (
              <div key={i} className={`bubble ${m.from === "voce" ? "mine" : ""}`}>
                {m.from !== "voce" && <div className="small"><strong>@{m.from}</strong></div>}
                {m.text}
              </div>
            ))}
          </div>
          <form className="chat-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Mensagem local…" aria-label="Mensagem" />
            <IconButton icon="send" label="Enviar" className="comment-send" type="submit" />
          </form>
        </section>
      )}
    </>
  );
}

/* ------------------------------- notificações ------------------------------ */

function NotificationsLocal({ state, update }: { state: LocalState; update: UpdateFn }) {
  return (
    <>
      <div className="row">
        <h2 className="grow" style={{ margin: 0 }}>Notificações (local)</h2>
        <button className="btn secondary small"
          onClick={() => update((s) => ({ ...s, notifications: s.notifications.map((n) => ({ ...n, read: true })) }))}>
          Marcar todas como lidas
        </button>
      </div>
      {state.notifications.map((n) => (
        <section className="card panel" key={n.id} style={{ opacity: n.read ? 0.65 : 1 }}>
          <div className="row">
            <p className="grow" style={{ margin: 0 }}>{n.text}</p>
            {!n.read && (
              <button className="btn secondary small"
                onClick={() => update((s) => ({ ...s, notifications: s.notifications.map((x) => x.id === n.id ? { ...x, read: true } : x) }))}>
                Lida
              </button>
            )}
          </div>
        </section>
      ))}
      {state.notifications.length === 0 && <p className="muted">Nenhuma notificação local.</p>}
    </>
  );
}

/* ------------------------------- configurações ----------------------------- */

function SettingsLocal({ state, update, showToast, resetLocal }: {
  state: LocalState; update: UpdateFn; showToast: (t: string) => void; resetLocal: () => void;
}) {
  const settings = state.settings;
  const patch = (partial: Partial<LocalState["settings"]>) =>
    update((s) => ({ ...s, settings: { ...s.settings, ...partial } }));

  return (
    <>
      <h2 style={{ margin: 0 }}>Configurações (local)</h2>
      <section className="card panel">
        <h3 style={{ marginTop: 0 }}>Perfil</h3>
        <div className="form">
          <label>Nome<input value={settings.name} onChange={(e) => patch({ name: e.target.value })} /></label>
          <label>Bio<textarea rows={2} value={settings.bio} onChange={(e) => patch({ bio: e.target.value })} /></label>
          <label>Meta fitness<input value={settings.goal} onChange={(e) => patch({ goal: e.target.value })} /></label>
          <button className="btn" onClick={() => showToast("Perfil salvo.")}>Salvar perfil</button>
        </div>
      </section>
      <section className="card panel">
        <h3 style={{ marginTop: 0 }}>Privacidade e avisos</h3>
        <div className="form">
          <label className="checkbox">
            <input type="checkbox" checked={settings.privateProfile} onChange={(e) => patch({ privateProfile: e.target.checked })} />
            Perfil privado (só seguidores aceitos veem suas publicações)
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={settings.notifLikes} onChange={(e) => patch({ notifLikes: e.target.checked })} />
            Avisar curtidas e comentários
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={settings.notifMessages} onChange={(e) => patch({ notifMessages: e.target.checked })} />
            Avisar mensagens novas
          </label>
          <p className="muted small">Senha, e-mail e exportação ficam na sua conta da Movah.</p>
        </div>
      </section>
      <section className="card panel">
        <h3 style={{ marginTop: 0 }}>Dados deste aparelho</h3>
        <p className="muted">Tudo do modo local fica no localStorage deste navegador e pode ser apagado a qualquer hora.</p>
        <button className="btn danger" onClick={resetLocal}>Reiniciar dados locais</button>
      </section>
    </>
  );
}

/* ---------------------------------- admin ---------------------------------- */

function AdminLocal({ state, update, go, showToast }: {
  state: LocalState; update: UpdateFn; go: (v: View) => void; showToast: (t: string) => void;
}) {
  const [tab, setTab] = useState<"dashboard" | "clientes" | "kanban" | "denuncias" | "auditoria">("dashboard");
  const [dragOrder, setDragOrder] = useState<string | null>(null);
  const [dragReport, setDragReport] = useState<string | null>(null);

  const confirmed = state.orders.filter((o) => !["Aguardando Pix", "Cancelado / expirado"].includes(o.status));
  const waiting = state.orders.filter((o) => o.status === "Aguardando Pix");
  const revenue = confirmed.reduce((sum, o) => sum + o.total, 0);
  const conversion = state.orders.length ? Math.round((confirmed.length / state.orders.length) * 100) : 0;

  function moveOrder(order: LocalOrder, status: OrderStatus) {
    if (order.status === status) return;
    if (status === "Pix confirmado" || status === "Acesso liberado") {
      const ok = window.confirm(
        `Teste local: marcar ${order.code} como "${status}"?\n\nNo app real, você só faz isso depois de conferir o Pix na sua conta — nunca só pelo comprovante.`,
      );
      if (!ok) return;
    }
    update((s) => ({
      ...s,
      orders: s.orders.map((o) => o.id === order.id ? { ...o, status } : o),
      enrolled: status === "Acesso liberado" && order.mine && order.kind === "programa"
        ? [...new Set([...s.enrolled, ...s.programs.filter((p) => p.title === order.title).map((p) => p.id)])]
        : s.enrolled,
      notifications: order.mine
        ? [{ id: uid("n"), text: `Seu pedido local ${order.code} mudou para: ${status}.`, read: false }, ...s.notifications]
        : s.notifications,
    }), `Pedido ${order.code} movido para ${status} (local)`);
    showToast(`${order.code} → ${status} (local).`);
  }

  function moveReport(report: LocalReport, status: string) {
    update((s) => ({ ...s, reports: s.reports.map((r) => r.id === report.id ? { ...r, status } : r) }),
      `Denúncia "${report.target}" → ${status} (local)`);
    showToast(`Denúncia movida para ${status} (local).`);
  }

  return (
    <div className="local-admin">
      <header className="local-admin-head">
        <button className="btn secondary small" onClick={() => go("feed")}>← Voltar ao app</button>
        <MovahLogo className="local-logo-small" />
        <div className="grow">
          <strong>Admin / CRM — modo local</strong>
          <div className="muted small">Mesma ideia do /admin real, com dados de exemplo neste navegador.</div>
        </div>
      </header>

      <div className="tabs local-admin-tabs">
        {([
          ["dashboard", "Dashboard"], ["clientes", "Clientes"], ["kanban", "CRM / Funil"],
          ["denuncias", "Denúncias"], ["auditoria", "Auditoria"],
        ] as const).map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {tab === "dashboard" && (
        <>
          <div className="local-kpis">
            <div className="card panel"><span className="muted small">Usuários (exemplo)</span><strong>{state.users.length}</strong></div>
            <div className="card panel"><span className="muted small">Receita confirmada (local)</span><strong>{money(revenue)}</strong></div>
            <div className="card panel"><span className="muted small">Aguardando Pix</span><strong>{waiting.length} · {money(waiting.reduce((a, o) => a + o.total, 0))}</strong></div>
            <div className="card panel"><span className="muted small">Conversão do funil</span><strong>{conversion}%</strong></div>
            <div className="card panel"><span className="muted small">Denúncias abertas</span><strong>{state.reports.filter((r) => r.status === "Aberta").length}</strong></div>
            <div className="card panel"><span className="muted small">Publicações locais</span><strong>{state.posts.length}</strong></div>
          </div>
          <section className="card panel">
            <h3 style={{ marginTop: 0 }}>Funil solicitação → Pix confirmado (local)</h3>
            {ORDER_COLUMNS.map((status) => {
              const count = state.orders.filter((o) => o.status === status).length;
              const pct = state.orders.length ? (count / state.orders.length) * 100 : 0;
              return (
                <div className="local-funnel-row" key={status}>
                  <span>{status}</span>
                  <span className="local-funnel-bar"><i style={{ width: `${pct}%` }} /></span>
                  <strong>{count}</strong>
                </div>
              );
            })}
            <button className="btn small" style={{ marginTop: "1rem" }} onClick={() => setTab("kanban")}>Abrir Kanban de vendas</button>
          </section>
        </>
      )}

      {tab === "clientes" && (
        <section className="card panel local-table-wrap">
          <h3 style={{ marginTop: 0 }}>Clientes (exemplo)</h3>
          <table className="local-table">
            <thead><tr><th>Cliente</th><th>Papel</th><th>Desde</th><th>Seguidores</th><th>Total confirmado</th><th>Status</th></tr></thead>
            <tbody>
              {state.users.map((u) => (
                <tr key={u.id}>
                  <td><strong>@{u.username}</strong><div className="muted small">{u.name}</div></td>
                  <td>{u.role}</td>
                  <td>{u.joined}</td>
                  <td>{u.followers.toLocaleString("pt-BR")}</td>
                  <td>{money(u.totalSpent)}</td>
                  <td>{state.orders.some((o) => o.customer === `@${u.username}` && o.status === "Aguardando Pix")
                    ? <span className="badge">Aguardando Pix</span> : <span className="badge green">Ativo</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">Evolução privada não aparece aqui — nem no Admin real. Só contagens.</p>
        </section>
      )}

      {tab === "kanban" && (
        <>
          <p className="muted">Arraste os cards entre as colunas no computador, ou use “Mover para”. Confirmar Pix pede confirmação, igual ao fluxo real.</p>
          <div className="local-kanban">
            {ORDER_COLUMNS.map((status) => {
              const orders = state.orders.filter((o) => o.status === status);
              return (
                <section className="local-kanban-col" key={status}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    const order = state.orders.find((o) => o.id === dragOrder);
                    if (order) moveOrder(order, status);
                    setDragOrder(null);
                  }}>
                  <header>
                    <strong>{status}</strong>
                    <span className="muted small">{orders.length} · {money(orders.reduce((a, o) => a + o.total, 0))}</span>
                  </header>
                  {orders.map((order) => (
                    <article className="local-kanban-card" key={order.id} draggable
                      onDragStart={() => setDragOrder(order.id)} onDragEnd={() => setDragOrder(null)}>
                      <div className="purchase-code">{order.code}</div>
                      <strong>{order.customer}</strong>
                      <div className="muted small">{order.title}</div>
                      <div className="row">
                        <strong className="price">{money(order.total)}</strong>
                        <span className="muted small">{order.createdLabel}</span>
                      </div>
                      <label className="small muted">Mover para
                        <select value={order.status} onChange={(e) => moveOrder(order, e.target.value as OrderStatus)}>
                          {ORDER_COLUMNS.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </label>
                    </article>
                  ))}
                  {orders.length === 0 && <p className="muted small">Nenhum pedido aqui.</p>}
                </section>
              );
            })}
          </div>
        </>
      )}

      {tab === "denuncias" && (
        <div className="local-kanban local-kanban-reports">
          {REPORT_COLUMNS.map((status) => (
            <section className="local-kanban-col" key={status}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                const report = state.reports.find((r) => r.id === dragReport);
                if (report) moveReport(report, status);
                setDragReport(null);
              }}>
              <header><strong>{status}</strong><span className="muted small">{state.reports.filter((r) => r.status === status).length}</span></header>
              {state.reports.filter((r) => r.status === status).map((report) => (
                <article className="local-kanban-card" key={report.id} draggable
                  onDragStart={() => setDragReport(report.id)} onDragEnd={() => setDragReport(null)}>
                  <strong>{report.target}</strong>
                  <div className="muted small">Motivo: {report.reason}</div>
                  <label className="small muted">Mover para
                    <select value={report.status} onChange={(e) => moveReport(report, e.target.value)}>
                      {REPORT_COLUMNS.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                </article>
              ))}
            </section>
          ))}
        </div>
      )}

      {tab === "auditoria" && (
        <section className="card panel">
          <h3 style={{ marginTop: 0 }}>Auditoria (local)</h3>
          <p className="muted small">Suas ações neste modo entram aqui. Mensagens privadas e evolução privada ficam fora, igual ao Admin real.</p>
          {state.audit.map((item, i) => (
            <div className="local-lesson row" key={`${item}-${i}`}><span>•</span><span className="grow">{item}</span></div>
          ))}
        </section>
      )}
    </div>
  );
}
