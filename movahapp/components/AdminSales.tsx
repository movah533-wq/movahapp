"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import VideoCoverPicker from "@/components/VideoCoverPicker";
import { FramedFileInput } from "@/components/MediaEditor";
import AdminMoreActions from "@/components/AdminMoreActions";
import { Accordion } from "@/components/Accordion";
import {
  AudienceFields, audienceFromRow, audienceLabel, audiencePayload,
  EMPTY_AUDIENCE, validateAudience, type AudienceFormValue,
} from "@/components/AudienceFields";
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
  { id: "new", label: "Novo interessado" },
  { id: "interested", label: "Interessado" },
  { id: "talking", label: "Conversando" },
  { id: "coupon_sent", label: "Cupom enviado" },
  { id: "bought", label: "Comprou" },
  { id: "lost", label: "Não comprou" },
];
const SOURCE_LABEL: Record<SalesSourceType, string> = {
  challenge: "Desafio",
  program: "Programa",
  product: "Produto",
};
const PLACEMENT_LABEL: Record<AdPlacement, string> = {
  feed: "No feed",
  stories: "Nos stories",
  global: "Para todo mundo",
};
const PLACEMENT_HELP: Record<AdPlacement, string> = {
  feed: "Aparece no feed, entre as publicações, como um anúncio oficial da Movah.",
  stories: "Aparece entre os stories, para quem está assistindo os stories do dia.",
  global: "Aparece em destaque para todo mundo, mesmo quem ainda não segue o perfil oficial.",
};
const AD_WIZARD_STEPS = ["Criativo", "Onde aparece", "Revisar e ligar"];

function couponPreviewText(type: string, value: string, days: string, target: string): string {
  const amount = type === "percent"
    ? `${Number(value) || 0}% de desconto`
    : `${formatMoney(Math.round((Number(value.replace(",", ".")) || 0) * 100))} de desconto`;
  const validDays = Number(days) || 0;
  return `${amount}, válido por ${validDays} ${validDays === 1 ? "dia" : "dias"}, vale para ${target}.`;
}

interface DestinationOption {
  type: SalesSourceType;
  id: string;
  title: string;
}

/**
 * Destinos de anúncio/cupom/atrelado: só item publicado (desafio e
 * programa) ou à venda (produto), nunca exemplo — destino em
 * rascunho/arquivado/exemplo levaria a pessoa para página que não abre.
 */
async function loadDestinations(): Promise<DestinationOption[]> {
  const supabase = getSupabase();
  const [challenges, programs, products] = await Promise.all([
    loadChallenges().catch(() => []),
    supabase.from("training_programs").select("id,title")
      .eq("status", "published").eq("is_example", false)
      .order("created_at", { ascending: false }),
    supabase.from("products").select("id,name")
      .eq("status", "active").eq("is_example", false)
      .order("created_at", { ascending: false }),
  ]);
  return [
    ...challenges
      .filter((row) => row.status === "published" && !row.is_example)
      .map((row) => ({ type: "challenge" as const, id: row.id, title: `Desafio: ${row.title}` })),
    ...(((programs.data ?? []) as Array<{ id: string; title: string }>).map((row) => ({
      type: "program" as const, id: row.id, title: `Programa: ${row.title}`,
    }))),
    ...(((products.data ?? []) as Array<{ id: string; name: string }>).map((row) => ({
      type: "product" as const, id: row.id, title: `Produto: ${row.name}`,
    }))),
  ];
}

/** ISO (UTC) -> valor de input datetime-local na hora local, sem deslocar. */
function toDateTimeLocalValue(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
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
  const [destinationsLoaded, setDestinationsLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<AdCreative | null>(null);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [videoCover, setVideoCover] = useState<File | null>(null);
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({
    title: "", body: "", destination: "", cta_label: "Quero participar",
    placements: ["feed"] as AdPlacement[], starts_at: "", ends_at: "",
    max_impressions_per_day: "3", is_active: true,
  });
  const [audience, setAudience] = useState<AudienceFormValue>({ ...EMPTY_AUDIENCE });
  const formRef = useRef<HTMLElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);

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
      setDestinationsLoaded(true);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!mediaFile) { setMediaPreview(null); return; }
    const url = URL.createObjectURL(mediaFile);
    setMediaPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [mediaFile]);

  function startEdit(creative?: AdCreative) {
    setEditing(creative ?? null);
    setAudience(audienceFromRow(creative));
    setMediaFile(null);
    setVideoCover(null);
    setStep(1);
    setForm(creative ? {
      title: creative.title,
      body: creative.body,
      destination: `${creative.destination_type}:${creative.destination_id}`,
      cta_label: creative.cta_label,
      placements: creative.placements,
      starts_at: toDateTimeLocalValue(creative.starts_at),
      ends_at: toDateTimeLocalValue(creative.ends_at),
      max_impressions_per_day: String(creative.max_impressions_per_day),
      is_active: creative.is_active,
    } : {
      title: "", body: "", destination: "", cta_label: "Quero participar",
      placements: ["feed"], starts_at: "", ends_at: "",
      max_impressions_per_day: "3", is_active: true,
    });
  }

  // Atalho "novo anúncio": abre direto no passo 1 do cadastro.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("novo") !== "1") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    startEdit(undefined);
    const timer = window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      titleRef.current?.focus();
    }, 150);
    return () => window.clearTimeout(timer);
  }, []);

  function togglePlacement(placement: AdPlacement) {
    setForm((current) => ({
      ...current,
      placements: current.placements.includes(placement)
        ? current.placements.filter((row) => row !== placement)
        : [...current.placements, placement],
    }));
  }

  const titleOk = form.title.trim().length >= 3;
  const destinationOk = destinations.some(
    (option) => `${option.type}:${option.id}` === form.destination,
  );
  const destinationTitle = destinations.find(
    (option) => `${option.type}:${option.id}` === form.destination,
  )?.title ?? null;
  const previewIsVideo = mediaFile
    ? mediaFile.type.startsWith("video/")
    : editing?.media_type === "video";
  const previewMedia = mediaPreview ?? editing?.media_url ?? null;
  const previewCover = editing?.cover_url ?? null;

  function nextStep() {
    if (step === 1 && !titleOk) {
      onError("Dê um título ao anúncio para continuar (pelo menos 3 letras).");
      return;
    }
    if (step === 1 && !destinationOk) {
      onError("Escolha para onde o anúncio leva: um desafio, programa ou produto publicado/à venda.");
      return;
    }
    if (step === 2 && !form.placements.length) {
      onError("Escolha pelo menos um lugar onde o anúncio aparece.");
      return;
    }
    setStep(Math.min(3, step + 1));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (step < 3) { nextStep(); return; }
    const [destinationType, destinationId] = form.destination.split(":");
    if (!titleOk) {
      setStep(1);
      onError("Dê um título ao anúncio para continuar (pelo menos 3 letras).");
      return;
    }
    if (!destinationType || !destinationId || !destinationOk) {
      setStep(1);
      onError("Escolha para onde o anúncio leva: um desafio, programa ou produto publicado/à venda (rascunho, arquivado e exemplo não aparecem aqui).");
      return;
    }
    if (!form.placements.length) {
      setStep(2);
      onError("Escolha pelo menos um lugar onde o anúncio aparece.");
      return;
    }
    const audienceError = validateAudience(audience, destinationsLoaded ? destinations : null);
    if (audienceError) {
      setStep(2);
      onError(audienceError);
      return;
    }
    if (audience.related && audience.related === form.destination) {
      setStep(2);
      onError("O item atrelado não pode ser o próprio destino do anúncio. Escolha outro.");
      return;
    }
    setBusy(true);
    const supabase = getSupabase();
    // Ligar só depois que a mídia subir: sem mídia anterior, o
    // anúncio nasce/continua desligado até o upload concluir.
    const activateAfterMedia = Boolean(mediaFile) && form.is_active && !editing?.media_path;
    let createdRow: AdCreative | null = null;
    let mediaStored = false;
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
        ...audiencePayload(audience),
        is_active: activateAfterMedia ? false : form.is_active,
        updated_at: new Date().toISOString(),
      };
      let creativeId = editing?.id;
      if (editing) {
        const { error } = await supabase.from("ad_creatives").update(payload).eq("id", editing.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("ad_creatives")
          .insert({ ...payload, created_by: me.id }).select("*").single();
        if (error) throw error;
        creativeId = data.id;
        createdRow = data as AdCreative;
      }
      const results: OptimizeResult[] = [];
      if (mediaFile && creativeId) {
        const result = await optimizeMediaForUpload(mediaFile);
        results.push(result);
        const path = `ads/${creativeId}/${safeFileName(result.file.name)}`;
        const { error: uploadError } = await supabase.storage
          .from("program-media").upload(path, result.file, { contentType: result.file.type, upsert: true });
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
            .from("program-media").upload(coverPath, coverResult.file, { contentType: coverResult.file.type, upsert: true });
          if (coverError) throw coverError;
          update.cover_path = coverPath;
        }
        const { error } = await supabase.from("ad_creatives").update(update).eq("id", creativeId);
        if (error) throw error;
        mediaStored = true;
        if (createdRow) {
          createdRow = {
            ...createdRow,
            media_path: update.media_path,
            media_type: update.media_type as AdCreative["media_type"],
            cover_path: update.cover_path ?? createdRow.cover_path,
          };
        }
      }
      if (activateAfterMedia && creativeId) {
        const { error } = await supabase.from("ad_creatives")
          .update({ is_active: true, updated_at: new Date().toISOString() })
          .eq("id", creativeId);
        if (error) throw error;
      }
      if (creativeId) {
        await logAdminAction(me.id, editing ? "update_ad_creative" : "create_ad_creative",
          "ad_creative", creativeId, { title: payload.title, placements: payload.placements });
      }
      const places = payload.placements.map((placement) => PLACEMENT_LABEL[placement].toLowerCase()).join(", ");
      onNotice(withOptimizationNotice(
        form.is_active
          ? `Anúncio "${payload.title}" salvo e ligado: já aparece ${places}.`
          : `Anúncio "${payload.title}" salvo desligado. Ligue quando quiser que ele apareça.`,
        results,
      ));
      startEdit(undefined);
      await load();
    } catch (err) {
      if (activateAfterMedia && (createdRow || editing)) {
        if (createdRow) setEditing(createdRow);
        if (mediaStored) { setMediaFile(null); setVideoCover(null); }
        onError(
          `O anúncio ficou desligado (ninguém vê) porque ${mediaStored ? "ligar não concluiu" : "a foto/vídeo não subiu"}: ` +
          `${errorMessage(err)} Confira e salve de novo.`,
        );
        await load();
      } else {
        onError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(creative: AdCreative) {
    if (
      !creative.is_active
      && destinationsLoaded
      && !destinations.some(
        (option) => option.type === creative.destination_type && option.id === creative.destination_id,
      )
    ) {
      onError("Este anúncio leva para um item que não está publicado/à venda. Edite o anúncio e escolha outro destino antes de ligar.");
      return;
    }
    const { error } = await getSupabase().from("ad_creatives")
      .update({ is_active: !creative.is_active, updated_at: new Date().toISOString() })
      .eq("id", creative.id);
    if (error) { onError(errorMessage(error)); return; }
    onNotice(creative.is_active
      ? `Anúncio "${creative.title}" desligado. Ninguém vê até você ligar de novo.`
      : `Anúncio "${creative.title}" ligado e aparecendo para o público dele.`);
    await load();
  }

  async function duplicate(creative: AdCreative) {
    if (!window.confirm(
      `Duplicar o anúncio "${creative.title}"?

A cópia nasce desligada, com a mesma foto/vídeo e os mesmos lugares. Você revisa e liga quando quiser.`,
    )) return;
    if (
      destinationsLoaded
      && !destinations.some(
        (option) => option.type === creative.destination_type && option.id === creative.destination_id,
      )
    ) {
      onError("O destino deste anúncio não está publicado/à venda. Edite o anúncio e escolha outro destino antes de duplicar.");
      return;
    }
    setBusy(true);
    const supabase = getSupabase();
    let copyId: string | null = null;
    const copyFailures: string[] = [];
    async function copyMedia(sourcePath: string | null, folder: string, label: string) {
      if (!sourcePath || !copyId) return null;
      const fileName = sourcePath.split("/").pop() || "arquivo";
      const destination = `${folder}/${fileName}`;
      const { error: copyError } = await supabase.storage
        .from("program-media").copy(sourcePath, destination);
      if (copyError) {
        copyFailures.push(label);
        return null;
      }
      return destination;
    }
    try {
      const title = `${creative.title} (cópia)`;
      const { data, error } = await supabase.from("ad_creatives").insert({
        title,
        body: creative.body,
        media_path: null,
        media_type: creative.media_type,
        cover_path: null,
        destination_type: creative.destination_type,
        destination_id: creative.destination_id,
        cta_label: creative.cta_label,
        placements: creative.placements,
        starts_at: creative.starts_at,
        ends_at: creative.ends_at,
        max_impressions_per_day: creative.max_impressions_per_day,
        audience_gender: creative.audience_gender ?? "all",
        audience_age_min: creative.audience_age_min ?? null,
        audience_age_max: creative.audience_age_max ?? null,
        related_type: creative.related_type ?? null,
        related_id: creative.related_id ?? null,
        is_active: false,
        created_by: me.id,
      }).select("id").single();
      if (error) throw error;
      copyId = data.id;
      const [mediaPath, coverPath] = await Promise.all([
        copyMedia(creative.media_path, `ads/${data.id}`, "a foto/vídeo"),
        copyMedia(creative.cover_path, `ads/${data.id}/capa`, "a capa do vídeo"),
      ]);
      if (mediaPath || coverPath) {
        const { error: mediaError } = await supabase.from("ad_creatives")
          .update({ media_path: mediaPath, cover_path: coverPath })
          .eq("id", data.id);
        if (mediaError) copyFailures.push("a foto/vídeo");
      }
      await logAdminAction(me.id, "create_ad_creative", "ad_creative", data.id, {
        title, placements: creative.placements, duplicated_from: creative.id,
        media_copy_failures: copyFailures.length,
      });
      await load();
      if (copyFailures.length) {
        onError(
          `Cópia criada desligada: "${title}", mas não foi possível copiar ${copyFailures.join(", ")}. ` +
          "Edite a cópia e envie a mídia de novo antes de ligar.",
        );
      } else {
        onNotice(`Cópia criada desligada: "${title}". Edite o que quiser e ligue quando estiver pronta.`);
      }
    } catch (err) {
      onError(copyId
        ? `A cópia ficou desligada e incompleta porque a duplicação parou no meio: ${errorMessage(err)} Confira a cópia ou exclua e duplique de novo.`
        : errorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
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
    <section className="card panel admin-ux-wizard" ref={formRef}>
      <h2>{editing ? `Editar anúncio — ${editing.title}` : "Anúncios da Movah"}</h2>
      <Accordion
        title="Como funciona o anúncio"
        summary="Anúncio oficial para o público escolhido, sempre identificado como patrocinado."
      >
        <p>
          Anúncio oficial que aparece para o público escolhido, mesmo quem não
          segue o perfil da Movah, sempre identificado como
          oficial/patrocinado. Quem clicar e ainda não comprar aparece na
          lista de pessoas interessadas, mais abaixo, para você chamar no chat.
        </p>
      </Accordion>
      <ol className="admin-ux-steps">
        {AD_WIZARD_STEPS.map((label, index) => {
          const number = index + 1;
          return (
            <li key={label} className={`admin-ux-step${step === number ? " is-current" : ""}${step > number ? " is-done" : ""}`}>
              <button
                type="button"
                aria-current={step === number ? "step" : undefined}
                disabled={number > step && !(titleOk && destinationOk)}
                onClick={() => setStep(number)}
              >
                <span className="admin-ux-step-num" aria-hidden="true">{step > number ? "✓" : number}</span> {label}
              </button>
            </li>
          );
        })}
      </ol>
      <form className="form" onSubmit={save}>
        {step === 1 && (
          <>
            <label>Título do anúncio *
              <input ref={titleRef} required value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ex.: Desafio 21 dias — vagas abertas" />
              <span className="muted small">A frase grande que a pessoa lê primeiro.</span>
            </label>
            <label>Texto
              <textarea rows={3} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })}
                placeholder="Chamada curta e honesta, sem promessa de resultado." />
              <span className="muted small">Uma ou duas frases explicando a oferta.</span>
            </label>
            <label>Foto ou vídeo do anúncio
              <FramedFileInput aspect={4 / 5} title="Enquadre o anúncio" accept="image/*,video/*,.heic,.heif,.avif,.mov"
                onChange={(file) => { setMediaFile(file); setVideoCover(null); }} onError={onError} />
              <span className="muted small">
                {editing?.media_url && !mediaFile
                  ? "Já tem foto/vídeo. Escolha outro só se quiser trocar."
                  : "A imagem que chama atenção. Anúncio sem foto também funciona, só com texto."}
              </span>
            </label>
            {mediaFile?.type.startsWith("video/") && (
              <VideoCoverPicker file={mediaFile} cover={videoCover} disabled={busy}
                onChange={setVideoCover} onError={onError} />
            )}
            <div className="form-row">
              <label>Quando tocar, leva para *
                <select required value={form.destination}
                  onChange={(e) => setForm({ ...form, destination: e.target.value })}>
                  <option value="">Escolha o desafio, programa ou produto</option>
                  {form.destination && !destinationOk && (
                    <option value={form.destination}>
                      Destino atual (não está publicado/à venda — escolha outro)
                    </option>
                  )}
                  {destinations.map((option) => (
                    <option key={`${option.type}:${option.id}`} value={`${option.type}:${option.id}`}>
                      {option.title}
                    </option>
                  ))}
                </select>
                <span className="muted small">A página que abre quando a pessoa toca no anúncio. Só aparecem itens publicados/à venda, sem exemplos.</span>
              </label>
              <label>Texto do botão
                <input value={form.cta_label} onChange={(e) => setForm({ ...form, cta_label: e.target.value })} />
                <span className="muted small">Ex.: Quero participar, Ver desafio, Comprar agora.</span>
              </label>
            </div>
            {(!titleOk || !destinationOk) && (
              <p className="muted small">Para continuar: dê um título e escolha para onde o anúncio leva.</p>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <fieldset className="ad-placements">
              <legend>Onde o anúncio aparece</legend>
              {(Object.keys(PLACEMENT_LABEL) as AdPlacement[]).map((placement) => (
                <label key={placement} className="check-label">
                  <input
                    type="checkbox"
                    checked={form.placements.includes(placement)}
                    onChange={() => togglePlacement(placement)}
                  />
                  <span>
                    <strong>{PLACEMENT_LABEL[placement]}</strong>
                    <span className="muted small"> — {PLACEMENT_HELP[placement]}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {!form.placements.length && (
              <p className="muted small">Escolha pelo menos um lugar para o anúncio aparecer.</p>
            )}
            <div className="form-row">
              <label>Começa em (vazio = agora)
                <input type="datetime-local" value={form.starts_at}
                  onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
                <span className="muted small">Para deixar o anúncio pronto e ele ligar sozinho na data.</span>
              </label>
              <label>Termina em (vazio = sem fim)
                <input type="datetime-local" value={form.ends_at}
                  onChange={(e) => setForm({ ...form, ends_at: e.target.value })} />
                <span className="muted small">Depois dessa data e hora, ele para de aparecer sozinho.</span>
              </label>
              <label>Vezes por dia para a mesma pessoa
                <input type="number" min={1} max={20} value={form.max_impressions_per_day}
                  onChange={(e) => setForm({ ...form, max_impressions_per_day: e.target.value })} />
                <span className="muted small">Limite para não cansar ninguém. 3 é um bom começo.</span>
              </label>
            </div>
            <label className="check-label">
              <input type="checkbox" checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
              <span>
                <strong>Anúncio ligado</strong>
                <span className="muted small"> — desmarcado, ele fica salvo mas ninguém vê.</span>
              </span>
            </label>
            <AudienceFields
              value={audience}
              onChange={setAudience}
              relatedOptions={destinations.filter(
                (option) => `${option.type}:${option.id}` !== form.destination,
              )}
              itemLabel="este anúncio"
            />
          </>
        )}

        {step === 3 && (
          <>
            <p className="muted small" style={{ margin: 0 }}>
              É assim que a pessoa vê o anúncio. Confira e {form.is_active ? "ligue" : "salve"}:
            </p>
            <div className="admin-ux-preview">
              {previewMedia && previewIsVideo ? (
                <video className="admin-ux-preview-cover" src={previewMedia}
                  poster={previewCover ?? undefined} muted playsInline controls />
              ) : previewMedia ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="admin-ux-preview-cover" src={previewMedia} alt="" />
              ) : (
                <div className="admin-ux-preview-cover admin-ux-preview-empty">Sem foto ou vídeo</div>
              )}
              <span className={`badge ${form.is_active ? "admin-ux-badge-published" : "admin-ux-badge-draft"}`}>
                {form.is_active ? "Ligado" : "Desligado"}
              </span>
              <span className="badge admin-ux-badge-official">Oficial · Patrocinado</span>
              <strong>{form.title.trim() || "Título do anúncio"}</strong>
              {form.body.trim() && <span>{form.body.trim()}</span>}
              <span className="btn small admin-ux-preview-cta">{form.cta_label.trim() || "Quero participar"}</span>
            </div>
            <ul className="muted small admin-ux-summary">
              <li>Onde aparece: {form.placements.length
                ? form.placements.map((placement) => PLACEMENT_LABEL[placement].toLowerCase()).join(", ")
                : "nenhum lugar escolhido ainda"}.</li>
              <li>Quando tocar, abre: {destinationTitle ?? "escolha no passo 1"}.</li>
              <li>Público: {audienceLabel(audiencePayload(audience))}{audience.related ? ` · atrelado a ${destinations.find((o) => `${o.type}:${o.id}` === audience.related)?.title ?? "outro item"}` : ""}.</li>
              <li>{form.starts_at
                ? `Começa em ${formatDate(new Date(form.starts_at).toISOString())}.`
                : "Começa assim que salvar (se estiver ligado)."}</li>
              <li>{form.ends_at
                ? `Termina em ${formatDate(new Date(form.ends_at).toISOString())} e para de aparecer sozinho.`
                : "Sem data para terminar: fica até você desligar."}</li>
              <li>No máximo {form.max_impressions_per_day || 3} {Number(form.max_impressions_per_day) === 1 ? "vez" : "vezes"} por dia para a mesma pessoa.</li>
              <li>{form.is_active
                ? "Ao salvar, o anúncio já fica ligado e aparecendo."
                : "Ao salvar, o anúncio fica desligado: ninguém vê até você ligar."}</li>
            </ul>
          </>
        )}

        <div className="row">
          {step > 1 && (
            <button type="button" className="btn secondary" disabled={busy}
              onClick={() => setStep(step - 1)}>
              Voltar
            </button>
          )}
          {step < 3 ? (
            <button type="button" className="btn" disabled={busy}
              onClick={nextStep}>
              Continuar
            </button>
          ) : (
            <button className="btn" disabled={busy}>
              {busy
                ? "Salvando..."
                : editing
                  ? form.is_active ? "Salvar e manter ligado" : "Salvar desligado"
                  : form.is_active ? "Criar e ligar anúncio" : "Criar anúncio desligado"}
            </button>
          )}
          {editing && (
            <button type="button" className="btn secondary" disabled={busy}
              onClick={() => startEdit(undefined)}>
              Cancelar edição
            </button>
          )}
        </div>
      </form>

      {loading ? <Loading inline /> : visible.length === 0 ? (
        <Empty title="Nenhum anúncio ainda">
          <p>Crie o primeiro no passo a passo acima: foto e título, onde aparece, revisar e ligar.</p>
        </Empty>
      ) : (
        <div className="list" style={{ marginTop: 16 }}>
          {visible.map((creative) => {
            const thumb = creative.cover_url
              ?? (creative.media_type === "image" ? creative.media_url : null);
            return (
              <article className="card list-item" key={creative.id}>
                {thumb && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="admin-ux-thumb" src={thumb} alt="" />
                )}
                <div className="grow">
                  <strong>{creative.title}</strong>{" "}
                  <span className={`badge ${creative.is_active ? "admin-ux-badge-published" : "admin-ux-badge-draft"}`}>
                    {creative.is_active ? "Ligado" : "Desligado"}
                  </span>
                  <div className="muted small">
                    {creative.placements.map((placement) => PLACEMENT_LABEL[placement]).join(", ")}
                    {creative.destination_title ? ` · leva para ${creative.destination_title}` : ""}
                    {` · público: ${audienceLabel(creative)}`}
                    {creative.ends_at ? ` · até ${formatDate(creative.ends_at)}` : ""}
                  </div>
                </div>
                <button type="button" className="btn secondary small" onClick={() => void toggleActive(creative)}>
                  {creative.is_active ? "Desligar" : "Ligar"}
                </button>
                <button type="button" className="btn secondary small" onClick={() => {
                  startEdit(creative);
                  formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}>Editar</button>
                <AdminMoreActions>
                <button type="button" className="btn secondary small" disabled={busy}
                  onClick={() => void duplicate(creative)}>Duplicar</button>
                <button type="button" className="btn danger small" onClick={() => void remove(creative)}>Excluir</button>
                </AdminMoreActions>
              </article>
            );
          })}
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
        : "Perfil oficial desligado: cadastro novo não segue ninguém automaticamente.");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card panel">
      <h2>Perfil oficial que todo cadastro novo segue</h2>
      <p className="muted small">
        {current
          ? <>Hoje: <strong>@{current.username}</strong> ({current.display_name}). Todo novo cadastro já entra seguindo esse perfil, e ele segue a pessoa de volta. Quem quiser pode deixar de seguir depois.</>
          : "Nenhum perfil escolhido ainda. Escolha o perfil oficial da Movah: todo novo cadastro já começa seguindo ele, e ele segue a pessoa de volta. Assim ninguém entra na Movah sem ver as novidades oficiais."}
      </p>
      <form className="form" onSubmit={save}>
        <label>@usuário do perfil oficial (vazio desliga)
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="@movah533" />
          <span className="muted small">Digite o @ do perfil e salve. Para desligar, deixe vazio e salve.</span>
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
      <h2>Pessoas interessadas</h2>
      <Accordion
        title="Como funciona esta lista"
        summary="Quem clicou numa oferta e ainda não comprou, pra você chamar no chat."
      >
        <p>
          Quem clicou num anúncio ou abriu a página de um desafio, programa ou
          produto e ainda não comprou. De cada pessoa você chama no chat da
          Movah, manda um aviso ou gera um cupom de desconto. Quando a pessoa
          compra, ela passa para “Comprou” sozinha. Use a seleção abaixo para
          ver só quem está em cada situação.
        </p>
      </Accordion>
      <label className="admin-filter-select" style={{ maxWidth: 340 }}>
        Mostrar
        <select
          value={stageFilter}
          onChange={(event) => setStageFilter(event.target.value as typeof stageFilter)}
        >
          <option value="all">Todos ({leads.length})</option>
          {STAGES.map((stage) => (
            <option key={stage.id} value={stage.id}>
              {stage.label} ({leads.filter((lead) => lead.stage === stage.id).length})
            </option>
          ))}
        </select>
      </label>
      {loading ? <Loading inline /> : visible.length === 0 ? (
        <Empty title="Nenhuma pessoa interessada aqui ainda">
          <p>Quando alguém clicar num anúncio ou abrir a página de um desafio, a pessoa aparece aqui para você chamar no chat.</p>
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
    onNotice(`@${lead.user.username} agora está em "${STAGES.find((row) => row.id === stage)?.label}".`);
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
        onError("O aviso não foi enviado agora. Você ainda pode chamar no chat.");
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
          : ". A notificação não foi enviada (aviso recente) — mande o código no chat."),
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
            @{lead.user.username} · se interessou por {SOURCE_LABEL[lead.source_type].toLowerCase()}: {lead.source_title ?? "—"}
          </div>
          <div className="muted small">
            {lead.creative_title ? `Veio do anúncio "${lead.creative_title}" · ` : ""}
            {lead.click_count} {lead.click_count === 1 ? "interesse" : "interesses"} · último {timeAgo(lead.last_seen_at)}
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
          Situação
          <select value={lead.stage} onChange={(e) => void changeStage(e.target.value as LeadStage)}>
            {STAGES.map((stage) => (
              <option key={stage.id} value={stage.id}>{stage.label}</option>
            ))}
          </select>
        </label>
      </div>
      {showActions && (
        <div className="list" style={{ marginTop: 12 }}>
          <label>Mandar aviso para a pessoa
            <textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder={`Ex.: Oi! Vi que você se interessou por ${lead.source_title ?? "nosso desafio"}. Quer que eu te explique como funciona?`} />
            <span className="muted small">Chega como notificação da Movah no aparelho da pessoa.</span>
          </label>
          <button type="button" className="btn secondary small" disabled={busy} onClick={() => void notify()}>
            <Icon name="bell" size={18} />Enviar aviso
          </button>
          <div className="form-row">
            <label>Desconto em
              <select value={coupon.type} onChange={(e) => setCoupon({ ...coupon, type: e.target.value })}>
                <option value="percent">Porcentagem (%)</option>
                <option value="fixed">Valor (R$)</option>
              </select>
              <span className="muted small">% tira uma parte do preço; R$ tira um valor fixo.</span>
            </label>
            <label>Quanto de desconto
              <input type="number" min={1} value={coupon.value}
                onChange={(e) => setCoupon({ ...coupon, value: e.target.value })} />
              <span className="muted small">{coupon.type === "percent" ? "Ex.: 20 = 20% a menos no Pix." : "Ex.: 10 = R$ 10 a menos no Pix."}</span>
            </label>
            <label>Válido por (dias)
              <input type="number" min={1} value={coupon.days}
                onChange={(e) => setCoupon({ ...coupon, days: e.target.value })} />
              <span className="muted small">Depois desse prazo, o código para de funcionar.</span>
            </label>
          </div>
          <div className="admin-ux-preview">
            <span className="badge admin-ux-badge-official">Cupom só para @{lead.user.username}</span>
            <strong>{couponPreviewText(coupon.type, coupon.value, coupon.days, lead.source_title ?? "esta compra")}</strong>
            <span className="muted small">
              Uso único desta pessoa. Ela digita o código na hora de entrar/comprar e o Pix já sai com o desconto.
            </span>
          </div>
          <button type="button" className="btn small" disabled={busy} onClick={() => void createCoupon()}>
            Gerar e enviar cupom
          </button>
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
    if (
      form.destination !== "any"
      && !destinations.some((option) => `${option.type}:${option.id}` === form.destination)
    ) {
      onError("O item escolhido para o cupom não está mais publicado/à venda. Escolha outro item ou deixe valer para qualquer compra.");
      return;
    }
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
      onNotice(`Cupom ${result.coupon.code} criado e ativo. Divulgue o código: cada pessoa pode usar uma vez, e o desconto já entra no Pix.`);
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
    onNotice(coupon.is_active
      ? `Cupom ${coupon.code} desativado. Quem tentar usar agora não consegue.`
      : `Cupom ${coupon.code} ativado de novo.`);
    await load();
  }

  const targetText = form.destination === "any"
    ? "qualquer compra (desafios, programas e produtos)"
    : (destinations.find((option) => `${option.type}:${option.id}` === form.destination)?.title
      ?? "a compra escolhida").replace(/^(Desafio|Programa|Produto): /, (match) => `${match.slice(0, -2).toLowerCase()} `);

  return (
    <section className="card panel">
      <h2>Cupons de desconto</h2>
      <p className="muted small">
        Cupom geral para divulgar onde quiser (cada pessoa usa uma vez) ou cupom pessoal,
        gerado na pessoa interessada acima. A pessoa digita o código na hora de comprar e
        o desconto já entra no valor do Pix.
      </p>
      <form className="form" onSubmit={create}>
        <div className="form-row">
          <label>Desconto em
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="percent">Porcentagem (%)</option>
              <option value="fixed">Valor (R$)</option>
            </select>
            <span className="muted small">% tira uma parte do preço; R$ tira um valor fixo.</span>
          </label>
          <label>Quanto de desconto
            <input type="number" min={1} value={form.value}
              onChange={(e) => setForm({ ...form, value: e.target.value })} />
            <span className="muted small">{form.type === "percent" ? "Ex.: 20 = 20% a menos no Pix." : "Ex.: 10 = R$ 10 a menos no Pix."}</span>
          </label>
          <label>Válido por (dias)
            <input type="number" min={1} value={form.days}
              onChange={(e) => setForm({ ...form, days: e.target.value })} />
            <span className="muted small">Contando de hoje. Depois, o código para de funcionar.</span>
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
            <span className="muted small">Escolha um item só, ou deixe valer para tudo. Só aparecem itens publicados/à venda, sem exemplos.</span>
          </label>
          <label>Código (vazio = gerar automático)
            <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              placeholder="Ex.: BEMVINDO10" />
            <span className="muted small">O código que a pessoa digita. Fácil de falar e de lembrar funciona melhor.</span>
          </label>
        </div>
        <div className="admin-ux-preview">
          <span className="badge admin-ux-badge-official">Prévia do cupom</span>
          <strong>{form.code.trim() ? `${form.code.trim()}: ` : ""}{couponPreviewText(form.type, form.value, form.days, targetText)}</strong>
          <span className="muted small">Cada pessoa pode usar uma vez. O desconto entra direto no valor do Pix.</span>
        </div>
        <button className="btn secondary" disabled={busy}>{busy ? "Criando..." : "Criar cupom"}</button>
      </form>
      {coupons.length > 0 && (
        <div className="list" style={{ marginTop: 16 }}>
          {coupons.map((coupon) => (
            <div className="list-item" key={coupon.id}>
              <div className="grow">
                <strong>{coupon.code}</strong>{" "}
                <span className={`badge ${coupon.is_active ? "admin-ux-badge-published" : "admin-ux-badge-archived"}`}>
                  {coupon.is_active ? "Ativo" : "Desativado"}
                </span>
                <div className="muted small">
                  {coupon.discount_type === "percent"
                    ? `${coupon.discount_value}% de desconto`
                    : `${formatMoney(coupon.discount_value)} de desconto`}
                  {" · vale para "}{coupon.target_title ?? "qualquer compra"}
                  {coupon.username ? ` · só para @${coupon.username}` : ""}
                  {coupon.expires_at ? ` · até ${formatDate(coupon.expires_at)}` : ""}
                  {" · "}{coupon.redemptions ?? 0} uso(s)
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
