"use client";

import MovahLogo from "@/components/MovahLogo";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AdminPanel, { type AdminSection } from "@/components/AdminPanel";
import ConsentGate from "@/components/ConsentGate";
import SetupNotice from "@/components/SetupNotice";
import { Avatar, Loading } from "@/components/ui";
import { getProfile } from "@/lib/data";
import { getSupabase, isSupabaseConfigured, timeAgo } from "@/lib/supabase";
import { friendlyErrorMessage, hardNavigate, signOutDestination, signOutMovah } from "@/lib/auth";
import type { AdminGlobalSearchResult, Profile } from "@/lib/types";

const SECTIONS: Array<{
  id: AdminSection;
  label: string;
  description: string;
  group: string;
  adminOnly: boolean;
  icon: ReactNode;
}> = [
  {
    id: "dashboard",
    group: "Visão do negócio",
    label: "Dashboard",
    description: "Crescimento, vendas Pix, receita, ticket médio, rankings e alertas.",
    adminOnly: true,
    icon: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  },
  {
    id: "users",
    group: "Visão do negócio",
    label: "Usuários",
    description: "Clientes, compras, matrículas e ações de cada conta.",
    adminOnly: true,
    icon: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.4 3.2-5 6.5-5s5.7 1.6 6.5 5M16 5.2a3.5 3.5 0 0 1 0 5.9M18.5 15.4c1.7.7 2.7 2.2 3 4.6" /></>,
  },
  {
    id: "audit",
    group: "Visão do negócio",
    label: "Auditoria",
    description: "Rastreio de cadastros, conteúdo, denúncias, Pix, pedidos, matrículas e ações administrativas.",
    adminOnly: false,
    icon: <><path d="M4 5h16M4 12h16M4 19h10" /><circle cx="19" cy="19" r="2" /></>,
  },
  {
    id: "crm",
    group: "Comercial",
    label: "CRM / Funil",
    description: "Funil de vendas do WhatsApp: aguardando Pix, confirmado, operação e encerrados.",
    adminOnly: true,
    icon: <><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="17" y="4" width="4" height="14" rx="1.5" /></>,
  },
  {
    id: "official",
    group: "Comercial",
    label: "Oficiais",
    description: "Publicações oficiais para todos, agendamento, prioridade, CTA e encerramento.",
    adminOnly: true,
    icon: <><path d="m12 3 2.7 5.5L21 9.4l-4.5 4.3 1 6.3-5.5-3-5.5 3 1-6.3L3 9.4l6.3-.9Z" /></>,
  },
  {
    id: "challenges",
    group: "Comercial",
    label: "Desafios",
    description: "Desafios em grupo: capa, preço, vagas, dias com videoaulas, receitas, tarefas e participantes.",
    adminOnly: true,
    icon: <><path d="M12 3c1 3-2 4.5-2 7a4 4 0 0 0 8 0c0-1.5-.8-2.6-1.7-3.8C15.4 8.4 14.6 9.6 13.6 10c.3-2.4-.4-5-1.6-7Z" /><path d="M6.5 14.5A6 6 0 1 0 19 13" /></>,
  },
  {
    id: "marketing",
    group: "Comercial",
    label: "Anúncios e leads",
    description: "Criativos oficiais no feed, stories e global, perfil que todo cadastro segue, leads do CRM e cupons.",
    adminOnly: true,
    icon: <><path d="m3 11 14-6v14L3 13v-2Z" /><path d="M7 13v6a2 2 0 0 0 4 0v-4.5" /></>,
  },
  {
    id: "programs",
    group: "Comercial",
    label: "Programas",
    description: "Programas e treinos oficiais, módulos, aulas, prévias, preços e publicação.",
    adminOnly: true,
    icon: <><path d="M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11" /></>,
  },
  {
    id: "products",
    group: "Comercial",
    label: "Loja",
    description: "Produtos, categorias, imagens, variações, preço, SKU e estoque da loja oficial.",
    adminOnly: true,
    icon: <><path d="M5.5 8h13l-1 12.5h-11Z" /><path d="M9 10V6.5a3 3 0 0 1 6 0V10" /></>,
  },
  {
    id: "orders",
    group: "Comercial",
    label: "Pedidos e Pix",
    description: "WhatsApp de vendas, solicitações Pix, confirmação na conta, pedidos e operação.",
    adminOnly: true,
    icon: <><rect x="3" y="6" width="18" height="12" rx="2.5" /><path d="M3 10h18M7 15h4" /></>,
  },
  {
    id: "content",
    group: "Comunidade",
    label: "Conteúdo",
    description: "Posts, vídeos curtos, oficiais, stories e comentários com edição e exclusão auditada.",
    adminOnly: false,
    icon: <><rect x="3.5" y="5" width="17" height="14" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m5 17 4.5-4 3 2.5L16 12l3 3" /></>,
  },
  {
    id: "reports",
    group: "Comunidade",
    label: "Denúncias",
    description: "Denúncias abertas, em análise, resolvidas e descartadas.",
    adminOnly: false,
    icon: <><path d="M5 21V4" /><path d="M5 5h11l-2.5 4L16 13H5" /></>,
  },
];

const SECTION_IDS = new Set(SECTIONS.map((section) => section.id));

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
  const [globalQuery, setGlobalQuery] = useState("");
  const [searchResults, setSearchResults] = useState<AdminGlobalSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [pendingCounts, setPendingCounts] = useState<{ pix: number; reports: number }>({ pix: 0, reports: 0 });
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    // No celular não há Kanban/CRM: pedidos viram lista em "Pedidos e Pix".
    () => SECTIONS.filter((item) => (isAdmin || !item.adminOnly) && !(isMobile && item.id === "crm")),
    [isAdmin, isMobile],
  );

  const changeSection = useCallback((next: AdminSection) => {
    setSection(next);
    setSearchOpen(false);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("section", next);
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
      } catch (err) {
        if (!cancelled) setDenied(errorMessage(err));
      } finally {
        if (!cancelled && !redirecting) setLoading(false);
      }
    }
    void init();
    return () => { cancelled = true; };
  }, [router]);

  // Celular nunca fica preso no CRM/Kanban (nem pela URL): a seção
  // efetiva cai na lista de Pedidos e Pix e a URL acompanha.
  const effectiveSection: AdminSection = isMobile && section === "crm" ? "orders" : section;
  const currentSection = visibleSections.find((item) => item.id === effectiveSection) ?? visibleSections[0];
  useEffect(() => {
    if (effectiveSection === section) return;
    const url = new URL(window.location.href);
    url.searchParams.set("section", effectiveSection);
    window.history.replaceState(null, "", url);
  }, [effectiveSection, section]);

  useEffect(() => {
    if (!me || denied) return;
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const query = globalQuery.trim();
    if (query.length < 2) return;
    searchTimer.current = setTimeout(() => {
      setSearching(true);
      void (async () => {
        try {
          const { data, error: rpcError } = await getSupabase().rpc("admin_global_search", {
            p_query: query,
            p_limit: 20,
          });
          if (rpcError) throw rpcError;
          setSearchResults((data ?? []) as AdminGlobalSearchResult[]);
          setSearchError("");
          setSearchOpen(true);
        } catch (err) {
          setSearchResults([]);
          setSearchError(
`${errorMessage(err)} A busca global ficou indisponível agora; os filtros das seções continuam funcionando.`,
          );
          setSearchOpen(true);
        } finally {
          setSearching(false);
        }
      })();
    }, 300);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [denied, globalQuery, me]);

  // Badge de pendências: Pix aguardando confirmação e denúncias abertas.
  useEffect(() => {
    if (!me || denied) return;
    let cancelled = false;
    const refresh = async () => {
      const { data, error: rpcError } = await getSupabase().rpc("admin_pending_counts");
      if (cancelled || rpcError || !data) return;
      const row = (Array.isArray(data) ? data[0] : data) as
        | { pending_pix?: number; open_reports?: number }
        | undefined;
      if (row) {
        setPendingCounts({
          pix: Number(row.pending_pix ?? 0),
          reports: Number(row.open_reports ?? 0),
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
            <Link className="btn" href="/#/inicio">Voltar para a Movah</Link>
            <button className="btn secondary" onClick={() => void signOut()}>Sair</button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <ConsentGate me={me}>
    <div className="admin-shell">
      <aside className="admin-sidebar" aria-label="Navegação administrativa">
        <div className="admin-brand">
          <MovahLogo className="admin-brand-logo" />
          <div>
            <strong>Admin Movah</strong>
            <span>{isAdmin ? "Controle total da plataforma" : "Moderação autorizada"}</span>
          </div>
        </div>

        <nav className="admin-nav">
          {visibleSections.map((item, index) => (
            <div key={item.id} className="admin-nav-group">
              {(index === 0 || visibleSections[index - 1].group !== item.group) && (
                <div className="admin-nav-group-title">{item.group}</div>
              )}
              <button
                type="button"
                className={effectiveSection === item.id ? "active" : ""}
                aria-current={effectiveSection === item.id ? "page" : undefined}
                onClick={() => changeSection(item.id)}
              >
                <SectionIcon>{item.icon}</SectionIcon>
                <span className="grow">{item.label}</span>
                {(item.id === "orders" || item.id === "crm") && pendingCounts.pix > 0 && (
                  <span className="badge green" aria-label={`${pendingCounts.pix} Pix aguardando confirmação`}>
                    {pendingCounts.pix > 99 ? "99+" : pendingCounts.pix}
                  </span>
                )}
                {item.id === "reports" && pendingCounts.reports > 0 && (
                  <span className="badge green" aria-label={`${pendingCounts.reports} denúncias abertas`}>
                    {pendingCounts.reports > 99 ? "99+" : pendingCounts.reports}
                  </span>
                )}
              </button>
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
          <Link className="btn admin-back-btn" href="/#/inicio">← Voltar pra Movah</Link>
          <button className="btn secondary small" onClick={() => void signOut()}>Sair</button>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div className="admin-title-block">
            <span className="badge official-badge">{isAdmin ? "Página do dono" : "Moderação"}</span>
            <h1>{currentSection?.label ?? "Admin"}</h1>
            <p className="muted">{currentSection?.description}</p>
          </div>

          <div className="admin-top-actions">
            <div className="admin-quick-actions" aria-label="Ações rápidas">
              {isAdmin && (
                <>
                  {!isMobile && (
                  <button type="button" className={effectiveSection === "crm" ? "btn small" : "btn secondary small"} onClick={() => changeSection("crm")}>
                    CRM
                  </button>
                  )}
                  <button type="button" className={effectiveSection === "orders" ? "btn small" : "btn secondary small"} onClick={() => changeSection("orders")}>
                    Pedidos/Pix{pendingCounts.pix > 0 ? ` (${pendingCounts.pix})` : ""}
                  </button>
                </>
              )}
              <button type="button" className={effectiveSection === "reports" ? "btn small" : "btn secondary small"} onClick={() => changeSection("reports")}>
                Denúncias{pendingCounts.reports > 0 ? ` (${pendingCounts.reports})` : ""}
              </button>
            </div>
            <div className="admin-global-search">
              <label className="sr-only" htmlFor="admin-global-search">Busca global administrativa</label>
              <input
                id="admin-global-search"
                value={globalQuery}
                onChange={(event) => {
                  const value = event.target.value;
                  setGlobalQuery(value);
                  setSearchOpen(true);
                  if (value.trim().length < 2) {
                    setSearchResults([]);
                    setSearching(false);
                    setSearchError("");
                  }
                }}
                onFocus={() => setSearchOpen(true)}
                placeholder={isAdmin ? "Buscar usuário, código Pix, programa, produto..." : "Buscar conteúdo ou denúncia..."}
                autoComplete="off"
              />
              {globalQuery && (
                <button
                  type="button"
                  className="admin-search-clear"
                  aria-label="Limpar busca global"
                  onClick={() => {
                    setGlobalQuery("");
                    setSearchResults([]);
                    setSearchOpen(false);
                  }}
                >
                  ×
                </button>
              )}
              {searchOpen && globalQuery.trim().length >= 2 && (
                <div className="admin-search-results" role="listbox" aria-label="Resultados da busca administrativa">
                  {searching && <p className="muted small">Buscando na plataforma...</p>}
                  {!searching && searchError && <p className="error small">{searchError}</p>}
                  {!searching && !searchError && searchResults.length === 0 && (
                    <p className="muted small">Nenhum resultado para “{globalQuery.trim()}”. O termo continua aplicado como filtro da seção atual.</p>
                  )}
                  {!searching && searchResults.map((result) => (
                    <button
                      key={`${result.kind}-${result.id}`}
                      type="button"
                      role="option"
                      aria-selected="false"
                      onClick={() => changeSection(result.section)}
                    >
                      <span className="badge">{result.kind}</span>
                      <span className="grow">
                        <strong>{result.title}</strong>
                        <small>{result.subtitle}{result.created_at ? ` · ${timeAgo(result.created_at)}` : ""}</small>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="admin-admin-chip">
              <Avatar profile={me} />
              <div>
                <strong>@{me.username}</strong>
                <span>{isAdmin ? "Admin" : "Moderador"}</span>
              </div>
            </div>
            <Link className="btn admin-back-link" href="/#/inicio">← Voltar pra Movah</Link>
            <button className="btn secondary small admin-signout-link" onClick={() => void signOut()}>Sair</button>
          </div>
        </header>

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
          me={me}
          section={effectiveSection}
          onSectionChange={changeSection}
          globalQuery={globalQuery}
          onNotice={handleNotice}
          onError={handleError}
          onOpenProfile={handleOpenProfile}
        />
      </main>
    </div>
    </ConsentGate>
  );
}
