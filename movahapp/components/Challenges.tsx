"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Accordion } from "@/components/Accordion";
import { CoursePlatform } from "@/components/CoursePlatform";
import { youTubeLessonEmbedUrl, youTubeThumbnailUrl } from "@/lib/youtube";
import { ShoppingListLauncher, type ShoppingScope } from "@/components/ShoppingList";
import {
  formatQuantity,
  ingredientsFromFreeText,
  type RecipeForList,
} from "@/lib/shoppingList";
import { ConsumerRightsBlock, PixTrustBlock } from "@/components/CommerceInfo";
import { Icon } from "@/components/icons";
import { Avatar, Empty, Loading, ProfileName, SignedImage, VideoThumb } from "@/components/ui";
import { friendlyErrorMessage } from "@/lib/auth";
import {
  challengeDateLabel,
  challengeHasEnded,
  challengeHasPrize,
  challengeSpotsLabel,
  loadChallengeContent,
  loadChallengePreview,
  loadChallengeRanking,
  loadChallengeWinners,
  loadChallenges,
} from "@/lib/challenges";
import {
  PAYMENT_BUYER_COLUMNS,
  cancelMyManualPixRequest,
  challengeWhatsappMessage,
  createChallengeWhatsappRequest,
  isPaymentPending,
  isValidSalesWhatsapp,
  isWhatsappSalesActive,
  loadPlatformSettings,
  reportManualPixPaid,
  reserveWhatsappPopup,
  salesInactiveReason,
  sendWhatsappPopup,
} from "@/lib/commerce";
import { recordSalesInterest } from "@/lib/sales";
import { loadPrograms } from "@/lib/data";
import { formatMoney, getSupabase } from "@/lib/supabase";
import type {
  Challenge,
  ChallengeDay,
  ChallengeItem,
  ChallengeRankingRow,
  Payment,
  PlatformSettings,
  Profile,
  TrainingProgram,
} from "@/lib/types";

function errorMessage(err: unknown): string {
  console.error("[Movah]", err);
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

const ITEM_LABEL: Record<ChallengeItem["item_type"], string> = {
  video: "Videoaula",
  recipe: "Receita",
  task: "Tarefa do dia",
  text: "Leitura",
};
const ITEM_ICON: Record<ChallengeItem["item_type"], "video" | "flame" | "checkCircle" | "file"> = {
  video: "video",
  recipe: "flame",
  task: "checkCircle",
  text: "file",
};


/** Trilho arrastável: dedo no celular, arrastar com o mouse e setas
 *  no computador. Arrastar não dispara o clique do card. */
function CarouselTrack({ label, children }: { label: string; children: import("react").ReactNode }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startScroll: number; moved: boolean } | null>(null);
  const scrollBy = (direction: 1 | -1) => {
    trackRef.current?.scrollBy({ left: direction * 320, behavior: "smooth" });
  };
  return (
    <div className="challenges-track-wrap">
      <button type="button" className="carousel-arrow" aria-label={`Ver ${label} anteriores`} onClick={() => scrollBy(-1)}>‹</button>
      <div
        ref={trackRef}
        className="challenges-track"
        onPointerDown={(event) => {
          if (event.pointerType !== "mouse") return;
          const track = trackRef.current;
          if (!track) return;
          dragRef.current = { startX: event.clientX, startScroll: track.scrollLeft, moved: false };
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          const track = trackRef.current;
          if (!drag || !track || event.pointerType !== "mouse") return;
          const delta = event.clientX - drag.startX;
          if (Math.abs(delta) > 6) drag.moved = true;
          if (drag.moved) track.scrollLeft = drag.startScroll - delta;
        }}
        onPointerUp={() => { window.setTimeout(() => { dragRef.current = null; }, 0); }}
        onPointerLeave={() => { dragRef.current = null; }}
        onClickCapture={(event) => {
          if (dragRef.current?.moved) {
            event.preventDefault();
            event.stopPropagation();
            dragRef.current = null;
          }
        }}
      >
        {children}
      </div>
      <button type="button" className="carousel-arrow" aria-label={`Ver mais ${label}`} onClick={() => scrollBy(1)}>›</button>
    </div>
  );
}

/** Carrossel de desafios logo abaixo dos stories (só com desafio real). */
export function ChallengesCarousel({ onOpen }: { onOpen: (challengeId: string) => void }) {
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  useEffect(() => {
    let cancelled = false;
    loadChallenges()
      .then((rows) => {
        if (!cancelled) {
          setChallenges(rows.filter((row) => row.status === "published"));
        }
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  if (!challenges.length) return null;
  return (
    <section className="challenges-carousel" aria-label="Desafios da Movah">
      <div className="challenges-carousel-head">
        <h2><Icon name="flame" size={20} /> Desafios</h2>
        <span className="muted small">Participe com a turma</span>
      </div>
      <CarouselTrack label="desafios">
        {challenges.map((challenge) => (
          <button
            key={challenge.id}
            type="button"
            className="challenge-card-mini"
            onClick={() => onOpen(challenge.id)}
          >
            <span className="challenge-card-cover">
              {challenge.cover_url ? (
                <SignedImage
                  bucket={challenge.is_example ? undefined : "program-media"}
                  path={challenge.is_example ? undefined : challenge.cover_path}
                  url={challenge.cover_url}
                  alt=""
                  transformWidth={640}
                  width={640}
                  height={400}
                />
              ) : (
                <span className="challenge-card-fallback">MOVAH</span>
              )}
              <span className="challenge-card-price">
                {challenge.is_example
                  ? "Exemplo"
                  : challenge.my_status === "active"
                    ? "Você está dentro"
                    : challenge.price_cents === 0
                      ? "Grátis"
                      : formatMoney(challenge.price_cents, challenge.currency)}
              </span>
            </span>
            <strong>{challenge.title}</strong>
            <span className="muted small">
              {challenge.duration_days} dias
              {challengeDateLabel(challenge) ? ` · ${challengeDateLabel(challenge)}` : ""}
            </span>
            {challengeSpotsLabel(challenge) && (
              <span className="challenge-spots">{challengeSpotsLabel(challenge)}</span>
            )}
            {challengeHasPrize(challenge) && (
              <span className="challenge-prize-line">
                <Icon name="trophy" size={15} /> Prêmio: {challenge.prize_title}
              </span>
            )}
          </button>
        ))}
      </CarouselTrack>
    </section>
  );
}

/** Carrossel de programas em destaque no feed, mesmo tamanho dos desafios. */
export function ProgramsCarousel({ meId, onOpen }: { meId: string; onOpen: (programId: string) => void }) {
  const [programs, setPrograms] = useState<TrainingProgram[]>([]);
  useEffect(() => {
    let cancelled = false;
    loadPrograms(meId)
      .then((rows) => {
        if (!cancelled) setPrograms(rows.filter((row) => row.status === "published"));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [meId]);
  if (!programs.length) return null;
  return (
    <section className="challenges-carousel" aria-label="Programas da Movah">
      <div className="challenges-carousel-head">
        <h2><Icon name="dumbbell" size={20} /> Programas</h2>
        <span className="muted small">Treine no seu ritmo</span>
      </div>
      <CarouselTrack label="programas">
        {programs.map((program) => (
          <button
            key={program.id}
            type="button"
            className="challenge-card-mini"
            onClick={() => onOpen(program.id)}
          >
            <span className="challenge-card-cover">
              {program.cover_url ? (
                <SignedImage
                  bucket={program.is_example ? undefined : "program-media"}
                  path={program.is_example ? undefined : program.cover_path}
                  url={program.cover_url}
                  alt=""
                  transformWidth={480}
                  width={480}
                  height={360}
                />
              ) : (
                <span className="challenge-card-fallback">MOVAH</span>
              )}
              <span className="challenge-card-price">
                {program.is_example
                  ? "Exemplo"
                  : program.enrolled
                    ? "Você tem acesso"
                    : program.price_cents === 0
                      ? "Grátis"
                      : formatMoney(program.price_cents, program.currency)}
              </span>
            </span>
            <strong>{program.title}</strong>
            <span className="muted small">
              {program.duration_days ? `${program.duration_days} dias` : program.level}
              {program.duration_days && program.level ? ` · ${program.level}` : ""}
            </span>
          </button>
        ))}
      </CarouselTrack>
    </section>
  );
}

export function ChallengesView({
  me,
  initialChallengeId,
  onNotice,
  onError,
  onOpenConversation,
  backBar,
}: {
  me: Profile;
  initialChallengeId?: string | null;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onOpenConversation: (conversationId: string) => void;
  backBar?: import("react").ReactNode;
}) {
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(initialChallengeId ?? null);
  const initialHandledRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const rows = await loadChallenges();
      setChallenges(rows);
      if (initialChallengeId && !initialHandledRef.current) {
        initialHandledRef.current = true;
        if (!rows.some((row) => row.id === initialChallengeId)) {
          setSelectedId(null);
          onNotice("O desafio divulgado não está mais disponível.");
        }
      }
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [initialChallengeId, onError, onNotice]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const selected = challenges.find((row) => row.id === selectedId) ?? null;
  if (selected) {
    return (
      <ChallengeDetail
        key={selected.id}
        me={me}
        challenge={selected}
        onBack={() => { setSelectedId(null); void load(); }}
        onNotice={onNotice}
        onError={onError}
        onOpenConversation={onOpenConversation}
        onChanged={() => void load()}
      />
    );
  }

  return (
    <div className="list">
      {backBar}
      <section className="card panel">
        <h1>Desafios</h1>
      </section>
      {loading ? <Loading inline /> : challenges.length === 0 ? (
        <Empty title="Nenhum desafio aberto ainda">
          <p>{me.role === "admin"
            ? "Crie o primeiro desafio no Admin, em Anúncios e leads → Desafios, e publique para ele aparecer aqui e no feed."
            : "Quando a Movah abrir um desafio, ele aparece aqui e logo abaixo dos stories no início."}</p>
        </Empty>
      ) : (
        <section className="cards-grid">
          {challenges.map((challenge) => (
            <article className="card program-card" key={challenge.id}>
              <div className="cover">
                {challenge.cover_url ? (
                  <SignedImage
                    bucket={challenge.is_example ? undefined : "program-media"}
                    path={challenge.is_example ? undefined : challenge.cover_path}
                    url={challenge.cover_url}
                    alt={challenge.title}
                    transformWidth={720}
                    width={720}
                    height={480}
                  />
                ) : "MOVAH"}
              </div>
              <div className="card-body">
                <div className="row" style={{ flexWrap: "wrap" }}>
                  <span className="badge">{challenge.duration_days} dias</span>
                  {challengeDateLabel(challenge) && (
                    <span className="badge">{challengeDateLabel(challenge)}</span>
                  )}
                  {challenge.my_status === "active" && (
                    <span className="badge green">Você está dentro</span>
                  )}
                  {challenge.my_status === "left" && (
                    <span className="badge">
                      {challenge.my_can_return ? "Você saiu — pode voltar sem pagar" : "Você saiu"}
                    </span>
                  )}
                  {challenge.status === "archived" && challenge.my_status === "active" && (
                    <span className="badge">Encerrado — seu acesso continua</span>
                  )}
                  {challenge.is_example && <span className="badge">Exemplo</span>}
                  {challenge.status === "draft" && <span className="badge">Rascunho (só admin vê)</span>}
                  {challengeHasPrize(challenge) && (
                    <span className="badge challenge-prize-badge">
                      <Icon name="trophy" size={14} /> Com prêmio
                    </span>
                  )}
                </div>
                <h2 style={{ margin: 0 }}>{challenge.title}</h2>
                {challengeHasPrize(challenge) && (
                  <span className="challenge-prize-line">
                    <Icon name="trophy" size={15} /> Prêmio: {challenge.prize_title}
                    {challenge.prize_winners_count
                      ? ` · ${challenge.prize_winners_count} ${challenge.prize_winners_count === 1 ? "ganhador(a)" : "ganhadores"}`
                      : ""}
                  </span>
                )}
                {challenge.subtitle && <p className="muted" style={{ margin: 0 }}>{challenge.subtitle}</p>}
                <div className="price">
                  {challenge.price_cents === 0 ? "Grátis" : formatMoney(challenge.price_cents, challenge.currency)}
                </div>
                <span className="muted small">
                  {challenge.is_example
                    ? "Não está à venda"
                    : (challenge.participants_count ?? 0) > 0
                    ? `${challenge.participants_count} ${challenge.participants_count === 1 ? "pessoa participando" : "pessoas participando"}`
                      : "Seja a primeira pessoa a entrar"}
                  {!challenge.is_example && challengeSpotsLabel(challenge) ? ` · ${challengeSpotsLabel(challenge)}` : ""}
                </span>
                <button className="btn" onClick={() => setSelectedId(challenge.id)}>
                  <Icon name="eye" size={19} />
                  {challenge.my_status === "active" ? "Abrir meu desafio" : challenge.my_status === "left" ? "Voltar ao desafio" : "Ver desafio"}
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}

function ChallengeDetail({
  me,
  challenge,
  onBack,
  onNotice,
  onError,
  onOpenConversation,
  onChanged,
}: {
  me: Profile;
  challenge: Challenge;
  onBack: () => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onOpenConversation: (conversationId: string) => void;
  onChanged: () => void;
}) {
  const isParticipant = challenge.my_status === "active";
  const hasLeft = challenge.my_status === "left";
  const canReturn = Boolean(challenge.my_can_return);
  const isAdminPreview = !isParticipant && me.role === "admin";
  const canViewContent = isParticipant || isAdminPreview;
  const todayIso = new Date().toLocaleDateString("en-CA");
  const startsInFuture = Boolean(challenge.starts_on && challenge.starts_on > todayIso);
  const startsOnLabel = challenge.starts_on
    ? new Date(`${challenge.starts_on}T12:00:00`).toLocaleDateString("pt-BR", {
        day: "2-digit", month: "long", year: "numeric",
      })
    : null;
  const [days, setDays] = useState<ChallengeDay[]>([]);
  const [previewItem, setPreviewItem] = useState<ChallengeItem | null>(null);
  const [ranking, setRanking] = useState<ChallengeRankingRow[]>([]);
  const [winners, setWinners] = useState<ChallengeRankingRow[]>([]);
  const hasPrize = challengeHasPrize(challenge);
  const ended = challengeHasEnded(challenge);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [pendingPayment, setPendingPayment] = useState<Payment | null>(null);
  const [couponCode, setCouponCode] = useState("");
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const interestSentRef = useRef(false);

  const load = useCallback(async () => {
    try {
      // Ganhadores: só depois de encerrar; o banco calcula dos
      // dados reais e decide quem pode ver o resultado.
      const winnersPromise = hasPrize && ended
        ? loadChallengeWinners(challenge.id)
            .then((result) => result.winners)
            .catch(() => [] as ChallengeRankingRow[])
        : Promise.resolve([] as ChallengeRankingRow[]);
      if (canViewContent && !startsInFuture) {
        const [content, rankingRows, winnerRows] = await Promise.all([
          loadChallengeContent(challenge.id, me.id),
          loadChallengeRanking(challenge.id).catch(() => [] as ChallengeRankingRow[]),
          winnersPromise,
        ]);
        setDays(content);
        setRanking(rankingRows);
        setWinners(winnerRows);
        setPreviewItem(null);
      } else {
        // Quem não entrou (ou pré-venda) vê só a vitrine e a
        // videoaula de chamada liberada. Cronograma e títulos
        // das aulas ficam fechados no banco até participar —
        // gratuito entra na hora, pago após o pagamento confirmado.
        const [preview, winnerRows] = await Promise.all([
          loadChallengePreview(challenge.id).catch(() => null),
          winnersPromise,
        ]);
        setDays([]);
        setPreviewItem(preview);
        setWinners(winnerRows);
      }
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [challenge.id, canViewContent, startsInFuture, me.id, onError, hasPrize, ended]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (interestSentRef.current || canViewContent || challenge.is_example) return;
    interestSentRef.current = true;
    void recordSalesInterest("challenge", challenge.id, null, "view").catch(() => undefined);
  }, [challenge.id, challenge.is_example, canViewContent]);

  useEffect(() => {
    let cancelled = false;
    async function loadSales() {
      const [salesSettings, pendingResult] = await Promise.all([
        loadPlatformSettings(),
        getSupabase().from("payments").select(PAYMENT_BUYER_COLUMNS)
          .eq("user_id", me.id)
          .eq("challenge_id", challenge.id)
          .eq("provider", "manual_whatsapp")
          .eq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (cancelled) return;
      setSettings(salesSettings);
      setPendingPayment((pendingResult.data as Payment | null) ?? null);
    }
    void loadSales();
    return () => { cancelled = true; };
  }, [challenge.id, me.id]);

  async function joinFree() {
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("join_free_challenge", {
        target_challenge_id: challenge.id,
      });
      if (error) throw error;
      onNotice("Você entrou no desafio! Bom desafio pra você.");
      onChanged();
      const conversationId = (data as { conversation_id?: string } | null)?.conversation_id;
      if (conversationId) onOpenConversation(conversationId);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function buyByWhatsapp() {
    const popup = reserveWhatsappPopup();
    setBusy(true);
    try {
      const result = await createChallengeWhatsappRequest(
        challenge.id,
        couponCode.trim() || undefined,
      );
      setSettings(result.settings);
      setPendingPayment(result.payment);
      sendWhatsappPopup(popup, result.settings, challengeWhatsappMessage(me, result, result.settings));
      onNotice(
        result.reused
          ? `Você já tinha a solicitação ${result.payment.request_code} aguardando. Reabrimos a conversa no WhatsApp.`
          : `Solicitação ${result.payment.request_code} criada. Conclua o Pix na conversa; você entra no desafio após a Movah confirmar.`,
      );
    } catch (err) {
      popup?.close();
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function reportPaid() {
    if (!pendingPayment) return;
    if (!window.confirm(
      "Você já pagou o Pix desta solicitação?\n\nVamos avisar a Movah para conferir o dinheiro na conta. " +
      "Você entra no desafio depois dessa conferência — guarde o comprovante.",
    )) return;
    setBusy(true);
    try {
      const result = await reportManualPixPaid(pendingPayment.id);
      setPendingPayment(result.payment);
      onNotice(
        result.expired
          ? "Esta solicitação expirou. Se você pagou, fale com a Movah no WhatsApp oficial com o código e o comprovante."
          : result.already_reported
            ? "Você já tinha avisado que pagou. A Movah vai conferir na conta e confirmar."
            : "Aviso enviado! A Movah vai conferir o Pix na conta e liberar sua entrada.",
      );
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function cancelRequest() {
    if (!pendingPayment) return;
    if (pendingPayment.buyer_paid_reported_at) {
      onError("Você avisou que já pagou: para não perder o valor, o cancelamento agora é combinado com a Movah no WhatsApp oficial, tratando a devolução do Pix.");
      return;
    }
    if (!window.confirm(`Cancelar a solicitação ${pendingPayment.request_code}?\n\nVocê pode fazer uma nova solicitação quando quiser.`)) return;
    setBusy(true);
    try {
      const result = await cancelMyManualPixRequest(pendingPayment.id);
      setPendingPayment(null);
      onNotice(result.expired ? "Esta solicitação já tinha expirado." : "Solicitação cancelada. Você pode entrar de novo quando quiser.");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function openGroup() {
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("join_challenge_group", {
        target_challenge_id: challenge.id,
      });
      if (error) throw error;
      if (data) onOpenConversation(String(data));
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function leaveChallenge() {
    const guaranteedReturn = challenge.my_source === "payment" || challenge.my_source === "admin";
    const explanation = guaranteedReturn
      ? "Você perde o acesso às aulas e sai do grupo da turma. Seu progresso fica guardado " +
        "e você pode voltar depois sem pagar de novo. " +
        "Sair não é reembolso: devolução do Pix segue as regras de compra, combinada com a Movah."
      : challenge.price_cents > 0
        ? "Você perde o acesso às aulas e sai do grupo da turma. Seu progresso fica guardado, " +
          "mas, como você entrou sem pagar e o desafio é pago, voltar depois exige o pagamento."
        : "Você perde o acesso às aulas e sai do grupo da turma. Seu progresso fica guardado " +
          "e você pode voltar quando quiser, se o desafio ainda estiver aberto e houver vaga.";
    if (!window.confirm(`Sair do desafio "${challenge.title}"?\n\n${explanation}`)) return;
    setBusy(true);
    try {
      const { error } = await getSupabase().rpc("leave_challenge", {
        target_challenge_id: challenge.id,
      });
      if (error) throw error;
      onNotice("Você saiu do desafio. Seu progresso ficou guardado.");
      onChanged();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function returnToChallenge() {
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("return_to_challenge", {
        target_challenge_id: challenge.id,
      });
      if (error) throw error;
      onNotice("Você voltou ao desafio, sem pagar de novo. Seu progresso está aqui.");
      onChanged();
      const conversationId = (data as { conversation_id?: string } | null)?.conversation_id;
      if (conversationId) onOpenConversation(conversationId);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleCheckin(item: ChallengeItem) {
    const supabase = getSupabase();
    const query = item.done
      ? supabase.from("challenge_checkins").delete().eq("user_id", me.id).eq("item_id", item.id)
      : supabase.from("challenge_checkins").insert({
          user_id: me.id,
          item_id: item.id,
          challenge_id: challenge.id,
        });
    const { error } = await query;
    if (error) {
      onError(errorMessage(error));
      return;
    }
    onNotice(item.done ? "Desmarcado." : "Feito! Continue assim.");
    setDays((current) => current.map((day) => ({
      ...day,
      items: (day.items ?? []).map((row) =>
        row.id === item.id ? { ...row, done: !item.done } : row),
    })));
    onChanged();
  }

  const allItems = days.flatMap((day) => day.items ?? []);
  const recipeForList = (item: ChallengeItem): RecipeForList => ({
    id: item.id,
    title: item.title,
    ingredients: item.recipe_ingredients?.length
      ? item.recipe_ingredients
      : ingredientsFromFreeText(item.ingredients),
  });
  const dayRecipes = (day: ChallengeDay) =>
    (day.items ?? []).filter((item) => item.item_type === "recipe").map(recipeForList);
  const shoppingScopes: ShoppingScope[] = [];
  if (canViewContent && !startsInFuture) {
    const sortedDays = [...days].sort((a, b) => a.day_number - b.day_number);
    for (const day of sortedDays) {
      const recipes = dayRecipes(day);
      if (recipes.length) {
        shoppingScopes.push({
          id: `day-${day.id}`,
          label: `Dia ${day.day_number} — ${day.title}`,
          recipes,
        });
      }
    }
    for (let start = 0; start < sortedDays.length; start += 7) {
      const week = sortedDays.slice(start, start + 7);
      const recipes = week.flatMap(dayRecipes);
      if (recipes.length && week.length > 1) {
        shoppingScopes.push({
          id: `week-${start / 7 + 1}`,
          label: `Semana ${start / 7 + 1} (dias ${week[0].day_number} a ${week[week.length - 1].day_number})`,
          recipes,
        });
      }
    }
    const allRecipes = sortedDays.flatMap(dayRecipes);
    if (allRecipes.length) {
      shoppingScopes.push({ id: "all", label: "Desafio inteiro", recipes: allRecipes });
    }
  }
  const spotsLabel = challengeSpotsLabel(challenge);
  const soldOut = spotsLabel === "Vagas acabaram" && !isParticipant;

  return (
    <div className="list">
      <button className="btn secondary" onClick={onBack} style={{ justifySelf: "start" }}>
        <Icon name="back" size={19} />Voltar aos desafios
      </button>
      <section className="card program-card">
        <div className="cover">
          {challenge.cover_url ? (
            <SignedImage
              bucket={challenge.is_example ? undefined : "program-media"}
              path={challenge.is_example ? undefined : challenge.cover_path}
              url={challenge.cover_url}
              alt={challenge.title}
              transformWidth={1080}
              width={1080}
              height={720}
              eager
            />
          ) : "MOVAH"}
        </div>
        <div className="card-body">
          <div className="row" style={{ flexWrap: "wrap" }}>
            <span className="badge">{challenge.duration_days} dias</span>
            {challengeDateLabel(challenge) && <span className="badge">{challengeDateLabel(challenge)}</span>}
            {(challenge.participants_count ?? 0) > 0 && (
              <span className="badge">{challenge.participants_count} participando</span>
            )}
            {spotsLabel && <span className="badge">{spotsLabel}</span>}
            {challenge.is_example && <span className="badge">Exemplo</span>}
            {isParticipant && !challenge.is_example && <span className="badge green">Você está dentro</span>}
            {hasLeft && <span className="badge">Você saiu deste desafio</span>}
            {isAdminPreview && <span className="badge">Prévia do admin — você não está participando</span>}
            {startsInFuture && startsOnLabel && <span className="badge">Pré-venda · começa em {startsOnLabel}</span>}
          </div>
          <h1 style={{ margin: 0 }}>{challenge.title}</h1>
          {challenge.subtitle && <p className="muted">{challenge.subtitle}</p>}
          {challenge.is_example && (
            <p className="muted small" role="note" style={{ margin: 0 }}>
              <strong>Exemplo</strong> — preço ilustrativo, não está à venda.
            </p>
          )}
          {challenge.description && (
            <Accordion
              title="Sobre o desafio"
              summary={`${challenge.description.trim().slice(0, 90)}${challenge.description.trim().length > 90 ? "…" : ""}`}
            >
              <p className="caption">{challenge.description}</p>
            </Accordion>
          )}
          {hasPrize && <ChallengePrizeBlock challenge={challenge} ended={ended} />}
          <div className="challenge-inside-summary">
            <span><Icon name="video" size={18} /> {challenge.videos_count ?? 0} videoaulas</span>
            <span><Icon name="flame" size={18} /> {challenge.recipes_count ?? 0} receitas</span>
            <span><Icon name="checkCircle" size={18} /> {challenge.tasks_count ?? 0} tarefas</span>
            <span><Icon name="users" size={18} /> Grupo da turma</span>
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            Sem promessa de resultado; não substitui um profissional de saúde.
          </p>
          {startsInFuture && startsOnLabel && (
            <div className="notice" role="note">
              <strong>Pré-venda:</strong> este desafio começa em <strong>{startsOnLabel}</strong>.
              {isParticipant
                ? " Sua vaga já está garantida — as videoaulas, receitas e tarefas abrem nessa data, e é a partir dela que dá para marcar os itens como feitos."
                : " Você já pode garantir sua vaga agora; as videoaulas, receitas e tarefas abrem na data de início."}
            </div>
          )}
          {isAdminPreview && (
            <div className="notice" role="note">
              Você está vendo o conteúdo como <strong>admin</strong>, sem participar do desafio:
              por isso não há botão de marcar como feito aqui.
              {challenge.price_cents === 0 && !challenge.is_example
                ? " Se quiser participar de verdade, toque em Participar grátis abaixo."
                : " Para entrar como participante, adicione sua conta em Admin → Desafios → Cronograma e aulas → participantes."}
            </div>
          )}

          {challenge.is_example && me.role !== "admin" ? (
            <button className="btn" disabled>Exemplo — não está à venda</button>
          ) : isAdminPreview ? (
            <div className="list">
              {challenge.price_cents === 0 && !challenge.is_example && (
                <button className="btn" onClick={() => void joinFree()} disabled={busy || soldOut || me.is_suspended}>
                  {busy ? "Entrando..." : soldOut ? "Vagas acabaram" : "Participar grátis (entrar de verdade)"}
                </button>
              )}
              <ShoppingListLauncher
                userId={me.id}
                sourceType="challenge"
                sourceId={challenge.id}
                sourceTitle={challenge.title}
                scopes={shoppingScopes}
                onNotice={onNotice}
                onError={onError}
              />
            </div>
          ) : ended && hasPrize && !isParticipant ? (
            <div className="notice" role="note">
              Este desafio já terminou e não aceita novas entradas.
              {pendingPayment && isPaymentPending(pendingPayment)
                ? ` Se você pagou a solicitação ${pendingPayment.request_code}, fale com a Movah no WhatsApp oficial com o código e o comprovante.`
                : " Veja quem ganhou logo abaixo."}
            </div>
          ) : isParticipant ? (
            <div className="list">
              <button className="btn" onClick={() => void openGroup()} disabled={busy}>
                <Icon name="users" size={19} />Conversar com a turma
              </button>
              <button className="btn danger secondary" onClick={() => void leaveChallenge()} disabled={busy}>
                {busy ? "Saindo..." : "Sair do desafio"}
              </button>
              <ShoppingListLauncher
                userId={me.id}
                sourceType="challenge"
                sourceId={challenge.id}
                sourceTitle={challenge.title}
                scopes={shoppingScopes}
                onNotice={onNotice}
                onError={onError}
              />
            </div>
          ) : hasLeft && canReturn ? (
            <div className="list">
              <p className="muted small" style={{ margin: 0 }}>
                Você saiu deste desafio, mas seu acesso e seu progresso ficaram guardados.
                Pode voltar sem pagar de novo.
              </p>
              <button className="btn" onClick={() => void returnToChallenge()} disabled={busy}>
                {busy ? "Voltando..." : "Voltar ao desafio sem pagar de novo"}
              </button>
            </div>
          ) : challenge.price_cents === 0 ? (
            <div className="list">
              {hasLeft && (
                <p className="muted small" style={{ margin: 0 }}>
                  Você saiu deste desafio. Seu progresso ficou guardado: é só voltar.
                </p>
              )}
              <button className="btn" onClick={() => void joinFree()} disabled={busy || soldOut || me.is_suspended}>
                {busy ? "Entrando..." : soldOut ? "Vagas acabaram" : hasLeft ? "Voltar ao desafio grátis" : "Participar grátis"}
              </button>
            </div>
          ) : (
            <div className="list">
              <div className="price">
                {pendingPayment && isPaymentPending(pendingPayment)
                  ? <>{formatMoney(pendingPayment.amount_cents, pendingPayment.currency)} <span className="muted small">(valor da sua solicitação {pendingPayment.request_code})</span></>
                  : formatMoney(challenge.price_cents, challenge.currency)}
              </div>
              {isWhatsappSalesActive(settings)
                || (pendingPayment && isPaymentPending(pendingPayment)
                    && isValidSalesWhatsapp(pendingPayment.sales_whatsapp_number_snapshot)) ? (
                <>
                  <PixTrustBlock
                    settings={settings}
                    amountCents={pendingPayment && isPaymentPending(pendingPayment)
                      ? pendingPayment.amount_cents
                      : challenge.price_cents}
                    currency={challenge.currency}
                    expiresAt={pendingPayment && isPaymentPending(pendingPayment) ? pendingPayment.pix_expires_at : null}
                    snapshotNumber={pendingPayment?.sales_whatsapp_number_snapshot}
                    snapshotRecipient={pendingPayment?.pix_recipient_name_snapshot}
                    awaitingReview={Boolean(pendingPayment?.buyer_paid_reported_at)}
                    discountCents={pendingPayment && isPaymentPending(pendingPayment)
                      ? pendingPayment.discount_cents ?? 0
                      : 0}
                    couponPending={Boolean(couponCode.trim())
                      && !(pendingPayment && isPaymentPending(pendingPayment))}
                  />
                  {!(pendingPayment && isPaymentPending(pendingPayment)) && (
                    <label className="coupon-field">
                      Tem cupom de desconto?
                      <input
                        value={couponCode}
                        onChange={(event) => setCouponCode(event.target.value.toUpperCase())}
                        placeholder="Digite o código do cupom"
                        autoCapitalize="characters"
                      />
                    </label>
                  )}
                  <button
                    className="btn whatsapp-btn"
                    onClick={() => void buyByWhatsapp()}
                    disabled={busy || soldOut || me.is_suspended}
                  >
                    {busy
                      ? "Criando solicitação..."
                      : soldOut
                        ? "Vagas acabaram"
                        : pendingPayment && isPaymentPending(pendingPayment)
                          ? "Continuar compra pelo WhatsApp"
                          : "Entrar pelo WhatsApp (Pix)"}
                  </button>
                  <p className="muted small" style={{ margin: 0 }}>
                    Pagamento via Pix na conversa com {settings?.sales_whatsapp_display_name || "a Movah"}.
                    {pendingPayment && isPaymentPending(pendingPayment)
                      ? ` Sua solicitação ${pendingPayment.request_code} está aguardando confirmação; você ainda não entrou no desafio.`
                      : " Criamos um código de solicitação e você entra no desafio depois que a Movah conferir o Pix na conta e confirmar."}
                  </p>
                  {pendingPayment && isPaymentPending(pendingPayment) && (
                    <div className="row" style={{ flexWrap: "wrap" }}>
                      {!pendingPayment.buyer_paid_reported_at ? (
                        <button className="btn secondary small" disabled={busy} onClick={() => void reportPaid()}>
                          <Icon name="checkCircle" size={18} />Já paguei
                        </button>
                      ) : (
                        <span className="badge green">Você avisou que pagou — aguardando conferência, sem expiração</span>
                      )}
                      {!pendingPayment.buyer_paid_reported_at && (
                        <button className="btn danger small" disabled={busy} onClick={() => void cancelRequest()}>
                          Cancelar solicitação
                        </button>
                      )}
                    </div>
                  )}
                  <ConsumerRightsBlock settings={settings} />
                </>
              ) : (
                <div className="notice">
                  {salesInactiveReason(settings) ?? "As vendas pelo WhatsApp ainda não foram ativadas pela Movah."}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {hasPrize && ended && !loading && (
        <section className="card panel challenge-winners" aria-label="Ganhadores do desafio">
          <h2 style={{ marginTop: 0 }}>
            <Icon name="trophy" size={22} /> Ganhadores
          </h2>
          <p className="muted small">
            Resultado pelo ranking de participação (itens feitos no desafio),
            sem sorteio. Prêmio: <strong>{challenge.prize_title}</strong>.
          </p>
          {winners.length === 0 ? (
            <p className="muted">
              Ninguém marcou item neste desafio, então não houve ganhador(a) desta vez.
            </p>
          ) : (
            <div className="list">
              {winners.map((row) => (
                <div className="list-item challenge-winner-row" key={row.user_id}>
                  <strong className="challenge-rank-position">
                    <Icon name="trophy" size={18} /> {row.position ?? ""}º
                  </strong>
                  <Avatar
                    profile={{
                      id: row.user_id,
                      username: row.username,
                      display_name: row.display_name,
                      avatar_path: row.avatar_path,
                      avatar_url: row.avatar_url,
                    } as Profile}
                    size={44}
                  />
                  <div className="grow">
                    <ProfileName profile={{ id: row.user_id, username: row.username }}><strong>{row.display_name || `@${row.username}`}</strong></ProfileName>
                    <div className="muted small"><ProfileName profile={{ id: row.user_id, username: row.username }}>@{row.username}</ProfileName></div>
                  </div>
                  <span className="badge challenge-prize-badge">
                    {row.points ?? row.checkins} {(row.points ?? row.checkins) === 1 ? "ponto" : "pontos"}
                  </span>
                </div>
              ))}
            </div>
          )}
          <p className="muted small" style={{ marginBottom: 0 }}>
            A entrega do prêmio segue as regras da premiação, combinada com a Movah.
          </p>
        </section>
      )}

      {!loading && previewItem && (!canViewContent || startsInFuture) && (
        <section className="card panel" aria-label="Aula liberada grátis">
          <div className="row" style={{ flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>Assista grátis: como vai ser</h2>
            <span className="badge green">Aula liberada</span>
          </div>
          <p className="muted small">
            Esta é a videoaula de chamada do desafio. O cronograma completo abre
            {hasLeft && canReturn
              ? " assim que você voltar ao desafio."
              : challenge.price_cents > 0 && !challenge.is_example
                ? " depois que o pagamento for confirmado pela Movah."
                : " assim que você entrar no desafio."}
          </p>
          <ChallengeItemCard item={previewItem} canCheckin={false} onToggle={() => undefined} />
        </section>
      )}

      {loading ? <Loading inline /> : canViewContent && !startsInFuture && days.length === 0 ? (
        <Empty title="Conteúdo em preparação">
          <p>A Movah ainda está montando os dias deste desafio.</p>
        </Empty>
      ) : canViewContent && !startsInFuture ? (
        <CoursePlatform
          storageKey={`movah-desafio-${challenge.id}-ultima-aula`}
          sections={[...days].sort((a, b) => a.day_number - b.day_number).map((day) => ({
            id: day.id,
            title: `Dia ${day.day_number} — ${day.title}`,
            description: day.description || undefined,
            lessons: [...(day.items ?? [])].sort((a, b) => a.position - b.position).map((item) => ({
              id: item.id,
              title: item.title,
              meta: `${ITEM_LABEL[item.item_type]}${item.duration_seconds ? ` · ${Math.ceil(item.duration_seconds / 60)} min` : ""}${item.youtube_channel ? ` · ${item.youtube_channel}` : ""}`,
              icon: ITEM_ICON[item.item_type],
              done: Boolean(item.done),
              thumbUrl: item.video_cover_url ?? item.image_url
                ?? (item.youtube_video_id ? youTubeThumbnailUrl(item.youtube_video_id) : null),
            })),
          }))}
          selectedId={selectedLessonId}
          onSelect={setSelectedLessonId}
          canMarkDone={isParticipant && !(hasPrize && ended)}
          onToggleDone={(lessonId) => {
            const item = allItems.find((row) => row.id === lessonId);
            if (item) void toggleCheckin(item);
          }}
          emptyText="As aulas deste desafio ainda estão sendo montadas."
          renderLesson={(lessonId) => {
            const item = allItems.find((row) => row.id === lessonId);
            return item ? (
              <ChallengeItemCard item={item} embedded canCheckin={false} onToggle={() => undefined} />
            ) : null;
          }}
        />
      ) : (
        <section className="card panel">
          <p className="muted small" style={{ margin: 0 }}>
            <Icon name="lock" size={16} /> {startsInFuture && startsOnLabel
              ? `O cronograma completo, com todas as aulas, abre em ${startsOnLabel}, para quem estiver no desafio.`
              : challenge.price_cents > 0 && !challenge.is_example
                ? "O cronograma completo, com todas as aulas, abre depois que o pagamento for confirmado pela Movah."
                : "O cronograma completo, com todas as aulas, abre assim que você entrar no desafio."}
          </p>
        </section>
      )}

      {canViewContent && ranking.length > 0 && (
        <section className="card panel">
          <h2 style={{ marginTop: 0 }}>
            {hasPrize ? "Ranking de participação" : "Quem está participando"}
          </h2>
          <p className="muted small">
            A ordem é por itens feitos no desafio — participação, não peso nem medida.
            {hasPrize && !ended && challenge.prize_winners_count
              ? ` Quem ficar entre os ${challenge.prize_winners_count} primeiros ganha o prêmio; no empate, quem entrou primeiro fica na frente.`
              : ""}
            {hasPrize && ended
              ? " O desafio terminou: este é o resultado final que definiu os ganhadores."
              : ""}
          </p>
          <div className="list">
            {ranking.map((row, index) => (
              <div
                className={`list-item${row.in_prize_zone ? " challenge-in-prize-zone" : ""}`}
                key={row.user_id}
              >
                <strong className="challenge-rank-position">{row.position ?? index + 1}º</strong>
                <Avatar
                  profile={{
                    id: row.user_id,
                    username: row.username,
                    display_name: row.display_name,
                    avatar_path: row.avatar_path,
                    avatar_url: row.avatar_url,
                  } as Profile}
                  size={40}
                />
                <div className="grow">
                  <ProfileName profile={{ id: row.user_id, username: row.username }}><strong>
                    {row.display_name || `@${row.username}`}
                    {row.user_id === me.id ? " (você)" : ""}
                  </strong></ProfileName>
                  <div className="muted small">
                    <ProfileName profile={{ id: row.user_id, username: row.username }}>@{row.username}</ProfileName>
                    {row.days_done
                      ? ` · ${row.days_done} ${row.days_done === 1 ? "dia com item feito" : "dias com item feito"}`
                      : ""}
                  </div>
                </div>
                {hasPrize && row.in_prize_zone && (
                  <span className="badge challenge-prize-badge">
                    <Icon name="trophy" size={14} /> {ended ? "Ganhador(a)" : "Na zona do prêmio"}
                  </span>
                )}
                <span className="badge">
                  {row.points ?? row.checkins} {(row.points ?? row.checkins) === 1 ? "ponto" : "pontos"}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * Premiação do desafio, visível antes de entrar: o que é o
 * prêmio, quantos ganham, o critério (participação, sem
 * sorteio) e as regras do dono em título pequeno clicável.
 */
function ChallengePrizeBlock({
  challenge,
  ended,
}: {
  challenge: Challenge;
  ended: boolean;
}) {
  const winnersCount = challenge.prize_winners_count ?? 1;
  return (
    <section className="challenge-prize" aria-label="Premiação do desafio">
      {challenge.prize_image_url && (
        <SignedImage
          bucket={challenge.prize_image_path?.startsWith("examples/") ? undefined : "program-media"}
          path={challenge.prize_image_path?.startsWith("examples/") ? undefined : challenge.prize_image_path}
          url={challenge.prize_image_url}
          alt={challenge.prize_title ?? "Prêmio do desafio"}
          className="challenge-prize-image"
          transformWidth={900}
          width={900}
          height={600}
        />
      )}
      <div className="challenge-prize-body">
        <span className="badge challenge-prize-badge">
          <Icon name="trophy" size={14} /> {ended ? "Premiação encerrada" : "Desafio com prêmio"}
        </span>
        <h2 className="challenge-prize-title">{challenge.prize_title}</h2>
        {challenge.prize_description?.trim() && (
          <p className="caption" style={{ margin: 0 }}>{challenge.prize_description}</p>
        )}
        <p className="muted small" style={{ margin: 0 }}>
          {winnersCount === 1
            ? "1 pessoa ganha: quem ficar em 1º lugar no ranking de participação."
            : `${winnersCount} pessoas ganham: quem ficar entre os ${winnersCount} primeiros no ranking de participação.`}{" "}
          Cada videoaula, receita ou tarefa marcada como feita vale 1 ponto; no empate,
          quem entrou primeiro fica na frente. Sem sorteio e sem promessa de resultado —
          é a sua participação que conta. Só para maiores de 18 anos, como todo desafio da Movah.
        </p>
        {challenge.prize_rules?.trim() && (
          <Accordion
            title="Regras da premiação"
            summary="Toque para ler as regras completas antes de entrar."
          >
            <p className="caption challenge-prize-rules">{challenge.prize_rules}</p>
          </Accordion>
        )}
      </div>
    </section>
  );
}

function ChallengeItemCard({
  item,
  canCheckin = true,
  embedded = false,
  onToggle,
}: {
  item: ChallengeItem;
  canCheckin?: boolean;
  /** Dentro da plataforma de aulas: título e botão ficam na plataforma. */
  embedded?: boolean;
  onToggle: () => void;
}) {
  const [playing, setPlaying] = useState(false);
  return (
    <article className={`challenge-item ${item.done ? "done" : ""}${embedded ? " embedded" : ""}`}>
      {!embedded && (
      <div className="row" style={{ alignItems: "flex-start" }}>
        <span className="challenge-item-icon">
          <Icon name={ITEM_ICON[item.item_type]} size={20} />
        </span>
        <div className="grow">
          <span className="muted small">{ITEM_LABEL[item.item_type]}</span>
          <h3 style={{ margin: "2px 0" }}>{item.title}</h3>
        </div>
        {canCheckin && (
          <button
            type="button"
            className={`challenge-check ${item.done ? "checked" : ""}`}
            onClick={onToggle}
            aria-pressed={Boolean(item.done)}
            aria-label={item.done ? `Desmarcar ${item.title}` : `Marcar ${item.title} como feito`}
          >
            <Icon name="check" size={20} />
          </button>
        )}
      </div>
      )}
      {item.youtube_video_id && (
        <>
          <iframe
            className="challenge-video"
            src={youTubeLessonEmbedUrl(item.youtube_video_id)}
            title={item.title}
            allow="accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            loading="lazy"
          />
          {item.youtube_channel && (
            <span className="muted small">Vídeo do canal {item.youtube_channel}, no YouTube.</span>
          )}
        </>
      )}
      {item.item_type === "video" && item.video_url && (
        playing ? (
          <video
            className="challenge-video"
            src={item.video_url}
            poster={item.video_cover_url ?? undefined}
            controls
            autoPlay
            playsInline
          />
        ) : (
          <button
            type="button"
            className="challenge-video-thumb"
            onClick={() => setPlaying(true)}
            aria-label={`Assistir ${item.title}`}
          >
            <VideoThumb src={item.video_url} coverUrl={item.video_cover_url} />
            <span className="challenge-play"><Icon name="play" size={30} /></span>
          </button>
        )
      )}
      {item.image_url && (
        <SignedImage
          bucket={item.image_path?.startsWith("examples/") ? undefined : "program-media"}
          path={item.image_path?.startsWith("examples/") ? undefined : item.image_path}
          url={item.image_url}
          alt={item.title}
          className="challenge-item-image"
          transformWidth={900}
          width={900}
          height={675}
        />
      )}
      {item.body && <p className="caption">{item.body}</p>}
      {item.item_type === "recipe" && (item.recipe_ingredients?.length || item.ingredients) && (
        <div>
          <strong>Ingredientes</strong>
          {item.recipe_ingredients?.length ? (
            <ul className="caption" style={{ margin: ".35rem 0 0", paddingLeft: "1.2rem" }}>
              {item.recipe_ingredients.map((ingredient) => (
                <li key={ingredient.id}>
                  {ingredient.name}
                  {formatQuantity(ingredient.quantity, ingredient.unit)
                    ? ` — ${formatQuantity(ingredient.quantity, ingredient.unit)}`
                    : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="caption">{item.ingredients}</p>
          )}
        </div>
      )}
      {item.item_type === "recipe" && item.preparation && (
        <div>
          <strong>Modo de preparo</strong>
          <p className="caption">{item.preparation}</p>
        </div>
      )}
      {canCheckin && (
        <button type="button" className="btn secondary small" onClick={onToggle}>
          {item.done ? "Feito ✓ (tocar pra desmarcar)" : "Marcar como feito"}
        </button>
      )}
    </article>
  );
}
