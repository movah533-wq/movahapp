"use client";

import { uploadMediaWithVariants } from "@/lib/mediaVariants";
import { DragEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import VideoCoverPicker from "@/components/VideoCoverPicker";
import { FramedFileInput } from "@/components/MediaEditor";
import AdminMoreActions from "@/components/AdminMoreActions";
import { Accordion } from "@/components/Accordion";
import {
  AudienceFields, audienceFromRow, audienceLabel, audiencePayload,
  EMPTY_AUDIENCE, useRelatedOptions, validateAudience,
  type AudienceFormValue,
} from "@/components/AudienceFields";
import { Icon } from "@/components/icons";
import { IngredientEditor, type IngredientDraft } from "@/components/ShoppingList";
import { saveRecipeIngredients, validateRecipeIngredients } from "@/lib/shoppingList";
import { Empty, Loading, Modal } from "@/components/ui";
import { logAdminAction } from "@/lib/admin";
import { friendlyErrorMessage } from "@/lib/auth";
import { loadChallengeContent, loadChallenges } from "@/lib/challenges";
import { checkYouTubeVideo, parseYouTubeVideoId, youTubeThumbnailUrl } from "@/lib/youtube";
import { optimizeMediaForUpload, withOptimizationNotice, type OptimizeResult } from "@/lib/mediaCompression";
import { formatMoney, getSupabase, safeFileName, slugify } from "@/lib/supabase";
import type { Challenge, ChallengeDay, ChallengeItem, ChallengeItemType, Profile } from "@/lib/types";

function errorMessage(err: unknown): string {
  console.error("[Movah]", err);
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

const STATUS_LABEL: Record<Challenge["status"], string> = {
  draft: "Rascunho",
  published: "Publicado",
  archived: "Arquivado",
};
const STATUS_BADGE: Record<Challenge["status"], string> = {
  draft: "admin-ux-badge-draft",
  published: "admin-ux-badge-published",
  archived: "admin-ux-badge-archived",
};
const STATUS_HELP: Record<Challenge["status"], string> = {
  draft: "Só você vê. Dá para montar os dias com calma e publicar depois.",
  published: "Aparece no carrossel do feed, na tela Desafios e nos banners, para o público escolhido.",
  archived: "Sai da vitrine, mas quem já entrou continua com acesso.",
};
const ITEM_LABEL: Record<ChallengeItemType, string> = {
  video: "Videoaula",
  recipe: "Receita",
  task: "Tarefa",
  text: "Leitura",
};
const WIZARD_STEPS = ["Informações", "Preço, vagas e datas", "Revisar e publicar"];

function formatDay(value: string): string {
  if (!value) return "";
  return new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR");
}

export default function AdminChallenges({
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
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Challenge | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [prizeImage, setPrizeImage] = useState<File | null>(null);
  const [prizeImagePreview, setPrizeImagePreview] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [contentChallenge, setContentChallenge] = useState<Challenge | null>(null);
  const [form, setForm] = useState({
    title: "", subtitle: "", description: "", duration_days: "21",
    starts_on: "", ends_on: "", price: "0", max_participants: "", status: "draft",
    prize_enabled: false, prize_title: "", prize_description: "",
    prize_winners_count: "1", prize_rules: "",
  });
  const [audience, setAudience] = useState<AudienceFormValue>({ ...EMPTY_AUDIENCE });
  const { options: relatedOptions, loaded: relatedLoaded } = useRelatedOptions(
    editing ? { type: "challenge", id: editing.id } : null,
  );
  const formRef = useRef<HTMLElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      setChallenges(await loadChallenges());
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
    if (!cover) { setCoverPreview(null); return; }
    const url = URL.createObjectURL(cover);
    setCoverPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [cover]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!prizeImage) { setPrizeImagePreview(null); return; }
    const url = URL.createObjectURL(prizeImage);
    setPrizeImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [prizeImage]);

  function startEdit(challenge?: Challenge) {
    setEditing(challenge ?? null);
    setAudience(audienceFromRow(challenge));
    setCover(null);
    setPrizeImage(null);
    setStep(1);
    setForm(challenge ? {
      title: challenge.title,
      subtitle: challenge.subtitle ?? "",
      description: challenge.description,
      duration_days: String(challenge.duration_days),
      starts_on: challenge.starts_on ?? "",
      ends_on: challenge.ends_on ?? "",
      price: String(challenge.price_cents / 100),
      max_participants: challenge.max_participants ? String(challenge.max_participants) : "",
      status: challenge.status,
      prize_enabled: Boolean(challenge.prize_title?.trim()),
      prize_title: challenge.prize_title ?? "",
      prize_description: challenge.prize_description ?? "",
      prize_winners_count: String(challenge.prize_winners_count ?? 1),
      prize_rules: challenge.prize_rules ?? "",
    } : {
      title: "", subtitle: "", description: "", duration_days: "21",
      starts_on: "", ends_on: "", price: "0", max_participants: "", status: "draft",
      prize_enabled: false, prize_title: "", prize_description: "",
      prize_winners_count: "1", prize_rules: "",
    });
  }

  // Atalho "novo desafio": abre direto no passo 1 do cadastro.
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

  const titleOk = form.title.trim().length >= 3;
  const priceCents = Math.round((Number(form.price.replace(",", ".")) || 0) * 100);
  const status = form.status as Challenge["status"];
  const previewCover = coverPreview ?? editing?.cover_url ?? null;
  const previewPrizeImage = prizeImagePreview
    ?? (form.prize_enabled ? editing?.prize_image_url ?? null : null);
  const prizeWinnersCount = Math.floor(Number(form.prize_winners_count) || 0);

  // Prêmio é opcional e do seu jeito; o que a lei pede é regra
  // clara antes de a pessoa entrar: publicado com prêmio exige
  // título, quantidade de ganhadores e regras escritas.
  function prizeError(): string | null {
    if (!form.prize_enabled) return null;
    if (form.prize_title.trim().length < 3) {
      return "Dê um nome ao prêmio (pelo menos 3 letras), ou desligue a premiação.";
    }
    if (prizeWinnersCount < 1 || prizeWinnersCount > 1000) {
      return "A quantidade de ganhadores precisa ser de 1 a 1000.";
    }
    if (status === "published" && form.prize_rules.trim().length < 10) {
      return "Para publicar com prêmio, escreva as regras da premiação: a pessoa lê antes de entrar. Se preferir, salve como rascunho e complete depois.";
    }
    return null;
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (step < 3) {
      if (step === 1 && !titleOk) {
        onError("Dê um nome ao desafio para continuar (pelo menos 3 letras).");
        return;
      }
      setStep(step + 1);
      return;
    }
    if (!titleOk) {
      setStep(1);
      onError("Dê um nome ao desafio para continuar (pelo menos 3 letras).");
      return;
    }
    const audienceError = validateAudience(audience, relatedLoaded ? relatedOptions : null);
    if (audienceError) {
      setStep(2);
      onError(audienceError);
      return;
    }
    const prizeValidationError = prizeError();
    if (prizeValidationError) {
      setStep(2);
      onError(prizeValidationError);
      return;
    }
    setBusy(true);
    const supabase = getSupabase();
    // Publicar só depois que a capa subir: sem capa anterior, o
    // desafio nasce/continua rascunho até o upload concluir.
    const publishAfterCover = Boolean(cover) && status === "published" && !editing?.cover_path;
    let createdRow: Challenge | null = null;
    let coverStored = false;
    let savedId: string | null = null;
    let prizeImageStored = false;
    try {
      const payload = {
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || null,
        description: form.description,
        duration_days: Math.max(1, Number(form.duration_days) || 21),
        starts_on: form.starts_on || null,
        ends_on: form.ends_on || null,
        price_cents: priceCents,
        currency: "BRL",
        max_participants: form.max_participants ? Number(form.max_participants) : null,
        status: publishAfterCover ? "draft" as const : status,
        prize_title: form.prize_enabled ? form.prize_title.trim() : null,
        prize_description: form.prize_enabled ? form.prize_description : "",
        prize_winners_count: form.prize_enabled ? prizeWinnersCount : null,
        prize_rules: form.prize_enabled ? form.prize_rules : "",
        ...(form.prize_enabled ? {} : { prize_image_path: null }),
        ...audiencePayload(audience),
        published_at: status === "published" && !publishAfterCover
          ? new Date().toISOString()
          : editing?.published_at ?? null,
        updated_at: new Date().toISOString(),
      };
      let challengeId = editing?.id;
      if (editing) {
        const { error } = await supabase.from("challenges").update(payload).eq("id", editing.id);
        if (error) throw error;
      } else {
        const slug = `${slugify(form.title) || "desafio"}-${crypto.randomUUID().slice(0, 6)}`;
        const { data, error } = await supabase.from("challenges")
          .insert({ ...payload, slug, created_by: me.id })
          .select("*").single();
        if (error) throw error;
        challengeId = data.id;
        createdRow = data as Challenge;
      }
      savedId = challengeId ?? null;
      const results: OptimizeResult[] = [];
      if (cover && challengeId) {
        const result = await optimizeMediaForUpload(cover);
        results.push(result);
        const path = `challenges/${challengeId}/cover/${safeFileName(result.file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("program-media", path, result.file, { upsert: true });
        if (uploadError) throw uploadError;
        const { error } = await supabase.from("challenges")
          .update({ cover_path: path }).eq("id", challengeId);
        if (error) throw error;
        coverStored = true;
        if (createdRow) createdRow = { ...createdRow, cover_path: path };
      }
      if (form.prize_enabled && prizeImage && challengeId) {
        const result = await optimizeMediaForUpload(prizeImage);
        results.push(result);
        const path = `challenges/${challengeId}/prize/${safeFileName(result.file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("program-media", path, result.file, { upsert: true });
        if (uploadError) throw uploadError;
        const { error } = await supabase.from("challenges")
          .update({ prize_image_path: path }).eq("id", challengeId);
        if (error) throw error;
        prizeImageStored = true;
        if (createdRow) createdRow = { ...createdRow, prize_image_path: path };
      }
      if (publishAfterCover && challengeId) {
        const { error } = await supabase.from("challenges")
          .update({ status: "published", published_at: new Date().toISOString() })
          .eq("id", challengeId);
        if (error) throw error;
      }
      if (challengeId) {
        await logAdminAction(me.id, editing ? "update_challenge" : "create_challenge", "challenge", challengeId, {
          title: payload.title, status, price_cents: payload.price_cents,
          prize_title: payload.prize_title, prize_winners_count: payload.prize_winners_count,
        });
      }
      onNotice(withOptimizationNotice(
        editing
          ? `Desafio "${payload.title}" salvo (${STATUS_LABEL[status].toLowerCase()}).`
          : status === "published"
            ? `Desafio "${payload.title}" publicado. Agora monte os dias e as aulas aqui embaixo.`
            : `Desafio "${payload.title}" criado como rascunho. Monte os dias e as aulas aqui embaixo e publique quando estiver pronto.`,
        results,
      ));
      const wasNew = !editing && createdRow;
      startEdit(undefined);
      await load();
      if (wasNew) setContentChallenge(createdRow);
    } catch (err) {
      if (savedId && form.prize_enabled && prizeImage && !prizeImageStored
          && !(publishAfterCover && (createdRow || editing))) {
        // O desafio salvou, só a foto do prêmio não subiu: fica
        // editando o mesmo desafio para tentar de novo sem duplicar.
        if (createdRow) setEditing(createdRow);
        else if (editing) setEditing({ ...editing, id: savedId });
        onError(
          `O desafio foi salvo, mas a foto do prêmio não subiu: ${errorMessage(err)} ` +
          "Escolha a foto de novo e salve outra vez.",
        );
        await load();
      } else if (publishAfterCover && (createdRow || editing)) {
        // Nada foi publicado sem capa: fica rascunho e o formulário
        // continua aqui para tentar de novo sem duplicar o cadastro.
        if (createdRow) setEditing(createdRow);
        if (coverStored) setCover(null);
        onError(
          `O desafio ficou como rascunho (não foi publicado) porque ${coverStored ? "a publicação não concluiu" : "a capa não subiu"}: ` +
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

  async function setStatus(challenge: Challenge, next: Challenge["status"]) {
    if (next === "archived" && !window.confirm(
      `Arquivar "${challenge.title}"?\n\nEle sai da vitrine, mas quem já entrou continua com acesso. Dá para voltar para rascunho depois.`,
    )) return;
    try {
      const { error } = await getSupabase().from("challenges")
        .update({ status: next, updated_at: new Date().toISOString() }).eq("id", challenge.id);
      if (error) throw error;
      await logAdminAction(me.id, "update_challenge", "challenge", challenge.id, { status: next });
      onNotice(next === "archived"
        ? `Desafio "${challenge.title}" arquivado. Quem já entrou mantém o acesso.`
        : `Desafio "${challenge.title}" voltou para rascunho (só você vê).`);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  async function duplicate(challenge: Challenge) {
    if (!window.confirm(
      `Duplicar "${challenge.title}"?

A cópia nasce como rascunho, com os mesmos dias e conteúdo, sem participantes. Você revisa e publica quando quiser.`,
    )) return;
    setBusy(true);
    const supabase = getSupabase();
    let copyId: string | null = null;
    const copyFailures: string[] = [];
    // Copia o arquivo para a pasta da cópia: participante da cópia
    // só tem acesso à mídia do desafio dele, não à do original.
    // Mídia de exemplo (arquivo público do app) continua apontando
    // para o mesmo caminho público.
    async function copyMedia(
      sourcePath: string | null,
      destinationFolder: string,
      label: string,
    ): Promise<string | null> {
      if (!sourcePath) return null;
      if (sourcePath.startsWith("examples/")) return sourcePath;
      const fileName = sourcePath.split("/").pop() || "arquivo";
      const destination = `${destinationFolder}/${fileName}`;
      const { error: copyError } = await supabase.storage
        .from("program-media").copy(sourcePath, destination);
      if (copyError) {
        copyFailures.push(label);
        return null;
      }
      return destination;
    }
    try {
      const days = await loadChallengeContent(challenge.id, me.id);
      const title = `${challenge.title} (cópia)`.slice(0, 140);
      const { data, error } = await supabase.from("challenges").insert({
        slug: `${slugify(title) || "desafio"}-${crypto.randomUUID().slice(0, 6)}`,
        title,
        subtitle: challenge.subtitle,
        description: challenge.description,
        cover_path: null,
        duration_days: challenge.duration_days,
        starts_on: challenge.starts_on,
        ends_on: challenge.ends_on,
        price_cents: challenge.price_cents,
        currency: challenge.currency,
        max_participants: challenge.max_participants,
        audience_gender: challenge.audience_gender ?? "all",
        audience_age_min: challenge.audience_age_min ?? null,
        audience_age_max: challenge.audience_age_max ?? null,
        related_type: challenge.related_type ?? null,
        related_id: challenge.related_id ?? null,
        prize_title: challenge.prize_title ?? null,
        prize_description: challenge.prize_description ?? "",
        prize_image_path: null,
        prize_winners_count: challenge.prize_winners_count ?? null,
        prize_rules: challenge.prize_rules ?? "",
        status: "draft",
        published_at: null,
        created_by: me.id,
      }).select("id").single();
      if (error) throw error;
      copyId = data.id;
      const copiedCover = await copyMedia(
        challenge.cover_path,
        `challenges/${data.id}/cover`,
        "a capa",
      );
      if (copiedCover) {
        const { error: coverError } = await supabase.from("challenges")
          .update({ cover_path: copiedCover }).eq("id", data.id);
        if (coverError) copyFailures.push("a capa");
      }
      const copiedPrizeImage = await copyMedia(
        challenge.prize_image_path ?? null,
        `challenges/${data.id}/prize`,
        "a foto do prêmio",
      );
      if (copiedPrizeImage) {
        const { error: prizeError } = await supabase.from("challenges")
          .update({ prize_image_path: copiedPrizeImage }).eq("id", data.id);
        if (prizeError) copyFailures.push("a foto do prêmio");
      }
      for (const day of days) {
        const { data: newDay, error: dayError } = await supabase.from("challenge_days").insert({
          challenge_id: data.id,
          day_number: day.day_number,
          title: day.title,
          description: day.description,
        }).select("id").single();
        if (dayError) throw dayError;
        const items = [...(day.items ?? [])].sort((a, b) => a.position - b.position);
        for (const item of items) {
          const newItemId = crypto.randomUUID();
          const folder = `challenges/${data.id}/items/${newItemId}`;
          const [videoPath, videoCoverPath, imagePath] = await Promise.all([
            copyMedia(item.video_path, `${folder}/video`, `o vídeo de "${item.title}"`),
            copyMedia(item.video_cover_path, `${folder}/capa-video`, `a capa do vídeo de "${item.title}"`),
            copyMedia(item.image_path, `${folder}/foto`, `a foto de "${item.title}"`),
          ]);
          const { error: itemError } = await supabase.from("challenge_items").insert({
            id: newItemId,
            day_id: newDay.id,
            item_type: item.item_type,
            title: item.title,
            body: item.body,
            ingredients: item.ingredients,
            preparation: item.preparation,
            video_path: videoPath,
            video_cover_path: videoCoverPath,
            image_path: imagePath,
            position: item.position,
          });
          if (itemError) throw itemError;
          // Ingredientes da lista de mercado vão junto na cópia.
          if (item.recipe_ingredients?.length) {
            try {
              await saveRecipeIngredients(
                { challengeItemId: newItemId },
                item.recipe_ingredients,
              );
            } catch {
              copyFailures.push(`os ingredientes de "${item.title}"`);
            }
          }
        }
      }
      await logAdminAction(me.id, "create_challenge", "challenge", data.id, {
        title, status: "draft", duplicated_from: challenge.id,
        media_copy_failures: copyFailures.length,
      });
      await load();
      if (copyFailures.length) {
        onError(
          `Cópia criada como rascunho: "${title}", mas não foi possível copiar ${copyFailures.join(", ")}. ` +
          "Abra a cópia em Cronograma e aulas e envie essa mídia de novo antes de publicar.",
        );
      } else {
        onNotice(`Cópia criada como rascunho: "${title}". Edite o que quiser e publique quando estiver pronta.`);
      }
    } catch (err) {
      onError(copyId
        ? `A cópia ficou como rascunho incompleto (só você vê) porque a duplicação parou no meio: ${errorMessage(err)} Confira a cópia ou exclua e duplique de novo.`
        : errorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function deleteAllExamples() {
    const count = challenges.filter((challenge) => challenge.is_example).length;
    if (!count) return;
    if (!window.confirm(`Apagar todos os ${count} desafios de exemplo, com dias e conteúdo? Desafios de verdade não são tocados.`)) return;
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("delete_example_challenges");
      if (error) throw error;
      await logAdminAction(me.id, "delete_example_challenges", "challenge", me.id, { deleted: Number(data) || count });
      onNotice(`${Number(data) || count} desafio(s) de exemplo apagado(s).`);
      setEditing(null);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(challenge: Challenge) {
    if (!window.confirm(
      `Excluir o desafio "${challenge.title}"?\n\nSe já tiver participante ou solicitação, a exclusão é bloqueada: arquive em vez disso (quem entrou mantém o acesso).`,
    )) return;
    try {
      const { error } = await getSupabase().from("challenges").delete().eq("id", challenge.id);
      if (error) throw error;
      await logAdminAction(me.id, "delete_challenge", "challenge", challenge.id, { title: challenge.title });
      onNotice("Desafio excluído.");
      await load();
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  const query = globalQuery.trim().toLowerCase();
  const visible = challenges.filter((challenge) =>
    !query || [challenge.title, challenge.subtitle, challenge.status, challenge.prize_title]
      .some((value) => value?.toLowerCase().includes(query)),
  );

  return (
    <div className="list">
      <section className="card panel admin-ux-wizard" ref={formRef}>
        <h2>{editing ? `Editar desafio — ${editing.title}` : "Novo desafio"}</h2>
        <Accordion
          title="Como funciona o cadastro"
          summary="Cadastre em 3 passos; publicado, o desafio aparece no feed e na tela Desafios."
        >
          <p>
            Cadastre em 3 passos. Publicado, o desafio aparece no carrossel
            logo abaixo dos stories no feed e na tela Desafios. Preço zero é
            grátis (a pessoa entra direto); com preço, a entrada é pelo Pix no
            WhatsApp e libera depois que você confirmar em Pedidos e Pix.
          </p>
        </Accordion>
        <ol className="admin-ux-steps">
          {WIZARD_STEPS.map((label, index) => {
            const number = index + 1;
            return (
              <li key={label} className={`admin-ux-step${step === number ? " is-current" : ""}${step > number ? " is-done" : ""}`}>
                <button
                  type="button"
                  aria-current={step === number ? "step" : undefined}
                  disabled={number > step && !titleOk}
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
              <label>Nome do desafio *
                <input ref={titleRef} required value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Ex.: Desafio 21 dias — constância" />
                <span className="muted small">É o nome grande que a pessoa vê no carrossel.</span>
              </label>
              <label>Chamada curta
                <input value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                  placeholder="Ex.: Treino e receita todo dia, junto com a turma" />
                <span className="muted small">Uma frase convidando a participar, sem promessa de resultado.</span>
              </label>
              <label>Descrição
                <textarea rows={5} value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Conte como o desafio funciona, o que tem dentro e pra quem é. Sem promessa de resultado." />
                <span className="muted small">Aparece na página do desafio, antes de a pessoa entrar.</span>
              </label>
              <label>Capa do desafio
                <FramedFileInput aspect={4 / 5} title="Enquadre a capa do desafio" onChange={setCover} onError={onError} />
                <span className="muted small">
                  {editing?.cover_url && !cover
                    ? "Já tem capa. Escolha outra foto só se quiser trocar."
                    : "A foto que chama atenção no carrossel. Dá para colocar depois também."}
                </span>
              </label>
              {previewCover && (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="admin-ux-preview-cover" src={previewCover} alt="Capa do desafio" />
              )}
              {!titleOk && <p className="muted small">Dê um nome ao desafio para continuar.</p>}
            </>
          )}

          {step === 2 && (
            <>
              <div className="form-row">
                <label>Duração (dias)
                  <input type="number" min={1} max={365} value={form.duration_days}
                    onChange={(e) => setForm({ ...form, duration_days: e.target.value })} />
                  <span className="muted small">Quantos dias de conteúdo a turma vai acompanhar.</span>
                </label>
                <label>Preço via Pix (R$)
                  <input type="number" min={0} step="0.01" value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })} />
                  <span className="muted small">Zero = grátis, entra direto. Com preço, paga no Pix pelo WhatsApp.</span>
                </label>
                <label>Vagas (vazio = sem limite)
                  <input type="number" min={1} value={form.max_participants}
                    onChange={(e) => setForm({ ...form, max_participants: e.target.value })} />
                  <span className="muted small">Quantas pessoas podem entrar na turma.</span>
                </label>
              </div>
              <div className="form-row">
                <label>Começa em
                  <input type="date" value={form.starts_on}
                    onChange={(e) => setForm({ ...form, starts_on: e.target.value })} />
                  <span className="muted small">Opcional. Vazio = pode entrar a qualquer momento.</span>
                </label>
                <label>Termina em
                  <input type="date" value={form.ends_on}
                    onChange={(e) => setForm({ ...form, ends_on: e.target.value })} />
                  <span className="muted small">Opcional. Depois dessa data, não entra mais ninguém novo.</span>
                </label>
                <label>Como fica ao salvar
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="draft">Rascunho (só você vê)</option>
                    <option value="published">Publicado (aparece no feed)</option>
                    <option value="archived">Arquivado (quem entrou mantém acesso)</option>
                  </select>
                  <span className="muted small">{STATUS_HELP[status]}</span>
                </label>
              </div>
              <AudienceFields
                value={audience}
                onChange={setAudience}
                relatedOptions={relatedOptions}
                itemLabel="este desafio"
              />
              <fieldset className="admin-prize-fields">
                <legend>Premiação (opcional)</legend>
                <label className="admin-prize-toggle">
                  <input
                    type="checkbox"
                    checked={form.prize_enabled}
                    onChange={(e) => setForm({ ...form, prize_enabled: e.target.checked })}
                  />
                  <span>
                    <strong>Este desafio tem prêmio</strong>
                    <span className="muted small">
                      Ganha quem ficar no topo do ranking de participação (itens feitos),
                      sem sorteio. Você cadastra o prêmio e as regras do seu jeito;
                      a pessoa lê tudo antes de entrar.
                    </span>
                  </span>
                </label>
                {form.prize_enabled && (
                  <>
                    <div className="form-row">
                      <label>Nome do prêmio *
                        <input value={form.prize_title}
                          onChange={(e) => setForm({ ...form, prize_title: e.target.value })}
                          placeholder="Ex.: Kit Movah com camiseta e coqueteleira" />
                        <span className="muted small">É o nome que aparece na página do desafio e no carrossel.</span>
                      </label>
                      <label>Quantos ganham *
                        <input type="number" min={1} max={1000} value={form.prize_winners_count}
                          onChange={(e) => setForm({ ...form, prize_winners_count: e.target.value })} />
                        <span className="muted small">
                          Os primeiros do ranking de participação. Ex.: 3 = 1º, 2º e 3º lugar.
                        </span>
                      </label>
                    </div>
                    <label>Texto do prêmio
                      <textarea rows={3} value={form.prize_description}
                        onChange={(e) => setForm({ ...form, prize_description: e.target.value })}
                        placeholder="Conte o que a pessoa recebe, sem promessa de resultado de saúde." />
                      <span className="muted small">Aparece junto do prêmio, antes de a pessoa entrar.</span>
                    </label>
                    <label>Foto do prêmio
                      <FramedFileInput aspect={3 / 2} title="Enquadre a foto do prêmio" onChange={setPrizeImage} onError={onError} />
                      <span className="muted small">
                        {editing?.prize_image_url && !prizeImage
                          ? "Já tem foto do prêmio. Escolha outra só se quiser trocar."
                          : "Opcional. A foto aparece na página do desafio, antes de a pessoa entrar."}
                      </span>
                    </label>
                    {previewPrizeImage && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="admin-ux-preview-cover" src={previewPrizeImage} alt="Foto do prêmio" />
                    )}
                    <label>Regras da premiação {status === "published" ? "*" : "(obrigatórias para publicar)"}
                      <textarea rows={6} value={form.prize_rules}
                        onChange={(e) => setForm({ ...form, prize_rules: e.target.value })}
                        placeholder="Escreva as regras do seu jeito: como ganha, como e quando o prêmio é entregue, prazo para retirar, o que acontece se a pessoa não responder..." />
                      <span className="muted small">
                        A pessoa lê em “Regras da premiação” na página do desafio, antes de entrar.
                        O critério de participação (pontos por item feito, empate por quem entrou
                        primeiro, sem sorteio) já aparece explicado na página.
                      </span>
                    </label>
                    {!form.prize_rules.trim() && (
                      <button
                        type="button"
                        className="btn secondary small"
                        onClick={() => setForm({
                          ...form,
                          prize_rules:
                            `Quem ganha: as ${Math.max(1, prizeWinnersCount || 1)} primeiras pessoas do ranking de participação deste desafio (cada videoaula, receita ou tarefa marcada como feita vale 1 ponto; no empate, quem entrou primeiro fica na frente). Não é sorteio.\n` +
                            "Entrega do prêmio: combinada com a Movah pelo WhatsApp oficial depois do encerramento do desafio.\n" +
                            "Prazo: a pessoa ganhadora tem 15 dias corridos, a partir do encerramento, para responder e combinar a entrega; depois disso, o prêmio passa para a próxima pessoa do ranking.\n" +
                            "Participação somente para maiores de 18 anos. O prêmio não pode ser trocado por dinheiro.",
                        })}
                      >
                        Preencher com um exemplo de regras (você edita do seu jeito)
                      </button>
                    )}
                  </>
                )}
              </fieldset>
            </>
          )}

          {step === 3 && (
            <>
              <p className="muted small" style={{ margin: 0 }}>
                É assim que o desafio aparece no carrossel do feed. Confira e salve:
              </p>
              <div className="admin-ux-preview">
                {previewCover ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="admin-ux-preview-cover" src={previewCover} alt="" />
                ) : (
                  <div className="admin-ux-preview-cover admin-ux-preview-empty">Sem capa ainda</div>
                )}
                <span className={`badge ${STATUS_BADGE[status]}`}>{STATUS_LABEL[status]}</span>
                <strong>{form.title.trim() || "Nome do desafio"}</strong>
                {form.subtitle.trim() && <span>{form.subtitle.trim()}</span>}
                <span className="muted small">
                  {Math.max(1, Number(form.duration_days) || 21)} dias ·{" "}
                  {priceCents === 0 ? "Grátis" : formatMoney(priceCents, "BRL")}
                </span>
              </div>
              <ul className="muted small admin-ux-summary">
                <li>{STATUS_HELP[status]}</li>
                <li>{priceCents === 0
                  ? "Grátis: a pessoa toca e entra direto, sem pagamento."
                  : `Pago: ${formatMoney(priceCents, "BRL")} no Pix pelo WhatsApp; você confirma em Pedidos e Pix e a entrada libera.`}</li>
                <li>{form.max_participants
                  ? `Vagas: até ${form.max_participants} pessoas.`
                  : "Vagas: sem limite."}</li>
                <li>{form.starts_on || form.ends_on
                  ? `Datas: ${form.starts_on ? `começa em ${formatDay(form.starts_on)}` : "sem data de início"}${form.ends_on ? `, termina em ${formatDay(form.ends_on)}` : ""}.`
                  : "Datas: sem data marcada, pode entrar a qualquer momento."}</li>
                <li>Público: {audienceLabel(audiencePayload(audience))}{audience.related ? ` · atrelado a ${relatedOptions.find((o) => `${o.type}:${o.id}` === audience.related)?.title ?? "outro item"}` : ""}.</li>
                <li>{form.prize_enabled
                  ? `Premiação: "${form.prize_title.trim() || "sem nome ainda"}" para os ${Math.max(1, prizeWinnersCount || 1)} primeiros do ranking de participação, sem sorteio.${form.prize_rules.trim() ? " Regras escritas e visíveis antes de entrar." : " Ainda faltam as regras (obrigatórias para publicar)."}`
                  : "Sem premiação neste desafio."}</li>
                <li>Ao salvar, abre direto o cronograma pra você adicionar dias e aulas colando o link do YouTube de cada uma.</li>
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
              <button type="button" className="btn" disabled={busy || (step === 1 && !titleOk)}
                onClick={() => setStep(step + 1)}>
                Continuar
              </button>
            ) : (
              <button className="btn" disabled={busy}>
                {busy
                  ? "Salvando..."
                  : editing
                    ? "Salvar desafio"
                    : status === "published" ? "Publicar desafio" : "Criar desafio como rascunho"}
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
      </section>

      {challenges.some((challenge) => challenge.is_example) && (
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn danger" disabled={busy} onClick={() => void deleteAllExamples()}>
            Apagar desafios de exemplo ({challenges.filter((challenge) => challenge.is_example).length})
          </button>
        </div>
      )}

      {loading ? <Loading inline /> : visible.length === 0 ? (
        <Empty title="Nenhum desafio ainda">
          <p>Crie o primeiro desafio no passo a passo acima: nome, preço e publicar.</p>
        </Empty>
      ) : (
        <section className="list">
          {visible.map((challenge) => (
            <article className="card list-item" key={challenge.id}>
              {challenge.cover_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="admin-ux-thumb" src={challenge.cover_url} alt="" />
              )}
              <div className="grow">
                <strong>{challenge.title}</strong>{" "}
                {challenge.is_example && <span className="badge">Exemplo</span>}{" "}
                <span className={`badge ${STATUS_BADGE[challenge.status]}`}>
                  {STATUS_LABEL[challenge.status]}
                </span>{" "}
                {challenge.prize_title && (
                  <span className="badge challenge-prize-badge">
                    <Icon name="trophy" size={14} /> Prêmio: {challenge.prize_title}
                    {challenge.prize_winners_count ? ` (${challenge.prize_winners_count} ganhadores)` : ""}
                  </span>
                )}
                <div className="muted small">
                  {challenge.duration_days} dias ·{" "}
                  {challenge.price_cents === 0 ? "Grátis" : formatMoney(challenge.price_cents, challenge.currency)}
                  {" · "}{challenge.participants_count ?? 0} participando
                  {" · "}{challenge.days_count ?? 0} dias montados
                  {" · público: "}{audienceLabel(challenge)}
                </div>
              </div>
              <button className="btn secondary small" onClick={() => setContentChallenge(challenge)}>
                Cronograma e aulas
              </button>
              <button className="btn secondary small" onClick={() => {
                startEdit(challenge);
                formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}>Editar</button>
              <AdminMoreActions>
              <button className="btn secondary small" disabled={busy}
                onClick={() => void duplicate(challenge)}>Duplicar</button>
              {challenge.status === "archived" ? (
                <button className="btn secondary small" onClick={() => void setStatus(challenge, "draft")}>
                  Voltar para rascunho
                </button>
              ) : (
                <button className="btn secondary small" onClick={() => void setStatus(challenge, "archived")}>
                  Arquivar
                </button>
              )}
              <button className="btn danger small" onClick={() => void remove(challenge)}>Excluir</button>
              </AdminMoreActions>
            </article>
          ))}
        </section>
      )}

      {contentChallenge && (
        <AdminChallengeContent
          me={me}
          challenge={contentChallenge}
          onClose={() => { setContentChallenge(null); void load(); }}
          onNotice={onNotice}
          onError={onError}
        />
      )}
    </div>
  );
}

function AdminChallengeContent({
  me,
  challenge,
  onClose,
  onNotice,
  onError,
}: {
  me: Profile;
  challenge: Challenge;
  onClose: () => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [days, setDays] = useState<ChallengeDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dayForm, setDayForm] = useState({ day_number: "1", title: "", description: "" });
  const [editingDay, setEditingDay] = useState<ChallengeDay | null>(null);
  const [itemDayId, setItemDayId] = useState("");
  const [editingItem, setEditingItem] = useState<ChallengeItem | null>(null);
  const [itemForm, setItemForm] = useState({
    item_type: "video" as ChallengeItemType, title: "", body: "", ingredients: "", preparation: "",
    youtube_link: "", duration_minutes: "", is_preview: false,
  });
  const [ingredientRows, setIngredientRows] = useState<IngredientDraft[]>([]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoCover, setVideoCover] = useState<File | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [dragDayId, setDragDayId] = useState<string | null>(null);
  const [dragItem, setDragItem] = useState<{ dayId: string; itemId: string } | null>(null);
  const [participants, setParticipants] = useState<Array<{
    user_id: string; status: string; source: string;
    granted_by: string | null; granted_at: string | null;
    username: string; display_name: string; granted_by_username: string | null;
  }>>([]);
  const [addUsername, setAddUsername] = useState("");
  const [quickLink, setQuickLink] = useState("");
  const [quickDayId, setQuickDayId] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [ytInfo, setYtInfo] = useState<{ title: string | null; channel: string | null; id: string } | null>(null);

  const sortedDays = [...days]
    .sort((a, b) => a.day_number - b.day_number)
    .map((day) => ({ ...day, items: [...(day.items ?? [])].sort((a, b) => a.position - b.position) }));

  const load = useCallback(async () => {
    try {
      const [content, participantsResult] = await Promise.all([
        loadChallengeContent(challenge.id, me.id),
        getSupabase().from("challenge_participants")
          .select("user_id,status,source,granted_by,granted_at")
          .eq("challenge_id", challenge.id).order("joined_at"),
      ]);
      setDays(content);
      setDayForm((current) => editingDay ? current : {
        ...current,
        day_number: String(content.reduce((max, day) => Math.max(max, day.day_number), 0) + 1),
      });
      const rows = (participantsResult.data ?? []) as Array<{
        user_id: string; status: string; source: string;
        granted_by: string | null; granted_at: string | null;
      }>;
      if (rows.length) {
        const profileIds = [...new Set(rows.flatMap((row) =>
          [row.user_id, row.granted_by].filter(Boolean) as string[]))];
        const { data: profiles } = await getSupabase().from("profiles")
          .select("id,username,display_name").in("id", profileIds);
        const byId = new Map(((profiles ?? []) as Array<{ id: string; username: string; display_name: string }>)
          .map((profile) => [profile.id, profile]));
        setParticipants(rows.map((row) => ({
          ...row,
          username: byId.get(row.user_id)?.username ?? "?",
          display_name: byId.get(row.user_id)?.display_name ?? "",
          granted_by_username: row.granted_by
            ? byId.get(row.granted_by)?.username ?? null
            : null,
        })));
      } else {
        setParticipants([]);
      }
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challenge.id, me.id, onError]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function saveDay(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = {
        challenge_id: challenge.id,
        day_number: Math.max(1, Number(dayForm.day_number) || 1),
        title: dayForm.title.trim(),
        description: dayForm.description,
        updated_at: new Date().toISOString(),
      };
      const query = editingDay
        ? getSupabase().from("challenge_days").update(payload).eq("id", editingDay.id)
        : getSupabase().from("challenge_days").insert(payload);
      const { error } = await query;
      if (error) throw error;
      onNotice(editingDay
        ? `Dia ${payload.day_number} atualizado.`
        : `Dia ${payload.day_number} criado. Agora adicione videoaula, receita ou tarefa nele, no botão do próprio dia.`);
      setEditingDay(null);
      setDayForm({ day_number: String(payload.day_number + 1), title: "", description: "" });
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeDay(day: ChallengeDay) {
    if (!window.confirm(`Excluir o Dia ${day.day_number} e tudo dentro dele?`)) return;
    const { error } = await getSupabase().from("challenge_days").delete().eq("id", day.id);
    if (error) { onError(errorMessage(error)); return; }
    onNotice(`Dia ${day.day_number} excluído.`);
    await load();
  }

  // Reordena os dias mantendo os números que já existiam (ex.: 1, 2, 3),
  // só mudando qual dia fica em cada número.
  async function reorderDays(ordered: ChallengeDay[]) {
    const numbers = sortedDays.map((day) => day.day_number);
    const changed = ordered
      .map((day, index) => ({ day, number: numbers[index] }))
      .filter(({ day, number }) => day.day_number !== number);
    if (!changed.length) return;
    setBusy(true);
    setDays(ordered.map((day, index) => ({ ...day, day_number: numbers[index] })));
    try {
      const supabase = getSupabase();
      // Números temporários livres evitam choque com o número de outro dia.
      const used = new Set(numbers);
      const temps: number[] = [];
      for (let candidate = 365; candidate >= 1 && temps.length < changed.length; candidate -= 1) {
        if (!used.has(candidate)) temps.push(candidate);
      }
      if (temps.length < changed.length) throw new Error("Sem número livre para reordenar os dias.");
      for (const [index, { day }] of changed.entries()) {
        const { error } = await supabase.from("challenge_days")
          .update({ day_number: temps[index] }).eq("id", day.id);
        if (error) throw error;
      }
      for (const { day, number } of changed) {
        const { error } = await supabase.from("challenge_days")
          .update({ day_number: number, updated_at: new Date().toISOString() }).eq("id", day.id);
        if (error) throw error;
      }
      onNotice("Ordem dos dias salva.");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
      await load();
    }
  }

  function moveDay(dayId: string, direction: -1 | 1) {
    const index = sortedDays.findIndex((day) => day.id === dayId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= sortedDays.length) return;
    const ordered = [...sortedDays];
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    void reorderDays(ordered);
  }

  function dropDay(event: DragEvent, targetId: string) {
    event.preventDefault();
    if (!dragDayId || dragDayId === targetId) { setDragDayId(null); return; }
    const from = sortedDays.findIndex((day) => day.id === dragDayId);
    const to = sortedDays.findIndex((day) => day.id === targetId);
    setDragDayId(null);
    if (from < 0 || to < 0) return;
    const ordered = [...sortedDays];
    const [moved] = ordered.splice(from, 1);
    ordered.splice(to, 0, moved);
    void reorderDays(ordered);
  }

  async function reorderItems(day: ChallengeDay, ordered: ChallengeItem[]) {
    setBusy(true);
    setDays((current) => current.map((row) => row.id === day.id
      ? { ...row, items: ordered.map((item, index) => ({ ...item, position: index })) }
      : row));
    try {
      const supabase = getSupabase();
      for (const [index, item] of ordered.entries()) {
        if (item.position === index) continue;
        const { error } = await supabase.from("challenge_items")
          .update({ position: index, updated_at: new Date().toISOString() }).eq("id", item.id);
        if (error) throw error;
      }
      onNotice(`Ordem do Dia ${day.day_number} salva.`);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
      await load();
    }
  }

  function moveItem(day: ChallengeDay, itemId: string, direction: -1 | 1) {
    const items = day.items ?? [];
    const index = items.findIndex((item) => item.id === itemId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= items.length) return;
    const ordered = [...items];
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    void reorderItems(day, ordered);
  }

  function dropItem(event: DragEvent, day: ChallengeDay, targetId: string) {
    event.preventDefault();
    const dragging = dragItem;
    setDragItem(null);
    if (!dragging || dragging.dayId !== day.id || dragging.itemId === targetId) return;
    const items = day.items ?? [];
    const from = items.findIndex((item) => item.id === dragging.itemId);
    const to = items.findIndex((item) => item.id === targetId);
    if (from < 0 || to < 0) return;
    const ordered = [...items];
    const [moved] = ordered.splice(from, 1);
    ordered.splice(to, 0, moved);
    void reorderItems(day, ordered);
  }

  function startEditItem(day: ChallengeDay, item?: ChallengeItem) {
    setItemDayId(day.id);
    setEditingItem(item ?? null);
    setVideoFile(null);
    setVideoCover(null);
    setImageFile(null);
    setItemForm(item ? {
      item_type: item.item_type, title: item.title, body: item.body,
      ingredients: item.ingredients, preparation: item.preparation,
      youtube_link: item.youtube_video_id
        ? `https://www.youtube.com/watch?v=${item.youtube_video_id}` : "",
      duration_minutes: item.duration_seconds ? String(item.duration_seconds / 60) : "",
      is_preview: Boolean(item.is_preview),
    } : { item_type: "video", title: "", body: "", ingredients: "", preparation: "", youtube_link: "", duration_minutes: "", is_preview: false });
    setIngredientRows((item?.recipe_ingredients ?? []).map((row) => ({
      name: row.name, quantity: row.quantity, unit: row.unit, section: row.section,
    })));
    window.setTimeout(() => {
      document.getElementById("admin-ux-item-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
  }

  async function uploadTo(path: string, file: File, results: OptimizeResult[]): Promise<string> {
    const result = await optimizeMediaForUpload(file);
    results.push(result);
    const finalPath = `${path}/${safeFileName(result.file.name)}`;
    const { error } = await uploadMediaWithVariants("program-media", finalPath, result.file, { upsert: true });
    if (error) throw error;
    return finalPath;
  }

  async function saveItem(event: FormEvent) {
    event.preventDefault();
    if (!itemDayId) {
      onError("Escolha o dia deste conteúdo primeiro (botão Adicionar no dia).");
      return;
    }
    if (itemForm.item_type === "recipe") {
      const ingredientError = validateRecipeIngredients(ingredientRows);
      if (ingredientError) {
        onError(ingredientError);
        return;
      }
    }
    // Vídeo por URL do YouTube (pode ser não listado): confere se
    // toca incorporado antes de salvar, e guarda o canal pro crédito.
    let youtubeId: string | null = null;
    let youtubeChannel: string | null = null;
    if (itemForm.youtube_link.trim()) {
      youtubeId = parseYouTubeVideoId(itemForm.youtube_link);
      if (!youtubeId) {
        onError("Esse link não parece ser do YouTube. Cole o endereço do vídeo (pode ser não listado).");
        return;
      }
      const check = await checkYouTubeVideo(youtubeId);
      if (!check.ok) { onError(check.message); return; }
      youtubeChannel = check.channelName;
    }
    setBusy(true);
    const supabase = getSupabase();
    try {
      const day = days.find((row) => row.id === itemDayId);
      const payload: Record<string, unknown> = {
        day_id: itemDayId,
        item_type: itemForm.item_type,
        title: itemForm.title.trim(),
        body: itemForm.body,
        ingredients: itemForm.item_type === "recipe" ? itemForm.ingredients : "",
        preparation: itemForm.item_type === "recipe" ? itemForm.preparation : "",
        youtube_video_id: youtubeId,
        youtube_channel: youtubeChannel,
        duration_seconds: itemForm.duration_minutes
          ? Math.round(Number(itemForm.duration_minutes) * 60) : null,
        is_preview: itemForm.item_type === "video" && itemForm.is_preview,
        position: editingItem ? editingItem.position : (day?.items?.length ?? 0),
        updated_at: new Date().toISOString(),
      };
      // Mídia sobe ANTES de criar/atualizar o item: se o upload
      // falhar, nenhum item novo sem vídeo/foto aparece para a turma
      // e o item editado continua como estava.
      const itemId = editingItem?.id ?? crypto.randomUUID();
      const results: OptimizeResult[] = [];
      const mediaUpdate: Record<string, string> = {};
      const base = `challenges/${challenge.id}/items/${itemId}`;
      if (videoFile) mediaUpdate.video_path = await uploadTo(`${base}/video`, videoFile, results);
      if (videoCover) mediaUpdate.video_cover_path = await uploadTo(`${base}/capa-video`, videoCover, results);
      if (imageFile) mediaUpdate.image_path = await uploadTo(`${base}/foto`, imageFile, results);
      if (editingItem) {
        const { error } = await supabase.from("challenge_items")
          .update({ ...payload, ...mediaUpdate }).eq("id", editingItem.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("challenge_items")
          .insert({ id: itemId, ...payload, ...mediaUpdate });
        if (error) throw error;
      }
      if (itemId) {
        await saveRecipeIngredients(
          { challengeItemId: itemId },
          itemForm.item_type === "recipe" ? ingredientRows : [],
        );
      }
      await logAdminAction(me.id, editingItem ? "update_challenge_item" : "create_challenge_item",
        "challenge", challenge.id, { item_id: itemId, type: itemForm.item_type, title: itemForm.title });
      onNotice(withOptimizationNotice(
        editingItem
          ? `${ITEM_LABEL[itemForm.item_type]} "${itemForm.title.trim()}" salva.`
          : `${ITEM_LABEL[itemForm.item_type]} "${itemForm.title.trim()}" adicionada ao Dia ${day?.day_number ?? ""}.`,
        results,
      ));
      setEditingItem(null);
      setIngredientRows([]);
      setYtInfo(null);
      setItemForm({ item_type: "video", title: "", body: "", ingredients: "", preparation: "", youtube_link: "", duration_minutes: "", is_preview: false });
      setVideoFile(null);
      setVideoCover(null);
      setImageFile(null);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function fetchYouTubeInfo(link: string) {
    const id = parseYouTubeVideoId(link);
    if (!id) { setYtInfo(null); return; }
    const check = await checkYouTubeVideo(id);
    if (!check.ok) { setYtInfo(null); onError(check.message); return; }
    setYtInfo({ title: check.title, channel: check.channelName, id });
    setItemForm((current) => ({
      ...current,
      title: current.title.trim() ? current.title : (check.title ?? current.title),
    }));
  }

  // Adicionar aula só colando o link: cria o Dia 1 se ainda não
  // houver dia, traz título e crédito do YouTube e já deixa o
  // campo pronto pra próxima aula.
  async function quickAddLesson(event: FormEvent) {
    event.preventDefault();
    const youtubeId = parseYouTubeVideoId(quickLink);
    if (!youtubeId) { onError("Cole o link do vídeo do YouTube (pode ser não listado)."); return; }
    setBusy(true);
    try {
      const check = await checkYouTubeVideo(youtubeId);
      if (!check.ok) { onError(check.message); return; }
      const supabase = getSupabase();
      let day = sortedDays.find((row) => row.id === quickDayId) ?? sortedDays[sortedDays.length - 1];
      if (!day) {
        const { data, error } = await supabase.from("challenge_days")
          .insert({ challenge_id: challenge.id, day_number: 1, title: "Dia 1", description: "" })
          .select("*").single();
        if (error) throw error;
        day = { ...(data as ChallengeDay), items: [] };
      }
      const { error } = await supabase.from("challenge_items").insert({
        day_id: day.id, item_type: "video",
        title: check.title?.trim() || "Videoaula",
        body: "", youtube_video_id: youtubeId, youtube_channel: check.channelName,
        position: day.items?.length ?? 0,
      });
      if (error) throw error;
      onNotice(`Aula "${check.title ?? "Videoaula"}" adicionada ao Dia ${day.day_number}. Cole o próximo link pra continuar.`);
      setQuickLink("");
      setQuickDayId(day.id);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function addDayQuick() {
    const number = sortedDays.reduce((max, day) => Math.max(max, day.day_number), 0) + 1;
    setBusy(true);
    try {
      const { error } = await getSupabase().from("challenge_days").insert({
        challenge_id: challenge.id, day_number: number, title: `Dia ${number}`, description: "",
      });
      if (error) throw error;
      onNotice(`Dia ${number} criado. Adicione as aulas dele colando os links.`);
      await load();
    } catch (err) { onError(errorMessage(err)); } finally { setBusy(false); }
  }

  async function createAllDays() {
    const total = Math.max(1, challenge.duration_days || 1);
    const existing = new Set(sortedDays.map((day) => day.day_number));
    const rows = Array.from({ length: total }, (_, i) => i + 1)
      .filter((number) => !existing.has(number))
      .map((number) => ({ challenge_id: challenge.id, day_number: number, title: `Dia ${number}`, description: "" }));
    if (!rows.length) { onNotice("Todos os dias já estão criados."); return; }
    setBusy(true);
    try {
      const { error } = await getSupabase().from("challenge_days").insert(rows);
      if (error) throw error;
      onNotice(`${rows.length} dia(s) criado(s). Agora é só colar os links das aulas em cada dia.`);
      await load();
    } catch (err) { onError(errorMessage(err)); } finally { setBusy(false); }
  }

  async function duplicateDay(day: ChallengeDay) {
    const number = sortedDays.reduce((max, row) => Math.max(max, row.day_number), 0) + 1;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase.from("challenge_days").insert({
        challenge_id: challenge.id, day_number: number,
        title: `${day.title} (cópia)`, description: day.description,
      }).select("*").single();
      if (error) throw error;
      const items = (day.items ?? []).map((item, index) => ({
        day_id: (data as ChallengeDay).id, item_type: item.item_type, title: item.title,
        body: item.body, ingredients: item.ingredients, preparation: item.preparation,
        youtube_video_id: item.youtube_video_id, youtube_channel: item.youtube_channel,
        duration_seconds: item.duration_seconds, position: index,
      }));
      if (items.length) {
        const { error: itemsError } = await supabase.from("challenge_items").insert(items);
        if (itemsError) throw itemsError;
      }
      onNotice(`Dia ${day.day_number} duplicado como Dia ${number}, com as aulas junto.`);
      await load();
    } catch (err) { onError(errorMessage(err)); } finally { setBusy(false); }
  }

  async function duplicateItem(day: ChallengeDay, item: ChallengeItem) {
    setBusy(true);
    try {
      const { error } = await getSupabase().from("challenge_items").insert({
        day_id: day.id, item_type: item.item_type, title: `${item.title} (cópia)`,
        body: item.body, ingredients: item.ingredients, preparation: item.preparation,
        youtube_video_id: item.youtube_video_id, youtube_channel: item.youtube_channel,
        duration_seconds: item.duration_seconds, position: day.items?.length ?? 0,
      });
      if (error) throw error;
      onNotice(`"${item.title}" duplicada no Dia ${day.day_number}.`);
      await load();
    } catch (err) { onError(errorMessage(err)); } finally { setBusy(false); }
  }

  async function setPreviewItem(item: ChallengeItem) {
    const { error } = await getSupabase().from("challenge_items")
      .update({ is_preview: true }).eq("id", item.id);
    if (error) { onError(errorMessage(error)); return; }
    onNotice(`"${item.title}" é agora a aula liberada grátis (chamada) deste desafio.`);
    await load();
  }

  async function removeItem(item: ChallengeItem) {
    if (!window.confirm(`Excluir "${item.title}"?`)) return;
    const { error } = await getSupabase().from("challenge_items").delete().eq("id", item.id);
    if (error) { onError(errorMessage(error)); return; }
    onNotice("Conteúdo excluído.");
    await load();
  }

  async function setParticipant(userId: string, active: boolean, username?: string) {
    if (!active && !window.confirm(
      `Tirar o acesso de @${username ?? "esta pessoa"} ao desafio "${challenge.title}"?\n\n` +
      "Ela perde as aulas, sai do grupo da turma e não volta sem pagar de novo. " +
      "Isso não é reembolso: devolução do Pix é separada, nas regras de compra. " +
      "A pessoa é avisada.",
    )) return;
    const { error } = await getSupabase().rpc("admin_set_challenge_participant", {
      target_challenge_id: challenge.id,
      target_user_id: userId,
      make_active: active,
    });
    if (error) { onError(errorMessage(error)); return; }
    onNotice(active
      ? "Acesso liberado sem pagamento (cortesia). A pessoa foi avisada e entrou no grupo."
      : "Acesso tirado: a pessoa saiu do desafio e do grupo, e foi avisada.");
    await load();
  }

  async function addParticipantByUsername(event: FormEvent) {
    event.preventDefault();
    const username = addUsername.trim().replace(/^@/, "");
    if (!username) return;
    const { data } = await getSupabase().from("profiles")
      .select("id").ilike("username", username).maybeSingle();
    if (!data) {
      onError("Pessoa não encontrada. Confira o @usuário.");
      return;
    }
    setAddUsername("");
    await setParticipant(data.id, true);
  }

  return (
    <Modal title={`Cronograma e aulas — ${challenge.title}`} onClose={onClose} wide>
      <div className="list">
        <p className="muted small" style={{ margin: 0 }}>
          Monte do seu jeito, sem limite: crie quantos dias quiser e adicione aula atrás de
          aula colando o link do YouTube de cada uma. Para mudar a ordem, arraste pela
          alça ⠿ ou use as setinhas ↑ ↓. Quem não entrou vê só a aula liberada grátis
          (a primeira videoaula, ou a que você marcar em “Liberar grátis”); o cronograma
          completo abre depois de participar.
        </p>
        <section className="card panel admin-quick-add">
          <h3>Adicionar aula pelo link do YouTube</h3>
          <form className="form" onSubmit={quickAddLesson}>
            <label>Link da aula (pode ser não listado)
              <input type="url" value={quickLink} required
                onChange={(e) => setQuickLink(e.target.value)}
                placeholder="Cole aqui: https://www.youtube.com/watch?v=..." />
              <span className="muted small">A Movah traz o título e o crédito do canal sozinha. Sem dia criado ainda? Ela cria o Dia 1 pra você.</span>
            </label>
            {sortedDays.length > 0 && (
              <label>Em qual dia
                <select value={quickDayId || sortedDays[sortedDays.length - 1].id}
                  onChange={(e) => setQuickDayId(e.target.value)}>
                  {sortedDays.map((day) => (
                    <option key={day.id} value={day.id}>Dia {day.day_number} — {day.title}</option>
                  ))}
                </select>
              </label>
            )}
            <button className="btn" disabled={busy}>{busy ? "Adicionando..." : "+ Adicionar aula"}</button>
          </form>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => void addDayQuick()}>
              + Adicionar dia
            </button>
            {sortedDays.length < (challenge.duration_days || 0) && (
              <button type="button" className="btn secondary" disabled={busy} onClick={() => void createAllDays()}>
                Criar os {challenge.duration_days} dias de uma vez
              </button>
            )}
            <button type="button" className="btn secondary" onClick={() => setShowPreview((v) => !v)}>
              {showPreview ? "Esconder prévia" : "Ver como a pessoa vê"}
            </button>
          </div>
          {showPreview && (
            <div className="admin-preview-schedule">
              <strong>{challenge.title}</strong>
              {sortedDays.length === 0 && <p className="muted small">Nenhum dia ainda. Adicione a primeira aula pelo link acima.</p>}
              {sortedDays.map((day) => (
                <div key={day.id}>
                  <p><strong>Dia {day.day_number} — {day.title}</strong></p>
                  {(day.items ?? []).length === 0
                    ? <p className="muted small">Sem aulas neste dia ainda.</p>
                    : (day.items ?? []).map((item, index) => (
                      <p key={item.id} className="muted small">
                        {index + 1}. {item.title} · {ITEM_LABEL[item.item_type]}
                        {item.youtube_channel ? ` · ${item.youtube_channel}` : ""}
                      </p>
                    ))}
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="card panel">
          <h3>{editingDay ? `Editar Dia ${editingDay.day_number}` : "Adicionar dia"}</h3>
          <form className="form" onSubmit={saveDay}>
            <div className="form-row">
              <label>Dia número
                <input type="number" min={1} max={365} value={dayForm.day_number}
                  onChange={(e) => setDayForm({ ...dayForm, day_number: e.target.value })} />
                <span className="muted small">Já vem o próximo número. Cada número só pode ter um dia.</span>
              </label>
              <label>Título do dia
                <input required value={dayForm.title}
                  onChange={(e) => setDayForm({ ...dayForm, title: e.target.value })}
                  placeholder="Ex.: Começando com constância" />
              </label>
            </div>
            <label>Explicação do dia
              <textarea rows={2} value={dayForm.description}
                onChange={(e) => setDayForm({ ...dayForm, description: e.target.value })} />
              <span className="muted small">O que a turma vai fazer neste dia, em linguagem simples.</span>
            </label>
            <div className="row">
              <button className="btn small" disabled={busy}>{editingDay ? "Salvar dia" : "Criar dia"}</button>
              {editingDay && (
                <button type="button" className="btn secondary small"
                  onClick={() => { setEditingDay(null); setDayForm({ day_number: String(sortedDays.reduce((max, day) => Math.max(max, day.day_number), 0) + 1), title: "", description: "" }); }}>
                  Cancelar
                </button>
              )}
            </div>
          </form>
        </section>

        {loading ? <Loading inline /> : sortedDays.length === 0 ? (
          <Empty title="Nenhum dia montado ainda">
            <p>Crie o Dia 1 acima e adicione a primeira videoaula, receita ou tarefa.</p>
          </Empty>
        ) : sortedDays.map((day, dayIndex) => (
          <section
            className={`card panel${dragDayId === day.id ? " admin-ux-dragging" : ""}`}
            key={day.id}
            onDragOver={(event) => { if (dragDayId) event.preventDefault(); }}
            onDrop={(event) => dropDay(event, day.id)}
          >
            <div className="row">
              <span
                className="admin-ux-drag-handle"
                draggable={!busy}
                title="Arraste para mudar a ordem do dia"
                aria-label={`Arrastar Dia ${day.day_number}`}
                onDragStart={(event) => { setDragDayId(day.id); event.dataTransfer.effectAllowed = "move"; }}
                onDragEnd={() => setDragDayId(null)}
              >⠿</span>
              <h3 className="grow" style={{ margin: 0 }}>Dia {day.day_number} — {day.title}</h3>
              <button type="button" className="btn secondary small" disabled={busy || dayIndex === 0}
                aria-label={`Subir Dia ${day.day_number}`} onClick={() => moveDay(day.id, -1)}>↑</button>
              <button type="button" className="btn secondary small"
                disabled={busy || dayIndex === sortedDays.length - 1}
                aria-label={`Descer Dia ${day.day_number}`} onClick={() => moveDay(day.id, 1)}>↓</button>
              <button type="button" className="btn secondary small"
                onClick={() => { setEditingDay(day); setDayForm({ day_number: String(day.day_number), title: day.title, description: day.description }); }}>
                Editar dia
              </button>
              <button type="button" className="btn secondary small" disabled={busy}
                onClick={() => void duplicateDay(day)}>Duplicar dia</button>
              <button type="button" className="btn danger small" onClick={() => void removeDay(day)}>
                Excluir dia
              </button>
            </div>
            {day.description && <p className="muted small">{day.description}</p>}
            {(day.items ?? []).length === 0 && (
              <p className="muted small">Dia vazio por enquanto. Adicione a primeira videoaula, receita ou tarefa abaixo.</p>
            )}
            {(day.items ?? []).map((item, itemIndex) => {
              const thumb = item.image_url ?? item.video_cover_url ?? null;
              return (
                <div
                  className={`list-item${dragItem?.itemId === item.id ? " admin-ux-dragging" : ""}`}
                  key={item.id}
                  onDragOver={(event) => { if (dragItem?.dayId === day.id) event.preventDefault(); }}
                  onDrop={(event) => dropItem(event, day, item.id)}
                >
                  <span
                    className="admin-ux-drag-handle"
                    draggable={!busy}
                    title="Arraste para mudar a ordem"
                    aria-label={`Arrastar ${item.title}`}
                    onDragStart={(event) => { setDragItem({ dayId: day.id, itemId: item.id }); event.dataTransfer.effectAllowed = "move"; }}
                    onDragEnd={() => setDragItem(null)}
                  >⠿</span>
                  {thumb && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="admin-ux-thumb" src={thumb} alt="" />
                  )}
                  <div className="grow">
                    <strong>{itemIndex + 1}. {item.title}</strong>{" "}
                    <span className="badge admin-ux-badge-type">{ITEM_LABEL[item.item_type]}</span>
                    {item.is_preview && <span className="badge green">Aula liberada grátis</span>}
                    <div className="muted small">
                      {item.youtube_video_id ? `YouTube${item.youtube_channel ? ` · ${item.youtube_channel}` : ""}` : item.video_path ? "Com vídeo" : item.item_type === "video" ? "Sem vídeo ainda" : ""}
                      {item.image_path ? `${item.video_path ? " · " : ""}com foto` : ""}
                    </div>
                  </div>
                  <button type="button" className="btn secondary small" disabled={busy || itemIndex === 0}
                    aria-label={`Subir ${item.title}`} onClick={() => moveItem(day, item.id, -1)}>↑</button>
                  <button type="button" className="btn secondary small"
                    disabled={busy || itemIndex === (day.items ?? []).length - 1}
                    aria-label={`Descer ${item.title}`} onClick={() => moveItem(day, item.id, 1)}>↓</button>
                  {item.item_type === "video" && !item.is_preview && (
                    <button type="button" className="btn secondary small" disabled={busy} onClick={() => void setPreviewItem(item)}>Liberar grátis</button>
                  )}
                  <button type="button" className="btn secondary small" onClick={() => startEditItem(day, item)}>Editar</button>
                  <button type="button" className="btn secondary small" disabled={busy} onClick={() => void duplicateItem(day, item)}>Duplicar</button>
                  <button type="button" className="btn danger small" onClick={() => void removeItem(item)}>Excluir</button>
                </div>
              );
            })}
            <button type="button" className="btn small" onClick={() => startEditItem(day)}>
              <Icon name="plus" size={18} />Adicionar aula no Dia {day.day_number}
            </button>
          </section>
        ))}

        {itemDayId && (
          <section className="card panel" id="admin-ux-item-form">
            <h3>
              {editingItem ? "Editar conteúdo" : "Novo conteúdo"}
              {(() => {
                const day = sortedDays.find((row) => row.id === itemDayId);
                return day ? ` — Dia ${day.day_number}` : "";
              })()}
            </h3>
            <form className="form" onSubmit={saveItem}>
              <div className="form-row">
                <label>Tipo
                  <select value={itemForm.item_type}
                    onChange={(e) => setItemForm({ ...itemForm, item_type: e.target.value as ChallengeItemType })}>
                    <option value="video">Videoaula</option>
                    <option value="recipe">Receita</option>
                    <option value="task">Tarefa do dia</option>
                    <option value="text">Leitura / aviso</option>
                  </select>
                  <span className="muted small">O selo que a turma vê ao lado do título.</span>
                </label>
                <label>Título
                  <input required value={itemForm.title}
                    onChange={(e) => setItemForm({ ...itemForm, title: e.target.value })} />
                </label>
              </div>
              <label>{itemForm.item_type === "task" ? "O que fazer" : "Texto / explicação"}
                <textarea rows={3} value={itemForm.body}
                  onChange={(e) => setItemForm({ ...itemForm, body: e.target.value })} />
              </label>
              {itemForm.item_type === "recipe" && (
                <>
                  <label>Ingredientes (um por linha)
                    <textarea rows={4} value={itemForm.ingredients}
                      onChange={(e) => setItemForm({ ...itemForm, ingredients: e.target.value })} />
                  </label>
                  <label>Modo de preparo
                    <textarea rows={4} value={itemForm.preparation}
                      onChange={(e) => setItemForm({ ...itemForm, preparation: e.target.value })} />
                  </label>
                  <IngredientEditor value={ingredientRows} onChange={setIngredientRows} />
                </>
              )}
              {itemForm.item_type === "video" && (
                <>
                  <label>Link do YouTube da aula (pode ser não listado)
                    <input type="url" value={itemForm.youtube_link}
                      onChange={(e) => setItemForm({ ...itemForm, youtube_link: e.target.value })}
                      onBlur={(e) => void fetchYouTubeInfo(e.target.value)}
                      onPaste={(e) => {
                        const text = e.clipboardData.getData("text");
                        if (text) window.setTimeout(() => void fetchYouTubeInfo(text), 50);
                      }}
                      placeholder="Cole o link: título, capa e crédito vêm sozinhos" />
                    <span className="muted small">
                      Suba o vídeo no YouTube como não listado, cole o link aqui e a
                      aula toca dentro da Movah. Conferimos se ele toca incorporado
                      antes de salvar. Deixe vazio se for enviar o arquivo abaixo.
                    </span>
                  </label>
                  {ytInfo && (
                    <div className="admin-yt-preview">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={youTubeThumbnailUrl(ytInfo.id)} alt="" />
                      <span><strong>{ytInfo.title ?? "Videoaula"}</strong>
                        {ytInfo.channel && <small>Crédito: {ytInfo.channel}</small>}</span>
                    </div>
                  )}
                  <label>Duração da aula (minutos, opcional)
                    <input type="number" min={0} step="0.5" value={itemForm.duration_minutes}
                      onChange={(e) => setItemForm({ ...itemForm, duration_minutes: e.target.value })} />
                  </label>
                  <label className="checkbox">
                    <input type="checkbox" checked={itemForm.is_preview}
                      onChange={(e) => setItemForm({ ...itemForm, is_preview: e.target.checked })} />
                    Aula liberada grátis — vídeo de chamada que qualquer pessoa assiste antes de entrar (só uma por desafio; marcar esta troca a anterior)
                  </label>
                  <label>Ou envie o arquivo do vídeo
                    <input type="file" accept="video/*"
                      onChange={(e) => { setVideoFile(e.target.files?.[0] ?? null); setVideoCover(null); }} />
                    <span className="muted small">
                      {editingItem?.video_path && !videoFile
                        ? "Já tem vídeo. Escolha outro só se quiser trocar."
                        : "A aula que a turma assiste neste dia."}
                    </span>
                  </label>
                  {videoFile && (
                    <VideoCoverPicker
                      file={videoFile}
                      cover={videoCover}
                      disabled={busy}
                      onChange={setVideoCover}
                      onError={onError}
                    />
                  )}
                </>
              )}
              <label>Foto (receita, exercício, exemplo)
                <FramedFileInput aspect={16 / 9} title="Enquadre a foto do conteúdo" onChange={setImageFile} onError={onError} />
                <span className="muted small">Vira a capinha deste conteúdo na lista do dia.</span>
              </label>
              <div className="row">
                <button className="btn" disabled={busy}>{busy ? "Salvando..." : editingItem ? "Salvar conteúdo" : "Adicionar conteúdo"}</button>
                <button type="button" className="btn secondary" onClick={() => { setItemDayId(""); setEditingItem(null); }}>
                  Fechar
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="card panel">
          <h3>Participantes ({participants.filter((row) => row.status === "active").length} ativos)</h3>
          <p className="muted small">
            Quem tem acesso ao desafio. Dá para liberar alguém de cortesia pelo @usuário,
            sem pagamento: a pessoa entra no desafio e no grupo da turma, é avisada,
            e fica registrado quem liberou. Tirar o acesso encerra as aulas e o grupo.
          </p>
          <form className="form" onSubmit={addParticipantByUsername}>
            <label>Adicionar pessoa de cortesia pelo @usuário
              <input value={addUsername} onChange={(e) => setAddUsername(e.target.value)}
                placeholder="@usuario" />
            </label>
            <button className="btn secondary small">Liberar acesso de cortesia</button>
          </form>
          {participants.map((row) => (
            <div className="list-item" key={row.user_id}>
              <div className="grow">
                <strong>@{row.username}</strong>
                <span className="muted small">
                  {" "}{row.display_name} · {{
                    active: "dentro", left: "saiu por vontade própria",
                    revoked: "acesso tirado", refunded: "reembolsado",
                  }[row.status] ?? row.status}
                  {" · "}{{
                    free: "entrou grátis", payment: "pagou",
                    admin: "cortesia da Movah",
                  }[row.source] ?? row.source}
                  {row.granted_by_username
                    ? ` · liberado por @${row.granted_by_username}`
                    : ""}
                </span>
              </div>
              {row.status === "active" || row.status === "left" ? (
                <>
                  {row.status === "left" && (
                    <button type="button" className="btn secondary small"
                      onClick={() => void setParticipant(row.user_id, true, row.username)}>
                      Liberar de novo
                    </button>
                  )}
                  <button type="button" className="btn danger small"
                    onClick={() => void setParticipant(row.user_id, false, row.username)}>
                    Tirar acesso
                  </button>
                </>
              ) : (
                <button type="button" className="btn secondary small"
                  onClick={() => void setParticipant(row.user_id, true, row.username)}>
                  Liberar acesso
                </button>
              )}
            </div>
          ))}
        </section>
      </div>
    </Modal>
  );
}
