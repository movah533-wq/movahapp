"use client";

import { DragEvent, useEffect, useMemo, useState } from "react";
import { Empty } from "@/components/ui";
import { effectivePaymentStatus, purchaseStatusLabel } from "@/lib/commerce";
import { formatDate, formatMoney, timeAgo } from "@/lib/supabase";
import type {
  FulfillmentStatus,
  Order,
  Payment,
  PlatformSettings,
  ReportRow,
} from "@/lib/types";

/**
 * Kanban desktop do Admin.
 *
 * O arrastar-e-soltar nunca grava status por conta própria: cada queda de
 * card chama a mesma ação real dos botões (RPC de confirmação/cancelamento
 * do Pix manual, RPC de operação logística ou update auditado de denúncia).
 * Se a transição é inválida ou o admin cancela a confirmação, nenhum dado
 * muda e o card permanece na coluna de origem após o reload.
 */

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
      // Filtro persistente é conveniência; sem storage, segue só na tela.
    }
  }, [key, value]);
  return [value, setValue];
}

function useSessionBoolean(key: string, initial: boolean): [boolean, (value: boolean) => void] {
  const [value, setValue] = useSessionState<"1" | "0">(key, initial ? "1" : "0");
  return [value === "1", (next) => setValue(next ? "1" : "0")];
}

/* ------------------------------------------------------------------ */
/* Kanban comercial / funil de vendas                                  */
/* ------------------------------------------------------------------ */

export type SalesColumnId =
  | "waiting"
  | "paid"
  | "preparing"
  | "shipped"
  | "delivered"
  | "access"
  | "closed";

const SALES_COLUMNS: Array<{ id: SalesColumnId; label: string; hint: string }> = [
  { id: "waiting", label: "Aguardando Pix", hint: "Conversa no WhatsApp Business" },
  { id: "paid", label: "Pix confirmado", hint: "Pedido pago, operação não iniciada" },
  { id: "preparing", label: "Preparando", hint: "Separação do pedido da loja" },
  { id: "shipped", label: "Enviado", hint: "A caminho do cliente" },
  { id: "delivered", label: "Entregue", hint: "Pedido concluído" },
  { id: "access", label: "Acesso liberado", hint: "Programa confirmado e liberado" },
  { id: "closed", label: "Cancelado / expirado", hint: "Encerrado sem confirmação ou operação cancelada" },
];

interface SalesCard {
  payment: Payment;
  order: Order | null;
  kind: "program" | "shop";
  column: SalesColumnId;
  title: string;
  code: string;
  buyerLabel: string;
  expiresAt: string | null;
  overdue: boolean;
  waitingLong: boolean;
}

function salesColumnFor(payment: Payment, order: Order | null): SalesColumnId {
  // Vencida aparece expirada de verdade, mesmo antes da limpeza do banco.
  const status = effectivePaymentStatus(payment);
  if (status === "pending") return "waiting";
  if (["cancelled", "expired", "rejected", "refunded", "charged_back"].includes(status)) {
    return "closed";
  }
  // approved
  if (payment.program_id || payment.challenge_id || payment.professional_service_id) return "access";
  if (!order) return "paid";
  if (order.fulfillment_status === "cancelled" || order.status === "cancelled" || order.status === "refunded") {
    return "closed";
  }
  if (order.fulfillment_status === "delivered" || order.status === "delivered") return "delivered";
  if (order.fulfillment_status === "shipped" || order.status === "shipped") return "shipped";
  if (order.fulfillment_status === "preparing" || order.status === "processing") return "preparing";
  return "paid";
}

function deadlineLabel(expiresAt: string | null): string {
  if (!expiresAt) return "Sem prazo registrado";
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return `Prazo vencido ${timeAgo(expiresAt)}`;
  const hours = Math.floor(diffMs / 3_600_000);
  const minutes = Math.floor((diffMs % 3_600_000) / 60_000);
  if (hours >= 1) return `Expira em ${hours}h${minutes ? ` ${minutes}min` : ""} · ${formatDate(expiresAt)}`;
  return `Expira em ${Math.max(1, minutes)}min · ${formatDate(expiresAt)}`;
}

export function AdminSalesKanban({
  orders,
  payments,
  settings,
  globalQuery,
  busy,
  onConfirm,
  onCancel,
  onRefund,
  onOpenOrder,
  onMoveFulfillment,
  onError,
}: {
  orders: Order[];
  payments: Payment[];
  settings: PlatformSettings | null;
  globalQuery: string;
  busy: boolean;
  onConfirm: (payment: Payment) => Promise<void>;
  onCancel: (payment: Payment) => Promise<void>;
  onRefund: (payment: Payment) => Promise<void>;
  onOpenOrder: (order: Order) => void;
  onMoveFulfillment: (order: Order, status: FulfillmentStatus) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [search, setSearch] = useSessionState<string>("movah-admin-crm-search", "");
  const [kind, setKind] = useSessionState<"all" | "program" | "shop">("movah-admin-crm-kind", "all");
  const [period, setPeriod] = useSessionState<"7" | "30" | "90" | "0">("movah-admin-crm-period", "0");
  const [onlyOverdue, setOnlyOverdue] = useSessionBoolean("movah-admin-crm-overdue", false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropColumn, setDropColumn] = useState<SalesColumnId | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [movingId, setMovingId] = useState<string | null>(null);

  const cards = useMemo<SalesCard[]>(() => {
    const orderById = new Map(orders.map((order) => [order.id, order]));
    return payments
      .filter((payment) => payment.provider === "manual_whatsapp")
      .map((payment) => {
        const order = payment.order_id ? orderById.get(payment.order_id) ?? null : null;
        const cardKind: SalesCard["kind"] = payment.program_id || payment.challenge_id || payment.professional_service_id ? "program" : "shop";
        const expiresAt = payment.pix_expires_at ?? order?.expires_at ?? null;
        const column = salesColumnFor(payment, order);
        return {
          payment,
          order,
          kind: cardKind,
          column,
          title: payment.challenge ? `Desafio: ${payment.challenge.title}`
            : payment.professional_service_id
              ? `Serviço: ${payment.professional_service_title ?? ""} de @${payment.professional_username ?? ""}`
              : payment.program?.title
            ?? (order?.items?.length
              ? order.items.map((item) => `${item.quantity}× ${item.product_name}${item.variant_name ? ` (${item.variant_name})` : ""}`).join(", ")
              : "Pedido da loja"),
          code: payment.request_code ?? order?.request_code ?? payment.id.slice(0, 8),
          buyerLabel: payment.buyer ? `@${payment.buyer.username}` : "Comprador (conta excluída)",
          expiresAt,
          overdue: column === "waiting" && !payment.buyer_paid_reported_at && Boolean(expiresAt) && new Date(expiresAt!).getTime() <= now,
          waitingLong: column === "waiting" && now - new Date(payment.created_at).getTime() > 24 * 3_600_000,
        };
      })
      .sort((a, b) => {
        if (a.column === "waiting" && b.column === "waiting") {
          // Quem avisou "já paguei" primeiro, para conferir na conta.
          const reportedDiff = Number(Boolean(b.payment.buyer_paid_reported_at))
            - Number(Boolean(a.payment.buyer_paid_reported_at));
          if (reportedDiff !== 0) return reportedDiff;
          return new Date(a.payment.created_at).getTime() - new Date(b.payment.created_at).getTime();
        }
        return new Date(b.payment.created_at).getTime() - new Date(a.payment.created_at).getTime();
      });
  }, [now, orders, payments]);

  const visibleCards = useMemo(() => {
    const global = globalQuery.trim().toLowerCase().replace(/^@/, "");
    const local = search.trim().toLowerCase().replace(/^@/, "");
    const periodDays = Number(period);
    const cutoff = periodDays > 0 ? now - periodDays * 86_400_000 : 0;
    return cards.filter((card) => {
      if (kind !== "all" && card.kind !== kind) return false;
      if (onlyOverdue && !card.overdue && !card.waitingLong) return false;
      if (cutoff && new Date(card.payment.created_at).getTime() < cutoff) return false;
      const haystack = [
        card.code,
        card.buyerLabel,
        card.payment.buyer?.display_name,
        card.title,
        card.kind === "program" ? "programa treino" : "loja produto",
      ].join(" ").toLowerCase();
      if (global && !haystack.includes(global)) return false;
      if (local && !haystack.includes(local)) return false;
      return true;
    });
  }, [cards, globalQuery, kind, now, onlyOverdue, period, search]);

  async function moveCard(card: SalesCard, target: SalesColumnId) {
    if (busy || movingId) return;
    if (target === card.column) return;
    const invalid = (message: string) => onError(`${card.code}: ${message} O card continua em “${SALES_COLUMNS.find((c) => c.id === card.column)?.label}”.`);

    setMovingId(card.payment.id);
    try {
      if (card.column === "waiting") {
        if (target === "access" && card.kind === "program") {
          await onConfirm(card.payment);
          return;
        }
        if (target === "paid" && card.kind === "shop") {
          await onConfirm(card.payment);
          return;
        }
        if (target === "closed") {
          await onCancel(card.payment);
          return;
        }
        if (target === "paid" && card.kind === "program") {
          invalid("programa confirmado vai para “Acesso liberado”, não para a operação da loja.");
          return;
        }
        if (target === "access" && card.kind === "shop") {
          invalid("pedido da loja confirmado vai para “Pix confirmado”, não para “Acesso liberado”.");
          return;
        }
        invalid("antes de preparar/enviar/entregar, confirme o Pix conferindo o dinheiro na conta.");
        return;
      }

      if (card.kind === "program") {
        invalid("acesso de programa já liberado/encerrado não muda pelo Kanban; reembolso e revogação não são feitos arrastando card.");
        return;
      }
      if (!card.order) {
        invalid("pedido ligado não foi encontrado nos registros carregados.");
        return;
      }
      if (card.column === "delivered" || card.column === "closed") {
        invalid("pedido entregue/cancelado não volta para outra etapa pelo Kanban.");
        return;
      }
      const fulfillmentByColumn: Partial<Record<SalesColumnId, FulfillmentStatus>> = {
        paid: "not_started",
        preparing: "preparing",
        shipped: "shipped",
        delivered: "delivered",
        closed: "cancelled",
      };
      const next = fulfillmentByColumn[target];
      if (!next) {
        invalid("esta etapa não se aplica a pedido da loja.");
        return;
      }
      await onMoveFulfillment(card.order, next);
    } finally {
      setMovingId(null);
      setDraggingId(null);
      setDropColumn(null);
    }
  }

  function onDragStart(event: DragEvent<HTMLElement>, card: SalesCard) {
    setDraggingId(card.payment.id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", card.payment.id);
  }

  function onDrop(event: DragEvent<HTMLElement>, column: SalesColumnId) {
    event.preventDefault();
    const id = event.dataTransfer.getData("text/plain") || draggingId;
    const card = cards.find((item) => item.payment.id === id);
    setDropColumn(null);
    setDraggingId(null);
    if (card) void moveCard(card, column);
  }

  const waiting = visibleCards.filter((card) => card.column === "waiting");
  const reportedPaid = waiting.filter((card) => card.payment.buyer_paid_reported_at);
  const confirmed = visibleCards.filter((card) => ["paid", "preparing", "shipped", "delivered", "access"].includes(card.column));

  return (
    <section className="card panel admin-crm-panel" aria-label="CRM e funil comercial">
      <div className="row admin-section-head">
        <div className="grow">
          <span className="badge official-badge">CRM comercial</span>
          <p className="muted">
            Arraste no computador ou use “Mover para” no celular. Arrastar para
            confirmado <strong>nunca confirma sozinho</strong>: a confirmação
            explícita de que você conferiu o Pix na conta continua obrigatória.
          </p>
        </div>
        <div className="admin-crm-summary" aria-label="Resumo do funil filtrado">
          <span><strong>{visibleCards.length}</strong> cards</span>
          <span><strong>{waiting.length}</strong> aguardando</span>
          {reportedPaid.length > 0 && (
            <span><strong>{reportedPaid.length}</strong> avisou que já pagou</span>
          )}
          <span><strong>{confirmed.length}</strong> confirmados</span>
          <span>
            <strong>{formatMoney(confirmed.reduce((sum, card) => sum + card.payment.amount_cents, 0))}</strong> confirmado
          </span>
        </div>
      </div>

      <form className="admin-filter-grid admin-crm-filters" onSubmit={(event) => event.preventDefault()}>
        <label>
          Buscar no funil
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cliente, @usuário, código ou item"
          />
        </label>
        <label>
          Tipo
          <select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
            <option value="all">Programas e loja</option>
            <option value="program">Só programas</option>
            <option value="shop">Só loja</option>
          </select>
        </label>
        <label>
          Período da solicitação
          <select value={period} onChange={(event) => setPeriod(event.target.value as typeof period)}>
            <option value="0">Todo o carregado</option>
            <option value="7">7 dias</option>
            <option value="30">30 dias</option>
            <option value="90">90 dias</option>
          </select>
        </label>
        <label className="checkbox admin-crm-check">
          <input
            type="checkbox"
            checked={onlyOverdue}
            onChange={(event) => setOnlyOverdue(event.target.checked)}
          />
          Só atrasados / +24h
        </label>
        <button
          type="button"
          className="btn secondary"
          onClick={() => { setSearch(""); setKind("all"); setPeriod("0"); setOnlyOverdue(false); }}
        >
          Limpar filtros
        </button>
      </form>

      <p className="muted small">
        Canal: WhatsApp Business{settings?.sales_whatsapp_display_name ? ` · ${settings.sales_whatsapp_display_name}` : ""}.
        {" "}Mostrando os registros Pix manual carregados no Admin (até 300 mais recentes);
        totais das colunas valem para o filtro atual.
      </p>

      {visibleCards.length === 0 ? (
        <Empty title="Nenhum card neste filtro">
          <p>Ajuste busca, tipo ou período. Solicitações reais de programa e loja aparecem aqui.</p>
        </Empty>
      ) : (
        <div className="admin-kanban" role="list" aria-label="Colunas do funil de vendas">
          {SALES_COLUMNS.map((column) => {
            const columnCards = visibleCards.filter((card) => card.column === column.id);
            const total = columnCards.reduce((sum, card) => sum + card.payment.amount_cents, 0);
            return (
              <section
                key={column.id}
                className={`admin-kanban-column column-${column.id}${dropColumn === column.id ? " drop-target" : ""}`}
                aria-label={`${column.label}: ${columnCards.length} cards`}
                onDragOver={(event) => { event.preventDefault(); setDropColumn(column.id); }}
                onDragLeave={() => setDropColumn((current) => (current === column.id ? null : current))}
                onDrop={(event) => onDrop(event, column.id)}
              >
                <header>
                  <div className="grow">
                    <h3>{column.label}</h3>
                    <small>{column.hint}</small>
                  </div>
                  <span className="admin-kanban-count">{columnCards.length}</span>
                </header>
                <div className="admin-kanban-total">{formatMoney(total)}</div>
                <div className="admin-kanban-cards">
                  {columnCards.length === 0 && <p className="admin-kanban-empty">Nenhum card aqui.</p>}
                  {columnCards.map((card) => (
                    <article
                      key={card.payment.id}
                      className={`admin-kanban-card${draggingId === card.payment.id ? " dragging" : ""}${card.overdue ? " overdue" : card.waitingLong ? " waiting-long" : ""}${card.column === "waiting" && card.payment.buyer_paid_reported_at ? " reported-paid" : ""}`}
                      draggable={!busy && !movingId}
                      onDragStart={(event) => onDragStart(event, card)}
                      onDragEnd={() => { setDraggingId(null); setDropColumn(null); }}
                      aria-label={`${card.code}, ${card.title}, ${formatMoney(card.payment.amount_cents, card.payment.currency)}`}
                    >
                      <div className="row admin-kanban-card-top">
                        <strong className="purchase-code">{card.code}</strong>
                        <span className="badge">{card.kind === "program" ? "Programa" : "Loja"}</span>
                      </div>
                      {card.column === "waiting" && card.payment.buyer_paid_reported_at && (
                        <div className="admin-kanban-alert reported">
                          💸 Comprador avisou que já pagou — conferir na conta antes de confirmar.
                        </div>
                      )}
                      <strong className="admin-kanban-title">{card.title}</strong>
                      <div className="muted small">
                        {card.buyerLabel}
                        {card.payment.buyer?.display_name ? ` · ${card.payment.buyer.display_name}` : ""}
                      </div>
                      <div className="admin-kanban-value">
                        {formatMoney(card.payment.amount_cents, card.payment.currency)}
                      </div>
                      <div className="muted small">
                        Criado {timeAgo(card.payment.created_at)} · {formatDate(card.payment.created_at)}
                      </div>
                      {card.column === "waiting" && (
                        <div className={card.overdue ? "admin-kanban-alert danger" : card.waitingLong ? "admin-kanban-alert" : "muted small"}>
                          {card.payment.buyer_paid_reported_at
                            ? "Aguardando conferência do Pix — não expira."
                            : <>{card.overdue ? "⚠ " : card.waitingLong ? "Aguardando há mais de 24h · " : ""}{deadlineLabel(card.expiresAt)}</>}
                        </div>
                      )}
                      {card.order && (card.order.shipping_mode ?? "to_arrange") === "to_arrange" && card.column === "waiting" && (
                        <div className="muted small">
                          {card.order.shipping_agreed_at
                            ? `Frete combinado ${formatMoney(card.order.shipping_cents, card.order.currency)} · total final`
                            : "Valor sem frete — registrar o frete combinado antes de confirmar"}
                        </div>
                      )}
                      {card.payment.confirmed_at && (
                        <div className="muted small">Confirmado {timeAgo(card.payment.confirmed_at)}</div>
                      )}
                      {card.payment.cancellation_reason && (
                        <div className="muted small">{card.payment.cancellation_reason}</div>
                      )}
                      <div className="muted small">WhatsApp Business · {purchaseStatusLabel(card.payment)}</div>

                      <div className="admin-kanban-actions">
                        {card.order && (
                          <button type="button" className="btn secondary small" disabled={busy} onClick={() => onOpenOrder(card.order!)}>
                            Detalhes
                          </button>
                        )}
                        {card.column === "waiting" && (
                          <>
                            <button type="button" className="btn small" disabled={busy || Boolean(movingId)} onClick={() => void moveCard(card, card.kind === "program" ? "access" : "paid")}>
                              Conferi o Pix, confirmar
                            </button>
                            <button type="button" className="btn danger small" disabled={busy || Boolean(movingId)} onClick={() => void moveCard(card, "closed")}>
                              Cancelar
                            </button>
                          </>
                        )}
                        {card.payment.status === "approved" && (
                          <button
                            type="button"
                            className="btn danger small"
                            disabled={busy || Boolean(movingId)}
                            draggable={false}
                            onClick={() => void onRefund(card.payment)}
                          >
                            Reembolsar / revogar
                          </button>
                        )}
                        <label className="admin-kanban-move">
                          <span>Mover para</span>
                          <select
                            aria-label={`Mover ${card.code} para outra etapa`}
                            value={card.column}
                            disabled={busy || Boolean(movingId)}
                            onChange={(event) => void moveCard(card, event.target.value as SalesColumnId)}
                          >
                            {SALES_COLUMNS.map((target) => (
                              <option key={target.id} value={target.id}>{target.label}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      {movingId === card.payment.id && <div className="muted small">Atualizando etapa...</div>}
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Kanban de moderação / denúncias                                     */
/* ------------------------------------------------------------------ */

const REPORT_COLUMNS: Array<{ id: ReportRow["status"]; label: string; hint: string }> = [
  { id: "open", label: "Aberta", hint: "Ainda sem análise" },
  { id: "reviewing", label: "Em análise", hint: "Moderação avaliando" },
  { id: "resolved", label: "Resolvida", hint: "Providência tomada" },
  { id: "dismissed", label: "Descartada", hint: "Sem providência" },
];

const REPORT_TARGET_LABELS: Record<string, string> = {
  post: "Publicação",
  comment: "Comentário",
  story: "Story",
  message: "Mensagem",
  profile: "Perfil",
  program: "Programa",
  product: "Produto",
};

export function AdminReportsKanban({
  reports,
  globalQuery,
  busy,
  onUpdate,
  onDeleteContent,
  onOpenProfile,
  onOpenContent,
}: {
  reports: ReportRow[];
  globalQuery: string;
  busy: boolean;
  onUpdate: (report: ReportRow, status: ReportRow["status"]) => Promise<void>;
  onDeleteContent: (report: ReportRow) => Promise<void>;
  onOpenProfile: (id: string) => void;
  onOpenContent: () => void;
}) {
  const [search, setSearch] = useSessionState<string>("movah-admin-reports-search", "");
  const [targetType, setTargetType] = useSessionState<string>("movah-admin-reports-target", "all");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropColumn, setDropColumn] = useState<ReportRow["status"] | null>(null);

  const visibleReports = useMemo(() => {
    const global = globalQuery.trim().toLowerCase().replace(/^@/, "");
    const local = search.trim().toLowerCase().replace(/^@/, "");
    return reports.filter((report) => {
      if (targetType !== "all" && report.target_type !== targetType) return false;
      const haystack = [
        report.id, report.reason, report.details, report.target_type, report.target_id,
        report.status, report.reporter?.username, report.reporter?.display_name,
      ].join(" ").toLowerCase();
      if (global && !haystack.includes(global)) return false;
      if (local && !haystack.includes(local)) return false;
      return true;
    });
  }, [globalQuery, reports, search, targetType]);

  const targetTypes = useMemo(
    () => [...new Set(reports.map((report) => report.target_type))].sort(),
    [reports],
  );

  async function moveReport(report: ReportRow, status: ReportRow["status"]) {
    if (busy || status === report.status) return;
    await onUpdate(report, status);
  }

  return (
    <section className="card panel admin-crm-panel" aria-label="Kanban de denúncias">
      <div className="row admin-section-head">
        <div className="grow">
          <span className="badge official-badge">Moderação</span>
          <h2>Denúncias em Kanban</h2>
          <p className="muted">
            Arraste no computador ou use “Mover para” no celular. Toda mudança
            usa a mesma ação auditada da lista de denúncias.
          </p>
        </div>
        <div className="admin-crm-summary">
          <span><strong>{visibleReports.length}</strong> no filtro</span>
          <span><strong>{visibleReports.filter((r) => r.status === "open").length}</strong> abertas</span>
          <span><strong>{visibleReports.filter((r) => r.status === "reviewing").length}</strong> em análise</span>
        </div>
      </div>

      <form className="admin-filter-grid admin-crm-filters reports" onSubmit={(event) => event.preventDefault()}>
        <label>
          Buscar denúncia
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Motivo, @usuário ou alvo" />
        </label>
        <label>
          Tipo de alvo
          <select value={targetType} onChange={(event) => setTargetType(event.target.value)}>
            <option value="all">Todos</option>
            {targetTypes.map((type) => (
              <option key={type} value={type}>{REPORT_TARGET_LABELS[type] ?? type}</option>
            ))}
          </select>
        </label>
        <button type="button" className="btn secondary" onClick={() => { setSearch(""); setTargetType("all"); }}>
          Limpar filtros
        </button>
      </form>

      {visibleReports.length === 0 ? (
        <Empty title="Nenhuma denúncia neste filtro">
          <p>Denúncias dos usuários aparecem aqui. Limpe a busca para ver todas as carregadas.</p>
        </Empty>
      ) : (
        <div className="admin-kanban reports" role="list" aria-label="Colunas de denúncias">
          {REPORT_COLUMNS.map((column) => {
            const columnReports = visibleReports.filter((report) => report.status === column.id);
            return (
              <section
                key={column.id}
                className={`admin-kanban-column column-report-${column.id}${dropColumn === column.id ? " drop-target" : ""}`}
                aria-label={`${column.label}: ${columnReports.length} denúncias`}
                onDragOver={(event) => { event.preventDefault(); setDropColumn(column.id); }}
                onDragLeave={() => setDropColumn((current) => (current === column.id ? null : current))}
                onDrop={(event) => {
                  event.preventDefault();
                  const id = event.dataTransfer.getData("text/plain") || draggingId;
                  const report = reports.find((item) => item.id === id);
                  setDropColumn(null);
                  setDraggingId(null);
                  if (report) void moveReport(report, column.id);
                }}
              >
                <header>
                  <div className="grow">
                    <h3>{column.label}</h3>
                    <small>{column.hint}</small>
                  </div>
                  <span className="admin-kanban-count">{columnReports.length}</span>
                </header>
                <div className="admin-kanban-cards">
                  {columnReports.length === 0 && <p className="admin-kanban-empty">Nenhuma denúncia aqui.</p>}
                  {columnReports.map((report) => (
                    <article
                      key={report.id}
                      className={`admin-kanban-card${draggingId === report.id ? " dragging" : ""}`}
                      draggable={!busy}
                      onDragStart={(event) => {
                        setDraggingId(report.id);
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", report.id);
                      }}
                      onDragEnd={() => { setDraggingId(null); setDropColumn(null); }}
                    >
                      <div className="row admin-kanban-card-top">
                        <span className="badge">{REPORT_TARGET_LABELS[report.target_type] ?? report.target_type}</span>
                        <span className="muted small">{timeAgo(report.created_at)}</span>
                      </div>
                      <strong className="admin-kanban-title">{report.reason}</strong>
                      {report.details && <p className="muted small admin-kanban-details">{report.details}</p>}
                      <div className="muted small">
                        por @{report.reporter?.username ?? "usuario"} · alvo {report.target_id.slice(0, 8)}
                      </div>
                      <div className="admin-kanban-actions">
                        {["post", "comment", "story", "message"].includes(report.target_type) && (
                          <button type="button" className="btn danger small" disabled={busy} onClick={() => void onDeleteContent(report)}>
                            Excluir conteúdo
                          </button>
                        )}
                        {report.target_type === "profile" && (
                          <button type="button" className="btn secondary small" onClick={() => onOpenProfile(report.target_id)}>
                            Ver perfil
                          </button>
                        )}
                        {["post", "comment", "story"].includes(report.target_type) && (
                          <button type="button" className="btn secondary small" onClick={onOpenContent}>
                            Abrir em Conteúdo
                          </button>
                        )}
                        <label className="admin-kanban-move">
                          <span>Mover para</span>
                          <select
                            aria-label="Mover denúncia para outra etapa"
                            value={report.status}
                            disabled={busy}
                            onChange={(event) => void moveReport(report, event.target.value as ReportRow["status"])}
                          >
                            {REPORT_COLUMNS.map((target) => (
                              <option key={target.id} value={target.id}>{target.label}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
