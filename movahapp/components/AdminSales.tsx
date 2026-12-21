"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import VideoCoverPicker from "@/components/VideoCoverPicker";
import { Icon } from "@/components/icons";
import { Avatar, Empty, Loading } from "@/components/ui";
import { logAdminAction } from "@/lib/admin";
import { friendlyErrorMessage } from "@/lib/auth";
import { loadChallenges } from "@/lib/challenges";
import { optimizeMediaForUpload, withOptimizationNotice, type OptimizeResult } from "@/lib/mediaCompression";
import { formatDate, formatMoney, getSupabase, safeFileName, signedUrls, timeAgo } from "@/lib/supabase";
import type {
  AdCreative,
  AdPlacement,
  Coupon,
  LeadStage,
  Profile,
  SalesLead,
  SalesSourceType,
} from "@/lib/types";

function errorMessage(err: unknown): string {
  console.error("[Movah]", err);
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

const STAGES: Array<{ id: LeadStage; label: string }> = [
  { id: "new", label: "Novo lead" },
  { id: "interested", label: "Interessado" },
  { id: "talking", label: "Conversando" },
  { id: "coupon_sent", label: "Cupom enviado" },
  { id: "bought", label: "Comprou" },
  { id: "lost", label: "Perdeu" },
];
const SOURCE_LABEL: Record<SalesSourceType, string> = {
  challenge: "Desafio",
  program: "Programa",
  product: "Produto",
};
const PLACEMENT_LABEL: Record<AdPlacement, string> = {
  feed: "Feed",
  stories: "Stories",
  global: "Global (todo mundo)",
};

interface DestinationOption {
  type: SalesSourceType;
  id: string;
  title: string;
}

async function loadDestinations(): Promise<DestinationOption[]> {
  const supabase = getSupabase();
  const [challenges, programs, products] = await Promise.all([
    loadChallenges().catch(() => []),
    supabase.from("training_programs").select("id,title,status").order("created_at", { ascending: false }),
    supabase.from("products").select("id,name,status").order("created_at", { ascending: false }),
  ]);
  return [
    ...challenges.map((row) => ({ type: "challenge" as const, id: row.id, title: `Desafio: ${row.title}` })),
    ...(((programs.data ?? []) as Array<{ id: string; title: string }>).map((row) => ({
      type: "program" as const, id: row.id, title: `Programa: ${row.title}`,
    }))),
    ...(((products.data ?? []) as Array<{ id: string; name: string }>).map((row) => ({
      type: "product" as const, id: row.id, title: `Produto: ${row.name}`,
    }))),
  ];
}

export function AdminAdsAndLeads({
  me,
  globalQuery,
  onNotice,
  onError,
}: {
  me: Profile;
  globalQuery: string;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  return (
    <div className="list">
      <AdminCreatives me={me} globalQuery={globalQuery} onNotice={onNotice} onError={onError} />
      <AdminAutoFollow onNotice={onNotice} onError={onError} />
      <AdminLeads globalQuery={globalQuery} onNotice={onNotice} onError={onError} />
      <AdminCoupons onNotice={onNotice} onError={onError} />
    </div>
  );
}

function AdminCreatives({
  me,
  globalQuery,
  onNotice,
  onError,
}: {
  me: Profile;
  globalQuery: string;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [creatives, setCreatives] = useState<AdCreative[]>([]);
  const [destinations, setDestinations] = useState<DestinationOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<AdCreative | null>(null);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [videoCover, setVideoCover] = useState<File | null>(null);
  const [form, setForm] = useState({
    title: "", body: "", destination: "", cta_label: "Quero participar",
    placements: ["feed"] as AdPlacement[], starts_at: "", ends_at: "",
    max_impressions_per_day: "3", is_active: true,
  });

  const load = useCallback(async () => {
    try {
      const supabase = getSupabase();
      const [creativeResult, destinationRows] = await Promise.all([
        supabase.from("ad_creatives").select("*").order("created_at", { ascending: false }),
        loadDestinations(),
      ]);
      if (creativeResult.error) throw creativeResult.error;
      const rows = (creativeResult.data ?? []) as AdCreative[];
      const urls = await signedUrls("program-media", [
        ...rows.map((row) => row.media_path),
        ...rows.map((row) => row.cover_path),
      ]);
      setCreatives(rows.map((row) => ({
        ...row,
        media_url: row.media_path ? urls.get(row.media_path) ?? null : null,
        cover_url: row.cover_path ? urls.get(row.cover_path) ?? null : null,
        destination_title: destinationRows.find(
          (option) => option.type === row.destination_type && option.id === row.destination_id,
        )?.title ?? null,
      })));
      setDestinations(destinationRows);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  function startEdit(creative?: AdCreative) {
    setEditing(creative ?? null);
    setMediaFile(null);
    setVideoCover(null);
    setForm(creative ? {
      title: creative.title,
      body: creative.body,
      destination: `${creative.destination_type}:${creative.destination_id}`,
      cta_label: creative.cta_label,
      placements: creative.placements,
      starts_at: creative.starts_at ? creative.starts_at.slice(0, 16) : "",
      ends_at: creative.ends_at ? creative.ends_at.slice(0, 16) : "",
      max_impressions_per_day: String(creative.max_impressions_per_day),
      is_active: creative.is_active,
    } : {
      title: "", body: "", destination: "", cta_label: "Quero participar",
      placements: ["feed"], starts_at: "", ends_at: "",
      max_impressions_per_day: "3", is_active: true,
    });
  }

  function togglePlacement(placement: AdPlacement) {
    setForm((current) => ({
      ...current,
      placements: current.placements.includes(placement)
        ? current.placements.filter((row) => row !== placement)
        : [...current.placements, placement],
    }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const [destinationType, destinationId] = form.destination.split(":");
    if (!destinationType || !destinationId) {
      onError("Escolha para onde o anúncio leva (desafio, programa ou produto).");
      return;
    }
    if (!form.placements.length) {
      onError("Escolha pelo menos um lugar onde o anúncio aparece.");
      return;
    }
    setBusy(true);
    const supabase = getSupabase();
    try {
      const payload = {
        title: form.title.trim(),
        body: form.body,
        destination_type: destinationType as SalesSourceType,
        destination_id: destinationId,
        cta_label: form.cta_label.trim() || "Quero participar",
        placements: form.placements,
        starts_at: form.starts_at ? new Date(form.starts_at).toISOString() : null,
        ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null,
        max_impressions_per_day: Math.min(20, Math.max(1, Number(form.max_impressions_per_day) || 3)),
        is_active: form.is_active,
        updated_at: new Date().toISOString(),
      };
      let creativeId = editing?.id;
      if (editing) {
        const { error } = await supabase.from("ad_creatives").update(payload).eq("id", editing.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("ad_creatives")
          .insert({ ...payload, created_by: me.id }).select("id").single();
        if (error) throw error;
        creativeId = data.id;
      }
      const results: OptimizeResult[] = [];
      if (mediaFile && creativeId) {
        const result = await optimizeMediaForUpload(mediaFile);
        results.push(result);
        const path = `ads/${creativeId}/${safeFileName(result.file.name)}`;
        const { error: uploadError } = await supabase.storage
          .from("program-media").upload(path, result.file, { contentType: result.file.type });
        if (uploadError) throw uploadError;
        const update: Record<string, string> = {
          media_path: path,
          media_type: result.file.type.startsWith("video/") ? "video" : "image",
        };
        if (videoCover) {
          const coverResult = await optimizeMediaForUpload(videoCover);
          results.push(coverResult);
          const coverPath = `ads/${creativeId}/capa-${safeFileName(coverResult.file.name)}`;
          const { error: coverError } = await supabase.storage
            .from("program-media").upload(coverPath, coverResult.file, { contentType: coverResult.file.type });
          if (coverError) throw coverError;
          update.cover_path = coverPath;
        }
        const { error } = await supabase.from("ad_creatives").update(update).eq("id", creativeId);
        if (error) throw error;
      }
      if (creativeId) {
        await logAdminAction(me.id, editing ? "update_ad_creative" : "create_ad_creative",
          "ad_creative", creativeId, { title: payload.title, placements: payload.placements });
      }
      onNotice(withOptimizationNotice(
        editing ? "Anúncio atualizado." : "Anúncio criado e já aparecendo para todo mundo nos lugares escolhidos.",
        results,
      ));
      startEdit(undefined);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(creative: AdCreative) {
    const { error } = await getSupabase().from("ad_creatives")
      .update({ is_active: !creative.is_active, updated_at: new Date().toISOString() })
      .eq("id", creative.id);
    if (error) { onError(errorMessage(error)); return; }
    onNotice(creative.is_active ? "Anúncio desligado." : "Anúncio ligado.");
    await load();
  }

  async function remove(creative: AdCreative) {
    if (!window.confirm(`Excluir o anúncio "${creative.title}"?`)) return;
    const { error } = await getSupabase().from("ad_creatives").delete().eq("id", creative.id);
    if (error) { onError(errorMessage(error)); return; }
    await logAdminAction(me.id, "delete_ad_creative", "ad_creative", creative.id, { title: creative.title });
    onNotice("Anúncio excluído.");
    await load();
  }

  const query = globalQuery.trim().toLowerCase();
  const visible = creatives.filter((row) =>
    !query || [row.title, row.body, row.destination_title]
      .some((value) => value?.toLowerCase().includes(query)),
  );

  return (
    <section className="card panel">
      <h2>Anúncios internos da Movah</h2>
      <p className="muted small">
        Criativo oficial que aparece pra todo mundo, mesmo quem não segue o perfil da Movah.
        Sempre identificado como oficial/patrocinado, com limite de vezes por dia pra mesma
        pessoa. Quem clicar ou abrir a página vira lead no CRM abaixo.
      </p>
      <form className="form" onSubmit={save}>
        <label>Título do anúncio
          <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Ex.: Desafio 21 dias — vagas abertas" />
        </label>
        <label>Texto
          <textarea rows={3} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })}
            placeholder="Chamada curta e honesta, sem promessa de resultado." />
        </label>
        <div className="form-row">
          <label>Leva para
            <select required value={form.destination}
              onChange={(e) => setForm({ ...form, destination: e.target.value })}>
              <option value="">Escolha o desafio, programa ou produto</option>
              {destinations.map((option) => (
                <option key={`${option.type}:${option.id}`} value={`${option.type}:${option.id}`}>
                  {option.title}
                </option>
              ))}
            </select>
          </label>
          <label>Texto do botão
            <input value={form.cta_label} onChange={(e) => setForm({ ...form, cta_label: e.target.value })} />
          </label>
        </div>
        <fieldset className="ad-placements">
          <legend>Onde aparece</legend>
          {(Object.keys(PLACEMENT_LABEL) as AdPlacement[]).map((placement) => (
            <label key={placement} className="check-label">
              <input
                type="checkbox"
                checked={form.placements.includes(placement)}
                onChange={() => togglePlacement(placement)}
              />
              {PLACEMENT_LABEL[placement]}
            </label>
          ))}
        </fieldset>
        <div className="form-row">
          <label>Começa em (vazio = agora)
            <input type="datetime-local" value={form.starts_at}
              onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
          </label>
          <label>Termina em (vazio = sem fim)
            <input type="datetime-local" value={form.ends_at}
              onChange={(e) => setForm({ ...form, ends_at: e.target.value })} />
          </label>
          <label>Vezes por dia pra mesma pessoa
            <input type="number" min={1} max={20} value={form.max_impressions_per_day}
              onChange={(e) => setForm({ ...form, max_impressions_per_day: e.target.value })} />
          </label>
        </div>
        <label>Foto ou vídeo do criativo
          <input type="file" accept="image/*,video/*"
            onChange={(e) => { setMediaFile(e.target.files?.[0] ?? null); setVideoCover(null); }} />
        </label>
        {mediaFile?.type.startsWith("video/") && (
          <VideoCoverPicker file={mediaFile} cover={videoCover} disabled={busy}
            onChange={setVideoCover} onError={onError} />
        )}
        <label className="check-label">
          <input type="checkbox" checked={form.is_active}
            onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
          Anúncio ligado
        </label>
        <div className="row">
          <button className="btn" disabled={busy}>
            {busy ? "Salvando..." : editing ? "Salvar anúncio" : "Criar anúncio"}
          </button>
          {editing && (
            <button type="button" className="btn secondary" onClick={() => startEdit(undefined)}>
              Cancelar edição
            </button>
          )}
        </div>
      </form>

      {loading ? <Loading inline /> : visible.length === 0 ? (
        <Empty title="Nenhum anúncio ainda">
          <p>Crie o primeiro criativo acima: escolha o desafio, onde aparece e ligue.</p>
        </Empty>
      ) : (
        <div className="list" style={{ marginTop: 16 }}>
          {visible.map((creative) => (
            <article className="card list-item" key={creative.id}>
              <div className="grow">
                <strong>{creative.title}</strong>
                <div className="muted small">
                  {creative.is_active ? "Ligado" : "Desligado"} ·{" "}
                  {creative.placements.map((placement) => PLACEMENT_LABEL[placement]).join(", ")}
                  {creative.destination_title ? ` · ${creative.destination_title}` : ""}
                  {creative.ends_at ? ` · até ${formatDate(creative.ends_at)}` : ""}
                </div>
              </div>
              <button type="button" className="btn secondary small" onClick={() => void toggleActive(creative)}>
                {creative.is_active ? "Desligar" : "Ligar"}
              </button>
              <button type="button" className="btn secondary small" onClick={() => startEdit(creative)}>Editar</button>
              <button type="button" className="btn danger small" onClick={() => void remove(creative)}>Excluir</button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function AdminAutoFollow({
  onNotice,
  onError,
}: {
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [current, setCurrent] = useState<{ username: string; display_name: string } | null>(null);
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await getSupabase().rpc("admin_get_auto_follow_profile");
    if (!error) setCurrent((data as { username: string; display_name: string } | null) ?? null);
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("admin_set_auto_follow_profile", {
        target_username: username.trim() || null,
      });
      if (error) throw error;
      const profile = data as { username: string; display_name: string } | null;
      setCurrent(profile);
      setUsername("");
      onNotice(profile
        ? `Pronto: todo novo cadastro já começa seguindo @${profile.username}, e o perfil segue de volta.`
        : "Seguir automático desligado.");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card panel">
      <h2>Perfil oficial que todo cadastro segue</h2>
      <p className="muted small">
        {current
          ? <>Hoje: <strong>@{current.username}</strong> ({current.display_name}). Todo novo cadastro já entra seguindo esse perfil, e ele segue a pessoa de volta. Quem quiser pode deixar de seguir depois.</>
          : "Nenhum perfil escolhido ainda. Escolha o perfil oficial da Movah para todo novo cadastro já começar seguindo, com o perfil seguindo de volta."}
      </p>
      <form className="form" onSubmit={save}>
        <label>@usuário do perfil oficial (vazio desliga)
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="@movah533" />
        </label>
        <button className="btn secondary" disabled={busy}>{busy ? "Salvando..." : "Salvar perfil oficial"}</button>
      </form>
    </section>
  );
}

export function AdminLeads({
  globalQuery,
  onNotice,
  onError,
}: {
  globalQuery: string;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [leads, setLeads] = useState<SalesLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [stageFilter, setStageFilter] = useState<LeadStage | "all">("all");

  const load = useCallback(async () => {
    try {
      const { data, error } = await getSupabase().rpc("admin_list_leads", { p_limit: 300 });
      if (error) throw error;
      const rows = (data ?? []) as SalesLead[];
      const urls = await signedUrls("avatars", rows.map((row) => row.user.avatar_path));
      setLeads(rows.map((row) => ({
        ...row,
        user: {
          ...row.user,
          avatar_url: row.user.avatar_path ? urls.get(row.user.avatar_path) ?? null : null,
        },
      })));
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const query = globalQuery.trim().toLowerCase();
  const visible = leads.filter((lead) =>
    (stageFilter === "all" || lead.stage === stageFilter)
    && (!query || [lead.user.username, lead.user.display_name, lead.source_title, lead.creative_title]
      .some((value) => value?.toLowerCase().includes(query))),
  );

  return (
    <section className="card panel">
      <h2>Leads do CRM</h2>
      <p className="muted small">
        Quem clicou num anúncio ou abriu a página de um desafio, programa ou produto e
        ainda não comprou. Do card você chama no chat da Movah, manda aviso e gera cupom.
        Comprou, o card fecha como vendido sozinho.
      </p>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button type="button" className={`btn small ${stageFilter === "all" ? "" : "secondary"}`}
          onClick={() => setStageFilter("all")}>
          Todos ({leads.length})
        </button>
        {STAGES.map((stage) => (
          <button key={stage.id} type="button"
            className={`btn small ${stageFilter === stage.id ? "" : "secondary"}`}
            onClick={() => setStageFilter(stage.id)}>
            {stage.label} ({leads.filter((lead) => lead.stage === stage.id).length})
          </button>
        ))}
      </div>
      {loading ? <Loading inline /> : visible.length === 0 ? (
        <Empty title="Nenhum lead aqui ainda">
          <p>Quando alguém clicar num anúncio ou abrir a página de um desafio, o card aparece aqui.</p>
        </Empty>
      ) : (
        <div className="list" style={{ marginTop: 16 }}>
          {visible.map((lead) => (
            <LeadCard key={lead.id} lead={lead} onChanged={() => void load()}
              onNotice={onNotice} onError={onError} />
          ))}
        </div>
      )}
    </section>
  );
}

function LeadCard({
  lead,
  onChanged,
  onNotice,
  onError,
}: {
  lead: SalesLead;
  onChanged: () => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [coupon, setCoupon] = useState({ type: "percent", value: "20", days: "7" });
  const [showActions, setShowActions] = useState(false);
  const router = useRouter();

  async function changeStage(stage: LeadStage) {
    const { error } = await getSupabase().rpc("admin_update_lead", {
      target_lead_id: lead.id, stage_input: stage, notes_input: null,
    });
    if (error) { onError(errorMessage(error)); return; }
    onChanged();
  }

  async function openChat() {
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("get_or_create_direct_conversation", {
        other_user_id: lead.user_id,
      });
      if (error) throw error;
      await getSupabase().rpc("admin_update_lead", {
        target_lead_id: lead.id,
        stage_input: lead.stage === "new" || lead.stage === "interested" ? "talking" : null,
        notes_input: null,
      });
      router.push(`/?conversa=${String(data)}`);
    } catch (err) {
      onError(errorMessage(err));
      setBusy(false);
    }
  }

  async function notify() {
    if (!message.trim()) {
      onError("Escreva o aviso primeiro.");
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("admin_notify_lead", {
        target_lead_id: lead.id, message_input: message.trim(),
      });
      if (error) throw error;
      const result = data as { sent: boolean; reason?: string };
      if (result.sent) {
        onNotice(`Aviso enviado para @${lead.user.username}.`);
        setMessage("");
      } else {
        onError("Esta pessoa desligou as ofertas da Movah, então o aviso comercial não foi enviado. Você ainda pode chamar no chat.");
      }
      onChanged();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function createCoupon() {
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("admin_create_coupon", {
        discount_type_input: coupon.type,
        discount_value_input: coupon.type === "percent"
          ? Number(coupon.value)
          : Math.round(Number(coupon.value.replace(",", ".")) * 100),
        target_type_input: "any",
        target_id_input: null,
        target_user_id: null,
        lead_id_input: lead.id,
        valid_days_input: Number(coupon.days) || 7,
        code_input: null,
      });
      if (error) throw error;
      const result = data as { coupon: Coupon; notified: boolean };
      onNotice(
        `Cupom ${result.coupon.code} criado para @${lead.user.username}` +
        (result.notified
          ? " e enviado por notificação."
          : ". A notificação não foi enviada (ofertas desligadas ou aviso recente) — mande o código no chat."),
      );
      onChanged();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card lead-card">
      <div className="row" style={{ alignItems: "flex-start" }}>
        <Avatar profile={lead.user as Profile} size={44} />
        <div className="grow">
          <strong>{lead.user.display_name || `@${lead.user.username}`}</strong>
          <div className="muted small">
            @{lead.user.username} · {SOURCE_LABEL[lead.source_type]}: {lead.source_title ?? "—"}
          </div>
          <div className="muted small">
            {lead.creative_title ? `Veio do anúncio "${lead.creative_title}" · ` : ""}
            {lead.click_count} {lead.click_count === 1 ? "interesse" : "interesses"} · último {timeAgo(lead.last_seen_at)}
            {!lead.offers_enabled ? " · ofertas desligadas" : ""}
          </div>
        </div>
        <span className="badge">{STAGES.find((stage) => stage.id === lead.stage)?.label}</span>
      </div>
      <div className="row" style={{ flexWrap: "wrap", marginTop: 10 }}>
        <button type="button" className="btn small" disabled={busy} onClick={() => void openChat()}>
          <Icon name="message" size={18} />Chamar no chat
        </button>
        <button type="button" className="btn secondary small" onClick={() => setShowActions((value) => !value)}>
          {showActions ? "Fechar ações" : "Aviso e cupom"}
        </button>
        <label className="lead-stage-select">
          Etapa
          <select value={lead.stage} onChange={(e) => void changeStage(e.target.value as LeadStage)}>
            {STAGES.map((stage) => (
              <option key={stage.id} value={stage.id}>{stage.label}</option>
            ))}
          </select>
        </label>
      </div>
      {showActions && (
        <div className="list" style={{ marginTop: 12 }}>
          <label>Mandar aviso pra pessoa
            <textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder={`Ex.: Oi! Vi que você se interessou por ${lead.source_title ?? "nosso desafio"}. Quer que eu te explique como funciona?`} />
          </label>
          <button type="button" className="btn secondary small" disabled={busy} onClick={() => void notify()}>
            <Icon name="bell" size={18} />Enviar aviso
          </button>
          <div className="form-row">
            <label>Cupom
              <select value={coupon.type} onChange={(e) => setCoupon({ ...coupon, type: e.target.value })}>
                <option value="percent">Porcentagem (%)</option>
                <option value="fixed">Valor (R$)</option>
              </select>
            </label>
            <label>Desconto
              <input type="number" min={1} value={coupon.value}
                onChange={(e) => setCoupon({ ...coupon, value: e.target.value })} />
            </label>
            <label>Válido por (dias)
              <input type="number" min={1} value={coupon.days}
                onChange={(e) => setCoupon({ ...coupon, days: e.target.value })} />
            </label>
          </div>
          <button type="button" className="btn small" disabled={busy} onClick={() => void createCoupon()}>
            Gerar e enviar cupom
          </button>
          <p className="muted small" style={{ margin: 0 }}>
            Cupom de uso único desta pessoa, válido para {lead.source_title ?? "esta compra"}.
            Ela digita o código na hora de entrar/comprar e o Pix já sai com o desconto.
          </p>
        </div>
      )}
    </article>
  );
}

function AdminCoupons({
  onNotice,
  onError,
}: {
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [destinations, setDestinations] = useState<DestinationOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    type: "percent", value: "10", destination: "any", days: "30", code: "",
  });

  const load = useCallback(async () => {
    try {
      const [{ data, error }, destinationRows] = await Promise.all([
        getSupabase().rpc("admin_list_coupons", { p_limit: 100 }),
        loadDestinations(),
      ]);
      if (error) throw error;
      setCoupons((data ?? []) as Coupon[]);
      setDestinations(destinationRows);
    } catch (err) {
      onError(errorMessage(err));
    }
  }, [onError]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const [targetType, targetId] = form.destination === "any"
        ? ["any", null]
        : form.destination.split(":");
      const { data, error } = await getSupabase().rpc("admin_create_coupon", {
        discount_type_input: form.type,
        discount_value_input: form.type === "percent"
          ? Number(form.value)
          : Math.round(Number(form.value.replace(",", ".")) * 100),
        target_type_input: targetType,
        target_id_input: targetId,
        target_user_id: null,
        lead_id_input: null,
        valid_days_input: Number(form.days) || 30,
        code_input: form.code.trim() || null,
      });
      if (error) throw error;
      const result = data as { coupon: Coupon };
      onNotice(`Cupom ${result.coupon.code} criado. Cada pessoa pode usar uma vez.`);
      setForm({ ...form, code: "" });
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(coupon: Coupon) {
    const { error } = await getSupabase().from("coupons")
      .update({ is_active: !coupon.is_active }).eq("id", coupon.id);
    if (error) { onError(errorMessage(error)); return; }
    onNotice(coupon.is_active ? "Cupom desativado." : "Cupom ativado.");
    await load();
  }

  return (
    <section className="card panel">
      <h2>Cupons de desconto</h2>
      <p className="muted small">
        Cupom geral pra divulgar (cada pessoa usa uma vez) ou cupom pessoal gerado no card
        do lead. O desconto entra no valor do Pix automaticamente.
      </p>
      <form className="form" onSubmit={create}>
        <div className="form-row">
          <label>Tipo
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="percent">Porcentagem (%)</option>
              <option value="fixed">Valor (R$)</option>
            </select>
          </label>
          <label>Desconto
            <input type="number" min={1} value={form.value}
              onChange={(e) => setForm({ ...form, value: e.target.value })} />
          </label>
          <label>Válido por (dias)
            <input type="number" min={1} value={form.days}
              onChange={(e) => setForm({ ...form, days: e.target.value })} />
          </label>
        </div>
        <div className="form-row">
          <label>Vale para
            <select value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })}>
              <option value="any">Qualquer compra</option>
              {destinations.map((option) => (
                <option key={`${option.type}:${option.id}`} value={`${option.type}:${option.id}`}>
                  {option.title}
                </option>
              ))}
            </select>
          </label>
          <label>Código (vazio = gerar automático)
            <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              placeholder="Ex.: BEMVINDO10" />
          </label>
        </div>
        <button className="btn secondary" disabled={busy}>{busy ? "Criando..." : "Criar cupom"}</button>
      </form>
      {coupons.length > 0 && (
        <div className="list" style={{ marginTop: 16 }}>
          {coupons.map((coupon) => (
            <div className="list-item" key={coupon.id}>
              <div className="grow">
                <strong>{coupon.code}</strong>
                <div className="muted small">
                  {coupon.discount_type === "percent"
                    ? `${coupon.discount_value}% de desconto`
                    : `${formatMoney(coupon.discount_value)} de desconto`}
                  {" · "}{coupon.target_title ?? "Qualquer compra"}
                  {coupon.username ? ` · só para @${coupon.username}` : ""}
                  {coupon.expires_at ? ` · até ${formatDate(coupon.expires_at)}` : ""}
                  {" · "}{coupon.redemptions ?? 0} uso(s)
                  {coupon.is_active ? "" : " · desativado"}
                </div>
              </div>
              <button type="button" className="btn secondary small" onClick={() => void toggle(coupon)}>
                {coupon.is_active ? "Desativar" : "Ativar"}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
