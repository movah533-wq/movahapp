"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Accordion } from "@/components/Accordion";
import { Icon } from "@/components/icons";
import { Avatar, Empty, Loading, Modal } from "@/components/ui";
import { friendlyErrorMessage } from "@/lib/auth";
import {
  commissionLabel,
  loadAdminProfessionals,
  professionalStatusLabel,
  reviewProfessional,
  serviceModeLabel,
  setProfessionalCommission,
  setProfessionalCommissionOverride,
} from "@/lib/professionals";
import { formatDate, formatMoney } from "@/lib/supabase";
import type {
  AdminProfessionalRow,
  AdminProfessionalsData,
  CommissionType,
  Profile,
} from "@/lib/types";

/**
 * Admin → Profissionais (só dono): aprovar/recusar/suspender
 * páginas, configurar a comissão da Movah (% ou valor, geral
 * ou por profissional) e ver a comissão de cada venda.
 * Moderador não entra aqui.
 */

function errorMessage(err: unknown): string {
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

function parsePercent(raw: string): number | null {
  const value = Number(raw.trim().replace(",", "."));
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  return Math.round(value * 100) / 100;
}

function parseReaisToCents(raw: string): number | null {
  const text = raw.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (!text) return 0;
  if (!/^[0-9.,]+$/.test(text)) return null;
  const normalized = text.includes(",")
    ? text.replaceAll(".", "").replace(",", ".")
    : text;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

export default function AdminProfessionals({
  globalQuery,
  onNotice,
  onError,
  onOpenProfile,
}: {
  globalQuery: string;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onOpenProfile: (id: string) => void;
}) {
  const [data, setData] = useState<AdminProfessionalsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState<{
    row: AdminProfessionalRow;
    decision: "approved" | "rejected" | "suspended";
  } | null>(null);
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected" | "suspended">("all");

  const load = useCallback(async () => {
    try {
      setData(await loadAdminProfessionals());
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (loading) return <Loading inline text="Carregando profissionais..." />;
  if (!data) {
    return (
      <Empty title="Não foi possível carregar">
        <p>Tente abrir esta seção de novo daqui a pouco.</p>
      </Empty>
    );
  }

  const term = globalQuery.trim().toLowerCase().replace(/^@/, "");
  const professionals = data.professionals.filter((row) => {
    if (filter !== "all" && row.status !== filter) return false;
    if (!term) return true;
    return `${row.username} ${row.display_name} ${row.specialty}`
      .toLowerCase()
      .includes(term);
  });
  const pendingCount = data.professionals.filter((row) => row.status === "pending").length;
  const confirmedCommissions = data.commissions.filter((row) => row.status === "confirmed");
  const commissionTotal = confirmedCommissions.reduce((sum, row) => sum + row.commission_cents, 0);
  const revenueTotal = confirmedCommissions.reduce((sum, row) => sum + row.amount_cents, 0);

  return (
    <div className="list">
      <section className="card panel list">
        <div className="row" style={{ flexWrap: "wrap" }}>
          <h2 className="grow" style={{ margin: 0 }}>
            <Icon name="briefcase" size={20} /> Profissionais
          </h2>
          {pendingCount > 0 && (
            <span className="badge green">
              {pendingCount} aguardando análise
            </span>
          )}
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Personal, nutricionista e outras especialidades pedem a página no app;
          você aprova, recusa ou suspende aqui. Só aprovado mostra selo e serviços.
          A venda cai em Pedidos e Pix como as outras: confirme só depois de
          conferir o Pix na conta.
        </p>
        <div className="row" style={{ flexWrap: "wrap" }}>
          {([
            ["all", "Todos"],
            ["pending", "Aguardando análise"],
            ["approved", "Aprovados"],
            ["rejected", "Não aprovados"],
            ["suspended", "Suspensos"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`btn small ${filter === value ? "" : "secondary"}`}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <CommissionSettingsCard
        data={data}
        busy={busy}
        setBusy={setBusy}
        onSaved={async (message) => {
          onNotice(message);
          await load();
        }}
        onError={onError}
      />

      {professionals.length === 0 ? (
        <Empty title="Nenhum profissional aqui">
          <p>
            Quando alguém solicitar a página de profissional no app
            (menu lateral → Ser profissional, ou aba Profissional do próprio perfil),
            a solicitação aparece aqui pra você aprovar.
          </p>
        </Empty>
      ) : professionals.map((row) => (
        <article className="card panel list" key={row.user_id}>
          <div className="row" style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
            {row.photo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="professional-photo small" src={row.photo_url} alt="" />
            ) : (
              <Avatar
                profile={{
                  id: row.user_id,
                  username: row.username,
                  display_name: row.display_name,
                  avatar_path: row.avatar_path,
                  avatar_external_url: row.avatar_external_url,
                  avatar_url: row.avatar_url,
                } as Profile}
                size={56}
                linkToProfile={false}
              />
            )}
            <div className="grow">
              <strong>{row.display_name}</strong>{" "}
              <span className="muted">@{row.username}</span>
              <div className="row" style={{ flexWrap: "wrap", marginTop: ".35rem" }}>
                <span className={`badge ${row.status === "approved" ? "green" : ""}`}>
                  {row.specialty} · {professionalStatusLabel(row.status)}
                  {row.status === "approved" && !row.is_active ? " · pausado" : ""}
                </span>
                <span className="badge">{serviceModeLabel(row.service_mode)}</span>
                {row.location_text && <span className="badge">{row.location_text}</span>}
                {row.is_private && <span className="badge">Perfil privado</span>}
                {row.is_suspended && <span className="badge">Conta suspensa</span>}
              </div>
              <div className="muted small" style={{ marginTop: ".35rem" }}>
                Solicitou em {formatDate(row.requested_at)}
                {row.reviewed_at
                  ? ` · revisado em ${formatDate(row.reviewed_at)} por @${row.reviewed_by_username ?? "admin"}`
                  : ""}
                {row.registration_label
                  ? ` · registro informado: ${row.registration_label}`
                  : " · sem registro informado"}
              </div>
            </div>
          </div>

          {row.professional_bio && <p className="muted" style={{ margin: 0 }}>{row.professional_bio}</p>}
          {row.review_note && (
            <p className="muted small" style={{ margin: 0 }}>
              Motivo registrado: <strong>{row.review_note}</strong>
            </p>
          )}

          <div className="row" style={{ flexWrap: "wrap" }}>
            <span className="badge">{row.services.length} serviços</span>
            <span className="badge">{row.sales_pending_count} aguardando Pix</span>
            <span className="badge green">
              {row.sales_confirmed_count} vendas confirmadas · {formatMoney(row.sales_revenue_cents)}
            </span>
            <span className="badge green">
              Comissão confirmada: {formatMoney(row.commission_confirmed_cents)}
            </span>
            <span className="badge">
              Comissão: {row.commission_override
                ? `${commissionLabel(
                    row.commission_override.commission_type,
                    Number(row.commission_override.commission_percent),
                    row.commission_override.commission_fixed_cents,
                  )} (própria)`
                : data.settings
                  ? `${commissionLabel(
                      data.settings.commission_type,
                      Number(data.settings.commission_percent),
                      data.settings.commission_fixed_cents,
                    )} (geral)`
                  : "geral"}
            </span>
          </div>

          {row.services.length > 0 && (
            <Accordion title={`Serviços de @${row.username}`}>
              <div className="list">
                {row.services.map((service) => (
                  <div className="list-item" key={service.id}>
                    <div className="grow">
                      <strong>{service.title}</strong>
                      <div className="muted small">
                        {serviceModeLabel(service.service_mode)}
                        {service.duration_text ? ` · ${service.duration_text}` : ""}
                        {service.is_active ? "" : " · pausado"}
                      </div>
                      {service.description && (
                        <div className="muted small">{service.description}</div>
                      )}
                    </div>
                    <strong>{formatMoney(service.price_cents, service.currency)}</strong>
                  </div>
                ))}
              </div>
            </Accordion>
          )}

          <div className="row" style={{ flexWrap: "wrap" }}>
            {row.status !== "approved" && (
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => setReviewing({ row, decision: "approved" })}
              >
                <Icon name="check" size={17} />Aprovar
              </button>
            )}
            {row.status === "pending" && (
              <button
                type="button"
                className="btn danger small"
                disabled={busy}
                onClick={() => setReviewing({ row, decision: "rejected" })}
              >
                Recusar
              </button>
            )}
            {row.status === "approved" && (
              <button
                type="button"
                className="btn danger small"
                disabled={busy}
                onClick={() => setReviewing({ row, decision: "suspended" })}
              >
                Suspender página
              </button>
            )}
            <button
              type="button"
              className="btn secondary small"
              disabled={busy}
              onClick={() => onOpenProfile(row.user_id)}
            >
              Ver perfil
            </button>
          </div>

          <OverrideCommissionEditor
            row={row}
            busy={busy}
            setBusy={setBusy}
            onSaved={async (message) => {
              onNotice(message);
              await load();
            }}
            onError={onError}
          />
        </article>
      ))}

      <section className="card panel list">
        <h2 style={{ margin: 0 }}>Comissão por venda</h2>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <span className="badge green">
            Vendas confirmadas: {formatMoney(revenueTotal)}
          </span>
          <span className="badge green">
            Comissão da Movah confirmada: {formatMoney(commissionTotal)}
          </span>
          <span className="badge">
            {data.commissions.filter((row) => row.status === "pending").length} aguardando Pix
          </span>
        </div>
        {data.commissions.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Nenhuma venda de serviço ainda. Quando alguém contratar um profissional
            aprovado, a solicitação e a comissão aparecem aqui e em Pedidos e Pix.
          </p>
        ) : (
          <div className="list">
            {data.commissions.map((row) => (
              <div className="list-item" key={row.id}>
                <div className="grow">
                  <strong>{row.service_title}</strong>
                  <div className="muted small">
                    @{row.professional_username} · comprador @{row.buyer_username ?? "—"}
                    {row.request_code ? ` · ${row.request_code}` : ""}
                    {" · "}{formatDate(row.created_at)}
                  </div>
                  <div className="muted small">
                    Comissão {commissionLabel(
                      row.commission_type,
                      Number(row.commission_percent),
                      row.commission_fixed_cents,
                    )} · {{
                      pending: "aguardando Pix",
                      confirmed: "confirmada",
                      reversed: "revertida (reembolso)",
                      cancelled: "cancelada/expirada",
                    }[row.status]}
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <strong>{formatMoney(row.amount_cents)}</strong>
                  <div className="muted small">
                    comissão {formatMoney(row.commission_cents)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        <Accordion title="Como a comissão é calculada">
          <p>
            A comissão fica congelada no momento em que a pessoa contrata: mudar a
            configuração depois não muda solicitação já criada. Ela só conta como
            confirmada quando você confirma o Pix em Pedidos e Pix; se reembolsar,
            a comissão é revertida aqui. O valor que o comprador paga é o preço do
            serviço — a comissão é a parte da Movah nesse valor, combinada com o
            profissional.
          </p>
        </Accordion>
      </section>

      {reviewing && (
        <ReviewModal
          row={reviewing.row}
          decision={reviewing.decision}
          busy={busy}
          setBusy={setBusy}
          onClose={() => setReviewing(null)}
          onSaved={async (message) => {
            setReviewing(null);
            onNotice(message);
            await load();
          }}
          onError={onError}
        />
      )}
    </div>
  );
}

function CommissionSettingsCard({
  data,
  busy,
  setBusy,
  onSaved,
  onError,
}: {
  data: AdminProfessionalsData;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onSaved: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const settings = data.settings;
  const [type, setType] = useState<CommissionType>(settings?.commission_type ?? "percent");
  const [percent, setPercent] = useState(
    settings ? String(Number(settings.commission_percent)).replace(".", ",") : "0",
  );
  const [fixed, setFixed] = useState(
    settings ? (settings.commission_fixed_cents / 100).toFixed(2).replace(".", ",") : "0,00",
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    const percentValue = parsePercent(percent);
    const fixedCents = parseReaisToCents(fixed);
    if (percentValue === null || fixedCents === null) {
      onError("Confira a comissão: porcentagem entre 0 e 100 ou valor como 15,00.");
      return;
    }
    setBusy(true);
    try {
      await setProfessionalCommission(type, percentValue, fixedCents);
      await onSaved(
        `Comissão geral salva: ${commissionLabel(type, percentValue, fixedCents)}. Vale pras próximas contratações.`,
      );
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card panel list">
      <h2 style={{ margin: 0 }}>Comissão da Movah</h2>
      <p className="muted small" style={{ margin: 0 }}>
        Quanto fica pra Movah em cada venda de serviço confirmada.
        {settings && Number(settings.commission_percent) === 0 && settings.commission_fixed_cents === 0
          ? " Hoje está em zero: defina o valor antes de aprovar profissionais."
          : ""}
        {" "}Você também pode definir uma comissão própria pra um profissional específico, no card dele.
      </p>
      <form className="form" onSubmit={submit}>
        <div className="form-row">
          <label>
            Tipo de comissão
            <select value={type} onChange={(e) => setType(e.target.value as CommissionType)}>
              <option value="percent">Porcentagem da venda (%)</option>
              <option value="fixed">Valor fixo por venda (R$)</option>
            </select>
          </label>
          {type === "percent" ? (
            <label>
              Porcentagem
              <input
                inputMode="decimal"
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
                placeholder="10"
              />
              <span className="muted small">Ex.: 10 = 10% de cada venda confirmada.</span>
            </label>
          ) : (
            <label>
              Valor por venda (R$)
              <input
                inputMode="decimal"
                value={fixed}
                onChange={(e) => setFixed(e.target.value)}
                placeholder="15,00"
              />
              <span className="muted small">Nunca passa do valor da venda.</span>
            </label>
          )}
        </div>
        <div className="row">
          <button type="submit" className="btn small" disabled={busy}>
            {busy ? "Salvando..." : "Salvar comissão geral"}
          </button>
        </div>
      </form>
    </section>
  );
}

function OverrideCommissionEditor({
  row,
  busy,
  setBusy,
  onSaved,
  onError,
}: {
  row: AdminProfessionalRow;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onSaved: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const override = row.commission_override;
  const [type, setType] = useState<CommissionType>(override?.commission_type ?? "percent");
  const [percent, setPercent] = useState(
    override ? String(Number(override.commission_percent)).replace(".", ",") : "10",
  );
  const [fixed, setFixed] = useState(
    override ? (override.commission_fixed_cents / 100).toFixed(2).replace(".", ",") : "15,00",
  );

  async function save(clear: boolean) {
    const percentValue = parsePercent(percent);
    const fixedCents = parseReaisToCents(fixed);
    if (!clear && (percentValue === null || fixedCents === null)) {
      onError("Confira a comissão própria: porcentagem entre 0 e 100 ou valor como 15,00.");
      return;
    }
    setBusy(true);
    try {
      await setProfessionalCommissionOverride(
        row.user_id,
        type,
        percentValue ?? 0,
        fixedCents ?? 0,
        clear,
      );
      await onSaved(clear
        ? `@${row.username} voltou pra comissão geral.`
        : `Comissão própria de @${row.username} salva: ${commissionLabel(type, percentValue ?? 0, fixedCents ?? 0)}.`);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Accordion title={`Comissão própria de @${row.username} (opcional)`}>
      <div className="form">
        <div className="form-row">
          <label>
            Tipo
            <select value={type} onChange={(e) => setType(e.target.value as CommissionType)}>
              <option value="percent">Porcentagem (%)</option>
              <option value="fixed">Valor fixo (R$)</option>
            </select>
          </label>
          {type === "percent" ? (
            <label>
              Porcentagem
              <input inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} />
            </label>
          ) : (
            <label>
              Valor por venda (R$)
              <input inputMode="decimal" value={fixed} onChange={(e) => setFixed(e.target.value)} />
            </label>
          )}
        </div>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button type="button" className="btn secondary small" disabled={busy} onClick={() => void save(false)}>
            Salvar comissão própria
          </button>
          {override && (
            <button type="button" className="btn secondary small" disabled={busy} onClick={() => void save(true)}>
              Voltar pra comissão geral
            </button>
          )}
        </div>
      </div>
    </Accordion>
  );
}

function ReviewModal({
  row,
  decision,
  busy,
  setBusy,
  onClose,
  onSaved,
  onError,
}: {
  row: AdminProfessionalRow;
  decision: "approved" | "rejected" | "suspended";
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [note, setNote] = useState("");
  const [specialty, setSpecialty] = useState(row.specialty);
  const title = decision === "approved"
    ? `Aprovar @${row.username} como profissional?`
    : decision === "rejected"
      ? `Recusar @${row.username}?`
      : `Suspender a página de @${row.username}?`;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (decision !== "approved" && note.trim().length < 3) {
      onError("Escreva o motivo: a pessoa recebe esse texto na notificação.");
      return;
    }
    setBusy(true);
    try {
      await reviewProfessional(
        row.user_id,
        decision,
        note.trim(),
        decision === "approved" && specialty.trim() !== row.specialty
          ? specialty.trim()
          : null,
      );
      await onSaved(
        decision === "approved"
          ? `@${row.username} aprovado como ${specialty.trim()}. Selo no ar e pessoa notificada.`
          : decision === "rejected"
            ? `Solicitação de @${row.username} recusada e pessoa notificada com o motivo.`
            : `Página de @${row.username} suspensa e pessoa notificada com o motivo.`,
      );
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <p className="muted" style={{ margin: 0 }}>
          {row.display_name} · {row.specialty}
          {row.registration_label ? ` · registro informado: ${row.registration_label}` : " · sem registro informado"}
          {" · "}{serviceModeLabel(row.service_mode)}
          {row.location_text ? ` · ${row.location_text}` : ""}
        </p>
        {row.professional_bio && <p style={{ margin: 0 }}>{row.professional_bio}</p>}
        {decision === "approved" && (
          <>
            <label>
              Especialidade que aparece no selo
              <input
                required
                maxLength={80}
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
              />
              <span className="muted small">Você pode ajustar o texto antes de aprovar.</span>
            </label>
            <p className="muted small" style={{ margin: 0 }}>
              Ao aprovar, o selo aparece no perfil e a pessoa já pode cadastrar
              serviços com preço. Confira se a especialidade e o registro informado
              fazem sentido antes de liberar.
            </p>
          </>
        )}
        <label>
          {decision === "approved" ? "Observação interna (opcional)" : "Motivo (a pessoa recebe este texto)"}
          <textarea
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={decision === "approved" ? "" : "Ex.: falta informar o registro do conselho."}
          />
        </label>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button type="submit" className={`btn ${decision === "approved" ? "" : "danger"}`} disabled={busy}>
            {busy
              ? "Salvando..."
              : decision === "approved"
                ? "Aprovar e liberar selo"
                : decision === "rejected"
                  ? "Recusar e notificar"
                  : "Suspender e notificar"}
          </button>
          <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>
            Voltar
          </button>
        </div>
      </form>
    </Modal>
  );
}
