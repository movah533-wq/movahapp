"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Avatar, Empty, Loading } from "@/components/ui";
import { hydrateProfiles } from "@/lib/data";
import { formatDate, formatMoney, getSupabase, timeAgo } from "@/lib/supabase";
import { friendlyErrorMessage } from "@/lib/auth";
import type {
  AdminActivityEvent,
  AdminDashboardData,
  AdminUserDetail,
  AdminUserDirectoryRow,
  Profile,
} from "@/lib/types";

export type AdminInsightSection =
  | "dashboard"
  | "crm"
  | "users"
  | "content"
  | "official"
  | "programs"
  | "products"
  | "orders"
  | "reports"
  | "audit";

function errorMessage(err: unknown): string {
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

function useSessionState<T extends string>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined") return initial;
    try {
      return (window.sessionStorage.getItem(key) as T | null) ?? initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      window.sessionStorage.setItem(key, value);
    } catch {
      // Persistência de filtro é conveniência da sessão.
    }
  }, [key, value]);
  return [value, setValue];
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const csv = [headers, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function Kpi({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <article className="admin-kpi">
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </article>
  );
}

function SeriesChart({
  title,
  points,
  formatValue = (value) => String(value),
}: {
  title: string;
  points: Array<{ day: string; value: number }>;
  formatValue?: (value: number) => string;
}) {
  const width = 560;
  const height = 180;
  const padding = 18;
  const max = Math.max(1, ...points.map((point) => point.value));
  const step = points.length > 1 ? (width - padding * 2) / (points.length - 1) : 0;
  const coordinates = points.map((point, index) => {
    const x = padding + index * step;
    const y = height - padding - (point.value / max) * (height - padding * 2);
    return { ...point, x, y };
  });
  const line = coordinates.map((point) => `${point.x},${point.y}`).join(" ");
  const area = coordinates.length
    ? `${padding},${height - padding} ${line} ${width - padding},${height - padding}`
    : "";
  const total = points.reduce((sum, point) => sum + point.value, 0);

  return (
    <section className="card panel admin-chart-card">
      <div className="row">
        <div className="grow">
          <h3>{title}</h3>
          <p className="muted small">Total no período: <strong>{formatValue(total)}</strong></p>
        </div>
        <span className="badge">máx. {formatValue(max)}/dia</span>
      </div>
      {points.length === 0 ? (
        <p className="muted">Sem dados no período.</p>
      ) : (
        <svg
          className="admin-chart"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`${title}: total de ${formatValue(total)} no período`}
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={`admin-chart-${title.replace(/\W+/g, "-")}`} x1="0" x2="1">
              <stop offset="0%" stopColor="#7c3aed" />
              <stop offset="52%" stopColor="#d946ef" />
              <stop offset="100%" stopColor="#f97316" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((ratio) => (
            <line
              key={ratio}
              x1={padding}
              x2={width - padding}
              y1={height * ratio}
              y2={height * ratio}
              className="admin-chart-gridline"
            />
          ))}
          <polygon points={area} className="admin-chart-area" />
          <polyline
            points={line}
            fill="none"
            stroke={`url(#admin-chart-${title.replace(/\W+/g, "-")})`}
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {coordinates.map((point) => (
            <circle key={point.day} cx={point.x} cy={point.y} r="4" className="admin-chart-dot">
              <title>{formatDate(point.day)}: {formatValue(point.value)}</title>
            </circle>
          ))}
        </svg>
      )}
      {points.length > 0 && (
        <div className="admin-chart-axis">
          <span>{formatDate(points[0].day)}</span>
          <span>{formatDate(points[points.length - 1].day)}</span>
        </div>
      )}
    </section>
  );
}

export function AdminDashboard({
  onNavigate,
  onOpenUser,
  onError,
}: {
  onNavigate: (section: AdminInsightSection) => void;
  onOpenUser: (userId: string) => void;
  onError: (message: string) => void;
}) {
  const [period, setPeriod] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const supabase = getSupabase();
      const [{ data: result, error }, realCounts] = await Promise.all([
        supabase.rpc("admin_dashboard", { p_period_days: period }),
        // Exemplo não é produto/programa real: as contagens de
        // programas/produtos são refeitas aqui sem os exemplos, e
        // rankings/estoque baixo escondem item de exemplo.
        (async () => {
          const countOf = async (
            table: "training_programs" | "products",
            status?: string,
          ) => {
            let query = supabase.from(table)
              .select("id", { count: "exact", head: true })
              .eq("is_example", false);
            if (status) query = query.eq("status", status);
            const { count, error } = await query;
            return error ? null : count ?? 0;
          };
          const [
            programsTotal, programsPublished, productsTotal, productsActive,
            examplePrograms, exampleProducts,
          ] = await Promise.all([
            countOf("training_programs"),
            countOf("training_programs", "published"),
            countOf("products"),
            countOf("products", "active"),
            supabase.from("training_programs").select("id").eq("is_example", true),
            supabase.from("products").select("id").eq("is_example", true),
          ]);
          if (
            programsTotal === null || programsPublished === null
            || productsTotal === null || productsActive === null
          ) return null;
          return {
            programs_total: programsTotal,
            programs_published: programsPublished,
            products_total: productsTotal,
            products_active: productsActive,
            exampleProgramIds: new Set(
              ((examplePrograms.data ?? []) as Array<{ id: string }>).map((row) => row.id),
            ),
            exampleProductIds: new Set(
              ((exampleProducts.data ?? []) as Array<{ id: string }>).map((row) => row.id),
            ),
          };
        })().catch(() => null),
      ]);
      if (error) throw error;
      const dashboard = result as AdminDashboardData;
      if (realCounts) {
        dashboard.kpis.programs_total = realCounts.programs_total;
        dashboard.kpis.programs_published = realCounts.programs_published;
        dashboard.kpis.products_total = realCounts.products_total;
        dashboard.kpis.products_active = realCounts.products_active;
        dashboard.rankings.top_programs = dashboard.rankings.top_programs
          .filter((item) => !realCounts.exampleProgramIds.has(item.id));
        dashboard.rankings.top_products = dashboard.rankings.top_products
          .filter((item) => !item.id || !realCounts.exampleProductIds.has(item.id));
        dashboard.alerts.low_stock = dashboard.alerts.low_stock
          .filter((item) => !realCounts.exampleProductIds.has(item.id));
      }
      setData(dashboard);
    } catch (err) {
      const message = errorMessage(err);
      setLoadError(
        `${message} Se o problema continuar, feche e abra o Admin de novo.`,
      );
      onError(message);
    } finally {
      setLoading(false);
    }
  }, [onError, period]);

  // Busca dados reais no Supabase ao montar/trocar filtros; setState ocorre após awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  if (loading && !data) return <Loading inline text="Carregando dashboard da Movah..." />;
  if (!data) {
    return (
      <Empty title="Dashboard indisponível">
        <p>{loadError || "Não foi possível carregar os números agora."}</p>
        <button className="btn" onClick={() => void load()}>Tentar novamente</button>
      </Empty>
    );
  }

  const kpis = data.kpis;
  return (
    <div className="list admin-dashboard">
      <section className="card panel admin-dashboard-head">
        <div className="grow">
          <span className="badge official-badge">Dados da Movah</span>
          <p className="muted">
            Usuários, conteúdo, programas, loja, Pix manual e alertas operacionais em um só lugar.
            Atualizado {timeAgo(data.generated_at)}.
          </p>
        </div>
        <div className="admin-dashboard-period">
          <label className="admin-filter-select">
            Período
            <select
              value={period}
              onChange={(event) => setPeriod(Number(event.target.value) as 7 | 30 | 90)}
            >
              <option value={7}>Últimos 7 dias</option>
              <option value={30}>Últimos 30 dias</option>
              <option value={90}>Últimos 90 dias</option>
            </select>
          </label>
          <button type="button" className="btn secondary" onClick={() => void load()} disabled={loading}>
            {loading ? "Atualizando..." : "Atualizar"}
          </button>
        </div>
      </section>

      {loadError && <div className="notice">{loadError}</div>}

      <section className="admin-kpi-grid" aria-label="Indicadores principais">
        <Kpi label="Usuários" value={kpis.users_total} hint={`+${kpis.users_new_today} hoje · +${kpis.users_new_7d} em 7 dias · +${kpis.users_new_30d} em 30 dias`} />
        <Kpi label="Suspensos" value={kpis.users_suspended} />
        <Kpi label="Publicações" value={kpis.posts_total} hint={`${kpis.reels_total} vídeos no Movah Play`} />
        <Kpi label="Stories ativos" value={kpis.stories_active} hint={`${kpis.comments_total} comentários no total`} />
        <Kpi label="Programas" value={kpis.programs_published} hint={`${kpis.programs_total} cadastrados · ${kpis.enrollments_active} matrículas ativas`} />
        <Kpi label="Produtos ativos" value={kpis.products_active} hint={`${kpis.products_total} cadastrados`} />
        <Kpi
          label="Aguardando Pix"
          value={kpis.orders_waiting_pix}
          hint={formatMoney(kpis.pix_waiting_cents)}
        />
        <Kpi
          label={`Receita Pix manual · ${period} dias`}
          value={formatMoney(kpis.manual_pix_revenue_period_cents)}
          hint={`${kpis.manual_pix_confirmed_period_count} confirmações no período`}
        />
        <Kpi
          label="Ticket médio Pix manual"
          value={kpis.manual_pix_average_ticket_period_cents === undefined
            ? "—"
            : formatMoney(kpis.manual_pix_average_ticket_period_cents)}
          hint={kpis.manual_pix_average_ticket_period_cents === undefined
            ? "Indisponível no momento"
            : "Média das confirmações do período"}
        />
        <Kpi label="Denúncias abertas" value={kpis.reports_open} />
      </section>

      <section className="card panel admin-funnel" aria-label="Funil de conversão Pix manual">
        <div className="row admin-section-head">
          <div className="grow">
            <h3>Funil solicitação → Pix confirmado</h3>
            <p className="muted small">
              Coorte das solicitações criadas nos últimos {period} dias. Conversão
              compara as já aprovadas com o total criado no período; pendente não
              entra na receita.
            </p>
          </div>
        </div>
        {kpis.manual_pix_requests_period_count === undefined ? (
          <div className="notice">
Funil detalhado indisponível no momento. Os outros números do painel continuam valendo.
          </div>
        ) : (
          <>
            <div className="admin-funnel-grid">
              <article>
                <span>Solicitações criadas</span>
                <strong>{kpis.manual_pix_requests_period_count}</strong>
                <small>{formatMoney(kpis.manual_pix_requests_period_cents ?? 0)} solicitados</small>
              </article>
              <article>
                <span>Já confirmadas</span>
                <strong>{kpis.manual_pix_requests_period_confirmed_count ?? 0}</strong>
                <small>{formatMoney(kpis.manual_pix_requests_period_confirmed_cents ?? 0)} da coorte</small>
              </article>
              <article>
                <span>Aguardando</span>
                <strong>{kpis.manual_pix_requests_period_pending_count ?? 0}</strong>
                <small>Dentro do prazo/conversa</small>
              </article>
              <article>
                <span>Canceladas/expiradas</span>
                <strong>{kpis.manual_pix_requests_period_closed_count ?? 0}</strong>
                <small>Encerradas sem confirmação</small>
              </article>
              <article className="admin-funnel-conversion">
                <span>Conversão da coorte</span>
                <strong>
                  {kpis.manual_pix_requests_period_count > 0
                    ? `${(((kpis.manual_pix_requests_period_confirmed_count ?? 0) / kpis.manual_pix_requests_period_count) * 100).toFixed(1).replace(".", ",")}%`
                    : "—"}
                </strong>
                <small>Ticket médio do período: {formatMoney(kpis.manual_pix_average_ticket_period_cents ?? 0)}</small>
              </article>
            </div>
            <div
              className="admin-funnel-bar"
              role="img"
              aria-label={`Conversão de ${kpis.manual_pix_requests_period_count > 0 ? Math.round(((kpis.manual_pix_requests_period_confirmed_count ?? 0) / kpis.manual_pix_requests_period_count) * 100) : 0}% das solicitações do período`}
            >
              <span style={{ width: `${kpis.manual_pix_requests_period_count > 0 ? Math.min(100, ((kpis.manual_pix_requests_period_confirmed_count ?? 0) / kpis.manual_pix_requests_period_count) * 100) : 0}%` }} />
            </div>
          </>
        )}
      </section>

      <section className="admin-chart-grid">
        <SeriesChart
          title="Cadastros"
          points={data.series.map((point) => ({ day: point.day, value: point.signups }))}
        />
        <SeriesChart
          title="Publicações e vídeos"
          points={data.series.map((point) => ({ day: point.day, value: point.posts + point.reels }))}
        />
        <SeriesChart
          title="Pedidos criados"
          points={data.series.map((point) => ({ day: point.day, value: point.orders }))}
        />
        <SeriesChart
          title="Receita Pix manual confirmada"
          points={data.series.map((point) => ({ day: point.day, value: point.manual_pix_revenue_cents }))}
          formatValue={(value) => formatMoney(value)}
        />
      </section>

      <section className="admin-ranking-grid">
        <article className="card panel">
          <h3>Conteúdos com mais interações</h3>
          <div className="list">
            {data.rankings.top_content.length === 0 && <p className="muted">Nenhum conteúdo publicado ainda.</p>}
            {data.rankings.top_content.map((item) => (
              <button key={item.id} type="button" className="admin-rank-row" onClick={() => onNavigate("content")}>
                <span className="grow">
                  <strong>{item.post_type === "reel" ? "Movah Play" : "Publicação"} · @{item.author_username ?? "usuario"}</strong>
                  <small>{item.caption || "Sem legenda"}</small>
                </span>
                <span className="badge">{item.interactions} interações</span>
              </button>
            ))}
          </div>
        </article>

        <article className="card panel">
          <h3>Programas com mais matrículas</h3>
          <div className="list">
            {data.rankings.top_programs.length === 0 && <p className="muted">Nenhum programa cadastrado ainda.</p>}
            {data.rankings.top_programs.map((item) => (
              <button key={item.id} type="button" className="admin-rank-row" onClick={() => onNavigate("programs")}>
                <span className="grow">
                  <strong>{item.title}</strong>
                  <small>{item.status} · {item.active_enrollments} ativas</small>
                </span>
                <span className="badge">{item.enrollments} matrículas</span>
              </button>
            ))}
          </div>
        </article>

        <article className="card panel">
          <h3>Produtos mais pedidos</h3>
          <div className="list">
            {data.rankings.top_products.length === 0 && <p className="muted">Nenhum pedido pago ainda.</p>}
            {data.rankings.top_products.map((item) => (
              <button key={`${item.id ?? item.name}`} type="button" className="admin-rank-row" onClick={() => onNavigate("products")}>
                <span className="grow">
                  <strong>{item.name}</strong>
                  <small>{item.orders} pedidos pagos · {formatMoney(item.revenue_cents)}</small>
                </span>
                <span className="badge">{item.quantity} un.</span>
              </button>
            ))}
          </div>
        </article>

        <article className="card panel">
          <h3>Usuários mais ativos</h3>
          <div className="list">
            {data.rankings.top_users.length === 0 && <p className="muted">Nenhum usuário ainda.</p>}
            {data.rankings.top_users.map((item) => (
              <button key={item.id} type="button" className="admin-rank-row" onClick={() => onOpenUser(item.id)}>
                <span className="grow">
                  <strong>@{item.username}</strong>
                  <small>{item.posts} posts · {item.reels} vídeos · {item.comments} comentários · {item.stories} stories</small>
                </span>
                <span className="badge">{item.public_actions} ações públicas</span>
              </button>
            ))}
          </div>
        </article>
      </section>

      <section className="card panel">
        <div className="row">
          <div className="grow">
            <h3>Alertas operacionais</h3>
            <p className="muted small">O que pede sua atenção agora, sem inventar urgência.</p>
          </div>
          <button className="btn secondary small" onClick={() => onNavigate("audit")}>Ver rastreio completo</button>
        </div>
        <div className="admin-alert-grid">
          <article>
            <h4>Pix aguardando há mais tempo</h4>
            {data.alerts.oldest_waiting_pix.length === 0 && <p className="muted small">Nenhuma solicitação aguardando.</p>}
            {data.alerts.oldest_waiting_pix.map((item) => (
              <button key={item.id} type="button" className="admin-alert-row" onClick={() => onNavigate("crm")}>
                <span className="grow">
                  <strong>{item.request_code ?? "Solicitação Pix"}</strong>
                  <small>@{item.buyer_username ?? "usuario"} · {item.kind === "program" ? "programa" : "loja"} · {timeAgo(item.created_at)}</small>
                </span>
                <span>{formatMoney(item.amount_cents, item.currency)}</span>
              </button>
            ))}
          </article>
          <article>
            <h4>Estoque baixo</h4>
            {data.alerts.low_stock.length === 0 && <p className="muted small">Nenhum produto ativo com 5 unidades ou menos.</p>}
            {data.alerts.low_stock.map((item) => (
              <button key={`${item.id}-${item.variant_name ?? "base"}`} type="button" className="admin-alert-row" onClick={() => onNavigate("products")}>
                <span className="grow">
                  <strong>{item.name}</strong>
                  <small>{item.variant_name ?? "Produto principal"}</small>
                </span>
                <span className={item.stock_quantity === 0 ? "admin-alert-danger" : ""}>{item.stock_quantity} un.</span>
              </button>
            ))}
          </article>
          <article>
            <h4>Denúncias abertas</h4>
            {data.alerts.open_reports.length === 0 && <p className="muted small">Nenhuma denúncia aberta.</p>}
            {data.alerts.open_reports.map((item) => (
              <button key={item.id} type="button" className="admin-alert-row" onClick={() => onNavigate("reports")}>
                <span className="grow">
                  <strong>{item.reason}</strong>
                  <small>{item.target_type} · @{item.reporter_username ?? "usuario"} · {timeAgo(item.created_at)}</small>
                </span>
                <span className="badge">{item.status}</span>
              </button>
            ))}
          </article>
          <article>
            <h4>Oficiais agendados ou expirando</h4>
            {data.alerts.official_posts.length === 0 && <p className="muted small">Nenhum oficial agendado ou expirando em 7 dias.</p>}
            {data.alerts.official_posts.map((item) => (
              <button key={item.id} type="button" className="admin-alert-row" onClick={() => onNavigate("official")}>
                <span className="grow">
                  <strong>{item.caption || "Publicação oficial"}</strong>
                  <small>
                    {item.state === "scheduled"
                      ? `Começa ${item.starts_at ? formatDate(item.starts_at) : ""}`
                      : `Termina ${item.ends_at ? formatDate(item.ends_at) : ""}`}
                  </small>
                </span>
                <span className="badge">{item.state === "scheduled" ? "Agendado" : "Expirando"}</span>
              </button>
            ))}
          </article>
        </div>
      </section>
    </div>
  );
}

interface DirectoryResponse {
  total: number;
  rows: AdminUserDirectoryRow[];
}

export function AdminUserDirectory({
  me,
  globalQuery,
  busy,
  onOpenProfile,
  onEditUser,
  onDeleteUser,
  onUpdateUser,
  onError,
  onNotice,
}: {
  me: Profile;
  globalQuery: string;
  busy: boolean;
  onOpenProfile: (userId: string) => void;
  onEditUser: (user: Profile) => void;
  onDeleteUser: (user: Profile) => void;
  onUpdateUser: (user: Profile, patch: Partial<Profile>, action?: string) => Promise<void>;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  const [search, setSearch] = useState(globalQuery);
  const [role, setRole] = useSessionState<string>("movah-admin-users-role", "all");
  const [status, setStatus] = useSessionState<string>("movah-admin-users-status", "all");
  const [createdDaysText, setCreatedDaysText] = useSessionState<string>("movah-admin-users-created", "0");
  const createdDays = Number(createdDaysText) || 0;
  const setCreatedDays = (value: number) => setCreatedDaysText(String(value));
  const [activity, setActivity] = useSessionState<string>("movah-admin-users-activity", "all");
  const [segment, setSegment] = useSessionState<string>(
    "movah-admin-users-segment",
    "all",
  );
  const [sort, setSort] = useSessionState<string>(
    "movah-admin-users-sort",
    "created_desc",
  );
  const [crmAvailable, setCrmAvailable] = useState(true);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<AdminUserDirectoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [detailRow, setDetailRow] = useState<AdminUserDirectoryRow | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [permissionBusy, setPermissionBusy] = useState(false);

  async function togglePublishPermission(
    user: Profile,
    field: "can_publish_reels" | "can_publish_permanent",
  ) {
    const nextReels = field === "can_publish_reels" ? !user.can_publish_reels : Boolean(user.can_publish_reels);
    const nextPermanent = field === "can_publish_permanent" ? !user.can_publish_permanent : Boolean(user.can_publish_permanent);
    setPermissionBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("set_user_publish_permissions", {
        p_user_id: user.id,
        p_can_publish_reels: nextReels,
        p_can_publish_permanent: nextPermanent,
      });
      if (error) throw error;
      const result = data as { gained?: string[]; lost?: string[] };
      const patch = { can_publish_reels: nextReels, can_publish_permanent: nextPermanent };
      setRows((current) => current.map((row) => (row.id === user.id ? { ...row, ...patch } : row)));
      setDetailRow((current) => (current && current.id === user.id ? { ...current, ...patch } : current));
      setDetail((current) => (current && current.profile.id === user.id
        ? { ...current, profile: { ...current.profile, ...patch } }
        : current));
      onNotice(
        result.gained?.length
          ? `@${user.username} agora pode ${result.gained.join(" e ")}. A pessoa foi avisada.`
          : result.lost?.length
            ? `Permissão retirada de @${user.username}: ${result.lost.join(" e ")}.`
            : `Permissões de @${user.username} atualizadas.`,
      );
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setPermissionBusy(false);
    }
  }
  const pageSize = 25;
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 350);
    return () => clearTimeout(timer);
  }, [search]);

  // Sincroniza o filtro local com a busca global do topo do Admin.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setSearch(globalQuery); setPage(0); }, [globalQuery]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const baseParams = {
        p_search: debouncedSearch.trim().replace(/^@/, ""),
        p_role: role,
        p_status: status,
        p_created_days: createdDays,
        p_activity: activity,
        p_limit: pageSize,
        p_offset: page * pageSize,
      };
      let { data, error } = await getSupabase().rpc("admin_user_directory", {
        ...baseParams,
        p_segment: segment,
        p_sort: sort,
      });
      if (error) {
        // Compatibilidade: sem a quinta migration, a RPC antiga não conhece
        // p_segment/p_sort. Volta para ela e avisa na tela, sem inventar
        // segmento nem total comercial.
        const fallback = await getSupabase().rpc("admin_user_directory", baseParams);
        if (!fallback.error) {
          data = fallback.data;
          error = null;
          setCrmAvailable(false);
        }
      } else {
        setCrmAvailable(true);
      }
      if (error) throw error;
      const response = data as DirectoryResponse;
      const hydrated = await hydrateProfiles(response.rows);
      const byId = new Map(hydrated.map((profile) => [profile.id, profile.avatar_url]));
      setRows(response.rows.map((row) => ({ ...row, avatar_url: byId.get(row.id) ?? null })));
      setTotal(response.total);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activity, createdDays, debouncedSearch, onError, page, role, segment, sort, status]);

  // Busca dados reais no Supabase ao montar/trocar filtros; setState ocorre após awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function openDetail(user: AdminUserDirectoryRow) {
    setDetailRow(user);
    setDetailLoading(true);
    try {
      const { data, error } = await getSupabase().rpc("admin_user_detail", { p_user_id: user.id });
      if (error) throw error;
      const nextDetail = data as AdminUserDetail;
      const [profile] = await hydrateProfiles([nextDetail.profile]);
      setDetail({ ...nextDetail, profile });
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }

  async function exportCsv() {
    try {
      const baseParams = {
        p_search: debouncedSearch.trim().replace(/^@/, ""),
        p_role: role,
        p_status: status,
        p_created_days: createdDays,
        p_activity: activity,
        p_limit: 1000,
        p_offset: 0,
      };
      let { data, error } = await getSupabase().rpc("admin_user_directory", {
        ...baseParams,
        p_segment: segment,
        p_sort: sort,
      });
      if (error) {
        const fallback = await getSupabase().rpc("admin_user_directory", baseParams);
        if (!fallback.error) {
          data = fallback.data;
          error = null;
          setCrmAvailable(false);
        }
      }
      if (error) throw error;
      const response = data as DirectoryResponse;
      downloadCsv(
        `movah-usuarios-${new Date().toISOString().slice(0, 10)}.csv`,
        [
          "id", "usuario", "nome", "papel", "privado", "suspenso", "cadastro",
          "seguidores", "seguindo", "posts", "videos_curtos", "stories", "comentarios",
          "matriculas", "matriculas_ativas", "pedidos", "pix_confirmado_centavos",
          "pix_confirmado_qtd", "pix_aguardando_centavos", "pix_aguardando_qtd",
          "denuncias_contra", "ultima_atividade_publica", "ultima_atividade_conhecida",
          "ultima_atividade_comercial",
        ],
        response.rows.map((row) => [
          row.id, row.username, row.display_name, row.role, row.is_private, row.is_suspended,
          row.created_at, row.followers_count, row.following_count, row.posts_count,
          row.reels_count, row.stories_count, row.comments_count, row.enrollments_count,
          row.active_enrollments_count, row.orders_count, row.confirmed_pix_cents,
          row.confirmed_pix_count, row.pending_pix_cents, row.pending_pix_count,
          row.reports_against_count, row.last_public_activity_at, row.last_known_activity_at,
          row.last_commercial_activity_at,
        ]),
      );
      onNotice(`CSV de usuários exportado com ${response.rows.length} linhas.`);
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const segmentOptions: Array<[string, string]> = [
    ["all", "Todos"],
    ["new_7d", "Novos (7 dias)"],
    ["buyers", "Compradores"],
    ["students", "Alunos ativos"],
    ["waiting_pix", "Aguardando Pix"],
    ["inactive_30d", "Inativos 30d+"],
    ["suspended", "Suspensos"],
  ];
  const sortOptions: Array<[string, string]> = [
    ["created_desc", "Cadastro mais recente"],
    ["activity_desc", "Última atividade"],
    ["confirmed_desc", "Maior total confirmado"],
    ["pending_desc", "Maior Pix aguardando"],
    ["posts_desc", "Mais posts/vídeos"],
    ["username_asc", "@usuário A–Z"],
  ];
  function toggleSort(next: string) {
    setSort(next);
    setPage(0);
  }
  const detailTimeline = detail
    ? [
        ...detail.payments.map((payment) => ({
          id: `payment-${payment.id}`,
          at: payment.created_at,
          title: `Pix ${payment.status}`,
          detail: `${payment.request_code ?? "Pix"} · ${formatMoney(payment.amount_cents, payment.currency)}${payment.program_title ? ` · ${payment.program_title}` : " · Pedido da loja"}`,
        })),
        ...detail.orders.map((order) => ({
          id: `order-${order.id}`,
          at: order.created_at,
          title: `Pedido ${order.status}`,
          detail: `${order.request_code ?? order.id.slice(0, 8)} · ${formatMoney(order.total_cents, order.currency)} · operação ${order.fulfillment_status}`,
        })),
        ...detail.enrollments.map((enrollment) => ({
          id: `enrollment-${enrollment.id}`,
          at: enrollment.created_at,
          title: `Matrícula ${enrollment.status}`,
          detail: enrollment.program_title,
        })),
        ...detail.reports_against.map((report) => ({
          id: `report-${report.id}`,
          at: report.created_at,
          title: `Denúncia ${report.status}`,
          detail: report.reason,
        })),
        ...detail.admin_actions.map((action) => ({
          id: `action-${action.id}`,
          at: action.created_at,
          title: `Ação administrativa: ${action.action}`,
          detail: `por @${action.actor_username ?? "admin removido"}`,
        })),
        ...detail.recent_posts.map((post) => ({
          id: `post-${post.id}`,
          at: post.created_at,
          title: post.post_type === "reel" ? "Vídeo do Movah Play publicado" : "Publicação criada",
          detail: post.caption || "Sem legenda",
        })),
        ...detail.recent_comments.map((comment) => ({
          id: `comment-${comment.id}`,
          at: comment.created_at,
          title: "Comentário",
          detail: comment.body,
        })),
        ...detail.recent_stories.map((story) => ({
          id: `story-${story.id}`,
          at: story.created_at,
          title: `Story ${story.media_type}`,
          detail: story.caption || "Sem legenda",
        })),
      ]
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
        .slice(0, 40)
    : [];

  return (
    <section className="card panel admin-users-panel">
      <div className="row admin-section-head">
        <div className="grow">
          <p className="muted">
            {total} cliente(s)/usuário(s) no filtro atual, em tabela densa para
            computador. A evolução privada não é exposta aqui: no detalhe entram
            somente contagens, sem fotos, peso ou medidas.
          </p>
        </div>
        <button className="btn secondary small" onClick={() => void exportCsv()}>Exportar CSV</button>
      </div>

      {!crmAvailable && (
        <div className="notice">
Alguns campos comerciais estão indisponíveis no momento e aparecem como “—”. O restante da lista continua valendo.
        </div>
      )}

      <form
        className="admin-filter-grid admin-users-filter-grid"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          setPage(0);
          void load();
        }}
      >
        <label>
          Mostrar
          <select
            value={segment}
            onChange={(event) => { setSegment(event.target.value); setPage(0); }}
          >
            {segmentOptions.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label>
          Papel
          <select value={role} onChange={(event) => { setRole(event.target.value); setPage(0); }}>
            <option value="all">Todos</option>
            <option value="user">Usuário</option>
            <option value="moderator">Moderador</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <label>
          Status
          <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }}>
            <option value="all">Todos</option>
            <option value="active">Ativos</option>
            <option value="suspended">Suspensos</option>
            <option value="private">Privados</option>
            <option value="public">Públicos</option>
          </select>
        </label>
        <label>
          Cadastro
          <select value={createdDays} onChange={(event) => { setCreatedDays(Number(event.target.value)); setPage(0); }}>
            <option value={0}>Qualquer data</option>
            <option value={7}>Últimos 7 dias</option>
            <option value={30}>Últimos 30 dias</option>
            <option value={90}>Últimos 90 dias</option>
          </select>
        </label>
        <label>
          Atividade pública
          <select value={activity} onChange={(event) => { setActivity(event.target.value); setPage(0); }}>
            <option value="all">Qualquer atividade</option>
            <option value="active_7d">Ativo em 7 dias</option>
            <option value="active_30d">Ativo em 30 dias</option>
            <option value="inactive_30d">Inativo há 30+ dias</option>
            <option value="never_public">Nunca publicou/comentou</option>
          </select>
        </label>
        <label>
          Ordenar por
          <select value={sort} onChange={(event) => toggleSort(event.target.value)}>
            {sortOptions.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <button className="btn secondary" disabled={loading}>Filtrar</button>
      </form>

      {loading ? (
        <Loading inline text="Carregando clientes..." />
      ) : rows.length === 0 ? (
        <Empty title="Nenhum usuário encontrado"><p>Ajuste a busca ou os filtros.</p></Empty>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table admin-crm-table">
            <thead>
              <tr>
                <th>
                  <button type="button" className="admin-sort-button" onClick={() => toggleSort("username_asc")}>
                    Cliente {sort === "username_asc" ? "↑" : ""}
                  </button>
                </th>
                <th>
                  <button type="button" className="admin-sort-button" onClick={() => toggleSort("created_desc")}>
                    Cadastro {sort === "created_desc" ? "↓" : ""}
                  </button>
                </th>
                <th>
                  <button type="button" className="admin-sort-button" onClick={() => toggleSort("activity_desc")}>
                    Última atividade {sort === "activity_desc" ? "↓" : ""}
                  </button>
                </th>
                <th>
                  <button type="button" className="admin-sort-button" onClick={() => toggleSort("posts_desc")}>
                    Conteúdo {sort === "posts_desc" ? "↓" : ""}
                  </button>
                </th>
                <th>Matrículas / pedidos</th>
                <th>
                  <button type="button" className="admin-sort-button" onClick={() => toggleSort("confirmed_desc")}>
                    Total confirmado {sort === "confirmed_desc" ? "↓" : ""}
                  </button>
                </th>
                <th>
                  <button type="button" className="admin-sort-button" onClick={() => toggleSort("pending_desc")}>
                    Aguardando Pix {sort === "pending_desc" ? "↓" : ""}
                  </button>
                </th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((user) => (
                <tr key={user.id}>
                  <td>
                    <div className="row">
                      <Avatar profile={user} />
                      <div className="grow">
                        <strong>@{user.username}</strong>
                        <div className="muted small">
                          {user.display_name} · {user.role}
                          {user.is_private ? " · privado" : ""}
                        </div>
                        <div className="muted small">{user.followers_count} seguidores · segue {user.following_count}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    {formatDate(user.created_at)}
                    <div className="muted small">{timeAgo(user.created_at)}</div>
                  </td>
                  <td>
                    {(user.last_known_activity_at ?? user.last_public_activity_at)
                      ? timeAgo(user.last_known_activity_at ?? user.last_public_activity_at ?? "")
                      : "Sem atividade"}
                    <div className="muted small">
                      {user.last_commercial_activity_at
                        ? `Comercial ${timeAgo(user.last_commercial_activity_at)}`
                        : "Sem compra registrada"}
                    </div>
                  </td>
                  <td>
                    {user.posts_count} posts · {user.reels_count} vídeos
                    <div className="muted small">{user.comments_count} comentários · {user.stories_count} stories</div>
                  </td>
                  <td>
                    {user.active_enrollments_count === undefined
                      ? `${user.enrollments_count} matrículas`
                      : `${user.active_enrollments_count} ativas / ${user.enrollments_count} total`}
                    <div className="muted small">{user.orders_count} pedidos · {user.reports_against_count} denúncias</div>
                  </td>
                  <td>
                    <strong>
                      {user.confirmed_pix_cents === undefined
                        ? "—"
                        : formatMoney(user.confirmed_pix_cents)}
                    </strong>
                    <div className="muted small">
                      {user.confirmed_pix_count === undefined
                        ? "Indisponível no momento"
                        : `${user.confirmed_pix_count} Pix confirmado(s)`}
                    </div>
                  </td>
                  <td>
                    {user.pending_pix_count === undefined ? (
                      "—"
                    ) : user.pending_pix_count > 0 ? (
                      <>
                        <strong>{formatMoney(user.pending_pix_cents ?? 0)}</strong>
                        <div className="muted small">{user.pending_pix_count} solicitação(ões)</div>
                      </>
                    ) : (
                      <span className="muted">Nada aguardando</span>
                    )}
                  </td>
                  <td>
                    <span className={user.is_suspended ? "badge danger-badge" : "badge green"}>
                      {user.is_suspended ? "Suspenso" : "Ativo"}
                    </span>
                    <div className="muted small">{user.is_private ? "Perfil privado" : "Perfil público"}</div>
                    {(user.role === "admin" || user.can_publish_reels || user.can_publish_permanent) && (
                      <span className="badge official-badge">
                        {user.role === "admin"
                          ? "Admin · publica tudo"
                          : `Autorizado${user.can_publish_reels ? " · Movah Play" : ""}${user.can_publish_permanent ? " · post fixo" : ""}`}
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="admin-table-actions">
                      <button className="btn secondary small" disabled={detailLoading} onClick={() => void openDetail(user)}>
                        Detalhe
                      </button>
                      <select
                        aria-label={`Ações para ${user.username}`}
                        value=""
                        disabled={busy}
                        onChange={(event) => {
                          const action = event.target.value;
                          if (action === "profile") onOpenProfile(user.id);
                          if (action === "edit") onEditUser(user);
                          if (action === "suspend") {
                            if (!user.is_suspended && !window.confirm(`Suspender @${user.username}?`)) return;
                            void onUpdateUser(
                              user,
                              { is_suspended: !user.is_suspended },
                              user.is_suspended ? "reactivate_user" : "suspend_user",
                            ).then(load);
                          }
                          if (action === "delete") onDeleteUser(user);
                        }}
                      >
                        <option value="" disabled>Ações ▾</option>
                        <option value="profile">Ver perfil</option>
                        <option value="edit">Editar</option>
                        {user.id !== me.id && (
                          <option value="suspend">{user.is_suspended ? "Reativar conta" : "Suspender conta"}</option>
                        )}
                        {user.id !== me.id && <option value="delete">Excluir conta</option>}
                      </select>
                      {user.id !== me.id && (
                        <label className="admin-role-select">
                          Papel
                          <select
                            aria-label={`Papel de ${user.username}`}
                            value={user.role}
                            disabled={busy}
                            onChange={(event) => void onUpdateUser(
                              user,
                              { role: event.target.value as Profile["role"] },
                              "change_user_role",
                            ).then(load)}
                          >
                            <option value="user">Usuário</option>
                            <option value="moderator">Moderador</option>
                            <option value="admin">Admin</option>
                          </select>
                        </label>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="row admin-pagination">
        <button className="btn secondary small" disabled={page <= 0 || loading} onClick={() => setPage((value) => Math.max(0, value - 1))}>
          Anterior
        </button>
        <span className="muted small">Página {page + 1} de {pageCount}</span>
        <button
          className="btn secondary small"
          disabled={page + 1 >= pageCount || loading}
          onClick={() => setPage((value) => value + 1)}
        >
          Próxima
        </button>
      </div>

      {detail && (
        <div className="admin-drawer-overlay" role="presentation" onClick={() => setDetail(null)}>
          <aside
            className="admin-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={`Detalhe de @${detail.profile.username}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="row admin-drawer-head">
              <div className="grow">
                <h2>@{detail.profile.username}</h2>
                <p className="muted small">Cliente, histórico comercial e timeline</p>
              </div>
              <button type="button" className="icon-btn" aria-label="Fechar detalhe" onClick={() => setDetail(null)}>
                ×
              </button>
            </div>
          <div className="list admin-user-detail">
            <div className="row">
              <Avatar profile={detail.profile} size={64} />
              <div className="grow">
                <h3>{detail.profile.display_name}</h3>
                <p className="muted">
                  @{detail.profile.username} · {detail.profile.role} · cadastro em {formatDate(detail.profile.created_at)}
                  {detail.profile.is_private ? " · privado" : ""}
                  {detail.profile.is_suspended ? " · suspenso" : ""}
                </p>
                {detail.profile.bio && <p>{detail.profile.bio}</p>}
                {detail.profile.fitness_goal && <p className="muted">Meta: {detail.profile.fitness_goal}</p>}
              </div>
              <div className="admin-table-actions">
                <button className="btn secondary small" onClick={() => onOpenProfile(detail.profile.id)}>Abrir perfil</button>
                <button className="btn secondary small" onClick={() => onEditUser(detail.profile)}>Editar</button>
                {detail.profile.id !== me.id && (
                  <button className="btn danger small" onClick={() => onDeleteUser(detail.profile)}>Excluir</button>
                )}
              </div>
            </div>

            <section className="card panel" aria-label="Permissões de publicação">
              <h3>Permissões de publicação</h3>
              <p className="muted small">
                Sem permissão, a pessoa publica no feed só como temporário (24 horas) e não publica no Movah Play.
                Quem ganha permissão é avisado por notificação. Fica registrado quem concedeu ou retirou.
              </p>
              {detail.profile.role === "admin" ? (
                <span className="badge official-badge">Admin · publica tudo</span>
              ) : (
                <div className="admin-permission-toggles">
                  <button
                    type="button"
                    className={`btn small ${detail.profile.can_publish_reels ? "" : "secondary"}`}
                    disabled={permissionBusy || busy}
                    aria-pressed={Boolean(detail.profile.can_publish_reels)}
                    onClick={() => void togglePublishPermission(detail.profile, "can_publish_reels")}
                  >
                    {detail.profile.can_publish_reels ? "✓ Movah Play liberado" : "Liberar Movah Play"}
                  </button>
                  <button
                    type="button"
                    className={`btn small ${detail.profile.can_publish_permanent ? "" : "secondary"}`}
                    disabled={permissionBusy || busy}
                    aria-pressed={Boolean(detail.profile.can_publish_permanent)}
                    onClick={() => void togglePublishPermission(detail.profile, "can_publish_permanent")}
                  >
                    {detail.profile.can_publish_permanent ? "✓ Post fixo liberado" : "Liberar post fixo"}
                  </button>
                </div>
              )}
            </section>

            {detailRow && (
              <section className="admin-kpi-grid compact" aria-label="Resumo comercial do cliente">
                <Kpi
                  label="Total Pix confirmado"
                  value={detailRow.confirmed_pix_cents === undefined ? "—" : formatMoney(detailRow.confirmed_pix_cents)}
                  hint={detailRow.confirmed_pix_count === undefined ? "Indisponível no momento" : `${detailRow.confirmed_pix_count} confirmação(ões)`}
                />
                <Kpi
                  label="Aguardando Pix"
                  value={detailRow.pending_pix_count === undefined ? "—" : formatMoney(detailRow.pending_pix_cents ?? 0)}
                  hint={detailRow.pending_pix_count === undefined ? "Indisponível no momento" : `${detailRow.pending_pix_count} solicitação(ões)`}
                />
                <Kpi label="Matrículas ativas" value={detailRow.active_enrollments_count ?? "—"} />
                <Kpi
                  label="Última atividade conhecida"
                  value={(detailRow.last_known_activity_at ?? detailRow.last_public_activity_at)
                    ? timeAgo(detailRow.last_known_activity_at ?? detailRow.last_public_activity_at ?? "")
                    : "Sem atividade"}
                  hint="Sem mensagens privadas nem evolução"
                />
              </section>
            )}

            <section className="admin-kpi-grid compact">
              <Kpi label="Seguidores" value={detail.counts.followers} hint={`Segue ${detail.counts.following}`} />
              <Kpi label="Posts / vídeos" value={`${detail.counts.posts} / ${detail.counts.reels}`} hint={`${detail.counts.stories} stories · ${detail.counts.comments} comentários`} />
              <Kpi
                label="Evolução pública"
                value={detail.counts.evolution_public_entries}
                hint="Registros privados não são contados nem exibidos"
              />
              <Kpi label="Matrículas" value={detail.counts.enrollments} hint={`${detail.counts.orders} pedidos · ${detail.counts.payments_pending} Pix pendentes`} />
              <Kpi label="Denúncias" value={detail.counts.reports_against} hint={`${detail.counts.reports_made} feitas por este usuário`} />
              <Kpi label="Ações admin recebidas" value={detail.counts.moderation_actions_received} />
            </section>

            <section className="card panel">
              <h3>Timeline do cliente</h3>
              <p className="muted small">
                Compras, matrículas, denúncias, ações administrativas e atividade
                pública recente. Mensagens privadas e evolução privada não entram.
              </p>
              <div className="admin-timeline">
                {detailTimeline.length === 0 && <p className="muted">Nenhum evento recente registrado.</p>}
                {detailTimeline.map((item) => (
                  <article key={item.id}>
                    <span className="admin-timeline-dot" aria-hidden="true" />
                    <div className="grow">
                      <strong>{item.title}</strong>
                      <div className="muted small">{item.detail}</div>
                    </div>
                    <time className="muted small" dateTime={item.at}>{timeAgo(item.at)}</time>
                  </article>
                ))}
              </div>
            </section>

            <section className="admin-detail-grid">
              <article className="card panel">
                <h3>Publicações recentes</h3>
                {detail.recent_posts.length === 0 && <p className="muted small">Nenhuma publicação.</p>}
                {detail.recent_posts.map((post) => (
                  <div className="admin-detail-row" key={post.id}>
                    <strong>{post.post_type === "reel" ? "Movah Play" : "Post"}{post.is_official ? " oficial" : ""}</strong>
                    <span>{post.caption || "Sem legenda"}</span>
                    <small>{post.likes_count} curtidas · {post.comments_count} comentários · {post.shares_count} compartilhamentos · {timeAgo(post.created_at)}</small>
                  </div>
                ))}
              </article>
              <article className="card panel">
                <h3>Stories e comentários recentes</h3>
                {detail.recent_stories.map((story) => (
                  <div className="admin-detail-row" key={story.id}>
                    <strong>Story {story.media_type}</strong>
                    <span>{story.caption || "Sem legenda"}</span>
                    <small>{timeAgo(story.created_at)} · expira {formatDate(story.expires_at)}</small>
                  </div>
                ))}
                {detail.recent_comments.map((comment) => (
                  <div className="admin-detail-row" key={comment.id}>
                    <strong>Comentário</strong>
                    <span>{comment.body}</span>
                    <small>{timeAgo(comment.created_at)}</small>
                  </div>
                ))}
                {detail.recent_stories.length === 0 && detail.recent_comments.length === 0 && (
                  <p className="muted small">Nenhum story ou comentário.</p>
                )}
              </article>
              <article className="card panel">
                <h3>Programas e Pix</h3>
                {detail.enrollments.map((item) => (
                  <div className="admin-detail-row" key={item.id}>
                    <strong>{item.program_title}</strong>
                    <span>{item.status} · {item.source}</span>
                    <small>Desde {formatDate(item.starts_at)}</small>
                  </div>
                ))}
                {detail.payments.map((item) => (
                  <div className="admin-detail-row" key={item.id}>
                    <strong>{item.request_code ?? "Pix"} · {formatMoney(item.amount_cents, item.currency)}</strong>
                    <span>{item.program_title ?? "Pedido da loja"} · {item.status}</span>
                    <small>{timeAgo(item.created_at)}{item.confirmed_at ? ` · confirmado ${timeAgo(item.confirmed_at)}` : ""}</small>
                  </div>
                ))}
                {detail.enrollments.length === 0 && detail.payments.length === 0 && (
                  <p className="muted small">Nenhuma matrícula ou solicitação Pix.</p>
                )}
              </article>
              <article className="card panel">
                <h3>Pedidos</h3>
                {detail.orders.length === 0 && <p className="muted small">Nenhum pedido da loja.</p>}
                {detail.orders.map((item) => (
                  <div className="admin-detail-row" key={item.id}>
                    <strong>{item.request_code ?? item.id.slice(0, 8)} · {formatMoney(item.total_cents, item.currency)}</strong>
                    <span>{item.status} · {item.fulfillment_status}</span>
                    <small>{timeAgo(item.created_at)}</small>
                  </div>
                ))}
              </article>
              <article className="card panel">
                <h3>Denúncias envolvendo</h3>
                {detail.reports_against.length === 0 && <p className="muted small">Nenhuma denúncia envolvendo este usuário ou conteúdo dele.</p>}
                {detail.reports_against.map((item) => (
                  <div className="admin-detail-row" key={item.id}>
                    <strong>{item.reason}</strong>
                    <span>{item.status} · por @{item.reporter_username ?? "usuario"}</span>
                    <small>{timeAgo(item.created_at)}</small>
                  </div>
                ))}
              </article>
              <article className="card panel">
                <h3>Ações administrativas</h3>
                {detail.admin_actions.length === 0 && <p className="muted small">Nenhuma ação administrativa registrada neste perfil.</p>}
                {detail.admin_actions.map((item) => (
                  <div className="admin-detail-row" key={item.id}>
                    <strong>{item.action}</strong>
                    <span>por @{item.actor_username ?? "admin removido"}</span>
                    <small>{timeAgo(item.created_at)}</small>
                  </div>
                ))}
              </article>
            </section>
          </div>
          </aside>
        </div>
      )}
    </section>
  );
}

interface ActivityResponse {
  total: number;
  events: AdminActivityEvent[];
}

const ACTIVITY_LABELS: Record<string, string> = {
  users: "Usuários",
  content: "Conteúdo",
  reports: "Denúncias",
  commerce: "Pedidos e Pix",
  enrollments: "Matrículas",
  admin: "Admin/moderação",
};

export function AdminActivityFeed({
  isAdmin,
  globalQuery,
  onOpenUser,
  onError,
  onNotice,
}: {
  isAdmin: boolean;
  globalQuery: string;
  onOpenUser: (userId: string) => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState(globalQuery);
  const [username, setUsername] = useState("");
  const [periodDays, setPeriodDays] = useState(30);
  const [page, setPage] = useState(0);
  const [events, setEvents] = useState<AdminActivityEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const pageSize = 40;
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [debouncedUsername, setDebouncedUsername] = useState(username);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setDebouncedUsername(username);
    }, 350);
    return () => clearTimeout(timer);
  }, [search, username]);

  // Sincroniza o filtro local com a busca global do topo do Admin.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setSearch(globalQuery); setPage(0); }, [globalQuery]);

  const resolveUserId = useCallback(async (): Promise<string | null> => {
    const clean = debouncedUsername.trim().replace(/^@/, "").toLowerCase();
    if (!clean) return null;
    const { data, error } = await getSupabase()
      .from("profiles")
      .select("id")
      .eq("username", clean)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error(`Usuário @${clean} não encontrado para filtrar o rastreio.`);
    return data.id as string;
  }, [debouncedUsername]);

  const fetchEvents = useCallback(async (limit: number, offset: number): Promise<ActivityResponse> => {
    const userId = await resolveUserId();
    const { data, error } = await getSupabase().rpc("admin_activity_feed", {
      p_category: category,
      p_search: debouncedSearch.trim(),
      p_user_id: userId,
      p_period_days: periodDays,
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw error;
    return data as ActivityResponse;
  }, [category, debouncedSearch, periodDays, resolveUserId]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetchEvents(pageSize, page * pageSize);
      setEvents(response.events);
      setTotal(response.total);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [fetchEvents, onError, page]);

  // Busca dados reais no Supabase ao montar/trocar filtros; setState ocorre após awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function exportCsv() {
    if (!isAdmin) {
      onError("Exportação CSV do rastreio é restrita ao admin.");
      return;
    }
    try {
      const response = await fetchEvents(1000, 0);
      downloadCsv(
        `movah-auditoria-${new Date().toISOString().slice(0, 10)}.csv`,
        ["data", "categoria", "tipo", "titulo", "descricao", "ator", "alvo_tipo", "alvo_id", "valor_centavos", "moeda"],
        response.events.map((event) => [
          event.created_at,
          event.category,
          event.event_type,
          event.title,
          event.description,
          event.actor_username,
          event.target_type,
          event.target_id,
          event.amount_cents,
          event.currency,
        ]),
      );
      onNotice(`CSV de auditoria exportado com ${response.events.length} eventos.`);
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  const categories = useMemo(
    () => isAdmin
      ? ["all", "users", "content", "reports", "commerce", "enrollments", "admin"]
      : ["all", "content", "reports", "admin"],
    [isAdmin],
  );
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  return (
    <section className="card panel admin-audit-panel">
      <div className="row admin-section-head">
        <div className="grow">
          <p className="muted">
            {total} evento(s) no filtro atual. Mensagens privadas e evolução privada
            não aparecem nesta linha do tempo.
          </p>
        </div>
        {isAdmin && (
          <button className="btn secondary small" onClick={() => void exportCsv()}>
            Exportar CSV
          </button>
        )}
      </div>

      <form
        className="admin-filter-grid"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          setPage(0);
          void load();
        }}
      >
        <label>
          Tipo
          <select value={category} onChange={(event) => { setCategory(event.target.value); setPage(0); }}>
            {categories.map((item) => (
              <option key={item} value={item}>
                {item === "all" ? "Tudo que posso ver" : ACTIVITY_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Usuário envolvido
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="@usuario"
          />
        </label>
        <label>
          Período
          <select value={periodDays} onChange={(event) => { setPeriodDays(Number(event.target.value)); setPage(0); }}>
            <option value={7}>7 dias</option>
            <option value={30}>30 dias</option>
            <option value={90}>90 dias</option>
            <option value={0}>Todo o histórico</option>
          </select>
        </label>
        <button className="btn secondary" disabled={loading}>Filtrar</button>
      </form>

      {loading ? (
        <Loading inline text="Carregando rastreio..." />
      ) : events.length === 0 ? (
        <Empty title="Nenhum evento encontrado"><p>Ajuste tipo, usuário, busca ou período.</p></Empty>
      ) : (
        <div className="admin-timeline">
          {events.map((event) => (
            <article className="admin-timeline-item" key={event.event_id}>
              <span className={`admin-timeline-dot category-${event.category}`} aria-hidden="true" />
              <div className="grow">
                <div className="row admin-timeline-title">
                  <strong className="grow">{event.title}</strong>
                  <span className="badge">{ACTIVITY_LABELS[event.category] ?? event.category}</span>
                  {event.amount_cents !== null && (
                    <span className="badge green">{formatMoney(event.amount_cents, event.currency ?? "BRL")}</span>
                  )}
                </div>
                <p>{event.description}</p>
                <p className="muted small">
                  {formatDate(event.created_at)} · {timeAgo(event.created_at)}
                  {event.actor_username && (
                    <>
                      {" · por "}
                      {event.actor_id ? (
                        <button type="button" className="admin-inline-link" onClick={() => onOpenUser(event.actor_id!)}>
                          @{event.actor_username}
                        </button>
                      ) : (
                        <>@{event.actor_username}</>
                      )}
                    </>
                  )}
                  {" · "}{event.target_type} {event.target_id.slice(0, 8)}
                </p>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="row admin-pagination">
        <button className="btn secondary small" disabled={page <= 0 || loading} onClick={() => setPage((value) => Math.max(0, value - 1))}>
          Anterior
        </button>
        <span className="muted small">Página {page + 1} de {pageCount}</span>
        <button
          className="btn secondary small"
          disabled={page + 1 >= pageCount || loading}
          onClick={() => setPage((value) => value + 1)}
        >
          Próxima
        </button>
      </div>
    </section>
  );
}
