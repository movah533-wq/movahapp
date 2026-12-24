"use client";

import MovahLogo from "@/components/MovahLogo";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AdminPanel, { ORDERS_SUBMENUS, type AdminSection, type OrdersSubmenu } from "@/components/AdminPanel";
import ConsentGate from "@/components/ConsentGate";
import SetupNotice from "@/components/SetupNotice";
import { Avatar, Loading } from "@/components/ui";
import { getProfile } from "@/lib/data";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { friendlyErrorMessage, hardNavigate, markEnteredApp, signOutDestination, signOutMovah } from "@/lib/auth";
import { lockScroll } from "@/lib/scrollLock";
import { loadPlatformSettings } from "@/lib/commerce";
import { legalIdentityFromSettings, missingLegalIdentityFields } from "@/lib/legal";
import type { Profile } from "@/lib/types";

const SECTIONS: Array<{
  id: AdminSection;
  label: string;
  shortLabel: string;
  description: string;
  group: string;
  adminOnly: boolean;
  icon: ReactNode;
}> = [
  {
    id: "dashboard",
    group: "Começo",
    label: "Visão geral",
    shortLabel: "Início",
    description: "Como a Movah está indo: pessoas novas, vendas e o que precisa da sua atenção.",
    adminOnly: true,
    icon: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  },
  {
    id: "crm",
    group: "Vendas",
    label: "Funil de vendas",
    shortLabel: "Funil",
    description: "Acompanhe cada venda, do primeiro contato até a entrega.",
    adminOnly: true,
    icon: <><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="17" y="4" width="4" height="14" rx="1.5" /></>,
  },
  {
    id: "orders",
    group: "Vendas",
    label: "Pedidos e Pix",
    shortLabel: "Pix",
    description: "Pedidos da loja e dos programas, com a confirmação do pagamento no Pix.",
    adminOnly: true,
    icon: <><rect x="3" y="6" width="18" height="12" rx="2.5" /><path d="M3 10h18M7 15h4" /></>,
  },
  {
    id: "marketing",
    group: "Vendas",
    label: "Anúncios e interessados",
    shortLabel: "Anúncios",
    description: "Anúncios para divulgar, pessoas interessadas em comprar e cupons de desconto.",
    adminOnly: true,
    icon: <><path d="m3 11 14-6v14L3 13v-2Z" /><path d="M7 13v6a2 2 0 0 0 4 0v-4.5" /></>,
  },
  {
    id: "challenges",
    group: "O que você vende",
    label: "Desafios",
    shortLabel: "Desafios",
    description: "Desafios em grupo com dias, videoaulas, receitas e tarefas.",
    adminOnly: true,
    icon: <><path d="M12 3c1 3-2 4.5-2 7a4 4 0 0 0 8 0c0-1.5-.8-2.6-1.7-3.8C15.4 8.4 14.6 9.6 13.6 10c.3-2.4-.4-5-1.6-7Z" /><path d="M6.5 14.5A6 6 0 1 0 19 13" /></>,
  },
  {
    id: "programs",
    group: "O que você vende",
    label: "Programas e aulas",
    shortLabel: "Programas",
    description: "Programas de treino e suas aulas, com preço e publicação.",
    adminOnly: true,
    icon: <><path d="M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11" /></>,
  },
  {
    id: "products",
    group: "O que você vende",
    label: "Produtos da loja",
    shortLabel: "Produtos",
    description: "Produtos vendidos na loja: fotos, preço e quantidade em estoque.",
    adminOnly: true,
    icon: <><path d="M5.5 8h13l-1 12.5h-11Z" /><path d="M9 10V6.5a3 3 0 0 1 6 0V10" /></>,
  },
  {
    id: "official",
    group: "Divulgação",
    label: "Publicações oficiais",
    shortLabel: "Oficiais",
    description: "Avisos e publicações que aparecem para todo mundo na Movah.",
    adminOnly: true,
    icon: <><path d="m12 3 2.7 5.5L21 9.4l-4.5 4.3 1 6.3-5.5-3-5.5 3 1-6.3L3 9.4l6.3-.9Z" /></>,
  },
  {
    id: "audio",
    group: "Divulgação",
    label: "Podcasts e Rádio Movah",
    shortLabel: "Podcasts",
    description: "Episódios de podcast e música pra treinar, por link do YouTube com crédito do canal.",
    adminOnly: true,
    icon: <><path d="M4.5 15v-2.5a7.5 7.5 0 0 1 15 0V15" /><rect x="3.5" y="14" width="4" height="6.5" rx="1.8" /><rect x="16.5" y="14" width="4" height="6.5" rx="1.8" /></>,
  },
  {
    id: "game",
    group: "Divulgação",
    label: "Movah Game",
    shortLabel: "Game",
    description: "Missões diárias do Movah Game: cadastrar, editar, ativar ou desativar. As prontas e as suas.",
    adminOnly: true,
    icon: <><path d="M7.5 8h9a5 5 0 0 1 5 5c0 2-1.4 3.5-3.2 3.5-1.2 0-2-.6-2.8-1.5H8.5c-.8.9-1.6 1.5-2.8 1.5C3.9 16.5 2.5 15 2.5 13a5 5 0 0 1 5-5Z" /><path d="M7 11v3M5.5 12.5h3" /><circle cx="15.8" cy="11.2" r="1" fill="currentColor" stroke="none" /><circle cx="18" cy="13.4" r="1" fill="currentColor" stroke="none" /></>,
  },
  {
    id: "users",
    group: "Pessoas e comunidade",
    label: "Usuários",
    shortLabel: "Usuários",
    description: "Todas as contas: compras, programas e ações de cada pessoa.",
    adminOnly: true,
    icon: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.4 3.2-5 6.5-5s5.7 1.6 6.5 5M16 5.2a3.5 3.5 0 0 1 0 5.9M18.5 15.4c1.7.7 2.7 2.2 3 4.6" /></>,
  },
  {
    id: "professionals",
    group: "Pessoas e comunidade",
    label: "Profissionais",
    shortLabel: "Profissionais",
    description: "Personal, nutricionista e outras especialidades: aprovar páginas, comissão e vendas de serviços.",
    adminOnly: true,
    icon: <><rect x="3" y="8" width="18" height="12" rx="2.5" /><path d="M9 8V6a3 3 0 0 1 3-3h0a3 3 0 0 1 3 3v2M3 13h18" /></>,
  },
  {
    id: "content",
    group: "Pessoas e comunidade",
    label: "Conteúdo",
    shortLabel: "Conteúdo",
    description: "Publicações, vídeos, stories e comentários da comunidade.",
    adminOnly: false,
    icon: <><rect x="3.5" y="5" width="17" height="14" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m5 17 4.5-4 3 2.5L16 12l3 3" /></>,
  },
  {
    id: "reports",
    group: "Pessoas e comunidade",
    label: "Denúncias",
    shortLabel: "Denúncias",
    description: "Reclamações de pessoas sobre conteúdo, para você analisar.",
    adminOnly: false,
    icon: <><path d="M5 21V4" /><path d="M5 5h11l-2.5 4L16 13H5" /></>,
  },
  {
    id: "audit",
    group: "Registros",
    label: "Histórico e auditoria",
    shortLabel: "Histórico",
    description: "Registro do que aconteceu na Movah e das ações da administração.",
    adminOnly: false,
    icon: <><path d="M4 5h16M4 12h16M4 19h10" /><circle cx="19" cy="19" r="2" /></>,
  },
];

const SECTION_IDS = new Set(SECTIONS.map((section) => section.id));

// Atalhos pras tarefas mais usadas do dono: cada um abre a seção certa
// já pedindo o cadastro novo (?section=X&novo=1, lido dentro da seção).
const SHORTCUTS: Array<{ section: AdminSection; label: string }> = [
  { section: "challenges", label: "+ Novo desafio" },
  { section: "programs", label: "+ Novo programa" },
  { section: "products", label: "+ Novo produto" },
  { section: "marketing", label: "+ Novo anúncio" },
  { section: "game", label: "+ Nova missão" },
];

// Busca da própria tela: cada seção procura só dentro dela.
const SEARCH_PLACEHOLDERS: Partial<Record<AdminSection, string>> = {
  crm: "Buscar venda ou cliente...",
  orders: "Buscar pedido, código ou @usuário...",
  marketing: "Buscar anúncio ou pessoa interessada...",
  challenges: "Buscar desafio...",
  programs: "Buscar programa...",
  products: "Buscar produto...",
  official: "Buscar publicação oficial...",
  users: "Buscar nome ou @usuário...",
  professionals: "Buscar profissional ou especialidade...",
  game: "Buscar missão...",
  content: "Buscar texto ou @usuário...",
  reports: "Buscar denúncia...",
  audit: "Buscar no histórico...",
};

// Busca só onde ela ajuda a achar algo na lista da seção.
const SEARCH_SECTIONS = new Set<AdminSection>([
  "orders", "crm", "marketing", "challenges", "programs", "products",
  "official", "users", "professionals", "content", "reports", "audit", "game",
]);

function SectionIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="admin-nav-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

function errorMessage(err: unknown): string {
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

export default function AdminPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [me, setMe] = useState<Profile | null>(null);
  const [denied, setDenied] = useState("");
  const [section, setSection] = useState<AdminSection>("dashboard");
  const [ordersSubmenu, setOrdersSubmenu] = useState<OrdersSubmenu>("pedidos");
  // Submenu de Pedidos e Pix: abre ao tocar no item e fecha ao tocar
  // em outro item do menu, fora dele ou com Esc.
  const [ordersSubmenuOpen, setOrdersSubmenuOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [shortcutNonce, setShortcutNonce] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  // Menu lateral recolhível no computador: recolhido, a tela fica
  // inteira pros dados. A escolha fica lembrada neste aparelho.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => typeof window !== "undefined" && window.localStorage.getItem("movah-admin-menu-recolhido") === "1",
  );
  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((collapsed) => {
      try { window.localStorage.setItem("movah-admin-menu-recolhido", collapsed ? "0" : "1"); } catch { /* aparelho sem armazenamento: vale só nesta visita */ }
      return !collapsed;
    });
  }, []);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [pendingCounts, setPendingCounts] = useState<{ pix: number; reports: number; professionals: number }>({ pix: 0, reports: 0, professionals: 0 });
  // Sinal discreto (!) no submenu quando falta configuração de venda:
  // sem bloco de aviso grande duplicado dentro do conteúdo.
  const [salesSetupMissing, setSalesSetupMissing] = useState<{ pix: boolean; lei: boolean }>({ pix: false, lei: false });
  const menuCloseRef = useRef<HTMLButtonElement | null>(null);

  const isAdmin = me?.role === "admin";
  // Já nasce sabendo o aparelho: primeiro render no celular já é o
  // focado, sem piscar o Admin de computador antes.
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 900px)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(max-width: 900px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const visibleSections = useMemo(
    // No celular não há funil de vendas: pedidos viram lista em "Pedidos e Pix".
    () => SECTIONS.filter((item) => (isAdmin || !item.adminOnly) && !(isMobile && item.id === "crm")),
    [isAdmin, isMobile],
  );

  const changeSection = useCallback((next: AdminSection, submenu: OrdersSubmenu = "pedidos") => {
    setSection(next);
    if (next === "orders") setOrdersSubmenu(submenu);
    else setOrdersSubmenuOpen(false);
    setGlobalQuery("");
    setMenuOpen(false);
    setMobileSearchOpen(false);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("section", next);
      if (next === "orders" && submenu !== "pedidos") url.searchParams.set("sub", submenu);
      else url.searchParams.delete("sub");
      // Navegação comum não é pedido de cadastro novo.
      url.searchParams.delete("novo");
      window.history.replaceState(null, "", url);
      window.scrollTo({ top: 0 });
    }
  }, []);

  // Atalho de criação: vai pra seção e sinaliza abrir o cadastro novo.
  const openNew = useCallback((next: AdminSection) => {
    setSection(next);
    setShortcutNonce((nonce) => nonce + 1);
    setGlobalQuery("");
    setMenuOpen(false);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("section", next);
      url.searchParams.set("novo", "1");
      window.history.replaceState(null, "", url);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    let redirecting = false;
    async function init() {
      try {
        const supabase = getSupabase();
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        const user = sessionData.session?.user;
        if (!user) {
          // Mantém o carregamento do M até o login montar: nada de
          // piscar "acesso negado" pra quem só está deslogado.
          redirecting = true;
          router.replace("/login?next=/admin");
          return;
        }
        const profile = await getProfile(user.id);
        if (cancelled) return;
        if (!profile) {
          setDenied("Sua conta está autenticada, mas o perfil da Movah ainda não foi encontrado. Entre na Movah uma vez para concluir o perfil e depois volte ao Admin.");
          return;
        }
        if (profile.is_suspended) {
          setDenied("Esta conta está suspensa e não pode acessar a administração da Movah.");
          return;
        }
        if (profile.role !== "admin" && profile.role !== "moderator") {
          setMe(profile);
          setDenied("Acesso negado. Esta página é somente para o dono/admin e moderadores autorizados da Movah.");
          return;
        }
        setMe(profile);
        const requested = new URLSearchParams(window.location.search).get("section") as AdminSection | null;
        const allowed = SECTIONS.filter((item) => profile.role === "admin" || !item.adminOnly);
        const mobileNow = window.matchMedia("(max-width: 900px)").matches;
        const initial = requested && SECTION_IDS.has(requested) && allowed.some((item) => item.id === requested)
          ? (mobileNow && requested === "crm" ? "orders" : requested)
          : profile.role === "admin"
            ? "dashboard"
            : "content";
        setSection(initial);
        const requestedSub = new URLSearchParams(window.location.search).get("sub") as OrdersSubmenu | null;
        if (initial === "orders") {
          setOrdersSubmenuOpen(true);
          if (requestedSub && ORDERS_SUBMENUS.some((item) => item.id === requestedSub)) {
            setOrdersSubmenu(requestedSub);
          }
        }
      } catch (err) {
        if (!cancelled) setDenied(errorMessage(err));
      } finally {
        if (!cancelled && !redirecting) setLoading(false);
      }
    }
    void init();
    return () => { cancelled = true; };
  }, [router]);

  // Celular nunca fica preso no funil de vendas (nem pela URL): a seção
  // efetiva cai na lista de Pedidos e Pix e a URL acompanha.
  const effectiveSection: AdminSection = isMobile && section === "crm" ? "orders" : section;
  const currentSection = visibleSections.find((item) => item.id === effectiveSection) ?? visibleSections[0];
  const currentSubmenu = effectiveSection === "orders"
    ? ORDERS_SUBMENUS.find((item) => item.id === ordersSubmenu)
    : undefined;
  const handleNavClick = (id: AdminSection) => {
    if (id === "orders") {
      if (effectiveSection === "orders" && ordersSubmenuOpen) {
        setOrdersSubmenuOpen(false);
        return;
      }
      setOrdersSubmenuOpen(true);
      changeSection("orders", ordersSubmenu);
      return;
    }
    changeSection(id);
  };

  // Submenu/dropdown aberto fecha ao clicar fora ou com Esc.
  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const target = event.target instanceof Element ? event.target : null;
      if (ordersSubmenuOpen && !target?.closest("[data-orders-nav]")) setOrdersSubmenuOpen(false);
      document
        .querySelectorAll<HTMLDetailsElement>("details.admin-more-actions[open]")
        .forEach((el) => { if (!target || !el.contains(target)) el.open = false; });
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOrdersSubmenuOpen(false);
      document
        .querySelectorAll<HTMLDetailsElement>("details.admin-more-actions[open]")
        .forEach((el) => { el.open = false; });
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [ordersSubmenuOpen]);

  useEffect(() => {
    if (effectiveSection === section) return;
    const url = new URL(window.location.href);
    url.searchParams.set("section", effectiveSection);
    window.history.replaceState(null, "", url);
  }, [effectiveSection, section]);

  // Badge de pendências: Pix aguardando confirmação e denúncias abertas.
  useEffect(() => {
    if (!me || denied) return;
    let cancelled = false;
    const refresh = async () => {
      const { data, error: rpcError } = await getSupabase().rpc("admin_pending_counts");
      if (cancelled || rpcError || !data) return;
      const row = (Array.isArray(data) ? data[0] : data) as
        | { pending_pix?: number; open_reports?: number; pending_professionals?: number }
        | undefined;
      if (row) {
        setPendingCounts({
          pix: Number(row.pending_pix ?? 0),
          reports: Number(row.open_reports ?? 0),
          professionals: Number(row.pending_professionals ?? 0),
        });
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [denied, me, section]);

  // Exclamação discreta nos submenus Pix/lei quando falta preencher.
  // Recarrega ao trocar de seção/submenu pra sumir depois de salvar.
  useEffect(() => {
    if (!me || me.role !== "admin" || denied) return;
    let cancelled = false;
    void loadPlatformSettings()
      .then((settings) => {
        if (cancelled) return;
        setSalesSetupMissing({
          pix: !settings?.pix_recipient_name?.trim(),
          lei: missingLegalIdentityFields(legalIdentityFromSettings(settings)).length > 0,
        });
      })
      .catch(() => { /* sem sinal se a leitura falhar; Visão geral avisa */ });
    return () => { cancelled = true; };
  }, [denied, me, section, ordersSubmenu]);

  // Menu lateral do Admin = mesmo comportamento do menu do usuário:
  // trava a rolagem de trás, Esc fecha e o foco vai pro botão fechar.
  useEffect(() => {
    if (!menuOpen) return;
    const unlockScroll = lockScroll();
    menuCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      unlockScroll();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const handleNotice = useCallback((message: string) => {
    setNotice(message);
    setError("");
  }, []);
  const handleError = useCallback((message: string) => {
    setError(message);
    setNotice("");
  }, []);
  const handleOpenProfile = useCallback((id: string) => {
    router.push(`/?profile=${encodeURIComponent(id)}`);
  }, [router]);

  async function signOut() {
    await signOutMovah();
  }

  // Sessão encerrada/revogada em outra aba: sai do Admin conforme a
  // regra de entrada (navegador → página de baixar; app → login).
  useEffect(() => {
    if (!me) return;
    const { data: subscription } = getSupabase().auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (event === "TOKEN_REFRESHED" && !session)) {
        hardNavigate(signOutDestination());
      }
    });
    return () => subscription.subscription.unsubscribe();
  }, [me]);

  if (!isSupabaseConfigured) return <SetupNotice />;
  if (loading) {
    return (
      <main className="auth-wrap admin-guard">
        <Loading text="Verificando acesso ao Admin Movah..." />
      </main>
    );
  }
  if (denied || !me) {
    return (
      <main className="auth-wrap admin-guard">
        <section className="card auth-card admin-denied">
          <MovahLogo className="brand-logo" />
          <span className="badge official-badge">Admin Movah</span>
          <h1>Acesso administrativo protegido</h1>
          <p className="muted">{denied || "Não foi possível confirmar sua permissão administrativa."}</p>
          <div className="row admin-denied-actions">
            <Link className="btn" href="/#/inicio" onClick={markEnteredApp}>Voltar para a Movah</Link>
            <button className="btn secondary" onClick={() => void signOut()}>Sair</button>
          </div>
        </section>
      </main>
    );
  }

  const showSearch = SEARCH_SECTIONS.has(effectiveSection);
  const searchBox = (
    <div className="admin-global-search admin-toolbar-search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></svg>
      <label className="sr-only" htmlFor="admin-global-search">
        Buscar em {currentSection?.label ?? "Admin"}
      </label>
      <input
        id="admin-global-search"
        value={globalQuery}
        autoFocus={isMobile && mobileSearchOpen}
        onChange={(event) => setGlobalQuery(event.target.value)}
        placeholder={SEARCH_PLACEHOLDERS[effectiveSection] ?? "Buscar nesta tela..."}
        autoComplete="off"
      />
      {globalQuery && (
        <button
          type="button"
          className="admin-search-clear"
          aria-label="Limpar busca"
          title="Limpar busca"
          onClick={() => setGlobalQuery("")}
        >
          ×
        </button>
      )}
    </div>
  );

  const ordersSubmenuNav = (className: string) => (
    <div className={className} aria-label="Submenus de Pedidos e Pix">
      {ORDERS_SUBMENUS.map((item) => (
        <button
          key={item.id}
          type="button"
          className={effectiveSection === "orders" && ordersSubmenu === item.id ? "active" : ""}
          aria-current={effectiveSection === "orders" && ordersSubmenu === item.id ? "page" : undefined}
          onClick={() => { changeSection("orders", item.id); if (isMobile) setOrdersSubmenuOpen(false); }}
        >
          <span className="grow">{item.label}</span>
          {(item.id === "pix" && salesSetupMissing.pix) || (item.id === "lei" && salesSetupMissing.lei) ? (
            <span
              className="admin-submenu-alert"
              role="img"
              aria-label={item.id === "pix" ? "Falta o nome do recebedor do Pix" : "Identidade do vendedor incompleta"}
              title={item.id === "pix" ? "Falta o nome do recebedor do Pix" : "Identidade do vendedor incompleta"}
            >!</span>
          ) : null}
          {item.id === "pedidos" && navBadge("orders")}
        </button>
      ))}
    </div>
  );

  const navBadge = (id: AdminSection) => {
    if ((id === "orders" || id === "crm") && pendingCounts.pix > 0) {
      return <span className="badge green admin-nav-badge" aria-label={`${pendingCounts.pix} Pix aguardando confirmação`}>{pendingCounts.pix > 99 ? "99+" : pendingCounts.pix}</span>;
    }
    if (id === "professionals" && pendingCounts.professionals > 0) {
      return <span className="badge green admin-nav-badge" aria-label={`${pendingCounts.professionals} profissionais aguardando análise`}>{pendingCounts.professionals > 99 ? "99+" : pendingCounts.professionals}</span>;
    }
    if (id === "reports" && pendingCounts.reports > 0) {
      return <span className="badge green admin-nav-badge" aria-label={`${pendingCounts.reports} denúncias abertas`}>{pendingCounts.reports > 99 ? "99+" : pendingCounts.reports}</span>;
    }
    return null;
  };

  // Celular: barra do polegar com o essencial + "Mais" com tudo o resto.
  const primaryIds: AdminSection[] = isAdmin
    ? ["dashboard", "orders", "marketing", "challenges"]
    : ["content", "reports", "audit"];
  const primarySections = visibleSections.filter((item) => primaryIds.includes(item.id));
  const morePending = pendingCounts.reports + (isAdmin ? 0 : 0);

  return (
    <ConsentGate me={me}>
    <div className={`admin-shell${isMobile ? " admin-shell-mobile" : ""}${!isMobile && sidebarCollapsed ? " admin-shell-collapsed" : ""}`}>
      {!isMobile && (
      <aside className="admin-sidebar" aria-label="Navegação administrativa">
        <div className="admin-brand">
          <div className="admin-brand-row">
            <MovahLogo className="admin-brand-logo" markOnly={sidebarCollapsed} />
            <button
              type="button"
              className="admin-tool-btn admin-sidebar-toggle"
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarCollapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
              title={sidebarCollapsed ? "Expandir menu" : "Recolher menu"}
              onClick={toggleSidebar}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
          </div>
          <div>
            <strong>Admin Movah</strong>
            <span>{isAdmin ? "Controle total da plataforma" : "Moderação autorizada"}</span>
          </div>
                {isAdmin && (
                  <details className="admin-more-actions admin-create-menu">
                    <summary className="admin-tool-btn" aria-haspopup="menu" aria-label="Criar novo" title="Criar novo">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                    </summary>
                    <div
                      className="admin-more-actions-menu"
                      role="menu"
                      onClick={(event) => {
                        const details = event.currentTarget.closest("details");
                        if (details) details.open = false;
                      }}
                    >
                      {SHORTCUTS.map((shortcut) => (
                        <button
                          key={shortcut.section}
                          type="button"
                          className="btn secondary small"
                          onClick={() => openNew(shortcut.section)}
                        >
                          {shortcut.label.replace("+ ", "")}
                        </button>
                      ))}
                    </div>
                  </details>
                )}
        </div>

        <nav className="admin-nav">
          {visibleSections.map((item, index) => (
            <div key={item.id} className="admin-nav-group" data-orders-nav={item.id === "orders" ? true : undefined}>
              {(index === 0 || visibleSections[index - 1].group !== item.group) && (
                <div className="admin-nav-group-title">{item.group}</div>
              )}
              <button
                type="button"
                className={effectiveSection === item.id ? "active" : ""}
                aria-current={effectiveSection === item.id ? "page" : undefined}
                aria-expanded={item.id === "orders" ? ordersSubmenuOpen : undefined}
                title={item.label}
                onClick={() => handleNavClick(item.id)}
              >
                <SectionIcon>{item.icon}</SectionIcon>
                <span className="grow">{item.label}</span>
                {item.id === "orders" && <span className={`admin-nav-chevron${ordersSubmenuOpen ? " open" : ""}`} aria-hidden="true">›</span>}
                {navBadge(item.id)}
              </button>
              {item.id === "orders" && ordersSubmenuOpen && ordersSubmenuNav("admin-submenu")}
            </div>
          ))}
        </nav>

        <div className="admin-sidebar-footer">
          <div className="row">
            <Avatar profile={me} />
            <div className="grow">
              <strong>@{me.username}</strong>
              <span className="muted small">{me.display_name} · {isAdmin ? "Admin" : "Moderador"}</span>
            </div>
          </div>
          <div className="admin-sidebar-footer-actions">
            <Link className="admin-tool-btn" href="/#/inicio" onClick={markEnteredApp} aria-label="Voltar pra Movah" title="Voltar pra Movah">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 11 8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1Z" /></svg>
            </Link>
            <button type="button" className="admin-tool-btn" aria-label="Sair da conta" title="Sair da conta" onClick={() => void signOut()}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3" /></svg>
            </button>
          </div>
        </div>
      </aside>
      )}

      <main className="admin-main">
        {isMobile ? (
          <header className="admin-mobile-top">
            <button
              type="button"
              className="admin-mobile-icon-btn"
              aria-label="Abrir menu do Admin"
              title="Menu"
              aria-expanded={menuOpen}
              aria-controls="admin-menu"
              onClick={() => setMenuOpen(true)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
            {effectiveSection !== (isAdmin ? "dashboard" : "content") ? (
              <button
                type="button"
                className="admin-mobile-icon-btn"
                aria-label="Voltar pra visão geral do Admin"
                onClick={() => changeSection(isAdmin ? "dashboard" : "content")}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m14.5 5.5-6 6.5 6 6.5" /></svg>
              </button>
            ) : (
              <MovahLogo className="admin-mobile-mark" markOnly />
            )}
            <div className="admin-mobile-title">
              <strong>{currentSubmenu && ordersSubmenu !== "pedidos" ? currentSubmenu.label : currentSection?.label ?? "Admin"}</strong>
              <span>{currentSubmenu && ordersSubmenu !== "pedidos" ? "Pedidos e Pix" : currentSection?.group} · Admin Movah</span>
            </div>
            {showSearch && (
              <button
                type="button"
                className={`admin-mobile-icon-btn${mobileSearchOpen ? " active" : ""}`}
                aria-label={mobileSearchOpen ? "Fechar busca" : "Buscar nesta tela"}
                title="Buscar nesta tela"
                aria-expanded={mobileSearchOpen}
                onClick={() => {
                  setMobileSearchOpen((open) => !open);
                  if (mobileSearchOpen) setGlobalQuery("");
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></svg>
              </button>
            )}
            {isAdmin && (
              <details className="admin-more-actions admin-create-menu">
                <summary className="admin-mobile-icon-btn" aria-haspopup="menu" aria-label="Criar novo" title="Criar novo">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                </summary>
                <div
                  className="admin-more-actions-menu"
                  role="menu"
                  onClick={(event) => {
                    const details = event.currentTarget.closest("details");
                    if (details) details.open = false;
                  }}
                >
                  {SHORTCUTS.map((shortcut) => (
                    <button
                      key={shortcut.section}
                      type="button"
                      className="btn secondary small"
                      onClick={() => openNew(shortcut.section)}
                    >
                      {shortcut.label.replace("+ ", "")}
                    </button>
                  ))}
                </div>
              </details>
            )}
          </header>
        ) : (
          <div className="admin-content-head">
            <h1 title={currentSubmenu && ordersSubmenu !== "pedidos" ? currentSubmenu.description : currentSection?.description}>
              {currentSubmenu && ordersSubmenu !== "pedidos" ? currentSubmenu.label : currentSection?.label ?? "Admin"}
            </h1>
            {showSearch && <div className="admin-content-search">{searchBox}</div>}
          </div>
        )}

        {isMobile && showSearch && mobileSearchOpen && (
          <div className="admin-mobile-search">{searchBox}</div>
        )}

        {(notice || error) && (
          <div className="admin-banners" aria-live="polite">
            {notice && (
              <div className="notice admin-banner">
                <span>{notice}</span>
                <button type="button" aria-label="Fechar aviso" onClick={() => setNotice("")}>×</button>
              </div>
            )}
            {error && (
              <div className="error admin-banner">
                <span>{error}</span>
                <button type="button" aria-label="Fechar erro" onClick={() => setError("")}>×</button>
              </div>
            )}
          </div>
        )}

        <AdminPanel
          key={shortcutNonce}
          me={me}
          section={effectiveSection}
          ordersSubmenu={ordersSubmenu}
          onOpenOrdersSubmenu={(sub) => changeSection("orders", sub)}
          onSectionChange={changeSection}
          globalQuery={globalQuery}
          onNotice={handleNotice}
          onError={handleError}
          onOpenProfile={handleOpenProfile}
        />
      </main>

      {isMobile && (
        <nav className="admin-mobile-nav" aria-label="Navegação administrativa">
          {primarySections.map((item) => (
            <button
              key={item.id}
              type="button"
              className={effectiveSection === item.id ? "active" : ""}
              aria-current={effectiveSection === item.id ? "page" : undefined}
              onClick={() => changeSection(item.id)}
            >
              <span className="admin-mobile-nav-icon">
                <SectionIcon>{item.icon}</SectionIcon>
                {navBadge(item.id)}
              </span>
              <span>{item.shortLabel}</span>
            </button>
          ))}
          <button
            type="button"
            className={!primaryIds.includes(effectiveSection) ? "active" : ""}
            aria-label="Mais seções do Admin"
            aria-expanded={menuOpen}
            aria-controls="admin-menu"
            onClick={() => setMenuOpen(true)}
          >
            <span className="admin-mobile-nav-icon">
              <svg className="admin-nav-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="19" cy="12" r="1.9" /></svg>
              {morePending > 0 && <span className="badge green admin-nav-badge">{morePending > 99 ? "99+" : morePending}</span>}
            </span>
            <span>Mais</span>
          </button>
        </nav>
      )}

      {isMobile && menuOpen && (
        <div className="drawer-layer">
          <button type="button" className="drawer-backdrop" aria-label="Fechar menu" onClick={() => setMenuOpen(false)} />
          <aside id="admin-menu" className="drawer admin-drawer-menu" role="dialog" aria-modal="true" aria-label="Menu do Admin">
            <div className="drawer-head">
              <MovahLogo className="brand-logo" />
              <button ref={menuCloseRef} type="button" className="round-icon-btn" aria-label="Fechar menu" onClick={() => setMenuOpen(false)}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </div>
            <button type="button" className="drawer-profile" onClick={() => handleOpenProfile(me.id)}>
              <Avatar profile={me} />
              <span className="grow">
                <strong>{me.display_name}</strong>
                <span className="muted small">@{me.username} · {isAdmin ? "Admin" : "Moderador"}</span>
              </span>
            </button>
            <div className="drawer-scroll">
              <nav className="admin-drawer-nav" aria-label="Todas as seções">
                {visibleSections.map((item, index) => (
                  <div key={item.id} data-orders-nav={item.id === "orders" ? true : undefined}>
                    {(index === 0 || visibleSections[index - 1].group !== item.group) && (
                      <div className="admin-nav-group-title">{item.group}</div>
                    )}
                    <button
                      type="button"
                      className={effectiveSection === item.id ? "active" : ""}
                      aria-current={effectiveSection === item.id ? "page" : undefined}
                      aria-expanded={item.id === "orders" ? ordersSubmenuOpen : undefined}
                      onClick={() => handleNavClick(item.id)}
                    >
                      <SectionIcon>{item.icon}</SectionIcon>
                      <span className="grow">{item.label}</span>
                      {item.id === "orders" && <span className={`admin-nav-chevron${ordersSubmenuOpen ? " open" : ""}`} aria-hidden="true">›</span>}
                      {navBadge(item.id)}
                    </button>
                    {item.id === "orders" && ordersSubmenuOpen && ordersSubmenuNav("admin-submenu admin-submenu-drawer")}
                  </div>
                ))}
              </nav>
            </div>
            <div className="admin-drawer-footer">
              <Link className="btn" href="/#/inicio" onClick={markEnteredApp}>← Voltar pra Movah</Link>
              <button type="button" className="btn secondary drawer-signout" onClick={() => void signOut()}>Sair</button>
            </div>
          </aside>
        </div>
      )}
    </div>
    </ConsentGate>
  );
}
