"use client";

import { uploadMediaWithVariants, withVariantPaths } from "@/lib/mediaVariants";
import MovahLogo from "@/components/MovahLogo";
import InstallApp from "@/components/InstallApp";
import ConsentGate, { preloadConsent } from "@/components/ConsentGate";
import HealthView, { HealthSettingsSection } from "@/components/HealthView";
import AudioExperience, { ProfilePlaylists } from "@/components/AudioModules";
import { ListeningPill, ListeningPresenceProvider, type ListeningNow, type ListeningPresence } from "@/components/ListeningPresence";
import { OnlinePresenceProvider } from "@/components/OnlinePresence";
import { WorkoutBadgeProvider, WorkoutProfileSummary, WorkoutTodayCard } from "@/components/WorkoutCheckin";
import { GameBadgeProvider } from "@/components/GameBadge";
import { GameFeedProofs, GameLevelChip, GameProfileProofs, GameView } from "@/components/MovahGame";
import { ProfessionalBadge, ProfessionalExploreStrip, ProfessionalTab } from "@/components/ProfessionalProfile";
import { THEME_PRESETS, applyTheme, presetThemeVars, storedThemeChoice } from "@/lib/theme";
import type { AudioCatalogItem } from "@/lib/types";
import { ChallengesCarousel, ChallengesView, ProgramsCarousel } from "@/components/Challenges";
import { ShoppingListLauncher, type ShoppingScope } from "@/components/ShoppingList";
import { formatQuantity, loadRecipeIngredients, type RecipeForList } from "@/lib/shoppingList";
import { FeedAds, GlobalAdBanner, SideBannerCarousel, StoryAdButton } from "@/components/Ads";
import { recordSalesInterest } from "@/lib/sales";
import Onboarding from "@/components/Onboarding";
import { authErrorMessage, captureAppOrigin, clearMovahSessionState, currentSharedNext, enteredAppThisSession, friendlyErrorMessage, hardNavigate, isInstalledApp, loginUrlWithNext, markEnteredApp, signOutDestination, signOutMovah } from "@/lib/auth";
import { detachPushSubscription, revokeOtherPushSubscriptions } from "@/lib/push";
import { SellerIdentityBlock } from "@/components/LegalDocument";
import { Accordion } from "@/components/Accordion";
import { AddressFields, ConsumerRightsBlock, PixTrustBlock, ShippingInfoBlock } from "@/components/CommerceInfo";
import { buildMyDataExport } from "@/lib/exportData";
import { legalIdentityFromSettings } from "@/lib/legal";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useRouter } from "next/navigation";
import PostCard from "@/components/PostCard";
import PwaSetup, { PushInvite, PushSetup } from "@/components/PwaSetup";
import ReelsFeed from "@/components/ReelsFeed";
import MediaPicker, { CameraCapture, type CaptureMode } from "@/components/MediaPicker";
import StoryViewer from "@/components/StoryViewer";
import { lockScroll } from "@/lib/scrollLock";
import { notificationSoundsEnabled, playNotificationSound, setNotificationSoundsEnabled, unlockNotificationSounds } from "@/lib/notificationSounds";
import { Avatar, ConfirmDialog, ProfileName, ProfileOpenProvider, Empty, Loading, MediaOptimizeProgress, Modal, MovahLoader, PasswordField, SignedImage, VideoThumb, primeVideoFrame } from "@/components/ui";
import VideoCoverPicker from "@/components/VideoCoverPicker";
import MediaEditor, { probeVideoDuration } from "@/components/MediaEditor";
import PreviewVideo from "@/components/PreviewVideo";
import { validateMediaFiles } from "@/lib/mediaValidation";
import { checkYouTubeVideo, parseYouTubeVideoId, youTubeLessonEmbedUrl, youTubeThumbnailUrl } from "@/lib/youtube";
import { CoursePlatform } from "@/components/CoursePlatform";
import { openOverlay } from "@/lib/overlay";
import { captureVideoFrame, optimizeMediaForUpload, withOptimizationNotice, type OptimizeProgress, type OptimizeResult } from "@/lib/mediaCompression";
import { ActionMenu, Icon, IconButton, type IconName } from "@/components/icons";
import {
  getProfile,
  getProfiles,
  hydrateProfiles,
  loadCart,
  loadChatSuggestions,
  loadConversations,
  loadEvolution,
  loadExplorePage,
  loadFeedPage,
  loadFollowList,
  loadGoalChips,
  loadMessagesPage,
  loadNotifications,
  loadPostById,
  loadProducts,
  loadProfilePostsPage,
  loadPrograms,
  loadReelsPage,
  loadSavedPostsPage,
  loadStories,
  loadTrendingHashtags,
  loadUnreadMessagesCount,
  searchHashtags,
  searchPostsPage,
  searchProfiles,
  type Page,
} from "@/lib/data";
import { formatDate, formatMoney, getSupabase, safeFileName, signedUrl, signedUrls, timeAgo } from "@/lib/supabase";
import {
  PAYMENT_BUYER_COLUMNS,
  cancelMyManualPixRequest,
  defaultVariantId,
  purchasableProductPrice,
  createProgramWhatsappRequest,
  createShopWhatsappOrder,
  effectivePaymentStatus,
  isPaymentPending,
  isWhatsappSalesActive,
  loadLastShippingAddress,
  loadMyPurchases,
  loadPlatformSettings,
  openWhatsapp,
  orderShippingLabel,
  programWhatsappMessage,
  isValidSalesWhatsapp,
  purchaseStatusLabel,
  reportManualPixPaid,
  salesInactiveReason,
  reserveWhatsappPopup,
  sendWhatsappPopup,
  shippingAddressLines,
  shippingRuleLabel,
  shopWhatsappMessage,
  updateMyOrderShippingAddress,
  validateShippingAddress,
} from "@/lib/commerce";
import { canPublishPermanent, canPublishReels, temporaryPostLabel } from "@/lib/types";
import type {
  Payment,
  Order,
  CartItem,
  Conversation,
  EvolutionEntry,
  LessonContent,
  MessageRow,
  NotificationRow,
  Post,
  Product,
  ProductCategory,
  Profile,
  ProgramLesson,
  ProgramModule,
  PlatformSettings,
  ShippingAddress,
  Story,
  RecipeIngredient,
  TrainingProgram,
} from "@/lib/types";

function lessonTypeLabel(type: string): string {
  return { video: "Vídeo", text: "Texto", workout: "Treino", live: "Ao vivo", recipe: "Receita" }[type] ?? "Aula";
}
function programStatusLabel(status: string): string {
  return { published: "Publicado", draft: "Rascunho", archived: "Arquivado" }[status] ?? status;
}
function productStatusLabel(status: string): string {
  return { active: "Ativo", draft: "Rascunho", archived: "Arquivado" }[status] ?? status;
}
function isSupplementProduct(product: { name: string; description?: string | null; category?: { name: string } | null }): boolean {
  const text = `${product.name} ${product.description ?? ""} ${product.category?.name ?? ""}`.toLowerCase();
  return /suplemento|whey|creatina|proteína|proteina|pré-treino|pre-treino|termogênico|termogenico|vitamina|colágeno|colageno|bcaa|glutamina|hipercalórico|hipercalorico/.test(text);
}

type View = "feed" | "explore" | "reels" | "create" | "shopping" | "challenges" | "programs" | "shop" | "cart" | "purchases" | "messages" | "notifications" | "profile" | "settings" | "health" | "podcasts" | "radio" | "game";
type NavTarget = View | "evolution" | "professional" | "admin";
type NavItem = { target: NavTarget; label: string };

const NAV_SECTIONS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Principal",
    items: [
      { target: "feed", label: "Início" },
      { target: "explore", label: "Explorar" },
      { target: "reels", label: "Movah Play" },
      { target: "game", label: "Movah Game" },
      { target: "podcasts", label: "Podcasts" },
      { target: "radio", label: "Rádio Movah" },
      { target: "create", label: "Publicar" },
      { target: "messages", label: "Mensagens" },
      { target: "notifications", label: "Notificações" },
    ],
  },
  {
    title: "Minha jornada",
    items: [
      { target: "evolution", label: "Evolução" },
      { target: "health", label: "Saúde" },
      { target: "challenges", label: "Desafios" },
      { target: "programs", label: "Programas" },
      { target: "shop", label: "Loja" },
      { target: "cart", label: "Carrinho" },
      { target: "purchases", label: "Minhas compras" },
    ],
  },
  {
    title: "Conta",
    items: [
      { target: "profile", label: "Meu perfil" },
      { target: "professional", label: "Ser profissional" },
      { target: "settings", label: "Configurações" },
    ],
  },
];

const BOTTOM_NAV: NavItem[] = [
  { target: "feed", label: "Início" },
  { target: "explore", label: "Explorar" },
  { target: "create", label: "Publicar" },
  { target: "reels", label: "Movah Play" },
  { target: "shopping", label: "Shopping" },
];

function NavIcon({ target }: { target: NavTarget | "menu" | "close" }) {
  const names: Record<string, IconName> = {
    feed: "home", explore: "compass", reels: "reels", create: "create",
    shopping: "shop", challenges: "flame", programs: "dumbbell", shop: "shop", cart: "cart", purchases: "receipt",
    messages: "message", notifications: "bell", profile: "profile",
    settings: "settings", admin: "shield", evolution: "chart", professional: "briefcase", health: "activity", podcasts: "mic", radio: "music", game: "game",
    menu: "menu", close: "close",
  };
  return <Icon name={names[target]} size={22} className="nav-icon" />;
}

function errorMessage(err: unknown, fallback = "Algo não saiu como esperado. Tente de novo."): string {
  // O erro de verdade fica no console pra diagnóstico; na tela vai pt-BR útil.
  console.error("[Movah]", err);
  return friendlyErrorMessage(err, fallback);
}

const VIEW_HASH: Record<View, string> = {
  feed: "#/inicio",
  explore: "#/explorar",
  reels: "#/videos",
  create: "#/publicar",
  shopping: "#/shopping",
  challenges: "#/desafios",
  programs: "#/programas",
  shop: "#/loja",
  cart: "#/carrinho",
  purchases: "#/compras",
  messages: "#/mensagens",
  notifications: "#/notificacoes",
  profile: "#/perfil",
  settings: "#/configuracoes",
  health: "#/saude",
  podcasts: "#/podcasts",
  radio: "#/radio",
  game: "#/game",
};

const VIEW_LABEL: Record<View, string> = {
  feed: "Início",
  explore: "Explorar",
  reels: "Movah Play",
  create: "Publicar",
  shopping: "Shopping",
  challenges: "Desafios",
  programs: "Programas",
  shop: "Loja",
  cart: "Carrinho",
  purchases: "Minhas compras",
  messages: "Mensagens",
  notifications: "Notificações",
  profile: "Perfil",
  settings: "Configurações",
  health: "Saúde",
  podcasts: "Podcasts",
  radio: "Rádio Movah",
  game: "Movah Game",
};

/** Sem tela anterior no histórico (abriu direto aqui): volta pra tela-mãe. */
const VIEW_FALLBACK: Partial<Record<View, View>> = {
  shopping: "feed",
  challenges: "shopping",
  programs: "shopping",
  shop: "shopping",
  cart: "shopping",
  purchases: "shopping",
  profile: "feed",
  settings: "profile",
  health: "feed",
  podcasts: "explore",
  radio: "explore",
  game: "feed",
  messages: "feed",
  notifications: "feed",
};

interface NavEntry {
  id: string;
  view: View;
  profileId?: string;
  label: string;
}

function viewFromHash(hash: string): View | null {
  const entry = Object.entries(VIEW_HASH).find(([, value]) => value === hash);
  return entry ? (entry[0] as View) : null;
}

/**
 * Parâmetros de destino de link/notificação (?conversa=, ?post=...).
 * Eles valem uma vez só: depois de abrir o destino, saem da URL.
 * Se ficarem, toda atualização da página (puxar pra baixo) reaplica
 * o destino e a pessoa cai de novo numa conversa/post antigo, mesmo
 * estando em outra tela.
 */
const DESTINATION_PARAMS = ["conversa", "post", "profile", "programa", "produto", "story", "desafio"] as const;

function urlWithoutDestinationParams(hash?: string): string {
  const url = new URL(window.location.href);
  for (const param of DESTINATION_PARAMS) url.searchParams.delete(param);
  if (hash) url.hash = hash;
  return `${url.pathname}${url.search}${url.hash}`;
}

function clearDestinationParams(hash?: string, state?: unknown) {
  const params = new URLSearchParams(window.location.search);
  if (!DESTINATION_PARAMS.some((param) => params.has(param))) return;
  window.history.replaceState(
    state === undefined ? window.history.state : state,
    "",
    urlWithoutDestinationParams(hash),
  );
}

/** Falha de uma seção (stories, feed) sem derrubar o app. */
function SectionError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <section className="card section-error" role="alert">
      <p>{message}</p>
      <button type="button" className="btn secondary small" onClick={onRetry}>
        Tentar de novo
      </button>
    </section>
  );
}

export default function SocialApp() {
  const router = useRouter();
  const [me, setMe] = useState<Profile | null>(null);
  const [showLanding, setShowLanding] = useState(false);
  const [view, setView] = useState<View>("feed");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  // Toasts em fila: um de cada vez, nunca sobrepostos. Repetido igual
  // ao que já está na tela/fila não entra de novo.
  const [toast, setToast] = useState<{ id: number; kind: "notice" | "error"; message: string } | null>(null);
  const toastQueueRef = useRef<Array<{ id: number; kind: "notice" | "error"; message: string }>>([]);
  const toastIdRef = useRef(0);
  const toastRef = useRef<typeof toast>(null);
  useEffect(() => { toastRef.current = toast; }, [toast]);
  const showToast = useCallback((kind: "notice" | "error", message: string) => {
    if (!message) return;
    if (toastRef.current?.kind === kind && toastRef.current.message === message) return;
    if (toastQueueRef.current.some((item) => item.kind === kind && item.message === message)) return;
    toastIdRef.current += 1;
    const item = { id: toastIdRef.current, kind, message };
    if (toastRef.current) {
      toastQueueRef.current.push(item);
    } else {
      toastRef.current = item;
      setToast(item);
    }
  }, []);
  const showNotice = useCallback((message: string) => showToast("notice", message), [showToast]);
  const showError = useCallback((message: string) => showToast("error", message), [showToast]);
  const error = toast?.kind === "error" ? toast.message : "";
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      const next = toastQueueRef.current.shift() ?? null;
      toastRef.current = next;
      setToast(next);
    }, toast.kind === "error" ? 5200 : 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);
  // Erro da tela de entrada não some sozinho: fica até a pessoa agir.
  const [entryError, setEntryError] = useState("");
  useEffect(() => {
    const unlock = () => unlockNotificationSounds();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);
  const [posts, setPosts] = useState<Post[]>([]);
  const [reelStartId, setReelStartId] = useState<string | null>(null);
  const [reelSeed, setReelSeed] = useState<Post | null>(null);
  // Seguir/desseguir vale pra todas as telas: quem muda avisa aqui e
  // explorar, vídeos e perfil leem o mesmo estado.
  const [followStatusById, setFollowStatusById] = useState<
    Record<string, "pending" | "accepted" | null>
  >({});
  const handleFollowChanged = useCallback((
    profileId: string,
    status: "pending" | "accepted" | null,
  ) => {
    setFollowStatusById((current) => ({ ...current, [profileId]: status }));
    setPosts((rows) => rows.map((post) => post.author_id === profileId
      ? { ...post, follow_status: status }
      : post));
  }, []);
  const handleEngagementChanged = useCallback((postId: string, patch: Partial<Post>) => {
    setPosts((rows) => rows.map((post) => (post.id === postId ? { ...post, ...patch } : post)));
    setReelSeed((seed) => (seed?.id === postId ? { ...seed, ...patch } : seed));
  }, []);
  const openReel = useCallback((post: Post) => {
    setReelSeed(post);
    setReelStartId(post.id);
  }, []);
  // Presença de escuta: o que eu estou ouvindo/assistindo agora
  // vira anel animado no meu avatar pros outros. Só o agora —
  // heartbeat renova a validade curta; pausou, some em segundos;
  // fechou o app, expira sozinho. Desligável nas configurações.
  const [listeningNow, setListeningNow] = useState<ListeningNow | null>(null);
  // A opção "Ouvindo agora" das configurações e a minha presença
  // otimista: o efeito/nome da música aparece pra mim na hora em
  // perfil, stories e feed, sem esperar a volta pelo banco.
  const [listeningPresenceEnabled, setListeningPresenceEnabled] = useState<boolean | null>(null);
  const [ownPresenceGrace, setOwnPresenceGrace] = useState<ListeningPresence | null>(null);
  const [audioPlayRequest, setAudioPlayRequest] = useState<{ item: AudioCatalogItem; nonce: number } | null>(null);
  const [playlistPlayRequest, setPlaylistPlayRequest] = useState<{ items: AudioCatalogItem[]; startIndex: number; nonce: number } | null>(null);
  const listeningNowRef = useRef<ListeningNow | null>(null);
  useEffect(() => { listeningNowRef.current = listeningNow; }, [listeningNow]);
  const listeningKey = listeningNow
    ? `${listeningNow.source}:${listeningNow.item_id ?? listeningNow.post_id ?? ""}`
    : "";
  // Cor do aplicativo: a deste aparelho entra na hora; a salva
  // na conta manda (vale em outro aparelho também). ownTheme é a
  // minha cor: visitando o perfil de outra pessoa, a tela usa a
  // cor dela e ao sair volta pra esta.
  const [ownTheme, setOwnTheme] = useState("movah");
  useEffect(() => {
    const onOwnTheme = (event: Event) => {
      const choice = (event as CustomEvent<string>).detail;
      if (typeof choice === "string" && choice) setOwnTheme(choice);
    };
    window.addEventListener("movah-own-theme", onOwnTheme);
    return () => window.removeEventListener("movah-own-theme", onOwnTheme);
  }, []);
  useEffect(() => { applyTheme(storedThemeChoice()); }, []);
  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    void getSupabase()
      .from("user_settings")
      .select("theme")
      .eq("user_id", me.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        applyTheme(typeof data.theme === "string" && data.theme ? data.theme : "movah");
      }, () => undefined);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);
  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    void getSupabase()
      .from("user_settings")
      .select("show_listening_presence")
      .eq("user_id", me.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled || error) return;
        setListeningPresenceEnabled(!data || data.show_listening_presence !== false);
      }, () => undefined);
    const onSetting = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      if (typeof detail === "boolean") setListeningPresenceEnabled(detail);
    };
    window.addEventListener("movah-listening-presence-setting", onSetting);
    return () => {
      cancelled = true;
      window.removeEventListener("movah-listening-presence-setting", onSetting);
    };
    // Só o id importa: trocar foto/nome não recarrega a opção.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);
  // Minha presença derivada na hora do que está tocando; na pausa
  // ou troca de faixa, um respiro curto evita o efeito piscar.
  const ownListeningNow = useMemo<ListeningPresence | null>(() => {
    if (!me || listeningPresenceEnabled !== true || !listeningNow) return null;
    // Carimbo da presença otimista: nasce uma vez por faixa.
    // eslint-disable-next-line react-hooks/purity
    const now = Date.now();
    return {
      user_id: me.id,
      ...listeningNow,
      title: listeningNow.title.slice(0, 220),
      channel_name: listeningNow.channel_name.slice(0, 140),
      updated_at: new Date(now).toISOString(),
      expires_at: new Date(now + 240000).toISOString(),
    };
    // listeningKey resume a identidade da faixa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id, listeningPresenceEnabled, listeningKey]);
  const ownListeningRef = useRef<ListeningPresence | null>(null);
  useEffect(() => {
    if (ownListeningNow) {
      ownListeningRef.current = ownListeningNow;
      return;
    }
    const last = ownListeningRef.current;
    if (!last || listeningPresenceEnabled === false) return;
    const show = window.setTimeout(() => setOwnPresenceGrace(last), 0);
    const hide = window.setTimeout(() => {
      ownListeningRef.current = null;
      setOwnPresenceGrace(null);
    }, 8000);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(hide);
    };
    // listeningKey resume a identidade da faixa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listeningKey, listeningPresenceEnabled]);
  const ownListeningPresence =
    listeningPresenceEnabled === false ? null : ownListeningNow ?? ownPresenceGrace;
  useEffect(() => {
    if (!me) return;
    const supabase = getSupabase();
    if (!listeningNow) {
      // Pausou/saiu: um respiro curto (troca de faixa, buffer) e some.
      const timer = window.setTimeout(() => {
        void supabase.from("now_listening").delete().eq("user_id", me.id);
      }, 8000);
      return () => window.clearTimeout(timer);
    }
    let cancelled = false;
    const publish = async () => {
      try {
        const { data: settings } = await supabase
          .from("user_settings")
          .select("show_listening_presence")
          .eq("user_id", me.id)
          .maybeSingle();
        if (cancelled) return;
        if (settings && settings.show_listening_presence === false) {
          setListeningPresenceEnabled(false);
          await supabase.from("now_listening").delete().eq("user_id", me.id);
          return;
        }
        setListeningPresenceEnabled(true);
        const row = {
          user_id: me.id,
          ...listeningNow,
          title: listeningNow.title.slice(0, 220),
          channel_name: listeningNow.channel_name.slice(0, 140),
          updated_at: new Date().toISOString(),
        };
        // Validade de 4 min aguenta o bolso/tela bloqueada, onde o
        // heartbeat é estrangulado. Se o banco recusar (regra antiga
        // de 2 min num banco ainda não atualizado), tenta de novo
        // com validade curta em vez de falhar em silêncio — era
        // isso que fazia a presença nunca aparecer pra ninguém.
        const { error } = await supabase.from("now_listening").upsert({
          ...row,
          expires_at: new Date(Date.now() + 240000).toISOString(),
        });
        if (error && !cancelled) {
          await supabase.from("now_listening").upsert({
            ...row,
            expires_at: new Date(Date.now() + 110000).toISOString(),
          });
        }
      } catch {
        // Presença nunca pode quebrar a escuta.
      }
    };
    void publish();
    const heartbeat = window.setInterval(() => { void publish(); }, 25000);
    // Voltou da tela bloqueada: renova na hora (o relógio de fundo
    // é estrangulado pelo aparelho enquanto está no bolso).
    const onVisible = () => { if (!document.hidden) void publish(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // listeningKey resume a identidade; listeningNow entra inteiro.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, listeningKey]);
  useEffect(() => {
    if (!me) return;
    const clear = () => {
      // Tocando com a tela bloqueada/no bolso: não apaga — a validade
      // curta limpa sozinha se o app fechar de verdade.
      if (listeningNowRef.current) return;
      void getSupabase().from("now_listening").delete().eq("user_id", me.id);
    };
    window.addEventListener("pagehide", clear);
    return () => window.removeEventListener("pagehide", clear);
  }, [me]);
  const [stories, setStories] = useState<Story[]>([]);
  const [storyAuthorId, setStoryAuthorId] = useState<string | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string>("");
  // Perfil visitado aparece na cor que a dona dele escolheu;
  // saindo dele, volta pra minha cor. Nada disso salva neste
  // aparelho (applyTheme sem persist).
  const profileThemeCacheRef = useRef(new Map<string, string>());
  useEffect(() => {
    if (!me) return;
    if (view !== "profile" || !selectedProfileId || selectedProfileId === me.id) {
      applyTheme(ownTheme, false);
      return;
    }
    const cached = profileThemeCacheRef.current.get(selectedProfileId);
    if (cached) applyTheme(cached, false);
    let cancelled = false;
    void getSupabase()
      .from("profiles")
      .select("theme")
      .eq("id", selectedProfileId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled || error) return;
        const choice = typeof data?.theme === "string" && data.theme ? data.theme : "movah";
        profileThemeCacheRef.current.set(selectedProfileId, choice);
        applyTheme(choice, false);
      }, () => undefined);
    return () => { cancelled = true; };
  }, [me, view, selectedProfileId, ownTheme]);
  const [reportTarget, setReportTarget] = useState<{ type: string; id: string } | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const [postsHasMore, setPostsHasMore] = useState(false);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const [postsSource, setPostsSource] = useState<{ kind: "feed" | "explore" | "reels" | "search"; term?: string; goal?: string | null }>({ kind: "feed" });
  const [focusPostId, setFocusPostId] = useState<string | null>(null);
  const [sharedPostOpen, setSharedPostOpen] = useState(false);
  const [focusComments, setFocusComments] = useState(false);
  const postsCursorRef = useRef<string | null>(null);
  // Sequência das cargas da lista principal: resposta antiga (ex.: feed
  // carregando enquanto a pessoa já foi pro Explorar) nunca sobrescreve
  // a tela atual — era assim que post próprio do feed vazava no Explorar.
  const postsLoadSeqRef = useRef(0);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const historyReadyRef = useRef(false);
  // Pilha interna de telas (espelho do histórico do aparelho):
  // a flechinha de voltar usa ela pra saber pra onde volta e
  // mostrar o nome da tela anterior.
  const navEntriesRef = useRef<NavEntry[]>([]);
  const navIndexRef = useRef(-1);
  const [navState, setNavState] = useState<{ entries: NavEntry[]; index: number }>({
    entries: [],
    index: -1,
  });
  function updateNav(entries: NavEntry[], index: number) {
    navEntriesRef.current = entries;
    navIndexRef.current = index;
    setNavState({ entries, index });
  }
  const scrollByViewRef = useRef<Record<string, number>>({});
  const [cartCount, setCartCount] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  // Menu lateral recolhível no computador, igual ao Admin: recolhido,
  // o conteúdo ganha a tela. A escolha fica lembrada neste aparelho.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => typeof window !== "undefined" && window.localStorage.getItem("movah-menu-recolhido") === "1",
  );
  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((collapsed) => {
      try { window.localStorage.setItem("movah-menu-recolhido", collapsed ? "0" : "1"); } catch { /* vale só nesta visita */ }
      return !collapsed;
    });
  }, []);
  const [profileInitialTab, setProfileInitialTab] = useState<"posts" | "evolution" | "playlists" | "professional">("posts");
  const [ctaProgramId, setCtaProgramId] = useState<string | null>(null);
  const [ctaProductId, setCtaProductId] = useState<string | null>(null);
  const [ctaChallengeId, setCtaChallengeId] = useState<string | null>(null);
  const [profileViewKey, setProfileViewKey] = useState(0);
  const [createInitialMode, setCreateInitialMode] = useState<"feed" | "reel" | "story">("feed");
  const [createLocked, setCreateLocked] = useState(false);
  // Conversa que a notificação/perfil mandou abrir: vai por prop, não
  // por sessionStorage, pra abertura não depender de remontagem.
  const [pendingConversation, setPendingConversation] = useState<{ id: string; nonce: number } | null>(null);
  // Mensagens, depois de abertas, ficam montadas (escondidas) ao
  // trocar de tela: mensagem pendente/falha, rascunho e conversa não
  // somem por navegar pra outra aba e voltar.
  const [messagesMounted, setMessagesMounted] = useState(false);
  if (view === "messages" && !messagesMounted) setMessagesMounted(true);
  const [createKey, setCreateKey] = useState(0);
  const [sectionErrors, setSectionErrors] = useState<{ stories?: string; feed?: string }>({});
  const [onboarding, setOnboarding] = useState<"checking" | "show" | "done">("checking");
  const menuCloseRef = useRef<HTMLButtonElement>(null);

  const badgesTimerRef = useRef<number | null>(null);
  const badgesInFlightRef = useRef(false);
  const badgesQueuedRef = useRef<string | null>(null);
  const refreshBadgesNow = useCallback(async (profileId: string) => {
    // Badge é enfeite: se falhar, o app continua utilizável.
    try {
      const supabase = getSupabase();
      const [{ count: notifications }, { data: cart }, messagesUnread] = await Promise.all([
        // Contador da aba de notificações não conta mensagem: mensagem
        // tem contador próprio, o de mensagens não lidas.
        supabase.from("notifications").select("id", { count: "exact", head: true }).eq("recipient_id", profileId).neq("type", "message").is("read_at", null),
        supabase.from("cart_items").select("quantity").eq("user_id", profileId),
        loadUnreadMessagesCount(profileId).catch(() => null),
      ]);
      setUnreadNotifications(notifications ?? 0);
      if (messagesUnread !== null) setUnreadMessages(messagesUnread);
      setCartCount((cart ?? []).reduce((sum: number, item: { quantity: number }) => sum + item.quantity, 0));
    } catch {
      // Mantém os contadores atuais.
    }
  }, []);

  // Rajadas de eventos (realtime) viram uma recarga só de contadores.
  const refreshBadges = useCallback(async (profileId: string) => {
    if (badgesInFlightRef.current) {
      badgesQueuedRef.current = profileId;
      return;
    }
    if (badgesTimerRef.current) window.clearTimeout(badgesTimerRef.current);
    await new Promise<void>((resolve) => {
      badgesTimerRef.current = window.setTimeout(() => {
        badgesTimerRef.current = null;
        resolve();
      }, 250);
    });
    badgesInFlightRef.current = true;
    try {
      await refreshBadgesNow(profileId);
    } finally {
      badgesInFlightRef.current = false;
      const queued = badgesQueuedRef.current;
      badgesQueuedRef.current = null;
      if (queued) void refreshBadges(queued);
    }
  }, [refreshBadgesNow]);

  const refreshStories = useCallback(async (profileId: string) => {
    try {
      setStories(await loadStories(profileId));
      setSectionErrors((current) => ({ ...current, stories: undefined }));
    } catch {
      setSectionErrors((current) => ({ ...current, stories: "Não foi possível carregar os stories agora." }));
    }
  }, []);

  const applyPostsPage = useCallback((page: Page<Post>, append: boolean) => {
    setPosts((current) => {
      if (!append) return page.items;
      const seen = new Set(current.map((post) => post.id));
      return [...current, ...page.items.filter((post) => !seen.has(post.id))];
    });
    postsCursorRef.current = page.nextCursor;
    setPostsHasMore(page.hasMore);
  }, []);

  const loadMainPosts = useCallback(async (profile: Profile, targetView: View) => {
    const seq = ++postsLoadSeqRef.current;
    const page = targetView === "feed"
      ? await loadFeedPage(profile.id)
      : targetView === "explore"
        ? await loadExplorePage(profile.id)
        : targetView === "reels"
          ? await loadReelsPage(profile.id, null, 30)
          : null;
    if (!page || postsLoadSeqRef.current !== seq) return;
    setPostsSource({ kind: targetView as "feed" | "explore" | "reels" });
    applyPostsPage(page, false);
  }, [applyPostsPage]);

  const loadMorePosts = useCallback(async () => {
    if (!me || loadingMorePosts || !postsHasMore) return;
    setLoadingMorePosts(true);
    const seq = postsLoadSeqRef.current;
    try {
      const cursor = postsCursorRef.current;
      const page = postsSource.kind === "feed"
        ? await loadFeedPage(me.id, cursor)
        : postsSource.kind === "explore"
          ? await loadExplorePage(me.id, cursor, 20, postsSource.goal ?? null)
          : postsSource.kind === "reels"
            ? await loadReelsPage(me.id, cursor)
            : await searchPostsPage(me.id, postsSource.term ?? "", cursor);
      if (postsLoadSeqRef.current !== seq) return;
      applyPostsPage(page, true);
    } catch (err) {
      showError(errorMessage(err));
    } finally {
      setLoadingMorePosts(false);
    }
  }, [applyPostsPage, loadingMorePosts, me, postsHasMore, postsSource, showError]);

  /** Filtro por meta do Explorar: recarrega a grade só com autores daquela meta. */
  const applyExploreGoal = useCallback(async (goal: string | null) => {
    if (!me) return;
    const seq = ++postsLoadSeqRef.current;
    setPostsSource({ kind: "explore", goal });
    // Mantém a grade atual até a nova chegar: se falhar, a pessoa não
    // perde o contexto que estava vendo.
    setBusy(true);
    try {
      const page = await loadExplorePage(me.id, null, 20, goal);
      if (postsLoadSeqRef.current !== seq) return;
      applyPostsPage(page, false);
      setSectionErrors((current) => ({ ...current, feed: undefined }));
    } catch {
      setSectionErrors((current) => ({ ...current, feed: "Não foi possível carregar as publicações agora." }));
    } finally {
      setBusy(false);
    }
  }, [applyPostsPage, me]);

  /** Atualiza só uma publicação da lista (sem recarregar o feed todo). */
  const refreshSinglePost = useCallback(async (postId: string): Promise<Post | null> => {
    if (!me) return null;
    try {
      const fresh = await loadPostById(me.id, postId);
      setPosts((current) => fresh
        ? current.map((post) => (post.id === postId ? fresh : post))
        : current.filter((post) => post.id !== postId));
      return fresh;
    } catch {
      // Mantém o que já está na tela.
      return null;
    }
  }, [me]);

  // Carregar mais ao chegar perto do fim da lista (feed/explorar).
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || !postsHasMore || (view !== "feed" && view !== "explore")) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMorePosts();
      },
      { rootMargin: "600px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMorePosts, postsHasMore, view]);

  // Aviso offline: o que foi escrito fica; ao voltar a rede, badges atualizam.
  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      showNotice("Conexão de volta.");
      if (me) void refreshBadges(me.id);
    };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, [me, refreshBadges, showNotice]);

  useEffect(() => {
    let cancelled = false;
    let redirecting = false;
    async function init() {
      try {
        captureAppOrigin();
        // Janela aberta pelo toque num aviso push: entrou de
        // propósito, direto no aplicativo (nunca página de baixar).
        try {
          const entryParams = new URLSearchParams(window.location.search);
          if (entryParams.get("origem") === "push") {
            markEnteredApp();
            entryParams.delete("origem");
            const entryQuery = entryParams.toString();
            window.history.replaceState(window.history.state, "",
              `${window.location.pathname}${entryQuery ? `?${entryQuery}` : ""}${window.location.hash}`);
          }
        } catch { /* segue sem a marca */ }
        // Regra de entrada do dono:
        // - Navegador, raiz limpa: sempre a página de baixar, mesmo
        //   logado (Entrar/Cadastrar ficam em cima dela).
        // - Aplicativo instalado (ícone/tela cheia), link
        //   compartilhado ou já dentro do app (tela no hash, ex.:
        //   atualizar): nunca a página de baixar — logado entra no
        //   feed, sem sessão vai pro login.
        const fromInstalledApp = isInstalledApp();
        // Hash de tela numa navegação nova no navegador não pula a
        // página de baixar: só continua no app quem atualizou
        // dentro dele (reload/voltar), entrou de propósito nesta
        // aba (Entrar/push) ou está no aplicativo instalado.
        let navType = "";
        try {
          navType = (window.performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type ?? "";
        } catch { /* sem o tipo, vale a marca de entrada */ }
        const hashInApp = viewFromHash(window.location.hash) !== null &&
          (navType === "reload" || navType === "back_forward" || enteredAppThisSession());
        const inApp =
          fromInstalledApp ||
          currentSharedNext() !== "/" ||
          hashInApp;
        if (!inApp) {
          if (!cancelled) setShowLanding(true);
          return;
        }
        const supabase = getSupabase();
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        let user = sessionData.session?.user;
        if (!user) {
          // Segunda chance pra sessão guardada no aparelho: se existe
          // login salvo mas a leitura inicial voltou vazia (token
          // vencendo, rede oscilando), renova antes de desistir e
          // mandar a pessoa pra página de baixar/login.
          try {
            const hasStoredLogin = Object.keys(window.localStorage)
              .some((key) => key.startsWith("sb-") && key.endsWith("-auth-token"));
            if (hasStoredLogin) {
              const { data: refreshed } = await supabase.auth.refreshSession();
              user = refreshed.session?.user;
            }
          } catch {
            // Segue sem sessão; o fluxo abaixo decide a tela.
          }
        }
        if (!user) {
          // Sem sessão dentro do app (ícone instalado, link
          // compartilhado ou tela do app no hash): tela de entrar,
          // preservando o destino compartilhado. Nunca a página
          // de baixar aqui dentro.
          // Mantém o carregamento do M até o login montar (sem
          // piscar a tela de erro de entrada no caminho).
          redirecting = true;
          // Avisa a camada de carregamento que já pode sair: sem
          // isso, atualizar deslogado prendia o login até o teto
          // de 6 segundos da camada.
          document.documentElement.setAttribute("data-movah-ready", "1");
          window.dispatchEvent(new Event("movah:app-ready"));
          router.replace(loginUrlWithNext(currentSharedNext()));
          return;
        }
        let profile = await getProfile(user.id);
        if (!profile) {
          // Rede de segurança se o trigger do banco ainda não criou o
          // perfil: nome/foto do Google e sufixo automático no username,
          // nunca tela de erro sem saída.
          const metadata = user.user_metadata ?? {};
          const displayName = String(metadata.display_name || metadata.full_name || metadata.name || "").trim();
          const rawPhoto = String(metadata.avatar_url || metadata.picture || "").trim();
          const googlePhoto = /^https:\/\/([a-z0-9-]+\.)*googleusercontent\.com\//.test(rawPhoto) && rawPhoto.length <= 500
            ? rawPhoto : null;
          const base = (String(metadata.username || displayName || user.email?.split("@")[0] || "")
            .toLowerCase().replace(/[^a-z0-9_.]/g, "").replace(/^[._]+|[._]+$/g, "").slice(0, 30))
            || `usuario_${user.id.replace(/-/g, "").slice(0, 8)}`;
          const safeBase = base.length >= 3 ? base : `usuario_${user.id.replace(/-/g, "").slice(0, 8)}`;
          for (let attempt = 1; attempt <= 100 && !profile; attempt += 1) {
            const suffix = attempt === 1 ? "" : `_${attempt}`;
            const username = `${safeBase.slice(0, 30 - suffix.length)}${suffix}`;
            const { data, error: insertError } = await supabase.from("profiles").insert({
              id: user.id,
              username,
              display_name: (displayName || username).slice(0, 80),
              avatar_external_url: googlePhoto,
            }).select("*").single();
            if (!insertError && data) {
              profile = (await hydrateProfiles([data as Profile]))[0];
            } else if (insertError && /duplicate|unique/i.test(insertError.message)
              && /profiles_pkey|\(id\)=/i.test(`${insertError.message} ${insertError.details ?? ""}`)) {
              // O perfil já existe (trigger/outra aba criou no meio):
              // relê e usa, em vez de tentar 100 nomes de usuário.
              profile = await getProfile(user.id);
              if (!profile) throw insertError;
            } else if (insertError && !/duplicate|unique/i.test(insertError.message)) {
              // Coluna nova ainda sem migration: tenta sem a foto externa.
              const retry = await supabase.from("profiles").insert({
                id: user.id,
                username,
                display_name: (displayName || username).slice(0, 80),
              }).select("*").single();
              if (retry.error) throw retry.error;
              profile = (await hydrateProfiles([retry.data as Profile]))[0];
            }
          }
          if (!profile) throw new Error("Não foi possível criar seu perfil agora. Tente de novo.");
          await supabase.from("user_settings").upsert({ user_id: user.id });
        }
        if (cancelled) return;
        // Aceite conferido em paralelo com o resto da abertura.
        preloadConsent(profile.id);
        setMe(profile);
        const params = new URLSearchParams(window.location.search);
        const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const requestedProfileId = params.get("profile");
        const requestedProgramId = params.get("programa");
        const requestedProductId = params.get("produto");
        const postId = params.get("post");
        const requestedConversationId = params.get("conversa");
        const requestedStoryId = params.get("story");
        const requestedChallengeId = params.get("desafio");
        // Destino de link/notificação vale uma vez: captura, abre e
        // limpa da URL, deixando só o hash da tela. Assim, atualizar
        // a página depois mantém a pessoa onde ela está (pelo hash),
        // sem cair de novo na conversa/post do link antigo.
        const destinationView: View = postId && uuid.test(postId)
          ? "feed"
          : requestedConversationId && uuid.test(requestedConversationId)
            ? "messages"
            : requestedProfileId && uuid.test(requestedProfileId)
              ? "profile"
              : requestedProgramId && uuid.test(requestedProgramId)
                ? "programs"
                : requestedProductId && uuid.test(requestedProductId)
                  ? "shop"
                  : requestedChallengeId && uuid.test(requestedChallengeId)
                    ? "challenges"
                    : viewFromHash(window.location.hash) ?? "feed";
        clearDestinationParams(VIEW_HASH[destinationView], {
          movahView: destinationView,
          profileId: requestedProfileId && uuid.test(requestedProfileId) ? requestedProfileId : profile.id,
        });
        if (requestedStoryId && uuid.test(requestedStoryId)) {
          // Destino de story (push de curtida no story): abre o
          // visualizador no autor daquele story, se ainda existir.
          setSelectedProfileId(profile.id);
          setView("feed");
          const { data: storyRow } = await supabase
            .from("stories").select("author_id").eq("id", requestedStoryId).maybeSingle();
          if (storyRow?.author_id) setStoryAuthorId(storyRow.author_id);
          else showNotice("Esse story não está mais disponível.");
        } else if (requestedConversationId && uuid.test(requestedConversationId)) {
          // Clique em notificação do sistema/PWA: cai direto na conversa.
          setSelectedProfileId(profile.id);
          setPendingConversation({ id: requestedConversationId, nonce: 1 });
          setView("messages");
        } else if (requestedProfileId && uuid.test(requestedProfileId)) {
          setSelectedProfileId(requestedProfileId);
          setProfileInitialTab("posts");
          setView("profile");
        } else if (requestedProgramId && uuid.test(requestedProgramId)) {
          setSelectedProfileId(profile.id);
          setCtaProgramId(requestedProgramId);
          setView("programs");
        } else if (requestedProductId && uuid.test(requestedProductId)) {
          setSelectedProfileId(profile.id);
          setCtaProductId(requestedProductId);
          setView("shop");
        } else if (requestedChallengeId && uuid.test(requestedChallengeId)) {
          // Push de desafio/oferta abre o desafio direto.
          setSelectedProfileId(profile.id);
          setCtaChallengeId(requestedChallengeId);
          setView("challenges");
        } else {
          const restoredView = viewFromHash(window.location.hash);
          const restoredProfileId = sessionStorage.getItem(`movah-profile-id:${profile.id}`);
          if (restoredView === "profile" && restoredProfileId && uuid.test(restoredProfileId)) {
            setSelectedProfileId(restoredProfileId);
            setView("profile");
          } else {
            setSelectedProfileId(profile.id);
            if (restoredView && restoredView !== "feed") setView(restoredView);
          }
        }

        // Feed liberado já: contadores, stories e a
        // checagem de onboarding chegam em paralelo, sem segurar a
        // abertura atrás deles.
        if (!cancelled) setLoading(false);
        const profileComplete = Boolean(profile.avatar_url && profile.fitness_goal && profile.bio);
        void (async () => {
          try {
            const { data: settings, error: settingsError } = await supabase
              .from("user_settings")
              .select("onboarding_completed_at")
              .eq("user_id", profile.id)
              .maybeSingle();
            if (!cancelled) {
              setOnboarding(!settingsError && settings && !settings.onboarding_completed_at && !profileComplete ? "show" : "done");
            }
          } catch {
            if (!cancelled) setOnboarding("done");
          }
        })();

        // Cada seção carrega por si: falha parcial não derruba o app.
        const loadPosts = async () => {
          if (postId && uuid.test(postId)) {
            const shared = await loadPostById(profile.id, postId);
            if (shared) {
              setPosts([shared]);
              setPostsHasMore(false);
              postsCursorRef.current = null;
              setFocusPostId(shared.id);
              setSharedPostOpen(true);
              setView("feed");
              return;
            }
            showNotice("A publicação compartilhada não está disponível para a sua conta.");
          }
          const restoredView = viewFromHash(window.location.hash);
          if (restoredView === "explore" || restoredView === "reels") {
            await loadMainPosts(profile, restoredView);
          } else {
            setPostsSource({ kind: "feed" });
            applyPostsPage(await loadFeedPage(profile.id), false);
          }
        };
        const results = await Promise.allSettled([
          refreshStories(profile.id),
          loadPosts(),
          refreshBadges(profile.id),
        ]);
        if (cancelled) return;
        if (results[1].status === "rejected") {
          setSectionErrors((current) => ({ ...current, feed: "Não foi possível carregar seu feed agora." }));
        }
      } catch (err) {
        if (!cancelled) setEntryError(errorMessage(err));
      } finally {
        if (!cancelled && !redirecting) setLoading(false);
      }
    }
    void init();
    return () => { cancelled = true; };
  }, [applyPostsPage, loadMainPosts, refreshBadges, refreshStories, router, showNotice]);

  // Avisa a camada de carregamento/atualização que o conteúdo ficou
  // pronto, pra ela sair de vez sem ficar girando na frente do app.
  useEffect(() => {
    if (loading) return;
    document.documentElement.setAttribute("data-movah-ready", "1");
    window.dispatchEvent(new Event("movah:app-ready"));
  }, [loading]);

  useEffect(() => {
    if (!me) return;
    const supabase = getSupabase();
    const channel = supabase
      .channel(`movah-notifications-${me.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `recipient_id=eq.${me.id}` }, (payload) => {
        const row = payload.new as { id?: string; type?: string; actor_id?: string | null };
        if (row.actor_id !== me.id) playNotificationSound(row.type ?? "default", row.id);
        void refreshBadges(me.id);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: `recipient_id=eq.${me.id}` }, () => {
        void refreshBadges(me.id);
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "notifications" }, () => {
        void refreshBadges(me.id);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
        void refreshBadges(me.id);
      })
      .subscribe((status) => {
        // Reconectou depois de cair: contadores ressincronizam.
        if (status === "SUBSCRIBED") void refreshBadges(me.id);
      });
    const resync = () => {
      if (document.visibilityState === "visible") void refreshBadges(me.id);
    };
    document.addEventListener("visibilitychange", resync);
    window.addEventListener("online", resync);
    return () => {
      document.removeEventListener("visibilitychange", resync);
      window.removeEventListener("online", resync);
      void supabase.removeChannel(channel);
    };
  }, [me, refreshBadges]);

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

  function pushHistory(next: View, profileId?: string, label?: string) {
    if (typeof window === "undefined") return;
    scrollByViewRef.current[view] = window.scrollY;
    // Sem profileId explícito, perfil é o próprio: não deixar o id de
    // um perfil visitado antes preso na sessão pra atualização cair nele.
    const effectiveProfileId = profileId ?? (next === "profile" && me ? me.id : selectedProfileId);
    try {
      if (me) sessionStorage.setItem(`movah-scroll:${me.id}`, JSON.stringify(scrollByViewRef.current));
      if (effectiveProfileId && me) sessionStorage.setItem(`movah-profile-id:${me.id}`, effectiveProfileId);
    } catch {
      // Histórico continua valendo sem o armazenamento da sessão.
    }
    const entry: NavEntry = {
      id: crypto.randomUUID(),
      view: next,
      profileId: effectiveProfileId,
      label: label ?? VIEW_LABEL[next],
    };
    const entries = [
      ...navEntriesRef.current.slice(0, navIndexRef.current + 1),
      entry,
    ];
    updateNav(entries, entries.length - 1);
    window.history.pushState(
      { movahView: next, profileId: effectiveProfileId, movahEntryId: entry.id },
      "",
      // Navegar nunca carrega parâmetro de destino antigo junto.
      urlWithoutDestinationParams(VIEW_HASH[next]),
    );
  }

  async function changeView(next: View, push = true, options?: { skipPostLoad?: boolean }) {
    if (push && historyReadyRef.current && next !== view) pushHistory(next);
    setView(next);

    if (next === "profile" && me) setSelectedProfileId(me.id);
    // Publicação focada (notificação de curtida/comentário): a lista
    // já é só ela — recarregar o feed por cima apagava o destino.
    if (me && ["feed", "explore", "reels"].includes(next) && !options?.skipPostLoad) {
      // A lista é compartilhada entre feed/explorar/vídeos: ao trocar de
      // tela ela limpa na hora, senão o Explorar mostra os posts do feed
      // (os próprios primeiro) até a carga nova voltar — ou pra sempre,
      // se a carga falhar.
      if (next !== view) {
        setPosts([]);
        postsCursorRef.current = null;
        setPostsHasMore(false);
      }
      setBusy(true);
      try {
        await loadMainPosts(me, next);
        setSectionErrors((current) => ({ ...current, feed: undefined }));
      } catch {
        setSectionErrors((current) => ({ ...current, feed: "Não foi possível carregar as publicações agora." }));
      } finally {
        setBusy(false);
      }
      if (next === "feed") void refreshStories(me.id);
    }
  }

  /** Flechinha de voltar: tela anterior de verdade, onde a pessoa estava. */
  function goBack() {
    if (navIndexRef.current > 0) {
      window.history.back();
      return;
    }
    const fallback = VIEW_FALLBACK[view] ?? "feed";
    const entry: NavEntry = {
      id: crypto.randomUUID(),
      view: fallback,
      profileId: fallback === "profile" ? me?.id : undefined,
      label: VIEW_LABEL[fallback],
    };
    updateNav([entry], 0);
    if (fallback === "profile" && me) {
      setProfileInitialTab("posts");
      setProfileViewKey((key) => key + 1);
      setSelectedProfileId(me.id);
    }
    window.history.replaceState(
      { movahView: fallback, profileId: entry.profileId, movahEntryId: entry.id },
      "",
      urlWithoutDestinationParams(VIEW_HASH[fallback]),
    );
    void changeView(fallback, false).then(() => {
      requestAnimationFrame(() => window.scrollTo({ top: 0 }));
    });
  }

  const previousEntry = navState.index > 0
    ? navState.entries[navState.index - 1]
    : null;
  const backLabel = previousEntry
    ? `Voltar para ${previousEntry.label}`
    : `Voltar para ${VIEW_LABEL[VIEW_FALLBACK[view] ?? "feed"]}`;
  const backBar = (
    <div className="back-bar">
      <button
        type="button"
        className="back-bar-btn"
        onClick={goBack}
        aria-label={backLabel}
        title={backLabel}
      >
        <Icon name="back" size={22} />
        <span>{backLabel}</span>
      </button>
    </div>
  );

  /** Ouvir/assistir junto: entra na mesma música, podcast ou vídeo. */
  function joinListening(presence: ListeningPresence) {
    if (!me) return;
    if (presence.source === "play" && presence.post_id) {
      void loadPostById(me.id, presence.post_id).then((post) => {
        if (!post) {
          showError("Esse vídeo não está mais disponível.");
          return;
        }
        openReel(post);
        void changeView("reels");
      }).catch(() => showError("Não foi possível abrir esse vídeo agora."));
      return;
    }
    if (!presence.youtube_video_id) return;
    const item: AudioCatalogItem = {
      id: presence.item_id ?? `yt:${presence.youtube_video_id}`,
      catalog_id: presence.item_id,
      kind: presence.source === "podcast" ? "podcast" : "radio",
      title: presence.title,
      channel_name: presence.channel_name,
      youtube_video_id: presence.youtube_video_id,
      category: "",
      duration_label: null,
      description: "",
      is_external_curation: true,
      status: "published",
      sort_order: 0,
      created_at: presence.updated_at,
    };
    setAudioPlayRequest((current) => ({ item, nonce: (current?.nonce ?? 0) + 1 }));
    void changeView(item.kind === "podcast" ? "podcasts" : "radio");
  }

  /** Abre direto aquela conversa (notificação de mensagem, perfil). */
  function openSalesDestination(type: "challenge" | "program" | "product", id: string) {
    if (type === "challenge") {
      setCtaChallengeId(id);
      void changeView("challenges");
    } else if (type === "program") {
      setCtaProgramId(id);
      setCtaProductId(null);
      void changeView("programs");
    } else {
      setCtaProductId(id);
      setCtaProgramId(null);
      void changeView("shop");
    }
  }

  function openConversationById(conversationId: string) {
    setPendingConversation((current) => ({ id: conversationId, nonce: (current?.nonce ?? 0) + 1 }));
    void changeView("messages");
  }

  function openProfile(profileId: string, tab: "posts" | "professional" = "posts") {
    setMenuOpen(false);
    setStoryAuthorId(null);
    if (historyReadyRef.current) pushHistory("profile", profileId);
    setProfileInitialTab(tab);
    setProfileViewKey((key) => key + 1);
    setSelectedProfileId(profileId);
    setView("profile");
  }

  // Primeira entrada no histórico + botão voltar/avançar do aparelho.
  useEffect(() => {
    if (!me || historyReadyRef.current) return;
    historyReadyRef.current = true;
    const current = viewFromHash(window.location.hash) ?? view;
    const entry: NavEntry = {
      id: crypto.randomUUID(),
      view: current,
      profileId: selectedProfileId || me.id,
      label: VIEW_LABEL[current],
    };
    updateNav([entry], 0);
    window.history.replaceState(
      { movahView: current, profileId: entry.profileId, movahEntryId: entry.id },
      "",
      urlWithoutDestinationParams(VIEW_HASH[current]),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  useEffect(() => {
    if (!me) return;
    const onPopState = (event: PopStateEvent) => {
      const state = event.state as {
        movahView?: View; profileId?: string; movahChatOpen?: boolean;
        movahFollowScreen?: boolean; movahEntryId?: string;
      } | null;
      const target = state?.movahView ?? viewFromHash(window.location.hash) ?? "feed";
      // Conversa/seguindo abertos têm entrada própria sem id da pilha:
      // avançar pra elas não apaga o caminho de volta.
      if (!state?.movahChatOpen && !state?.movahFollowScreen) {
        const found = state?.movahEntryId
          ? navEntriesRef.current.findIndex((entry) => entry.id === state.movahEntryId)
          : -1;
        if (found >= 0) {
          updateNav(navEntriesRef.current, found);
        } else {
          updateNav([{
            id: state?.movahEntryId ?? crypto.randomUUID(),
            view: target,
            profileId: state?.profileId,
            label: VIEW_LABEL[target],
          }], 0);
        }
      }
      // Entrada antiga do histórico pode ainda ter ?conversa= etc.:
      // limpa pra atualização nessa entrada não reaplicar o destino.
      clearDestinationParams(VIEW_HASH[target]);
      setMenuOpen(false);
      setStoryAuthorId(null);
      if (target === "profile" && state?.profileId) {
        const entry = navEntriesRef.current[navIndexRef.current];
        setProfileInitialTab(entry?.label === "Evolução" ? "evolution" : "posts");
        setSelectedProfileId(state.profileId);
        setProfileViewKey((key) => key + 1);
      }
      if (target === "messages" && state?.movahChatOpen === false) {
        // Voltou da conversa para a lista: a tela de mensagens cuida disso.
      }
      void changeView(target, false).then(() => {
        try {
          const saved = JSON.parse(sessionStorage.getItem(`movah-scroll:${me.id}`) ?? "{}") as Record<string, number>;
          const y = saved[target];
          if (typeof y === "number") requestAnimationFrame(() => window.scrollTo(0, y));
        } catch {
          // Sem rolagem salva: fica no topo.
        }
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  // Toque em aviso push com o app aberto e destino só de hash
  // (ex.: /#/mensagens): a navegação do service worker só troca o
  // hash, sem remontar — quem troca a tela é este ouvinte.
  useEffect(() => {
    const onHashChange = () => {
      const target = viewFromHash(window.location.hash);
      if (!target) return;
      markEnteredApp();
      if (showLanding) {
        // Estava na página de baixar (navegador, logado): recarrega
        // já marcado como entrada de propósito e cai no aplicativo.
        window.location.reload();
        return;
      }
      if (!me || target === view) return;
      const entry = navEntriesRef.current[navIndexRef.current];
      if (entry) {
        const entries = navEntriesRef.current.map((item, index) =>
          index === navIndexRef.current ? { ...item, view: target, label: VIEW_LABEL[target] } : item);
        updateNav(entries, navIndexRef.current);
      }
      window.history.replaceState(
        { movahView: target, profileId: selectedProfileId || me.id, movahEntryId: entry?.id },
        "",
        urlWithoutDestinationParams(VIEW_HASH[target]),
      );
      setMenuOpen(false);
      setStoryAuthorId(null);
      void changeView(target, false);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, view, showLanding, selectedProfileId]);

  function openPostCta(post: Post) {
    setMenuOpen(false);
    if (post.cta_program_id) {
      setCtaProgramId(post.cta_program_id);
      setCtaProductId(null);
      void changeView("programs");
    } else if (post.cta_product_id) {
      setCtaProductId(post.cta_product_id);
      setCtaProgramId(null);
      void changeView("shop");
    }
  }

  function navigate(target: NavTarget) {
    setMenuOpen(false);
    if (target === "admin") {
      router.push("/admin");
      return;
    }
    if (target === "evolution" || target === "professional") {
      if (!me) return;
      if (historyReadyRef.current) {
        pushHistory("profile", me.id, target === "evolution" ? "Evolução" : "Profissional");
      }
      setProfileInitialTab(target);
      setProfileViewKey((key) => key + 1);
      setSelectedProfileId(me.id);
      setView("profile");
      return;
    }
    if (target === "profile") {
      setProfileInitialTab("posts");
      setProfileViewKey((key) => key + 1);
    }
    if (target === "create") {
      setCreateInitialMode("feed"); setCreateLocked(false); setCreateKey((key) => key + 1);
      // Permissão de publicação fresca ao abrir o Criar.
      if (me) void getProfile(me.id).then((fresh) => { if (fresh) setMe(fresh); }).catch(() => undefined);
    }
    if (target === "reels") { setReelSeed(null); setReelStartId(null); }
    if (target === "feed") setSharedPostOpen(false);
    if (target === "programs") setCtaProgramId(null);
    if (target === "shop") setCtaProductId(null);
    void changeView(target);
  }

  /** Logo = início: de qualquer tela volta pro feed; já no feed, sobe pro topo. */
  function goHome() {
    setMenuOpen(false);
    setStoryAuthorId(null);
    if (view === "feed") {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    void changeView("feed").then(() => {
      requestAnimationFrame(() => window.scrollTo({ top: 0 }));
    });
    window.scrollTo({ top: 0 });
  }

  function isNavActive(target: NavTarget) {
    if (target === "evolution") return view === "profile" && selectedProfileId === me?.id && profileInitialTab === "evolution";
    if (target === "professional") return view === "profile" && selectedProfileId === me?.id && profileInitialTab === "professional";
    if (target === "profile") return view === "profile" && selectedProfileId === me?.id && profileInitialTab === "posts";
    if (target === "admin") return false;
    if (target === "shopping") return ["shopping", "challenges", "programs", "shop", "cart", "purchases"].includes(view);
    return view === target;
  }

  function openStory(story: Story) {
    setStoryAuthorId(story.author_id);
  }

  // Sessão expirada/revogada em outra aba (ou troca de conta):
  // limpa o estado desta conta e volta conforme a regra de entrada
  // (navegador → página de baixar; app instalado → login).
  useEffect(() => {
    if (!me) return;
    const { data: subscription } = getSupabase().auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (event === "TOKEN_REFRESHED" && !session)) {
        clearMovahSessionState();
        hardNavigate(signOutDestination());
      } else if (session?.user && session.user.id !== me.id) {
        clearMovahSessionState();
        window.location.reload();
      }
    });
    return () => subscription.subscription.unsubscribe();
  }, [me]);

  async function signOut() {
    await signOutMovah();
  }

  if (loading) return <main className="auth-wrap"><Loading text="Carregando a Movah..." /></main>;
  if (showLanding) return <InstallApp />;
  if (!me) {
    return (
      <main className="auth-wrap">
        <section className="card auth-card">
          <h1>Não foi possível carregar sua conta.</h1>
          {entryError && <div className="error" role="alert">{entryError}</div>}
          <div className="row" style={{ flexWrap: "wrap" }}>
            <button className="btn" onClick={() => window.location.reload()}>Tentar de novo</button>
            <button className="btn secondary" onClick={() => router.replace(loginUrlWithNext(currentSharedNext()))}>Ir para o login</button>
          </div>
        </section>
      </main>
    );
  }

  const navSections = NAV_SECTIONS.map((section) => section.title === "Conta" && (me.role === "admin" || me.role === "moderator")
    ? { ...section, items: [...section.items, { target: "admin" as NavTarget, label: me.role === "admin" ? "Admin / Administração" : "Moderação" }] }
    : section);

  const renderNavSections = () => (
    <nav className="nav-sections" aria-label="Navegação principal">
      {navSections.map((section) => (
        <div className="nav-section" key={section.title}>
          <div className="nav-section-title">{section.title}</div>
          <div className="nav">
            {section.items.map((item) => (
              <button
                key={item.target}
                type="button"
                className={isNavActive(item.target) ? "active" : ""}
                aria-current={isNavActive(item.target) ? "page" : undefined}
                title={item.label}
                onClick={() => navigate(item.target)}
              >
                <span className="nav-item-main"><NavIcon target={item.target} /><span>{item.label}</span></span>
                {item.target === "notifications" && unreadNotifications > 0 && <span className="badge green">{unreadNotifications}</span>}
                {item.target === "messages" && unreadMessages > 0 && <span className="badge green">{unreadMessages > 99 ? "99+" : unreadMessages}</span>}
                {item.target === "cart" && cartCount > 0 && <span className="badge green">{cartCount}</span>}
              </button>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );

  if (onboarding === "show") {
    return (
      <ConsentGate me={me}>
        <Onboarding
          me={me}
          onDone={(profile) => {
            setMe(profile);
            setOnboarding("done");
            void loadMainPosts(profile, "feed").catch(() => undefined);
          }}
          onOpenEvolution={(profile) => {
            setMe(profile);
            setOnboarding("done");
            setProfileInitialTab("evolution");
            setProfileViewKey((key) => key + 1);
            setSelectedProfileId(profile.id);
            setView("profile");
          }}
        />
      </ConsentGate>
    );
  }

  return (
    <ConsentGate me={me}>
    <OnlinePresenceProvider meId={me.id}>
    <ListeningPresenceProvider meId={me.id} ownPresence={ownListeningPresence} onJoin={joinListening}>
    <WorkoutBadgeProvider meId={me.id}>
    <GameBadgeProvider meId={me.id}>
    <ProfileOpenProvider onOpenProfile={openProfile}>
    <div className={`shell ${view === "messages" ? "shell-messages" : ""} ${sidebarCollapsed ? "shell-collapsed" : ""}`}>
      <aside className="sidebar">
        <div className="sidebar-head">
          <button type="button" className="brand-logo-button" aria-label="Movah — voltar ao início" title="Voltar ao início" onClick={goHome}>
            <MovahLogo className="brand-logo" markOnly={sidebarCollapsed} />
          </button>
          <button
            type="button"
            className="sidebar-toggle"
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
            title={sidebarCollapsed ? "Expandir menu" : "Recolher menu"}
            onClick={toggleSidebar}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
        </div>
        {renderNavSections()}
        <div className="grow" />
        <div className="row sidebar-profile">
          <Avatar profile={me} />
          <div className="grow">
            <div className="username"><ProfileName profile={me}>@{me.username}</ProfileName></div>
            <div className="muted small"><ProfileName profile={me}>{me.display_name}</ProfileName></div>
            <ListeningPill profile={me} className="sidebar-listening" />
          </div>
        </div>
        <button className="btn secondary sidebar-signout" title="Sair" onClick={signOut}><Icon name="logout" size={19} /><span>Sair</span></button>
      </aside>

      <main className="main">
        <header className="topbar">
          <span className="topbar-left-actions">
            <button
              type="button"
              className="round-icon-btn"
              aria-label="Abrir menu"
              aria-expanded={menuOpen}
              aria-controls="movah-menu"
              onClick={() => setMenuOpen(true)}
            >
              <NavIcon target="menu" />
            </button>
            <button
              type="button"
              className={`round-icon-btn topbar-radio-btn ${view === "radio" ? "active" : ""}`}
              aria-label="Rádio Movah"
              aria-current={view === "radio" ? "page" : undefined}
              title="Rádio Movah"
              onClick={() => navigate("radio")}
            >
              <Icon name="headphones" size={22} className="nav-icon" />
            </button>
          </span>
          <button type="button" className="brand-logo-button" aria-label="Movah — voltar ao início" title="Voltar ao início" onClick={goHome}>
            <MovahLogo className="brand-logo topbar-mark" markOnly />
          </button>
          <span className="topbar-actions">
            <button
              type="button"
              className="round-icon-btn"
              aria-label={unreadMessages ? `Mensagens, ${unreadMessages} não lidas` : "Mensagens"}
              onClick={() => navigate("messages")}
            >
              <NavIcon target="messages" />
              {unreadMessages > 0 && <span className="icon-badge">{unreadMessages > 99 ? "99+" : unreadMessages}</span>}
            </button>
            <button
              type="button"
              className="round-icon-btn"
              aria-label={unreadNotifications ? `Notificações, ${unreadNotifications} não lidas` : "Notificações"}
              onClick={() => navigate("notifications")}
            >
              <NavIcon target="notifications" />
              {unreadNotifications > 0 && <span className="icon-badge">{unreadNotifications}</span>}
            </button>
          </span>
        </header>

        {!online && (
          <div className="offline-banner" role="alert">
            Você está sem internet. O que você escrever fica guardado aqui — quando a conexão voltar, tente de novo.
          </div>
        )}
        <PwaSetup meId={me.id} onNotice={showNotice} onError={showError} hideInstallCard={view === "messages" || view === "create" || view === "reels" || view === "cart" || view === "purchases" || Boolean(toast)} />

        {toast && (
          <div
            key={toast.id}
            className={`toast ${toast.kind === "error" ? "toast-error" : ""}`}
            role={toast.kind === "error" ? "alert" : "status"}
          >
            {toast.message}
          </div>
        )}
        {me.is_suspended && <div className="error">Sua conta está suspensa pela moderação. Você pode consultar seu perfil, mas não publicar ou interagir.</div>}

        {view === "explore" && (
          sectionErrors.feed && posts.length === 0 && !busy ? (
            <SectionError message={sectionErrors.feed} onRetry={() => void changeView("explore")} />
          ) : (
            <ExploreView
              me={me}
              posts={posts}
              busy={busy}
              hasMore={postsHasMore}
              loadingMore={loadingMorePosts}
              loadMoreRef={(element) => { loadMoreSentinelRef.current = element; }}
              onLoadMore={() => void loadMorePosts()}
              onSearchPage={(page, term) => {
                postsLoadSeqRef.current += 1;
                setPostsSource(term ? { kind: "search", term } : { kind: "explore" });
                applyPostsPage(
                  { ...page, items: page.items.filter((post) => post.author_id !== me.id) },
                  false,
                );
              }}
              onGoalFilter={(goal) => void applyExploreGoal(goal)}
              onOpenProfile={openProfile}
              onOpenProfessional={(profileId) => openProfile(profileId, "professional")}
              onOpenReel={(post) => { openReel(post); void changeView("reels"); }}
              followStatusById={followStatusById}
              onFollowChanged={handleFollowChanged}
              onEngagementChanged={handleEngagementChanged}
              onOpenProgram={(id) => { setCtaProgramId(id); setCtaProductId(null); void changeView("programs"); }}
              onOpenProduct={(id) => { setCtaProductId(id); setCtaProgramId(null); void changeView("shop"); }}
              onCreate={() => navigate("create")}
              onReport={(type, id) => setReportTarget({ type, id })}
              onRefreshPost={refreshSinglePost}
              onOpenCta={openPostCta}
              onError={showError}
              onNotice={showNotice}
              onNavigate={navigate}
            />
          )
        )}

        {view === "feed" && (
          <>
            {sectionErrors.stories ? (
              <SectionError message={sectionErrors.stories} onRetry={() => void refreshStories(me.id)} />
            ) : (
              <StoriesBar stories={stories} me={me} onOpen={openStory} onOpenDestination={openSalesDestination} onCreate={() => { setCreateInitialMode("story"); setCreateLocked(true); setCreateKey((key) => key + 1); void changeView("create"); }} />
            )}
            <WorkoutTodayCard meId={me.id} onNotice={showNotice} onError={showError} />
            <GameFeedProofs onOpenProfile={openProfile} onOpenGame={() => navigate("game")} />
            <ChallengesCarousel onOpen={(challengeId) => openSalesDestination("challenge", challengeId)} />
            <ProgramsCarousel meId={me.id} onOpen={(programId) => openSalesDestination("program", programId)} />
            <GlobalAdBanner onOpenDestination={openSalesDestination} />
            {sharedPostOpen && (
              <div className="shared-post-banner" role="status">
                <span>Você está vendo uma publicação compartilhada.</span>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    setSharedPostOpen(false);
                    setFocusPostId(null);
                    setFocusComments(false);
                    void changeView("feed");
                  }}
                >
                  Ver meu feed
                </button>
              </div>
            )}
            {busy && posts.length === 0 && (
              <div className="skeleton-list" aria-label="Carregando publicações">
                {[0, 1].map((item) => (
                  <div className="card skeleton-post" key={item} aria-hidden="true">
                    <div className="skeleton-line short" />
                    <div className="skeleton-media" />
                    <div className="skeleton-line" />
                  </div>
                ))}
              </div>
            )}
            {!busy && sectionErrors.feed && posts.length === 0 && (
              <SectionError message={sectionErrors.feed} onRetry={() => void changeView(view)} />
            )}
            {!busy && !sectionErrors.feed && posts.length === 0 && (
              <Empty title="Seu feed está começando">
                <p>Descubra gente e hashtags em Explorar ou faça sua primeira publicação.</p>
                <div className="row" style={{ flexWrap: "wrap", justifyContent: "center" }}>
                  <button className="btn" onClick={() => navigate("explore")}><Icon name="compass" size={19} />Explorar pessoas</button>
                  <button className="btn secondary" onClick={() => navigate("create")}>Criar publicação</button>
                </div>
              </Empty>
            )}
            {posts.map((post, postIndex) => (
              <>
              {postIndex === 2 && (
                <FeedAds key="feed-ad" onOpenDestination={openSalesDestination} />
              )}
              <PostCard
                key={post.id}
                eagerMedia={postIndex === 0}
                post={post}
                me={me}
                onOpenProfile={openProfile}
                onReport={(type, id) => setReportTarget({ type, id })}
                onChanged={() => void refreshSinglePost(post.id)}
                initialShowComments={focusComments && focusPostId === post.id}
                onOpenCta={openPostCta}
                onOpenReel={(post) => { openReel(post); void changeView("reels"); }}
                onEngagementChanged={handleEngagementChanged}
                onHashtag={(tag) => {
                  sessionStorage.setItem(`movah-explore-term:${me.id}`, `#${tag}`);
                  void changeView("explore");
                }}
                onMention={(username) => {
                  sessionStorage.setItem(`movah-explore-term:${me.id}`, `@${username}`);
                  void changeView("explore");
                }}
                onNotice={showNotice}
                onError={showError}
              />
              </>
            ))}
            {posts.length > 0 && posts.length <= 2 && (
              <FeedAds onOpenDestination={openSalesDestination} />
            )}
            {postsHasMore && (
              <div ref={loadMoreSentinelRef} className="load-more-row">
                <button type="button" className="btn secondary" disabled={loadingMorePosts} onClick={() => void loadMorePosts()}>
                  {loadingMorePosts ? <MovahLoader small /> : "Carregar mais publicações"}
                </button>
              </div>
            )}
            {!postsHasMore && posts.length > 0 && !busy && (
              <p className="muted load-more-end">Você viu todas as publicações por aqui.</p>
            )}
          </>
        )}

        {view === "reels" && (
          <ReelsFeed
            key={reelStartId ?? "reels"}
            posts={posts}
            me={me}
            loading={busy}
            error={error}
            onOpenProfile={openProfile}
            onReport={(type, id) => setReportTarget({ type, id })}
            canCreate={canPublishReels(me)}
            onCreate={() => { setCreateInitialMode("reel"); setCreateLocked(true); setCreateKey((key) => key + 1); void changeView("create"); }}
            onRetry={() => void changeView("reels")}
            onOpenCta={openPostCta}
            initialPostId={reelStartId}
            seedPost={reelSeed}
            followStatusById={followStatusById}
            onFollowChanged={handleFollowChanged}
            onEngagementChanged={handleEngagementChanged}
            onDeleted={(postId) => {
              setPosts((rows) => rows.filter((row) => row.id !== postId));
              setReelSeed((seed) => (seed?.id === postId ? null : seed));
            }}
            onHashtag={(tag) => {
              sessionStorage.setItem(`movah-explore-term:${me.id}`, `#${tag}`);
              void changeView("explore");
            }}
            onMention={(username) => {
              sessionStorage.setItem(`movah-explore-term:${me.id}`, `@${username}`);
              void changeView("explore");
            }}
            onNotice={showNotice}
            onError={showError}
            hasMore={postsHasMore}
            onLoadMore={() => void loadMorePosts()}
            onWatchingChange={(post) => setListeningNow(post ? {
              source: "play",
              item_id: null,
              post_id: post.id,
              youtube_video_id: post.youtube_video_id ?? null,
              title: (post.caption || "").split("\n")[0].trim() || "Vídeo no Movah Play",
              channel_name: post.author ? `@${post.author.username}` : "",
            } : null)}
          />
        )}

        {view === "create" && (
          <CreateView
            key={createKey}
            me={me}
            initialMode={createInitialMode}
            lockMode={createLocked}
            onClose={() => void changeView("feed")}
            onDone={async (message) => {
              showNotice(message);
              void refreshStories(me.id);
              await changeView("feed");
            }}
            onError={showError}
            onNotice={showNotice}
          />
        )}
        {view === "profile" && backBar}
        {view === "profile" && (
          <ProfileView
            key={`${selectedProfileId}-${profileViewKey}`}
            me={me}
            profileId={selectedProfileId || me.id}
            initialTab={profileInitialTab}
            onOpenProfile={openProfile}
            onReport={(type, id) => setReportTarget({ type, id })}
            onOpenCta={openPostCta}
            onOpenReel={(post) => { openReel(post); void changeView("reels"); }}
            followStatusById={followStatusById}
            onFollowChanged={handleFollowChanged}
            onNotice={showNotice}
            onError={showError}
            onCreatePost={() => navigate("create")}
            onNavigate={navigate}
            onPlayPlaylist={(items, startIndex) => {
              setPlaylistPlayRequest((current) => ({ items, startIndex, nonce: (current?.nonce ?? 0) + 1 }));
            }}
            onOpenSettings={() => void changeView("settings")}
            onOpenPurchases={() => void changeView("purchases")}
            onHashtag={(tag) => {
              sessionStorage.setItem(`movah-explore-term:${me.id}`, `#${tag}`);
              void changeView("explore");
            }}
            onMention={(username) => {
              sessionStorage.setItem(`movah-explore-term:${me.id}`, `@${username}`);
              void changeView("explore");
            }}
            onMessage={async (profileId) => {
              try {
                const { data, error: rpcError } = await getSupabase().rpc("get_or_create_direct_conversation", { other_user_id: profileId });
                if (rpcError) throw rpcError;
                openConversationById(String(data));
              } catch (err) { showError(errorMessage(err)); }
            }}
          />
        )}
        {view === "shopping" && backBar}
        {view === "shopping" && (
          <section className="shopping-hub" aria-label="Shopping Movah">
            <h2>Shopping</h2>
            <div className="shopping-hub-grid">
              <button type="button" className="shopping-hub-card" onClick={() => navigate("challenges")}>
                <NavIcon target="challenges" />
                <strong>Desafios</strong>
              </button>
              <button type="button" className="shopping-hub-card" onClick={() => navigate("programs")}>
                <NavIcon target="programs" />
                <strong>Programas</strong>
              </button>
              <button type="button" className="shopping-hub-card" onClick={() => navigate("shop")}>
                <NavIcon target="shop" />
                <strong>Loja</strong>
              </button>
            </div>
            <div className="shopping-hub-row">
              <button type="button" className="btn secondary" onClick={() => navigate("cart")}>
                <NavIcon target="cart" /> Carrinho{cartCount > 0 ? ` (${cartCount})` : ""}
              </button>
              <button type="button" className="btn secondary" onClick={() => navigate("purchases")}>
                <NavIcon target="purchases" /> Minhas compras
              </button>
            </div>
          </section>
        )}
        {view === "challenges" && (
          <ChallengesView
            key={ctaChallengeId ?? "challenges"}
            me={me}
            initialChallengeId={ctaChallengeId}
            onNotice={showNotice}
            onError={showError}
            onOpenConversation={openConversationById}
            backBar={backBar}
          />
        )}
        {view === "programs" && <ProgramsView key={ctaProgramId ?? "programs"} me={me} initialProgramId={ctaProgramId} onNotice={showNotice} onError={showError} backBar={backBar} />}
        {view === "shop" && backBar}
        {view === "shop" && (
          <ShopView key={ctaProductId ?? "shop"} me={me} initialProductId={ctaProductId} onNotice={showNotice} onError={showError} onCartChanged={() => refreshBadges(me.id)} onBuyNow={() => void changeView("cart")} />
        )}
        {view === "cart" && backBar}
        {view === "cart" && (
          <CartView me={me} onNotice={showNotice} onError={showError} onCartChanged={() => refreshBadges(me.id)} onShop={() => void changeView("shop")} onPurchases={() => void changeView("purchases")} />
        )}
        {view === "purchases" && backBar}
        {view === "purchases" && (
          <PurchasesView me={me} onNotice={showNotice} onError={showError} onPrograms={() => { setCtaProgramId(null); void changeView("programs"); }} onOpenProgram={(programId) => { setCtaProgramId(programId); void changeView("programs"); }} onOpenChallenge={(challengeId) => openSalesDestination("challenge", challengeId)} onShop={() => void changeView("shop")} />
        )}
        {view === "messages" && backBar}
        {(view === "messages" || messagesMounted) && (
          <div hidden={view !== "messages"}>
          <MessagesView
            me={me}
            stories={stories}
            active={view === "messages"}
            initialConversationId={pendingConversation?.id ?? null}
            initialConversationNonce={pendingConversation?.nonce ?? 0}
            onOpenProfile={openProfile}
            onReport={(type, id) => setReportTarget({ type, id })}
            onNotice={showNotice}
            onError={showError}
            onUnreadChanged={() => refreshBadges(me.id)}
          />
          </div>
        )}
        {view === "notifications" && backBar}
        {view === "notifications" && (
          <NotificationsView
            me={me}
            onOpenProfile={openProfile}
            onNotice={showNotice}
            onError={showError}
            onRead={() => refreshBadges(me.id)}
            onNavigate={navigate}
            onOpenPost={async (postId, openComments) => {
              const post = await loadPostById(me.id, postId).catch(() => null);
              if (!post) {
                showNotice("Essa publicação não está mais disponível.");
                return;
              }
              setPosts([post]);
              setPostsHasMore(false);
              postsCursorRef.current = null;
              setFocusPostId(post.id);
              setSharedPostOpen(true);
              setFocusComments(openComments);
              await changeView("feed", true, { skipPostLoad: true });
            }}
            onOpenConversation={async (conversationId) => {
              openConversationById(conversationId);
            }}
            onOpenProgram={async (programId) => {
              setCtaProgramId(programId);
              setCtaProductId(null);
              await changeView("programs");
            }}
            onOpenProduct={async (productId) => {
              setCtaProductId(productId);
              setCtaProgramId(null);
              await changeView("shop");
            }}
            onOpenChallenge={async (challengeId) => {
              setCtaChallengeId(challengeId);
              await changeView("challenges");
            }}
            onOpenPurchases={() => void changeView("purchases")}
            onOpenStory={async (authorId) => {
              await refreshStories(me.id);
              setStoryAuthorId(authorId);
            }}
          />
        )}
        {view === "game" && (
          <GameView
            me={me}
            onNotice={showNotice}
            onError={showError}
            onOpenProfile={openProfile}
            backBar={backBar}
          />
        )}
        {view === "health" && (
          <HealthView
            me={me}
            onNotice={showNotice}
            onError={showError}
            onOpenEvolution={() => navigate("evolution")}
            onOpenPrograms={() => { setCtaProgramId(null); void changeView("programs"); }}
            onOpenShop={() => { setCtaProductId(null); void changeView("shop"); }}
            backBar={backBar}
          />
        )}
        {(view === "podcasts" || view === "radio") && backBar}
        <AudioExperience
          meId={me.id}
          active={view === "podcasts" || view === "radio"}
          tab={view === "radio" ? "radio" : "podcast"}
          suspended={view === "reels"}
          onOpenTab={(tab) => void changeView(tab === "radio" ? "radio" : "podcasts")}
          onError={showError}
          playRequest={audioPlayRequest}
          playlistRequest={playlistPlayRequest}
          onOpenProfile={openProfile}
          onNotice={showNotice}
          onPlayingChange={(item) => setListeningNow(item ? {
            source: item.kind,
            item_id: item.catalog_id === undefined ? item.id : item.catalog_id,
            post_id: null,
            youtube_video_id: item.youtube_video_id,
            title: item.title,
            channel_name: item.channel_name,
          } : null)}
        />
        {view === "settings" && backBar}
        {view === "settings" && (
          <SettingsView me={me} onProfileUpdated={setMe} onNotice={showNotice} onError={showError} onSignOut={signOut} onOpenHealth={() => void changeView("health")} onOpenProfessional={() => navigate("professional")} />
        )}
      </main>

      <aside className="rightbar">
        {view !== "explore" && (
          <SideBannerCarousel onOpenDestination={openSalesDestination} />
        )}
        <section className="card panel">
          <h2>Sua evolução</h2>
          <p className="muted">Registre fotos, peso e medidas em uma linha do tempo privada por padrão. Você escolhe o que compartilhar.</p>
          <button className="btn secondary" onClick={() => navigate("evolution")}><Icon name="chart" size={19} />Abrir minha evolução</button>
        </section>
      </aside>

      <nav className="mobile-nav" aria-label="Navegação móvel">
        {BOTTOM_NAV.map((item) => (
          <button
            key={item.target}
            type="button"
            className={`nav-${item.target} ${isNavActive(item.target) ? "active" : ""} ${item.target === "create" ? "create" : ""}`}
            aria-label={item.label}
            aria-current={isNavActive(item.target) ? "page" : undefined}
            onClick={() => navigate(item.target)}
          >
            <NavIcon target={item.target} />
            {item.target === "shopping" && cartCount > 0 && (
              <span className="icon-badge nav-unread-badge">{cartCount > 99 ? "99+" : cartCount}</span>
            )}
          </button>
        ))}
      </nav>

      {menuOpen && (
        <div className="drawer-layer">
          <button type="button" className="drawer-backdrop" aria-label="Fechar menu" onClick={() => setMenuOpen(false)} />
          <aside id="movah-menu" className="drawer" role="dialog" aria-modal="true" aria-label="Menu da Movah">
            <div className="drawer-head">
              <button type="button" className="brand-logo-button" aria-label="Movah — voltar ao início" title="Voltar ao início" onClick={goHome}>
                <MovahLogo className="brand-logo" />
              </button>
              <button ref={menuCloseRef} type="button" className="round-icon-btn" aria-label="Fechar menu" onClick={() => setMenuOpen(false)}>
                <NavIcon target="close" />
              </button>
            </div>
            <button type="button" className="drawer-profile" onClick={() => navigate("profile")}>
              <Avatar profile={me} />
              <span className="grow">
                <strong>{me.display_name}</strong>
                <span className="muted small">@{me.username}</span>
                <ListeningPill profile={me} className="drawer-listening" />
                <span className="drawer-profile-link">Ver meu perfil ›</span>
              </span>
            </button>
            <div className="drawer-scroll">{renderNavSections()}</div>
            <button type="button" className="btn secondary drawer-signout" onClick={signOut}><Icon name="logout" size={19} />Sair</button>
          </aside>
        </div>
      )}

      {storyAuthorId && (
        <StoryViewer
          stories={stories}
          initialAuthorId={storyAuthorId}
          me={me}
          onClose={() => setStoryAuthorId(null)}
          onViewed={(storyId) => setStories((rows) => rows.map((row) => row.id === storyId ? { ...row, viewed: true } : row))}
          onLikeChanged={(storyId, liked, count) => setStories((rows) => rows.map((row) => row.id === storyId ? { ...row, liked_by_me: liked, likes_count: count } : row))}
          onDeleted={(storyId) => setStories((rows) => rows.filter((row) => row.id !== storyId))}
          onReport={(storyId) => setReportTarget({ type: "story", id: storyId })}
          onNotice={showNotice}
          onError={showError}
        />
      )}

      {reportTarget && (
        <ReportModal
          me={me}
          target={reportTarget}
          onClose={() => setReportTarget(null)}
          onDone={() => { setReportTarget(null); showNotice("Denúncia enviada para a moderação."); }}
          onError={showError}
        />
      )}
    </div>
    </ProfileOpenProvider>
    </GameBadgeProvider>
    </WorkoutBadgeProvider>
    </ListeningPresenceProvider>
    </OnlinePresenceProvider>
    </ConsentGate>
  );
}

function StoriesBar({ stories, me, onOpen, onCreate, onOpenDestination }: { stories: Story[]; me: Profile; onOpen: (story: Story) => void; onCreate: () => void; onOpenDestination: (type: "challenge" | "program" | "product", id: string) => void }) {
  const grouped = useMemo(() => {
    const map = new Map<string, Story>();
    for (const story of stories) {
      if (story.author_id === me.id) continue;
      const current = map.get(story.author_id);
      if (!current
        || (current.viewed && !story.viewed)
        || (Boolean(current.viewed) === Boolean(story.viewed)
          && +new Date(story.created_at) > +new Date(current.created_at))) {
        map.set(story.author_id, story);
      }
    }
    // Não-vistos primeiro; entre iguais, o story mais recente primeiro.
    return [...map.values()].sort((a, b) => {
      if (Boolean(a.viewed) !== Boolean(b.viewed)) return a.viewed ? 1 : -1;
      return +new Date(b.created_at) - +new Date(a.created_at);
    });
  }, [stories, me.id]);
  const ownStory = stories.find((story) => story.author_id === me.id);
  return (
    <section className="card stories" aria-label="Stories">
      <span className="story-own-wrap">
        <button
          className="story"
          onClick={() => (ownStory ? onOpen(ownStory) : onCreate())}
          aria-label={ownStory ? "Ver seu story" : "Criar story"}
        >
          <span className={`story-ring ${ownStory ? "" : "viewed"}`}><Avatar profile={me} linkToProfile={false} hideWorkoutBadge hideGameBadge /></span>
          <span className="small">Seu story</span>
          <ListeningPill profile={me} className="story-listening" />
        </button>
        <button type="button" className="story-add-badge" onClick={onCreate} aria-label="Criar story" title="Criar story">+</button>
      </span>
      <StoryAdButton onOpenDestination={onOpenDestination} />
      {grouped.map((story) => (
        <button className="story" key={story.id} onClick={() => onOpen(story)}>
          <span className={`story-ring ${story.viewed ? "viewed" : ""}`}><Avatar profile={story.author} linkToProfile={false} /></span>
          <span className="small">@{story.author?.username}</span>
          <ListeningPill profile={story.author} className="story-listening" />
        </button>
      ))}
      {grouped.length === 0 && !ownStory && <p className="muted">Nenhum story ativo. Publique o primeiro no +.</p>}
    </section>
  );
}

type ExploreTab = "all" | "people" | "posts" | "hashtags";

/** Mistura autores na grade pra mesma pessoa não repetir em sequência,
 * mantendo a ordem geral (oficial/recência) o máximo possível. */
function mixAuthors(posts: Post[]): Post[] {
  const remaining = [...posts];
  const result: Post[] = [];
  while (remaining.length) {
    const lastAuthor = result[result.length - 1]?.author_id;
    const index = remaining.findIndex((post) => post.author_id !== lastAuthor);
    result.push(remaining.splice(index === -1 ? 0 : index, 1)[0]);
  }
  return result;
}

// Atalhos discretos pras áreas que ficam no menu lateral: quem chega
// novo descobre Evolução, Saúde, programas e loja sem caçar no menu.
// No perfil a Evolução sai dos atalhos: ela já tem aba própria ao lado
// de publicações/salvos, então ficam Saúde, Desafios, Programas e Loja
// numa fileira só.

/** Trilho horizontal arrastável: dedo no celular (rolagem nativa),
 *  arrastar com o mouse no computador sem disparar o clique do item. */
function DragRail({ className, children }: { className: string; children: import("react").ReactNode }) {
  const railRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startScroll: number; moved: boolean } | null>(null);
  return (
    <div
      ref={railRef}
      className={className}
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse") return;
        const rail = railRef.current;
        if (!rail) return;
        dragRef.current = { startX: event.clientX, startScroll: rail.scrollLeft, moved: false };
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        const rail = railRef.current;
        if (!drag || !rail || event.pointerType !== "mouse") return;
        const delta = event.clientX - drag.startX;
        if (Math.abs(delta) > 6) drag.moved = true;
        if (drag.moved) rail.scrollLeft = drag.startScroll - delta;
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
  );
}

function DiscoveryShortcuts({ onNavigate, includeEvolution = true }: { onNavigate: (target: NavTarget) => void; includeEvolution?: boolean }) {
  const items: Array<{ target: NavTarget; label: string; hint: string; icon: IconName }> = [
    ...(includeEvolution ? [{ target: "evolution" as NavTarget, label: "Evolução", hint: "Suas fotos e medidas", icon: "chart" as IconName }] : []),
    { target: "health", label: "Saúde", hint: "Água, peso e calorias", icon: "activity" },
    { target: "challenges", label: "Desafios", hint: "Participe com a turma", icon: "flame" },
    { target: "programs", label: "Programas", hint: "Treinos pra seguir", icon: "dumbbell" },
    { target: "shop", label: "Loja", hint: "Suplementos e roupas", icon: "shop" },
    // Podcasts e Rádio só no Explorar: no perfil a fileira já está cheia.
    ...(includeEvolution ? [
      { target: "podcasts" as NavTarget, label: "Podcasts", hint: "Ouça e aprenda", icon: "mic" as IconName },
      { target: "radio" as NavTarget, label: "Rádio Movah", hint: "Música pra treinar", icon: "music" as IconName },
    ] : []),
  ];
  return (
    <nav className="discovery-shortcuts" aria-label="Descobrir áreas da Movah">
      {items.map((item) => (
        <button key={item.target} type="button" className="discovery-shortcut" onClick={() => onNavigate(item.target)}>
          <span className="discovery-shortcut-icon"><Icon name={item.icon} size={21} /></span>
          <strong>{item.label}</strong>
          <small>{item.hint}</small>
        </button>
      ))}
    </nav>
  );
}

function ExploreView({
  me, posts, busy, hasMore, loadingMore, loadMoreRef, onLoadMore,
  onSearchPage, onGoalFilter, onOpenProfile, onOpenProfessional, onOpenReel,
  onOpenProgram, onOpenProduct, onCreate, onReport, onRefreshPost,
  onOpenCta, onError, onNotice, followStatusById, onFollowChanged, onEngagementChanged, onNavigate,
}: {
  me: Profile;
  posts: Post[];
  busy: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  loadMoreRef: (element: HTMLDivElement | null) => void;
  onLoadMore: () => void;
  onSearchPage: (page: Page<Post>, term: string) => void;
  onGoalFilter: (goal: string | null) => void;
  onOpenProfile: (id: string) => void;
  onOpenProfessional: (id: string) => void;
  onOpenReel: (post: Post) => void;
  onOpenProgram: (id: string) => void;
  onOpenProduct: (id: string) => void;
  onCreate: () => void;
  onReport: (type: string, id: string) => void;
  onRefreshPost: (id: string) => Promise<Post | null>;
  onOpenCta: (post: Post) => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
  followStatusById: Record<string, "pending" | "accepted" | null>;
  onFollowChanged: (profileId: string, status: "pending" | "accepted" | null) => void;
  onEngagementChanged: (postId: string, patch: Partial<Post>) => void;
  onNavigate: (target: NavTarget) => void;
}) {
  const [term, setTerm] = useState(() =>
    typeof window === "undefined" ? "" : sessionStorage.getItem(`movah-explore-term:${me.id}`) ?? "");
  const [tab, setTab] = useState<ExploreTab>("all");
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [hashtags, setHashtags] = useState<Array<{ name: string; count: number }>>([]);
  const [goals, setGoals] = useState<Array<{ goal: string; count: number }>>([]);
  const [selectedGoal, setSelectedGoal] = useState<string | null>(null);
  const [reels, setReels] = useState<Post[]>([]);
  const [programs, setPrograms] = useState<TrainingProgram[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchedTerm, setSearchedTerm] = useState<string | null>(null);
  const [searchError, setSearchError] = useState("");
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [searchedTags, setSearchedTags] = useState<Array<{ name: string; count: number }>>([]);
  const [followBusyIds, setFollowBusyIds] = useState<Set<string>>(new Set());
  const [confirmingUnfollow, setConfirmingUnfollow] = useState<Profile | null>(null);
  const seqRef = useRef(0);
  // Selo do temporário acompanha o relógio na grade.
  const [, setClockTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setClockTick((value) => value + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const runSearch = useCallback(async (rawTerm: string) => {
    const clean = rawTerm.trim();
    const seq = ++seqRef.current;
    setSearchBusy(true);
    setSearchError("");
    try {
      const [foundPage, foundProfiles, foundTags] = await Promise.all([
        searchPostsPage(me.id, clean),
        searchProfiles(clean, me.id),
        // Hashtag buscada pelo termo no banco, não só entre as mais usadas.
        searchHashtags(me.id, clean).catch(() => [] as Array<{ name: string; count: number }>),
      ]);
      if (seqRef.current !== seq) return;
      onSearchPage(foundPage, clean);
      setProfiles(foundProfiles.filter((profile) => profile.id !== me.id));
      setSearchedTags(foundTags);
      setSearchedTerm(clean);
    } catch {
      if (seqRef.current !== seq) return;
      setSearchError("Não foi possível buscar agora. Confira sua conexão e tente de novo.");
    } finally {
      if (seqRef.current === seq) setSearchBusy(false);
    }
  }, [me.id, onSearchPage]);

  // Seções de descoberta: cada uma só aparece com conteúdo real.
  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([
      loadTrendingHashtags(me.id, 50),
      loadGoalChips(me.id),
      loadReelsPage(me.id, null, 12, true),
      loadPrograms(me.id),
      loadProducts(),
    ]).then(([tags, goalRows, reelPage, programRows, productRows]) => {
      if (cancelled) return;
      if (tags.status === "fulfilled") setHashtags(tags.value);
      if (goalRows.status === "fulfilled") setGoals(goalRows.value);
      if (reelPage.status === "fulfilled") setReels(reelPage.value.items.filter((post) => post.author_id !== me.id));
      if (programRows.status === "fulfilled") {
        setPrograms(programRows.value.filter((program) => program.status === "published"));
      }
      if (productRows.status === "fulfilled") {
        setProducts(productRows.value.filter((product) => product.status === "active" && !product.is_example));
      }
    });
    const pending = sessionStorage.getItem(`movah-explore-term:${me.id}`);
    if (pending) {
      sessionStorage.removeItem(`movah-explore-term:${me.id}`);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void runSearch(pending);
    }
    return () => { cancelled = true; };
  }, [me.id, runSearch]);

  // Busca enquanto digita, sem precisar apertar Enter.
  const termRef = useRef(term);
  useEffect(() => {
    if (termRef.current === term) return;
    termRef.current = term;
    const timer = window.setTimeout(() => {
      if (term.trim()) {
        setSelectedGoal(null);
        void runSearch(term);
      } else {
        seqRef.current += 1;
        setProfiles([]);
        setSearchedTerm(null);
        setTab("all");
        onGoalFilter(selectedGoal);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [term, runSearch, onGoalFilter, selectedGoal]);

  function clearSearch() {
    seqRef.current += 1;
    termRef.current = "";
    setTerm("");
    setProfiles([]);
    setSearchedTerm(null);
    setTab("all");
    setSearchError("");
    onGoalFilter(selectedGoal);
  }

  function pickHashtag(name: string) {
    const next = `#${name}`;
    termRef.current = next;
    setTerm(next);
    setTab("posts");
    setSelectedGoal(null);
    void runSearch(next);
  }

  function pickGoal(goal: string | null) {
    setSelectedGoal(goal);
    onGoalFilter(goal);
  }

  async function toggleFollow(profile: Profile) {
    const currentStatus = followStatusById[profile.id] !== undefined
      ? followStatusById[profile.id]
      : profile.follow_status ?? null;
    const following = currentStatus === "accepted" || currentStatus === "pending";
    if (currentStatus === "accepted" && profile.is_private) {
      setConfirmingUnfollow(profile);
      return;
    }
    await applyFollowToggle(profile, following);
  }

  async function applyFollowToggle(profile: Profile, following: boolean) {
    if (followBusyIds.has(profile.id)) return;
    setFollowBusyIds((current) => new Set(current).add(profile.id));
    try {
      const supabase = getSupabase();
      const { error } = following
        ? await supabase.from("follows").delete().eq("follower_id", me.id).eq("following_id", profile.id)
        : await supabase.from("follows").insert({
            follower_id: me.id,
            following_id: profile.id,
            status: profile.is_private ? "pending" : "accepted",
          });
      if (error) throw error;
      const nextStatus = following ? null : profile.is_private ? "pending" as const : "accepted" as const;
      onFollowChanged(profile.id, nextStatus);
      setProfiles((rows) => rows.map((row) => (row.id === profile.id
        ? { ...row, follow_status: nextStatus }
        : row)));
      setConfirmingUnfollow(null);
      onNotice(following
        ? `Você deixou de seguir @${profile.username}.`
        : profile.is_private ? "Solicitação enviada." : `Você começou a seguir @${profile.username}.`);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setFollowBusyIds((current) => {
        const next = new Set(current);
        next.delete(profile.id);
        return next;
      });
    }
  }

  const withFollowStatus = (profile: Profile): Profile => (
    followStatusById[profile.id] !== undefined
      ? { ...profile, follow_status: followStatusById[profile.id] }
      : profile
  );

  const followLabel = (profile: Profile) =>
    profile.follow_status === "accepted" ? "Seguindo"
      : profile.follow_status === "pending" ? "Solicitado"
        : profile.is_private ? "Solicitar" : "Seguir";

  const personRow = (rawProfile: Profile) => {
    const profile = withFollowStatus(rawProfile);
    return (
    <div className="list-item" key={profile.id}>
      <Avatar profile={profile} />
      <button
        className="grow explore-person-main"
        onClick={() => onOpenProfile(profile.id)}
      >
        <strong>@{profile.username}</strong>
        <span className="muted small">
          {profile.display_name}
          {profile.suggestion_reason ? ` · ${profile.suggestion_reason}` : profile.fitness_goal ? ` · ${profile.fitness_goal}` : ""}
        </span>
        <ListeningPill profile={profile} className="person-listening" />
        <ProfessionalBadge specialty={profile.professional_specialty} />
      </button>
      {profile.is_private && <span className="badge"><Icon name="lock" size={14} />Privado</span>}
      <button
        type="button"
        className={`btn small ${profile.follow_status ? "secondary" : ""}`}
        disabled={followBusyIds.has(profile.id)}
        onClick={() => void toggleFollow(profile)}
      >
        {followLabel(profile)}
      </button>
    </div>
    );
  };

  const gridTile = (post: Post) => {
    const media = post.media?.[0];
    const official = post.is_official;
    return (
      <button
        type="button"
        className="grid-item explore-tile"
        key={post.id}
        aria-label={post.post_type === "reel"
          ? `Abrir no Movah Play o vídeo de @${post.author?.username ?? "usuário"}`
          : `Abrir publicação de @${post.author?.username ?? "usuário"}`}
        onClick={() => (post.post_type === "reel" ? onOpenReel(post) : setSelectedPost(post))}
      >
        {post.youtube_video_id ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={youTubeThumbnailUrl(post.youtube_video_id)} alt="" loading="lazy" />
        ) : media?.url ? (
          media.media_type === "video"
            ? <VideoThumb src={media.url} coverUrl={media.cover_url} coverPath={media.cover_path} />
            : <SignedImage bucket="post-media" path={media.storage_path} url={media.url} alt="" transformWidth={360} width={360} height={360} />
        ) : (
          <span className="explore-tile-text">{post.caption || `@${post.author?.username ?? ""}`}</span>
        )}
        {official && <span className="explore-tile-official">Oficial Movah</span>}
        {temporaryPostLabel(post) && <span className="explore-tile-temp"><Icon name="timer" size={13} /> {temporaryPostLabel(post)}</span>}
        {post.post_type === "reel" ? (
          <span className="explore-tile-play"><Icon name="play" filled /></span>
        ) : (post.media?.length ?? 0) > 1 ? (
          <span className="grid-item-badge"><Icon name="gallery" /></span>
        ) : null}
        <span className="grid-item-meta"><Icon name="heart" filled />{post.likes_count ?? 0}</span>
      </button>
    );
  };

  // Grade estável: paginar anexa os novos (misturados entre si) sem
  // reorganizar os que a pessoa já viu. Lista nova (busca/meta) recomeça.
  const gridOrderRef = useRef<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const stableGrid = (list: Post[]): Post[] => {
    const key = `${searchedTerm ?? ""}|${selectedGoal ?? ""}`;
    const byId = new Map(list.map((post) => [post.id, post]));
    const previous = gridOrderRef.current;
    const kept = previous.key === key
      ? previous.ids.filter((id) => byId.has(id))
      : [];
    const keptSet = new Set(kept);
    const fresh = list.filter((post) => !keptSet.has(post.id));
    const lastKeptAuthor = kept.length ? byId.get(kept[kept.length - 1])?.author_id : undefined;
    const orderedFresh = mixAuthors(fresh);
    if (orderedFresh.length > 1 && orderedFresh[0].author_id === lastKeptAuthor) {
      const swapIndex = orderedFresh.findIndex((post) => post.author_id !== lastKeptAuthor);
      if (swapIndex > 0) {
        [orderedFresh[0], orderedFresh[swapIndex]] = [orderedFresh[swapIndex], orderedFresh[0]];
      }
    }
    const ids = [...kept, ...orderedFresh.map((post) => post.id)];
    gridOrderRef.current = { key, ids };
    return ids.map((id) => byId.get(id)).filter((post): post is Post => Boolean(post));
  };
  const renderGrid = (list: Post[]) => (
    <section className="grid explore-grid" aria-label="Grade de descoberta">
      {stableGrid(list).map(gridTile)}
    </section>
  );

  // Explorar é descoberta de OUTRAS pessoas: publicação própria fora de
  // tudo (grade, busca, vídeos), mesmo se vier resíduo de outra tela.
  const visiblePosts = posts.filter((post) => post.author_id !== me.id);
  const visibleReels = reels.filter((post) => post.author_id !== me.id);
  const searching = searchedTerm !== null && searchedTerm !== "";
  const matchingTags = searching ? searchedTags : [];
  // Hashtag só vira seção com volume de verdade, nunca "em destaque" com 1 uso.
  const discoveryTags = hashtags.filter((tag) => tag.count >= 2);
  const showTags = discoveryTags.length >= 3;
  const peopleWithGoals = goals.reduce((sum, row) => sum + row.count, 0);
  const showGoals = peopleWithGoals >= 2;
  // Vitrine oficial limitada: aparece, sem tomar a descoberta toda.
  const officialItems = [
    ...programs.map((program) => ({ kind: "program" as const, program })),
    ...products.map((product) => ({ kind: "product" as const, product })),
  ].slice(0, 8);
  const nothingFound = searching && !searchBusy && !searchError
    && profiles.length === 0 && visiblePosts.length === 0 && matchingTags.length === 0;

  return (
    <div className="explore-view">
      <form
        className="explore-search"
        role="search"
        onSubmit={(event) => { event.preventDefault(); void runSearch(term); }}
      >
        <Icon name="search" size={20} />
        <input
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Buscar pessoas, publicações ou #hashtags"
          aria-label="Buscar no Explorar"
          type="search"
        />
        {term && <IconButton icon="close" label="Limpar busca" onClick={clearSearch} />}
      </form>

      {!searching && <DiscoveryShortcuts onNavigate={onNavigate} />}

      {searching && (
        <div className="explore-tabs" role="tablist" aria-label="Resultados da busca">
          {([
            ["all", "Tudo"],
            ["people", "Pessoas"],
            ["posts", "Publicações"],
            ["hashtags", "#Hashtags"],
          ] as Array<[ExploreTab, string]>).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={tab === value ? "active" : ""}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {searchError && <SectionError message={searchError} onRetry={() => void runSearch(term)} />}
      {searchBusy && (
        <p className="muted movah-loading-inline" role="status" aria-label="Buscando">
          <MovahLoader small /> Buscando pessoas e publicações…
        </p>
      )}

      {nothingFound && (
        <div className="search-empty" role="status">
          <p><strong>Nada encontrado para “{searchedTerm}”.</strong></p>
          <p className="muted">Confira a escrita ou tente um nome, uma palavra da legenda ou uma #hashtag.</p>
          <button type="button" className="btn secondary small" onClick={clearSearch}>Limpar busca</button>
        </div>
      )}

      {!searching && visibleReels.length > 0 && (
        <section aria-label="Movah Play">
          <h2 className="explore-section-title">Movah Play</h2>
          <DragRail className="explore-reels-rail">
            {visibleReels.map((post) => {
              const media = post.media?.[0];
              return (
                <button
                  type="button"
                  className="explore-reel-tile"
                  key={post.id}
                  aria-label={`Abrir no Movah Play o vídeo de @${post.author?.username ?? "usuário"}`}
                  onClick={() => onOpenReel(post)}
                >
                  {post.youtube_video_id
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={youTubeThumbnailUrl(post.youtube_video_id)} alt="" loading="lazy" />
                    : media?.url && <VideoThumb src={media.url} coverUrl={media.cover_url} coverPath={media.cover_path} />}
                  <span className="explore-tile-play"><Icon name="play" filled /></span>
                  <ProfileName profile={post.author} className="explore-reel-author">@{post.author?.username}</ProfileName>
                </button>
              );
            })}
          </DragRail>
        </section>
      )}

      {!searching && showTags && (
        <section aria-label="Assuntos">
          <h2 className="explore-section-title">Assuntos</h2>
          <DragRail className="hashtag-chips explore-tags-rail">
            {discoveryTags.map((tag) => (
              <button key={tag.name} type="button" className="hashtag-chip" onClick={() => pickHashtag(tag.name)}>
                #{tag.name}
                <span className="muted small">{tag.count} publicações</span>
              </button>
            ))}
          </DragRail>
        </section>
      )}

      {!searching && officialItems.length > 0 && (
        <section aria-label="Da Movah pra você">
          <h2 className="explore-section-title">Da Movah pra você</h2>
          <DragRail className="explore-official-rail">
            {officialItems.map((item) => item.kind === "program" ? (
              <article className="explore-official-card" key={`program-${item.program.id}`}>
                <div className="explore-official-cover">
                  {item.program.cover_url
                    ? <SignedImage bucket="program-media" path={item.program.cover_path} url={item.program.cover_url} alt={item.program.title} transformWidth={540} width={540} height={360} />
                    : <span>MOVAH</span>}
                </div>
                <span className="badge green">Oficial Movah · Programa</span>
                <strong>{item.program.title}</strong>
                <span className="price">
                  {item.program.price_cents === 0 ? "Gratuito" : formatMoney(item.program.price_cents, item.program.currency)}
                </span>
                <button type="button" className="btn small" onClick={() => onOpenProgram(item.program.id)}>
                  <Icon name="eye" size={17} />Ver programa
                </button>
              </article>
            ) : (
              <article className="explore-official-card" key={`product-${item.product.id}`}>
                <div className="explore-official-cover">
                  {item.product.images?.[0]?.url
                    ? <SignedImage bucket="product-media" path={item.product.images[0].storage_path} url={item.product.images[0].url} alt={item.product.images[0].alt_text || item.product.name} transformWidth={540} width={540} height={360} />
                    : <span>MOVAH</span>}
                </div>
                <span className="badge green">Oficial Movah · Loja</span>
                <strong>{item.product.name}</strong>
                <span className="price">
                  {purchasableProductPrice(item.product).from ? "A partir de " : ""}
                  {formatMoney(purchasableProductPrice(item.product).cents, item.product.currency)}
                </span>
                <button type="button" className="btn small" onClick={() => onOpenProduct(item.product.id)}>
                  <Icon name="eye" size={17} />Ver produto
                </button>
              </article>
            ))}
          </DragRail>
        </section>
      )}

      {!searching && (
        <ProfessionalExploreStrip meId={me.id} onOpenProfessional={onOpenProfessional} />
      )}

      {searching && (tab === "all" || tab === "people") && profiles.length > 0 && (
        <section aria-label="Pessoas encontradas">
          <h2 className="explore-section-title">Pessoas</h2>
          <div className="list">
            {(tab === "all" ? profiles.slice(0, 5) : profiles).map(personRow)}
          </div>
        </section>
      )}
      {searching && tab === "people" && profiles.length === 0 && !searchBusy && (
        <p className="muted" role="status">Nenhuma pessoa encontrada para “{searchedTerm}”.</p>
      )}

      {searching && (tab === "all" || tab === "hashtags") && matchingTags.length > 0 && (
        <section aria-label="Hashtags encontradas">
          <h2 className="explore-section-title">#Hashtags</h2>
          <div className="hashtag-chips">
            {matchingTags.map((tag) => (
              <button key={tag.name} type="button" className="hashtag-chip" onClick={() => pickHashtag(tag.name)}>
                #{tag.name}
                <span className="muted small">{tag.count} {tag.count === 1 ? "publicação" : "publicações"}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {searching && tab === "hashtags" && matchingTags.length === 0 && !searchBusy && (
        <p className="muted" role="status">Nenhuma hashtag encontrada para “{searchedTerm}”.</p>
      )}

      {!searching && showGoals && (
        <div className="goal-chips explore-goals" aria-label="Filtrar por meta">
          <button
            type="button"
            className={`goal-chip ${selectedGoal === null ? "active" : ""}`}
            onClick={() => pickGoal(null)}
          >
            Todas as metas
          </button>
          {goals.map((row) => (
            <button
              key={row.goal}
              type="button"
              className={`goal-chip ${selectedGoal === row.goal ? "active" : ""}`}
              aria-pressed={selectedGoal === row.goal}
              onClick={() => pickGoal(selectedGoal === row.goal ? null : row.goal)}
            >
              {row.goal}
              <span className="muted small">{row.count}</span>
            </button>
          ))}
        </div>
      )}

      {(!searching || tab === "all" || tab === "posts") && (
        <>
          {busy && visiblePosts.length === 0 ? (
            <div className="grid explore-grid" aria-label="Carregando descoberta">
              {Array.from({ length: 9 }).map((_, index) => (
                <div className="grid-item explore-skeleton" key={index} aria-hidden="true" />
              ))}
            </div>
          ) : visiblePosts.length > 0 ? (
            <>
              {!searching && <h2 className="explore-section-title">Descobrir</h2>}
              {searching && tab === "all" && <h2 className="explore-section-title">Publicações</h2>}
              {renderGrid(visiblePosts)}
            </>
          ) : !searching && !busy && (selectedGoal
            || (visibleReels.length === 0
              && !showTags && officialItems.length === 0)) ? (
            <Empty title={selectedGoal ? "Nada nessa meta ainda" : "Nada por aqui ainda"}>
              <p>
                {selectedGoal
                  ? `Quem tem a meta “${selectedGoal}” ainda não publicou nada visível.`
                  : "Quando outras pessoas publicarem, as fotos e vídeos aparecem aqui. Que tal publicar o seu treino?"}
              </p>
              <div className="row" style={{ flexWrap: "wrap", justifyContent: "center" }}>
                {selectedGoal
                  ? <button type="button" className="btn secondary" onClick={() => pickGoal(null)}>Ver todas as metas</button>
                  : <button type="button" className="btn" onClick={onCreate}><Icon name="create" size={19} />Criar publicação</button>}
              </div>
            </Empty>
          ) : searching && tab === "posts" && !searchBusy ? (
            <p className="muted" role="status">Nenhuma publicação encontrada para “{searchedTerm}”.</p>
          ) : null}

          {hasMore && visiblePosts.length > 0 && (
            <div ref={loadMoreRef} className="load-more-row">
              <button type="button" className="btn secondary" disabled={loadingMore} onClick={onLoadMore}>
                {loadingMore ? <MovahLoader small /> : "Carregar mais"}
              </button>
            </div>
          )}
          {!hasMore && visiblePosts.length > 0 && !busy && (
            <p className="muted load-more-end">Você viu tudo por aqui.</p>
          )}
        </>
      )}

      {selectedPost && (
        <Modal title="Publicação" onClose={() => setSelectedPost(null)} wide>
          <PostCard
            post={selectedPost}
            me={me}
            onOpenProfile={(id) => { setSelectedPost(null); onOpenProfile(id); }}
            onReport={onReport}
            onChanged={() => {
              void onRefreshPost(selectedPost.id).then((fresh) => setSelectedPost(fresh));
            }}
            onOpenCta={(post) => { setSelectedPost(null); onOpenCta(post); }}
            onOpenReel={(post) => { setSelectedPost(null); onOpenReel(post); }}
            onHashtag={(tag) => { setSelectedPost(null); pickHashtag(tag); }}
            onMention={(username) => {
              setSelectedPost(null);
              const next = `@${username}`;
              termRef.current = next;
              setTerm(next);
              void runSearch(next);
            }}
            onEngagementChanged={(postId, patch) => {
              onEngagementChanged(postId, patch);
              setSelectedPost((current) => (current?.id === postId ? { ...current, ...patch } : current));
            }}
            onNotice={onNotice}
            onError={onError}
          />
        </Modal>
      )}
      {confirmingUnfollow && (
        <ConfirmDialog
          title={`Deixar de seguir @${confirmingUnfollow.username}?`}
          message="Este perfil é privado. Se deixar de seguir, você perde o acesso às publicações e precisará ser aceito de novo para voltar."
          confirmLabel="Deixar de seguir"
          busy={followBusyIds.has(confirmingUnfollow.id)}
          onConfirm={() => void applyFollowToggle(confirmingUnfollow, true)}
          onCancel={() => setConfirmingUnfollow(null)}
        />
      )}
    </div>
  );
}

function ReportModal({ me, target, onClose, onDone, onError }: { me: Profile; target: { type: string; id: string }; onClose: () => void; onDone: () => void; onError: (message: string) => void }) {
  const [reason, setReason] = useState("Conteúdo inadequado");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [alreadyReported, setAlreadyReported] = useState<boolean | null>(null);

  // Já denunciou e está em análise? Mostra esse estado ao abrir, em vez
  // de deixar preencher tudo pra só então recusar.
  useEffect(() => {
    let cancelled = false;
    void getSupabase()
      .from("reports")
      .select("id")
      .eq("reporter_id", me.id)
      .eq("target_type", target.type)
      .eq("target_id", target.id)
      .in("status", ["open", "reviewing"])
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setAlreadyReported(Boolean(data));
      });
    return () => { cancelled = true; };
  }, [me.id, target.id, target.type]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || alreadyReported) return;
    busyRef.current = true;
    setBusy(true);
    const { error } = await getSupabase().from("reports").insert({
      reporter_id: me.id,
      target_type: target.type,
      target_id: target.id,
      reason,
      details: details || null,
    });
    busyRef.current = false;
    setBusy(false);
    if (error) {
      if (/duplicate|unique|reports_open_unique/i.test(error.message)) {
        setAlreadyReported(true);
      } else {
        onError(errorMessage(error));
      }
    } else onDone();
  }
  return (
    <Modal title="Enviar denúncia" onClose={onClose}>
      {alreadyReported === null ? (
        <p className="muted" role="status" aria-label="Verificando"><MovahLoader small /></p>
      ) : alreadyReported ? (
        <div className="report-already" role="status">
          <Icon name="checkCircle" size={28} />
          <p><strong>Você já denunciou este conteúdo.</strong></p>
          <p className="muted">A denúncia está em análise pela moderação. Obrigado por avisar — não precisa enviar de novo.</p>
          <button type="button" className="btn" onClick={onClose}>Entendi</button>
        </div>
      ) : (
        <form className="form" onSubmit={submit}>
          <label>Motivo
            <select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option>Conteúdo inadequado</option><option>Assédio ou bullying</option><option>Spam ou golpe</option>
              <option>Informação de saúde perigosa</option><option>Violação de privacidade</option><option>Outro</option>
            </select>
          </label>
          <label>Detalhes<textarea rows={4} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} /></label>
          <button className="btn" disabled={busy}><Icon name="send" size={18} />{busy ? "Enviando..." : "Enviar para moderação"}</button>
        </form>
      )}
    </Modal>
  );
}

function coverKeyFor(file: File): string {
  return `${file.name}-${file.lastModified}-${file.size}`;
}

function CreateView({
  me, initialMode = "feed", lockMode = false, onClose, onDone, onError, onNotice,
}: {
  me: Profile;
  initialMode?: "feed" | "reel" | "story";
  lockMode?: boolean;
  onClose: () => void;
  onDone: (message: string) => Promise<void>;
  onError: (message: string) => void;
  onNotice?: (message: string) => void;
}) {
  // Permissão fresca: busca ao abrir o Criar e ao voltar pra tela —
  // liberação/revogação no Admin vale sem fechar e abrir o app.
  const [freshMe, setFreshMe] = useState(me);
  const mayPublishReel = canPublishReels(freshMe);
  const mayPublishPermanent = canPublishPermanent(freshMe);
  const [mode, setMode] = useState<"feed" | "reel" | "story">(
    initialMode === "reel" && !canPublishReels(me) ? "feed" : initialMode,
  );
  // Feed: temporário (24h) é o padrão de todo mundo; fixo só com permissão.
  const [duration, setDuration] = useState<"temporary" | "permanent">("temporary");
  const [step, setStep] = useState<"capture" | "details">("capture");
  const [caption, setCaption] = useState("");
  const [location, setLocation] = useState("");
  const [allowComments, setAllowComments] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  // Movah Play por link do YouTube: guarda só o código, arquivo fica lá.
  const [youtubeId, setYoutubeId] = useState<string | null>(null);
  const [youtubeLink, setYoutubeLink] = useState("");
  const [youtubePanel, setYoutubePanel] = useState(false);
  const [youtubeChecking, setYoutubeChecking] = useState(false);
  // Capa escolhida por vídeo (momento do vídeo ou imagem da galeria).
  // Sem capa aqui, a miniatura é o primeiro frame automático.
  const [covers, setCovers] = useState<Record<string, File>>({});
  const [busy, setBusy] = useState(false);
  const [optimizing, setOptimizing] = useState<OptimizeProgress | null>(null);
  const optimizeAbortRef = useRef<AbortController | null>(null);
  const [cameraHidden, setCameraHidden] = useState(false);
  // Escolheu na galeria e o arquivo ainda está sendo conferido:
  // sem esse aviso a tela voltava pra câmera e parecia que o vídeo
  // "não carregou".
  const [picking, setPicking] = useState(false);
  // Entrando pelo Movah Play, a câmera NÃO liga sozinha: ligar
  // câmera+microfone no mesmo instante em que o player do vídeo
  // anterior sai estourava a memória e o app fechava. Primeiro a
  // pessoa escolhe o caminho; a câmera abre só se ela for gravar.
  const [reelEntry, setReelEntry] = useState(initialMode === "reel");
  const [selectedPreview, setSelectedPreview] = useState(0);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [confirmingDiscard, setConfirmingDiscard] = useState<null | "close" | "back">(null);
  const [overlayNonce, setOverlayNonce] = useState(0);
  const submitRef = useRef(false);
  const galleryReturnFocusRef = useRef<HTMLElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);
  const deviceRef = useRef<HTMLInputElement | null>(null);
  const appendRef = useRef(false);
  const detailsScrollRef = useRef<HTMLDivElement | null>(null);
  const [visibleViewport, setVisibleViewport] = useState<{ height: number; offsetTop: number } | null>(null);

  const maxFiles = mode === "feed" ? 10 : 1;
  const maxSizeMb = mode === "story" ? 100 : 200;
  const maxVideoSeconds = mode === "reel" ? 90 : mode === "story" ? 60 : 180;
  const captionLimit = mode === "story" ? 300 : 2200;
  const previews = useMemo(
    () => files.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [files],
  );
  useEffect(() => () => previews.forEach((preview) => URL.revokeObjectURL(preview.url)), [previews]);
  useEffect(() => {
    const unlockScroll = lockScroll();
    const inputs = [galleryRef.current, deviceRef.current].filter(Boolean) as HTMLInputElement[];
    const onCancel = () => {
      setCameraHidden(false);
      galleryReturnFocusRef.current?.focus?.();
    };
    inputs.forEach((input) => input.addEventListener("cancel", onCancel));
    // Nem todo aparelho avisa o cancelamento da galeria: voltar o foco
    // pra janela também destrava a tela de "abrindo a galeria".
    const onWindowFocus = () => {
      window.setTimeout(() => setCameraHidden(false), 350);
    };
    window.addEventListener("focus", onWindowFocus);
    return () => {
      unlockScroll();
      inputs.forEach((input) => input.removeEventListener("cancel", onCancel));
      window.removeEventListener("focus", onWindowFocus);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const refreshPermission = () => {
      void getProfile(me.id).then((fresh) => {
        if (cancelled || !fresh) return;
        setFreshMe(fresh);
        if (!canPublishReels(fresh)) {
          setMode((current) => (current === "reel" ? "feed" : current));
        }
        if (!canPublishPermanent(fresh)) setDuration("temporary");
      }).catch(() => undefined);
    };
    refreshPermission();
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshPermission();
    };
    window.addEventListener("focus", refreshPermission);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshPermission);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [me.id]);

  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = Boolean(caption.trim() || location.trim() || files.length || youtubeId);
  }, [caption, location, files.length, youtubeId]);
  const requestCloseRef = useRef<() => void>(() => undefined);
  // Voltar do aparelho fecha o Criar (confirmando descarte se houver
  // legenda/mídia), sem cair na tela anterior por baixo.
  useEffect(() => {
    const overlay = openOverlay(() => requestCloseRef.current());
    return () => overlay.release();
  }, [overlayNonce]);

  const scrollCreateFieldIntoView = useCallback((field: HTMLElement) => {
    const container = detailsScrollRef.current;
    if (!container) return;
    const containerRect = container.getBoundingClientRect();
    const fieldRect = field.getBoundingClientRect();
    const centeredTop = container.scrollTop
      + fieldRect.top
      - containerRect.top
      - Math.max(12, (container.clientHeight - fieldRect.height) / 2);
    container.scrollTo({ top: Math.max(0, centeredTop), behavior: "smooth" });
  }, []);

  // No celular, o teclado nem sempre encolhe o 100dvh do overlay fixo.
  useEffect(() => {
    if (step !== "details") return;
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;
    const update = () => {
      setVisibleViewport({ height: viewport.height, offsetTop: viewport.offsetTop });
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement && detailsScrollRef.current?.contains(active)) {
          scrollCreateFieldIntoView(active);
        }
      });
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      window.cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, [scrollCreateFieldIntoView, step]);

  function changeMode(nextMode: "feed" | "reel" | "story") {
    if (lockMode) return;
    if (nextMode === "reel" && !mayPublishReel) return;
    setMode(nextMode);
  }

  function requestClose() {
    if (busy) return;
    if (dirtyRef.current) setConfirmingDiscard("close");
    else onClose();
  }
  useEffect(() => { requestCloseRef.current = requestClose; });

  function requestBackToCamera() {
    if (busy) return;
    if (caption.trim() || location.trim()) setConfirmingDiscard("back");
    else {
      setVisibleViewport(null);
      setFiles([]);
      setYoutubeId(null);
      setCovers({});
      setSelectedPreview(0);
      setStep("capture");
    }
  }

  async function applyYouTubeLink() {
    const videoId = parseYouTubeVideoId(youtubeLink);
    if (!videoId) {
      onError("Esse link não parece ser de um vídeo do YouTube. Cole o link do Shorts ou do vídeo e tente de novo.");
      return;
    }
    setYoutubeChecking(true);
    try {
      const check = await checkYouTubeVideo(videoId);
      if (!check.ok) {
        onError(check.message);
        return;
      }
      setFiles([]);
      setCovers({});
      setYoutubeId(videoId);
      setYoutubePanel(false);
      setStep("details");
    } finally {
      setYoutubeChecking(false);
    }
  }

  async function acceptFiles(incoming: File[], append = false) {
    if (!incoming.length) return;
    setPicking(true);
    try {
      const remaining = append ? Math.max(0, maxFiles - files.length) : maxFiles;
      const { valid, errors, notices, durations } = await validateMediaFiles(incoming, {
        allowPhoto: mode !== "reel",
        allowVideo: true,
        maxVideoSeconds,
        maxSizeMb,
        remainingSlots: remaining,
        // Vídeo longo/grande da galeria entra cortado/comprimido,
        // com aviso — não é recusado na porta.
        trimLongVideo: true,
        compressOversizeVideo: true,
      });
      if (errors.length) onError(errors.join(" "));
      if (!valid.length) {
        if (notices.length) (onNotice ?? onError)(notices.join(" "));
        return;
      }
      if (!append) setYoutubeId(null);
      const baseIndex = append ? files.length : 0;
      setFiles((current) => (append ? [...current, ...valid] : valid));
      if (!append) setSelectedPreview(0);
      setStep("details");
      // Vídeo mais longo que o limite: abre direto a escolha do
      // trecho na linha de miniaturas, em vez de cortar o começo
      // em silêncio. Nesse caso o aviso não aparece por cima do
      // editor — a tela dele já explica.
      let editorOpened = false;
      for (const [offset, file] of valid.entries()) {
        if (!file.type.startsWith("video/")) continue;
        // Duração que a validação já leu; reler era espera repetida.
        const duration = durations.get(file) ?? await probeVideoDuration(file);
        if (duration && duration > maxVideoSeconds + 0.5) {
          setSelectedPreview(baseIndex + offset);
          setEditingIndex(baseIndex + offset);
          editorOpened = true;
          break;
        }
      }
      if (!editorOpened && notices.length) (onNotice ?? onError)(notices.join(" "));
    } catch {
      onError("Não consegui carregar esse arquivo. Tente escolher de novo.");
    } finally {
      setPicking(false);
      setCameraHidden(false);
    }
  }

  function openGallery(append = false) {
    appendRef.current = append;
    galleryReturnFocusRef.current = document.activeElement as HTMLElement | null;
    if (step === "capture") setCameraHidden(true);
    window.setTimeout(() => galleryRef.current?.click(), 60);
  }

  function handleFallback(kind: CaptureMode | "gallery") {
    if (kind === "gallery") { openGallery(false); return; }
    appendRef.current = false;
    galleryReturnFocusRef.current = document.activeElement as HTMLElement | null;
    setCameraHidden(true);
    window.setTimeout(() => deviceRef.current?.click(), 60);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitRef.current) return;
    if (!files.length && !(mode === "reel" && youtubeId)) { onError("Selecione pelo menos uma foto ou vídeo, ou cole o link do YouTube."); return; }
    if (mode === "reel" && files.some((f) => !f.type.startsWith("video/"))) { onError("No Movah Play, o arquivo precisa ser um vídeo."); return; }
    if (caption.length > captionLimit) {
      onError(mode === "story"
        ? "O texto do story passa do limite de 300 caracteres. Encurte um pouco."
        : "A legenda passa do limite de 2200 caracteres.");
      return;
    }
    submitRef.current = true;
    setBusy(true);
    const supabase = getSupabase();
    try {
      // Movah Play por link: nenhum arquivo sobe, só o código do vídeo.
      if (mode === "reel" && youtubeId && !files.length) {
        const { error } = await supabase.from("posts").insert({
          author_id: me.id,
          caption,
          location: location || null,
          post_type: "reel",
          youtube_video_id: youtubeId,
          allow_comments: allowComments,
        });
        if (error) throw error;
        await onDone("Vídeo publicado no Movah Play.");
        return;
      }
      const controller = new AbortController();
      optimizeAbortRef.current = controller;
      const results: OptimizeResult[] = [];
      for (const file of files) {
        results.push(await optimizeMediaForUpload(file, {
          signal: controller.signal,
          onProgress: setOptimizing,
          trimToSeconds: maxVideoSeconds,
          maxBytes: maxSizeMb * 1024 * 1024,
        }));
      }
      setOptimizing(null);
      const uploadFiles = results.map((result) => result.file);
      if (mode === "story") {
        const file = uploadFiles[0];
        const storyId = crypto.randomUUID();
        const path = `${me.id}/${storyId}/${safeFileName(file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("story-media", path, file);
        if (uploadError) throw uploadError;
        const { error } = await supabase.from("stories").insert({
          id: storyId,
          author_id: me.id,
          storage_path: path,
          media_type: file.type.startsWith("video/") ? "video" : "image",
          caption,
        });
        if (error) {
          await supabase.storage.from("story-media").remove(withVariantPaths([path]));
          throw error;
        }
        await onDone(withOptimizationNotice("Story publicado por 24 horas.", results));
        return;
      }

      // Mídia primeiro, publicação depois: ninguém vê post sem foto
      // enquanto o envio acontece. Se algo falhar, limpa o que subiu.
      const postId = crypto.randomUUID();
      const uploadedPaths: string[] = [];
      const coverPaths: Array<string | null> = uploadFiles.map(() => null);
      const mediaPaths: string[] = [];
      try {
        for (const [position, file] of uploadFiles.entries()) {
          const path = `${me.id}/${postId}/${position}-${safeFileName(file.name)}`;
          const { error: uploadError } = await uploadMediaWithVariants("post-media", path, file);
          if (uploadError) throw uploadError;
          uploadedPaths.push(path);
          mediaPaths.push(path);
          // Capa escolhida: comprimida como as outras imagens e
          // guardada junto do vídeo (some junto quando ele some).
          // Sem capa escolhida, o primeiro frame vira a capa: a grade
          // mostra imagem leve em vez de baixar o vídeo pra miniatura.
          const chosenCover = file.type.startsWith("video/")
            ? covers[coverKeyFor(files[position])] ?? await captureVideoFrame(file, 0.1).catch(() => undefined)
            : undefined;
          if (chosenCover) {
            const coverResult = await optimizeMediaForUpload(chosenCover, { maxDimension: 1080, quality: 0.82 });
            const coverFile = coverResult.file;
            const coverPath = `${me.id}/${postId}/${position}-capa-${safeFileName(coverFile.name)}`;
            const { error: coverError } = await uploadMediaWithVariants("post-media", coverPath, coverFile);
            if (coverError) throw coverError;
            uploadedPaths.push(coverPath);
            coverPaths[position] = coverPath;
          }
        }
        const expiresAt = mode === "feed" && !(mayPublishPermanent && duration === "permanent")
          ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
          : null;
        const { error: postError } = await supabase.from("posts").insert({
          id: postId,
          author_id: me.id,
          caption,
          location: location || null,
          post_type: mode,
          expires_at: expiresAt,
          allow_comments: allowComments,
        });
        if (postError) throw postError;
        const { error: mediaError } = await supabase.from("post_media").insert(
          uploadFiles.map((file, position) => ({
            post_id: postId,
            storage_path: mediaPaths[position],
            media_type: file.type.startsWith("video/") ? "video" : "image",
            position,
            cover_path: coverPaths[position],
          })),
        );
        if (mediaError) {
          await supabase.from("posts").delete().eq("id", postId);
          throw mediaError;
        }
        await onDone(withOptimizationNotice(
          mode === "reel"
            ? "Vídeo publicado no Movah Play."
            : expiresAt
              ? "Publicação criada. Ela some em 24 horas."
              : "Publicação fixa criada.",
          results,
        ));
      } catch (err) {
        if (uploadedPaths.length) {
          const { error: cleanupError } = await supabase.storage.from("post-media").remove(withVariantPaths(uploadedPaths));
          if (cleanupError) {
            onError("Não foi possível publicar e a mídia enviada não pôde ser limpa agora. Tente de novo.");
            return;
          }
        }
        throw err;
      }
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setOptimizing(null);
      submitRef.current = false;
      setBusy(false);
    }
  }

  // Botão + só tem Publicação e Story: o Movah Play já tem acesso
  // próprio no menu, e adicionar vídeo curto é dentro da tela dele
  // (modo travado, só admin/autorizado).
  const modeTabs = (
    <div className="create-mode-tabs" role="tablist" aria-label="Tipo de criação">
      <button type="button" role="tab" aria-selected={mode === "feed"} className={mode === "feed" ? "active" : ""} onClick={() => changeMode("feed")}>Publicação</button>
      <button type="button" role="tab" aria-selected={mode === "story"} className={mode === "story" ? "active" : ""} onClick={() => changeMode("story")}>Story</button>
    </div>
  );

  return (
    <div className="create-studio" role="dialog" aria-modal="true" aria-label="Criar na Movah">
      <input
        ref={galleryRef}
        className="sr-only"
        type="file"
        accept={mode === "reel" ? "video/*,.mov,.mp4,.m4v" : "image/*,video/*,.heic,.heif,.avif,.mov,.mp4,.m4v"}
        multiple={mode === "feed"}
        disabled={busy}
        onChange={(event) => {
          void acceptFiles([...(event.target.files ?? [])], appendRef.current);
          event.target.value = "";
          setCameraHidden(false);
        }}
      />
      <input
        ref={deviceRef}
        className="sr-only"
        type="file"
        accept={mode === "reel" ? "video/*,.mov,.mp4,.m4v" : "image/*,video/*,.heic,.heif,.avif,.mov,.mp4,.m4v"}
        capture="environment"
        disabled={busy}
        onChange={(event) => {
          void acceptFiles([...(event.target.files ?? [])], false);
          event.target.value = "";
          setCameraHidden(false);
        }}
      />

      {me.is_suspended ? (
        <div className="create-suspended">
          <button type="button" className="camera-glass-btn" onClick={onClose} aria-label="Fechar"><NavIcon target="close" /></button>
          <h1>Conta suspensa</h1>
          <p>Você não pode publicar enquanto a suspensão estiver ativa.</p>
        </div>
      ) : step === "capture" ? (
        reelEntry && mode === "reel" ? (
          <div className="create-suspended">
            <button type="button" className="camera-glass-btn" onClick={requestClose} aria-label="Fechar"><NavIcon target="close" /></button>
            <h1>Novo vídeo no Movah Play</h1>
            {youtubePanel ? (
              <>
                <p>Suba o vídeo no YouTube (Shorts) e cole o link aqui. Ele toca dentro da Movah e o arquivo fica lá.</p>
                <input
                  value={youtubeLink}
                  onChange={(event) => setYoutubeLink(event.target.value)}
                  placeholder="Cole o link do vídeo ou do Shorts"
                  inputMode="url"
                  autoComplete="off"
                  aria-label="Link do vídeo do YouTube"
                  style={{ width: "min(100%, 420px)", minHeight: 52, borderRadius: 14, border: "1px solid var(--line)", background: "rgba(255,255,255,.07)", color: "#fff", padding: ".8rem 1rem", font: "inherit" }}
                />
                <button type="button" className="btn" disabled={youtubeChecking || !youtubeLink.trim()} onClick={() => void applyYouTubeLink()}>
                  {youtubeChecking ? "Conferindo…" : "Usar este vídeo"}
                </button>
                <button type="button" className="btn secondary" disabled={youtubeChecking} onClick={() => setYoutubePanel(false)}>Voltar</button>
              </>
            ) : (
              <>
                <p>Como você quer adicionar?</p>
                <button type="button" className="btn" onClick={() => setReelEntry(false)}>
                  <Icon name="play" size={19} /> Gravar agora
                </button>
                <button type="button" className="btn secondary" onClick={() => handleFallback("gallery")}>
                  Escolher da galeria
                </button>
                <button type="button" className="btn secondary" onClick={() => setYoutubePanel(true)}>
                  Colar link do YouTube
                </button>
                {!lockMode && modeTabs}
              </>
            )}
          </div>
        ) : picking ? (
          <div className="create-suspended" role="status" aria-live="polite">
            <MovahLoader />
            <p>Carregando seu arquivo…</p>
          </div>
        ) : cameraHidden ? (
          <div className="create-suspended">
            <p>Abrindo a galeria…</p>
            <button
              type="button"
              className="btn secondary"
              onClick={() => {
                setCameraHidden(false);
                galleryReturnFocusRef.current?.focus?.();
              }}
            >
              <Icon name="back" size={18} />Voltar para a câmera
            </button>
          </div>
        ) : (
          <>
          <CameraCapture
            embedded
            initialMode={mode === "reel" ? "video" : "photo"}
            allowPhoto={mode !== "reel"}
            allowVideo
            hideModeTabs={mode === "reel"}
            maxVideoSeconds={maxVideoSeconds}
            onClose={requestClose}
            onPick={(file) => void acceptFiles([file], false)}
            onFallback={handleFallback}
            footer={lockMode ? undefined : modeTabs}
          />
          {mode === "reel" && !youtubePanel && (
            <button type="button" className="create-youtube-open" onClick={() => setYoutubePanel(true)}>
              <Icon name="play" size={19} /> Colar link do YouTube
            </button>
          )}
          {mode === "reel" && youtubePanel && (
            <div className="create-youtube-panel" role="dialog" aria-label="Publicar com link do YouTube">
              <strong>Vídeo do YouTube no Movah Play</strong>
              <p>Suba o vídeo no YouTube (Shorts) e cole o link aqui. Ele toca dentro da Movah e o arquivo fica lá, sem ocupar espaço aqui.</p>
              <input
                value={youtubeLink}
                onChange={(event) => setYoutubeLink(event.target.value)}
                placeholder="Cole o link do vídeo ou do Shorts"
                inputMode="url"
                autoComplete="off"
                aria-label="Link do vídeo do YouTube"
              />
              <div className="create-youtube-actions">
                <button type="button" className="btn secondary" disabled={youtubeChecking} onClick={() => setYoutubePanel(false)}>Voltar</button>
                <button type="button" className="btn" disabled={youtubeChecking || !youtubeLink.trim()} onClick={() => void applyYouTubeLink()}>
                  {youtubeChecking ? "Conferindo…" : "Usar este vídeo"}
                </button>
              </div>
            </div>
          )}
          </>
        )
      ) : (
        <form
          className="create-details"
          onSubmit={submit}
          style={visibleViewport ? {
            height: `${visibleViewport.height}px`,
            transform: visibleViewport.offsetTop ? `translateY(${visibleViewport.offsetTop}px)` : undefined,
          } : undefined}
          onFocus={(event) => {
            const field = event.target;
            if (!(field instanceof HTMLTextAreaElement) && !(field instanceof HTMLInputElement)) return;
            window.setTimeout(() => scrollCreateFieldIntoView(field), 80);
            window.setTimeout(() => scrollCreateFieldIntoView(field), 360);
          }}
        >
          <header className="create-details-head">
            <button
              type="button"
              className="camera-glass-btn"
              aria-label="Voltar para a câmera"
              disabled={busy}
              onClick={requestBackToCamera}
            >
<Icon name="back" />
            </button>
            <strong>{mode === "story" ? "Novo story" : mode === "reel" ? "Novo vídeo no Movah Play" : "Nova publicação"}</strong>
            <button type="submit" className="create-publish-link" disabled={busy}>
              {busy ? <><MovahLoader small /> Publicando…</> : "Publicar"}
            </button>
          </header>

          <div className="create-details-scroll" ref={detailsScrollRef}>
            <div className="create-preview-main">
              {youtubeId && !files.length ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="create-youtube-thumb" src={youTubeThumbnailUrl(youtubeId)} alt="Capa do vídeo do YouTube" />
              ) : previews[Math.min(selectedPreview, Math.max(0, previews.length - 1))] && (() => {
                const preview = previews[Math.min(selectedPreview, previews.length - 1)];
                return preview.file.type.startsWith("video/")
                  ? <PreviewVideo key={preview.url} src={preview.url} loop onLoadedMetadata={(video) => primeVideoFrame(video)} />
                  // eslint-disable-next-line @next/next/no-img-element
                  : <img key={preview.url} src={preview.url} alt="Prévia da publicação" />;
              })()}
              {files.length > 1 && (
                <span className="create-preview-count">
                  {Math.min(selectedPreview, files.length - 1) + 1}/{files.length}
                </span>
              )}
            </div>

            {files.length > 0 && (() => {
              const selected = files[Math.min(selectedPreview, files.length - 1)];
              const selectedIndex = Math.min(selectedPreview, files.length - 1);
              return (
                <div className="create-edit-actions">
                  <button type="button" className="btn secondary small" disabled={busy} onClick={() => setEditingIndex(selectedIndex)}>
                    <Icon name="edit" size={16} />
                    {selected.type.startsWith("video/") ? "Escolher trecho e enquadrar" : "Enquadrar na grade"}
                  </button>
                </div>
              );
            })()}

            {mode === "feed" && (
              <div className="create-thumbs" aria-label="Mídias selecionadas">
                {previews.map(({ file, url }, index) => (
                  <span
                    className={`create-thumb ${index === selectedPreview ? "selected" : ""}`}
                    key={`${file.name}-${file.lastModified}-${index}`}
                  >
                    <button
                      type="button"
                      className="create-thumb-open"
                      aria-label={`Ver mídia ${index + 1}`}
                      aria-pressed={index === selectedPreview}
                      onClick={() => setSelectedPreview(index)}
                    >
                      {file.type.startsWith("video/")
                        ? <VideoThumb src={url} />
                        // eslint-disable-next-line @next/next/no-img-element
                        : <img src={url} alt="" />}
                    </button>
                    <button
                      type="button"
                      className="create-thumb-remove"
                      aria-label={`Remover mídia ${index + 1}`}
                      disabled={busy}
                      onClick={() => {
                        const next = files.filter((_, fileIndex) => fileIndex !== index);
                        setFiles(next);
                        setSelectedPreview((current) => Math.max(0, Math.min(current, next.length - 1)));
                        if (!next.length) setStep("capture");
                      }}
                    >
                      <NavIcon target="close" />
                    </button>
                    {files.length > 1 && (
                      <span className="create-thumb-move">
                        <button
                          type="button"
                          aria-label={`Mover mídia ${index + 1} para a esquerda`}
                          disabled={busy || index === 0}
                          onClick={() => {
                            const next = [...files];
                            [next[index - 1], next[index]] = [next[index], next[index - 1]];
                            setFiles(next);
                            setSelectedPreview(index - 1);
                          }}
                        >
                          <Icon name="chevronLeft" size={14} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Mover mídia ${index + 1} para a direita`}
                          disabled={busy || index === files.length - 1}
                          onClick={() => {
                            const next = [...files];
                            [next[index + 1], next[index]] = [next[index], next[index + 1]];
                            setFiles(next);
                            setSelectedPreview(index + 1);
                          }}
                        >
                          <Icon name="chevronRight" size={14} />
                        </button>
                      </span>
                    )}
                  </span>
                ))}
                {files.length < maxFiles && (
                  <button type="button" className="create-thumb add" disabled={busy} onClick={() => openGallery(true)} aria-label="Adicionar mais fotos ou vídeos">
                    <NavIcon target="create" />
                  </button>
                )}
              </div>
            )}

            {mode !== "story" && (() => {
              const selected = files[Math.min(selectedPreview, Math.max(0, files.length - 1))];
              if (!selected || !selected.type.startsWith("video/")) return null;
              const key = coverKeyFor(selected);
              return (
                <VideoCoverPicker
                  key={key}
                  file={selected}
                  cover={covers[key] ?? null}
                  disabled={busy}
                  onError={onError}
                  onChange={(cover) => setCovers((current) => {
                    const next = { ...current };
                    if (cover) next[key] = cover;
                    else delete next[key];
                    return next;
                  })}
                />
              );
            })()}

            <label className="create-field">
              <span>{mode === "story" ? "Texto do story (opcional)" : "Legenda"}</span>
              <textarea
                rows={3}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={captionLimit}
                placeholder={mode === "story" ? "Escreva algo…" : "Conte sobre seu treino… #hashtags"}
              />
              <span className="char-counter" aria-live="polite">{caption.length}/{captionLimit}</span>
            </label>
            {mode !== "story" && (
              <>
                <label className="create-field">
                  <span>Localização</span>
                  <input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} placeholder="Adicionar localização" />
                </label>
                <label className="create-toggle-row">
                  <span>Permitir comentários</span>
                  <input type="checkbox" checked={allowComments} onChange={(e) => setAllowComments(e.target.checked)} />
                </label>
                {mode === "feed" && (mayPublishPermanent ? (
                  <div className="create-field">
                    <span>Duração da publicação</span>
                    <div className="create-duration-tabs" role="tablist" aria-label="Duração da publicação">
                      <button type="button" role="tab" aria-selected={duration === "temporary"} className={duration === "temporary" ? "active" : ""} onClick={() => setDuration("temporary")}><Icon name="timer" size={16} /> Temporária · 24h</button>
                      <button type="button" role="tab" aria-selected={duration === "permanent"} className={duration === "permanent" ? "active" : ""} onClick={() => setDuration("permanent")}>📌 Fixa no perfil</button>
                    </div>
                  </div>
                ) : (
                  <p className="create-duration-note"><Icon name="timer" size={15} /> Publicação temporária: fica no feed por 24 horas e depois some.</p>
                ))}
              </>
            )}
          </div>

          <footer className="create-details-foot">
            {optimizing && (
              <MediaOptimizeProgress
                percent={optimizing.percent}
                label={optimizing.label}
                onCancel={() => optimizeAbortRef.current?.abort()}
              />
            )}
            <button type="submit" className="btn create-publish-btn" disabled={busy}>
              {optimizing ? <><MovahLoader small /> Preparando…</> : busy ? <><MovahLoader small /> Publicando…</> : mode === "story" ? "Publicar story" : mode === "reel" ? "Publicar no Movah Play" : "Publicar"}
            </button>
          </footer>
        </form>
      )}
      {editingIndex !== null && files[editingIndex] && (
        <MediaEditor
          key={`${files[editingIndex].name}-${files[editingIndex].lastModified}-${editingIndex}`}
          file={files[editingIndex]}
          aspect={mode === "feed" ? null : 9 / 16}
          maxVideoSeconds={maxVideoSeconds}
          title={mode === "story" ? "Story: trecho e enquadramento" : mode === "reel" ? "Movah Play: trecho e enquadramento" : "Publicação: trecho e enquadramento"}
          confirmLabel="Confirmar e continuar"
          onCancel={() => setEditingIndex(null)}
          onError={onError}
          onApply={(edited) => {
            const index = editingIndex;
            setFiles((current) => current.map((file, i) => (i === index ? edited : file)));
            setCovers((current) => {
              const next = { ...current };
              delete next[coverKeyFor(files[index])];
              return next;
            });
            setEditingIndex(null);
            (onNotice ?? onError)("Pronto: é esse trecho e esse enquadramento que vão publicar.");
          }}
        />
      )}
      {confirmingDiscard && (
        <ConfirmDialog
          title="Descartar o que você fez?"
          message={confirmingDiscard === "close"
            ? "Você já escreveu uma legenda ou escolheu mídia. Se sair agora, isso se perde."
            : "Voltar para a câmera apaga a mídia escolhida e a legenda escrita."}
          confirmLabel="Descartar"
          cancelLabel="Continuar editando"
          danger
          onConfirm={() => {
            const action = confirmingDiscard;
            setConfirmingDiscard(null);
            if (action === "close") {
              onClose();
            } else {
              setCaption("");
              setLocation("");
              setVisibleViewport(null);
              setFiles([]);
              setYoutubeId(null);
              setSelectedPreview(0);
              setStep("capture");
              setOverlayNonce((value) => value + 1);
            }
          }}
          onCancel={() => {
            setConfirmingDiscard(null);
            // A entrada do voltar já foi consumida: registra de novo.
            setOverlayNonce((value) => value + 1);
          }}
        />
      )}
    </div>
  );
}

function ProfileView({
  me, profileId, initialTab = "posts", onOpenProfile, onReport, onOpenCta, onOpenReel, onNotice, onError, onMessage,
  onCreatePost, onOpenSettings, onOpenPurchases, onHashtag, onMention, followStatusById, onFollowChanged, onNavigate, onPlayPlaylist,
}: {
  me: Profile;
  profileId: string;
  initialTab?: "posts" | "evolution" | "playlists" | "professional";
  onOpenProfile: (id: string) => void;
  onReport: (type: string, id: string) => void;
  onOpenCta: (post: Post) => void;
  onOpenReel: (post: Post) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onMessage: (profileId: string) => Promise<void>;
  onCreatePost: () => void;
  onOpenSettings: () => void;
  onOpenPurchases: () => void;
  onHashtag: (tag: string) => void;
  onMention: (username: string) => void;
  followStatusById: Record<string, "pending" | "accepted" | null>;
  onFollowChanged: (profileId: string, status: "pending" | "accepted" | null) => void;
  onNavigate: (target: NavTarget) => void;
  onPlayPlaylist: (items: AudioCatalogItem[], startIndex: number) => void;
}) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [saved, setSaved] = useState<Post[]>([]);
  const [tab, setTab] = useState<"posts" | "saved" | "evolution" | "playlists" | "professional">(initialTab);
  const [followStatus, setFollowStatus] = useState<"none" | "pending" | "accepted">("none");
  const [blocked, setBlocked] = useState(false);
  const [counts, setCounts] = useState({ posts: 0, followers: 0, following: 0 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [loadError, setLoadError] = useState("");
  const [followScreen, setFollowScreen] = useState<"followers" | "following" | null>(null);
  const [followLists, setFollowLists] = useState<Partial<Record<"followers" | "following", { rows: Profile[]; hasMore: boolean }>>>({});
  const [followSearch, setFollowSearch] = useState("");
  const [postsCursor, setPostsCursor] = useState<string | null>(null);
  const [postsHasMore, setPostsHasMore] = useState(false);
  const [savedCursor, setSavedCursor] = useState<string | null>(null);
  const [savedHasMore, setSavedHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [followListBusy, setFollowListBusy] = useState(false);
  const [confirmingUnfollow, setConfirmingUnfollow] = useState<Profile | null>(null);
  const [confirmingBlock, setConfirmingBlock] = useState(false);
  const followBusyRef = useRef<Set<string>>(new Set());
  const isMine = profileId === me.id;
  const [, setClockTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setClockTick((value) => value + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  // Seguir/desseguir em outra tela reflete neste perfil (ajuste no render).
  const syncedFollowStatus = followStatusById[profileId];
  const [seenSyncedFollow, setSeenSyncedFollow] = useState(syncedFollowStatus);
  if (syncedFollowStatus !== seenSyncedFollow) {
    setSeenSyncedFollow(syncedFollowStatus);
    if (syncedFollowStatus !== undefined) setFollowStatus(syncedFollowStatus ?? "none");
  }

  const load = useCallback(async () => {
    const supabase = getSupabase();
    // Perfil válido continua utilizável mesmo se posts/contadores falharem.
    let loadedProfile: Profile | null = null;
    try {
      loadedProfile = await getProfile(profileId);
    } catch (err) {
      onError(errorMessage(err));
      setLoading(false);
      return;
    }
    setProfile(loadedProfile);
    if (!loadedProfile) {
      // Mesmo sem perfil visível, se fui eu quem bloqueou, o caminho
      // de desbloquear precisa continuar alcançável.
      const { data: blockRow } = await supabase
        .from("blocks").select("blocked_id")
        .eq("blocker_id", me.id).eq("blocked_id", profileId).maybeSingle();
      setBlocked(Boolean(blockRow));
      setLoading(false);
      return;
    }
    const [postsResult, countsResult, followResult, blockResult, savedResult] = await Promise.allSettled([
      loadProfilePostsPage(me.id, profileId),
      supabase.rpc("profile_counts", { target_id: profileId }),
      supabase.from("follows").select("status").eq("follower_id", me.id).eq("following_id", profileId).maybeSingle(),
      supabase.from("blocks").select("blocked_id").eq("blocker_id", me.id).eq("blocked_id", profileId).maybeSingle(),
      isMine ? loadSavedPostsPage(me.id) : Promise.resolve({ items: [] as Post[], hasMore: false, nextCursor: null }),
    ]);
    let partial = false;
    if (postsResult.status === "fulfilled") { setPosts(postsResult.value.items); setPostsCursor(postsResult.value.nextCursor); setPostsHasMore(postsResult.value.hasMore); } else partial = true;
    if (countsResult.status === "fulfilled" && !countsResult.value.error) {
      setCounts(countsResult.value.data ?? {
        posts: postsResult.status === "fulfilled" ? postsResult.value.items.length : 0,
        followers: 0,
        following: 0,
      });
    } else partial = true;
    if (followResult.status === "fulfilled" && !followResult.value.error) {
      setFollowStatus((followResult.value.data?.status as "pending" | "accepted" | undefined) ?? "none");
    } else partial = true;
    if (blockResult.status === "fulfilled" && !blockResult.value.error) {
      setBlocked(Boolean(blockResult.value.data));
    } else partial = true;
    if (savedResult.status === "fulfilled") { setSaved(savedResult.value.items); setSavedCursor(savedResult.value.nextCursor); setSavedHasMore(savedResult.value.hasMore); } else partial = true;
    setLoadError(partial ? "Parte do perfil não carregou agora (publicações ou contadores)." : "");
    setLoading(false);
  }, [isMine, me.id, onError, profileId]);

  // Busca de dados no Supabase ao montar/trocar dependências; setState ocorre após awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);


  async function loadMoreProfilePosts() {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      if (tab === "saved") {
        const page = await loadSavedPostsPage(me.id, savedCursor);
        setSaved((rows) => [...rows, ...page.items.filter((post) => !rows.some((row) => row.id === post.id))]);
        setSavedCursor(page.nextCursor); setSavedHasMore(page.hasMore);
      } else {
        const page = await loadProfilePostsPage(me.id, profileId, postsCursor);
        setPosts((rows) => [...rows, ...page.items.filter((post) => !rows.some((row) => row.id === post.id))]);
        setPostsCursor(page.nextCursor); setPostsHasMore(page.hasMore);
      }
    } catch (err) { onError(errorMessage(err)); } finally { setLoadingMore(false); }
  }

  async function refreshProfilePost(postId: string) {
    try {
      const fresh = await loadPostById(me.id, postId);
      const apply = (rows: Post[]) => fresh ? rows.map((post) => (post.id === postId ? fresh : post)) : rows.filter((post) => post.id !== postId);
      setPosts(apply);
      setSaved((rows) => fresh && !fresh.saved_by_me ? rows.filter((post) => post.id !== postId) : apply(rows));
      setSelectedPost(fresh);
    } catch { /* mantém a tela */ }
  }

  async function toggleFollow() {
    if (!profile || busy) return;
    if (followStatus === "accepted" && profile.is_private) {
      setConfirmingUnfollow(profile);
      return;
    }
    await applyToggleFollow(profile, followStatus !== "none");
  }

  async function applyToggleFollow(target: Profile, following: boolean) {
    if (followBusyRef.current.has(target.id)) return;
    followBusyRef.current.add(target.id);
    const isProfileTarget = target.id === profileId;
    if (isProfileTarget) setBusy(true);
    try {
      const supabase = getSupabase();
      if (!following) {
        const status = target.is_private ? "pending" : "accepted";
        const { error } = await supabase.from("follows").insert({ follower_id: me.id, following_id: target.id, status });
        if (error) throw error;
        if (isProfileTarget) setFollowStatus(status);
        onFollowChanged(target.id, status);
        onNotice(status === "pending" ? "Solicitação enviada." : `Você começou a seguir @${target.username}.`);
      } else {
        const { error } = await supabase.from("follows").delete().eq("follower_id", me.id).eq("following_id", target.id);
        if (error) throw error;
        if (isProfileTarget) setFollowStatus("none");
        onFollowChanged(target.id, null);
        onNotice(`Você deixou de seguir @${target.username}.`);
      }
      setConfirmingUnfollow(null);
      setFollowLists((current) => Object.fromEntries(
        Object.entries(current).map(([kind, list]) => [kind, list ? {
          ...list,
          rows: list.rows.map((row) => row.id === target.id
            ? { ...row, follow_status: following ? null : target.is_private ? "pending" : "accepted" }
            : row),
        } : list]),
      ) as typeof current);
      if (isProfileTarget) await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      followBusyRef.current.delete(target.id);
      if (isProfileTarget) setBusy(false);
    }
  }

  async function toggleBlock() {
    if (busy) return;
    if (!blocked) {
      setConfirmingBlock(true);
      return;
    }
    await applyToggleBlock();
  }

  async function applyToggleBlock() {
    setBusy(true);
    try {
      const supabase = getSupabase();
      if (blocked) {
        const { error } = await supabase.from("blocks").delete().eq("blocker_id", me.id).eq("blocked_id", profileId);
        if (error) throw error;
        setBlocked(false);
        onNotice("Perfil desbloqueado.");
      } else {
        const { error } = await supabase.from("blocks").insert({ blocker_id: me.id, blocked_id: profileId });
        if (error) throw error;
        await supabase.from("follows").delete().eq("follower_id", me.id).eq("following_id", profileId);
        await supabase.from("follows").delete().eq("follower_id", profileId).eq("following_id", me.id);
        setBlocked(true);
        setFollowStatus("none");
        onFollowChanged(profileId, null);
        onNotice("Perfil bloqueado.");
      }
      setConfirmingBlock(false);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const canViewFollowLists = !blocked && (isMine || !profile?.is_private || followStatus === "accepted");

  async function loadFollowKind(kind: "followers" | "following", offset = 0, search = "") {
    if (!profile) return;
    setFollowListBusy(true);
    try {
      const page = await loadFollowList(profile.id, kind, me.id, offset, 100, search);
      setFollowLists((current) => ({
        ...current,
        [kind]: {
          rows: offset
            ? [...(current[kind]?.rows ?? []), ...page.items.filter((row) => !(current[kind]?.rows ?? []).some((item) => item.id === row.id))]
            : page.items,
          hasMore: page.hasMore,
        },
      }));
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setFollowListBusy(false);
    }
  }

  // Tela cheia de verdade (fundo sólido), abre na aba tocada.
  // Perfil privado/bloqueado: abre igual, mas explica sem vazar lista.
  function openFollowScreen(kind: "followers" | "following") {
    setFollowSearch("");
    setFollowScreen(kind);
    if (canViewFollowLists && !followLists[kind]) void loadFollowKind(kind);
    if (!(window.history.state as { movahFollowScreen?: boolean } | null)?.movahFollowScreen) {
      window.history.pushState(
        { movahView: "profile", profileId, movahFollowScreen: true },
        "",
        urlWithoutDestinationParams("#/perfil"),
      );
    }
  }

  function closeFollowScreen() {
    if ((window.history.state as { movahFollowScreen?: boolean } | null)?.movahFollowScreen) {
      window.history.back();
      return;
    }
    setFollowScreen(null);
  }

  useEffect(() => {
    if (!followScreen) return;
    const onPopState = (event: PopStateEvent) => {
      const state = event.state as { movahFollowScreen?: boolean } | null;
      if (!state?.movahFollowScreen) setFollowScreen(null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [followScreen]);

  // Busca de seguidores/seguindo no servidor: vale pra lista toda,
  // não só pra página que já tinha carregado na tela.
  const followSearchFirstRef = useRef(true);
  useEffect(() => {
    if (!followScreen || !canViewFollowLists) return;
    if (followSearchFirstRef.current) { followSearchFirstRef.current = false; return; }
    const timer = window.setTimeout(() => {
      void loadFollowKind(followScreen, 0, followSearch);
    }, 350);
    return () => window.clearTimeout(timer);
    // loadFollowKind lê o estado atual; disparar só por busca/aba.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followSearch, followScreen]);

  async function removeFollower(target: Profile) {
    if (!window.confirm(
      `Remover @${target.username} dos seus seguidores? ` +
      (profile?.is_private
        ? "A pessoa perde o acesso ao seu perfil privado e precisaria ser aceita de novo."
        : "Ela deixa de seguir você (pode seguir de novo quando quiser, já que seu perfil é público)."),
    )) return;
    try {
      const { error } = await getSupabase().from("follows").delete()
        .eq("follower_id", target.id).eq("following_id", me.id);
      if (error) throw error;
      setFollowLists((current) => ({
        ...current,
        followers: current.followers
          ? { ...current.followers, rows: current.followers.rows.filter((row) => row.id !== target.id) }
          : current.followers,
      }));
      setCounts((current) => ({ ...current, followers: Math.max(0, current.followers - 1) }));
      onNotice(`@${target.username} foi removido(a) dos seus seguidores.`);
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  async function toggleFollowInList(target: Profile) {
    const status = followStatusById[target.id] !== undefined
      ? followStatusById[target.id]
      : target.follow_status ?? null;
    if (status === "accepted" && target.is_private) {
      setConfirmingUnfollow(target);
      return;
    }
    await applyToggleFollow(target, Boolean(status));
  }

  if (loading) return <Loading inline text="Carregando perfil..." />;
  if (!profile) {
    return (
      <>
        <Empty title={blocked ? "Você bloqueou este perfil" : "Perfil indisponível"}>
          <p>
            {blocked
              ? "Enquanto o bloqueio estiver ativo, vocês não veem o conteúdo um do outro. Você pode desbloquear quando quiser."
              : "Este perfil pode ser privado, ter sido suspenso ou não existir mais."}
          </p>
          {blocked && (
            <button className="btn" onClick={() => void toggleBlock()} disabled={busy}>
              Desbloquear perfil
            </button>
          )}
        </Empty>
        {confirmingUnfollow && (
          <ConfirmDialog
            title={`Deixar de seguir @${confirmingUnfollow.username}?`}
            message="Este perfil é privado. Se deixar de seguir, você perde o acesso às publicações e precisará ser aceito de novo para voltar."
            confirmLabel="Deixar de seguir"
            busy={busy}
            onConfirm={() => void applyToggleFollow(confirmingUnfollow, true)}
            onCancel={() => setConfirmingUnfollow(null)}
          />
        )}
      </>
    );
  }

  const visiblePosts = tab === "saved" ? saved : posts;
  return (
    <>
      <section className="card profile-head">
        <div className="profile-top">
          <span className="profile-avatar-ring"><Avatar profile={profile} linkToProfile={false} /></span>
          <div className="stats">
            <span><strong>{counts.posts}</strong>publicações</span>
            <button
              type="button"
              className="stat-button"
              title="Ver seguidores"
              onClick={() => openFollowScreen("followers")}
            >
              <strong>{counts.followers}</strong>seguidores
            </button>
            <button
              type="button"
              className="stat-button"
              title="Ver quem segue"
              onClick={() => openFollowScreen("following")}
            >
              <strong>{counts.following}</strong>seguindo
            </button>
          </div>
        </div>
        <div className="profile-identity">
            <h1 className="profile-username">@{profile.username}</h1>
            <div className="profile-display-name">{profile.display_name}</div>
            <ListeningPill profile={profile} className="profile-listening" />
            <div className="row" style={{ marginTop: ".5rem", flexWrap: "wrap" }}>
              {profile.is_private && <span className="badge">Perfil privado</span>}
              {profile.role === "admin" && <span className="badge green">Admin da Movah</span>}
              {profile.role === "moderator" && <span className="badge">Moderação</span>}
              <ProfessionalBadge specialty={profile.professional_specialty} />
              <GameLevelChip profileId={profile.id} onOpenGame={isMine ? () => onNavigate("game") : undefined} />
              {profile.fitness_goal && <span className="badge">Meta: {profile.fitness_goal}</span>}
            </div>
        </div>
        {profile.bio && <p className="caption">{profile.bio}</p>}
        {profile.website && <a className="profile-website" href={profile.website} target="_blank" rel="noreferrer">{profile.website}</a>}
        {isMine
          ? <WorkoutTodayCard meId={me.id} onNotice={onNotice} onError={onError} />
          : <WorkoutProfileSummary profileId={profile.id} />}
        <GameProfileProofs profileId={profile.id} isMine={isMine} />
        {!isMine && (
          <div className="profile-actions">
            <button className="btn" onClick={toggleFollow} disabled={busy || blocked}>
              {followStatus === "accepted" ? "Deixar de seguir" : followStatus === "pending" ? "Cancelar solicitação" : profile.is_private ? "Solicitar seguir" : "Seguir"}
            </button>
            <IconButton icon="message" label="Enviar mensagem" onClick={() => void onMessage(profile.id)} disabled={blocked} />
            <ActionMenu
              label="Opções do perfil"
              items={[
                { icon: "ban", label: blocked ? "Desbloquear perfil" : "Bloquear perfil", danger: !blocked, disabled: busy, onClick: () => void toggleBlock() },
                { icon: "flag", label: "Denunciar perfil", onClick: () => onReport("profile", profile.id) },
              ]}
            />
          </div>
        )}
        {!isMine && blocked && (
          <div className="profile-state-note" role="status">
            <strong>Você bloqueou este perfil.</strong>
            <p>Vocês não veem as publicações um do outro enquanto o bloqueio estiver ativo.</p>
            <button type="button" className="btn small" disabled={busy} onClick={() => void toggleBlock()}>
              Desbloquear perfil
            </button>
          </div>
        )}
        {!isMine && !blocked && profile.is_private && followStatus !== "accepted" && (
          <div className="profile-state-note" role="status">
            <strong>Perfil privado.</strong>
            <p>
              {followStatus === "pending"
                ? "Sua solicitação foi enviada. As publicações aparecem aqui quando ela for aceita."
                : "As publicações e listas deste perfil só aparecem para quem foi aceito como seguidor. Solicite seguir para pedir acesso."}
            </p>
          </div>
        )}
        {isMine && (!profile.avatar_url || !profile.bio || !profile.fitness_goal) && (
          <div className="profile-complete">
            <p>
              <strong>Complete seu perfil:</strong>{" "}
              {[
                !profile.avatar_url ? "foto" : null,
                !profile.bio ? "bio" : null,
                !profile.fitness_goal ? "meta fitness" : null,
              ].filter(Boolean).join(", ")}.
              Perfil completo ajuda as pessoas a encontrarem você.
            </p>
            <button type="button" className="btn small" onClick={onOpenSettings}>
              <Icon name="edit" size={16} />Completar agora
            </button>
          </div>
        )}
        {loadError && <SectionError message={loadError} onRetry={() => void load()} />}
        {isMine && <DiscoveryShortcuts onNavigate={onNavigate} includeEvolution={false} />}
        <div className="tabs icon-tabs" role="tablist" aria-label="Seções do perfil">
          <button role="tab" aria-selected={tab === "posts"} aria-label="Publicações" title="Publicações" className={tab === "posts" ? "active" : ""} onClick={() => setTab("posts")}><Icon name="grid" /></button>
          {isMine && <button role="tab" aria-selected={tab === "saved"} aria-label="Salvos" title="Salvos" className={tab === "saved" ? "active" : ""} onClick={() => setTab("saved")}><Icon name="bookmark" filled={tab === "saved"} /></button>}
          <button role="tab" aria-selected={tab === "evolution"} aria-label="Evolução" title="Evolução" className={tab === "evolution" ? "active" : ""} onClick={() => setTab("evolution")}><Icon name="chart" /></button>
          <button role="tab" aria-selected={tab === "playlists"} aria-label="Playlists" title="Playlists" className={tab === "playlists" ? "active" : ""} onClick={() => setTab("playlists")}><Icon name="music" /></button>
          {(isMine || profile.professional_specialty) && (
            <button role="tab" aria-selected={tab === "professional"} aria-label="Profissional" title={isMine ? "Ser profissional" : "Profissional"} className={tab === "professional" ? "active" : ""} onClick={() => setTab("professional")}><Icon name="briefcase" /></button>
          )}
        </div>
      </section>

      {tab === "professional" ? (
        <ProfessionalTab
          me={me}
          profile={profile}
          isMine={isMine}
          onNotice={onNotice}
          onError={onError}
          onMessage={onMessage}
          onOpenPurchases={onOpenPurchases}
        />
      ) : tab === "playlists" ? (
        <ProfilePlaylists
          meId={me.id}
          profileId={profile.id}
          isMine={isMine}
          ownerName={profile.display_name}
          onPlayPlaylist={onPlayPlaylist}
          onOpenRadio={() => onNavigate("radio")}
          onNotice={onNotice}
          onError={onError}
        />
      ) : tab === "evolution" ? (
        <EvolutionView me={me} profile={profile} onNotice={onNotice} onError={onError} />
      ) : visiblePosts.length === 0 ? (
        <Empty title={tab === "saved" ? "Nenhuma publicação salva" : "Nenhuma publicação ainda"}>
          {isMine && tab === "posts" ? (
            <>
              <p>Publique seu primeiro treino, foto ou vídeo no Movah Play para movimentar seu perfil.</p>
              <button className="btn" onClick={onCreatePost}><Icon name="create" size={19} />Publicar agora</button>
            </>
          ) : (
            <p>{isMine ? "As publicações que você salvar aparecem aqui." : "Este perfil ainda não publicou nada visível para você."}</p>
          )}
        </Empty>
      ) : (
        <section className="grid" aria-label="Grade de publicações">
          {visiblePosts.map((post) => {
            const media = post.media?.[0];
            return (
              <button
                className="grid-item"
                key={post.id}
                aria-label={post.post_type === "reel" ? "Abrir no Movah Play" : "Abrir publicação"}
                onClick={() => (post.post_type === "reel" ? onOpenReel(post) : setSelectedPost(post))}
              >
                {post.youtube_video_id
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={youTubeThumbnailUrl(post.youtube_video_id)} alt="" loading="lazy" />
                  : media?.url && (media.media_type === "video"
                    ? <VideoThumb src={media.url} coverUrl={media.cover_url} coverPath={media.cover_path} />
                    : (
                      <SignedImage bucket="post-media" path={media.storage_path} url={media.url} alt="" transformWidth={360} width={360} height={360} />
                    ))}
                {(post.post_type === "reel" || (post.media?.length ?? 0) > 1) && (
                  <span className="grid-item-badge"><Icon name={post.post_type === "reel" ? "reels" : "gallery"} /></span>
                )}
                {temporaryPostLabel(post) && <span className="explore-tile-temp"><Icon name="timer" size={13} /> {temporaryPostLabel(post)}</span>}
                <span className="grid-item-meta"><Icon name="heart" filled />{post.likes_count ?? 0}</span>
              </button>
            );
          })}
        </section>
      )}
      {tab !== "evolution" && tab !== "playlists" && tab !== "professional" && (tab === "saved" ? savedHasMore : postsHasMore) && (
        <div className="load-more-row">
          <button type="button" className="btn secondary" disabled={loadingMore} onClick={() => void loadMoreProfilePosts()}>
            {loadingMore ? <MovahLoader small /> : "Carregar mais publicações"}
          </button>
        </div>
      )}

      {followScreen && (
        <section className="follow-screen" aria-label={followScreen === "followers" ? "Seguidores" : "Seguindo"}>
          <div className="follow-screen-head">
            <IconButton icon="back" label="Voltar ao perfil" onClick={closeFollowScreen} />
            <div className="grow">
              <h2>@{profile.username}</h2>
              <span className="muted">{profile.display_name}</span>
            </div>
          </div>
          <div className="follow-screen-tabs" role="tablist" aria-label="Seguidores e seguindo">
            <button
              type="button" role="tab" aria-selected={followScreen === "followers"}
              className={followScreen === "followers" ? "active" : ""}
              onClick={() => { setFollowScreen("followers"); if (canViewFollowLists && !followLists.followers) void loadFollowKind("followers"); }}
            >
              Seguidores · {counts.followers}
            </button>
            <button
              type="button" role="tab" aria-selected={followScreen === "following"}
              className={followScreen === "following" ? "active" : ""}
              onClick={() => { setFollowScreen("following"); if (canViewFollowLists && !followLists.following) void loadFollowKind("following"); }}
            >
              Seguindo · {counts.following}
            </button>
          </div>
          {canViewFollowLists && (
            <div className="follow-screen-search">
              <label className="sr-only" htmlFor="movah-follow-search">Buscar pessoa</label>
              <input
                id="movah-follow-search"
                type="search"
                placeholder="Buscar por nome ou @usuário"
                value={followSearch}
                onChange={(event) => setFollowSearch(event.target.value)}
              />
            </div>
          )}
          <div className="follow-screen-body">
            {!canViewFollowLists ? (
              <div className="follow-screen-note">
                <strong>{blocked ? "Perfil bloqueado" : "Perfil privado"}</strong>
                <p className="muted">
                  {blocked
                    ? "Você bloqueou este perfil, então a lista de seguidores e de quem ele segue fica escondida."
                    : "A lista de seguidores e de quem este perfil segue só aparece para quem já foi aceito como seguidor."}
                </p>
                {blocked && (
                  <button type="button" className="btn small" disabled={busy} onClick={() => void toggleBlock()}>
                    Desbloquear perfil
                  </button>
                )}
              </div>
            ) : (() => {
              const list = followLists[followScreen];
              const term = followSearch.trim().toLowerCase().replace(/^@/, "");
              const rows = list?.rows ?? [];
              if (followListBusy && rows.length === 0) return <Loading inline text="Carregando pessoas..." />;
              if (!rows.length) {
                return (
                  <div className="follow-screen-note">
                    <strong>{term ? "Ninguém com esse nome aqui" : followScreen === "followers" ? "Nenhum seguidor ainda" : "Não segue ninguém ainda"}</strong>
                    <p className="muted">{term ? "Confira a escrita ou limpe a busca para ver todo mundo." : "Quando houver pessoas, elas aparecem nesta lista."}</p>
                  </div>
                );
              }
              return (
                <div className="list">
                  {rows.map((row) => (
                    <div className="follow-row" key={row.id}>
                      <button
                        type="button"
                        className="follow-row-main"
                        onClick={() => { setFollowScreen(null); onOpenProfile(row.id); }}
                      >
                        <Avatar profile={row} />
                        <span className="follow-row-names">
                          <strong>{row.display_name}</strong>
                          <span className="muted">@{row.username}{row.id === me.id ? " · você" : ""}</span>
                          <ListeningPill profile={row} className="person-listening" />
                        </span>
                      </button>
                      {isMine && followScreen === "followers" && row.id !== me.id && (
                        <button
                          type="button"
                          className="btn danger small"
                          onClick={() => void removeFollower(row)}
                        >
                          Remover
                        </button>
                      )}
                      {row.id !== me.id && (
                        <>
                          <IconButton
                            icon="message"
                            label={`Enviar mensagem para @${row.username}`}
                            onClick={() => { setFollowScreen(null); void onMessage(row.id); }}
                          />
                          <button
                            type="button"
                            className={`btn small ${row.follow_status ? "secondary" : ""}`}
                            onClick={() => void toggleFollowInList(row)}
                          >
                            {row.follow_status === "accepted" ? "Seguindo" : row.follow_status === "pending" ? "Solicitado" : row.is_private ? "Solicitar" : "Seguir"}
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                  {list?.hasMore && (
                    <button
                      type="button" className="btn secondary" disabled={followListBusy}
                      onClick={() => void loadFollowKind(followScreen, list.rows.length, followSearch)}
                    >
                      {followListBusy ? <MovahLoader small /> : "Carregar mais pessoas"}
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {selectedPost && (
        <Modal title="Publicação" onClose={() => setSelectedPost(null)} wide>
          <PostCard
            post={selectedPost}
            me={me}
            onOpenProfile={(id) => { setSelectedPost(null); onOpenProfile(id); }}
            onReport={onReport}
            onChanged={() => void refreshProfilePost(selectedPost.id)}
            onOpenCta={(post) => { setSelectedPost(null); onOpenCta(post); }}
            onOpenReel={(post) => { setSelectedPost(null); onOpenReel(post); }}
            onHashtag={onHashtag}
            onMention={onMention}
            onEngagementChanged={(postId, patch) => {
              const apply = (rows: Post[]) => rows.map((row) => (row.id === postId ? { ...row, ...patch } : row));
              setPosts(apply);
              setSaved((rows) => patch.saved_by_me === false
                ? rows.filter((row) => row.id !== postId)
                : apply(rows));
              setSelectedPost((current) => (current?.id === postId ? { ...current, ...patch } : current));
            }}
            onNotice={onNotice}
            onError={onError}
          />
        </Modal>
      )}
      {confirmingUnfollow && (
        <ConfirmDialog
          title={`Deixar de seguir @${confirmingUnfollow.username}?`}
          message="Este perfil é privado. Se deixar de seguir, você perde o acesso às publicações e precisará ser aceito de novo para voltar."
          confirmLabel="Deixar de seguir"
          busy={busy}
          onConfirm={() => void applyToggleFollow(confirmingUnfollow, true)}
          onCancel={() => setConfirmingUnfollow(null)}
        />
      )}
      {confirmingBlock && (
        <ConfirmDialog
          title={`Bloquear @${profile.username}?`}
          message="Vocês deixarão de ver o conteúdo um do outro e deixarão de se seguir. Você pode desbloquear depois neste perfil."
          confirmLabel="Bloquear"
          danger
          busy={busy}
          onConfirm={() => void applyToggleBlock()}
          onCancel={() => setConfirmingBlock(false)}
        />
      )}
    </>
  );
}

type EvoScale = "week" | "month" | "year";

const EVO_SCALES: Array<{ key: EvoScale; label: string; current: string; hint: string }> = [
  { key: "week", label: "Semana", current: "esta semana", hint: "Monte sua linha do tempo: fotos, pesos e medidas da sua evolução, semana a semana." },
  { key: "month", label: "Mês", current: "este mês", hint: "Monte sua linha do tempo: fotos, pesos e medidas da sua evolução, mês a mês." },
  { key: "year", label: "Ano", current: "este ano", hint: "Monte sua linha do tempo: fotos, pesos e medidas da sua evolução, ano a ano." },
];

function evoParseDate(value: string): Date {
  return new Date(`${value.slice(0, 10)}T12:00:00`);
}

function evoToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
}

function evoIso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function evoPeriodStart(date: Date, scale: EvoScale): Date {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  if (scale === "year") return new Date(start.getFullYear(), 0, 1, 12);
  if (scale === "month") return new Date(start.getFullYear(), start.getMonth(), 1, 12);
  const mondayOffset = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - mondayOffset);
  return start;
}

function evoAddPeriod(date: Date, scale: EvoScale): Date {
  const next = new Date(date);
  if (scale === "year") next.setFullYear(next.getFullYear() + 1);
  else if (scale === "month") next.setMonth(next.getMonth() + 1);
  else next.setDate(next.getDate() + 7);
  return next;
}

function evoPeriodLabel(start: Date, scale: EvoScale): string {
  if (scale === "year") return String(start.getFullYear());
  if (scale === "month") {
    const month = new Intl.DateTimeFormat("pt-BR", { month: "short" }).format(start).replace(".", "");
    return `${month}/${String(start.getFullYear()).slice(2)}`;
  }
  const month = new Intl.DateTimeFormat("pt-BR", { month: "short" }).format(start).replace(".", "");
  return `${start.getDate()} ${month}`;
}

function evoPeriodTitle(start: Date, scale: EvoScale): string {
  if (scale === "year") return `Ano de ${start.getFullYear()}`;
  if (scale === "month") {
    const month = new Intl.DateTimeFormat("pt-BR", { month: "long" }).format(start);
    return `${month.charAt(0).toUpperCase()}${month.slice(1)} de ${start.getFullYear()}`;
  }
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  return `Semana de ${formatDate(evoIso(start))} a ${formatDate(evoIso(end))}`;
}

function evoVisibilityLabel(visibility: EvolutionEntry["visibility"]): string {
  return visibility === "private" ? "Privado — só você" : visibility === "followers" ? "Seguidores aceitos" : "Público na Movah";
}

function evoMeasureBadges(entry: EvolutionEntry): string[] {
  const badges: string[] = [];
  if (entry.weight_kg) badges.push(`Peso: ${String(entry.weight_kg).replace(".", ",")} kg`);
  if (entry.body_fat_percent) badges.push(`Gordura: ${String(entry.body_fat_percent).replace(".", ",")}%`);
  const names: Record<string, string> = { cintura_cm: "Cintura", peito_cm: "Peito", braco_cm: "Braço", coxa_cm: "Coxa" };
  for (const [key, value] of Object.entries(entry.measurements ?? {})) {
    badges.push(`${names[key] ?? key.replaceAll("_", " ")}: ${String(value).replace(".", ",")} cm`);
  }
  return badges;
}

function EvolutionView({ me, profile, onNotice, onError }: { me: Profile; profile: Profile; onNotice: (m: string) => void; onError: (m: string) => void }) {
  const isMine = me.id === profile.id;
  const [entries, setEntries] = useState<EvolutionEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [scale, setScale] = useState<EvoScale>("month");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addError, setAddError] = useState("");
  const [showMeasures, setShowMeasures] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareA, setCompareA] = useState<string>("");
  const [compareB, setCompareB] = useState<string>("");
  const [sequenceOpen, setSequenceOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [frame, setFrame] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [form, setForm] = useState({
    recorded_on: evoIso(evoToday()),
    title: "",
    notes: "",
    weight_kg: "",
    body_fat_percent: "",
    waist_cm: "",
    chest_cm: "",
    arm_cm: "",
    thigh_cm: "",
    visibility: "private" as EvolutionEntry["visibility"],
  });
  const [photo, setPhoto] = useState<File | null>(null);
  const photoFiles = useMemo(() => photo ? [photo] : [], [photo]);
  const photoEntries = useMemo(() => entries.filter((entry) => entry.photo_url), [entries]);
  const selected = entries.find((entry) => entry.id === selectedId) ?? null;

  const load = useCallback(async () => {
    try {
      setEntries(await loadEvolution(profile.id));
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [onError, profile.id]);

  // Busca de dados no Supabase ao montar/trocar dependências; setState ocorre após awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!playing || photoEntries.length < 2) return;
    const timer = window.setInterval(() => setFrame((value) => (value + 1) % photoEntries.length), 1100);
    return () => window.clearInterval(timer);
  }, [photoEntries.length, playing]);

  // Linha do tempo agrupada por semana/mês/ano: um marcador por período,
  // com a foto mais recente daquele período como miniatura leve.
  const periods = useMemo(() => {
    const today = evoToday();
    const first = entries.length ? evoParseDate(entries[0].recorded_on) : today;
    const last = entries.length ? evoParseDate(entries[entries.length - 1].recorded_on) : today;
    let cursor = evoPeriodStart(first < today ? first : today, scale);
    const end = evoPeriodStart(last > today ? last : today, scale);
    const byKey = new Map<string, EvolutionEntry[]>();
    for (const entry of entries) {
      const key = evoIso(evoPeriodStart(evoParseDate(entry.recorded_on), scale));
      byKey.set(key, [...(byKey.get(key) ?? []), entry]);
    }
    const currentKey = evoIso(evoPeriodStart(today, scale));
    const list: Array<{ key: string; start: Date; entries: EvolutionEntry[]; rep: EvolutionEntry | null; current: boolean }> = [];
    for (let guard = 0; cursor <= end && guard < 800; guard += 1) {
      const key = evoIso(cursor);
      const group = byKey.get(key) ?? [];
      const rep = [...group].reverse().find((entry) => entry.photo_url) ?? group[group.length - 1] ?? null;
      list.push({ key, start: new Date(cursor), entries: group, rep, current: key === currentKey });
      cursor = evoAddPeriod(cursor, scale);
    }
    return list;
  }, [entries, scale]);

  // Abre já no período mais recente (hoje), sem precisar arrastar tudo.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [scale, loading, entries.length]);

  const selectedPeriodEntries = useMemo(() => {
    if (!selected) return [];
    const key = evoIso(evoPeriodStart(evoParseDate(selected.recorded_on), scale));
    return periods.find((period) => period.key === key)?.entries ?? [selected];
  }, [periods, scale, selected]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!photo) {
      setAddError("Escolha ou tire uma foto primeiro — é ela que marca esse momento na linha do tempo.");
      return;
    }
    const today = evoIso(evoToday());
    if (!form.recorded_on || form.recorded_on > today || form.recorded_on < "1900-01-01") {
      setAddError("Confira o dia da foto: não pode ser no futuro.");
      return;
    }
    const numberFields: Array<[string, string, number, number]> = [
      ["Peso", form.weight_kg, 20, 500],
      ["Gordura corporal", form.body_fat_percent, 1, 80],
      ["Cintura", form.waist_cm, 10, 300],
      ["Peito", form.chest_cm, 10, 300],
      ["Braço", form.arm_cm, 10, 150],
      ["Coxa", form.thigh_cm, 10, 200],
    ];
    for (const [label, raw, min, max] of numberFields) {
      if (!raw.trim()) continue;
      const value = Number(raw.replace(",", "."));
      if (!Number.isFinite(value) || value < min || value > max) {
        setAddError(`Confira ${label.toLowerCase()}: esse número não parece certo (esperado entre ${min} e ${max}).`);
        return;
      }
    }
    if (form.visibility !== "private") {
      const extras = [
        form.title.trim() ? "o título" : null,
        form.notes.trim() ? "sua anotação" : null,
        form.weight_kg.trim() ? "seu peso" : null,
        form.body_fat_percent.trim() || form.waist_cm.trim() || form.chest_cm.trim()
          || form.arm_cm.trim() || form.thigh_cm.trim() ? "suas medidas" : null,
      ].filter(Boolean).join(", ");
      const who = form.visibility === "public"
        ? (profile.is_private
          ? "seus seguidores aceitos (seu perfil é privado, então “todo mundo” aqui continua só para seguidores enquanto o perfil estiver privado)"
          : "todo mundo na Movah")
        : "seus seguidores aceitos";
      if (!window.confirm(
        `Compartilhar esta foto com ${who}?` +
        (extras ? ` Junto com a foto, quem pode ver também vê ${extras}.` : "") +
        " Você pode voltar pra privado depois, mas quem já viu pode ter guardado uma cópia.",
      )) return;
    }
    setAddError("");
    setBusy(true);
    const supabase = getSupabase();
    const entryId = crypto.randomUUID();
    let photoPath: string | null = null;
    const results: OptimizeResult[] = [];
    try {
      const result = await optimizeMediaForUpload(photo, { maxDimension: 1600, quality: 0.88 });
      results.push(result);
      photoPath = `${me.id}/${entryId}/${safeFileName(result.file.name)}`;
      const { error: uploadError } = await uploadMediaWithVariants("evolution-media", photoPath, result.file);
      if (uploadError) throw uploadError;
      const measurements: Record<string, number> = {};
      for (const [key, value] of Object.entries({
        cintura_cm: form.waist_cm,
        peito_cm: form.chest_cm,
        braco_cm: form.arm_cm,
        coxa_cm: form.thigh_cm,
      })) {
        if (value) measurements[key] = Number(value.replace(",", "."));
      }
      const { error } = await supabase.from("evolution_entries").insert({
        id: entryId,
        user_id: me.id,
        recorded_on: form.recorded_on,
        title: form.title || null,
        notes: form.notes,
        weight_kg: form.weight_kg ? Number(form.weight_kg.replace(",", ".")) : null,
        body_fat_percent: form.body_fat_percent ? Number(form.body_fat_percent.replace(",", ".")) : null,
        measurements,
        photo_path: photoPath,
        visibility: form.visibility,
      });
      if (error) throw error;
      setPhoto(null);
      setForm((current) => ({ ...current, recorded_on: evoIso(evoToday()), title: "", notes: "", weight_kg: "", body_fat_percent: "", waist_cm: "", chest_cm: "", arm_cm: "", thigh_cm: "", visibility: "private" }));
      setShowMeasures(false);
      setAddOpen(false);
      onNotice(withOptimizationNotice(form.visibility === "private" ? "Foto salva na sua linha do tempo, privada — só você vê." : "Foto salva e compartilhada conforme sua escolha.", results));
      await load();
    } catch (err) {
      if (photoPath) await supabase.storage.from("evolution-media").remove(withVariantPaths([photoPath]));
      setAddError(errorMessage(err, "Não deu pra salvar agora. Confira a conexão e tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  async function changeVisibility(entry: EvolutionEntry, visibility: EvolutionEntry["visibility"]) {
    if (visibility !== "private" && entry.visibility === "private") {
      const extras = [
        entry.title ? "o título" : null,
        entry.notes ? "sua anotação" : null,
        entry.weight_kg ? "seu peso" : null,
        entry.body_fat_percent || Object.keys(entry.measurements ?? {}).length ? "suas medidas" : null,
      ].filter(Boolean).join(", ");
      const who = visibility === "public"
        ? (profile.is_private
          ? "seus seguidores aceitos (seu perfil é privado: registro público continua só para seguidores enquanto o perfil estiver privado)"
          : "todo mundo na Movah")
        : "seus seguidores aceitos";
      if (!window.confirm(
        `Tornar este registro visível para ${who}?` +
        (extras ? ` Junto com a foto, quem pode ver também vê ${extras}.` : "") +
        " Você pode voltar pra privado depois, mas quem já viu pode ter guardado uma cópia.",
      )) return;
    }
    const { error } = await getSupabase().from("evolution_entries").update({ visibility }).eq("id", entry.id);
    if (error) { onError(errorMessage(error)); return; }
    onNotice(visibility === "private" ? "Registro voltou a ser privado — só você vê." : "Privacidade do registro atualizada.");
    await load();
  }

  async function remove(entry: EvolutionEntry) {
    if (!window.confirm("Excluir este registro de evolução? A foto sai da linha do tempo de vez.")) return;
    const supabase = getSupabase();
    // Apaga registro e enfileira a foto na mesma operação no banco:
    // só dizemos "excluído" depois que os dois estão garantidos.
    const { error } = await supabase.rpc("delete_my_evolution_entry", { target_entry_id: entry.id });
    if (error) {
      // Banco ainda sem a função (janela de publicação): foto primeiro,
      // e só confirma se ela sair; se falhar, nada é dado como excluído.
      if (!/delete_my_evolution_entry|does not exist|pgrst202/i.test(`${error.code ?? ""} ${error.message}`)) {
        onError(errorMessage(error));
        return;
      }
      if (entry.photo_path) {
        const { error: storageError } = await supabase.storage
          .from("evolution-media").remove(withVariantPaths([entry.photo_path]));
        if (storageError) {
          onError("Não deu pra apagar a foto agora, então o registro continua aí. Tente de novo daqui a pouco.");
          return;
        }
      }
      const { error: deleteError } = await supabase
        .from("evolution_entries").delete().eq("id", entry.id);
      if (deleteError) { onError(errorMessage(deleteError)); return; }
    }
    setSelectedId(null);
    onNotice("Registro excluído. A foto sai de vez.");
    await load();
  }

  function openCompare(first?: EvolutionEntry) {
    if (photoEntries.length < 2) return;
    const a = first && first.photo_url ? first : photoEntries[0];
    const b = [...photoEntries].reverse().find((entry) => entry.id !== a.id) ?? photoEntries[photoEntries.length - 1];
    setCompareA(a.id);
    setCompareB(b.id);
    setSelectedId(null);
    setCompareOpen(true);
  }

  if (loading) return <Loading inline text="Carregando evolução..." />;
  const scaleInfo = EVO_SCALES.find((item) => item.key === scale) ?? EVO_SCALES[1];
  const lastWeight = [...entries].reverse().find((entry) => entry.weight_kg);
  const currentFrame = photoEntries[Math.min(frame, Math.max(0, photoEntries.length - 1))];
  const entryA = photoEntries.find((entry) => entry.id === compareA) ?? photoEntries[0];
  const entryB = photoEntries.find((entry) => entry.id === compareB) ?? photoEntries[photoEntries.length - 1];
  const compareDays = entryA && entryB
    ? Math.abs(Math.round((evoParseDate(entryB.recorded_on).getTime() - evoParseDate(entryA.recorded_on).getTime()) / 86400000))
    : 0;

  return (
    <div className="list">
      <section className="card panel evo-panel">
        <div className="evo-head">
          <div>
            <h2>{isMine ? "Minha evolução" : `Evolução de @${profile.username}`}</h2>
            <p className="muted evo-privacy-note">
              <Icon name="lock" size={15} />
              {isMine
                ? "Privada por padrão: só você vê. Cada foto só é compartilhada se você escolher."
                : `Só os registros que @${profile.username} escolheu compartilhar.`}
            </p>
          </div>
          {entries.length > 0 && (
            <div className="evo-summary">
              <span className="badge">{entries.length} {entries.length === 1 ? "registro" : "registros"}</span>
              <span className="badge">desde {formatDate(entries[0].recorded_on)}</span>
              {lastWeight?.weight_kg && <span className="badge">último peso: {String(lastWeight.weight_kg).replace(".", ",")} kg</span>}
            </div>
          )}
        </div>

        {isMine && (
          <button type="button" className="btn evo-add-btn" onClick={() => { setAddError(""); setAddOpen(true); }}>
            <Icon name="camera" size={22} /> Adicionar foto de hoje
          </button>
        )}

        <div className="evo-scale-tabs" role="tablist" aria-label="Ver a linha do tempo por">
          {EVO_SCALES.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={scale === item.key}
              className={scale === item.key ? "active" : ""}
              onClick={() => setScale(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="muted small evo-hint">{scaleInfo.hint}</p>

        <div className="evo-scroll" ref={scrollRef} aria-label="Linha do tempo de evolução">
          <div className={`evo-track evo-track-${scale}`}>
            <div className="evo-line" aria-hidden="true" />
            {periods.map((period) => (
              <div className={`evo-period${period.current ? " current" : ""}`} key={period.key}>
                {period.rep ? (
                  <button
                    type="button"
                    className="evo-thumb"
                    onClick={() => setSelectedId(period.rep?.id ?? null)}
                    aria-label={`Abrir registro de ${evoPeriodTitle(period.start, scale)}${period.entries.length > 1 ? ` (${period.entries.length} registros)` : ""}`}
                  >
                    {period.rep.photo_url ? (
                      <SignedImage bucket="evolution-media" path={period.rep.photo_path} url={period.rep.photo_url} alt="Foto de evolução" transformWidth={240} width={240} height={240} />
                    ) : (
                      <span className="evo-thumb-placeholder"><Icon name="chart" size={26} /></span>
                    )}
                    {period.entries.length > 1 && <span className="evo-count">{period.entries.length}</span>}
                  </button>
                ) : (
                  <span className="evo-thumb-empty" aria-hidden="true" />
                )}
                <span className={`evo-dot${period.rep ? " filled" : ""}`} aria-hidden="true" />
                <span className="evo-label">{evoPeriodLabel(period.start, scale)}</span>
                {period.current && <span className="evo-now">{scaleInfo.current}</span>}
              </div>
            ))}
          </div>
        </div>

        {entries.length === 0 && (
          <div className="evo-empty">
            <strong>{isMine ? "Sua linha do tempo começa com a primeira foto." : "Nenhum registro compartilhado por aqui ainda."}</strong>
            {isMine && <p className="muted">Tire uma foto hoje e, com o tempo, você vê sua evolução semana a semana, mês a mês. Fica privado, só pra você.</p>}
          </div>
        )}

        {photoEntries.length >= 2 && (
          <div className="evo-actions">
            <button type="button" className="btn secondary" onClick={() => openCompare()}>
              <Icon name="chart" size={19} /> Comparar antes e depois
            </button>
            <button type="button" className="btn secondary" onClick={() => { setFrame(0); setSequenceOpen(true); }}>
              <Icon name="play" size={19} /> Ver sequência
            </button>
          </div>
        )}
      </section>

      {selected && (
        <Modal title={selected.title || formatDate(selected.recorded_on)} onClose={() => setSelectedId(null)}>
          <div className="evo-detail">
            {selectedPeriodEntries.length > 1 && (
              <div className="evo-period-chips" aria-label="Registros deste período">
                {selectedPeriodEntries.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={entry.id === selected.id ? "active" : ""}
                    onClick={() => setSelectedId(entry.id)}
                  >
                    {formatDate(entry.recorded_on)}
                  </button>
                ))}
              </div>
            )}
            {selected.photo_url ? (
              <SignedImage bucket="evolution-media" path={selected.photo_path} url={selected.photo_url} alt="Foto de evolução" transformWidth={1080} width={1080} height={1350} eager className="evo-detail-img" />
            ) : (
              <div className="evo-detail-placeholder"><Icon name="chart" size={40} /><span>Registro sem foto</span></div>
            )}
            <div className="row" style={{ flexWrap: "wrap" }}>
              <strong>{formatDate(selected.recorded_on)}</strong>
              {isMine && (
                <span className="badge green">
                  <Icon name={selected.visibility === "private" ? "lock" : selected.visibility === "followers" ? "users" : "globe"} size={14} />
                  {evoVisibilityLabel(selected.visibility)}
                </span>
              )}
            </div>
            {evoMeasureBadges(selected).length > 0 && (
              <div className="row" style={{ flexWrap: "wrap" }}>
                {evoMeasureBadges(selected).map((badge) => <span className="badge" key={badge}>{badge}</span>)}
              </div>
            )}
            {selected.notes && <p className="caption">{selected.notes}</p>}
            <div className="evo-detail-actions">
              {selected.photo_url && photoEntries.length >= 2 && (
                <button type="button" className="btn secondary" onClick={() => openCompare(selected)}>
                  <Icon name="chart" size={18} /> Comparar com outra foto
                </button>
              )}
              {isMine && selected.visibility !== "private" && (
              <p className="muted small" style={{ margin: 0 }}>
                Quem pode ver este registro também vê título, anotação, peso e
                medidas dele.
                {selected.visibility === "public" && profile.is_private
                  ? " Como seu perfil é privado, ele continua só para seguidores aceitos enquanto o perfil estiver privado."
                  : ""}
              </p>
            )}
            {isMine && (
                <ActionMenu
                  label="Opções do registro de evolução"
                  items={[
                    { icon: "lock", label: "Privado — só eu", selected: selected.visibility === "private", onClick: () => void changeVisibility(selected, "private") },
                    { icon: "users", label: "Seguidores aceitos", selected: selected.visibility === "followers", onClick: () => void changeVisibility(selected, "followers") },
                    { icon: "globe", label: "Público na Movah", selected: selected.visibility === "public", onClick: () => void changeVisibility(selected, "public") },
                    { icon: "trash", label: "Excluir registro", danger: true, onClick: () => void remove(selected) },
                  ]}
                />
              )}
            </div>
          </div>
        </Modal>
      )}

      {addOpen && isMine && (
        <Modal title="Foto de evolução" onClose={() => { if (!busy) setAddOpen(false); }}>
          <form className="form evo-add-form" onSubmit={submit}>
            <p className="muted" style={{ margin: 0 }}>
              Primeiro a foto. Peso e medidas são opcionais — só se você quiser acompanhar os números também.
            </p>
            <MediaPicker
              label="Foto de evolução"
              frameAspect={3 / 4}
              frameTitle="Enquadre sua foto de evolução"
              frameConfirmLabel="Usar esta foto"
              files={photoFiles}
              onChange={(next) => { setPhoto(next[0] ?? null); setAddError(""); }}
              allowPhoto
              allowVideo={false}
              maxSizeMb={20}
              disabled={busy}
              onError={onError}
            />
            <label>
              Dia da foto
              <input type="date" required max={evoIso(evoToday())} value={form.recorded_on} onChange={(e) => setForm({ ...form, recorded_on: e.target.value })} />
            </label>
            <button type="button" className="btn secondary evo-measures-toggle" onClick={() => setShowMeasures((value) => !value)} aria-expanded={showMeasures}>
              <Icon name={showMeasures ? "minus" : "plus"} size={18} />
              {showMeasures ? "Esconder peso e medidas" : "Adicionar peso e medidas (opcional)"}
            </button>
            {showMeasures && (
              <>
                <div className="form-row">
                  <label>Peso (kg)<input inputMode="decimal" placeholder="Ex.: 81,5" value={form.weight_kg} onChange={(e) => setForm({ ...form, weight_kg: e.target.value })} /></label>
                  <label>Gordura corporal (%)<input inputMode="decimal" placeholder="Se você souber" value={form.body_fat_percent} onChange={(e) => setForm({ ...form, body_fat_percent: e.target.value })} /></label>
                </div>
                <div className="form-row">
                  <label>Cintura (cm)<input inputMode="decimal" value={form.waist_cm} onChange={(e) => setForm({ ...form, waist_cm: e.target.value })} /></label>
                  <label>Peito (cm)<input inputMode="decimal" value={form.chest_cm} onChange={(e) => setForm({ ...form, chest_cm: e.target.value })} /></label>
                  <label>Braço (cm)<input inputMode="decimal" value={form.arm_cm} onChange={(e) => setForm({ ...form, arm_cm: e.target.value })} /></label>
                  <label>Coxa (cm)<input inputMode="decimal" value={form.thigh_cm} onChange={(e) => setForm({ ...form, thigh_cm: e.target.value })} /></label>
                </div>
                <label>Como você quer chamar esse momento? (opcional)
                  <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ex.: 30 dias de treino" />
                </label>
                <label>Anotação pra você (opcional)
                  <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Ex.: voltei a treinar 4x por semana" />
                </label>
              </>
            )}
            <fieldset className="evo-visibility">
              <legend>Quem pode ver esta foto?</legend>
              {([
                { value: "private", icon: "lock", label: "Só eu", hint: "Privado, o padrão" },
                { value: "followers", icon: "users", label: "Seguidores", hint: "Quem você aceitou" },
                { value: "public", icon: "globe", label: "Todo mundo", hint: profile.is_private ? "Perfil privado: só seguidores" : "Público na Movah" },
              ] as Array<{ value: EvolutionEntry["visibility"]; icon: IconName; label: string; hint: string }>).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={form.visibility === option.value ? "active" : ""}
                  aria-pressed={form.visibility === option.value}
                  onClick={() => setForm({ ...form, visibility: option.value })}
                >
                  <Icon name={option.icon} size={20} />
                  <strong>{option.label}</strong>
                  <span>{option.hint}</span>
                </button>
              ))}
            </fieldset>
            {form.visibility !== "private" && (
              <p className="notice" style={{ margin: 0 }}>
                Compartilhando, quem pode ver a foto também vê título, anotação,
                peso e medidas deste registro.
                {form.visibility === "public" && profile.is_private
                  ? " Seu perfil é privado: mesmo em “Todo mundo”, só seguidores aceitos veem enquanto o perfil estiver privado."
                  : ""}
              </p>
            )}
            {addError && <p className="error" role="alert">{addError}</p>}
            <button className="btn evo-save-btn" disabled={busy}>
              {busy ? "Salvando..." : "Salvar na minha linha do tempo"}
            </button>
          </form>
        </Modal>
      )}

      {compareOpen && entryA && entryB && (
        <Modal title="Antes e depois" onClose={() => setCompareOpen(false)} wide>
          <div className="evo-compare">
            {([
              { entry: entryA, value: compareA, set: setCompareA, label: "Antes" },
              { entry: entryB, value: compareB, set: setCompareB, label: "Depois" },
            ]).map((side) => (
              <figure key={side.label} className="evo-compare-side">
                <figcaption>{side.label}</figcaption>
                {side.entry.photo_url && (
                  <SignedImage bucket="evolution-media" path={side.entry.photo_path} url={side.entry.photo_url} alt={`Foto de evolução de ${formatDate(side.entry.recorded_on)}`} transformWidth={720} width={720} height={900} className="evo-compare-img" />
                )}
                <strong>{formatDate(side.entry.recorded_on)}</strong>
                {side.entry.weight_kg && <span className="badge">{String(side.entry.weight_kg).replace(".", ",")} kg</span>}
                <label className="evo-compare-select">
                  Trocar foto
                  <select value={side.value} onChange={(e) => side.set(e.target.value)}>
                    {photoEntries.map((entry) => (
                      <option key={entry.id} value={entry.id}>{formatDate(entry.recorded_on)}{entry.title ? ` — ${entry.title}` : ""}</option>
                    ))}
                  </select>
                </label>
              </figure>
            ))}
          </div>
          <p className="muted evo-compare-diff">
            {compareDays === 0 ? "As duas fotos são do mesmo dia." : `${compareDays} ${compareDays === 1 ? "dia" : "dias"} entre as duas fotos.`}
            {entryA.weight_kg && entryB.weight_kg && entryA.id !== entryB.id && (
              <> Diferença de peso: {String(Math.round((Number(entryB.weight_kg) - Number(entryA.weight_kg)) * 10) / 10).replace(".", ",")} kg.</>
            )}
          </p>
        </Modal>
      )}

      {sequenceOpen && currentFrame && (
        <Modal title="Sua evolução em sequência" onClose={() => { setPlaying(false); setSequenceOpen(false); }}>
          <div className="evo-sequence">
            <SignedImage bucket="evolution-media" path={currentFrame.photo_path} url={currentFrame.photo_url} alt="Foto de evolução" transformWidth={1080} width={1080} height={1350} eager className="evo-detail-img" />
            <div className="row" style={{ flexWrap: "wrap" }}>
              <strong>{formatDate(currentFrame.recorded_on)}</strong>
              {currentFrame.weight_kg && <span className="badge">{String(currentFrame.weight_kg).replace(".", ",")} kg</span>}
              <span className="badge">{Math.min(frame + 1, photoEntries.length)}/{photoEntries.length}</span>
              <IconButton
                icon={playing ? "pause" : "play"}
                label={playing ? "Pausar sequência de fotos" : "Ver sequência de fotos"}
                className="timelapse-play"
                active={playing}
                onClick={() => setPlaying((v) => !v)}
                disabled={photoEntries.length < 2}
              />
            </div>
            <input
              aria-label="Navegar pelas fotos de evolução"
              type="range"
              min={0}
              max={Math.max(0, photoEntries.length - 1)}
              value={Math.min(frame, Math.max(0, photoEntries.length - 1))}
              onChange={(e) => { setPlaying(false); setFrame(Number(e.target.value)); }}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}

function ProgramsView({ me, initialProgramId, onNotice, onError, backBar }: { me: Profile; initialProgramId?: string | null; onNotice: (m: string) => void; onError: (m: string) => void; backBar?: import("react").ReactNode }) {
  const [programs, setPrograms] = useState<TrainingProgram[]>([]);
  const [selected, setSelected] = useState<TrainingProgram | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const initialHandled = useRef(false);
  const load = useCallback(async () => {
    try {
      const rows = await loadPrograms(me.id);
      setPrograms(rows);
      if (initialProgramId && !initialHandled.current) {
        initialHandled.current = true;
        const target = rows.find((program) => program.id === initialProgramId);
        if (target) setSelected(target);
        else onNotice("O programa divulgado não está mais disponível.");
      }
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [initialProgramId, me.id, onError, onNotice]);

  // Busca de dados no Supabase ao montar/trocar dependências; setState ocorre após awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const visible = programs.filter((program) =>
    `${program.title} ${program.goal ?? ""} ${program.level}`.toLowerCase().includes(search.toLowerCase()),
  );

  if (selected) {
    return (
      <ProgramDetail
        me={me}
        program={selected}
        onBack={() => { setSelected(null); void load(); }}
        onNotice={onNotice}
        onError={onError}
      />
    );
  }

  return (
    <div className="list">
      {backBar}
      <section className="card panel">
        <h1>Programas</h1>
        <Accordion
          title="Como funciona a compra e o acesso"
          summary="Compra pelo WhatsApp com Pix manual; o acesso libera depois que a Movah confere o Pix."
        >
          <p>
            Programas oficiais publicados somente pela administração da Movah.
            A compra é pelo WhatsApp com Pix manual: o acesso só é liberado
            depois que a Movah conferir o Pix na conta e confirmar sua
            solicitação. O acesso confirmado é <strong>sem prazo definido
            (vitalício)</strong>, sem mensalidade.
          </p>
        </Accordion>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar programa, objetivo ou nível" />
      </section>
      {loading ? <Loading inline /> : visible.length === 0 ? (
        <Empty title="Nenhum programa publicado ainda">
          <p>{me.role === "admin" ? "Use a página /admin para criar e publicar o primeiro programa." : "Quando a Movah publicar programas oficiais, eles aparecerão aqui."}</p>
        </Empty>
      ) : (
        <section className="cards-grid">
          {visible.map((program) => (
            <article className="card program-card" key={program.id}>
              <div className="cover">
                {program.cover_url ? (
<SignedImage bucket={program.is_example ? undefined : "program-media"} path={program.is_example ? undefined : program.cover_path} url={program.cover_url} alt={program.title} transformWidth={720} width={720} height={480} />
                ) : "MOVAH"}
                {program.is_example && <span className="store-example-badge">Exemplo</span>}
              </div>
              <div className="card-body">
                <div className="row" style={{ flexWrap: "wrap" }}>
                  <span className="badge">{program.level}</span>
                  {program.duration_days && <span className="badge">{program.duration_days} dias</span>}
                  {program.enrolled && <span className="badge green">Você tem acesso</span>}
                  {program.enrollment_status === "left" && (
                    <span className="badge">{program.can_return ? "Você saiu — pode voltar sem pagar" : "Você saiu"}</span>
                  )}
                  {program.status === "archived" && program.enrolled && (
                    <span className="badge">Arquivado — seu acesso continua</span>
                  )}
                  {program.status !== "published" && program.status !== "archived" && (
                    <span className="badge">{programStatusLabel(program.status)}</span>
                  )}
                </div>
                <h2 style={{ margin: 0 }}>{program.title}</h2>
                {program.subtitle && <p className="muted" style={{ margin: 0 }}>{program.subtitle}</p>}
                <div className="price">{program.price_cents === 0 ? "Gratuito" : formatMoney(program.price_cents, program.currency)}</div>
                <span className="muted small">
                  {program.is_example
                    ? "Não está à venda"
                    : `${program.duration_days ? `${program.duration_days} dias · ` : ""}Acesso vitalício após a confirmação`}
                </span>
                <button className="btn" onClick={() => setSelected(program)}><Icon name="eye" size={19} />{program.enrolled ? "Abrir meu programa" : program.enrollment_status === "left" ? "Voltar ao programa" : "Ver programa"}</button>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}

function ProgramDetail({ me, program, onBack, onNotice, onError }: { me: Profile; program: TrainingProgram; onBack: () => void; onNotice: (m: string) => void; onError: (m: string) => void }) {
  const [modules, setModules] = useState<ProgramModule[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selectedLesson, setSelectedLesson] = useState<ProgramLesson | null>(null);
  const [content, setContent] = useState<LessonContent | null>(null);
  const [enrolled, setEnrolled] = useState(Boolean(program.enrolled));
  const [enrollmentStatus, setEnrollmentStatus] = useState(program.enrollment_status ?? null);
  const [canReturn, setCanReturn] = useState(Boolean(program.can_return));
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [pendingPayment, setPendingPayment] = useState<Payment | null>(null);
  const [couponCode, setCouponCode] = useState("");
  const [recipeIngredients, setRecipeIngredients] = useState<Record<string, RecipeIngredient[]>>({});
  const [lessonPositions, setLessonPositions] = useState<Record<string, number>>({});
  const [platformLessonId, setPlatformLessonId] = useState<string | null>(null);
  const [previewLesson, setPreviewLesson] = useState<ProgramLesson | null>(null);

  useEffect(() => {
    if (!program.enrolled && !program.is_example) {
      void recordSalesInterest("program", program.id, null, "view").catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [program.id]);

  const load = useCallback(async () => {
    try {
      const supabase = getSupabase();
      // Sem acesso, só a videoaula de chamada liberada: o banco
      // não entrega módulos nem títulos das outras aulas até
      // participar (grátis entra na hora; pago, após a confirmação).
      if (!enrolled) {
        const { data: previewRow, error: previewError } = await supabase
          .from("program_lessons")
          .select("*, program_modules!inner(program_id)")
          .eq("program_modules.program_id", program.id)
          .eq("is_preview", true)
          .maybeSingle();
        if (previewError) throw previewError;
        setModules([]);
        if (!previewRow) { setPreviewLesson(null); return; }
        const lesson = previewRow as ProgramLesson;
        const { data: meta } = await supabase.from("program_lesson_contents")
          .select("lesson_id,youtube_video_id,cover_path")
          .eq("lesson_id", lesson.id).maybeSingle();
        const metaRow = meta as { youtube_video_id: string | null; cover_path: string | null } | null;
        const coverUrls = await signedUrls(
          "program-media",
          [metaRow?.cover_path].filter((path) => path && !path.startsWith("examples/")),
        );
        setPreviewLesson({
          ...lesson,
          youtube_video_id: metaRow?.youtube_video_id ?? null,
          cover_url: metaRow?.cover_path
            ? (metaRow.cover_path.startsWith("examples/")
                ? `/${metaRow.cover_path}`
                : coverUrls.get(metaRow.cover_path) ?? null)
            : null,
        });
        return;
      }
      setPreviewLesson(null);
      const { data: moduleRows, error: moduleError } = await supabase
        .from("program_modules").select("*").eq("program_id", program.id).order("position");
      if (moduleError) throw moduleError;
      const moduleIds = (moduleRows ?? []).map((m: { id: string }) => m.id);
      const [{ data: lessonRows, error: lessonError }, { data: progressRows }] = await Promise.all([
        moduleIds.length
          ? supabase.from("program_lessons").select("*").in("module_id", moduleIds).order("position")
          : Promise.resolve({ data: [], error: null }),
        supabase.from("lesson_progress").select("lesson_id,completed_at,last_position_seconds").eq("user_id", me.id),
      ]);
      if (lessonError) throw lessonError;
      const completed = new Set((progressRows ?? []).filter((p: { completed_at: string | null }) => p.completed_at).map((p: { lesson_id: string }) => p.lesson_id));
      setLessonPositions(Object.fromEntries(
        ((progressRows ?? []) as Array<{ lesson_id: string; last_position_seconds: number }>)
          .map((row) => [row.lesson_id, row.last_position_seconds ?? 0]),
      ));
      const lessonList = (lessonRows ?? []) as ProgramLesson[];
      // Capas e YouTube das aulas pra vitrine da plataforma. O banco
      // só entrega conteúdo de quem tem acesso (ou prévia gratuita).
      const { data: contentMeta } = lessonList.length
        ? await supabase.from("program_lesson_contents")
            .select("lesson_id,youtube_video_id,cover_path")
            .in("lesson_id", lessonList.map((lesson) => lesson.id))
        : { data: [] };
      const metaRows = (contentMeta ?? []) as Array<{
        lesson_id: string; youtube_video_id: string | null; cover_path: string | null;
      }>;
      const coverUrls = await signedUrls(
        "program-media",
        metaRows.map((row) => row.cover_path).filter((path) => path && !path.startsWith("examples/")),
      );
      const metaByLesson = new Map(metaRows.map((row) => [row.lesson_id, row]));
      setModules(((moduleRows ?? []) as ProgramModule[]).map((module) => ({
        ...module,
        lessons: lessonList
          .filter((lesson) => lesson.module_id === module.id)
          .map((lesson) => {
            const meta = metaByLesson.get(lesson.id);
            return {
              ...lesson,
              completed: completed.has(lesson.id),
              youtube_video_id: meta?.youtube_video_id ?? null,
              cover_url: meta?.cover_path
                ? (meta.cover_path.startsWith("examples/")
                    ? `/${meta.cover_path}`
                    : coverUrls.get(meta.cover_path) ?? null)
                : null,
            };
          }),
      })));
      const recipeLessonIds = lessonList
        .filter((lesson) => lesson.lesson_type === "recipe")
        .map((lesson) => lesson.id);
      if (recipeLessonIds.length) {
        const rows = await loadRecipeIngredients({ lessonIds: recipeLessonIds }).catch(() => []);
        const grouped: Record<string, RecipeIngredient[]> = {};
        for (const row of rows) {
          if (row.lesson_id) (grouped[row.lesson_id] ??= []).push(row);
        }
        setRecipeIngredients(grouped);
      }
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [me.id, enrolled, onError, program.id]);

  // Busca de dados no Supabase ao montar/trocar dependências; setState ocorre após awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);


  useEffect(() => {
    let cancelled = false;
    async function loadSales() {
      const [salesSettings, pendingResult] = await Promise.all([
        loadPlatformSettings(),
        getSupabase().from("payments").select(PAYMENT_BUYER_COLUMNS)
          .eq("user_id", me.id)
          .eq("program_id", program.id)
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
  }, [me.id, program.id]);

  async function buyByWhatsapp() {
    const popup = reserveWhatsappPopup();
    setBusy(true);
    try {
      const result = await createProgramWhatsappRequest(program.id, couponCode.trim() || undefined);
      setSettings(result.settings);
      setPendingPayment(result.payment);
      sendWhatsappPopup(popup, result.settings, programWhatsappMessage(me, result, result.settings));
      onNotice(
        result.reused
          ? `Você já tinha a solicitação ${result.payment.request_code} aguardando. Reabrimos a conversa no WhatsApp.`
          : `Solicitação ${result.payment.request_code} criada. Conclua o Pix na conversa; o acesso libera após a Movah confirmar.`,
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
      "Você já pagou o Pix desta solicitação?\n\n" +
      "Vamos avisar a Movah para conferir o dinheiro na conta. " +
      "O acesso só é liberado depois dessa conferência — guarde o comprovante.",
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
            : "Aviso enviado! A Movah vai conferir o Pix na conta e liberar seu acesso.",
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
    if (!window.confirm(
      `Cancelar a solicitação ${pendingPayment.request_code}?\n\n` +
      "Você pode fazer uma nova solicitação quando quiser.",
    )) return;
    setBusy(true);
    try {
      const result = await cancelMyManualPixRequest(pendingPayment.id);
      setPendingPayment(null);
      onNotice(
        result.expired
          ? "Esta solicitação já tinha expirado."
          : "Solicitação cancelada. Você pode comprar de novo quando quiser.",
      );
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function enrollFree() {
    if (me.is_suspended) {
      onError("Sua conta está suspensa: não dá para se matricular agora. Fale com a Movah se achar que foi engano.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await getSupabase().rpc("join_free_program", {
        target_program_id: program.id,
      });
      if (error) throw error;
      setEnrolled(true);
      setEnrollmentStatus("active");
      setCanReturn(false);
      onNotice(enrollmentStatus === "left"
        ? "Você voltou ao programa. Seu progresso está aqui."
        : "Matrícula gratuita confirmada. Bom treino!");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function leaveProgram() {
    const guaranteedReturn = program.enrollment_source === "payment"
      || program.enrollment_source === "admin";
    const explanation = guaranteedReturn
      ? "Você perde o acesso às aulas. Seu progresso fica guardado e você pode voltar " +
        "depois sem pagar de novo. Sair não é reembolso: devolução do Pix segue as " +
        "regras de compra, combinada com a Movah."
      : program.price_cents > 0
        ? "Você perde o acesso às aulas. Seu progresso fica guardado, mas, como você " +
          "entrou sem pagar e o programa é pago, voltar depois exige o pagamento."
        : "Você perde o acesso às aulas. Seu progresso fica guardado e você pode " +
          "voltar quando quiser.";
    if (!window.confirm(`Sair do programa "${program.title}"?\n\n${explanation}`)) return;
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("leave_program", {
        target_program_id: program.id,
      });
      if (error) throw error;
      setEnrolled(false);
      setEnrollmentStatus("left");
      setCanReturn(Boolean((data as { can_return?: boolean } | null)?.can_return));
      setSelectedLesson(null);
      setContent(null);
      setModules([]);
      setRecipeIngredients({});
      setPlatformLessonId(null);
      onNotice("Você saiu do programa. Seu progresso ficou guardado.");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function returnToProgram() {
    setBusy(true);
    try {
      const { error } = await getSupabase().rpc("return_to_program", {
        target_program_id: program.id,
      });
      if (error) throw error;
      setEnrolled(true);
      setEnrollmentStatus("active");
      setCanReturn(false);
      onNotice("Você voltou ao programa, sem pagar de novo. Seu progresso está aqui.");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function openLesson(lesson: ProgramLesson) {
    setSelectedLesson(lesson);
    setContent(null);
    setBusy(true);
    try {
      const { data, error } = await getSupabase()
        .from("program_lesson_contents")
        .select("*")
        .eq("lesson_id", lesson.id)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        onError("Conteúdo desta aula ainda não foi cadastrado pela administração.");
        return;
      }
      const row = data as LessonContent;
      const [videoUrl, attachmentUrl, coverUrl] = await Promise.all([
        signedUrl("program-media", row.video_path),
        signedUrl("program-media", row.attachment_path),
        signedUrl("program-media", row.cover_path ?? null),
      ]);
      setContent({ ...row, video_url: videoUrl, attachment_url: attachmentUrl, cover_url: coverUrl });
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleProgress(lesson: ProgramLesson) {
    const completed = !lesson.completed;
    const { error } = await getSupabase().from("lesson_progress").upsert({
      user_id: me.id,
      lesson_id: lesson.id,
      completed_at: completed ? new Date().toISOString() : null,
    });
    if (error) { onError(errorMessage(error)); return; }
    onNotice(completed ? "Aula marcada como concluída." : "Aula marcada como não concluída.");
    setModules((current) => current.map((module) => ({
      ...module,
      lessons: (module.lessons ?? []).map((row) =>
        row.id === lesson.id ? { ...row, completed } : row),
    })));
    setSelectedLesson((current) =>
      current?.id === lesson.id ? { ...current, completed } : current);
  }

  // Continuar de onde parou no vídeo enviado: guarda a posição.
  async function saveLessonPosition(lessonId: string, seconds: number) {
    const rounded = Math.floor(seconds);
    if (rounded < 5) return;
    setLessonPositions((current) => ({ ...current, [lessonId]: rounded }));
    await getSupabase().from("lesson_progress").upsert({
      user_id: me.id,
      lesson_id: lessonId,
      last_position_seconds: rounded,
      updated_at: new Date().toISOString(),
    });
  }

  const hasAccess = enrolled;
  const shoppingScopes: ShoppingScope[] = [];
  if (hasAccess) {
    const recipeForList = (lesson: ProgramLesson): RecipeForList => ({
      id: lesson.id,
      title: lesson.title,
      ingredients: recipeIngredients[lesson.id] ?? [],
    });
    for (const programModule of modules) {
      const recipes = (programModule.lessons ?? [])
        .filter((lesson) => lesson.lesson_type === "recipe")
        .map(recipeForList)
        .filter((recipe) => recipe.ingredients.length);
      if (recipes.length) {
        shoppingScopes.push({ id: `module-${programModule.id}`, label: programModule.title, recipes });
      }
    }
    const allRecipes = shoppingScopes.flatMap((scope) => scope.recipes);
    if (allRecipes.length) {
      shoppingScopes.push({ id: "all", label: "Programa inteiro", recipes: allRecipes });
    }
  }
  function lessonBody(lesson: ProgramLesson) {
    if (!content) return <p className="muted">Conteúdo indisponível.</p>;
    const startAt = lessonPositions[lesson.id] ?? 0;
    return (
      <>
        {lesson.description && <p className="muted" style={{ margin: 0 }}>{lesson.description}</p>}
        {content.youtube_video_id ? (
          <>
            <iframe
              className="challenge-video"
              src={youTubeLessonEmbedUrl(content.youtube_video_id)}
              title={lesson.title}
              allow="accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              loading="lazy"
            />
            {content.youtube_channel && (
              <span className="muted small">Vídeo do canal {content.youtube_channel}, no YouTube.</span>
            )}
          </>
        ) : content.video_url ? (
          <video
            className="challenge-video"
            key={lesson.id}
            src={content.video_url}
            poster={content.cover_url ?? undefined}
            controls
            playsInline
            preload="metadata"
            onLoadedMetadata={(event) => {
              primeVideoFrame(event.currentTarget);
              if (startAt > 5 && event.currentTarget.duration > startAt + 5) {
                event.currentTarget.currentTime = startAt;
              }
            }}
            onPause={(event) => void saveLessonPosition(lesson.id, event.currentTarget.currentTime)}
            onEnded={() => void saveLessonPosition(lesson.id, 0)}
          />
        ) : content.external_video_url ? (
          <p><a className="btn" href={content.external_video_url} target="_blank" rel="noreferrer"><Icon name="play" size={18} />Abrir vídeo da aula</a></p>
        ) : null}
        {lesson.lesson_type === "recipe" && (recipeIngredients[lesson.id]?.length ?? 0) > 0 && (
          <div>
            <strong>Ingredientes</strong>
            <ul className="caption" style={{ margin: ".35rem 0 0", paddingLeft: "1.2rem" }}>
              {recipeIngredients[lesson.id].map((ingredient) => (
                <li key={ingredient.id}>
                  {ingredient.name}
                  {formatQuantity(ingredient.quantity, ingredient.unit)
                    ? ` — ${formatQuantity(ingredient.quantity, ingredient.unit)}`
                    : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
        {content.body && <div className="caption">{content.body}</div>}
        {content.attachment_url && (
          <p><a className="btn secondary" href={content.attachment_url} target="_blank" rel="noreferrer"><Icon name="download" size={18} />Baixar material da aula</a></p>
        )}
      </>
    );
  }

  return (
    <div className="list">
      <button className="btn secondary" onClick={onBack} style={{ justifySelf: "start" }}><Icon name="back" size={19} />Voltar aos programas</button>
      <section className="card program-card">
        <div className="cover">
          {program.cover_url ? (
<SignedImage bucket={program.is_example ? undefined : "program-media"} path={program.is_example ? undefined : program.cover_path} url={program.cover_url} alt={program.title} transformWidth={1080} width={1080} height={720} eager />
          ) : "MOVAH"}
          {program.is_example && <span className="store-example-badge large">Programa de exemplo</span>}
        </div>
        <div className="card-body">
          <div className="row" style={{ flexWrap: "wrap" }}>
            <span className="badge">{program.level}</span>
            {program.goal && <span className="badge">{program.goal}</span>}
            {program.is_example && <span className="badge">Exemplo</span>}
            {program.duration_days && <span className="badge">{program.duration_days} dias</span>}
            {hasAccess && <span className="badge green">Acesso liberado</span>}
            {enrollmentStatus === "left" && <span className="badge">Você saiu deste programa</span>}
          </div>
          <h1 style={{ margin: 0 }}>{program.title}</h1>
          {program.subtitle && <p className="muted">{program.subtitle}</p>}
          {program.is_example && (
            <p className="muted small" role="note" style={{ margin: 0 }}>
              <strong>Exemplo</strong> — preço ilustrativo, não está à venda.
            </p>
          )}
          {program.description && (
            <Accordion
              title="Sobre o programa"
              summary={`${program.description.trim().slice(0, 90)}${program.description.trim().length > 90 ? "…" : ""}`}
            >
              <p className="caption">{program.description}</p>
            </Accordion>
          )}
          <div className="price">
            {pendingPayment && isPaymentPending(pendingPayment)
              ? <>{formatMoney(pendingPayment.amount_cents, pendingPayment.currency)} <span className="muted small">(valor congelado da sua solicitação {pendingPayment.request_code})</span></>
              : program.price_cents === 0 ? "Gratuito" : formatMoney(program.price_cents, program.currency)}
          </div>
          {pendingPayment && isPaymentPending(pendingPayment)
            && pendingPayment.amount_cents !== program.price_cents && (
            <p className="muted small" style={{ margin: 0 }}>
              Preço atual do programa: {formatMoney(program.price_cents, program.currency)}.
              Vale o valor congelado da sua solicitação.
            </p>
          )}
          {program.status === "archived" && hasAccess && (
            <p className="muted small" style={{ margin: 0 }}>
              Programa arquivado para novas vendas — <strong>seu acesso continua</strong>.
            </p>
          )}
          <p className="muted small" style={{ margin: 0 }}>
            {program.duration_days
              ? <>Duração do conteúdo: <strong>{program.duration_days} dias de treino</strong>. </>
              : null}
            Duração do acesso após a confirmação:{" "}
            <strong>sem prazo definido (vitalício)</strong>, sem mensalidade —
            você faz o programa no seu ritmo e pode repetir quando quiser.
          </p>
          {enrolled && !program.is_example && (
            <button className="btn danger secondary" onClick={() => void leaveProgram()} disabled={busy}>
              {busy ? "Saindo..." : "Sair do programa"}
            </button>
          )}
          {!hasAccess && enrollmentStatus === "left" && canReturn && (
            <div className="list">
              <p className="muted small" style={{ margin: 0 }}>
                Você saiu deste programa, mas seu acesso e seu progresso ficaram guardados.
                Pode voltar sem pagar de novo.
              </p>
              <button className="btn" onClick={() => void returnToProgram()} disabled={busy}>
                {busy ? "Voltando..." : "Voltar ao programa sem pagar de novo"}
              </button>
            </div>
          )}
          {!hasAccess && program.is_example && (
            <button className="btn" disabled>Exemplo — não está à venda</button>
          )}
          {!hasAccess && !(enrollmentStatus === "left" && canReturn) && !program.is_example && program.price_cents === 0 && (
            <div className="list">
              {enrollmentStatus === "left" && (
                <p className="muted small" style={{ margin: 0 }}>
                  Você saiu deste programa. Seu progresso ficou guardado: é só voltar.
                </p>
              )}
              <button className="btn" onClick={enrollFree} disabled={busy || me.is_suspended}>
                {busy ? "Matriculando..." : me.is_suspended ? "Conta suspensa — matrícula indisponível" : enrollmentStatus === "left" ? "Voltar ao programa grátis" : "Matricular-se gratuitamente"}
              </button>
            </div>
          )}
          {!hasAccess && !(enrollmentStatus === "left" && canReturn) && !program.is_example && program.price_cents > 0 && (
            isWhatsappSalesActive(settings)
              || (pendingPayment && isPaymentPending(pendingPayment)
                  && isValidSalesWhatsapp(pendingPayment.sales_whatsapp_number_snapshot)) ? (
              <div className="list">
                <PixTrustBlock
                  settings={settings}
                  amountCents={pendingPayment && isPaymentPending(pendingPayment)
                    ? pendingPayment.amount_cents
                    : program.price_cents}
                  currency={pendingPayment && isPaymentPending(pendingPayment)
                    ? pendingPayment.currency
                    : program.currency}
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
                    <input value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      placeholder="Digite o código do cupom" autoCapitalize="characters" />
                  </label>
                )}
                <button className="btn whatsapp-btn" onClick={() => void buyByWhatsapp()} disabled={busy || me.is_suspended}>
                  {busy ? "Criando solicitação..." : pendingPayment && isPaymentPending(pendingPayment) ? "Continuar compra pelo WhatsApp" : "Comprar pelo WhatsApp"}
                </button>
                <p className="muted small" style={{ margin: 0 }}>
                  Pagamento via Pix na conversa com {settings?.sales_whatsapp_display_name || "a Movah"}.
                  {pendingPayment && isPaymentPending(pendingPayment)
                    ? ` Sua solicitação ${pendingPayment.request_code} está aguardando confirmação; o acesso ainda não foi liberado.`
                    : pendingPayment
                      ? ` Sua solicitação anterior ${pendingPayment.request_code} expirou; ao comprar, criamos uma nova.`
                      : " Criamos um código de solicitação e o acesso só é liberado depois que a Movah conferir o Pix na conta e confirmar."}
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
              </div>
            ) : (
              <div className="notice">
                {salesInactiveReason(settings)
                  ?? "As vendas pelo WhatsApp ainda não foram ativadas pela Movah."}
              </div>
            )
          )}
        </div>
      </section>

      {hasAccess && (
        <ShoppingListLauncher
          userId={me.id}
          sourceType="program"
          sourceId={program.id}
          sourceTitle={program.title}
          scopes={shoppingScopes}
          onNotice={onNotice}
          onError={onError}
        />
      )}

      {loading ? <Loading inline /> : hasAccess && modules.length === 0 ? (
        <Empty title="Conteúdo em preparação"><p>A Movah ainda não cadastrou módulos neste programa.</p></Empty>
      ) : hasAccess ? (
        <CoursePlatform
          storageKey={`movah-programa-${program.id}-ultima-aula`}
          sections={modules.map((module, moduleIndex) => ({
            id: module.id,
            title: `Módulo ${moduleIndex + 1} — ${module.title}`,
            description: module.description || undefined,
            lessons: (module.lessons ?? []).map((lesson) => ({
              id: lesson.id,
              title: lesson.title,
              meta: `${lessonTypeLabel(lesson.lesson_type)}${lesson.duration_seconds ? ` · ${Math.ceil(lesson.duration_seconds / 60)} min` : ""}${lesson.is_preview ? " · aula liberada grátis" : ""}`,
              icon: lesson.lesson_type === "recipe" ? "flame" as const
                : lesson.lesson_type === "text" ? "file" as const
                : lesson.lesson_type === "workout" ? "dumbbell" as const : "video" as const,
              done: Boolean(lesson.completed),
              thumbUrl: lesson.cover_url
                ?? (lesson.youtube_video_id ? youTubeThumbnailUrl(lesson.youtube_video_id) : null),
            })),
          }))}
          selectedId={platformLessonId}
          onSelect={(lessonId) => {
            setPlatformLessonId(lessonId);
            const lesson = modules.flatMap((module) => module.lessons ?? [])
              .find((row) => row.id === lessonId);
            if (lesson && selectedLesson?.id !== lessonId) void openLesson(lesson);
          }}
          canMarkDone
          onToggleDone={(lessonId) => {
            const lesson = modules.flatMap((module) => module.lessons ?? [])
              .find((row) => row.id === lessonId);
            if (lesson) void toggleProgress(lesson);
          }}
          emptyText="As aulas deste programa ainda estão sendo montadas."
          renderLesson={(lessonId) => (
            selectedLesson?.id !== lessonId || busy
              ? <Loading inline text="Carregando aula..." />
              : lessonBody(selectedLesson)
          )}
        />
      ) : previewLesson ? (
        <section className="card panel preview-lesson" aria-label="Aula liberada grátis">
          <div className="row" style={{ flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>Assista grátis: como vai ser</h2>
            <span className="badge green">Aula liberada</span>
          </div>
          <p className="muted small">
            Esta é a videoaula de chamada do programa. O cronograma completo abre
            {program.price_cents > 0 && !program.is_example
              ? " depois que o pagamento for confirmado pela Movah."
              : " assim que você se matricular."}
          </p>
          <div className="grow">
            <span className="muted small">{lessonTypeLabel(previewLesson.lesson_type)}{previewLesson.duration_seconds ? ` · ${Math.ceil(previewLesson.duration_seconds / 60)} min` : ""}</span>
            <h3 style={{ margin: "2px 0" }}>{previewLesson.title}</h3>
            {previewLesson.description && <div className="muted small">{previewLesson.description}</div>}
          </div>
          {previewLesson.youtube_video_id ? (
            <iframe
              className="challenge-video"
              src={youTubeLessonEmbedUrl(previewLesson.youtube_video_id)}
              title={previewLesson.title}
              allow="accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              loading="lazy"
            />
          ) : (
            <button className="btn" onClick={() => void openLesson(previewLesson)} disabled={busy}>
              <Icon name="play" size={18} />Assistir agora
            </button>
          )}
          <p className="muted small" style={{ marginBottom: 0 }}>
            <Icon name="lock" size={16} /> As outras aulas ficam fechadas até você entrar.
          </p>
        </section>
      ) : (
        <section className="card panel">
          <p className="muted small" style={{ margin: 0 }}>
            <Icon name="lock" size={16} /> {program.price_cents > 0 && !program.is_example
              ? "O cronograma completo, com todas as aulas, abre depois que o pagamento for confirmado pela Movah."
              : "O cronograma completo, com todas as aulas, abre assim que você se matricular."}
          </p>
        </section>
      )}

      {!hasAccess && selectedLesson && (
        <Modal title={selectedLesson.title} onClose={() => { setSelectedLesson(null); setContent(null); }} wide>
          {busy && <Loading inline text="Carregando aula..." />}
          {!busy && lessonBody(selectedLesson)}
        </Modal>
      )}
    </div>
  );
}

function ShopView({ me, initialProductId, onNotice, onError, onCartChanged, onBuyNow }: { me: Profile; initialProductId?: string | null; onNotice: (m: string) => void; onError: (m: string) => void; onCartChanged: () => Promise<void>; onBuyNow: () => void }) {
  const [shopSettings, setShopSettings] = useState<PlatformSettings | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadPlatformSettings().then((settings) => {
      if (!cancelled) setShopSettings(settings);
    });
    return () => { cancelled = true; };
  }, []);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("relevance");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Product | null>(null);
  const [variantId, setVariantId] = useState<string>("");
  const [quantity, setQuantity] = useState(1);
  const [imageIndex, setImageIndex] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Produto de exemplo não vira lead nem interesse comercial.
    if (selected && !selected.is_example) {
      void recordSalesInterest("product", selected.id, null, "view").catch(() => undefined);
    }
  }, [selected]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [{ data: categoryRows, error }, productRows] = await Promise.all([
          getSupabase().from("product_categories").select("*").order("position"),
          loadProducts(),
        ]);
        if (error) throw error;
        if (!cancelled) {
          setCategories((categoryRows ?? []) as ProductCategory[]);
          setProducts(productRows);
          if (initialProductId) {
            const target = productRows.find((product) => product.id === initialProductId && product.status === "active" && !product.is_example);
            if (target) {
              setSelected(target);
              setVariantId(defaultVariantId(target));
              setQuantity(1);
              setImageIndex(0);
            } else {
              onNotice("O produto divulgado não está mais disponível.");
            }
          }
        }
      } catch (err) {
        if (!cancelled) onError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [initialProductId, onError, onNotice]);

  function availableOf(product: Product, selectedVariantId: string): number {
    const activeVariants = product.variants?.filter((variant) => variant.is_active) ?? [];
    if (activeVariants.length) {
      const variant = activeVariants.find((item) => item.id === selectedVariantId);
      return variant ? (variant.available_quantity ?? variant.stock_quantity) : 0;
    }
    return product.available_quantity ?? product.stock_quantity;
  }

  function totalAvailable(product: Product): number {
    const activeVariants = product.variants?.filter((variant) => variant.is_active) ?? [];
    return activeVariants.length
      ? activeVariants.reduce((sum, variant) => sum + (variant.available_quantity ?? variant.stock_quantity), 0)
      : (product.available_quantity ?? product.stock_quantity);
  }

  function displayPrice(product: Product): number {
    return purchasableProductPrice(product).cents;
  }

  function openProduct(product: Product) {
    setSelected(product);
    setVariantId(defaultVariantId(product));
    setQuantity(1);
    setImageIndex(0);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function addToCart(product: Product, goToCart = false) {
    if (product.is_example) {
      onError("Este é um produto de exemplo, só para ver como a loja fica. Ele não está à venda.");
      return;
    }
    const available = availableOf(product, variantId);
    if (product.status !== "active") {
      onError("Este produto não está mais disponível na loja.");
      return;
    }
    if (available <= 0) {
      onError(`"${product.name}" está esgotado no momento. Estoque reservado por pedidos aguardando Pix conta como indisponível.`);
      return;
    }
    if (quantity > available) {
      onError(`Quantidade maior que o estoque disponível de "${product.name}" (disponível: ${available}).`);
      return;
    }
    setBusy(true);
    try {
      const supabase = getSupabase();
      const selectedVariant = variantId || null;
      let existingQuery = supabase
        .from("cart_items")
        .select("*")
        .eq("user_id", me.id)
        .eq("product_id", product.id);
      existingQuery = selectedVariant
        ? existingQuery.eq("variant_id", selectedVariant)
        : existingQuery.is("variant_id", null);
      const { data: existing, error: findError } = await existingQuery.maybeSingle();
      if (findError) throw findError;
      const nextQuantity = (existing?.quantity ?? 0) + quantity;
      if (nextQuantity > available) {
        onError(
          `Você já tem ${existing?.quantity ?? 0} no carrinho e o estoque disponível de "${product.name}" é ${available}. ` +
          "Ajuste a quantidade no carrinho.",
        );
        return;
      }
      if (existing) {
        const { error } = await supabase.from("cart_items")
          .update({ quantity: nextQuantity })
          .eq("id", existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("cart_items").insert({
          user_id: me.id,
          product_id: product.id,
          variant_id: selectedVariant,
          quantity,
        });
        if (error) throw error;
      }
      await onCartChanged();
      if (goToCart) {
        onBuyNow();
      } else {
        onNotice("Produto adicionado ao carrinho.");
        setSelected(null);
      }
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const activeCategories = categories.filter((item) => item.is_active || me.role === "admin");
  const catalog = products.filter((product) => me.role === "admin" || product.status === "active");
  const hasRealSales = catalog.some((product) => !product.is_example && (product.sold_quantity ?? 0) > 0);
  const normalizedSearch = search.trim().toLowerCase();
  const searched = catalog.filter((product) =>
    !normalizedSearch ||
    `${product.name} ${product.description} ${product.category?.name ?? ""}`.toLowerCase().includes(normalizedSearch),
  );
  const sorted = [...searched].sort((a, b) => {
    if (sort === "price-asc") return displayPrice(a) - displayPrice(b);
    if (sort === "price-desc") return displayPrice(b) - displayPrice(a);
    if (sort === "newest") return +new Date(b.created_at) - +new Date(a.created_at);
    if (sort === "best-sellers") return (b.sold_quantity ?? 0) - (a.sold_quantity ?? 0);
    // Relevância: produto de verdade antes do exemplo; depois, novidade.
    if (Boolean(a.is_example) !== Boolean(b.is_example)) return a.is_example ? 1 : -1;
    return +new Date(b.created_at) - +new Date(a.created_at);
  });
  const visible = category === "all"
    ? sorted
    : sorted.filter((product) => product.category_id === category);
  const browsing = !normalizedSearch && category === "all";
  const categorySections = activeCategories
    .map((item) => ({ category: item, items: sorted.filter((product) => product.category_id === item.id) }))
    .filter((section) => section.items.length > 0);
  const uncategorized = sorted.filter((product) => !product.category_id);
  const exampleCount = catalog.filter((product) => product.is_example).length;

  function renderProductCard(product: Product) {
    const image = [...(product.images ?? [])].sort((a, b) => a.position - b.position)[0];
    const available = totalAvailable(product);
    const price = displayPrice(product);
    const hasVariantPrices = purchasableProductPrice(product).from;
    const discount = product.compare_at_price_cents && product.compare_at_price_cents > price
      ? Math.round((1 - price / product.compare_at_price_cents) * 100)
      : 0;
    return (
      <article className="store-card" key={product.id}>
        <button
          type="button"
          className="store-card-main"
          onClick={() => openProduct(product)}
          aria-label={`Ver ${product.name}${product.is_example ? " (produto de exemplo)" : ""}`}
        >
          <span className="store-card-media">
            {image?.url ? (
              <SignedImage
                bucket={product.is_example ? undefined : "product-media"}
                path={product.is_example ? undefined : image.storage_path}
                url={image.url}
                alt={image.alt_text || product.name}
                transformWidth={640}
                width={640}
                height={640}
              />
            ) : (
              <span className="store-card-fallback">MOVAH</span>
            )}
            {product.is_example && <span className="store-example-badge">Exemplo</span>}
            {discount > 0 && <span className="store-discount-badge">-{discount}%</span>}
            {available <= 0 && <span className="store-soldout-badge">Esgotado</span>}
          </span>
          <span className="store-card-body">
            <span className="store-card-category">{product.category?.name ?? "Movah"}</span>
            <strong className="store-card-name">{product.name}</strong>
            {discount > 0 && (
              <span className="store-card-old-price">
                <s>{formatMoney(product.compare_at_price_cents as number, product.currency)}</s>
              </span>
            )}
            <span className="store-card-price">
              {hasVariantPrices ? "A partir de " : ""}{formatMoney(price, product.currency)}
            </span>
            <span className="store-card-meta">
              {product.is_example
                ? "Não está à venda"
                : (product.sold_quantity ?? 0) > 0
                  ? `${product.sold_quantity} vendido(s)`
                  : available > 0
                    ? available <= 5 ? `Só ${available} disponível(is)` : "Disponível"
                    : "Esgotado no momento"}
              {product.status !== "active" ? ` · ${productStatusLabel(product.status)}` : ""}
            </span>
          </span>
        </button>
      </article>
    );
  }

  function scrollCarousel(id: string, direction: 1 | -1) {
    document.getElementById(id)?.scrollBy({ left: direction * 560, behavior: "smooth" });
  }

  const selectedVariant = selected?.variants?.find((variant) => variant.id === variantId) ?? null;
  const selectedPrice = selectedVariant?.price_cents ?? selected?.price_cents ?? 0;
  const selectedAvailable = selected ? availableOf(selected, variantId) : 0;
  const selectedImages = [...(selected?.images ?? [])]
    .filter((image) => image.url)
    .sort((a, b) => a.position - b.position);
  const selectedDiscount = selected?.compare_at_price_cents && selected.compare_at_price_cents > selectedPrice
    ? Math.round((1 - selectedPrice / selected.compare_at_price_cents) * 100)
    : 0;
  const relatedProducts = selected
    ? catalog
      .filter((product) => product.id !== selected.id && product.status === "active")
      .map((product) => ({
        product,
        score:
          (selected.related_type === "product" && selected.related_id === product.id ? 4 : 0) +
          (product.related_type === "product" && product.related_id === selected.id ? 4 : 0) +
          (product.category_id && product.category_id === selected.category_id ? 2 : 0) +
          ((product.audience_gender ?? "all") === (selected.audience_gender ?? "all") ? 1 : 0),
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || (b.product.sold_quantity ?? 0) - (a.product.sold_quantity ?? 0))
      .slice(0, 10)
      .map((item) => item.product)
    : [];

  if (selected) {
    return (
      <div className="store-product-page">
        <div className="back-bar">
          <button type="button" className="back-bar-btn" onClick={() => setSelected(null)} aria-label="Voltar para a loja">
            <Icon name="back" size={22} /><span>Voltar para a loja</span>
          </button>
        </div>

        <div className="store-product-layout">
          <section className="store-gallery" aria-label="Fotos do produto">
            <div className="store-gallery-main">
              {selectedImages.length ? (() => {
                const image = selectedImages[Math.min(imageIndex, selectedImages.length - 1)];
                return (
                  <SignedImage
                    key={image.id}
                    bucket={selected.is_example ? undefined : "product-media"}
                    path={selected.is_example ? undefined : image.storage_path}
                    url={image.url}
                    alt={image.alt_text || selected.name}
                    transformWidth={1080}
                    width={1080}
                    height={1080}
                    eager
                  />
                );
              })() : <span className="store-card-fallback">MOVAH</span>}
              {selected.is_example && <span className="store-example-badge large">Produto de exemplo</span>}
              {selectedDiscount > 0 && <span className="store-discount-badge large">-{selectedDiscount}%</span>}
              {selectedImages.length > 1 && (
                <>
                  <button
                    type="button"
                    className="store-gallery-arrow left"
                    aria-label="Foto anterior"
                    onClick={() => setImageIndex((imageIndex - 1 + selectedImages.length) % selectedImages.length)}
                  >
                    <Icon name="chevronLeft" size={24} />
                  </button>
                  <button
                    type="button"
                    className="store-gallery-arrow right"
                    aria-label="Próxima foto"
                    onClick={() => setImageIndex((imageIndex + 1) % selectedImages.length)}
                  >
                    <Icon name="chevronRight" size={24} />
                  </button>
                  <span className="store-gallery-count">{imageIndex + 1}/{selectedImages.length}</span>
                </>
              )}
            </div>
            {selectedImages.length > 1 && (
              <div className="product-thumbs" role="tablist" aria-label="Fotos do produto">
                {selectedImages.map((image, index) => (
                  <button
                    key={image.id}
                    type="button"
                    role="tab"
                    aria-selected={index === imageIndex}
                    aria-label={`Foto ${index + 1} de ${selectedImages.length}`}
                    className={index === imageIndex ? "product-thumb active" : "product-thumb"}
                    onClick={() => setImageIndex(index)}
                  >
                    <SignedImage
                      bucket={selected.is_example ? undefined : "product-media"}
                      path={selected.is_example ? undefined : image.storage_path}
                      url={image.url}
                      alt={image.alt_text || selected.name}
                      transformWidth={192}
                      width={96}
                      height={96}
                    />
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="store-product-info">
            <span className="badge">{selected.category?.name ?? "Loja Movah"}</span>
            <h1>{selected.name}</h1>
            {selected.is_example && (
              <p className="muted small" role="note" style={{ margin: 0 }}>
                <strong>Exemplo</strong> — preço ilustrativo, não está à venda.
              </p>
            )}
            {!selected.is_example && (selected.sold_quantity ?? 0) > 0 && (
              <p className="muted small">{selected.sold_quantity} vendido(s) na Movah</p>
            )}
            {selectedDiscount > 0 && (
              <span className="store-card-old-price">
                De <s>{formatMoney(selected.compare_at_price_cents as number, selected.currency)}</s>
              </span>
            )}
            <div className="store-product-price">
              {formatMoney(selectedPrice, selected.currency)}
              {selectedDiscount > 0 && <span className="store-discount-text">{selectedDiscount}% OFF</span>}
            </div>
            {!selected.is_example && (
              <p className="muted small">Pix pelo WhatsApp, com confirmação da Movah.</p>
            )}
            <p className={selectedAvailable > 0 ? "store-stock ok" : "store-stock"}>
              {selectedAvailable > 0
                ? `${selectedAvailable} disponível(is)${selectedAvailable <= 5 ? " — poucas unidades" : ""}`
                : "Esgotado no momento"}
            </p>

            {(selected.variants?.some((variant) => variant.is_active)) && (
              <div className="store-variants">
                <strong>Escolha a opção</strong>
                <div className="store-variant-list">
                  {selected.variants?.filter((variant) => variant.is_active).map((variant) => {
                    const variantAvailable = variant.available_quantity ?? variant.stock_quantity;
                    const variantPrice = variant.price_cents ?? selected.price_cents;
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        disabled={variantAvailable <= 0}
                        className={variant.id === variantId ? "store-variant active" : "store-variant"}
                        onClick={() => { setVariantId(variant.id); setQuantity(1); }}
                        aria-pressed={variant.id === variantId}
                      >
                        <span>{variant.name}</span>
                        <small>
                          {formatMoney(variantPrice, selected.currency)}
                          {variantAvailable > 0 ? ` · ${variantAvailable} disp.` : " · esgotado"}
                        </small>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="store-quantity">
              <strong>Quantidade</strong>
              <div className="store-stepper">
                <button type="button" aria-label="Diminuir quantidade" disabled={quantity <= 1} onClick={() => setQuantity(Math.max(1, quantity - 1))}>
                  <Icon name="minus" size={18} />
                </button>
                <input
                  aria-label="Quantidade"
                  type="number"
                  min={1}
                  max={Math.max(1, selectedAvailable)}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                />
                <button
                  type="button"
                  aria-label="Aumentar quantidade"
                  disabled={selectedAvailable <= 0 || quantity >= selectedAvailable}
                  onClick={() => setQuantity(Math.min(selectedAvailable, quantity + 1))}
                >
                  <Icon name="plus" size={18} />
                </button>
              </div>
            </div>
            {quantity > selectedAvailable && selectedAvailable > 0 && (
              <div className="notice">
                Quantidade maior que o estoque disponível ({selectedAvailable}).
                Diminua para adicionar ao carrinho.
              </div>
            )}

            <div className="store-buy-actions">
              <button
                type="button"
                className="btn"
                disabled={busy || Boolean(selected.is_example) || selectedAvailable <= 0 || quantity > selectedAvailable}
                onClick={() => void addToCart(selected, true)}
              >
                <Icon name="flash" size={19} />
                {selected.is_example ? "Exemplo — não está à venda" : busy ? "Aguarde..." : selectedAvailable <= 0 ? "Esgotado" : "Comprar agora"}
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={busy || Boolean(selected.is_example) || selectedAvailable <= 0 || quantity > selectedAvailable}
                onClick={() => void addToCart(selected)}
              >
                <Icon name="cart" size={19} />Adicionar ao carrinho
              </button>
            </div>
            {salesInactiveReason(shopSettings) && !selected.is_example && (
              <div className="notice">{salesInactiveReason(shopSettings)} Você pode montar o carrinho; a finalização volta quando o cadastro estiver completo.</div>
            )}

            {selected.description.trim() ? (
              <Accordion
                title="Descrição do produto"
                summary={`${selected.description.trim().slice(0, 90)}${selected.description.trim().length > 90 ? "…" : ""}`}
              >
                <p className="caption">{selected.description}</p>
              </Accordion>
            ) : null}
            {isSupplementProduct(selected) && (
              <Accordion
                title="Aviso sobre suplemento"
                summary={<><strong>Suplemento não é medicamento</strong> e não promete resultado.</>}
              >
                <p className="caption" role="note">
                  Leia o rótulo antes de usar, respeite a dose indicada e, se
                  você está grávida, amamentando, tem alguma doença ou toma
                  remédio, fale com um profissional de saúde antes. Mantenha
                  fora do alcance de crianças.
                </p>
              </Accordion>
            )}
            <ShippingInfoBlock settings={shopSettings} />
            <ConsumerRightsBlock settings={shopSettings} />
          </section>
        </div>

        {relatedProducts.length > 0 && (
          <section className="store-section">
            <div className="store-section-head">
              <h2>Você também pode gostar</h2>
            </div>
            <div className="store-carousel" id="store-related-carousel">
              {relatedProducts.map(renderProductCard)}
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="store-page">
      <section className="store-hero">
        <div>
          <h1>Loja Movah</h1>
        </div>
        <Icon name="shop" size={54} />
      </section>

      {exampleCount > 0 && (
        <p className="muted small" role="note" style={{ margin: 0 }}>
          Itens com selo <strong>Exemplo</strong> são só para mostrar a loja — não estão à venda.
        </p>
      )}
      {salesInactiveReason(shopSettings) && (
        <div className="notice">{salesInactiveReason(shopSettings)} Você pode montar o carrinho; a finalização volta quando o cadastro estiver completo.</div>
      )}

      <section className="store-tools" aria-label="Buscar e filtrar produtos">
        <label className="store-search">
          <Icon name="search" size={20} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar na Loja Movah"
            aria-label="Buscar produto"
          />
          {search && (
            <button type="button" aria-label="Limpar busca" onClick={() => setSearch("")}>
              <Icon name="close" size={18} />
            </button>
          )}
        </label>
        <label className="store-sort">
          <span>Ordenar</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar produtos">
            <option value="relevance">Relevância</option>
            {hasRealSales && <option value="best-sellers">Mais vendidos</option>}
            <option value="price-asc">Menor preço</option>
            <option value="price-desc">Maior preço</option>
            <option value="newest">Novidades</option>
          </select>
        </label>
      </section>

      <nav className="store-category-chips" aria-label="Categorias da loja">
        <button
          type="button"
          className={category === "all" ? "store-chip active" : "store-chip"}
          onClick={() => setCategory("all")}
        >
          Tudo
        </button>
        {activeCategories.map((item) => {
          const count = catalog.filter((product) => product.category_id === item.id).length;
          if (!count && me.role !== "admin") return null;
          return (
            <button
              key={item.id}
              type="button"
              className={category === item.id ? "store-chip active" : "store-chip"}
              onClick={() => setCategory(item.id)}
            >
              {item.name}{count ? ` · ${count}` : ""}
            </button>
          );
        })}
      </nav>

      {loading ? <Loading inline /> : catalog.length === 0 ? (
        <Empty title="Nenhum produto disponível">
          <p>{me.role === "admin" ? "Use a página /admin para cadastrar produtos da loja." : "Quando a Movah publicar produtos, eles aparecerão aqui."}</p>
        </Empty>
      ) : visible.length === 0 ? (
        <Empty title="Nada encontrado">
          <p>Não achamos produto para essa busca/categoria. Limpe a busca ou escolha outra categoria.</p>
          <button type="button" className="btn secondary" onClick={() => { setSearch(""); setCategory("all"); }}>
            Ver todos os produtos
          </button>
        </Empty>
      ) : browsing ? (
        <>
          {categorySections.map(({ category: item, items }) => (
            <section className="store-section" key={item.id}>
              <div className="store-section-head">
                <div>
                  <h2>{item.name}</h2>
                </div>
                <div className="store-section-actions">
                  <button type="button" className="store-see-all" onClick={() => setCategory(item.id)}>
                    Ver tudo
                  </button>
                  <button type="button" aria-label={`Rolar ${item.name} para trás`} onClick={() => scrollCarousel(`store-cat-${item.id}`, -1)}>
                    <Icon name="chevronLeft" size={20} />
                  </button>
                  <button type="button" aria-label={`Rolar ${item.name} para frente`} onClick={() => scrollCarousel(`store-cat-${item.id}`, 1)}>
                    <Icon name="chevronRight" size={20} />
                  </button>
                </div>
              </div>
              <div className="store-carousel" id={`store-cat-${item.id}`}>
                {items.map(renderProductCard)}
              </div>
            </section>
          ))}
          {uncategorized.length > 0 && (
            <section className="store-section">
              <div className="store-section-head"><h2>Mais produtos</h2></div>
              <div className="store-carousel">{uncategorized.map(renderProductCard)}</div>
            </section>
          )}
          <section className="store-section">
            <div className="store-section-head">
              <div>
                <h2>Todos os produtos</h2>
              </div>
            </div>
            <div className="store-grid">{visible.map(renderProductCard)}</div>
          </section>
        </>
      ) : (
        <section className="store-section">
          <div className="store-section-head">
            <div>
              <h2>{normalizedSearch ? `Resultados para “${search.trim()}”` : activeCategories.find((item) => item.id === category)?.name ?? "Produtos"}</h2>
              <p>{visible.length} produto(s)</p>
            </div>
          </div>
          <div className="store-grid">{visible.map(renderProductCard)}</div>
        </section>
      )}

      <section className="store-legal">
        <Accordion
          title="Quem vende na Movah"
          summary={legalIdentityFromSettings(shopSettings).sellerLegalName
            ? <>Vendido por <strong>{legalIdentityFromSettings(shopSettings).sellerLegalName}</strong>. Toque para ver documento, endereço e contato.</>
            : "Toque para ver a identificação de quem vende."}
        >
          <SellerIdentityBlock identity={legalIdentityFromSettings(shopSettings)} />
        </Accordion>
        <ShippingInfoBlock settings={shopSettings} />
        <ConsumerRightsBlock settings={shopSettings} showSeller={false} />
      </section>
    </div>
  );
}

function CartView({ me, onNotice, onError, onCartChanged, onShop, onPurchases }: { me: Profile; onNotice: (m: string) => void; onError: (m: string) => void; onCartChanged: () => Promise<void>; onShop: () => void; onPurchases: () => void }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [couponCode, setCouponCode] = useState("");
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reusedAddress, setReusedAddress] = useState(false);
  const [address, setAddress] = useState<ShippingAddress>({
    recipient_name: me.display_name,
    phone: "",
    postal_code: "",
    address_line: "",
    address_number: "",
    complement: "",
    neighborhood: "",
    city: "",
    state: "",
  });

  // Endereço digitado pela pessoa nunca é revertido ao recarregar o
  // carrinho (quantidade, erro de checkout): o último endereço salvo
  // só preenche na primeira carga, antes de qualquer digitação.
  const addressTouchedRef = useRef(false);
  const load = useCallback(async () => {
    try {
      const [cartItems, salesSettings, lastAddress] = await Promise.all([
        loadCart(me.id),
        loadPlatformSettings(),
        loadLastShippingAddress(me.id),
      ]);
      setItems(cartItems);
      setSettings(salesSettings);
      if (lastAddress && !addressTouchedRef.current) {
        setAddress(lastAddress);
        setReusedAddress(true);
      }
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [me.id, onError]);

  // Busca de dados no Supabase ao montar/trocar dependências; setState ocorre após awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);


  function itemState(item: CartItem): { unavailable: boolean; reason: string; available: number; price: number | null } {
    if (!item.product) {
      return { unavailable: true, reason: "Produto não está mais na loja.", available: 0, price: null };
    }
    if (item.product.is_example) {
      return {
        unavailable: true,
        reason: "Produto de exemplo: ele não está à venda. Remova para continuar.",
        available: 0,
        price: item.variant?.price_cents ?? item.product.price_cents,
      };
    }
    if (item.product.status !== "active") {
      return {
        unavailable: true,
        reason: "Produto indisponível (saiu da loja). Remova para continuar.",
        available: 0,
        price: item.variant?.price_cents ?? item.product.price_cents,
      };
    }
    if (item.variant_id && (!item.variant || !item.variant.is_active)) {
      return {
        unavailable: true,
        reason: "Esta opção não está mais disponível. Remova para continuar.",
        available: 0,
        price: item.product.price_cents,
      };
    }
    const available = item.variant
      ? (item.variant.available_quantity ?? item.variant.stock_quantity)
      : (item.product.available_quantity ?? item.product.stock_quantity);
    return {
      unavailable: available <= 0,
      reason: available <= 0
        ? "Esgotado no momento (reservas aguardando Pix contam como indisponível)."
        : item.quantity > available
          ? `Só há ${available} disponível(is) agora. Diminua a quantidade.`
          : "",
      available,
      price: item.variant?.price_cents ?? item.product.price_cents,
    };
  }

  const states = items.map((item) => ({ item, state: itemState(item) }));
  const hasUnavailable = states.some(({ state }) => state.unavailable);
  const hasOverQuantity = states.some(({ item, state }) => !state.unavailable && item.quantity > state.available);
  const subtotal = states.reduce((sum, { item, state }) => (
    state.unavailable || state.price === null ? sum : sum + state.price * item.quantity
  ), 0);
  const shippingMode = settings?.shipping_mode ?? "to_arrange";
  const shippingValue = shippingMode === "fixed" ? (settings?.shipping_fixed_cents ?? 0) : 0;
  const salesActive = isWhatsappSalesActive(settings);

  async function updateQuantity(item: CartItem, quantity: number) {
    const { state } = states.find((entry) => entry.item.id === item.id) ?? { state: itemState(item) };
    // Reduzir quantidade sempre pode, mesmo acima do disponível/indisponível.
    if (quantity > item.quantity && quantity > 0 && !state.unavailable && quantity > state.available) {
      onError(
        `Quantidade maior que o estoque disponível de "${item.product?.name ?? "produto"}" (disponível: ${state.available}).`,
      );
      return;
    }
    setBusy(true);
    try {
      const supabase = getSupabase();
      if (quantity <= 0) {
        const { error } = await supabase.from("cart_items").delete().eq("id", item.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("cart_items").update({ quantity }).eq("id", item.id);
        if (error) throw error;
      }
      await load();
      await onCartChanged();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function checkoutByWhatsapp(event: FormEvent) {
    event.preventDefault();
    if (hasUnavailable) {
      onError("Remova os itens indisponíveis do carrinho para finalizar.");
      return;
    }
    if (hasOverQuantity) {
      onError("Ajuste as quantidades para o estoque disponível antes de finalizar.");
      return;
    }
    const addressError = validateShippingAddress(address);
    if (addressError) {
      onError(addressError);
      return;
    }
    const popup = reserveWhatsappPopup();
    setBusy(true);
    try {
      const result = await createShopWhatsappOrder(address, couponCode.trim() || undefined);
      setSettings(result.settings);
      setItems([]);
      await onCartChanged();
      sendWhatsappPopup(popup, result.settings, shopWhatsappMessage(me, result, result.settings));
      onNotice(
        `Pedido ${result.order.request_code} criado e aguardando Pix. ` +
        "Depois de pagar, toque em “Já paguei” em Minhas compras. " +
        "Ele só é confirmado depois que a Movah conferir o pagamento na conta.",
      );
      onPurchases();
    } catch (err) {
      popup?.close();
      onError(errorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Loading inline text="Carregando carrinho..." />;
  return (
    <div className="list">
      <section className="card panel">
        <h1>Seu carrinho</h1>
        <p className="muted">Finalização pelo WhatsApp, com Pix.</p>
        <ShippingInfoBlock settings={settings} />
      </section>
      {items.length === 0 ? (
        <Empty title="Carrinho vazio">
          <p>Adicione suplementos, roupas ou acessórios da loja Movah.</p>
          <div className="row">
            <button className="btn" onClick={onShop}><Icon name="shop" size={19} />Ir para a loja</button>
            <button className="btn secondary" onClick={onPurchases}><Icon name="receipt" size={19} />Minhas compras</button>
          </div>
        </Empty>
      ) : (
        <>
          <section className="list">
            {states.map(({ item, state }) => (
              <article className={`card list-item${state.unavailable ? " cart-unavailable" : ""}`} key={item.id}>
                <div className="grow">
                  <strong>{item.product?.name ?? "Produto indisponível"}</strong>
                  {state.unavailable && <span className="badge danger-badge" style={{ marginLeft: ".5rem" }}>Indisponível</span>}
                  {item.variant && <div className="muted small">{item.variant.name}</div>}
                  {state.price !== null && !state.unavailable ? (
                    <>
                      <div className="muted small">
                        {formatMoney(state.price, item.product?.currency ?? "BRL")} cada · {state.available} disponível(is)
                      </div>
                      <div className="price" style={{ fontSize: "1.05rem" }}>
                        {formatMoney(state.price * item.quantity, item.product?.currency ?? "BRL")}
                      </div>
                    </>
                  ) : state.price !== null ? (
                    <div className="muted small">
                      Era {formatMoney(state.price, item.product?.currency ?? "BRL")} cada — não entra no total.
                    </div>
                  ) : (
                    <div className="muted small">Não entra no total.</div>
                  )}
                  {state.reason && <div className="muted small">{state.reason}</div>}
                </div>
                <div className="quantity-controls">
                  <IconButton
                    icon="minus"
                    label="Diminuir quantidade"
                    disabled={busy}
                    onClick={() => void updateQuantity(item, item.quantity - 1)}
                  />
                  <strong aria-label={`Quantidade: ${item.quantity}`}>{item.quantity}</strong>
                  <IconButton
                    icon="plus"
                    label="Aumentar quantidade"
                    disabled={busy || state.unavailable || item.quantity >= state.available}
                    onClick={() => void updateQuantity(item, item.quantity + 1)}
                  />
                  <IconButton icon="trash" label="Remover do carrinho" danger disabled={busy} onClick={() => void updateQuantity(item, 0)} />
                </div>
              </article>
            ))}
          </section>

          <section className="card panel">
            <div className="list" style={{ gap: ".35rem" }}>
              <div className="row">
                <span className="grow muted">Subtotal dos produtos</span>
                <strong>{formatMoney(subtotal)}</strong>
              </div>
              <div className="row">
                <span className="grow muted">{shippingRuleLabel(settings)}</span>
                <strong>
                  {shippingMode === "to_arrange"
                    ? "a combinar"
                    : shippingMode === "free"
                      ? "grátis"
                      : formatMoney(shippingValue)}
                </strong>
              </div>
              <div className="row">
                <span className="grow muted">
                  {shippingMode === "to_arrange"
                    ? "Total dos produtos (frete fechado na conversa, antes do Pix)"
                    : "Total"}
                </span>
                <strong className="price">{formatMoney(subtotal + shippingValue)}</strong>
              </div>
            </div>

            {hasUnavailable && (
              <div className="notice" style={{ marginTop: "1rem" }}>
                Há item indisponível no carrinho. Remova para finalizar — ele não
                entra no total e não será cobrado.
              </div>
            )}
            {hasOverQuantity && (
              <div className="notice" style={{ marginTop: "1rem" }}>
                Alguma quantidade passou do estoque disponível. Diminua para finalizar.
              </div>
            )}

            {!salesActive ? (
              <div className="notice" style={{ marginTop: "1rem" }}>
                {salesInactiveReason(settings)
                  ?? "As vendas pelo WhatsApp ainda não foram ativadas pela Movah."}{" "}
                Seu carrinho continua salvo.
              </div>
            ) : (
              <form className="form" style={{ marginTop: "1rem" }} onSubmit={checkoutByWhatsapp}>
                <h2 style={{ margin: 0 }}>Dados de entrega</h2>
                {reusedAddress && (
                  <p className="muted small" style={{ margin: 0 }}>
                    Preenchemos com seu último endereço de entrega. Confira e
                    corrija se precisar — você também pode corrigir depois em
                    Minhas compras enquanto o pedido aguardar o Pix.
                  </p>
                )}
                <AddressFields
                  address={address}
                  idPrefix="cart-address"
                  onChange={(next) => {
                    addressTouchedRef.current = true;
                    setAddress(next);
                    setReusedAddress(false);
                  }}
                />
                <label className="coupon-field">
                  Tem cupom de desconto?
                  <input value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                    placeholder="Digite o código do cupom" autoCapitalize="characters" />
                </label>
                <PixTrustBlock
                  settings={settings}
                  amountCents={subtotal + shippingValue}
                  couponPending={Boolean(couponCode.trim())}
                />
                <ConsumerRightsBlock settings={settings} />
                <button
                  className="btn whatsapp-btn"
                  disabled={busy || me.is_suspended || hasUnavailable || hasOverQuantity}
                >
                  {busy ? "Criando pedido..." : "Finalizar pelo WhatsApp"}
                </button>
                <p className="muted small" style={{ margin: 0 }}>
                  Você recebe um código de pedido e tem 48 horas para concluir a conversa e o Pix.
                  O pedido só é confirmado após a Movah conferir o pagamento na conta.
                </p>
              </form>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function PurchasesView({ me, onNotice, onError, onPrograms, onOpenProgram, onOpenChallenge, onShop }: {
  me: Profile;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onPrograms: () => void;
  onOpenProgram: (programId: string) => void;
  onOpenChallenge: (challengeId: string) => void;
  onShop: () => void;
}) {
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "closed">("all");
  const [editingAddressOrderId, setEditingAddressOrderId] = useState<string | null>(null);
  const [addressDraft, setAddressDraft] = useState<ShippingAddress | null>(null);
  const [hasMorePurchases, setHasMorePurchases] = useState(false);
  const [loadingMorePurchases, setLoadingMorePurchases] = useState(false);

  const load = useCallback(async () => {
    try {
      const [salesSettings, purchases] = await Promise.all([
        loadPlatformSettings(),
        loadMyPurchases(me.id),
      ]);
      setSettings(salesSettings);
      setPayments(purchases.payments);
      setOrders(purchases.orders);
      setHasMorePurchases(purchases.hasMore);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [me.id, onError]);

  // Busca de dados no Supabase ao montar; setState ocorre após awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function loadMorePurchases() {
    setLoadingMorePurchases(true);
    try {
      const purchases = await loadMyPurchases(me.id, {
        payments: payments.length,
        orders: orders.length,
      });
      setPayments((current) => {
        const seen = new Set(current.map((payment) => payment.id));
        return [...current, ...purchases.payments.filter((payment) => !seen.has(payment.id))];
      });
      setOrders((current) => {
        const seen = new Set(current.map((order) => order.id));
        return [...current, ...purchases.orders.filter((order) => !seen.has(order.id))];
      });
      setHasMorePurchases(purchases.hasMore);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoadingMorePurchases(false);
    }
  }

  const visiblePayments = payments.filter((payment) => {
    const status = effectivePaymentStatus(payment);
    if (filter === "pending") return status === "pending";
    if (filter === "approved") return status === "approved";
    if (filter === "closed") return ["cancelled", "expired", "rejected", "refunded"].includes(status);
    return true;
  });
  const orderById = new Map(orders.map((order) => [order.id, order]));
  const salesActive = isWhatsappSalesActive(settings);
  const hasPending = payments.some((payment) => isPaymentPending(payment));

  function resumeWhatsapp(payment: Payment) {
    // Snapshot da solicitação vale mesmo se as vendas desativarem depois.
    const snapshotSettings = isValidSalesWhatsapp(payment.sales_whatsapp_number_snapshot)
      ? {
          ...(settings ?? ({} as PlatformSettings)),
          sales_whatsapp_number: payment.sales_whatsapp_number_snapshot,
          pix_recipient_name: payment.pix_recipient_name_snapshot ?? settings?.pix_recipient_name,
        } as PlatformSettings
      : null;
    const effectiveSettings = snapshotSettings ?? (salesActive ? settings : null);
    if (!effectiveSettings) {
      onError(salesInactiveReason(settings)
        ?? "As vendas pelo WhatsApp ainda não foram ativadas pela Movah.");
      return;
    }
    const order = payment.order_id ? orderById.get(payment.order_id) : undefined;
    const lines = [
      `Olá, ${effectiveSettings.sales_whatsapp_display_name || "Movah"}! Quero continuar minha compra pelo Pix.`,
      "",
      `Código: ${payment.request_code ?? payment.provider_payment_id}`,
      `Usuário: @${me.username}`,
      payment.challenge
        ? `Desafio: ${payment.challenge.title}`
        : payment.program
          ? `Programa: ${payment.program.title}`
          : payment.professional_service_id
            ? `Serviço: ${payment.professional_service_title ?? "serviço"} de @${payment.professional_username ?? "profissional"}`
            : order
          ? `Pedido: ${(order.items ?? []).map((item) => `${item.quantity}× ${item.product_name}${item.variant_name ? ` (${item.variant_name})` : ""}`).join(", ")}`
          : "Compra na Movah",
      `Valor: ${formatMoney(payment.amount_cents, payment.currency)}`,
      "",
      payment.buyer_paid_reported_at
        ? "Já paguei e avisei na Movah. Pode conferir e confirmar?"
        : "Pode me passar a chave Pix / confirmar o andamento?",
    ];
    openWhatsapp(effectiveSettings, lines.join("\n"));
    onNotice(`Conversa reaberta para a solicitação ${payment.request_code ?? ""}.`);
  }

  async function reportPaid(payment: Payment) {
    if (!window.confirm(
      "Você já pagou o Pix desta solicitação?\n\n" +
      "Vamos avisar a Movah para conferir o dinheiro na conta. " +
      "Nada é liberado só por este aviso — guarde o comprovante.",
    )) return;
    setBusyId(payment.id);
    try {
      const result = await reportManualPixPaid(payment.id);
      onNotice(
        result.expired
          ? "Esta solicitação expirou. Se você pagou, fale com a Movah no WhatsApp oficial com o código e o comprovante."
          : result.already_confirmed
            ? "Esta compra já foi confirmada pela Movah."
            : result.already_reported
              ? "Você já tinha avisado que pagou. A Movah vai conferir na conta e confirmar."
              : "Aviso enviado! A Movah foi notificada e vai conferir o Pix na conta.",
      );
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function cancelRequest(payment: Payment) {
    if (payment.buyer_paid_reported_at) {
      onError("Você avisou que já pagou: para não perder o valor, o cancelamento agora é combinado com a Movah no WhatsApp oficial, tratando a devolução do Pix. Guarde o comprovante.");
      return;
    }
    if (!window.confirm(
      `Cancelar a solicitação ${payment.request_code ?? ""}?\n\n` +
      (payment.order_id
        ? "A reserva de estoque do pedido é liberada. "
        : "") +
      "Você pode fazer uma nova solicitação quando quiser.",
    )) return;
    setBusyId(payment.id);
    try {
      const result = await cancelMyManualPixRequest(payment.id);
      onNotice(
        result.expired
          ? "Esta solicitação já tinha expirado."
          : result.already_closed
            ? "Esta solicitação já estava encerrada."
            : "Solicitação cancelada. A Movah foi avisada.",
      );
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  function startAddressCorrection(order: Order) {
    const address = order.shipping_address ?? {};
    const get = (key: string) => (typeof address[key] === "string" ? address[key] as string : "");
    setAddressDraft({
      recipient_name: get("recipient_name"),
      phone: get("phone"),
      postal_code: get("postal_code"),
      address_line: get("address_line"),
      address_number: get("address_number"),
      complement: get("complement"),
      neighborhood: get("neighborhood"),
      city: get("city"),
      state: get("state"),
    });
    setEditingAddressOrderId(order.id);
  }

  async function saveAddressCorrection(order: Order) {
    if (!addressDraft) return;
    const addressError = validateShippingAddress(addressDraft);
    if (addressError) {
      onError(addressError);
      return;
    }
    setBusyId(order.id);
    try {
      const result = await updateMyOrderShippingAddress(order.id, addressDraft);
      onNotice(
        result.unchanged
          ? "O endereço continua o mesmo."
          : "Endereço corrigido! A Movah foi avisada e vê a correção no Admin.",
      );
      setEditingAddressOrderId(null);
      setAddressDraft(null);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <Loading inline text="Carregando suas compras..." />;
  return (
    <div className="list">
      <section className="card panel">
        <h1>Minhas compras</h1>
        <p className="muted">
          Solicitações de programas e pedidos da loja com Pix manual pelo WhatsApp.
          Pendente significa que a Movah ainda não confirmou o Pix na conta.
          Depois de pagar, toque em “Já paguei” para a Movah conferir.
        </p>
        {hasPending && <PixTrustBlock settings={settings} />}
        <div className="tabs" role="tablist" aria-label="Filtrar compras">
          {([
            ["all", "Todas"],
            ["pending", "Aguardando"],
            ["approved", "Confirmadas"],
            ["closed", "Canceladas/expiradas"],
          ] as const).map(([value, label]) => (
            <button key={value} className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>
              {label}
            </button>
          ))}
        </div>
      </section>

      {visiblePayments.length === 0 ? (
        <Empty title="Nenhuma compra por aqui">
          <p>Quando você comprar um programa ou produto pelo WhatsApp, o código e o status aparecem aqui.</p>
          <div className="row">
            <button className="btn" onClick={onPrograms}><Icon name="dumbbell" size={19} />Ver programas</button>
            <button className="btn secondary" onClick={onShop}>Ir para a loja</button>
          </div>
        </Empty>
      ) : visiblePayments.map((payment) => {
        const order = payment.order_id ? orderById.get(payment.order_id) : undefined;
        const status = effectivePaymentStatus(payment);
        const pending = status === "pending";
        const busy = busyId === payment.id || (order ? busyId === order.id : false);
        return (
          <article className="card panel" key={payment.id}>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <strong className="purchase-code">{payment.request_code ?? payment.provider_payment_id}</strong>
              <span className={`badge ${status === "approved" ? "green" : ""}`}>
                {purchaseStatusLabel(payment, me.id)}
              </span>
              {pending && payment.buyer_paid_reported_at && (
                <span className="badge green">Já paguei avisado</span>
              )}
              <span className="muted small">{formatDate(payment.created_at)}</span>
              <span className="grow" />
              <strong className="price" style={{ fontSize: "1.1rem" }}>
                {formatMoney(payment.amount_cents, payment.currency)}
              </strong>
            </div>
            <p style={{ marginBottom: ".35rem" }}>
              {payment.challenge
                ? <>Desafio: <strong>{payment.challenge.title}</strong>{payment.discount_cents ? <> · cupom aplicado (-{formatMoney(payment.discount_cents, payment.currency)})</> : null}</>
                : payment.program
                  ? <>Programa: <strong>{payment.program.title}</strong>{payment.discount_cents ? <> · cupom aplicado (-{formatMoney(payment.discount_cents, payment.currency)})</> : null}</>
                  : payment.professional_service_id
                    ? <>Serviço de profissional: <strong>{payment.professional_service_title ?? "Serviço"}</strong> de @{payment.professional_username ?? "profissional"}</>
                    : order
                  ? <>Pedido da loja: <strong>{(order.items ?? []).map((item) => `${item.quantity}× ${item.product_name}${item.variant_name ? ` (${item.variant_name})` : ""}`).join(", ") || "itens do pedido"}</strong></>
                  : "Compra na Movah"}
            </p>

            {payment.program && (
              <p className="muted small" style={{ marginTop: 0 }}>
                {payment.program.duration_days
                  ? <>Conteúdo de {payment.program.duration_days} dias de treino. </>
                  : null}
                Acesso:{" "}
                {status === "approved"
                  ? payment.program_access_expires_at
                    ? <>liberado até {formatDate(payment.program_access_expires_at)}.</>
                    : <strong>sem prazo definido (vitalício)</strong>
                  : "sem prazo definido (vitalício) depois que a Movah confirmar o Pix."}
              </p>
            )}

            {order && (
              <div className="list" style={{ gap: ".3rem" }}>
                {(order.items ?? []).map((item) => (
                  <div className="row muted small" key={item.id}>
                    <span className="grow">
                      {item.quantity}× {item.product_name}
                      {item.variant_name ? ` (${item.variant_name})` : ""}
                      {" — "}{formatMoney(item.unit_price_cents, order.currency)} cada
                    </span>
                    <strong>{formatMoney(item.unit_price_cents * item.quantity, order.currency)}</strong>
                  </div>
                ))}
                <div className="row muted small">
                  <span className="grow">Subtotal dos produtos</span>
                  <span>{formatMoney(order.subtotal_cents, order.currency)}</span>
                </div>
                <div className="row muted small">
                  <span className="grow">{orderShippingLabel(order)}</span>
                  <span>
                    {(order.shipping_mode ?? "to_arrange") === "to_arrange" && !order.shipping_agreed_at
                      ? "a combinar"
                      : formatMoney(order.shipping_cents, order.currency)}
                  </span>
                </div>
                {order.discount_cents > 0 && (
                  <div className="row muted small">
                    <span className="grow">Desconto</span>
                    <span>-{formatMoney(order.discount_cents, order.currency)}</span>
                  </div>
                )}
                <div className="row">
                  <span className="grow muted">
                    {(order.shipping_mode ?? "to_arrange") === "to_arrange" && !order.shipping_agreed_at
                      ? "Total dos produtos, sem frete (frete fechado na conversa, antes do Pix)"
                      : "Total final"}
                  </span>
                  <strong>{formatMoney(order.total_cents, order.currency)}</strong>
                </div>
                {(order.preparation_estimate_text || order.delivery_estimate_text) && (
                  <p className="muted small" style={{ margin: 0 }}>
                    {order.preparation_estimate_text ? <>Preparação: {order.preparation_estimate_text}. </> : null}
                    {order.delivery_estimate_text ? <>Entrega: {order.delivery_estimate_text}.</> : null}
                  </p>
                )}
                {shippingAddressLines(order.shipping_address).length > 0 && (
                  <div className="muted small">
                    <strong>Entrega:</strong>{" "}
                    {shippingAddressLines(order.shipping_address).join(" · ")}
                    {(order.address_correction_count ?? 0) > 0 && (
                      <> (corrigido {order.address_correction_count}×
                      {order.shipping_address_updated_at
                        ? `, última em ${formatDate(order.shipping_address_updated_at)}`
                        : ""})</>
                    )}
                  </div>
                )}
                {status === "approved" && (
                  <p className="muted small" style={{ margin: 0 }}>
                    Operação do pedido: {{
                      not_started: "aguardando preparação",
                      preparing: "preparando",
                      shipped: "enviado",
                      delivered: "entregue",
                      cancelled: "cancelada",
                    }[order.fulfillment_status]}.
                    {order.tracking_code
                      ? <> Código de rastreio: <strong>{order.tracking_code}</strong></>
                      : " O código de rastreio aparece aqui quando a Movah postar o pedido."}
                  </p>
                )}
              </div>
            )}

            <p className="muted small">
              {pending && payment.buyer_paid_reported_at
                ? `Você avisou que pagou em ${formatDate(payment.buyer_paid_reported_at)}. A solicitação não expira mais: a Movah confere o Pix na conta e confirma. Guarde o comprovante.`
                : pending && payment.pix_expires_at
                  ? `Conclua a conversa e o Pix até ${formatDate(payment.pix_expires_at)} (prazo de 48 horas). Depois de pagar, toque em “Já paguei” — aí a solicitação para de expirar e aguarda conferência.`
                  : status === "approved" && payment.confirmed_at
                    ? `Confirmado pela Movah em ${formatDate(payment.confirmed_at)}.`
                    : status === "refunded"
                      ? `Reembolsado pela Movah${payment.refunded_at ? ` em ${formatDate(payment.refunded_at)}` : ""}.${payment.refund_reason ? ` Motivo: ${payment.refund_reason}` : ""}`
                      : status === "expired"
                        ? "Expirou sem confirmação do Pix. Você pode fazer uma nova solicitação quando quiser; se já tinha pago, fale com a Movah no WhatsApp oficial com o código e o comprovante."
                        : payment.cancellation_reason
                          ? payment.cancellation_reason
                          : "Pix manual pelo WhatsApp."}
            </p>

            {pending && (
              <div className="list">
                <PixTrustBlock
                  settings={settings}
                  amountCents={payment.amount_cents}
                  currency={payment.currency}
                  expiresAt={payment.pix_expires_at}
                  snapshotNumber={payment.sales_whatsapp_number_snapshot}
                  snapshotRecipient={payment.pix_recipient_name_snapshot}
                  awaitingReview={Boolean(payment.buyer_paid_reported_at)}
                  discountCents={Math.max(payment.discount_cents ?? 0, order?.discount_cents ?? 0)}
                />
                <div className="row" style={{ flexWrap: "wrap" }}>
                  {salesActive || isValidSalesWhatsapp(payment.sales_whatsapp_number_snapshot) ? (
                    <button className="btn whatsapp-btn small" disabled={busy} onClick={() => resumeWhatsapp(payment)}>
                      Continuar no WhatsApp
                    </button>
                  ) : (
                    <div className="notice">
                      {salesInactiveReason(settings)
                        ?? "As vendas pelo WhatsApp ainda não foram ativadas pela Movah."}
                    </div>
                  )}
                  {!payment.buyer_paid_reported_at && (
                    <button className="btn small" disabled={busy} onClick={() => void reportPaid(payment)}>
                      <Icon name="checkCircle" size={18} />{busy ? "Avisando..." : "Já paguei"}
                    </button>
                  )}
                  {!payment.buyer_paid_reported_at && (
                    <button className="btn danger small" disabled={busy} onClick={() => void cancelRequest(payment)}>
                      Cancelar solicitação
                    </button>
                  )}
                  {order && editingAddressOrderId !== order.id && (
                    <button className="btn secondary small" disabled={busy} onClick={() => startAddressCorrection(order)}>
                      Corrigir endereço
                    </button>
                  )}
                </div>
                {order && editingAddressOrderId === order.id && addressDraft && (
                  <form
                    className="form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void saveAddressCorrection(order);
                    }}
                  >
                    <h3 style={{ margin: 0 }}>Corrigir endereço de entrega</h3>
                    <p className="muted small" style={{ margin: 0 }}>
                      Vale enquanto o pedido aguarda o Pix. A Movah é avisada e vê
                      a correção no Admin.
                    </p>
                    <AddressFields
                      address={addressDraft}
                      idPrefix={`purchase-address-${order.id}`}
                      onChange={setAddressDraft}
                    />
                    <div className="row" style={{ flexWrap: "wrap" }}>
                      <button className="btn small" disabled={busy}>
                        {busy ? "Salvando..." : "Salvar endereço corrigido"}
                      </button>
                      <button
                        type="button"
                        className="btn secondary small"
                        disabled={busy}
                        onClick={() => { setEditingAddressOrderId(null); setAddressDraft(null); }}
                      >
                        Voltar
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {status === "approved" && payment.program_id && (
              <button className="btn small" onClick={() => onOpenProgram(payment.program_id!)}>
                <Icon name="dumbbell" size={18} />Abrir programa
              </button>
            )}
            {status === "approved" && payment.challenge_id && (
              <button className="btn small" onClick={() => onOpenChallenge(payment.challenge_id!)}>
                <Icon name="flame" size={18} />Abrir meu desafio
              </button>
            )}
            {status === "approved" && payment.professional_id && (
              <p className="muted small" style={{ margin: 0 }}>
                Contratação confirmada. Combine a entrega com @{payment.professional_username ?? "o profissional"} pela conversa na Movah ou pelo WhatsApp de vendas.
              </p>
            )}
          </article>
        );
      })}

      {hasMorePurchases && (
        <section className="card panel">
          <p className="muted" style={{ marginTop: 0 }}>
            Mostrando suas compras mais recentes. Há compras mais antigas
            {filter !== "all" ? " — o filtro acima vale só para as que já apareceram" : ""}.
          </p>
          <button type="button" className="btn secondary" disabled={loadingMorePurchases}
            onClick={() => void loadMorePurchases()}>
            {loadingMorePurchases ? <MovahLoader small /> : "Carregar compras mais antigas"}
          </button>
        </section>
      )}

      <section className="card panel">
        <ConsumerRightsBlock settings={settings} />
      </section>
    </div>
  );
}

function conversationTitle(conversation: Conversation, meId: string) {
  if (conversation.type === "group") return conversation.title || "Grupo";
  const others = conversation.participants?.filter((profile) => profile.id !== meId) ?? [];
  return others.map((profile) => profile.display_name || `@${profile.username}`).join(", ") || "Conversa";
}

function messagePreview(conversation: Conversation, meId: string) {
  const message = conversation.last_message;
  if (!message) return "Nenhuma mensagem ainda";
  const sender = conversation.participants?.find((profile) => profile.id === message.sender_id);
  const prefix = message.sender_id === meId
    ? "Você: "
    : conversation.type === "group" && sender
      ? `${sender.display_name.split(/\s+/)[0]}: `
      : "";
  if (message.deleted_at) return `${prefix}Mensagem apagada`;
  if (message.body) return `${prefix}${message.forwarded ? "Encaminhada: " : ""}${message.body}`;
  if (message.media_type === "image") return `${prefix}Foto`;
  if (message.media_type === "video") return `${prefix}Vídeo`;
  if (message.media_type === "file") return `${prefix}Arquivo`;
  return `${prefix}Mensagem`;
}

function conversationTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 24 * 60 * 60 * 1000;
  if (date.getTime() >= startToday) {
    return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  if (date.getTime() >= startYesterday) return "Ontem";
  if (now.getTime() - date.getTime() < 7 * 24 * 60 * 60 * 1000) {
    return date.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  }
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

function dayLabel(value: string) {
  const date = new Date(value);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 24 * 60 * 60 * 1000;
  if (date.getTime() >= startToday) return "Hoje";
  if (date.getTime() >= startYesterday) return "Ontem";
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
}

function MessageTicks({ conversation, message, meId }: { conversation?: Conversation; message: MessageRow; meId: string }) {
  if (message.sender_id !== meId) return null;
  const others = conversation?.participants?.filter((profile) => profile.id !== meId) ?? [];
  const read = others.length > 0 && others.every((profile) => {
    const readAt = conversation?.participant_reads?.[profile.id];
    return readAt ? new Date(readAt).getTime() >= new Date(message.created_at).getTime() : false;
  });
  return (
    <span className={`message-ticks ${read ? "read" : ""}`} title={read ? "Lida" : "Enviada"} aria-label={read ? "Mensagem lida" : "Mensagem enviada"}>
      {read ? "✓✓" : "✓"}
    </span>
  );
}

function ChatVideo({ src, path }: { src: string; path?: string | null }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentSrc, setCurrentSrc] = useState(src);
  const [seenSrc, setSeenSrc] = useState(src);
  const [renewedFor, setRenewedFor] = useState<string | null>(null);
  if (src !== seenSrc) {
    setSeenSrc(src);
    setCurrentSrc(src);
  }
  return (
    <span className="bubble-media">
      <video
        ref={videoRef}
        src={currentSrc}
        controls
        playsInline
        preload="metadata"
        onLoadedMetadata={(event) => primeVideoFrame(event.currentTarget)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          // URL assinada venceu: renova uma vez e tenta de novo.
          if (!path || renewedFor === src) return;
          setRenewedFor(src);
          void signedUrl("message-media", path, true).then((fresh) => {
            if (fresh) setCurrentSrc(fresh);
          });
        }}
      />
      {!playing && (
        <button
          type="button"
          className="bubble-media-play"
          aria-label="Reproduzir vídeo"
          onClick={() => void videoRef.current?.play()}
        >
          <Icon name="play" size={30} />
        </button>
      )}
    </span>
  );
}

/** Arquivo da conversa: renova a URL assinada ao abrir, sem cair em link vencido. */
function ChatFile({ src, path }: { src: string; path?: string | null }) {
  return (
    <a
      className="bubble-file"
      href={src}
      target="_blank"
      rel="noreferrer"
      onClick={(event) => {
        if (!path) return;
        event.preventDefault();
        const opened = window.open("about:blank", "_blank");
        void signedUrl("message-media", path, true).then((fresh) => {
          const target = fresh || src;
          if (opened) opened.location.href = target;
          else window.open(target, "_blank", "noopener");
        });
      }}
    >
      <Icon name="paperclip" size={21} />
      <span><strong>Arquivo</strong><small>Toque para abrir</small></span>
    </a>
  );
}

interface ChatDraft {
  body: string;
  file: File | null;
  replyTo?: MessageRow | null;
}

interface PendingSend {
  conversationId: string;
  text: string;
  file: File | null;
  mediaPath: string | null;
  replyToId?: string | null;
  replyTo?: MessageRow | null;
}

function MessagesView({
  me, stories, active, initialConversationId, initialConversationNonce, onOpenProfile, onReport, onNotice, onUnreadChanged,
}: {
  me: Profile;
  stories: Story[];
  active: boolean;
  initialConversationId?: string | null;
  initialConversationNonce?: number;
  onOpenProfile: (id: string) => void;
  onReport: (type: string, id: string) => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onUnreadChanged: () => Promise<void>;
}) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  // Atualizar a página dentro de uma conversa aberta de propósito
  // continua nela: o estado do histórico dessa entrada diz isso.
  // Fora dela (outra tela, lista, link antigo), nada reabre sozinho —
  // em especial, nenhuma flag guardada na sessão manda abrir conversa.
  const restoredChatId = (() => {
    const state = window.history.state as { movahView?: string; movahChatOpen?: boolean; conversationId?: string } | null;
    return state?.movahView === "messages" && state.movahChatOpen && typeof state.conversationId === "string"
      ? state.conversationId
      : null;
  })();
  // Sem conversa guardada na sessão: conversa antiga nunca reabre
  // sozinha. Só abre a que a notificação/perfil mandou ou a que já
  // estava aberta nesta entrada do histórico (atualizar a página).
  const [selectedId, setSelectedId] = useState<string>(() =>
    initialConversationId ?? restoredChatId ?? "");
  const selectedIdRef = useRef(selectedId);
  const [mobileChatOpen, setMobileChatOpen] = useState<boolean>(() =>
    Boolean(initialConversationId || restoredChatId));
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const messagesStateRef = useRef<MessageRow[]>([]);
  useEffect(() => { messagesStateRef.current = messages; }, [messages]);
  const [messagesCursor, setMessagesCursor] = useState<string | null>(null);
  const [messagesHasMore, setMessagesHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // Rascunho por conversa: trocar de conversa não vaza nem perde texto/anexo.
  const [drafts, setDrafts] = useState<Record<string, ChatDraft>>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(`movah-drafts:${me.id}`) ?? "{}") as Record<string, string>;
      return Object.fromEntries(Object.entries(saved).map(([id, body]) => [id, { body, file: null }]));
    } catch {
      return {};
    }
  });
  const draft = selectedId ? drafts[selectedId] ?? { body: "", file: null } : { body: "", file: null };
  const body = draft.body;
  const file = draft.file;
  const setBody = useCallback((next: string) => {
    const conversationId = selectedIdRef.current;
    if (!conversationId) return;
    setDrafts((current) => {
      const updated = { ...current, [conversationId]: { body: next, file: current[conversationId]?.file ?? null, replyTo: current[conversationId]?.replyTo ?? null } };
      try {
        sessionStorage.setItem(
          `movah-drafts:${me.id}`,
          JSON.stringify(Object.fromEntries(Object.entries(updated).filter(([, d]) => d.body).map(([id, d]) => [id, d.body]))),
        );
      } catch { /* rascunho continua em memória */ }
      return updated;
    });
  }, [me.id]);
  const setFile = useCallback((next: File | null) => {
    const conversationId = selectedIdRef.current;
    if (!conversationId) return;
    setDrafts((current) => ({
      ...current,
      [conversationId]: { body: current[conversationId]?.body ?? "", file: next, replyTo: current[conversationId]?.replyTo ?? null },
    }));
  }, []);
  const pendingSendsRef = useRef(new Map<string, PendingSend>());
  const chatCacheRef = useRef(new Map<string, { messages: MessageRow[]; cursor: string | null; hasMore: boolean }>());
  const [optimizing, setOptimizing] = useState<OptimizeProgress | null>(null);
  const optimizeAbortRef = useRef<AbortController | null>(null);
  const attachmentFiles = useMemo(() => file ? [file] : [], [file]);
  const [search, setSearch] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingChat, setLoadingChat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState("");
  const [actionMessage, setActionMessage] = useState<MessageRow | null>(null);
  const [forwardMessage, setForwardMessage] = useState<MessageRow | null>(null);
  const [forwardSearch, setForwardSearch] = useState("");
  const [forwardPeople, setForwardPeople] = useState<Profile[]>([]);
  const [forwardBusy, setForwardBusy] = useState(false);
  const [highlightId, setHighlightId] = useState("");
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [showGroup, setShowGroup] = useState(false);
  const [groupTitle, setGroupTitle] = useState("");
  const [groupSearch, setGroupSearch] = useState("");
  const [groupCandidates, setGroupCandidates] = useState<Profile[]>([]);
  const [groupMembers, setGroupMembers] = useState<Profile[]>([]);
  const [showParticipants, setShowParticipants] = useState(false);
  const [addMemberSearch, setAddMemberSearch] = useState("");
  const [addMemberCandidates, setAddMemberCandidates] = useState<Profile[]>([]);
  const [groupBusy, setGroupBusy] = useState(false);
  const suppressListClickRef = useRef(0);
  // Procurar pessoa pra conversar: resultado da busca e sugestões
  // pra tela nunca ficar vazia sem explicação.
  const [peopleResults, setPeopleResults] = useState<Profile[]>([]);
  const [peopleBusy, setPeopleBusy] = useState(false);
  const [peopleSearched, setPeopleSearched] = useState("");
  const [chatSuggestions, setChatSuggestions] = useState<Profile[]>([]);
  const peopleSeqRef = useRef(0);
  const groupSeqRef = useRef(0);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  // No celular, o teclado nem sempre encolhe o 100dvh da conversa
  // fixa: sem acompanhar a área visível de verdade, o campo de
  // mensagem e os botões ficam cortados atrás do teclado.
  const [chatViewport, setChatViewport] = useState<{ height: number; offsetTop: number } | null>(null);
  useEffect(() => {
    if (!mobileChatOpen) return;
    // Conversa aberta no celular é tela cheia: o menu inferior, a
    // barra de cima e a barrinha do áudio somem de verdade (CSS),
    // senão o menu fixo aparece no vão entre o campo de mensagem
    // e o teclado quando a conversa encolhe pra área visível.
    document.body.classList.add("movah-chat-open");
    if (window.innerWidth > 760) {
      return () => document.body.classList.remove("movah-chat-open");
    }
    const viewport = window.visualViewport;
    const timers: number[] = [];
    const update = () => {
      if (viewport) {
        setChatViewport({ height: viewport.height, offsetTop: viewport.offsetTop });
        // Teclado aberto: área visível bem menor que a janela, ou
        // campo de mensagem focado (aparelho que encolhe a janela
        // junto com o teclado não mostra diferença de altura).
        const keyboardOpen = window.innerHeight - viewport.height - viewport.offsetTop > 120
          || document.activeElement === textareaRef.current;
        document.body.classList.toggle("movah-keyboard-open", keyboardOpen);
      }
      if (nearBottomRef.current) {
        window.requestAnimationFrame(() => {
          const container = messagesRef.current;
          if (container) container.scrollTop = container.scrollHeight;
        });
      }
    };
    // O teclado abre em etapas e nem todo aparelho avisa do mesmo
    // jeito: além do aviso da área visível, conferir de novo logo
    // depois do foco e em qualquer mudança de tamanho da janela,
    // pra conversa sempre caber acima do teclado.
    const updateSoon = () => {
      update();
      timers.push(window.setTimeout(update, 80));
      timers.push(window.setTimeout(update, 320));
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", updateSoon);
    document.addEventListener("focusin", updateSoon);
    document.addEventListener("focusout", updateSoon);
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", updateSoon);
      document.removeEventListener("focusin", updateSoon);
      document.removeEventListener("focusout", updateSoon);
      document.body.classList.remove("movah-chat-open", "movah-keyboard-open");
      setChatViewport(null);
    };
  }, [mobileChatOpen]);
  const mobileChatOpenRef = useRef(mobileChatOpen);
  const activeRef = useRef(active);
  useEffect(() => { activeRef.current = active; }, [active]);
  const nearBottomRef = useRef(true);
  const channelReadyRef = useRef(false);
  const forceScrollRef = useRef(true);

  useEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);
  useEffect(() => { mobileChatOpenRef.current = mobileChatOpen; }, [mobileChatOpen]);
  useEffect(() => { sessionStorage.removeItem("movah-open-conversation"); }, []);

  const conversationsInFlightRef = useRef<Promise<Conversation[]> | null>(null);
  const conversationsQueuedRef = useRef(false);
  const loadConversationsList = useCallback(async (): Promise<Conversation[]> => {
    // Recargas simultâneas (rajada de realtime) compartilham uma só;
    // se algo chegou no meio, roda mais uma no fim.
    if (conversationsInFlightRef.current) {
      conversationsQueuedRef.current = true;
      return conversationsInFlightRef.current;
    }
    const run = (async () => {
      const rows = await loadConversations(me.id, selectedIdRef.current || undefined);
      setConversations(rows);
      return rows;
    })();
    conversationsInFlightRef.current = run;
    try {
      return await run;
    } finally {
      conversationsInFlightRef.current = null;
      if (conversationsQueuedRef.current) {
        conversationsQueuedRef.current = false;
        void loadConversationsList().catch(() => undefined);
      }
    }
  }, [me.id]);

  const conversationsReloadTimerRef = useRef<number | null>(null);
  const scheduleConversationsReload = useCallback(() => {
    if (conversationsReloadTimerRef.current) window.clearTimeout(conversationsReloadTimerRef.current);
    conversationsReloadTimerRef.current = window.setTimeout(() => {
      conversationsReloadTimerRef.current = null;
      void loadConversationsList().catch(() => undefined);
    }, 300);
  }, [loadConversationsList]);

  const markRead = useCallback(async (conversationId: string) => {
    // Otimista, mas com volta: se o banco recusar, o não-lido volta
    // como estava (check azul sem leitura gravada é mentira).
    let previous: Conversation | undefined;
    setConversations((rows) => rows.map((row) => {
      if (row.id !== conversationId) return row;
      previous = row;
      return {
        ...row,
        unread_count: 0,
        participant_reads: { ...(row.participant_reads ?? {}), [me.id]: new Date().toISOString() },
      };
    }));
    const { error } = await getSupabase().rpc("mark_conversation_read", { target_conversation_id: conversationId });
    if (error) {
      if (previous) {
        const snapshot = previous;
        setConversations((rows) => rows.map((row) => (row.id === conversationId ? snapshot : row)));
      }
      void onUnreadChanged();
      return;
    }
    void onUnreadChanged();
  }, [me.id, onUnreadChanged]);

  // Conversa "vista" de verdade: aberta na tela E app na frente.
  // App em segundo plano/aba escondida não marca como lida.
  const isChatVisible = useCallback(() => (
    activeRef.current
    && (mobileChatOpenRef.current || window.innerWidth > 760)
    && document.visibilityState === "visible"
    && document.hasFocus()
  ), []);
  // Vista de verdade pra marcar lida: na frente E no fim da conversa.
  // Rolado pra cima lendo histórico, mensagem nova não nasce lida.
  const isChatSeen = useCallback(() => isChatVisible() && nearBottomRef.current, [isChatVisible]);

  // O service worker pergunta isto antes de mostrar o aviso push: se a
  // pessoa já está com esta conversa aberta na frente, o som interno já
  // tocou e o aviso do sistema só duplicaria.
  useEffect(() => {
    const w = window as unknown as { __movahViewingConversation?: () => string | null };
    w.__movahViewingConversation = () => (
      selectedIdRef.current && isChatVisible() ? selectedIdRef.current : null
    );
    return () => { delete w.__movahViewingConversation; };
  }, [isChatVisible]);

  // Mensagem chegando com a conversa aberta: marca lida com um
  // respiro curto pra juntar rajadas num envio só, sem responder.
  const markReadTimerRef = useRef<number | null>(null);
  const scheduleMarkRead = useCallback((conversationId: string) => {
    if (markReadTimerRef.current) window.clearTimeout(markReadTimerRef.current);
    markReadTimerRef.current = window.setTimeout(() => {
      markReadTimerRef.current = null;
      if (selectedIdRef.current === conversationId && isChatSeen()) {
        void markRead(conversationId);
      }
    }, 400);
  }, [isChatSeen, markRead]);

  useEffect(() => () => {
    if (markReadTimerRef.current) window.clearTimeout(markReadTimerRef.current);
  }, []);

  // Voltou pra frente com a conversa aberta: marca lida na hora.
  useEffect(() => {
    const onVisible = () => {
      const conversationId = selectedIdRef.current;
      if (conversationId && isChatSeen()) void markRead(conversationId);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [isChatSeen, markRead]);

  const loadSelectedMessages = useCallback(async (conversationId: string, markReadFlag = true) => {
    if (!conversationId) {
      setMessages([]);
      setMessagesCursor(null);
      setMessagesHasMore(false);
      return;
    }
    // Cache da conversa aberta antes: aparece na hora, depois atualiza.
    // Sem cache, limpa as bolhas da conversa anterior e mostra o
    // carregando — nunca a conversa errada na tela.
    const cached = chatCacheRef.current.get(conversationId);
    if (cached) {
      setMessages(cached.messages);
      setMessagesCursor(cached.cursor);
      setMessagesHasMore(cached.hasMore);
    } else {
      setMessages([]);
      setMessagesCursor(null);
      setMessagesHasMore(false);
    }
    const page = await loadMessagesPage(conversationId);
    if (selectedIdRef.current !== conversationId) return;
    setMessages((current) => {
      const pending = current.filter((message) => (message.pending || message.failed) && message.conversation_id === conversationId);
      const known = new Set(page.items.map((message) => message.id));
      const knownClient = new Set(page.items.map((message) => message.client_id).filter(Boolean));
      const older = (cached?.messages ?? []).filter(
        (message) => !known.has(message.id) && !message.pending && !message.failed
          && page.items[0] && message.created_at < page.items[0].created_at,
      );
      const cachedPending = (cached?.messages ?? []).filter(
        (message) => (message.pending || message.failed) && message.conversation_id === conversationId,
      );
      const allPending = [...cachedPending, ...pending.filter(
        (message) => !cachedPending.some((cachedMessage) => cachedMessage.client_id === message.client_id),
      )];
      const merged = [...older, ...page.items, ...allPending.filter((message) => !knownClient.has(message.client_id ?? ""))];
      chatCacheRef.current.set(conversationId, {
        messages: merged,
        cursor: cached && older.length ? cached.cursor : page.nextCursor,
        hasMore: cached && older.length ? cached.hasMore : page.hasMore,
      });
      return merged;
    });
    // Cursor/hasMore da conversa certa: se o cache tinha histórico
    // mais antigo que a página, vale o cursor do cache; senão, o
    // da página que acabou de chegar.
    const olderCount = (cached?.messages ?? []).filter(
      (message) => !page.items.some((item) => item.id === message.id)
        && !message.pending && !message.failed
        && page.items[0] && message.created_at < page.items[0].created_at,
    ).length;
    setMessagesCursor(cached && olderCount ? cached.cursor : page.nextCursor);
    setMessagesHasMore(cached && olderCount ? cached.hasMore : page.hasMore);
    if (markReadFlag) {
      // Reconferir depois da carga: só marca lida se a conversa
      // continua aberta, na frente e no fim dela. Mensagem que
      // chegou durante a carga (depois da foto da página) não é
      // marcada sem a pessoa ver.
      const pageLastAt = page.items[page.items.length - 1]?.created_at ?? "";
      const arrivedDuringLoad = messagesStateRef.current.some((message) =>
        message.conversation_id === conversationId
        && message.sender_id !== me.id
        && !message.pending && !message.failed
        && pageLastAt && message.created_at > pageLastAt
        && !page.items.some((item) => item.id === message.id));
      if (selectedIdRef.current === conversationId && isChatSeen() && !arrivedDuringLoad) {
        await markRead(conversationId);
      }
    }
  }, [markRead, isChatSeen, me.id]);

  const loadOlderMessages = useCallback(async () => {
    const conversationId = selectedIdRef.current;
    if (!conversationId || loadingOlder || !messagesHasMore) return;
    const container = messagesRef.current;
    const previousHeight = container?.scrollHeight ?? 0;
    const previousTop = container?.scrollTop ?? 0;
    setLoadingOlder(true);
    try {
      const page = await loadMessagesPage(conversationId, messagesCursor);
      if (selectedIdRef.current !== conversationId) return;
      setMessages((current) => {
        const known = new Set(current.map((message) => message.id));
        const merged = [...page.items.filter((message) => !known.has(message.id)), ...current];
        chatCacheRef.current.set(conversationId, { messages: merged, cursor: page.nextCursor, hasMore: page.hasMore });
        return merged;
      });
      setMessagesCursor(page.nextCursor);
      setMessagesHasMore(page.hasMore);
      requestAnimationFrame(() => {
        const element = messagesRef.current;
        if (element) element.scrollTop = previousTop + (element.scrollHeight - previousHeight);
      });
    } catch (err) {
      setLocalError(errorMessage(err));
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder, messagesCursor, messagesHasMore]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      setLoadingList(true);
      try {
        const rows = await loadConversationsList();
        const requested = selectedIdRef.current;
        const requestedValid = Boolean(requested && rows.some((row) => row.id === requested));
        if (requested && !requestedValid && !cancelled) {
          // Conversa do link/notificação não existe mais pra esta
          // conta: avisa e cai na primeira válida, sem travar.
          setLocalError("Essa conversa não está mais disponível para a sua conta.");
          setMobileChatOpen(false);
          mobileChatOpenRef.current = false;
        }
        // No computador a primeira conversa abre ao lado da lista,
        // mas auto-seleção não marca como lida: só marca quando a
        // pessoa abre de propósito (clique/notificação) ou rola até
        // o fim vendo a conversa.
        const initial = requestedValid ? requested : rows[0]?.id || "";
        if (initial && !cancelled) {
          selectedIdRef.current = initial;
          setSelectedId(initial);
          setLoadingChat(true);
          const explicitOpen = requestedValid && mobileChatOpenRef.current;
          const shouldMarkRead = explicitOpen
            && document.visibilityState === "visible" && document.hasFocus();
          await loadSelectedMessages(initial, shouldMarkRead);
        } else if (!cancelled) {
          selectedIdRef.current = "";
          setSelectedId("");
        }
      } catch (err) {
        if (!cancelled) setLocalError(errorMessage(err));
      } finally {
        if (!cancelled) {
          setLoadingList(false);
          setLoadingChat(false);
        }
      }
    }
    void init();
    return () => { cancelled = true; };
  }, [loadConversationsList, loadSelectedMessages]);


  useEffect(() => {
    const supabase = getSupabase();
    const channel = supabase
      .channel(`movah-messages-${me.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, (payload) => {
        const row = (payload.new ?? payload.old) as Partial<MessageRow> & { conversation_id?: string };
        scheduleConversationsReload();
        // DELETE pode vir só com o id (sem conversation_id): some da
        // tela e do cache do mesmo jeito.
        if (payload.eventType === "DELETE" && row.id) {
          setMessages((current) => current.filter((message) => message.id !== row.id));
          for (const [conversationId, cached] of chatCacheRef.current) {
            chatCacheRef.current.set(conversationId, {
              ...cached,
              messages: cached.messages.filter((message) => message.id !== row.id),
            });
          }
          return;
        }
        if (!row.conversation_id || row.conversation_id !== selectedIdRef.current) return;
        if (payload.eventType === "UPDATE" && row.id) {
          // Apagada pra todos (ou outra edição): atualiza a bolha e
          // qualquer citação dela, sem recarregar a conversa.
          const updated = row as MessageRow;
          setMessages((current) => current.map((message) => {
            if (message.id === updated.id) {
              return {
                ...message,
                ...updated,
                sender: message.sender,
                media_url: updated.deleted_at ? null : message.media_url,
                reply_to: message.reply_to,
              };
            }
            if (message.reply_to?.id === updated.id) {
              return { ...message, reply_to: { ...message.reply_to, ...updated, sender: message.reply_to.sender } };
            }
            return message;
          }));
          return;
        }
        if (payload.eventType === "INSERT" && row.id && row.sender_id && row.created_at) {
          const incoming = row as MessageRow;
          void (async () => {
            let replyTo: MessageRow | null = null;
            if (incoming.reply_to_id) {
              const { data: replyData } = await getSupabase()
                .from("messages").select("*").eq("id", incoming.reply_to_id).maybeSingle();
              replyTo = (replyData as MessageRow | null) ?? null;
            }
            const [senders, mediaUrl] = await Promise.all([
              getProfiles([incoming.sender_id, ...(replyTo ? [replyTo.sender_id] : [])]),
              incoming.media_path ? signedUrl("message-media", incoming.media_path) : Promise.resolve(null),
            ]);
            if (replyTo) replyTo = { ...replyTo, sender: senders.get(replyTo.sender_id) };
            if (selectedIdRef.current !== incoming.conversation_id) return;
            setMessages((current) => {
              if (current.some((message) => message.id === incoming.id)) return current;
              const withoutPending = incoming.client_id
                ? current.filter((message) => message.client_id !== incoming.client_id)
                : current;
              const next = [...withoutPending, {
                ...incoming,
                sender: senders.get(incoming.sender_id),
                media_url: mediaUrl,
                reply_to: replyTo,
              }].sort((a, b) => a.created_at.localeCompare(b.created_at));
              const cached = chatCacheRef.current.get(incoming.conversation_id);
              if (cached) chatCacheRef.current.set(incoming.conversation_id, { ...cached, messages: next });
              return next;
            });
            // Conversa aberta e app na frente: já nasce lida pro
            // outro lado, sem precisar responder.
            if (isChatSeen() && incoming.sender_id !== me.id) scheduleMarkRead(incoming.conversation_id);
          })();
        }
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "conversation_participants" }, (payload) => {
        // Leitura do outro lado em tempo real: aplica direto na
        // conversa, os dois checks ficam azuis sem sair e voltar.
        const row = payload.new as { conversation_id?: string; user_id?: string; last_read_at?: string | null };
        const { conversation_id: conversationId, user_id: userId, last_read_at: lastReadAt } = row;
        if (!conversationId || !userId || !lastReadAt) {
          scheduleConversationsReload();
          return;
        }
        setConversations((rows) => rows.map((conversation) => {
          if (conversation.id !== conversationId) return conversation;
          const current = conversation.participant_reads?.[userId];
          if (current && new Date(current).getTime() >= new Date(lastReadAt).getTime()) return conversation;
          return {
            ...conversation,
            unread_count: userId === me.id ? 0 : conversation.unread_count,
            participant_reads: { ...(conversation.participant_reads ?? {}), [userId]: lastReadAt },
          };
        }));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "conversation_participants" }, () => {
        scheduleConversationsReload();
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "conversation_participants" }, () => {
        scheduleConversationsReload();
      })
      .subscribe((status) => {
        // Reconectou: lista e conversa aberta ressincronizam (sem
        // marcar lida só por reconectar).
        if (status === "SUBSCRIBED" && channelReadyRef.current) {
          scheduleConversationsReload();
          const conversationId = selectedIdRef.current;
          if (conversationId) void loadSelectedMessages(conversationId, false).catch(() => undefined);
        }
        if (status === "SUBSCRIBED") channelReadyRef.current = true;
      });
    const resync = () => {
      if (document.visibilityState !== "visible") return;
      scheduleConversationsReload();
      const conversationId = selectedIdRef.current;
      if (conversationId && activeRef.current) {
        void loadSelectedMessages(conversationId, false).catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", resync);
    window.addEventListener("online", resync);
    return () => {
      document.removeEventListener("visibilitychange", resync);
      window.removeEventListener("online", resync);
      void supabase.removeChannel(channel);
    };
  }, [loadConversationsList, scheduleConversationsReload, loadSelectedMessages, isChatSeen, scheduleMarkRead, me.id]);

  useEffect(() => {
    const container = messagesRef.current;
    if (!container) return;
    if (forceScrollRef.current || nearBottomRef.current) {
      container.scrollTop = container.scrollHeight;
      forceScrollRef.current = false;
      // eslint-disable-next-line react-hooks/immutability -- ref de posição de rolagem, fora do render
      nearBottomRef.current = true;
    }
  }, [messages, selectedId, mobileChatOpen]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 132)}px`;
  }, [body]);

  const selected = conversations.find((conversation) => conversation.id === selectedId);
  const otherParticipants = selected?.participants?.filter((profile) => profile.id !== me.id) ?? [];
  const title = selected ? conversationTitle(selected, me.id) : "Selecione uma conversa";
  const directOther = selected?.type === "direct" ? otherParticipants[0] : undefined;
  const directBlocked = Boolean(directOther?.blocked_between);
  const subtitle = selected?.type === "group"
    ? `${selected.participants?.length ?? 0} participantes`
    : directOther
      ? directBlocked
        ? "Bloqueio entre vocês"
        : directOther.is_suspended
          ? "Conta suspensa"
          : `@${directOther.username}`
      : "";
  const filteredConversations = conversations.filter((conversation) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return conversationTitle(conversation, me.id).toLowerCase().includes(term)
      || (conversation.participants ?? []).some((profile) => profile.username.toLowerCase().includes(term.replace(/^@/, "")))
      || messagePreview(conversation, me.id).toLowerCase().includes(term);
  });
  // "Pra conversar" só existe com pessoa de verdade: quem já tem
  // conversa aberta sai da lista, e se não sobrar ninguém a seção
  // some inteira (nada de título solto sem conteúdo).
  const visibleSuggestions = chatSuggestions.filter((profile) => !conversations.some((conversation) =>
    conversation.type === "direct"
    && (conversation.participants ?? []).some((participant) => participant.id === profile.id)));

  async function selectConversation(id: string) {
    // Guarda a conversa atual (inclusive pendente/falha) no cache
    // antes de trocar: voltar pra ela não perde nada.
    const previousId = selectedIdRef.current;
    if (previousId && previousId !== id && messagesStateRef.current.length) {
      chatCacheRef.current.set(previousId, {
        messages: messagesStateRef.current,
        cursor: messagesCursor,
        hasMore: messagesHasMore,
      });
    }
    selectedIdRef.current = id;
    setSelectedId(id);
    setMobileChatOpen(true);
    mobileChatOpenRef.current = true;
    // No celular, abrir a conversa entra no histórico: o botão voltar
    // do Android fecha a conversa e volta para a lista, sem sair do app.
    if (window.innerWidth <= 900 && !(window.history.state as { movahChatOpen?: boolean } | null)?.movahChatOpen) {
      window.history.pushState(
        { movahView: "messages", movahChatOpen: true, conversationId: id },
        "",
        urlWithoutDestinationParams("#/mensagens"),
      );
    }
    forceScrollRef.current = true;
    // eslint-disable-next-line react-hooks/immutability -- ref de posição de rolagem, fora do render
    nearBottomRef.current = true;
    setLoadingChat(true);
    setLocalError("");
    try {
      // Abrir de propósito, com o app na frente: marca lida. Em
      // segundo plano, não.
      await loadSelectedMessages(id, true);
      await loadConversationsList();
    } catch (err) {
      setLocalError(errorMessage(err));
    } finally {
      setLoadingChat(false);
    }
  }

  // Notificação/perfil mandou abrir uma conversa com a tela já
  // montada: abre sem remontar (pendente de outra conversa não some).
  const handledInitialNonceRef = useRef(0);
  useEffect(() => {
    if (!initialConversationId || !initialConversationNonce) return;
    if (handledInitialNonceRef.current === initialConversationNonce) return;
    handledInitialNonceRef.current = initialConversationNonce;
    if (selectedIdRef.current === initialConversationId && mobileChatOpenRef.current) return;
    void (async () => {
      const rows = await loadConversationsList().catch(() => [] as Conversation[]);
      if (rows.length && !rows.some((row) => row.id === initialConversationId)) {
        setLocalError("Essa conversa não está mais disponível para a sua conta.");
        const first = rows[0];
        if (first) await selectConversation(first.id);
        return;
      }
      await selectConversation(initialConversationId);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialConversationId, initialConversationNonce]);

  // Digitar na busca procura pessoa de verdade (nome ou @usuário),
  // não só conversa que já existe. Sem digitar, mostra sugestões.
  useEffect(() => {
    const term = search.trim();
    const seq = ++peopleSeqRef.current;
    if (!term) return;
    const timer = window.setTimeout(() => {
      setPeopleBusy(true);
      searchProfiles(term, me.id)
        .then((rows) => {
          if (peopleSeqRef.current !== seq) return;
          setPeopleResults(rows.filter((profile) => profile.id !== me.id));
          setPeopleSearched(term);
        })
        .catch((err) => {
          if (peopleSeqRef.current !== seq) return;
          setPeopleResults([]);
          setPeopleSearched(term);
          setLocalError(errorMessage(err));
        })
        .finally(() => {
          if (peopleSeqRef.current === seq) setPeopleBusy(false);
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, me.id]);

  useEffect(() => {
    let cancelled = false;
    loadChatSuggestions(me.id)
      .then((rows) => { if (!cancelled) setChatSuggestions(rows); })
      .catch(() => { if (!cancelled) setChatSuggestions([]); });
    return () => { cancelled = true; };
  }, [me.id]);

  async function startDirectConversation(profile: Profile) {
    try {
      const { data, error } = await getSupabase().rpc("get_or_create_direct_conversation", {
        other_user_id: profile.id,
      });
      if (error) throw error;
      setSearch("");
      selectedIdRef.current = String(data);
      await loadConversationsList();
      await selectConversation(String(data));
    } catch (err) {
      setLocalError(errorMessage(err));
    }
  }

  function closeMobileChat() {
    if ((window.history.state as { movahChatOpen?: boolean } | null)?.movahChatOpen) {
      window.history.back();
      return;
    }
    setMobileChatOpen(false);
    mobileChatOpenRef.current = false;
    void loadConversationsList().catch(() => undefined);
  }

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const state = event.state as { movahView?: string; movahChatOpen?: boolean; conversationId?: string } | null;
      if (state?.movahView === "messages" && state.movahChatOpen && state.conversationId) {
        selectedIdRef.current = state.conversationId;
        setSelectedId(state.conversationId);
        setMobileChatOpen(true);
        mobileChatOpenRef.current = true;
        setLoadingChat(true);
        void loadSelectedMessages(state.conversationId, true)
          .catch(() => undefined)
          .finally(() => setLoadingChat(false));
      } else if (mobileChatOpenRef.current) {
        setMobileChatOpen(false);
        mobileChatOpenRef.current = false;
        void loadConversationsList().catch(() => undefined);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [loadConversationsList, loadSelectedMessages]);

  async function deliverMessage(clientId: string, payload: PendingSend): Promise<void> {
    const supabase = getSupabase();
    const results: OptimizeResult[] = [];
    let attachment = payload.file;
    if (payload.file && !payload.mediaPath) {
      const controller = new AbortController();
      optimizeAbortRef.current = controller;
      const result = await optimizeMediaForUpload(payload.file, {
        signal: controller.signal,
        onProgress: setOptimizing,
        maxBytes: 100 * 1024 * 1024,
      });
      setOptimizing(null);
      results.push(result);
      attachment = result.file;
      payload.mediaPath = `${payload.conversationId}/${me.id}/${safeFileName(attachment.name)}`;
      const { error: uploadError } = await uploadMediaWithVariants("message-media", payload.mediaPath, attachment);
      if (uploadError) {
        payload.mediaPath = null;
        throw uploadError;
      }
    }
    const mediaType = attachment
      ? attachment.type.startsWith("image/")
        ? "image"
        : attachment.type.startsWith("video/")
          ? "video"
          : "file"
      : payload.mediaPath
        ? "file"
        : null;
    const { data, error } = await supabase.from("messages").insert({
      conversation_id: payload.conversationId,
      sender_id: me.id,
      body: payload.text || null,
      media_path: payload.mediaPath,
      media_type: mediaType,
      client_id: clientId,
      reply_to_id: payload.replyToId ?? null,
    }).select("*").single();
    let row = data as MessageRow | null;
    if (error) {
      // Já entrou numa tentativa anterior (rede caiu depois do envio):
      // busca a mensagem existente em vez de duplicar.
      const duplicate = /duplicate|unique/i.test(error.message);
      if (!duplicate) throw error;
      const { data: existing } = await supabase
        .from("messages")
        .select("*")
        .eq("conversation_id", payload.conversationId)
        .eq("sender_id", me.id)
        .eq("client_id", clientId)
        .maybeSingle();
      if (!existing) throw error;
      row = existing as MessageRow;
      if (payload.mediaPath && row.media_path !== payload.mediaPath) {
        await supabase.storage.from("message-media").remove(withVariantPaths([payload.mediaPath]));
      }
    }
    if (!row) throw new Error("Não foi possível enviar agora. Tente de novo.");
    const mediaUrl = row.media_path ? await signedUrl("message-media", row.media_path) : null;
    pendingSendsRef.current.delete(clientId);
    const delivered = { ...row, sender: me, media_url: mediaUrl, reply_to: payload.replyTo ?? null };
    if (selectedIdRef.current === payload.conversationId) {
      setMessages((current) => {
        const withoutPending = current.filter((message) => message.client_id !== clientId && message.id !== row!.id);
        return [...withoutPending, delivered]
          .sort((a, b) => a.created_at.localeCompare(b.created_at));
      });
    }
    const cached = chatCacheRef.current.get(payload.conversationId);
    if (cached) {
      chatCacheRef.current.set(payload.conversationId, {
        ...cached,
        messages: [...cached.messages.filter(
          (message) => message.client_id !== clientId && message.id !== row!.id,
        ), delivered].sort((a, b) => a.created_at.localeCompare(b.created_at)),
      });
    }
    const optimizationNotice = withOptimizationNotice("", results).trim();
    if (optimizationNotice) onNotice(optimizationNotice);
    void loadConversationsList().catch(() => undefined);
  }

  const sendingRef = useRef(new Set<string>());
  async function attemptSend(clientId: string) {
    const payload = pendingSendsRef.current.get(clientId);
    if (!payload || sendingRef.current.has(clientId)) return;
    sendingRef.current.add(clientId);
    const markPending = (pending: boolean, failed: boolean) => {
      setMessages((current) => current.map((message) =>
        message.client_id === clientId ? { ...message, pending, failed } : message));
      const cached = chatCacheRef.current.get(payload.conversationId);
      if (cached) {
        chatCacheRef.current.set(payload.conversationId, {
          ...cached,
          messages: cached.messages.map((message) =>
            message.client_id === clientId ? { ...message, pending, failed } : message),
        });
      }
    };
    markPending(true, false);
    try {
      await deliverMessage(clientId, payload);
    } catch (err) {
      // Não perde a mensagem: fica na conversa marcada para reenviar,
      // mesmo se a pessoa trocou de conversa/tela no meio.
      markPending(false, true);
      setLocalError(
        typeof navigator !== "undefined" && !navigator.onLine
          ? "Sem internet: sua mensagem ficou guardada aqui e será enviada quando a conexão voltar."
          : errorMessage(err),
      );
    } finally {
      sendingRef.current.delete(clientId);
      setOptimizing(null);
    }
  }

  // Voltou a rede: reenvia sozinho o que ficou pendente.
  useEffect(() => {
    const retryPending = () => {
      for (const clientId of [...pendingSendsRef.current.keys()]) {
        void attemptSend(clientId);
      }
    };
    window.addEventListener("online", retryPending);
    return () => window.removeEventListener("online", retryPending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lastSubmitRef = useRef<{ signature: string; at: number }>({ signature: "", at: 0 });
  const draftEditedAtRef = useRef(0);
  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    if (!selectedId || (!body.trim() && !file)) return;
    const conversationId = selectedId;
    const text = body.trim();
    const selectedFile = file;
    // Toque duplo/Enter repetido não manda duas vezes a mesma coisa.
    const signature = `${conversationId}|${text}|${selectedFile ? `${selectedFile.name}:${selectedFile.size}:${selectedFile.lastModified}` : ""}`;
    const now = Date.now();
    // Só é toque duplo se nada foi digitado/anexado de novo depois
    // do envio anterior: repetir "ok" de propósito, re-digitando,
    // envia de verdade em vez de sumir em silêncio.
    if (lastSubmitRef.current.signature === signature
      && now - lastSubmitRef.current.at < 900
      && draftEditedAtRef.current <= lastSubmitRef.current.at) return;
    lastSubmitRef.current = { signature, at: now };
    const clientId = crypto.randomUUID();
    const replyTo = draft.replyTo ?? null;
    pendingSendsRef.current.set(clientId, {
      conversationId,
      text,
      file: selectedFile,
      mediaPath: null,
      replyToId: replyTo?.id ?? null,
      replyTo,
    });
    // Aparece na hora (otimista) e o rascunho desta conversa limpa.
    forceScrollRef.current = true;
    // eslint-disable-next-line react-hooks/immutability -- ref de posição de rolagem, fora do render
    nearBottomRef.current = true;
    setMessages((current) => [...current, {
      id: `temp-${clientId}`,
      conversation_id: conversationId,
      sender_id: me.id,
      body: text || null,
      media_path: null,
      media_type: selectedFile
        ? selectedFile.type.startsWith("image/")
          ? "image"
          : selectedFile.type.startsWith("video/")
            ? "video"
            : "file"
        : null,
      media_url: selectedFile && (selectedFile.type.startsWith("image/") || selectedFile.type.startsWith("video/"))
        ? URL.createObjectURL(selectedFile)
        : null,
      created_at: new Date().toISOString(),
      sender: me,
      client_id: clientId,
      pending: true,
      reply_to_id: replyTo?.id ?? null,
      reply_to: replyTo,
    }]);
    setBody("");
    setFile(null);
    setDrafts((current) => ({
      ...current,
      [conversationId]: { body: "", file: null, replyTo: null },
    }));
    setLocalError("");
    textareaRef.current?.focus();
    await attemptSend(clientId);
  }

  /** Descarta a mensagem que falhou: sai da tela, do cache e do reenvio. */
  function discardFailedMessage(message: MessageRow) {
    const clientId = message.client_id;
    if (!clientId) return;
    const payload = pendingSendsRef.current.get(clientId);
    pendingSendsRef.current.delete(clientId);
    if (payload?.mediaPath) {
      void getSupabase().storage.from("message-media").remove(withVariantPaths([payload.mediaPath])).catch(() => undefined);
    }
    if (message.media_url?.startsWith("blob:")) URL.revokeObjectURL(message.media_url);
    setMessages((current) => current.filter((row) => row.client_id !== clientId));
    const cached = chatCacheRef.current.get(message.conversation_id);
    if (cached) {
      chatCacheRef.current.set(message.conversation_id, {
        ...cached,
        messages: cached.messages.filter((row) => row.client_id !== clientId),
      });
    }
    onNotice("Mensagem descartada.");
  }

  function startReply(message: MessageRow) {
    if (message.deleted_at || message.pending || message.failed) return;
    const conversationId = selectedIdRef.current;
    if (!conversationId) return;
    setDrafts((current) => ({
      ...current,
      [conversationId]: {
        body: current[conversationId]?.body ?? "",
        file: current[conversationId]?.file ?? null,
        replyTo: message,
      },
    }));
    setActionMessage(null);
    window.setTimeout(() => textareaRef.current?.focus(), 60);
  }

  function cancelReply() {
    const conversationId = selectedIdRef.current;
    if (!conversationId) return;
    setDrafts((current) => ({
      ...current,
      [conversationId]: {
        body: current[conversationId]?.body ?? "",
        file: current[conversationId]?.file ?? null,
        replyTo: null,
      },
    }));
  }

  function jumpToMessage(messageId: string) {
    const element = document.getElementById(`movah-msg-${messageId}`);
    if (!element) {
      setLocalError("A mensagem original está mais acima. Role a conversa pra cima pra carregar o histórico.");
      void loadOlderMessages();
      return;
    }
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(messageId);
    window.setTimeout(() => setHighlightId((current) => (current === messageId ? "" : current)), 1800);
  }

  async function deleteMessageForEveryone(message: MessageRow) {
    if (!window.confirm("Apagar esta mensagem pra todos? Ela vira “Mensagem apagada” pra você e pra quem recebeu, e a mídia some.")) return;
    setActionMessage(null);
    const supabase = getSupabase();
    const { data, error } = await supabase.rpc("delete_message_for_everyone", { target_message_id: message.id });
    if (error) {
      setLocalError(errorMessage(error, "Não foi possível apagar a mensagem pra todos agora. Tente de novo."));
      return;
    }
    const mediaToRemove = typeof data === "string" && data ? data : null;
    if (mediaToRemove) {
      const { error: storageError } = await supabase.storage.from("message-media").remove(withVariantPaths([mediaToRemove]));
      if (storageError) setLocalError("Mensagem apagada. Ela não aparece mais na conversa.");
    }
    const deletedAt = new Date().toISOString();
    setMessages((current) => current.map((row) => {
      if (row.id === message.id) {
        return { ...row, body: null, media_path: null, media_type: null, media_url: null, deleted_at: deletedAt, deleted_by: me.id };
      }
      if (row.reply_to?.id === message.id) {
        return { ...row, reply_to: { ...row.reply_to, body: null, media_path: null, media_type: null, deleted_at: deletedAt } };
      }
      return row;
    }));
    if (draft.replyTo?.id === message.id) cancelReply();
    await loadConversationsList().catch(() => undefined);
    onNotice("Mensagem apagada pra todos.");
  }

  async function deleteMessageForMe(message: MessageRow) {
    if (!window.confirm("Apagar esta mensagem só pra você? Ela continua visível pra quem mandou e pros outros participantes.")) return;
    setActionMessage(null);
    const { error } = await getSupabase()
      .from("message_deletions")
      .insert({ message_id: message.id, user_id: me.id });
    if (error && !/duplicate|unique/i.test(error.message)) {
      setLocalError(errorMessage(error, "Não foi possível apagar a mensagem só pra você agora. Tente de novo."));
      return;
    }
    setMessages((current) => current.filter((row) => row.id !== message.id));
    if (draft.replyTo?.id === message.id) cancelReply();
    await loadConversationsList().catch(() => undefined);
    onNotice("Mensagem apagada só pra você.");
  }

  async function clearConversation(conversation: Conversation) {
    const isGroup = conversation.type === "group";
    if (!window.confirm(
      isGroup
        ? "Apagar esta conversa pra você? O histórico some da sua tela e não volta; o grupo continua pros outros. Se chegar mensagem nova, a conversa reaparece só com o novo."
        : "Apagar esta conversa pra você? Ela some da sua lista e o histórico não volta pra você; a outra pessoa mantém a dela. Se chegar mensagem nova, a conversa reaparece só com o novo.",
    )) return;
    const { error } = await getSupabase().rpc("clear_conversation_for_me", {
      target_conversation_id: conversation.id,
    });
    if (error) {
      setLocalError(errorMessage(error, "Não foi possível apagar a conversa agora. Tente de novo."));
      return;
    }
    chatCacheRef.current.delete(conversation.id);
    setConversations((rows) => rows.filter((row) => row.id !== conversation.id));
    if (selectedIdRef.current === conversation.id) {
      selectedIdRef.current = "";
      setSelectedId("");
      setMessages([]);
      setMobileChatOpen(false);
      mobileChatOpenRef.current = false;
    }
    void onUnreadChanged();
    await loadConversationsList().catch(() => undefined);
    onNotice("Conversa apagada pra você.");
  }

  // Encaminhar: copia texto e mídia pra conversa escolhida. A mídia é
  // copiada pra pasta da nova conversa (nunca referencia arquivo de
  // conversa privada alheia) e ganha o selo "Encaminhada".
  async function forwardToConversation(message: MessageRow, targetConversationId: string) {
    if (forwardBusy) return;
    setForwardBusy(true);
    const supabase = getSupabase();
    let copiedPath: string | null = null;
    try {
      if (message.media_path) {
        const fileName = message.media_path.split("/").pop() || "arquivo";
        copiedPath = `${targetConversationId}/${me.id}/${crypto.randomUUID()}-${fileName}`;
        const { error: copyError } = await supabase.storage
          .from("message-media")
          .copy(message.media_path, copiedPath);
        if (copyError) throw copyError;
      }
      const { error } = await supabase.from("messages").insert({
        conversation_id: targetConversationId,
        sender_id: me.id,
        body: message.body,
        media_path: copiedPath,
        media_type: message.media_type,
        forwarded: true,
        client_id: crypto.randomUUID(),
      });
      if (error) throw error;
      setForwardMessage(null);
      setForwardSearch("");
      setForwardPeople([]);
      await loadConversationsList().catch(() => undefined);
      onNotice("Mensagem encaminhada.");
    } catch (err) {
      if (copiedPath) await supabase.storage.from("message-media").remove(withVariantPaths([copiedPath])).catch(() => undefined);
      setLocalError(errorMessage(err));
    } finally {
      setForwardBusy(false);
    }
  }

  async function forwardToProfile(message: MessageRow, profile: Profile) {
    try {
      const { data, error } = await getSupabase().rpc("get_or_create_direct_conversation", {
        other_user_id: profile.id,
      });
      if (error) throw error;
      await forwardToConversation(message, String(data));
    } catch (err) {
      setLocalError(errorMessage(err));
    }
  }

  // Busca de pessoas pra encaminhar (mesma busca das mensagens).
  useEffect(() => {
    if (!forwardMessage) return;
    const term = forwardSearch.trim();
    if (!term) return;
    const timer = window.setTimeout(() => {
      searchProfiles(term, me.id)
        .then((rows) => setForwardPeople(rows.filter((profile) => profile.id !== me.id)))
        .catch((err) => setLocalError(errorMessage(err)));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [forwardMessage, forwardSearch, me.id]);

  // Segurar abre as ações; arrastar pra direita responde citando.
  function bubblePointerHandlers(message: MessageRow) {
    return {
      onPointerDown: (event: ReactPointerEvent) => {
        if ((event.target as HTMLElement).closest("button, a, video, textarea, input")) return;
        touchStartRef.current = { x: event.clientX, y: event.clientY };
        if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = window.setTimeout(() => {
          longPressTimerRef.current = null;
          if (!message.pending && !message.failed) setActionMessage(message);
        }, 480);
      },
      onPointerMove: (event: ReactPointerEvent) => {
        const start = touchStartRef.current;
        if (!start) return;
        if (Math.abs(event.clientX - start.x) > 14 || Math.abs(event.clientY - start.y) > 14) {
          if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
      },
      onPointerUp: (event: ReactPointerEvent) => {
        if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
        const start = touchStartRef.current;
        touchStartRef.current = null;
        if (!start) return;
        if (event.clientX - start.x > 64 && Math.abs(event.clientY - start.y) < 42) {
          startReply(message);
        }
      },
      onPointerCancel: () => {
        if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
        touchStartRef.current = null;
      },
      onContextMenu: (event: ReactMouseEvent) => {
        if ((event.target as HTMLElement).closest("button, a, video, textarea, input")) return;
        event.preventDefault();
        if (!message.pending && !message.failed) setActionMessage(message);
      },
    };
  }

  function quotePreview(message: MessageRow) {
    if (message.deleted_at) return "Mensagem apagada";
    if (message.body) return message.body;
    if (message.media_type === "image") return "Foto";
    if (message.media_type === "video") return "Vídeo";
    if (message.media_type === "file") return "Arquivo";
    return "Mensagem";
  }

  async function searchGroupCandidates(term = groupSearch) {
    const seq = ++groupSeqRef.current;
    try {
      const rows = await searchProfiles(term, me.id);
      if (groupSeqRef.current !== seq) return;
      setGroupCandidates(rows.filter((profile) => profile.id !== me.id && !groupMembers.some((member) => member.id === profile.id)));
    } catch (err) {
      if (groupSeqRef.current === seq) setLocalError(errorMessage(err));
    }
  }

  // No grupo também busca enquanto digita; abrindo sem digitar,
  // já mostra gente pra adicionar.
  useEffect(() => {
    if (!showGroup) return;
    const timer = window.setTimeout(() => { void searchGroupCandidates(groupSearch); }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showGroup, groupSearch, groupMembers.length]);

  async function createGroup(event: FormEvent) {
    event.preventDefault();
    if (!groupTitle.trim() || groupMembers.length === 0) {
      setLocalError("Dê um nome ao grupo e adicione pelo menos uma pessoa.");
      return;
    }
    setBusy(true);
    const supabase = getSupabase();
    try {
      // Criar grupo é uma função do banco que já coloca todo mundo
      // dentro de uma vez (inserir a conversa e depois os participantes
      // pela tela esbarrava na regra de leitura: quem cria ainda não é
      // participante e o banco escondia a conversa dele mesmo).
      const { data: conversationId, error } = await supabase.rpc("create_group_conversation", {
        p_title: groupTitle.trim(),
        p_member_ids: groupMembers.map((member) => member.id),
      });
      if (error) throw error;
      setShowGroup(false);
      setGroupTitle("");
      setGroupSearch("");
      setGroupCandidates([]);
      setGroupMembers([]);
      await loadConversationsList();
      await selectConversation(conversationId as string);
      onNotice("Grupo criado.");
    } catch (err) {
      setLocalError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function leaveConversation() {
    if (!selected || !window.confirm(selected.type === "group" ? "Sair deste grupo?" : "Sair desta conversa?")) return;
    // Grupo sai pela função do banco: se quem sai é o dono, a posse
    // passa pra pessoa mais antiga que ficou (grupo não fica órfão).
    const { error } = selected.type === "group"
      ? await getSupabase().rpc("leave_group_conversation", { p_conversation_id: selected.id })
      : await getSupabase().from("conversation_participants")
          .delete().eq("conversation_id", selected.id).eq("user_id", me.id);
    if (error) {
      setLocalError(errorMessage(error));
      return;
    }
    setShowParticipants(false);
    selectedIdRef.current = "";
    setSelectedId("");
    setMessages([]);
    setMobileChatOpen(false);
    await loadConversationsList();
    onNotice(selected.type === "group" ? "Você saiu do grupo." : "Você saiu da conversa.");
  }

  const myGroupRole = selected?.participant_roles?.[me.id] ?? "member";
  const canManageGroup = selected?.type === "group" && (myGroupRole === "owner" || myGroupRole === "admin");

  async function searchAddMemberCandidates(term: string) {
    if (!selected) return;
    try {
      const rows = await searchProfiles(term, me.id);
      const memberIds = new Set((selected.participants ?? []).map((profile) => profile.id));
      setAddMemberCandidates(rows.filter((profile) => !memberIds.has(profile.id)));
    } catch (err) {
      setLocalError(errorMessage(err));
    }
  }

  async function addGroupMember(profile: Profile) {
    if (!selected || groupBusy) return;
    setGroupBusy(true);
    try {
      const { error } = await getSupabase().rpc("add_group_members", {
        p_conversation_id: selected.id,
        p_member_ids: [profile.id],
      });
      if (error) throw error;
      setAddMemberCandidates((rows) => rows.filter((row) => row.id !== profile.id));
      await loadConversationsList();
      onNotice(`@${profile.username} entrou no grupo.`);
    } catch (err) {
      setLocalError(errorMessage(err));
    } finally {
      setGroupBusy(false);
    }
  }

  async function removeGroupMember(profile: Profile) {
    if (!selected || groupBusy) return;
    if (!window.confirm(`Remover @${profile.username} do grupo?`)) return;
    setGroupBusy(true);
    try {
      const { error } = await getSupabase().rpc("remove_group_member", {
        p_conversation_id: selected.id,
        p_user_id: profile.id,
      });
      if (error) throw error;
      await loadConversationsList();
      onNotice(`@${profile.username} saiu do grupo.`);
    } catch (err) {
      setLocalError(errorMessage(err));
    } finally {
      setGroupBusy(false);
    }
  }

  return (
    <section className={`card messages-layout ${mobileChatOpen ? "chat-open" : ""}`} aria-label="Mensagens">
      <div className="conversation-list">
        <div className="messages-list-head">
          <h1 className="messages-title">Mensagens</h1>
          <div className="messages-head-actions">
            <button
              type="button"
              className="messages-head-btn"
              onClick={() => searchInputRef.current?.focus()}
            >
              <Icon name="message" size={19} />
              <span>Nova conversa</span>
            </button>
            <button
              type="button"
              className="messages-head-btn"
              onClick={() => setShowGroup(true)}
            >
              <Icon name="users" size={19} />
              <span>Novo grupo</span>
            </button>
          </div>
        </div>
        <label className="messages-search">
          <Icon name="search" size={19} />
          <span className="sr-only">Buscar conversa ou pessoa</span>
          <input
            ref={searchInputRef}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar conversa ou pessoa"
            type="search"
            enterKeyHint="search"
          />
          {search && (
            <button
              type="button"
              className="messages-search-clear"
              aria-label="Limpar busca"
              onClick={() => { setSearch(""); searchInputRef.current?.focus(); }}
            >
              <Icon name="close" size={16} />
            </button>
          )}
        </label>

        {localError && (
          <div className="error messages-error" role="alert">
            <span>{localError}</span>
            <button type="button" onClick={() => {
              setLocalError("");
              void loadConversationsList().catch((err) => setLocalError(errorMessage(err)));
            }}>Tentar de novo</button>
          </div>
        )}

        <div className="conversation-items">
          {!search.trim() && visibleSuggestions.length > 0 && (
            <div className="messages-people">
              <p className="messages-section-label">Pessoas pra conversar</p>
              <div className="messages-people-row">
                {visibleSuggestions.map((profile) => (
                  <button
                    type="button"
                    key={profile.id}
                    className="messages-person"
                    onClick={() => void startDirectConversation(profile)}
                    aria-label={`Conversar com ${profile.display_name}, @${profile.username}`}
                  >
                    <span className="conversation-avatar"><Avatar profile={profile} size={58} /></span>
                    <ProfileName profile={profile} className="messages-person-name">{profile.display_name}</ProfileName>
                    <ListeningPill profile={profile} className="messages-person-listening" />
                  </button>
                ))}
              </div>
            </div>
          )}
          {loadingList && conversations.length === 0 && <p className="muted messages-state movah-loading-inline" role="status" aria-label="Carregando conversas"><MovahLoader small /></p>}
          {!loadingList && conversations.length === 0 && !search.trim() && (
            <div className="messages-empty">
              <strong>Nenhuma conversa ainda</strong>
              <p>Procure uma pessoa pelo nome ou @usuário na busca acima, ou toque em “Novo grupo” pra conversar com várias pessoas de uma vez.</p>
            </div>
          )}
          {!search.trim() && filteredConversations.length > 0 && (
            <p className="messages-section-label">Conversas recentes</p>
          )}
          {!loadingList && search.trim() && filteredConversations.length === 0 && peopleResults.length === 0 && peopleSearched === search.trim() && (
            <p className="muted messages-state">Nenhuma pessoa encontrada para “{search.trim()}”. Confira o nome ou o @usuário.</p>
          )}
          {filteredConversations.map((conversation) => {
            const others = conversation.participants?.filter((profile) => profile.id !== me.id) ?? [];
            const unread = conversation.unread_count ?? 0;
            return (
              <div className="conversation-item-wrap" key={conversation.id}>
              <button
                type="button"
                className={`conversation-item ${conversation.id === selectedId ? "active" : ""} ${unread > 0 ? "unread" : ""}`}
                onClick={() => {
                  // Segurar abriu o apagar: o clique que vem ao soltar
                  // não abre a conversa por cima.
                  if (Date.now() - suppressListClickRef.current < 700) return;
                  void selectConversation(conversation.id);
                }}
                onPointerDown={() => {
                  if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = window.setTimeout(() => {
                    longPressTimerRef.current = null;
                    suppressListClickRef.current = Date.now();
                    void clearConversation(conversation);
                  }, 560);
                }}
                onPointerUp={() => {
                  if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = null;
                }}
                onPointerLeave={() => {
                  if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = null;
                }}
                onContextMenu={(event) => {
                  event.preventDefault();
                  suppressListClickRef.current = Date.now();
                  void clearConversation(conversation);
                }}
                aria-current={conversation.id === selectedId ? "true" : undefined}
              >
                {conversation.type === "group"
                  ? <span className="avatar group-avatar" aria-hidden="true">{(conversation.title || "G").slice(0, 1).toUpperCase()}</span>
                  : (
                    <span className={`conversation-avatar ${others[0] && stories.some((story) => story.author_id === others[0].id && !story.viewed) ? "has-story" : ""}`}>
                      <Avatar profile={others[0]} size={64} />
                    </span>
                  )}
                <span className="conversation-copy">
                  <span className="conversation-title-row">
                    <strong>{conversation.type !== "group" && others[0] ? <ProfileName profile={others[0]}>{conversationTitle(conversation, me.id)}</ProfileName> : conversationTitle(conversation, me.id)}</strong>
                    <time className={unread > 0 ? "unread-time" : ""}>
                      {conversationTime(conversation.last_message?.created_at ?? conversation.updated_at)}
                    </time>
                  </span>
                  {conversation.type !== "group" && <ListeningPill profile={others[0]} className="conversation-listening" />}
                  <span className="conversation-preview-row">
                    <span className="conversation-preview">
                      {conversation.last_message?.sender_id === me.id && (
                        <MessageTicks conversation={conversation} message={conversation.last_message} meId={me.id} />
                      )}
                      {drafts[conversation.id]?.body
                        ? <span className="draft-preview">Rascunho: {drafts[conversation.id].body}</span>
                        : drafts[conversation.id]?.file
                          ? <span className="draft-preview">Rascunho: anexo</span>
                          : messagePreview(conversation, me.id)}
                    </span>
                    {unread > 0 && <span className="unread-dot" aria-hidden="true" />}{unread > 0 && <span className="unread-badge" aria-label={`${unread} mensagens não lidas`}>{unread > 99 ? "99+" : unread}</span>}
                  </span>
                </span>
              </button>
              <ActionMenu
                label={`Opções da conversa com ${conversationTitle(conversation, me.id)}`}
                className="conversation-item-menu"
                items={[
                  { icon: "trash", label: "Apagar conversa pra mim", danger: true, onClick: () => void clearConversation(conversation) },
                ]}
              />
              </div>
            );
          })}

          {search.trim() && peopleBusy && peopleSearched !== search.trim() && (
            <p className="muted messages-state">Procurando pessoas...</p>
          )}
          {search.trim() && peopleResults.length > 0 && (
            <>
              <p className="messages-section-label">Pessoas</p>
              {peopleResults.map((profile) => (
                <button
                  type="button"
                  key={profile.id}
                  className="conversation-item"
                  onClick={() => void startDirectConversation(profile)}
                  aria-label={`Conversar com ${profile.display_name}, @${profile.username}`}
                >
                  <span className="conversation-avatar"><Avatar profile={profile} size={64} /></span>
                  <span className="conversation-copy">
                    <span className="conversation-title-row"><strong><ProfileName profile={profile}>{profile.display_name}</ProfileName></strong></span>
                    <ListeningPill profile={profile} className="conversation-listening" />
                    <span className="conversation-preview-row">
                      <span className="conversation-preview">
                        <ProfileName profile={profile}>@{profile.username}</ProfileName>{profile.is_private ? " · perfil privado" : ""}
                      </span>
                    </span>
                  </span>
                </button>
              ))}
            </>
          )}

        </div>
      </div>

      <div
        className="chat"
        style={mobileChatOpen && chatViewport ? {
          height: `${chatViewport.height}px`,
          maxHeight: `${chatViewport.height}px`,
          top: `${chatViewport.offsetTop}px`,
          bottom: "auto",
        } : undefined}
      >
        <header className="chat-head">
          <button type="button" className="chat-back" onClick={closeMobileChat} aria-label="Voltar para conversas" title="Voltar"><Icon name="back" /></button>
          {selected && (selected.type === "group"
            ? <span className="avatar group-avatar" aria-hidden="true">{(selected.title || "G").slice(0, 1).toUpperCase()}</span>
            : (
              <button
                type="button"
                className="chat-avatar-button"
                disabled={!otherParticipants[0] || otherParticipants[0].co_participant_only}
                onClick={() => otherParticipants[0] && !otherParticipants[0].co_participant_only && onOpenProfile(otherParticipants[0].id)}
                aria-label="Abrir perfil"
              >
                <Avatar profile={otherParticipants[0]} size={44} />
              </button>
            ))}
          {selected?.type === "group" ? (
            <button
              type="button"
              className="grow chat-title"
              style={{ background: "none", border: 0, color: "inherit", textAlign: "left", padding: 0 }}
              onClick={() => setShowParticipants(true)}
              aria-label="Ver participantes do grupo"
            >
              <strong>{title}</strong>
              <span>{subtitle} · toque para ver</span>
            </button>
          ) : (
            <div className="grow chat-title">
              <strong>{otherParticipants[0] ? <ProfileName profile={otherParticipants[0]}>{title}</ProfileName> : title}</strong>
              {selected && <span>{subtitle}</span>}
              {selected?.type === "direct" && <ListeningPill profile={otherParticipants[0]} className="chat-listening" />}
            </div>
          )}
          {selected && (
            <ActionMenu
              label="Opções da conversa"
              items={[
                ...(otherParticipants[0] && selected.type === "direct" && !otherParticipants[0].co_participant_only
                  ? [{ icon: "profile" as const, label: "Ver perfil", onClick: () => onOpenProfile(otherParticipants[0].id) }]
                  : []),
                ...(selected.type === "group"
                  ? [{ icon: "profile" as const, label: "Ver participantes", onClick: () => setShowParticipants(true) }]
                  : []),
                { icon: "trash", label: "Apagar conversa pra mim", danger: true, onClick: () => void clearConversation(selected) },
                { icon: "logout", label: selected.type === "group" ? "Sair do grupo" : "Sair da conversa", onClick: () => void leaveConversation() },
              ]}
            />
          )}
        </header>

        <div
          className="chat-messages"
          ref={messagesRef}
          onScroll={(event) => {
            const element = event.currentTarget;
            const wasNearBottom = nearBottomRef.current;
            // eslint-disable-next-line react-hooks/immutability -- ref de posição de rolagem, fora do render
            nearBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 140;
            if (!wasNearBottom && nearBottomRef.current && selectedIdRef.current && isChatVisible()) {
              void markRead(selectedIdRef.current);
            }
            if (element.scrollTop < 90) void loadOlderMessages();
          }}
        >
          {!selected && (
            <div className="messages-empty chat-empty">
              <strong>Suas conversas ficam aqui</strong>
              <p>Escolha uma conversa ao lado ou abra o perfil de alguém para começar.</p>
            </div>
          )}
          {selected && loadingChat && messages.length === 0 && <p className="muted messages-state movah-loading-inline" role="status" aria-label="Carregando mensagens"><MovahLoader small /></p>}
          {selected && messagesHasMore && (
            <div className="load-older-row">
              <button type="button" className="btn secondary small" disabled={loadingOlder} onClick={() => void loadOlderMessages()}>
                {loadingOlder ? <MovahLoader small /> : "Carregar mensagens anteriores"}
              </button>
            </div>
          )}
          {selected && !loadingChat && messages.length === 0 && (
            <div className="messages-empty chat-empty">
              <strong>Comece a conversa</strong>
              <p>Envie uma mensagem, foto ou vídeo para {title}.</p>
            </div>
          )}
          {messages.map((message, messageIndex) => {
            const day = dayLabel(message.created_at);
            const previous = messages[messageIndex - 1];
            const showDay = !previous || dayLabel(previous.created_at) !== day;
            const grouped = !showDay && previous?.sender_id === message.sender_id;
            const mine = message.sender_id === me.id;
            return (
              <div className="message-block" key={message.id}>
                {showDay && <div className="chat-day"><span>{day}</span></div>}
                <div
                  id={`movah-msg-${message.id}`}
                  className={`bubble ${mine ? "mine" : ""} ${grouped ? "grouped" : ""} ${message.deleted_at ? "deleted" : ""} ${highlightId === message.id ? "highlight" : ""}`}
                  {...bubblePointerHandlers(message)}
                >
                  {selected?.type === "group" && !mine && !grouped && (
                    <button
                      type="button"
                      className="bubble-sender"
                      disabled={!message.sender || message.sender.co_participant_only}
                      onClick={() => message.sender && !message.sender.co_participant_only && onOpenProfile(message.sender.id)}
                    >
                      {message.sender?.display_name || `@${message.sender?.username ?? "usuario"}`}
                    </button>
                  )}
                  {message.forwarded && !message.deleted_at && (
                    <div className="bubble-forwarded"><Icon name="forward" size={14} /> Encaminhada</div>
                  )}
                  {message.reply_to_id && (
                    <button
                      type="button"
                      className="bubble-quote"
                      onClick={() => message.reply_to && jumpToMessage(message.reply_to.id)}
                      aria-label="Ir para a mensagem respondida"
                    >
                      <strong>
                        {message.reply_to
                          ? message.reply_to.sender_id === me.id
                            ? "Você"
                            : message.reply_to.sender?.display_name || `@${message.reply_to.sender?.username ?? "usuario"}`
                          : "Mensagem"}
                      </strong>
                      <span>{message.reply_to ? quotePreview(message.reply_to) : "Mensagem indisponível"}</span>
                    </button>
                  )}
                  {message.deleted_at ? (
                    <div className="bubble-deleted"><Icon name="ban" size={16} /> Mensagem apagada</div>
                  ) : (
                    <>
                  {message.media_url && message.media_type === "image" && (
                    message.media_path ? (
                      <SignedImage bucket="message-media" path={message.media_path} url={message.media_url} alt="Imagem enviada na conversa" transformWidth={720} width={720} height={540} />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={message.media_url} alt="Imagem enviada na conversa" />
                    )
                  )}
                  {message.media_url && message.media_type === "video" && (
                    <ChatVideo src={message.media_url} path={message.media_path} />
                  )}
                  {message.media_url && message.media_type === "file" && (
                    <ChatFile src={message.media_url} path={message.media_path} />
                  )}
                  {message.media_path && !message.media_url && <p className="bubble-unavailable">Mídia indisponível no momento.</p>}
                  {message.body && <div className="bubble-text">{message.body}</div>}
                    </>
                  )}
                  {message.pending && <div className="bubble-status">Enviando...</div>}
                  {message.failed && message.client_id && (
                    <span className="bubble-failed-actions">
                      <button type="button" className="bubble-status bubble-retry" onClick={() => void attemptSend(message.client_id!)}>
                        Não enviada — tocar para tentar de novo
                      </button>
                      <button type="button" className="bubble-status bubble-discard" onClick={() => discardFailedMessage(message)}>
                        Descartar
                      </button>
                    </span>
                  )}
                  <div className="bubble-meta">
                    <time>{new Date(message.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time>
                    {!message.pending && !message.failed && <MessageTicks conversation={selected} message={message} meId={me.id} />}
                    {!message.pending && !message.failed && (
                      <button
                        type="button"
                        className="bubble-menu-button"
                        aria-label="Opções da mensagem"
                        title="Opções da mensagem"
                        onClick={() => setActionMessage(message)}
                      >
                        <Icon name="chevronDown" size={17} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <form className="chat-form" onSubmit={sendMessage}>
          {localError && mobileChatOpen && (
            <div className="error messages-error" role="alert">
              <span>{localError}</span>
              <button type="button" onClick={() => setLocalError("")}>Entendi</button>
            </div>
          )}
          {selected?.type === "direct" && otherParticipants.length === 0 && (
            <div className="error messages-error" role="alert">
              <span>A outra pessoa não está mais nesta conversa, então a mensagem não chegaria a ninguém. Procure a pessoa na busca pra reabrir a conversa.</span>
            </div>
          )}
          {directBlocked && (
            <div className="error messages-error" role="alert">
              <span>Há um bloqueio entre vocês, então não dá para enviar mensagem nesta conversa. O histórico continua aqui pra você consultar.</span>
            </div>
          )}
          {!directBlocked && directOther?.is_suspended && (
            <div className="error messages-error" role="alert">
              <span>Esta conta está suspensa pela moderação. O histórico continua aqui pra você consultar.</span>
            </div>
          )}
          {optimizing && (
            <MediaOptimizeProgress
              percent={optimizing.percent}
              label={optimizing.label}
              onCancel={() => optimizeAbortRef.current?.abort()}
            />
          )}
          {draft.replyTo && (
            <div className="chat-reply-bar">
              <span className="chat-reply-copy">
                <strong>
                  Respondendo a {draft.replyTo.sender_id === me.id ? "você" : draft.replyTo.sender?.display_name || `@${draft.replyTo.sender?.username ?? "usuario"}`}
                </strong>
                <span>{quotePreview(draft.replyTo)}</span>
              </span>
              <IconButton icon="close" label="Cancelar resposta" onClick={cancelReply} />
            </div>
          )}
          <div className="chat-composer">
          <MediaPicker
            label="Anexar"
            files={attachmentFiles}
            onChange={(next) => { draftEditedAtRef.current = Date.now(); setFile(next[0] ?? null); }}
            allowPhoto
            allowVideo
            allowPdf
            maxSizeMb={100}
            maxVideoSeconds={90}
            disabled={!selected}
            variant="composer"
            onError={setLocalError}
          />
            <label className="sr-only" htmlFor="movah-message-body">Mensagem</label>
            <textarea
              id="movah-message-body"
              ref={textareaRef}
              value={body}
              onChange={(event) => { draftEditedAtRef.current = Date.now(); setBody(event.target.value); }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && window.matchMedia("(pointer: fine)").matches) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={selected ? "Mensagem" : "Selecione uma conversa"}
              maxLength={4000}
              rows={1}
              disabled={!selected}
            />
            <button
              type="submit"
              className="chat-send"
              disabled={!selected || directBlocked || (selected.type === "direct" && otherParticipants.length === 0) || (!body.trim() && !file)}
              aria-label="Enviar mensagem"
              onPointerDown={(event) => event.preventDefault()}
            >
              <Icon name="send" size={21} />
            </button>
          </div>
        </form>
      </div>

      {actionMessage && (
        <Modal title="Mensagem" onClose={() => setActionMessage(null)}>
          <div className="message-actions">
            {!actionMessage.deleted_at && (
              <>
                <button type="button" className="message-action" onClick={() => startReply(actionMessage)}>
                  <span className="action-menu-item-icon"><Icon name="reply" size={21} /></span>
                  <span>Responder</span>
                </button>
                <button
                  type="button"
                  className="message-action"
                  onClick={() => { setForwardMessage(actionMessage); setActionMessage(null); }}
                >
                  <span className="action-menu-item-icon"><Icon name="forward" size={21} /></span>
                  <span>Encaminhar</span>
                </button>
              </>
            )}
            {actionMessage.sender_id === me.id && !actionMessage.deleted_at && (
              <button type="button" className="message-action danger" onClick={() => void deleteMessageForEveryone(actionMessage)}>
                <span className="action-menu-item-icon"><Icon name="trash" size={21} /></span>
                <span>Apagar pra todos</span>
              </button>
            )}
            <button type="button" className="message-action danger" onClick={() => void deleteMessageForMe(actionMessage)}>
              <span className="action-menu-item-icon"><Icon name="trash" size={21} /></span>
              <span>Apagar só pra mim</span>
            </button>
            {actionMessage.sender_id !== me.id && !actionMessage.deleted_at && (
              <button
                type="button"
                className="message-action"
                onClick={() => { onReport("message", actionMessage.id); setActionMessage(null); }}
              >
                <span className="action-menu-item-icon"><Icon name="flag" size={21} /></span>
                <span>Denunciar mensagem</span>
              </button>
            )}
            <button type="button" className="btn secondary" onClick={() => setActionMessage(null)}>Cancelar</button>
          </div>
        </Modal>
      )}

      {forwardMessage && (
        <Modal title="Encaminhar para" onClose={() => { setForwardMessage(null); setForwardSearch(""); setForwardPeople([]); }} wide>
          <label className="messages-search forward-search">
            <Icon name="search" size={19} />
            <span className="sr-only">Buscar pessoa ou conversa</span>
            <input
              value={forwardSearch}
              onChange={(event) => setForwardSearch(event.target.value)}
              placeholder="Buscar pessoa ou conversa"
              type="search"
              autoFocus
            />
          </label>
          <div className="list forward-list">
            {conversations
              .filter((conversation) => {
                const term = forwardSearch.trim().toLowerCase();
                if (!term) return true;
                return conversationTitle(conversation, me.id).toLowerCase().includes(term)
                  || (conversation.participants ?? []).some((profile) => profile.username.toLowerCase().includes(term.replace(/^@/, "")));
              })
              .map((conversation) => {
                const others = conversation.participants?.filter((profile) => profile.id !== me.id) ?? [];
                return (
                  <div className="list-item" key={conversation.id}>
                    {conversation.type === "group"
                      ? <span className="avatar group-avatar" aria-hidden="true">{(conversation.title || "G").slice(0, 1).toUpperCase()}</span>
                      : <Avatar profile={others[0]} />}
                    <span className="grow">
                      <strong>{conversation.type !== "group" && others[0] ? <ProfileName profile={others[0]}>{conversationTitle(conversation, me.id)}</ProfileName> : conversationTitle(conversation, me.id)}</strong>
                      <span className="muted small" style={{ display: "block" }}>
                        {conversation.type === "group" ? "Grupo" : others[0] ? <ProfileName profile={others[0]}>@{others[0].username}</ProfileName> : "Conversa"}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn small"
                      disabled={forwardBusy}
                      onClick={() => void forwardToConversation(forwardMessage, conversation.id)}
                    >
                      {forwardBusy ? "Enviando..." : "Encaminhar"}
                    </button>
                  </div>
                );
              })}
            {(forwardSearch.trim() ? forwardPeople : [])
              .filter((profile) => !conversations.some((conversation) =>
                conversation.type === "direct"
                && (conversation.participants ?? []).some((participant) => participant.id === profile.id)))
              .map((profile) => (
                <div className="list-item" key={profile.id}>
                  <Avatar profile={profile} />
                  <span className="grow">
                    <strong><ProfileName profile={profile}>{profile.display_name}</ProfileName></strong>
                    <span className="muted small" style={{ display: "block" }}><ProfileName profile={profile}>@{profile.username}</ProfileName></span>
                  </span>
                  <button
                    type="button"
                    className="btn small"
                    disabled={forwardBusy}
                    onClick={() => void forwardToProfile(forwardMessage, profile)}
                  >
                    {forwardBusy ? "Enviando..." : "Encaminhar"}
                  </button>
                </div>
              ))}
            {forwardSearch.trim() && forwardPeople.length === 0 && conversations.length === 0 && (
              <p className="muted messages-state">Nenhuma pessoa encontrada para “{forwardSearch.trim()}”.</p>
            )}
          </div>
        </Modal>
      )}

      {showParticipants && selected?.type === "group" && (
        <Modal title={selected.title || "Grupo"} onClose={() => setShowParticipants(false)} wide>
          <p className="muted small" style={{ marginTop: 0 }}>
            {(selected.participants?.length ?? 0)} participantes
            {canManageGroup ? " · você pode adicionar e remover pessoas" : ""}
          </p>
          <div className="list">
            {(selected.participants ?? []).map((profile) => {
              const role = selected.participant_roles?.[profile.id] ?? "member";
              return (
                <div className="list-item" key={profile.id}>
                  <Avatar profile={profile} />
                  <span className="grow">
                    <strong><ProfileName profile={profile}>{profile.display_name}{profile.id === me.id ? " (você)" : ""}</ProfileName></strong>
                    <span className="muted small" style={{ display: "block" }}>
                      <ProfileName profile={profile}>@{profile.username}</ProfileName>
                      {role === "owner" ? " · criador do grupo" : role === "admin" ? " · admin do grupo" : ""}
                      {profile.blocked_between ? " · bloqueio entre vocês" : ""}
                      {profile.is_suspended ? " · conta suspensa" : ""}
                    </span>
                  </span>
                  {profile.id !== me.id && !profile.co_participant_only && (
                    <button type="button" className="btn secondary small" onClick={() => { setShowParticipants(false); onOpenProfile(profile.id); }}>
                      Ver perfil
                    </button>
                  )}
                  {canManageGroup && profile.id !== me.id && role !== "owner" && (
                    <button
                      type="button"
                      className="btn secondary small"
                      disabled={groupBusy}
                      onClick={() => void removeGroupMember(profile)}
                    >
                      Remover
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {canManageGroup && (
            <>
              <h3>Adicionar pessoa</h3>
              <div className="inline-form">
                <input
                  value={addMemberSearch}
                  onChange={(event) => {
                    setAddMemberSearch(event.target.value);
                    void searchAddMemberCandidates(event.target.value);
                  }}
                  placeholder="Buscar pelo nome ou @usuário"
                  aria-label="Buscar pessoa para adicionar ao grupo"
                />
              </div>
              <div className="list">
                {addMemberCandidates.map((profile) => (
                  <div className="list-item" key={profile.id}>
                    <Avatar profile={profile} />
                    <span className="grow">
                      <strong><ProfileName profile={profile}>@{profile.username}</ProfileName></strong>
                      <span className="muted small" style={{ display: "block" }}><ProfileName profile={profile}>{profile.display_name}</ProfileName></span>
                    </span>
                    <button
                      type="button"
                      className="icon-action"
                      disabled={groupBusy}
                      onClick={() => void addGroupMember(profile)}
                      aria-label={`Adicionar @${profile.username} ao grupo`}
                      title="Adicionar ao grupo"
                    >
                      <Icon name="userPlus" size={19} />
                    </button>
                  </div>
                ))}
                {addMemberSearch.trim() && addMemberCandidates.length === 0 && (
                  <p className="muted small">Nenhuma pessoa encontrada fora do grupo para essa busca.</p>
                )}
              </div>
            </>
          )}
          <button type="button" className="btn secondary" onClick={() => void leaveConversation()}>
            Sair do grupo
          </button>
        </Modal>
      )}

      {showGroup && (
        <Modal title="Criar grupo" onClose={() => setShowGroup(false)} wide>
          <form className="form" onSubmit={createGroup}>
            <label>Nome do grupo<input required value={groupTitle} onChange={(event) => setGroupTitle(event.target.value)} maxLength={100} /></label>
            <div className="inline-form">
              <input value={groupSearch} onChange={(event) => setGroupSearch(event.target.value)} placeholder="Buscar pessoa pelo nome ou @usuário" />
              <IconButton icon="search" label="Buscar pessoa" className="search-submit" onClick={() => void searchGroupCandidates()} />
            </div>
            <div className="list">
              {groupCandidates.map((profile) => (
                <div className="list-item" key={profile.id}>
                  <Avatar profile={profile} />
                  <span className="grow"><strong><ProfileName profile={profile}>@{profile.username}</ProfileName></strong><span className="muted small" style={{ display: "block" }}><ProfileName profile={profile}>{profile.display_name}</ProfileName></span></span>
                  <button type="button" className="icon-action" onClick={() => {
                    setGroupMembers((rows) => [...rows, profile]);
                    setGroupCandidates((rows) => rows.filter((row) => row.id !== profile.id));
                  }} aria-label={`Adicionar @${profile.username} ao grupo`} title="Adicionar ao grupo"><Icon name="userPlus" size={19} /></button>
                </div>
              ))}
            </div>
            {groupMembers.length > 0 && (
              <div className="row" style={{ flexWrap: "wrap" }}>
                {groupMembers.map((member) => (
                  <button type="button" className="badge green" key={member.id} onClick={() => setGroupMembers((rows) => rows.filter((row) => row.id !== member.id))}>
                    @{member.username}<Icon name="close" size={14} />
                  </button>
                ))}
              </div>
            )}
            <button className="btn" disabled={busy}>{busy ? "Criando..." : "Criar grupo"}</button>
          </form>
        </Modal>
      )}
    </section>
  );
}

function NotificationsView({
  me, onOpenProfile, onNotice, onError, onRead, onNavigate,
  onOpenPost, onOpenConversation, onOpenProgram, onOpenProduct, onOpenChallenge, onOpenPurchases, onOpenStory,
}: {
  me: Profile;
  onOpenProfile: (id: string, tab?: "posts" | "professional") => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onRead: () => Promise<void>;
  onOpenPost: (postId: string, openComments: boolean) => Promise<void>;
  onOpenConversation: (conversationId: string) => Promise<void>;
  onOpenProgram: (programId: string) => Promise<void>;
  onOpenProduct: (productId: string) => Promise<void>;
  onOpenChallenge: (challengeId: string) => Promise<void>;
  onOpenPurchases: () => void;
  onOpenStory: (authorId: string) => Promise<void>;
  onNavigate: (target: NavTarget) => void;
}) {
  const router = useRouter();
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [requests, setRequests] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const supabase = getSupabase();
      const [page, { data: followRows, error }] = await Promise.all([
        loadNotifications(me.id),
        supabase.from("follows").select("follower_id").eq("following_id", me.id).eq("status", "pending"),
      ]);
      if (error) throw error;
      const requestProfiles = await getProfiles((followRows ?? []).map((r: { follower_id: string }) => r.follower_id));
      setNotifications(page.items);
      setCursor(page.nextCursor);
      setHasMore(page.hasMore);
      setRequests([...requestProfiles.values()]);
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [me.id, onError]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);



  // Lista viva: notificação nova/editada/apagada atualiza a tela sem
  // sair e voltar; reconectar ou voltar pra frente ressincroniza.
  // Recargas em rajada são coalescidas numa só.
  const deletedNotificationIdsRef = useRef(new Set<string>());
  useEffect(() => {
    const supabase = getSupabase();
    let timer: number | null = null;
    let channelReady = false;
    const scheduleReload = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        void (async () => {
          try {
            const page = await loadNotifications(me.id);
            setNotifications((rows) => {
              const fresh = new Map(page.items.map((row) => [row.id, row]));
              const oldestFresh = page.items[page.items.length - 1]?.created_at;
              const expiredBefore = Date.now() - 30 * 60 * 1000;
              return [
                ...page.items,
                // Só mantém da lista antiga o que é mais velho que a
                // página nova (paginação). Apagada/vencida dentro do
                // alcance da página não ressuscita na recarga.
                ...rows.filter((row) =>
                  !fresh.has(row.id)
                  && !deletedNotificationIdsRef.current.has(row.id)
                  && !(row.read_at && new Date(row.read_at).getTime() < expiredBefore)
                  && Boolean(oldestFresh) && row.created_at < oldestFresh!),
              ].filter((row) => !deletedNotificationIdsRef.current.has(row.id))
                .sort((a, b) => b.created_at.localeCompare(a.created_at));
            });
          } catch {
            // Mantém a lista atual; próxima volta pra tela tenta de novo.
          }
        })();
      }, 350);
    };
    const channel = supabase
      .channel(`movah-notifications-list-${me.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `recipient_id=eq.${me.id}` }, (payload) => {
        if (payload.eventType === "DELETE") {
          const old = payload.old as { id?: string };
          if (old.id) {
            deletedNotificationIdsRef.current.add(old.id);
            setNotifications((rows) => rows.filter((row) => row.id !== old.id));
          }
        }
        scheduleReload();
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && channelReady) scheduleReload();
        if (status === "SUBSCRIBED") channelReady = true;
      });
    const resync = () => {
      if (document.visibilityState === "visible") scheduleReload();
    };
    document.addEventListener("visibilitychange", resync);
    window.addEventListener("online", resync);
    return () => {
      if (timer) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resync);
      window.removeEventListener("online", resync);
      void supabase.removeChannel(channel);
    };
  }, [me.id]);

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const page = await loadNotifications(me.id, cursor);
      setNotifications((rows) => [...rows, ...page.items.filter((row) => !rows.some((item) => item.id === row.id))]);
      setCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }

  async function markOneRead(notification: NotificationRow) {
    if (notification.read_at) return;
    const readAt = new Date().toISOString();
    setNotifications((rows) => rows.map((row) => row.id === notification.id ? { ...row, read_at: readAt } : row));
    const { error } = await getSupabase().from("notifications").update({ read_at: readAt }).eq("id", notification.id);
    if (error) {
      setNotifications((rows) => rows.map((row) => row.id === notification.id ? { ...row, read_at: null } : row));
    }
    await onRead();
  }

  async function markAllRead() {
    // Só o que esta lista mostra: notificação de mensagem (escondida
    // da aba, veículo do push) não é marcada como lida aqui.
    const readAt = new Date().toISOString();
    const previous = notifications;
    setNotifications((rows) => rows.map((row) => row.read_at ? row : { ...row, read_at: readAt }));
    const { error } = await getSupabase().from("notifications")
      .update({ read_at: readAt })
      .eq("recipient_id", me.id)
      .neq("type", "message")
      .is("read_at", null);
    if (error) {
      setNotifications(previous);
      onError(errorMessage(error));
      return;
    }
    await onRead();
  }

  async function answerRequest(profile: Profile, accept: boolean) {
    const supabase = getSupabase();
    const query = accept
      ? supabase.from("follows").update({ status: "accepted" }).eq("follower_id", profile.id).eq("following_id", me.id)
      : supabase.from("follows").delete().eq("follower_id", profile.id).eq("following_id", me.id);
    const { error } = await query;
    if (error) { onError(errorMessage(error)); return; }
    onNotice(accept ? `@${profile.username} agora segue você.` : "Solicitação recusada.");
    await load();
  }

  function adminSectionFor(notification: NotificationRow): string | null {
    if (["admin_sale", "admin_pix_reported", "admin_buyer_cancelled", "admin_address_corrected"].includes(notification.type)) return "orders";
    if (notification.type === "admin_report") return "reports";
    if (notification.type === "admin_user") return "users";
    if (notification.type === "admin_professional") return "professionals";
    return null;
  }

  /** Toque na notificação leva ao destino de verdade. */
  async function openNotification(notification: NotificationRow) {
    // Marca como lida sem travar a navegação: se a rede demorar, o
    // toque ainda abre o destino na hora.
    void markOneRead(notification).catch(() => undefined);
    const adminSection = adminSectionFor(notification);
    if (adminSection) {
      router.push(`/admin?section=${adminSection}`);
      return;
    }
    const entityId = notification.entity_id;
    switch (notification.entity_type) {
      case "post":
        if (entityId) await onOpenPost(entityId, notification.type === "comment");
        return;
      case "story":
        if (notification.actor_id) await onOpenStory(notification.actor_id);
        else onNotice("Esse story não está mais disponível.");
        return;
      case "conversation":
        if (entityId) await onOpenConversation(entityId);
        return;
      case "profile":
        onOpenProfile(entityId ?? notification.actor_id ?? me.id);
        return;
      case "professional_profile":
        onOpenProfile(entityId ?? me.id, "professional");
        return;
      case "program":
        if (entityId) await onOpenProgram(entityId);
        else onOpenPurchases();
        return;
      case "product":
        if (entityId) await onOpenProduct(entityId);
        return;
      case "challenge":
        if (entityId) await onOpenChallenge(entityId);
        return;
      case "order":
        onOpenPurchases();
        return;
      case "payment": {
        if ((notification.type === "program" || notification.type === "challenge") && entityId) {
          const { data } = await getSupabase()
            .from("payments")
            .select("program_id,challenge_id")
            .eq("id", entityId)
            .maybeSingle();
          if (data?.challenge_id) {
            await onOpenChallenge(data.challenge_id);
            return;
          }
          if (data?.program_id) {
            await onOpenProgram(data.program_id);
            return;
          }
        }
        onOpenPurchases();
        return;
      }
      default:
        if (notification.type === "message" && entityId) await onOpenConversation(entityId);
        else if (notification.actor_id) onOpenProfile(notification.actor_id);
        else onOpenPurchases();
    }
  }

  function destinationLabel(notification: NotificationRow): string {
    if (adminSectionFor(notification)) return "toque para abrir no Admin";
    switch (notification.entity_type) {
      case "post": return notification.type === "comment" ? "toque para ver o comentário" : "toque para ver a publicação";
      case "story": return "toque para ver o story";
      case "conversation": return "toque para abrir a conversa";
      case "profile": return "toque para ver o perfil";
      case "professional_profile": return "toque para ver sua página de profissional";
      case "program": return "toque para ver o programa";
      case "product": return "toque para ver o produto";
      case "challenge": return "toque para ver o desafio";
      case "payment":
      case "order": return "toque para ver suas compras";
      default: return "toque para abrir";
    }
  }

  if (loading) return <Loading inline text="Carregando notificações..." />;
  return (
    <div className="list">
      <section className="card panel">
        <div className="row">
          <h1 className="grow" style={{ margin: 0 }}>Notificações</h1>
          <IconButton icon="checks" label="Marcar todas como lidas" onClick={markAllRead} />
        </div>
        <p className="muted small" style={{ marginBottom: 0 }}>
          Toque numa notificação para ir direto ao destino. Depois de lida, ela some em 30 minutos.
        </p>
      </section>
      {loadFailed && (
        <SectionError message="Não foi possível carregar suas notificações agora." onRetry={() => void load()} />
      )}
      <PushInvite meId={me.id} onNotice={onNotice} onError={onError} />
      {requests.length > 0 && (
        <section className="card panel">
          <h2>Solicitações para seguir você</h2>
          <div className="list">
            {requests.map((profile) => (
              <div className="list-item" key={profile.id}>
                <Avatar profile={profile} />
                <button className="grow" style={{ background: "none", border: 0, color: "inherit", textAlign: "left", padding: 0 }} onClick={() => onOpenProfile(profile.id)}>
                  <strong>@{profile.username}</strong>
                  <span className="muted small" style={{ display: "block" }}>{profile.display_name}</span>
                </button>
                <span className="request-actions">
                  <IconButton icon="check" label={`Aceitar solicitação de @${profile.username}`} className="accept" onClick={() => void answerRequest(profile, true)} />
                  <IconButton icon="close" label={`Recusar solicitação de @${profile.username}`} danger onClick={() => void answerRequest(profile, false)} />
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {notifications.length === 0 && !loadFailed ? (
        <Empty title="Nenhuma notificação ainda">
          <p>Curtidas, comentários e novos seguidores aparecem aqui. Publique seu treino ou siga gente nova pra movimentar.</p>
          <div className="row" style={{ flexWrap: "wrap", justifyContent: "center" }}>
            <button type="button" className="btn" onClick={() => onNavigate("create")}><Icon name="create" size={19} />Publicar agora</button>
            <button type="button" className="btn secondary" onClick={() => onNavigate("explore")}><Icon name="compass" size={19} />Descobrir pessoas</button>
          </div>
        </Empty>
      ) : (
        <section className="list">
          {notifications.map((notification) => {
            const adminSection = adminSectionFor(notification);
            return (
              <article
                className={`card list-item notification-item${adminSection ? " admin-notification" : ""}`}
                key={notification.id}
                style={{ opacity: notification.read_at ? 0.72 : 1 }}
              >
                <button
                  type="button"
                  className="notification-main"
                  aria-label={`${notification.message} ${destinationLabel(notification)}.`}
                  onClick={() => void openNotification(notification)}
                >
                  {adminSection ? (
                    <span className="admin-notification-icon" aria-hidden="true">
                      <Icon name={notification.type === "admin_report" ? "flag" : notification.type === "admin_user" ? "shield" : notification.type === "admin_professional" ? "briefcase" : "cart"} />
                    </span>
                  ) : (
                    <Avatar profile={notification.actor} />
                  )}
                  <span className="grow">
                    {adminSection ? (
                      <>
                        <span className="badge official-badge">Admin</span>{" "}
                        <strong>{notification.message}</strong>
                      </>
                    ) : (
                      <>
                        {notification.actor ? <ProfileName profile={notification.actor}><strong>@{notification.actor.username}</strong></ProfileName> : <strong>Movah</strong>}{" "}
                        {notification.message}
                      </>
                    )}
                    <span className="muted small" style={{ display: "block" }}>
                      {adminSection && notification.actor ? <><ProfileName profile={notification.actor}>@{notification.actor.username}</ProfileName>{" · "}</> : ""}
                      {timeAgo(notification.created_at)}{notification.read_at ? " · lida" : " · nova"} · {destinationLabel(notification)}
                    </span>
                  </span>
                </button>
                {!notification.read_at && (
                  <span className="notification-actions">
                    <IconButton
                      icon="check"
                      label="Marcar notificação como lida"
                      onClick={() => void markOneRead(notification)}
                    />
                  </span>
                )}
              </article>
            );
          })}
          {hasMore && (
            <div className="load-more-row">
              <button type="button" className="btn secondary" disabled={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? <MovahLoader small /> : "Carregar mais notificações"}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function SettingsView({
  me, onProfileUpdated, onNotice, onError, onSignOut, onOpenHealth, onOpenProfessional,
}: {
  me: Profile;
  onProfileUpdated: (profile: Profile) => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onSignOut: () => Promise<void>;
  onOpenHealth: () => void;
  onOpenProfessional: () => void;
}) {
  const [form, setForm] = useState({
    display_name: me.display_name,
    username: me.username,
    bio: me.bio,
    website: me.website ?? "",
    fitness_goal: me.fitness_goal ?? "",
    gender: me.gender ?? "",
    is_private: me.is_private,
  });
  const [settings, setSettings] = useState({
    notify_likes: true,
    notify_comments: true,
    notify_follows: true,
    notify_messages: true,
    show_listening_presence: true,
    show_online_presence: true,
    theme: "movah",
  });
  const [soundsOn, setSoundsOn] = useState(() => notificationSoundsEnabled());
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsLoadFailed, setSettingsLoadFailed] = useState(false);
  const [avatar, setAvatar] = useState<File | null>(null);
  const avatarFiles = useMemo(() => avatar ? [avatar] : [], [avatar]);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [googlePasswordUnderstood, setGooglePasswordUnderstood] = useState(false);
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getSupabase().auth.getUser().then(({ data }) => {
      if (cancelled) return;
      setHasPassword((data.user?.identities ?? []).some((i) => i.provider === "email"));
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    getSupabase().from("user_settings").select("*").eq("user_id", me.id).maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setSettingsLoadFailed(true);
          return;
        }
        if (data) setSettings({
          notify_likes: data.notify_likes,
          notify_comments: data.notify_comments,
          notify_follows: data.notify_follows,
          notify_messages: data.notify_messages,
          show_listening_presence: data.show_listening_presence !== false,
          show_online_presence: data.show_online_presence !== false,
          theme: typeof data.theme === "string" && data.theme ? data.theme : "movah",
        });
        setSettingsLoaded(true);
      }, () => { if (!cancelled) setSettingsLoadFailed(true); });
    return () => { cancelled = true; };
  }, [me.id]);

  // Cor do aplicativo: aplica na hora (prévia de verdade) e já
  // salva na conta, pra valer em outro aparelho também.
  async function chooseTheme(choice: string) {
    setSettings((current) => ({ ...current, theme: choice }));
    applyTheme(choice);
    const supabase = getSupabase();
    const [{ error }, { error: profileError }] = await Promise.all([
      supabase.from("user_settings").upsert({ user_id: me.id, theme: choice }),
      // Cópia pública: meu perfil aparece nessa cor pra quem visita.
      supabase.from("profiles").update({ theme: choice }).eq("id", me.id),
    ]);
    if (error || profileError) onError("A cor mudou neste aparelho, mas não salvou na sua conta agora. Tente de novo daqui a pouco.");
    else onNotice("Cor do aplicativo atualizada.");
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    const username = form.username.trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,30}$/.test(username)) {
      onError("Nome de usuário inválido. Use 3 a 30 caracteres: letras minúsculas, números, ponto ou underline.");
      return;
    }
    if (me.is_private && !form.is_private) {
      // Abrir o perfil muda quem vê a evolução marcada como pública:
      // avisa antes, com a quantidade real quando dá para contar.
      let publicEvolutionCount: number | null = null;
      try {
        const { count } = await getSupabase()
          .from("evolution_entries")
          .select("id", { count: "exact", head: true })
          .eq("user_id", me.id)
          .eq("visibility", "public");
        publicEvolutionCount = count ?? null;
      } catch {
        publicEvolutionCount = null;
      }
      const evolutionWarning = publicEvolutionCount && publicEvolutionCount > 0
        ? `Você tem ${publicEvolutionCount} registro(s) de evolução marcado(s) como "todo mundo": ` +
          "com o perfil aberto, eles passam a ser vistos por toda a Movah, não só pelos seus seguidores aceitos.\n\n"
        : "Registros de evolução marcados como \"todo mundo\" passam a ser vistos por toda a Movah, " +
          "não só pelos seus seguidores aceitos.\n\n";
      if (!window.confirm(
        "Abrir seu perfil (deixar de ser privado)?\n\n" +
        evolutionWarning +
        "Suas publicações também ficam visíveis para toda a Movah. " +
        "Evolução privada continua só sua, e a de seguidores continua só para seguidores aceitos.\n\n" +
        "Quem já viu pode ter guardado uma cópia. Abrir o perfil mesmo assim?",
      )) return;
    }
    setBusy(true);
    const supabase = getSupabase();
    let avatarPath = me.avatar_path;
    let profileSaved = false;
    const results: OptimizeResult[] = [];
    try {
      if (avatar) {
        const result = await optimizeMediaForUpload(avatar, { maxDimension: 800, quality: 0.85 });
        results.push(result);
        avatarPath = `${me.id}/${safeFileName(result.file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("avatars", avatarPath, result.file);
        if (uploadError) throw uploadError;
      }
      const { data, error } = await supabase.from("profiles").update({
        display_name: form.display_name.trim(),
        username,
        bio: form.bio,
        website: form.website.trim() || null,
        fitness_goal: form.fitness_goal.trim() || null,
        gender: form.gender || null,
        is_private: form.is_private,
        avatar_path: avatarPath,
        ...(avatar ? { avatar_external_url: null } : {}),
      }).eq("id", me.id).select("*").single();
      if (error) throw error;
      profileSaved = true;
      // Configurações só gravam depois de carregar de verdade:
      // salvar antes disso sobrescreveria as escolhas da pessoa
      // com os valores padrão da tela.
      let settingsSaved = true;
      if (settingsLoaded) {
        const { error: settingsError } = await supabase.from("user_settings").upsert({ user_id: me.id, ...settings });
        if (settingsError) settingsSaved = false;
        else {
          window.dispatchEvent(new CustomEvent("movah-listening-presence-setting", {
            detail: settings.show_listening_presence,
          }));
          if (!settings.show_listening_presence) {
            // Desligou a presença: some do avatar na hora.
            await supabase.from("now_listening").delete().eq("user_id", me.id);
          }
          window.dispatchEvent(new CustomEvent("movah-online-presence-setting", {
            detail: settings.show_online_presence,
          }));
          if (!settings.show_online_presence) {
            // Desligou o online: bolinha verde some na hora.
            await supabase.from("online_presence").delete().eq("user_id", me.id);
          }
        }
      }
      if (avatar && me.avatar_path && me.avatar_path !== avatarPath) {
        await supabase.storage.from("avatars").remove(withVariantPaths([me.avatar_path]));
      }
      const updated = (await hydrateProfiles([data as Profile]))[0];
      onProfileUpdated(updated);
      setAvatar(null);
      onNotice(withOptimizationNotice(
        settingsSaved
          ? "Perfil e configurações atualizados."
          : "Perfil atualizado, mas as configurações de notificação não salvaram agora. Tente salvar de novo daqui a pouco.",
        results,
      ));
    } catch (err) {
      if (!profileSaved && avatar && avatarPath && avatarPath !== me.avatar_path) {
        await supabase.storage.from("avatars").remove(withVariantPaths([avatarPath]));
      }
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) {
      onError("A senha precisa ter pelo menos 8 caracteres.");
      return;
    }
    if (password !== passwordConfirm) {
      onError("A confirmação não bate com a nova senha. Digite as duas iguais.");
      return;
    }
    if (hasPassword === false && !googlePasswordUnderstood) {
      onError("Confirme que você entendeu: criar uma senha adiciona a entrada com e-mail e senha à sua conta Google.");
      return;
    }
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { data: userData } = await supabase.auth.getUser();
      const email = userData.user?.email;
      if (hasPassword) {
        // Quem já tem senha confirma a atual antes de trocar.
        if (!currentPassword) {
          onError("Digite sua senha atual para confirmar a troca.");
          return;
        }
        if (!email) throw new Error("Sessão expirada. Entre de novo para trocar a senha.");
        const { error: reauthError } = await supabase.auth.signInWithPassword({
          email,
          password: currentPassword,
        });
        if (reauthError) {
          onError("Senha atual incorreta. Confira e tente de novo.");
          return;
        }
      }
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      // Derruba as outras sessões: só este aparelho continua conectado.
      await supabase.auth.signOut({ scope: "others" }).catch(() => undefined);
      // E derruba os avisos (push) dos outros aparelhos: aparelho
      // que perdeu a sessão não continua recebendo notificação.
      const pushRevoked = await revokeOtherPushSubscriptions(me.id);
      setPassword("");
      setPasswordConfirm("");
      setCurrentPassword("");
      setGooglePasswordUnderstood(false);
      setHasPassword(true);
      onNotice(
        (hasPassword
          ? "Senha alterada. As outras sessões foram encerradas."
          : "Senha criada. Agora você também pode entrar com e-mail e senha, além do Google. As outras sessões foram encerradas.")
        + (pushRevoked ? "" : " Não foi possível desligar os avisos dos outros aparelhos agora; desative em Configurações neles."),
      );
    } catch (err) {
      onError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const [exportPassword, setExportPassword] = useState("");
  const [exportUnderstood, setExportUnderstood] = useState(false);

  async function exportData() {
    if (!exportUnderstood) {
      onError("Confirme que entendeu: o arquivo leva seus dados sensíveis (saúde, evolução e mensagens). Guarde em lugar seguro.");
      return;
    }
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { data: userData } = await supabase.auth.getUser();
      const email = userData.user?.email;
      if (hasPassword) {
        if (!exportPassword) {
          onError("Digite sua senha atual para confirmar a exportação.");
          return;
        }
        if (!email) throw new Error("Sessão expirada. Entre de novo para exportar.");
        const { error: reauthError } = await supabase.auth.signInWithPassword({
          email,
          password: exportPassword,
        });
        if (reauthError) {
          onError("Senha incorreta. A exportação não foi feita.");
          return;
        }
      }
      setExportPassword("");
      const { payload, errorCount } = await buildMyDataExport(me);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `movah-meus-dados-${me.username}.json`;
      link.click();
      URL.revokeObjectURL(url);
      if (errorCount > 0) {
        onError(`Arquivo gerado, mas ${errorCount} seção(ões) falharam e estão registradas em "erros" dentro do arquivo. Tente de novo em instantes.`);
      } else {
        onNotice("Arquivo com seus dados gerado.");
      }
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteWarnings, setDeleteWarnings] = useState<string[]>([]);
  useEffect(() => {
    if (!deleteOpen) return;
    let cancelled = false;
    void (async () => {
      const supabase = getSupabase();
      const [pending, groups] = await Promise.all([
        supabase.from("payments").select("id", { count: "exact", head: true })
          .eq("user_id", me.id).eq("status", "pending"),
        supabase.from("conversation_participants")
          .select("conversation_id, conversations!inner(type)")
          .eq("user_id", me.id).eq("conversations.type", "group"),
      ]);
      if (cancelled) return;
      const warnings: string[] = [];
      if ((pending.count ?? 0) > 0) {
        warnings.push(
          `Você tem ${pending.count} compra(s) aguardando Pix. Excluindo a conta, ` +
          "a solicitação não pode ser confirmada nem o acesso liberado — se já pagou, " +
          "fale com a Movah no WhatsApp oficial antes de excluir.",
        );
      }
      const groupCount = (groups.data ?? []).length;
      if (groupCount > 0) {
        warnings.push(
          `Você participa de ${groupCount} grupo(s). Excluindo a conta, você sai ` +
          "deles e suas mensagens somem para todo mundo.",
        );
      }
      setDeleteWarnings(warnings);
    })();
    return () => { cancelled = true; };
  }, [deleteOpen, me.id]);
  const [deleteUsername, setDeleteUsername] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteUnderstood, setDeleteUnderstood] = useState(false);

  async function deleteAccount(event: FormEvent) {
    event.preventDefault();
    if (deleteUsername.trim().replace(/^@/, "") !== me.username) {
      onError("Digite exatamente o seu nome de usuário para confirmar a exclusão.");
      return;
    }
    if (!deleteUnderstood) {
      onError("Confirme que você entendeu que a exclusão é definitiva.");
      return;
    }
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Sessão expirada. Entre de novo para excluir a conta.");
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          confirmationUsername: deleteUsername.trim(),
          password: deletePassword,
        }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        warnings?: string[];
      };
      if (!response.ok) {
        throw new Error(result.error || "Não foi possível excluir sua conta. Nada foi excluído.");
      }
      // Desvincula os avisos deste aparelho antes de sair, e volta
      // conforme a regra de entrada: aplicativo instalado vai pro
      // login; navegador vai pra página de baixar (com o aviso).
      const destination = signOutDestination();
      await detachPushSubscription();
      clearMovahSessionState();
      await supabase.auth.signOut().catch(() => undefined);
      window.location.replace(
        destination === "/login" ? "/login?conta-excluida=1" : "/?conta-excluida=1",
      );
    } catch (err) {
      onError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="list">
      <section className="card panel">
        <h1>Configurações da conta</h1>
        <form className="form" onSubmit={saveProfile}>
          <div className="row"><Avatar profile={me} size={72} /><div className="grow settings-profile-summary"><strong><ProfileName profile={me}>@{me.username}</ProfileName></strong><div className="muted"><ProfileName profile={me}>{me.display_name}</ProfileName></div></div></div>
          <MediaPicker
            label="Foto de perfil"
            frameAspect={1}
            roundFrame
            frameTitle="Enquadre sua foto de perfil"
            frameConfirmLabel="Usar esta foto"
            files={avatarFiles}
            onChange={(next) => setAvatar(next[0] ?? null)}
            allowPhoto
            allowVideo={false}
            maxSizeMb={10}
            disabled={busy}
            onError={onError}
          />
          <div className="form-row">
            <label>Nome<input required value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></label>
            <label>Nome de usuário<input required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></label>
          </div>
          <label>Bio<textarea rows={4} maxLength={300} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} /></label>
          <div className="form-row">
            <label>Site<input type="url" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://..." /></label>
            <label>Meta fitness<input value={form.fitness_goal} onChange={(e) => setForm({ ...form, fitness_goal: e.target.value })} placeholder="Ex.: ganhar massa muscular" /></label>
          </div>
          <label>Como você se identifica (opcional)
            <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              <option value="">Prefiro não informar</option>
              <option value="male">Homem</option>
              <option value="female">Mulher</option>
              <option value="other">Outro</option>
            </select>
            <span className="muted small">Ajuda a mostrar ofertas certas pra você. Pode deixar em branco.</span>
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={form.is_private} onChange={(e) => setForm({ ...form, is_private: e.target.checked })} />
            Perfil privado (novos seguidores precisam da sua aprovação)
          </label>
          <p className="muted small" style={{ margin: 0 }}>
            Com perfil privado, suas publicações e até registros de evolução
            marcados como “todo mundo” ficam só para seguidores aceitos.
            Evolução privada continua só sua, sempre.
          </p>
          {me.is_private && !form.is_private && (
            <p className="notice" role="alert" style={{ margin: 0 }}>
              Atenção: ao salvar com o perfil aberto, seus registros de
              evolução marcados como “todo mundo” passam a ser vistos por
              toda a Movah. Vamos pedir sua confirmação antes de salvar.
            </p>
          )}
          <h2>Cor do aplicativo</h2>
          <p className="muted small" style={{ margin: 0 }}>
            Escolha a cor do fundo, dos cards, do menu e da barra de cima.
            Aplica na hora e fica salva na sua conta.
          </p>
          <div className="theme-swatches" role="radiogroup" aria-label="Cor do aplicativo">
            {THEME_PRESETS.map((preset) => {
              const vars = presetThemeVars(preset);
              const selected = settings.theme === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`theme-swatch${selected ? " selected" : ""}`}
                  onClick={() => void chooseTheme(preset.id)}
                >
                  <span
                    className="theme-swatch-preview"
                    style={{ background: `linear-gradient(135deg, ${vars["--card-2"]}, ${vars["--bg"]})` }}
                  >
                    <span className="theme-swatch-dot" style={{ background: preset.base }} />
                  </span>
                  {preset.label}
                </button>
              );
            })}
          </div>
          <div className="theme-custom-row">
            <input
              type="color"
              aria-label="Cor personalizada"
              value={settings.theme.startsWith("custom:") ? settings.theme.slice("custom:".length) : "#7c3aed"}
              onChange={(e) => {
                const choice = `custom:${e.target.value}`;
                setSettings((current) => ({ ...current, theme: choice }));
                applyTheme(choice);
              }}
              onBlur={(e) => void chooseTheme(`custom:${e.target.value}`)}
            />
            <span className="muted small">
              Ou escolha uma cor sua{settings.theme.startsWith("custom:") ? " (em uso agora)" : ""}.
              O fundo fica escuro nessa cor, pra leitura continuar fácil.
            </span>
          </div>
          <h2>Notificações</h2>
          {!settingsLoaded && !settingsLoadFailed && <p className="muted small">Carregando suas configurações...</p>}
          {settingsLoadFailed && (
            <p className="muted small" role="alert">
              Não foi possível carregar suas configurações de notificação agora. Elas não serão alteradas ao salvar o perfil.
            </p>
          )}
          {([
            ["notify_likes", "Curtidas"],
            ["notify_comments", "Comentários"],
            ["notify_follows", "Novos seguidores e solicitações"],
            ["notify_messages", "Mensagens"],
          ] as const).map(([key, label]) => (
            <label className="checkbox" key={key}>
              <input type="checkbox" checked={settings[key]} disabled={!settingsLoaded} onChange={(e) => setSettings({ ...settings, [key]: e.target.checked })} />
              {label}
            </label>
          ))}
          <label className="checkbox">
            <input type="checkbox" checked={soundsOn} onChange={(e) => { setSoundsOn(e.target.checked); setNotificationSoundsEnabled(e.target.checked); }} />
            Sons do aplicativo (abrir e fechar a Movah e notificações: mensagem, curtida, comentário, seguidor)
          </label>
          <h2>Ouvindo agora</h2>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={settings.show_listening_presence}
              disabled={!settingsLoaded}
              onChange={(e) => setSettings({ ...settings, show_listening_presence: e.target.checked })}
            />
            Mostrar no meu perfil quando eu estiver ouvindo música ou podcast, ou assistindo ao Movah Play
          </label>
          <p className="muted small" style={{ margin: 0 }}>
            Quem tocar no selo da sua foto vê o que está tocando naquele momento e pode ouvir junto.
            Só o agora: nada fica guardado como histórico, e pausou, some.
          </p>
          <h2>Online agora</h2>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={settings.show_online_presence}
              disabled={!settingsLoaded}
              onChange={(e) => setSettings({ ...settings, show_online_presence: e.target.checked })}
            />
            Mostrar a bolinha verde quando eu estiver online na Movah
          </label>
          <p className="muted small" style={{ margin: 0 }}>
            A bolinha aparece só com o aplicativo aberto e some pouco depois de sair.
            Não mostramos o horário da última vez. Se você desligar, não aparece online
            e também não vê quem está online.
          </p>
          <div className="row">
            <button
              type="button" className="btn secondary small" disabled={!soundsOn}
              onClick={() => { unlockNotificationSounds(); playNotificationSound("message"); }}
            >
              <Icon name="volume" size={17} />Ouvir o som de mensagem
            </button>
            <span className="muted small">O volume máximo é o volume de mídia do aparelho.</span>
          </div>
          <PushSetup meId={me.id} onNotice={onNotice} onError={onError} />
          <div className="notice">A linha do tempo de evolução continua privada por padrão. O compartilhamento é definido registro a registro no seu perfil.</div>
          <button className="btn" disabled={busy}>{busy ? "Salvando..." : "Salvar configurações"}</button>
        </form>
      </section>

      <section className="card panel">
        <h2>Segurança</h2>
        <form className="form" onSubmit={changePassword}>
          {hasPassword === false && (
            <>
              <div className="notice">
                Você entra com Google e ainda não tem senha na Movah. Criar uma senha é opcional:
                ela adiciona outro jeito de entrar (e-mail e senha) à mesma conta. Guarde bem —
                quem tiver seu e-mail e essa senha entra na sua conta.
              </div>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={googlePasswordUnderstood}
                  onChange={(e) => setGooglePasswordUnderstood(e.target.checked)}
                />
                <span>Entendo e quero criar uma senha para entrar também com e-mail e senha.</span>
              </label>
            </>
          )}
          {hasPassword && (
            <PasswordField
              label="Senha atual"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />
          )}
          <PasswordField label={hasPassword === false ? "Criar senha" : "Nova senha"} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <PasswordField label="Confirmar nova senha" required minLength={8} value={passwordConfirm} onChange={(e) => setPasswordConfirm(e.target.value)} autoComplete="new-password" />
          <p className="muted small">
            Pelo menos 8 caracteres. Ao trocar, as outras sessões (outros aparelhos) são encerradas.
          </p>
          <button className="btn secondary" disabled={busy || hasPassword === null}>
            <Icon name="key" size={18} />{hasPassword === false ? "Criar senha" : "Alterar senha"}
          </button>
        </form>
      </section>

      <section className="card panel">
        <h2>Seus dados e documentos</h2>
        <Accordion
          title="O que vai no arquivo dos seus dados"
          summary="Um arquivo com os seus dados da Movah, pra guardar ou levar com você."
        >
          <p>
            Baixe um arquivo com perfil, publicações, comentários, curtidas,
            salvos, seguidores, bloqueios, evolução, dados de saúde (se você usa a área Saúde), matrículas, pedidos,
            pagamentos, notificações e mensagens das suas conversas. O arquivo
            declara o que ficou de fora e por quê. As fotos e vídeos em si não
            vão no arquivo.
          </p>
        </Accordion>
        <p className="notice">
          <strong>Arquivo sensível:</strong> ele junta sua saúde, evolução e
          mensagens num lugar só. Quem tiver o arquivo lê tudo isso — guarde
          em lugar seguro e não compartilhe.
        </p>
        {hasPassword && (
          <PasswordField
            label="Sua senha atual (para confirmar a exportação)"
            value={exportPassword}
            onChange={(e) => setExportPassword(e.target.value)}
            autoComplete="current-password"
          />
        )}
        {hasPassword === false && (
          <p className="muted small">Você entra com Google: a confirmação é a caixinha abaixo, na sua sessão ativa.</p>
        )}
        <label className="checkbox">
          <input type="checkbox" checked={exportUnderstood} onChange={(e) => setExportUnderstood(e.target.checked)} />
          <span>Entendo que o arquivo leva dados sensíveis meus e vou guardar em lugar seguro.</span>
        </label>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button className="btn secondary" onClick={exportData} disabled={busy || !exportUnderstood}><Icon name="download" size={18} />Exportar meus dados</button>
          <button className="btn danger" onClick={() => void onSignOut()}><Icon name="logout" size={18} />Sair da conta</button>
        </div>
        <p className="muted small legal-links" style={{ marginTop: "1rem" }}>
          <a href="/termos" target="_blank" rel="noreferrer">Termos de Uso</a>
          <a href="/privacidade" target="_blank" rel="noreferrer">Política de Privacidade</a>
          <a href="/regras" target="_blank" rel="noreferrer">Regras da Comunidade</a>
        </p>
      </section>

      <section className="card panel">
        <h2>Ser profissional na Movah</h2>
        <p className="muted">
          {me.professional_specialty
            ? `Você é profissional aprovado (${me.professional_specialty}). Gerencie sua página e seus serviços na aba Profissional do seu perfil.`
            : "Personal, nutricionista ou outra especialidade de saúde e bem-estar? Solicite sua página de profissional: com a aprovação da equipe Movah, seu perfil ganha o selo e você cadastra serviços com preço."}
        </p>
        <button type="button" className="btn secondary" onClick={onOpenProfessional}>
          <Icon name="briefcase" size={18} />
          {me.professional_specialty ? "Gerenciar minha página" : "Solicitar página de profissional"}
        </button>
      </section>

      <HealthSettingsSection me={me} onNotice={onNotice} onError={onError} onOpenHealth={onOpenHealth} />

      <section className="card panel">
        <h2>Excluir minha conta</h2>
        <p className="muted">
          <strong>Exclusão definitiva e irreversível.</strong> Exporte seus
          dados antes, se quiser guardar uma cópia.
        </p>
        <Accordion title="O que acontece com os meus dados">
          <p>
            Perfil, publicações, evolução, dados de saúde, mensagens e mídias
            são apagados. Pedidos e pagamentos que a lei obriga guardar ficam
            só como registro anonimizado de venda, sem identificar você.
          </p>
        </Accordion>
        {!deleteOpen ? (
          <button type="button" className="btn danger" onClick={() => setDeleteOpen(true)} disabled={busy}>
            Quero excluir minha conta
          </button>
        ) : (
          <form className="form" onSubmit={deleteAccount}>
            {deleteWarnings.map((warning) => (
              <p className="notice" role="alert" key={warning}>{warning}</p>
            ))}
            <label>
              Digite seu nome de usuário para confirmar (@{me.username})
              <input
                required
                value={deleteUsername}
                onChange={(e) => setDeleteUsername(e.target.value)}
                autoComplete="off"
                placeholder={me.username}
              />
            </label>
            {hasPassword && (
              <PasswordField
                label="Sua senha atual"
                required
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                autoComplete="current-password"
              />
            )}
            {hasPassword === false && (
              <p className="muted small">Você entra com Google: a confirmação é pelo nome de usuário acima, na sua sessão ativa.</p>
            )}
            <label className="checkbox">
              <input type="checkbox" checked={deleteUnderstood} onChange={(e) => setDeleteUnderstood(e.target.checked)} />
              <span>Entendo que a exclusão é definitiva e não dá para recuperar a conta nem o conteúdo.</span>
            </label>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <button
                className="btn danger"
                disabled={busy || deleteUsername.trim().replace(/^@/, "") !== me.username || !deleteUnderstood}
              >
                {busy ? "Excluindo..." : "Excluir minha conta definitivamente"}
              </button>
              <button type="button" className="btn secondary" disabled={busy} onClick={() => setDeleteOpen(false)}>
                Cancelar
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
