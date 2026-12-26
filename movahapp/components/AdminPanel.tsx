"use client";

import { uploadMediaWithVariants, withVariantPaths } from "@/lib/mediaVariants";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Avatar, Empty, Loading, MediaOptimizeProgress, Modal, VideoThumb } from "@/components/ui";
import VideoCoverPicker from "@/components/VideoCoverPicker";
import { FramedFileInput } from "@/components/MediaEditor";
import { captureVideoFrame, optimizeMediaForUpload, withOptimizationNotice, type OptimizeProgress, type OptimizeResult } from "@/lib/mediaCompression";
import { AdminActivityFeed, AdminDashboard, AdminUserDirectory, downloadCsv } from "@/components/AdminInsights";
import { AdminReportsKanban, AdminSalesKanban } from "@/components/AdminCrm";
import AdminChallenges from "@/components/AdminChallenges";
import AdminProfessionals from "@/components/AdminProfessionals";
import AdminGame from "@/components/AdminGame";
import { AdminAudioManager } from "@/components/AudioModules";
import { IngredientEditor, type IngredientDraft } from "@/components/ShoppingList";
import { loadRecipeIngredients, saveRecipeIngredients, validateRecipeIngredients } from "@/lib/shoppingList";
import AdminMoreActions from "@/components/AdminMoreActions";
import { AdminAdsAndLeads } from "@/components/AdminSales";
import { Accordion } from "@/components/Accordion";
import {
  AudienceFields, audienceFromRow, audienceLabel, audiencePayload,
  EMPTY_AUDIENCE, useRelatedOptions, validateAudience,
  type AudienceFormValue,
} from "@/components/AudienceFields";
import { getProfiles, hydratePosts, loadProducts, loadPrograms, loadReports } from "@/lib/data";
import { formatDate, formatMoney, getSupabase, safeFileName, signedUrls, slugify, timeAgo } from "@/lib/supabase";
import { logAdminAction } from "@/lib/admin";
import { friendlyErrorMessage } from "@/lib/auth";
import { checkYouTubeVideo, parseYouTubeVideoId, youTubeThumbnailUrl } from "@/lib/youtube";
import { SignedImage } from "@/components/ui";
import {
  ORDER_BUYER_COLUMNS,
  PAYMENT_BUYER_COLUMNS,
  effectivePaymentStatus,
  formatWhatsappNumber,
  isPaymentPending,
  isValidSalesWhatsapp,
  isWhatsappSalesActive,
  loadPlatformSettings,
  orderShippingLabel,
  purchaseStatusLabel,
  shippingAddressLines,
} from "@/lib/commerce";
import { legalIdentityFromSettings, missingLegalIdentityFields } from "@/lib/legal";
import type {
  CommentRow,
  FulfillmentStatus,
  LessonContent,
  Order,
  OrderItem,
  Payment,
  PlatformSettings,
  Post,
  Product,
  ProductCategory,
  ProductVariant,
  Profile,
  ProgramLesson,
  ProgramModule,
  ReportRow,
  Story,
  TrainingProgram,
} from "@/lib/types";

function parseMoneyInputToCents(value: string): number {
  const digits = value.replace(/\D/g, "");
  return digits ? Number(digits) : 0;
}

/**
 * Valor em reais digitado livre: aceita "19,90", "19.90", "19,9",
 * "1.234,56" e "0". Retorna centavos ou null se não der para ler
 * com segurança (nunca transforma 19.90 em 1990).
 */
function parseReaisToCents(raw: string): number | null {
  const text = raw.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (!text || !/^[0-9.,]+$/.test(text)) return null;
  let normalized: string;
  if (text.includes(",") && text.includes(".")) {
    // 1.234,56: ponto é milhar, vírgula é decimal.
    if (!/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(text)) return null;
    normalized = text.replaceAll(".", "").replace(",", ".");
  } else if (text.includes(",")) {
    if (!/^\d+,\d{1,2}$/.test(text)) return null;
    normalized = text.replace(",", ".");
  } else if (text.includes(".")) {
    // 19.90 / 19.9: ponto decimal. Vários pontos = milhar sem centavos.
    if (/^\d+\.\d{1,2}$/.test(text)) {
      normalized = text;
    } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
      normalized = text.replaceAll(".", "");
    } else {
      return null;
    }
  } else {
    normalized = text;
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}
function formatMoneyInput(value: string): string {
  const cents = parseMoneyInputToCents(value);
  if (!cents) return "";
  return (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function lessonTypeLabelAdmin(type: string): string {
  return { video: "Vídeo", text: "Texto", workout: "Treino", live: "Ao vivo", recipe: "Receita" }[type] ?? "Aula";
}

/** Selo colorido e em linguagem simples da situação de programa/produto. */
function AdminUxStatusBadge({ status, long = false }: { status: string; long?: boolean }) {
  const info = {
    draft: { tone: "draft", label: "Rascunho", longLabel: "Rascunho · só você vê" },
    published: { tone: "published", label: "Publicado", longLabel: "Publicado · visível para todos" },
    active: { tone: "published", label: "À venda", longLabel: "À venda na loja · visível para todos" },
    archived: { tone: "archived", label: "Arquivado", longLabel: "Arquivado · fora do ar" },
  }[status] ?? { tone: "draft", label: status, longLabel: status };
  return <span className={`admin-ux-badge admin-ux-badge-${info.tone}`}>{long ? info.longLabel : info.label}</span>;
}

/** Passos visíveis do cadastro guiado; dá para voltar tocando num passo já feito. */
function AdminUxSteps({ steps, step, onStep }: { steps: string[]; step: number; onStep: (step: number) => void }) {
  return (
    <ol className="admin-ux-steps">
      {steps.map((label, index) => (
        <li key={label} className={`admin-ux-step${index === step ? " admin-ux-step-active" : ""}${index < step ? " admin-ux-step-done" : ""}`}>
          <button type="button" disabled={index > step} onClick={() => onStep(index)} aria-current={index === step ? "step" : undefined}>
            <span className="admin-ux-step-num" aria-hidden="true">{index < step ? "✓" : index + 1}</span> {label}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Prévia da foto/capa escolhida no aparelho, antes de salvar. */
function useAdminUxObjectUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!file) { setUrl(null); return; }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url;
}

function adminUxPriceLabel(value: string): string {
  const amount = Number(value.replace(",", "."));
  return Number.isFinite(amount) && amount > 0 ? formatMoney(Math.round(amount * 100), "BRL") : "Gratuito";
}

export type AdminSection = "dashboard" | "crm" | "users" | "content" | "official" | "challenges" | "marketing" | "programs" | "products" | "orders" | "reports" | "audit" | "audio" | "professionals" | "game";

/** Submenus dentro de Pedidos e Pix: configurações fora da lista de pedidos. */
export type OrdersSubmenu = "pedidos" | "pix" | "frete" | "lei";
export const ORDERS_SUBMENUS: Array<{ id: OrdersSubmenu; label: string; description: string }> = [
  { id: "pedidos", label: "Pedidos e solicitações", description: "Solicitações aguardando Pix e pedidos, com confirmação depois de conferir na conta." },
  { id: "pix", label: "Pix manual e WhatsApp", description: "WhatsApp de vendas, nome do recebedor do Pix e instruções para quem compra." },
  { id: "frete", label: "Frete e prazos", description: "Regra de frete da loja e prazos de preparação e entrega mostrados ao comprador." },
  { id: "lei", label: "Identidade do vendedor e lei", description: "Quem vende na Movah e o canal do encarregado de dados (DPO), como pede a lei." },
];

function errorMessage(err: unknown): string {
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

/** Admin focado por aparelho: celular (≤900px) sem Kanban/CRM largo. */
function useIsMobileAdmin(): boolean {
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
  return isMobile;
}

export default function AdminPanel({
  me,
  section,
  ordersSubmenu = "pedidos",
  onOpenOrdersSubmenu,
  onSectionChange,
  globalQuery,
  onNotice,
  onError,
  onOpenProfile,
}: {
  me: Profile;
  section: AdminSection;
  ordersSubmenu?: OrdersSubmenu;
  onOpenOrdersSubmenu?: (submenu: OrdersSubmenu) => void;
  onSectionChange: (section: AdminSection) => void;
  globalQuery: string;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
  onOpenProfile: (id: string) => void;
}) {
  const isAdmin = me.role === "admin";
  const isMobile = useIsMobileAdmin();
  const tab = section;
  const setTab = onSectionChange;
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [programs, setPrograms] = useState<TrainingProgram[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [officialPosts, setOfficialPosts] = useState<Post[]>([]);
  const [contentPosts, setContentPosts] = useState<Post[]>([]);
  const [contentStories, setContentStories] = useState<Story[]>([]);
  const [contentComments, setContentComments] = useState<CommentRow[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [salesSettings, setSalesSettings] = useState<PlatformSettings | null>(null);
  const [editingUser, setEditingUser] = useState<Profile | null>(null);
  const [userForm, setUserForm] = useState({
    username: "", display_name: "", bio: "", website: "", fitness_goal: "",
    is_private: false, role: "user" as Profile["role"], is_suspended: false,
  });
  const [deletingUser, setDeletingUser] = useState<Profile | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reportsView, setReportsView] = useState<"kanban" | "list">("kanban");

  // Carrega por seção: abrir o Admin não baixa pedidos, conteúdo,
  // denúncias e catálogo de uma vez. Cada grupo carrega quando a seção
  // dele abre (e recarrega depois de uma ação naquela seção).
  const [limits, setLimits] = useState({ reports: 300, content: 100, official: 100, sales: 300 });
  const loadedGroupsRef = useRef(new Set<string>());
  const tabRef = useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);

  const groupsForTab = useCallback((target: AdminSection): string[] => {
    switch (target) {
      case "dashboard": return isAdmin ? ["sales", "reports"] : [];
      case "crm":
      case "orders": return ["sales"];
      case "reports": return ["reports"];
      case "content": return ["content"];
      case "official": return ["official", "catalog"];
      case "programs":
      case "products": return ["catalog"];
      default: return [];
    }
  }, [isAdmin]);

  const loadGroups = useCallback(async (groups: string[], currentLimits = limits) => {
    if (!groups.length) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const supabase = getSupabase();
      const jobs: Array<PromiseLike<void>> = [];

      if (groups.includes("reports")) {
        jobs.push(loadReports(currentLimits.reports).then((rows) => setReports(rows)));
      }
      if (groups.includes("catalog") && isAdmin) {
        jobs.push(Promise.all([
          loadPrograms(me.id),
          loadProducts(),
          supabase.from("product_categories").select("*").order("position"),
        ]).then(([programRows, productRows, categoryResult]) => {
          if (categoryResult.error) throw categoryResult.error;
          setPrograms(programRows);
          setProducts(productRows);
          setCategories((categoryResult.data ?? []) as ProductCategory[]);
        }));
      }
      if (groups.includes("official") && isAdmin) {
        jobs.push(
          supabase.from("posts").select("*").eq("is_official", true)
            .order("is_pinned", { ascending: false })
            .order("promotion_priority", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(currentLimits.official)
            .then(async ({ data, error }) => {
              if (error) throw error;
              setOfficialPosts(await hydratePosts((data ?? []) as Post[], me.id));
            }),
        );
      }
      if (groups.includes("content")) {
        jobs.push(Promise.all([
          supabase.from("posts").select("*").order("created_at", { ascending: false })
            .limit(currentLimits.content)
            .then(async ({ data, error }) => {
              if (error) throw error;
              return hydratePosts((data ?? []) as Post[], me.id);
            }),
          supabase.from("stories").select("*").order("created_at", { ascending: false }).limit(currentLimits.content),
          supabase.from("comments").select("*").order("created_at", { ascending: false }).limit(currentLimits.content),
        ]).then(async ([allPostRows, storyResult, commentResult]) => {
          if (storyResult.error) throw storyResult.error;
          if (commentResult.error) throw commentResult.error;
          const storyRows = (storyResult.data ?? []) as Story[];
          const commentRows = (commentResult.data ?? []) as CommentRow[];
          const [storyAuthors, storyUrls, commentAuthors] = await Promise.all([
            getProfiles(storyRows.map((story) => story.author_id)),
            signedUrls("story-media", storyRows.map((story) => story.storage_path)),
            getProfiles(commentRows.map((comment) => comment.author_id)),
          ]);
          setContentPosts(allPostRows);
          setContentStories(storyRows.map((story) => ({
            ...story,
            author: storyAuthors.get(story.author_id),
            url: storyUrls.get(story.storage_path) ?? null,
          })));
          setContentComments(commentRows.map((comment) => ({
            ...comment,
            author: commentAuthors.get(comment.author_id),
          })));
        }));
      }
      if (groups.includes("sales") && isAdmin) {
        jobs.push((async () => {
          await supabase.rpc("expire_manual_pix_requests");
          const [orderResult, paymentResult, settings] = await Promise.all([
            supabase.rpc("admin_list_orders", { p_limit: currentLimits.sales }).then(async (rpc) => {
              if (!rpc.error) return rpc;
              return supabase.from("orders").select(ORDER_BUYER_COLUMNS)
                .order("created_at", { ascending: false }).limit(currentLimits.sales);
            }),
            supabase.rpc("admin_list_payments", { p_limit: currentLimits.sales }).then(async (rpc) => {
              if (!rpc.error) return rpc;
              return supabase.from("payments").select(PAYMENT_BUYER_COLUMNS)
                .order("created_at", { ascending: false }).limit(currentLimits.sales);
            }),
            loadPlatformSettings(),
          ]);
          if (orderResult.error) throw orderResult.error;
          if (paymentResult.error) throw paymentResult.error;
          const orderRows = (orderResult.data ?? []) as Order[];
          const paymentRows = (paymentResult.data ?? []) as Payment[];
          const [buyerProfiles, orderItemsResult, paymentProgramsResult, paymentChallengesResult] = await Promise.all([
            getProfiles([
              ...orderRows.map((order) => order.user_id ?? ""),
              ...paymentRows.map((payment) => payment.user_id ?? ""),
            ]),
            orderRows.length
              ? supabase.from("order_items").select("*").in("order_id", orderRows.map((order) => order.id)).order("created_at")
              : Promise.resolve({ data: [], error: null }),
            paymentRows.some((payment) => payment.program_id)
              ? supabase.from("training_programs").select("id,title,duration_days")
                .in("id", [...new Set(paymentRows.map((payment) => payment.program_id).filter(Boolean) as string[])])
              : Promise.resolve({ data: [], error: null }),
            paymentRows.some((payment) => payment.challenge_id)
              ? supabase.from("challenges").select("id,title,duration_days")
                .in("id", [...new Set(paymentRows.map((payment) => payment.challenge_id).filter(Boolean) as string[])])
              : Promise.resolve({ data: [], error: null }),
          ]);
          if (orderItemsResult.error) throw orderItemsResult.error;
          if (paymentProgramsResult.error) throw paymentProgramsResult.error;
          const hydratedPayments = paymentRows.map((payment) => ({
            ...payment,
            buyer: payment.user_id ? buyerProfiles.get(payment.user_id) ?? null : null,
            program: (paymentProgramsResult.data ?? []).find(
              (program: { id: string }) => program.id === payment.program_id,
            ) ?? null,
            challenge: (paymentChallengesResult.data ?? []).find(
              (challenge: { id: string }) => challenge.id === payment.challenge_id,
            ) ?? null,
          }));
          setPayments(hydratedPayments);
          setSalesSettings(settings ?? null);
          setOrders(orderRows.map((order) => ({
            ...order,
            fulfillment_status: order.fulfillment_status ?? "not_started",
            buyer: order.user_id ? buyerProfiles.get(order.user_id) ?? null : null,
            items: ((orderItemsResult.data ?? []) as OrderItem[]).filter((item) => item.order_id === order.id),
            payments: hydratedPayments.filter((payment) => payment.order_id === order.id),
          })));
        })());
      }

      await Promise.all(jobs);
      for (const group of groups) loadedGroupsRef.current.add(group);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [isAdmin, limits, me.id, onError]);

  /** Recarrega só os dados da seção atual (depois de uma ação nela). */
  const load = useCallback(async () => {
    await loadGroups(groupsForTab(tabRef.current));
  }, [groupsForTab, loadGroups]);

  async function loadMoreAdmin(kind: keyof typeof limits) {
    const nextLimits = { ...limits, [kind]: limits[kind] + (kind === "content" || kind === "official" ? 100 : 300) };
    setLimits(nextLimits);
    const group = kind === "sales" ? "sales" : kind;
    await loadGroups([group], nextLimits);
  }

  // Ao abrir/trocar de seção, carrega só o que ela precisa e ainda não tem.
  useEffect(() => {
    const needed = groupsForTab(tab).filter((group) => !loadedGroupsRef.current.has(group));
    if (needed.length) {
      void loadGroups(needed);
    } else {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  async function logAction(
    action: string,
    targetType: string,
    targetId: string,
    details: Record<string, unknown> = {},
  ) {
    await logAdminAction(me.id, action, targetType, targetId, details);
  }

  async function updateReport(report: ReportRow, status: ReportRow["status"]) {
    setBusy(true);
    try {
      const { error } = await getSupabase().from("reports").update({
        status,
        reviewed_by: me.id,
        reviewed_at: new Date().toISOString(),
      }).eq("id", report.id);
      if (error) throw error;
      await logAction(`report_${status}`, report.target_type, report.target_id, { report_id: report.id });
      onNotice("Denúncia atualizada.");
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteReportedContent(report: ReportRow) {
    const tableByType: Record<string, string> = {
      post: "posts",
      comment: "comments",
      story: "stories",
    };
    const table = tableByType[report.target_type];
    if (!table) {
      onError("Este tipo de alvo não pode ser excluído por aqui. Use a aba Conteúdo, suspender perfil ou alterar o status do programa/produto.");
      return;
    }
    if (!window.confirm(report.target_type === "message"
      ? "Remover a mensagem denunciada para todos? Ela vira “mensagem apagada”, a mídia é removida e a ação fica auditada."
      : "Excluir definitivamente o conteúdo denunciado?")) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      if (report.target_type === "message") {
        const { data: mediaPath, error } = await supabase.rpc("moderate_reported_message", {
          target_message_id: report.target_id,
          target_report_id: report.id,
        });
        if (error) throw error;
        if (mediaPath) {
          await supabase.storage.from("message-media").remove(withVariantPaths([mediaPath as string]));
        }
        onNotice("Mensagem denunciada removida e denúncia resolvida.");
        await load();
        return;
      }
      let storageBucket = "";
      let storagePaths: string[] = [];
      if (report.target_type === "post") {
        const { data } = await supabase.from("post_media").select("storage_path").eq("post_id", report.target_id);
        storageBucket = "post-media";
        storagePaths = (data ?? []).map((item: { storage_path: string }) => item.storage_path);
      } else if (report.target_type === "story") {
        const { data } = await supabase.from("stories").select("storage_path").eq("id", report.target_id).maybeSingle();
        storageBucket = "story-media";
        storagePaths = data?.storage_path ? [data.storage_path] : [];
      }

      const { error } = await supabase.from(table).delete().eq("id", report.target_id);
      if (error) throw error;
      if (storageBucket && storagePaths.length) {
        await supabase.storage.from(storageBucket).remove(withVariantPaths(storagePaths));
      }
      await logAction("delete_reported_content", report.target_type, report.target_id, { report_id: report.id });
      await updateReport(report, "resolved");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function updateUser(user: Profile, patch: Partial<Profile>, action = "update_user") {
    if (!isAdmin) return;
    if (user.id === me.id && (patch.role !== undefined || patch.is_suspended !== undefined)) {
      onError("Você não pode alterar o próprio papel ou suspender a própria conta.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await getSupabase().from("profiles").update(patch).eq("id", user.id);
      if (error) throw error;
      await logAction(action, "profile", user.id, {
        username: user.username,
        changed_fields: Object.keys(patch),
        role: patch.role,
        is_suspended: patch.is_suspended,
      });
      onNotice(`Usuário @${patch.username ?? user.username} atualizado.`);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function startEditUser(user: Profile) {
    setEditingUser(user);
    setUserForm({
      username: user.username,
      display_name: user.display_name,
      bio: user.bio,
      website: user.website ?? "",
      fitness_goal: user.fitness_goal ?? "",
      is_private: user.is_private,
      role: user.role,
      is_suspended: user.is_suspended,
    });
  }

  async function saveUser(event: FormEvent) {
    event.preventDefault();
    if (!editingUser) return;
    const patch: Partial<Profile> = {
      username: userForm.username.trim().toLowerCase().replace(/^@/, ""),
      display_name: userForm.display_name.trim(),
      bio: userForm.bio,
      website: userForm.website.trim() || null,
      fitness_goal: userForm.fitness_goal.trim() || null,
      is_private: userForm.is_private,
    };
    if (editingUser.id !== me.id) {
      patch.role = userForm.role;
      patch.is_suspended = userForm.is_suspended;
    }
    await updateUser(editingUser, patch, "admin_edit_user");
    setEditingUser(null);
  }

  async function deleteUser(event: FormEvent) {
    event.preventDefault();
    if (!deletingUser || !isAdmin) return;
    if (deleteConfirmation.trim().replace(/^@/, "") !== deletingUser.username) {
      onError("Digite exatamente o nome de usuário para confirmar.");
      return;
    }
    setBusy(true);
    try {
      const { data: sessionData, error: sessionError } = await getSupabase().auth.getSession();
      if (sessionError) throw sessionError;
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Sua sessão expirou. Entre novamente.");

      const response = await fetch(`/api/admin/users/${deletingUser.id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          confirmationUsername: deleteConfirmation,
          reason: deleteReason,
        }),
      });
      const payload = await response.json().catch(() => ({})) as {
        error?: string;
        warnings?: string[];
      };
      if (!response.ok) {
        throw new Error(payload.error || "Não foi possível excluir o usuário.");
      }
      onNotice(
        payload.warnings?.length
          ? `Usuário @${deletingUser.username} excluído. Avisos: ${payload.warnings.join(" ")}`
          : `Usuário @${deletingUser.username} excluído definitivamente.`,
      );
      setDeletingUser(null);
      setDeleteConfirmation("");
      setDeleteReason("");
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const visibleReports = reports.filter((report) => {
    const query = globalQuery.trim().toLowerCase().replace(/^@/, "");
    if (!query) return true;
    return [
      report.id, report.reason, report.details, report.target_type, report.target_id,
      report.status, report.reporter?.username, report.reporter?.display_name,
    ].some((value) => value?.toLowerCase().includes(query));
  });

  function exportOrdersCsv() {
    // Uma linha por compra: pedido da loja e seu pagamento são a
    // mesma venda, não duas. Pedido sem pagamento entra sozinho.
    const paidOrderIds = new Set(payments.map((payment) => payment.order_id).filter(Boolean));
    const rows = [
      ...payments.map((payment) => {
        const order = payment.order_id ? orders.find((item) => item.id === payment.order_id) : undefined;
        return [
          payment.program_id ? "programa" : "pedido_loja",
          payment.request_code ?? order?.request_code,
          payment.buyer?.username ?? order?.buyer?.username,
          payment.status,
          order?.fulfillment_status ?? "",
          payment.amount_cents, payment.currency, payment.created_at, payment.confirmed_at,
        ];
      }),
      ...orders.filter((order) => !paidOrderIds.has(order.id)).map((order) => [
        "pedido_loja_sem_pagamento", order.request_code, order.buyer?.username, order.status,
        order.fulfillment_status, order.total_cents, order.currency, order.created_at, order.confirmed_at,
      ]),
    ];
    downloadCsv(
      `movah-pedidos-pix-${new Date().toISOString().slice(0, 10)}.csv`,
      ["tipo", "codigo", "comprador", "status", "operacao", "valor_centavos", "moeda", "criado_em", "confirmado_em"],
      rows,
    );
    onNotice(`Planilha de pedidos/Pix exportada com ${rows.length} compra(s), sem duplicar pedido e pagamento.`);
  }

  return (
    <div className="list admin-panel-content">
      {loading && tab !== "dashboard" && tab !== "users" && tab !== "audit" && (
        <Loading inline text="Carregando esta seção..." />
      )}

      {!loading && tab === "reports" && reports.length >= limits.reports && (
        <div className="notice" role="status">
          Mostrando as {limits.reports} denúncias mais recentes — pode haver mais antigas.{" "}
          <button type="button" className="btn secondary small" onClick={() => void loadMoreAdmin("reports")}>
            Carregar mais denúncias
          </button>
        </div>
      )}
      {!loading && tab === "content" && (contentPosts.length >= limits.content || contentStories.length >= limits.content || contentComments.length >= limits.content) && (
        <div className="notice" role="status">
          Mostrando os {limits.content} itens mais recentes de cada tipo — pode haver mais antigos.{" "}
          <button type="button" className="btn secondary small" onClick={() => void loadMoreAdmin("content")}>
            Carregar mais conteúdo
          </button>
        </div>
      )}
      {!loading && tab === "official" && officialPosts.length >= limits.official && (
        <div className="notice" role="status">
          Mostrando as {limits.official} publicações oficiais mais recentes — pode haver mais antigas.{" "}
          <button type="button" className="btn secondary small" onClick={() => void loadMoreAdmin("official")}>
            Carregar mais oficiais
          </button>
        </div>
      )}
      {!loading && (tab === "orders" || tab === "crm") && (orders.length >= limits.sales || payments.length >= limits.sales) && (
        <div className="notice" role="status">
          Mostrando os {limits.sales} pedidos/solicitações mais recentes — pode haver mais antigos.{" "}
          <button type="button" className="btn secondary small" onClick={() => void loadMoreAdmin("sales")}>
            Carregar mais pedidos
          </button>
        </div>
      )}

      {isAdmin && tab === "dashboard" && !loading && salesSettings?.sales_whatsapp_enabled && !salesSettings?.pix_recipient_name?.trim() && (
        <div className="notice" role="alert">
          <strong>Vendas pausadas: falta o nome do recebedor do Pix.</strong>{" "}
          Sem esse nome cadastrado, novas solicitações não são criadas, porque o
          comprador precisa conferir no banco quem recebe antes de pagar
          (aviso anti-golpe). Cadastre em Pedidos e Pix para reativar.{" "}
          <button type="button" className="btn small" style={{ marginLeft: ".5rem" }} onClick={() => onOpenOrdersSubmenu ? onOpenOrdersSubmenu("pix") : setTab("orders")}>
            Configurar recebedor do Pix
          </button>
        </div>
      )}

      {isAdmin && tab === "dashboard" && !loading && payments.some((payment) => isPaymentPending(payment) && payment.buyer_paid_reported_at) && (
        <div className="notice" role="alert">
          <strong>
            {payments.filter((payment) => isPaymentPending(payment) && payment.buyer_paid_reported_at).length}{" "}
            comprador(es) avisaram que já pagaram.
          </strong>{" "}
          Confira o Pix na sua conta e confirme em Pedidos e Pix.{" "}
          <button type="button" className="btn small" style={{ marginLeft: ".5rem" }} onClick={() => setTab("orders")}>
            Conferir e confirmar
          </button>
        </div>
      )}

      {isAdmin && tab === "dashboard" && !loading && missingLegalIdentityFields(legalIdentityFromSettings(salesSettings)).length > 0 && (
        <div className="notice" role="alert">
          <strong>Identidade do vendedor incompleta (lei):</strong>{" "}
          falta preencher {missingLegalIdentityFields(legalIdentityFromSettings(salesSettings)).join(", ")}.
          Esses dados aparecem nos Termos, na Privacidade e na loja.{" "}
          <button type="button" className="btn small" style={{ marginLeft: ".5rem" }} onClick={() => onOpenOrdersSubmenu ? onOpenOrdersSubmenu("lei") : setTab("orders")}>
            Preencher identidade e lei
          </button>
        </div>
      )}

      {isAdmin && tab === "dashboard" && (isMobile ? (
        <AdminMobileDashboard
          payments={payments}
          reports={reports}
          partial={payments.length >= limits.sales || reports.length >= limits.reports}
          settings={salesSettings}
          loading={loading}
          onNavigate={setTab}
        />
      ) : (
        <AdminDashboard
          onNavigate={setTab}
          onOpenUser={onOpenProfile}
          onError={onError}
        />
      ))}

      {!loading && isAdmin && tab === "official" && (
        <AdminOfficialPosts
          me={me}
          globalQuery={globalQuery}
          posts={officialPosts}
          programs={programs}
          products={products}
          reload={load}
          onNotice={onNotice}
          onError={onError}
        />
      )}

      {!loading && tab === "content" && (
        <AdminContent
          me={me}
          globalQuery={globalQuery}
          posts={contentPosts}
          stories={contentStories}
          comments={contentComments}
          reload={load}
          onOpenProfile={onOpenProfile}
          onNotice={onNotice}
          onError={onError}
        />
      )}

      {!loading && tab === "reports" && (
        <div className="list">
          {!isMobile && (
          <div className="row admin-view-toggle">
            <label className="admin-filter-select">
              Visualização
              <select
                value={reportsView}
                onChange={(event) => setReportsView(event.target.value as "kanban" | "list")}
              >
                <option value="kanban">Quadros (arrastar os cards)</option>
                <option value="list">Lista</option>
              </select>
            </label>
          </div>
          )}

          {!isMobile && reportsView === "kanban" ? (
            <AdminReportsKanban
              reports={reports}
              globalQuery={globalQuery}
              busy={busy}
              onUpdate={updateReport}
              onDeleteContent={deleteReportedContent}
              onOpenProfile={onOpenProfile}
              onOpenContent={() => setTab("content")}
            />
          ) : (
            <section className="list">
              {visibleReports.length === 0 && <Empty title="Nenhuma denúncia neste filtro"><p>Denúncias dos usuários aparecerão aqui. Limpe a busca global para ver todas.</p></Empty>}
              {visibleReports.map((report) => (
                <article className="card panel" key={report.id}>
                  <div className="row" style={{ flexWrap: "wrap" }}>
                    <strong>{report.reason}</strong>
                    <span className="badge">{report.target_type}</span>
                    <span className="badge green">{report.status}</span>
                    <span className="muted small">{timeAgo(report.created_at)} · por @{report.reporter?.username ?? "usuario"}</span>
                  </div>
                  <p className="muted small">Alvo: {report.target_id}</p>
                  {report.details && <p>{report.details}</p>}
                  <div className="row" style={{ flexWrap: "wrap" }}>
                    <button className="btn small" disabled={busy} onClick={() => void updateReport(report, "resolved")}>Resolver</button>
                    <AdminMoreActions>
                      <button className="btn secondary small" disabled={busy} onClick={() => void updateReport(report, "reviewing")}>Marcar em análise</button>
                      <button className="btn secondary small" disabled={busy} onClick={() => void updateReport(report, "dismissed")}>Descartar denúncia</button>
                      {["post", "comment", "story", "message"].includes(report.target_type) && (
                        <button className="btn danger small" disabled={busy} onClick={() => void deleteReportedContent(report)}>Excluir conteúdo</button>
                      )}
                      {report.target_type === "profile" && (
                        <button className="btn secondary small" onClick={() => onOpenProfile(report.target_id)}>Ver perfil</button>
                      )}
                      {["post", "comment", "story"].includes(report.target_type) && (
                        <button className="btn secondary small" onClick={() => setTab("content")}>Abrir em Conteúdo</button>
                      )}
                    </AdminMoreActions>
                  </div>
                </article>
              ))}
            </section>
          )}
        </div>
      )}

      {isAdmin && tab === "users" && (
        <AdminUserDirectory
          me={me}
          globalQuery={globalQuery}
          busy={busy}
          onOpenProfile={onOpenProfile}
          onEditUser={startEditUser}
          onDeleteUser={(user) => {
            setDeletingUser(user);
            setDeleteConfirmation("");
            setDeleteReason("");
          }}
          onUpdateUser={updateUser}
          onError={onError}
          onNotice={onNotice}
        />
      )}

      {tab === "audit" && (
        <AdminActivityFeed
          isAdmin={isAdmin}
          globalQuery={globalQuery}
          onOpenUser={onOpenProfile}
          onError={onError}
          onNotice={onNotice}
        />
      )}

      {isAdmin && tab === "challenges" && (
        <AdminChallenges me={me} globalQuery={globalQuery} onNotice={onNotice} onError={onError} />
      )}
      {isAdmin && tab === "audio" && (
        <AdminAudioManager onNotice={onNotice} onError={onError} />
      )}
      {isAdmin && tab === "professionals" && (
        <AdminProfessionals
          globalQuery={globalQuery}
          onNotice={onNotice}
          onError={onError}
          onOpenProfile={onOpenProfile}
        />
      )}
      {isAdmin && tab === "game" && (
        <AdminGame me={me} globalQuery={globalQuery} onNotice={onNotice} onError={onError} />
      )}
      {isAdmin && tab === "marketing" && (
        <AdminAdsAndLeads me={me} globalQuery={globalQuery} onNotice={onNotice} onError={onError} />
      )}
      {!loading && isAdmin && tab === "programs" && (
        <AdminPrograms me={me} globalQuery={globalQuery} programs={programs} reload={load} onNotice={onNotice} onError={onError} />
      )}
      {!loading && isAdmin && tab === "products" && (
        <AdminProducts me={me} globalQuery={globalQuery} products={products} categories={categories} reload={load} onNotice={onNotice} onError={onError} />
      )}

      {!loading && isAdmin && (tab === "orders" || tab === "crm") && (
        <>
          <div className="row admin-orders-toolbar">
            <div className="grow">
              <p className="muted small">
                {!isMobile && tab === "crm"
                  ? "Kanban de vendas do WhatsApp Business. Confirmar Pix continua exigindo conferir o dinheiro na conta."
                  : "Confirme somente depois de conferir o Pix na conta."}
              </p>
            </div>
            {!isMobile && (
              <button className="btn secondary small" onClick={exportOrdersCsv}>Exportar planilha</button>
            )}
          </div>
          <AdminOrders
            submenu={ordersSubmenu}
            onSubmenuChange={(sub) => onOpenOrdersSubmenu ? onOpenOrdersSubmenu(sub) : setTab("orders")}
            me={me}
            view={!isMobile && tab === "crm" ? "crm" : "orders"}
            globalQuery={globalQuery}
            orders={orders}
            payments={payments}
            settings={salesSettings}
            reload={load}
            onNavigate={setTab}
            onNotice={onNotice}
            onError={onError}
          />
        </>
      )}

      {editingUser && (
        <Modal title={`Editar @${editingUser.username}`} onClose={() => setEditingUser(null)} wide>
          <form className="form" onSubmit={saveUser}>
            <div className="form-row">
              <label>Nome de usuário
                <input required pattern="[a-z0-9_.]{3,30}" value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} />
              </label>
              <label>Nome exibido
                <input required maxLength={80} value={userForm.display_name} onChange={(e) => setUserForm({ ...userForm, display_name: e.target.value })} />
              </label>
            </div>
            <label>Bio<textarea rows={4} maxLength={300} value={userForm.bio} onChange={(e) => setUserForm({ ...userForm, bio: e.target.value })} /></label>
            <div className="form-row">
              <label>Site<input type="url" value={userForm.website} onChange={(e) => setUserForm({ ...userForm, website: e.target.value })} placeholder="https://..." /></label>
              <label>Meta fitness<input maxLength={120} value={userForm.fitness_goal} onChange={(e) => setUserForm({ ...userForm, fitness_goal: e.target.value })} /></label>
            </div>
            <div className="form-row">
              <label>Papel
                <select
                  value={userForm.role}
                  disabled={editingUser.id === me.id}
                  onChange={(e) => setUserForm({ ...userForm, role: e.target.value as Profile["role"] })}
                >
                  <option value="user">Usuário</option>
                  <option value="moderator">Moderador</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
              <label className="checkbox">
                <input type="checkbox" checked={userForm.is_private} onChange={(e) => setUserForm({ ...userForm, is_private: e.target.checked })} />
                Perfil privado
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={userForm.is_suspended}
                  disabled={editingUser.id === me.id}
                  onChange={(e) => setUserForm({ ...userForm, is_suspended: e.target.checked })}
                />
                Conta suspensa
              </label>
            </div>
            <div className="row">
              <button className="btn" disabled={busy}>{busy ? "Salvando..." : "Salvar usuário"}</button>
              <button type="button" className="btn secondary" onClick={() => setEditingUser(null)}>Cancelar</button>
              <button type="button" className="btn secondary" onClick={() => { setEditingUser(null); onOpenProfile(editingUser.id); }}>Ver perfil</button>
            </div>
          </form>
        </Modal>
      )}

      {deletingUser && (
        <Modal title={`Excluir @${deletingUser.username} definitivamente`} onClose={() => setDeletingUser(null)} wide>
          <form className="form" onSubmit={deleteUser}>
            <div className="error">
              Esta ação exclui a conta e tudo dela: perfil, publicações, stories,
              mensagens, evolução, matrículas e carrinho. Pedidos e pagamentos ficam
              guardados sem identificar a pessoa, como a lei pede. Não há desfazer.
            </div>
            <label>
              Digite exatamente <strong>{deletingUser.username}</strong> para confirmar
              <input
                required
                autoComplete="off"
                value={deleteConfirmation}
                onChange={(e) => setDeleteConfirmation(e.target.value)}
                placeholder={deletingUser.username}
              />
            </label>
            <label>
              Motivo administrativo (opcional, fica na auditoria)
              <textarea rows={3} maxLength={500} value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} />
            </label>
            <div className="row">
              <button
                className="btn danger"
                disabled={busy || deleteConfirmation.trim().replace(/^@/, "") !== deletingUser.username}
              >
                {busy ? "Excluindo..." : "Excluir usuário definitivamente"}
              </button>
              <button type="button" className="btn secondary" disabled={busy} onClick={() => setDeletingUser(null)}>Cancelar</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

/**
 * Dashboard do Admin no celular: números grandes, alertas e ações rápidas.
 * Mesmos dados reais já carregados pelo AdminPanel — nenhuma regra nova.
 * Confirmar Pix continua na lista de Pedidos, com a confirmação explícita
 * de que conferiu o dinheiro na conta.
 */
function AdminMobileDashboard({
  payments, reports, settings, loading, partial, onNavigate,
}: {
  payments: Payment[];
  reports: ReportRow[];
  partial?: boolean;
  settings: PlatformSettings | null;
  loading: boolean;
  onNavigate: (section: AdminSection) => void;
}) {
  const [usersCount, setUsersCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { count } = await getSupabase()
        .from("profiles")
        .select("id", { count: "exact", head: true });
      if (!cancelled) setUsersCount(count ?? null);
    })();
    return () => { cancelled = true; };
  }, []);

  const manual = payments.filter((p) => p.provider === "manual_whatsapp");
  const pending = manual
    .filter((p) => isPaymentPending(p))
    .sort((a, b) => Number(Boolean(b.buyer_paid_reported_at)) - Number(Boolean(a.buyer_paid_reported_at)));
  const reportedPaid = pending.filter((p) => p.buyer_paid_reported_at);
  const pendingCents = pending.reduce((sum, p) => sum + p.amount_cents, 0);
  const revenueCents = manual
    .filter((p) => p.status === "approved")
    .reduce((sum, p) => sum + p.amount_cents, 0);
  const openReports = reports.filter((r) => r.status === "open" || r.status === "reviewing");
  const [now] = useState(() => Date.now());
  const oldPending = pending.filter(
    (p) => now - new Date(p.created_at).getTime() > 24 * 60 * 60 * 1000,
  );
  const salesActive = isWhatsappSalesActive(settings);

  if (loading) return <Loading inline text="Carregando dashboard..." />;

  return (
    <div className="list admin-mobile-dashboard">
      {partial && (
        <div className="notice" role="status">
          Números parciais: calculados sobre as solicitações e denúncias mais
          recentes carregadas aqui. O total completo está no Admin no computador.
        </div>
      )}
      <section className="admin-mobile-stats" aria-label="Números principais">
        <div className="card admin-mobile-stat">
          <span>Usuários</span>
          <strong>{usersCount ?? "—"}</strong>
        </div>
        <button type="button" className="card admin-mobile-stat alert" onClick={() => onNavigate("orders")}>
          <span>Aguardando Pix</span>
          <strong>{pending.length}</strong>
          <small>
            {formatMoney(pendingCents)}
            {reportedPaid.length ? ` · ${reportedPaid.length} já pagou` : ""}
          </small>
        </button>
        <div className="card admin-mobile-stat">
          <span>Receita confirmada</span>
          <strong className="money">{formatMoney(revenueCents)}</strong>
        </div>
        <button type="button" className="card admin-mobile-stat alert" onClick={() => onNavigate("reports")}>
          <span>Denúncias abertas</span>
          <strong>{openReports.length}</strong>
        </button>
      </section>

      {(oldPending.length > 0 || openReports.length > 0 || !salesActive || reportedPaid.length > 0 || (salesActive && !settings?.pix_recipient_name)) && (
        <section className="card panel admin-mobile-alerts" aria-label="Alertas">
          <h2>Alertas</h2>
          {reportedPaid.length > 0 && (
            <button type="button" className="admin-mobile-alert" onClick={() => onNavigate("orders")}>
              💸 {reportedPaid.length} comprador(es) avisaram que já pagaram — conferir na conta e confirmar.
            </button>
          )}
          {salesActive && !settings?.pix_recipient_name && (
            <button type="button" className="admin-mobile-alert" onClick={() => onNavigate("orders")}>
              🛡️ Nome do recebedor do Pix não configurado — cadastrar em Pedidos e Pix (anti-golpe).
            </button>
          )}
          {oldPending.length > 0 && (
            <button type="button" className="admin-mobile-alert" onClick={() => onNavigate("orders")}>
              {oldPending.length} Pix aguardando há mais de 24h — conferir e confirmar ou cancelar.
            </button>
          )}
          {openReports.length > 0 && (
            <button type="button" className="admin-mobile-alert" onClick={() => onNavigate("reports")}>
              🚩 {openReports.length} denúncia(s) esperando análise.
            </button>
          )}
          {!salesActive && (
            <button type="button" className="admin-mobile-alert" onClick={() => onNavigate("orders")}>
              💬 Vendas pelo WhatsApp ainda não ativadas — cadastrar o número em Pedidos e Pix.
            </button>
          )}
        </section>
      )}

      <section className="admin-mobile-actions" aria-label="Ações rápidas">
        <button type="button" className="btn admin-mobile-action" onClick={() => onNavigate("orders")}>
          Confirmar Pix aguardando{pending.length ? ` (${pending.length})` : ""}
        </button>
        <button type="button" className="btn secondary admin-mobile-action" onClick={() => onNavigate("reports")}>
          Ver denúncias{openReports.length ? ` (${openReports.length})` : ""}
        </button>
        <button type="button" className="btn secondary admin-mobile-action" onClick={() => onNavigate("users")}>
          Usuários
        </button>
        <button type="button" className="btn secondary admin-mobile-action" onClick={() => onNavigate("content")}>
          Conteúdo
        </button>
      </section>

      {pending.length > 0 && (
        <section className="list" aria-label="Pix aguardando">
          <h2 className="admin-mobile-heading">Pix aguardando confirmação</h2>
          {pending.slice(0, 5).map((payment) => (
            <article className="card panel admin-mobile-card" key={payment.id}>
              <div className="grow">
                <strong className="purchase-code">{payment.request_code}</strong>
                <div className="muted small">
                  {payment.buyer ? `@${payment.buyer.username}` : "Comprador (conta excluída)"}
                  {payment.challenge ? ` · Desafio: ${payment.challenge.title}` : payment.program ? ` · ${payment.program.title}` : payment.professional_service_id ? ` · Serviço: ${payment.professional_service_title ?? ""} de @${payment.professional_username ?? ""}` : " · Pedido da loja"}
                  {" · "}{timeAgo(payment.created_at)}
                  {payment.buyer_paid_reported_at
                    ? " · 💸 comprador avisou que já pagou"
                    : ""}
                </div>
              </div>
              <strong className="admin-mobile-amount">{formatMoney(payment.amount_cents, payment.currency)}</strong>
            </article>
          ))}
          <button type="button" className="btn admin-mobile-action" onClick={() => onNavigate("orders")}>
            Abrir pedidos pra conferir e confirmar
          </button>
          <p className="muted small">A confirmação pede que você tenha conferido o Pix na sua conta. Nada é liberado só pelo comprovante.</p>
        </section>
      )}
    </div>
  );
}

function toDateTimeLocal(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function officialStatus(post: Post): "active" | "scheduled" | "ended" {
  const now = Date.now();
  if (post.promotion_starts_at && new Date(post.promotion_starts_at).getTime() > now) return "scheduled";
  if (post.promotion_ends_at && new Date(post.promotion_ends_at).getTime() <= now) return "ended";
  return "active";
}

function AdminOfficialPosts({
  me, globalQuery, posts, programs, products, reload, onNotice, onError,
}: {
  me: Profile;
  globalQuery: string;
  posts: Post[];
  programs: TrainingProgram[];
  products: Product[];
  reload: () => Promise<void>;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [editing, setEditing] = useState<Post | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [covers, setCovers] = useState<Record<string, File>>({});
  const [busy, setBusy] = useState(false);
  const [optimizing, setOptimizing] = useState<OptimizeProgress | null>(null);
  const optimizeAbortRef = useRef<AbortController | null>(null);
  const [search, setSearch] = useState(globalQuery);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "scheduled" | "ended">("all");
  // Sincroniza o filtro local com a busca global do topo do Admin.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setSearch(globalQuery); }, [globalQuery]);
  const [form, setForm] = useState({
    post_type: "feed" as Post["post_type"],
    youtube_link: "",
    caption: "",
    location: "",
    allow_comments: true,
    is_pinned: false,
    promotion_priority: "50",
    promotion_starts_at: "",
    promotion_ends_at: "",
    cta_target: "",
    cta_label: "",
  });

  const publishedPrograms = programs.filter(
    (program) => program.status === "published" && !program.is_example,
  );
  const activeProducts = products.filter(
    (product) => product.status === "active" && !product.is_example,
  );
  const ctaTargetValid = !form.cta_target
    || publishedPrograms.some((program) => `program:${program.id}` === form.cta_target)
    || activeProducts.some((product) => `product:${product.id}` === form.cta_target);
  const visible = posts.filter((post) =>
    (statusFilter === "all" || officialStatus(post) === statusFilter)
    && `${post.caption} ${post.location ?? ""} ${post.cta_program?.title ?? ""} ${post.cta_product?.name ?? ""}`
      .toLowerCase().includes(search.toLowerCase()),
  );

  function startEdit(post?: Post) {
    setEditing(post ?? null);
    setFiles([]);
    setCovers({});
    setForm(post ? {
      post_type: post.post_type,
      youtube_link: post.youtube_video_id ? `https://www.youtube.com/shorts/${post.youtube_video_id}` : "",
      caption: post.caption,
      location: post.location ?? "",
      allow_comments: post.allow_comments,
      is_pinned: post.is_pinned,
      promotion_priority: String(post.promotion_priority),
      promotion_starts_at: toDateTimeLocal(post.promotion_starts_at),
      promotion_ends_at: toDateTimeLocal(post.promotion_ends_at),
      cta_target: post.cta_program_id
        ? `program:${post.cta_program_id}`
        : post.cta_product_id
          ? `product:${post.cta_product_id}`
          : "",
      cta_label: post.cta_label ?? "",
    } : {
      post_type: "feed",
      youtube_link: "",
      caption: "",
      location: "",
      allow_comments: true,
      is_pinned: false,
      promotion_priority: "50",
      promotion_starts_at: "",
      promotion_ends_at: "",
      cta_target: "",
      cta_label: "",
    });
  }

  function payload() {
    const [ctaType, ctaId] = form.cta_target.split(":");
    return {
      caption: form.caption,
      location: form.location.trim() || null,
      allow_comments: form.allow_comments,
      is_official: true,
      youtube_video_id: form.post_type === "reel" && form.youtube_link.trim()
        ? parseYouTubeVideoId(form.youtube_link)
        : null,
      is_pinned: form.is_pinned,
      promotion_priority: Math.min(100, Math.max(0, Number(form.promotion_priority) || 0)),
      promotion_starts_at: form.promotion_starts_at ? new Date(form.promotion_starts_at).toISOString() : null,
      promotion_ends_at: form.promotion_ends_at ? new Date(form.promotion_ends_at).toISOString() : null,
      cta_label: form.cta_target ? form.cta_label.trim() || null : null,
      cta_program_id: ctaType === "program" ? ctaId : null,
      cta_product_id: ctaType === "product" ? ctaId : null,
    };
  }

  async function uploadMedia(postId: string, startPosition: number): Promise<OptimizeResult[]> {
    const supabase = getSupabase();
    const uploadedPaths: string[] = [];
    const results: OptimizeResult[] = [];
    const controller = new AbortController();
    optimizeAbortRef.current = controller;
    try {
      for (const [offset, selected] of files.entries()) {
        const result = await optimizeMediaForUpload(selected, {
          signal: controller.signal,
          onProgress: setOptimizing,
        });
        setOptimizing(null);
        results.push(result);
        const file = result.file;
        const path = `${me.id}/${postId}/${safeFileName(file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("post-media", path, file);
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
        let coverPath: string | null = null;
        const chosenCover = file.type.startsWith("video/")
          ? covers[`${selected.name}-${selected.lastModified}-${selected.size}`]
            ?? await captureVideoFrame(file, 0.1).catch(() => undefined)
          : undefined;
        if (chosenCover) {
          const coverResult = await optimizeMediaForUpload(chosenCover, { maxDimension: 1080, quality: 0.82 });
          coverPath = `${me.id}/${postId}/capa-${safeFileName(coverResult.file.name)}`;
          const { error: coverError } = await uploadMediaWithVariants("post-media", coverPath, coverResult.file);
          if (coverError) throw coverError;
          uploadedPaths.push(coverPath);
        }
        const { error: mediaError } = await supabase.from("post_media").insert({
          post_id: postId,
          storage_path: path,
          media_type: file.type.startsWith("video/") ? "video" : "image",
          position: startPosition + offset,
          cover_path: coverPath,
        });
        if (mediaError) throw mediaError;
      }
    } catch (err) {
      if (uploadedPaths.length) await supabase.storage.from("post-media").remove(withVariantPaths(uploadedPaths));
      throw err;
    } finally {
      setOptimizing(null);
    }
    return results;
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const youtubeId = form.post_type === "reel" && form.youtube_link.trim()
      ? parseYouTubeVideoId(form.youtube_link)
      : null;
    if (form.post_type === "reel" && form.youtube_link.trim() && !youtubeId) {
      onError("Esse link não parece ser de um vídeo do YouTube. Confira e tente de novo.");
      return;
    }
    if (!editing && files.length === 0 && !youtubeId) {
      onError("Selecione pelo menos uma foto ou vídeo, ou cole o link do YouTube.");
      return;
    }
    if (youtubeId && files.length > 0) {
      onError("Escolha um caminho só: ou o link do YouTube, ou o arquivo de vídeo.");
      return;
    }
    if (youtubeId) {
      const check = await checkYouTubeVideo(youtubeId);
      if (!check.ok) {
        onError(check.message);
        return;
      }
    }
    if (form.post_type === "reel" && files.some((file) => !file.type.startsWith("video/"))) {
      onError("Vídeo oficial do Movah Play precisa ser um vídeo.");
      return;
    }
    if (form.promotion_starts_at && form.promotion_ends_at
      && new Date(form.promotion_ends_at) <= new Date(form.promotion_starts_at)) {
      onError("O fim da divulgação precisa ser depois do início.");
      return;
    }
    if (!ctaTargetValid) {
      onError("O botão de ação leva para um item que não está publicado/à venda (ou é exemplo). Escolha outro destino ou deixe sem CTA.");
      return;
    }

    setBusy(true);
    const supabase = getSupabase();
    try {
      if (editing) {
        const { error } = await supabase.from("posts").update(payload()).eq("id", editing.id);
        if (error) throw error;
        let results: OptimizeResult[] = [];
        if (files.length) {
          const nextPosition = Math.max(-1, ...(editing.media ?? []).map((media) => media.position)) + 1;
          results = await uploadMedia(editing.id, nextPosition);
        }
        await logAdminAction(me.id, "update_official_post", "post", editing.id, {
          post_type: editing.post_type,
          added_media: files.length,
        });
        onNotice(withOptimizationNotice("Publicação oficial atualizada.", results));
      } else {
        const { data: post, error } = await supabase.from("posts").insert({
          ...payload(),
          author_id: me.id,
          post_type: form.post_type,
        }).select("*").single();
        if (error) throw error;
        let results: OptimizeResult[] = [];
        try {
          results = await uploadMedia(post.id, 0);
        } catch (err) {
          await supabase.from("posts").delete().eq("id", post.id);
          throw err;
        }
        await logAdminAction(me.id, "create_official_post", "post", post.id, {
          post_type: form.post_type,
          media_count: files.length,
          cta_program_id: payload().cta_program_id,
          cta_product_id: payload().cta_product_id,
        });
        onNotice(withOptimizationNotice("Publicação oficial criada. Ela aparece para todos durante o período ativo.", results));
      }
      startEdit(undefined);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function updateOfficial(post: Post, patch: Partial<Post>, action: string, message: string) {
    setBusy(true);
    try {
      const { error } = await getSupabase().from("posts").update(patch).eq("id", post.id);
      if (error) throw error;
      await logAdminAction(me.id, action, "post", post.id, { patch });
      onNotice(message);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(post: Post) {
    if (!window.confirm("Excluir definitivamente esta publicação oficial e suas mídias?")) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const paths = (post.media ?? []).flatMap((media) => media.cover_path ? [media.storage_path, media.cover_path] : [media.storage_path]);
      const { error } = await supabase.from("posts").delete().eq("id", post.id);
      if (error) throw error;
      if (paths.length) await supabase.storage.from("post-media").remove(withVariantPaths(paths));
      await logAdminAction(me.id, "delete_official_post", "post", post.id, {
        caption: post.caption.slice(0, 160),
        post_type: post.post_type,
      });
      if (editing?.id === post.id) startEdit(undefined);
      onNotice("Publicação oficial excluída.");
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeMedia(post: Post, mediaId: string, storagePath: string) {
    if ((post.media?.length ?? 0) <= 1) {
      onError("A publicação precisa manter pelo menos uma mídia. Exclua a publicação inteira se necessário.");
      return;
    }
    if (!window.confirm("Excluir esta mídia da publicação oficial?")) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error } = await supabase.from("post_media").delete().eq("id", mediaId);
      if (error) throw error;
      await supabase.storage.from("post-media").remove(withVariantPaths([storagePath]));
      await logAdminAction(me.id, "delete_official_post_media", "post", post.id, { media_id: mediaId });
      onNotice("Mídia removida.");
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const statusLabels = { active: "Ativa para todos", scheduled: "Agendada", ended: "Encerrada" };

  return (
    <div className="list">
      <section className="card panel">
        <h2>{editing ? "Editar publicação oficial" : "Nova publicação oficial para todos"}</h2>
        <p className="muted">
          Durante o período ativo, ela entra no feed de todos os usuários, mesmo de quem não segue você.
          Vídeos oficiais do Movah Play também são priorizados no Movah Play. Use o CTA para divulgar um programa ou produto real.
        </p>
        <form className="form" onSubmit={save}>
          <label className="admin-filter-select">
            Tipo da publicação
            <select
              value={form.post_type}
              disabled={Boolean(editing)}
              onChange={(event) => setForm({ ...form, post_type: event.target.value as "feed" | "reel" })}
            >
              <option value="feed">Foto / carrossel</option>
              <option value="reel">Movah Play</option>
            </select>
          </label>
          {form.post_type === "reel" && (
            <label>
              Link do YouTube (opcional)
              <input
                value={form.youtube_link}
                onChange={(e) => setForm({ ...form, youtube_link: e.target.value })}
                placeholder="Cole o link do Shorts ou do vídeo"
                inputMode="url"
                autoComplete="off"
              />
              <span className="muted small">Com o link, o vídeo fica no YouTube e toca dentro da Movah. Sem link, envie o arquivo abaixo.</span>
            </label>
          )}
          <label>
            {editing ? "Adicionar mídia (opcional)" : form.post_type === "reel" ? "Vídeo (se não usar o link)" : "Fotos e vídeos"}
            <input
              type="file"
              accept={form.post_type === "reel" ? "video/*" : "image/*,video/*"}
              multiple={form.post_type === "feed"}
              onChange={(e) => setFiles([...(e.target.files ?? [])])}
            />
          </label>
          {files.length > 0 && <p className="muted small">{files.map((file) => file.name).join(", ")}</p>}
          {files.filter((file) => file.type.startsWith("video/")).map((file) => {
            const key = `${file.name}-${file.lastModified}-${file.size}`;
            return (
              <VideoCoverPicker
                key={key}
                file={file}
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
          })}
          <label>Legenda
            <textarea rows={5} maxLength={2200} value={form.caption} onChange={(e) => setForm({ ...form, caption: e.target.value })} placeholder="Divulgue o projeto, programa ou produto..." />
          </label>
          <div className="form-row">
            <label>Localização<input maxLength={120} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></label>
            <label>Prioridade (0 a 100)
              <input type="number" min={0} max={100} value={form.promotion_priority} onChange={(e) => setForm({ ...form, promotion_priority: e.target.value })} />
            </label>
            <label>Início da divulgação
              <input type="datetime-local" value={form.promotion_starts_at} onChange={(e) => setForm({ ...form, promotion_starts_at: e.target.value })} />
            </label>
            <label>Fim da divulgação
              <input type="datetime-local" value={form.promotion_ends_at} onChange={(e) => setForm({ ...form, promotion_ends_at: e.target.value })} />
            </label>
          </div>
          <div className="form-row">
            <label>Botão de ação (CTA)
              <select value={form.cta_target} onChange={(e) => setForm({ ...form, cta_target: e.target.value })}>
                <option value="">Sem CTA</option>
                {form.cta_target && !ctaTargetValid && (
                  <option value={form.cta_target}>
                    Destino atual (não está publicado/à venda — escolha outro)
                  </option>
                )}
                <optgroup label="Programas publicados">
                  {publishedPrograms.map((program) => (
                    <option key={program.id} value={`program:${program.id}`}>{program.title}</option>
                  ))}
                </optgroup>
                <optgroup label="Produtos ativos">
                  {activeProducts.map((product) => (
                    <option key={product.id} value={`product:${product.id}`}>{product.name}</option>
                  ))}
                </optgroup>
              </select>
            </label>
            <label>Texto do botão
              <input maxLength={60} value={form.cta_label} onChange={(e) => setForm({ ...form, cta_label: e.target.value })} placeholder="Ex.: Participar do desafio" disabled={!form.cta_target} />
            </label>
          </div>
          {publishedPrograms.length === 0 && activeProducts.length === 0 && (
            <p className="muted small">Publique um programa ou ative um produto para poder ligar um CTA.</p>
          )}
          <div className="row" style={{ flexWrap: "wrap" }}>
            <label className="checkbox">
              <input type="checkbox" checked={form.is_pinned} onChange={(e) => setForm({ ...form, is_pinned: e.target.checked })} />
              Fixar no topo do feed
            </label>
            <label className="checkbox">
              <input type="checkbox" checked={form.allow_comments} onChange={(e) => setForm({ ...form, allow_comments: e.target.checked })} />
              Permitir comentários
            </label>
          </div>
          {optimizing && (
            <MediaOptimizeProgress
              percent={optimizing.percent}
              label={optimizing.label}
              onCancel={() => optimizeAbortRef.current?.abort()}
            />
          )}
          <div className="row">
            <button className="btn" disabled={busy}>{optimizing ? "Preparando..." : busy ? "Salvando..." : editing ? "Salvar oficial" : "Publicar para todos"}</button>
            {editing && <button type="button" className="btn secondary" onClick={() => startEdit(undefined)}>Cancelar edição</button>}
          </div>
        </form>
      </section>

      <section className="card panel">
        <div className="form-row">
          <label className="admin-filter-select">Mostrar<select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
            <option value="all">Todas</option>
            <option value="active">Ativas</option>
            <option value="scheduled">Agendadas</option>
            <option value="ended">Encerradas</option>
          </select></label>
        </div>
      </section>

      <section className="list">
        {visible.length === 0 && (
          <Empty title="Nenhuma publicação oficial">
            <p>Crie a primeira divulgação para aparecer no feed de todos.</p>
          </Empty>
        )}
        {visible.map((post) => {
          const status = officialStatus(post);
          const firstMedia = post.media?.[0];
          return (
            <article className="card panel admin-content-card" key={post.id}>
              <div className="admin-thumb">
                {post.youtube_video_id ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={youTubeThumbnailUrl(post.youtube_video_id)} alt="" loading="lazy" />
                ) : firstMedia?.url && firstMedia.media_type === "image" ? (
<SignedImage bucket="post-media" path={firstMedia.storage_path} url={firstMedia.url} alt={post.caption || "Publicação oficial"} transformWidth={360} width={360} height={360} />
                ) : firstMedia?.url && firstMedia.media_type === "video" ? (
                  <VideoThumb src={firstMedia.url} coverUrl={firstMedia.cover_url} coverPath={firstMedia.cover_path} />
                ) : (
                  <span>Sem mídia</span>
                )}
              </div>
              <div className="grow">
                <div className="row" style={{ flexWrap: "wrap" }}>
                  <span className="badge official-badge">{post.cta_program || post.cta_product ? "Patrocinado pela Movah" : "Oficial Movah"}</span>
                  <span className="badge">{statusLabels[status]}</span>
                  {post.is_pinned && <span className="badge">Fixada</span>}
                  <span className="badge">{post.post_type === "reel" ? "Movah Play" : "Feed"}</span>
                  <span className="muted small">Prioridade {post.promotion_priority} · {timeAgo(post.created_at)}</span>
                </div>
                <p className="caption">{post.caption || "Sem legenda."}</p>
                <p className="muted small">
                  {post.promotion_starts_at ? `Início: ${formatDate(post.promotion_starts_at)}` : "Início imediato"}
                  {" · "}
                  {post.promotion_ends_at ? `Fim: ${formatDate(post.promotion_ends_at)}` : "Sem data de fim"}
                  {post.cta_program ? ` · CTA: ${post.cta_program.title}` : ""}
                  {post.cta_product ? ` · CTA: ${post.cta_product.name}` : ""}
                </p>
                {(post.media?.length ?? 0) > 1 && (
                  <div className="row" style={{ flexWrap: "wrap" }}>
                    {post.media?.map((media, index) => (
                      <button
                        key={media.id}
                        type="button"
                        className="icon-btn"
                        disabled={busy}
                        onClick={() => void removeMedia(post, media.id, media.storage_path)}
                      >
                        Excluir mídia {index + 1}
                      </button>
                    ))}
                  </div>
                )}
                <div className="row admin-row-actions" style={{ flexWrap: "wrap", marginTop: ".7rem" }}>
                  <button className="btn secondary small" disabled={busy} onClick={() => startEdit(post)}>Editar</button>
                  <AdminMoreActions>
                  <button
                    className="btn secondary small"
                    disabled={busy}
                    onClick={() => void updateOfficial(
                      post,
                      { is_pinned: !post.is_pinned },
                      post.is_pinned ? "unpin_official_post" : "pin_official_post",
                      post.is_pinned ? "Publicação desafixada." : "Publicação fixada.",
                    )}
                  >
                    {post.is_pinned ? "Desafixar" : "Fixar"}
                  </button>
                  {status === "active" && (
                    <button
                      className="btn secondary small"
                      disabled={busy}
                      onClick={() => void updateOfficial(
                        post,
                        { promotion_ends_at: new Date().toISOString() },
                        "end_official_post",
                        "Divulgação encerrada.",
                      )}
                    >
                      Encerrar agora
                    </button>
                  )}
                  {status !== "active" && (
                    <button
                      className="btn small"
                      disabled={busy}
                      onClick={() => void updateOfficial(
                        post,
                        { promotion_starts_at: new Date().toISOString(), promotion_ends_at: null },
                        "reactivate_official_post",
                        "Publicação oficial reativada para todos.",
                      )}
                    >
                      Reativar
                    </button>
                  )}
                  <button className="btn danger small" disabled={busy} onClick={() => void remove(post)}>Excluir</button>
                  </AdminMoreActions>
                </div>
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}

type AdminContentKind = "post" | "story" | "comment";

function AdminContent({
  me, globalQuery, posts, stories, comments, reload, onOpenProfile, onNotice, onError,
}: {
  me: Profile;
  globalQuery: string;
  posts: Post[];
  stories: Story[];
  comments: CommentRow[];
  reload: () => Promise<void>;
  onOpenProfile: (id: string) => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | "feed" | "reel" | "official" | "story" | "comment">("all");
  const [search, setSearch] = useState(globalQuery);
  const [busy, setBusy] = useState(false);
  // Sincroniza o filtro local com a busca global do topo do Admin.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setSearch(globalQuery); }, [globalQuery]);
  const [editing, setEditing] = useState<{
    kind: AdminContentKind;
    id: string;
    title: string;
    text: string;
    expiresAt: string;
  } | null>(null);

  const term = search.toLowerCase();
  const visiblePosts = posts.filter((post) =>
    (filter === "all" || filter === post.post_type || (filter === "official" && post.is_official))
    && `${post.caption} ${post.author?.username ?? ""} ${post.location ?? ""}`.toLowerCase().includes(term),
  );
  const visibleStories = stories.filter((story) =>
    (filter === "all" || filter === "story")
    && `${story.caption} ${story.author?.username ?? ""}`.toLowerCase().includes(term),
  );
  const visibleComments = comments.filter((comment) =>
    (filter === "all" || filter === "comment")
    && `${comment.body} ${comment.author?.username ?? ""}`.toLowerCase().includes(term),
  );

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      let error: { message: string } | null = null;
      if (editing.kind === "post") {
        ({ error } = await supabase.from("posts").update({ caption: editing.text }).eq("id", editing.id));
      } else if (editing.kind === "story") {
        ({ error } = await supabase.from("stories").update({
          caption: editing.text,
          expires_at: editing.expiresAt ? new Date(editing.expiresAt).toISOString() : undefined,
        }).eq("id", editing.id));
      } else {
        ({ error } = await supabase.from("comments").update({ body: editing.text.trim() }).eq("id", editing.id));
      }
      if (error) throw error;
      await logAdminAction(me.id, `edit_${editing.kind}`, editing.kind, editing.id);
      onNotice("Conteúdo atualizado.");
      setEditing(null);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(kind: AdminContentKind, id: string, storageBucket = "", storagePaths: string[] = []) {
    if (!window.confirm("Excluir definitivamente este conteúdo?")) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const table = kind === "post" ? "posts" : kind === "story" ? "stories" : "comments";
      const { error } = await supabase.from(table).delete().eq("id", id);
      if (error) throw error;
      if (storageBucket && storagePaths.length) {
        await supabase.storage.from(storageBucket).remove(withVariantPaths(storagePaths));
      }
      await logAdminAction(me.id, `delete_${kind}`, kind, id);
      onNotice("Conteúdo excluído.");
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="list">
      <section className="card panel">
        <p className="muted">Publicações, vídeos do Movah Play, stories e comentários recentes, com autor, edição e exclusão auditadas.</p>
        <div className="form-row">
          <label className="admin-filter-select">Mostrar<select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">Tudo</option>
            <option value="feed">Publicações do feed</option>
            <option value="reel">Movah Play</option>
            <option value="official">Oficiais</option>
            <option value="story">Stories</option>
            <option value="comment">Comentários</option>
          </select></label>
        </div>
      </section>

      {visiblePosts.map((post) => {
        const firstMedia = post.media?.[0];
        return (
          <article className="card panel admin-content-card" key={`post-${post.id}`}>
            <div className="admin-thumb">
              {post.youtube_video_id ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={youTubeThumbnailUrl(post.youtube_video_id)} alt="" loading="lazy" />
              ) : firstMedia?.url && firstMedia.media_type === "image" ? (
<SignedImage bucket="post-media" path={firstMedia.storage_path} url={firstMedia.url} alt={post.caption || "Publicação"} transformWidth={360} width={360} height={360} />
              ) : firstMedia?.url && firstMedia.media_type === "video" ? (
                <VideoThumb src={firstMedia.url} coverUrl={firstMedia.cover_url} coverPath={firstMedia.cover_path} />
              ) : <span>Sem mídia</span>}
            </div>
            <div className="grow">
              <div className="row" style={{ flexWrap: "wrap" }}>
                <button className="username" style={{ background: "none", border: 0, color: "inherit", padding: 0 }} onClick={() => onOpenProfile(post.author_id)}>
                  @{post.author?.username ?? "usuario"}
                </button>
                <span className="badge">{post.post_type === "reel" ? "Movah Play" : "Publicação"}</span>
                {post.is_official && <span className="badge official-badge">Oficial Movah</span>}
                <span className="muted small">{timeAgo(post.created_at)} · ♥ {post.likes_count ?? 0} · comentários {post.comments_count ?? 0}</span>
              </div>
              <p className="caption">{post.caption || "Sem legenda."}</p>
              {post.is_official && me.role !== "admin" ? (
                <p className="muted small">Publicação oficial: somente o admin pode editar ou excluir.</p>
              ) : (
                <div className="row admin-row-actions" style={{ flexWrap: "wrap" }}>
                  <button className="btn secondary small" disabled={busy} onClick={() => setEditing({ kind: "post", id: post.id, title: "Editar legenda", text: post.caption, expiresAt: "" })}>Editar legenda</button>
                  <button className="btn danger small" disabled={busy} onClick={() => void remove("post", post.id, "post-media", (post.media ?? []).flatMap((media) => media.cover_path ? [media.storage_path, media.cover_path] : [media.storage_path]))}>Excluir</button>
                </div>
              )}
            </div>
          </article>
        );
      })}

      {visibleStories.map((story) => (
        <article className="card panel admin-content-card" key={`story-${story.id}`}>
          <div className="admin-thumb">
            {story.url && story.media_type === "image" ? (
<SignedImage bucket="story-media" path={story.storage_path} url={story.url} alt={story.caption || "Story"} transformWidth={360} width={360} height={640} />
            ) : story.url && story.media_type === "video" ? (
              <VideoThumb src={story.url} />
            ) : <span>Story</span>}
          </div>
          <div className="grow">
            <div className="row" style={{ flexWrap: "wrap" }}>
              <button className="username" style={{ background: "none", border: 0, color: "inherit", padding: 0 }} onClick={() => onOpenProfile(story.author_id)}>
                @{story.author?.username ?? "usuario"}
              </button>
              <span className="badge">Story</span>
              <span className="muted small">{timeAgo(story.created_at)} · expira em {formatDate(story.expires_at)}</span>
            </div>
            <p className="caption">{story.caption || "Sem legenda."}</p>
            <div className="row admin-row-actions" style={{ flexWrap: "wrap" }}>
              <button className="btn secondary small" disabled={busy} onClick={() => setEditing({ kind: "story", id: story.id, title: "Editar story", text: story.caption, expiresAt: toDateTimeLocal(story.expires_at) })}>Editar</button>
              <button className="btn danger small" disabled={busy} onClick={() => void remove("story", story.id, "story-media", [story.storage_path])}>Excluir</button>
            </div>
          </div>
        </article>
      ))}

      {visibleComments.map((comment) => (
        <article className="card panel" key={`comment-${comment.id}`}>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <Avatar profile={comment.author} size={36} />
            <button className="username" style={{ background: "none", border: 0, color: "inherit", padding: 0 }} onClick={() => onOpenProfile(comment.author_id)}>
              @{comment.author?.username ?? "usuario"}
            </button>
            <span className="badge">Comentário</span>
            <span className="muted small">{timeAgo(comment.created_at)} · publicação {comment.post_id.slice(0, 8)}</span>
          </div>
          <p className="caption">{comment.body}</p>
          <div className="row admin-row-actions" style={{ flexWrap: "wrap" }}>
            <button className="btn secondary small" disabled={busy} onClick={() => setEditing({ kind: "comment", id: comment.id, title: "Editar comentário", text: comment.body, expiresAt: "" })}>Editar texto</button>
            <button className="btn danger small" disabled={busy} onClick={() => void remove("comment", comment.id)}>Excluir</button>
          </div>
        </article>
      ))}

      {visiblePosts.length === 0 && visibleStories.length === 0 && visibleComments.length === 0 && (
        <Empty title="Nenhum conteúdo encontrado"><p>Ajuste a busca ou o filtro.</p></Empty>
      )}

      {editing && (
        <Modal title={editing.title} onClose={() => setEditing(null)}>
          <form className="form" onSubmit={saveEdit}>
            <label>Texto
              <textarea
                rows={6}
                required={editing.kind === "comment"}
                maxLength={editing.kind === "comment" ? 1000 : editing.kind === "story" ? 300 : 2200}
                value={editing.text}
                onChange={(e) => setEditing({ ...editing, text: e.target.value })}
              />
            </label>
            {editing.kind === "story" && (
              <label>Expiração do story
                <input type="datetime-local" value={editing.expiresAt} onChange={(e) => setEditing({ ...editing, expiresAt: e.target.value })} />
              </label>
            )}
            <div className="row">
              <button className="btn" disabled={busy}>{busy ? "Salvando..." : "Salvar conteúdo"}</button>
              <button type="button" className="btn secondary" onClick={() => setEditing(null)}>Cancelar</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function AdminOrders({
  submenu = "pedidos",
  me, view, globalQuery, orders, payments, settings, reload, onNotice, onError,
}: {
  submenu?: OrdersSubmenu;
  onSubmenuChange?: (submenu: OrdersSubmenu) => void;
  me: Profile;
  view: "crm" | "orders";
  globalQuery: string;
  orders: Order[];
  payments: Payment[];
  settings: PlatformSettings | null;
  reload: () => Promise<void>;
  onNavigate: (section: AdminSection) => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [selected, setSelected] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"pending" | "approved" | "closed" | "all">("pending");
  const settingsFormFrom = (source: PlatformSettings | null) => ({
    number: source?.sales_whatsapp_number ?? "",
    displayName: source?.sales_whatsapp_display_name ?? "Movah",
    instructions: source?.pix_instructions ?? "",
    enabled: source?.sales_whatsapp_enabled ?? false,
    pixRecipientName: source?.pix_recipient_name ?? "",
    shippingMode: source?.shipping_mode ?? "to_arrange" as PlatformSettings["shipping_mode"],
    shippingFixed: source?.shipping_fixed_cents
      ? (source.shipping_fixed_cents / 100).toLocaleString("pt-BR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : "",
    preparationEstimate: source?.preparation_estimate_text ?? "",
    deliveryEstimate: source?.delivery_estimate_text ?? "",
    maxPendingRequests: String(source?.max_pending_requests ?? 3),
  });
  const legalFormFrom = (source: PlatformSettings | null) => ({
    sellerLegalName: source?.seller_legal_name ?? "",
    sellerDocument: source?.seller_document ?? "",
    sellerContactEmail: source?.seller_contact_email ?? "",
    sellerContactPhone: source?.seller_contact_phone ?? "",
    sellerAddress: source?.seller_address ?? "",
    dpoName: source?.dpo_name ?? "",
    dpoContactEmail: source?.dpo_contact_email ?? "",
  });
  const [settingsForm, setSettingsForm] = useState(() => settingsFormFrom(settings));
  const [legalForm, setLegalForm] = useState(() => legalFormFrom(settings));

  // Ao abrir uma seção de configurações, recarrega os valores do
  // banco: formulário aberto há tempos (ou outra aba/admin) não
  // sobrescreve o que está salvo com estado velho.
  useEffect(() => {
    if (submenu !== "pix" && submenu !== "frete" && submenu !== "lei") return;
    let cancelled = false;
    void loadPlatformSettings().then((fresh) => {
      if (cancelled || !fresh) return;
      if (submenu === "lei") {
        setLegalForm(legalFormFrom(fresh));
        return;
      }
      const freshForm = settingsFormFrom(fresh);
      setSettingsForm((current) => submenu === "pix"
        ? {
            ...current,
            number: freshForm.number,
            displayName: freshForm.displayName,
            instructions: freshForm.instructions,
            enabled: freshForm.enabled,
            pixRecipientName: freshForm.pixRecipientName,
            maxPendingRequests: freshForm.maxPendingRequests,
          }
        : {
            ...current,
            shippingMode: freshForm.shippingMode,
            shippingFixed: freshForm.shippingFixed,
            preparationEstimate: freshForm.preparationEstimate,
            deliveryEstimate: freshForm.deliveryEstimate,
          });
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [submenu]);
  const [fulfillment, setFulfillment] = useState({
    status: "not_started" as FulfillmentStatus,
    tracking_code: "",
    admin_notes: "",
  });

  const orderLabels: Record<string, string> = {
    pending_payment: "Aguardando Pix",
    paid: "Pago",
    processing: "Em preparação",
    shipped: "Enviado",
    delivered: "Entregue",
    cancelled: "Cancelado",
    expired: "Expirado",
    refunded: "Reembolsado",
  };
  const fulfillmentLabels: Record<FulfillmentStatus, string> = {
    not_started: "Não iniciado",
    preparing: "Preparando",
    shipped: "Enviado",
    delivered: "Entregue",
    cancelled: "Operação cancelada",
  };

  const manualPayments = payments.filter((payment) => payment.provider === "manual_whatsapp");
  const orderById = new Map(orders.map((order) => [order.id, order]));
  const normalizedQuery = globalQuery.trim().toLowerCase().replace(/^@/, "");
  const matchesQuery = (values: Array<string | null | undefined>) =>
    !normalizedQuery || values.some((value) => value?.toLowerCase().includes(normalizedQuery));
  const visiblePayments = manualPayments
    .filter((payment) => {
      const order = payment.order_id ? orderById.get(payment.order_id) : undefined;
      if (!matchesQuery([
        payment.request_code, payment.buyer?.username, payment.buyer?.display_name,
        payment.program?.title, order?.request_code,
        ...(order?.items ?? []).map((item) => item.product_name),
      ])) return false;
      const status = effectivePaymentStatus(payment);
      if (filter === "pending") return status === "pending";
      if (filter === "approved") return status === "approved";
      if (filter === "closed") return ["cancelled", "expired", "rejected", "refunded"].includes(status);
      return true;
    })
    // Quem avisou "já paguei" aparece primeiro para conferir na conta.
    .sort((a, b) => {
      const reportedDiff = Number(Boolean(b.buyer_paid_reported_at && isPaymentPending(b)))
        - Number(Boolean(a.buyer_paid_reported_at && isPaymentPending(a)));
      if (reportedDiff !== 0) return reportedDiff;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  const matchesStatusFilter = (status: string) =>
    filter === "all"
    || (filter === "pending" && status === "pending")
    || (filter === "approved" && status === "approved")
    || (filter === "closed" && ["cancelled", "expired", "rejected", "refunded"].includes(status));
  const orderFilterStatus = (order: Order) =>
    order.status === "pending_payment" ? "pending"
    : ["paid", "processing", "shipped", "delivered"].includes(order.status) ? "approved"
    : "closed";
  const visibleOrders = orders.filter((order) =>
    matchesStatusFilter(orderFilterStatus(order))
    && matchesQuery([
      order.request_code, order.buyer?.username, order.buyer?.display_name,
      ...(order.items ?? []).map((item) => item.product_name),
    ]));
  const visibleAllPayments = payments.filter((payment) =>
    matchesStatusFilter(effectivePaymentStatus(payment))
    && matchesQuery([
      payment.request_code, payment.provider_payment_id, payment.buyer?.username,
      payment.buyer?.display_name, payment.program?.title,
    ]));

  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    const section = submenu === "frete" ? "frete" : "pix";
    if (section === "pix") {
      const digits = settingsForm.number.replace(/\D/g, "");
      if (digits && !isValidSalesWhatsapp(digits)) {
        onError("Confira o WhatsApp de vendas: precisa ser brasileiro com DDI 55 + DDD + número (12 ou 13 dígitos, ex.: 55 11 99999-9999).");
        return;
      }
      if (settingsForm.enabled && !digits) {
        onError("Cadastre o número de WhatsApp (55 + DDD + número) antes de ativar as vendas.");
        return;
      }
      if (settingsForm.enabled && !settingsForm.pixRecipientName.trim()) {
        onError("Cadastre o nome do recebedor do Pix antes de ativar as vendas: o comprador confere esse nome no banco antes de pagar.");
        return;
      }
    }
    setBusy(true);
    try {
      // A RPC grava o conjunto inteiro: busca o estado atual e só
      // troca os campos DESTA seção. A outra seção vai com o valor
      // fresco do banco, nunca com o formulário velho da tela.
      const fresh = await loadPlatformSettings();
      const freshForm = settingsFormFrom(fresh);
      const merged = section === "pix"
        ? {
            ...freshForm,
            number: settingsForm.number,
            displayName: settingsForm.displayName,
            instructions: settingsForm.instructions,
            enabled: settingsForm.enabled,
            pixRecipientName: settingsForm.pixRecipientName,
            maxPendingRequests: settingsForm.maxPendingRequests,
          }
        : {
            ...freshForm,
            shippingMode: settingsForm.shippingMode,
            shippingFixed: settingsForm.shippingFixed,
            preparationEstimate: settingsForm.preparationEstimate,
            deliveryEstimate: settingsForm.deliveryEstimate,
          };
      const { error } = await getSupabase().rpc("update_platform_commerce_settings", {
        next_whatsapp_number: merged.number,
        next_display_name: merged.displayName,
        next_pix_instructions: merged.instructions,
        next_enabled: merged.enabled,
        next_pix_recipient_name: merged.pixRecipientName,
        next_shipping_mode: merged.shippingMode,
        next_shipping_fixed_cents: parseMoneyInputToCents(merged.shippingFixed),
        next_preparation_estimate_text: merged.preparationEstimate,
        next_delivery_estimate_text: merged.deliveryEstimate,
        next_max_pending_requests: Number(merged.maxPendingRequests) || 3,
      });
      if (error) throw error;
      setSettingsForm(merged);
      onNotice(
        section === "frete"
          ? "Frete e prazos salvos. O comprador já vê a regra nova na loja."
          : merged.enabled
            ? "Vendas pelo WhatsApp ativadas. Comprar pelo WhatsApp já aparece para programas e loja."
            : "Configuração salva. Vendas pelo WhatsApp desativadas.",
      );
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveLegalIdentity(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const { error } = await getSupabase().rpc("update_platform_legal_identity", {
        next_seller_legal_name: legalForm.sellerLegalName,
        next_seller_document: legalForm.sellerDocument,
        next_seller_contact_email: legalForm.sellerContactEmail,
        next_seller_contact_phone: legalForm.sellerContactPhone,
        next_seller_address: legalForm.sellerAddress,
        next_dpo_name: legalForm.dpoName,
        next_dpo_contact_email: legalForm.dpoContactEmail,
      });
      if (error) throw error;
      onNotice("Identidade do vendedor salva. Ela já aparece nos Termos, na Privacidade e na loja.");
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function setOrderShipping(order: Order, shippingCents: number): Promise<boolean> {
    const { error } = await getSupabase().rpc("admin_set_order_shipping", {
      target_order_id: order.id,
      shipping_cents_input: shippingCents,
    });
    if (error) throw error;
    return true;
  }

  async function promptAndSetShipping(order: Order): Promise<boolean> {
    const raw = window.prompt(
      `Frete combinado do pedido ${order.request_code ?? ""} (R$).\n\n` +
      "Registre o valor fechado na conversa antes de confirmar o Pix " +
      "(0 se combinou frete grátis). O comprador é avisado e o total final congela.",
      order.shipping_agreed_at ? String(order.shipping_cents / 100).replace(".", ",") : "",
    );
    if (raw === null) return false;
    const shippingCents = parseReaisToCents(raw);
    if (shippingCents === null) {
      onError("Informe o frete combinado em reais (ex.: 19,90, 19.90 ou 0 para frete grátis). Nada foi registrado.");
      return false;
    }
    const totalCents = (order.subtotal_cents ?? 0) - (order.discount_cents ?? 0) + shippingCents;
    if (!window.confirm(
      `Registrar frete combinado de ${formatMoney(shippingCents, order.currency)} ` +
      `para o pedido ${order.request_code ?? ""}?\n\n` +
      `Total final que o comprador paga: ${formatMoney(totalCents, order.currency)}. ` +
      "Confira o valor antes de confirmar — o comprador é avisado e o total congela.",
    )) return false;
    setBusy(true);
    try {
      await setOrderShipping(order, shippingCents);
      onNotice(`Frete combinado registrado para ${order.request_code ?? "o pedido"} e comprador avisado.`);
      await reload();
      return true;
    } catch (err) {
      onError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function refundManualPix(payment: Payment) {
    const order = payment.order_id ? orderById.get(payment.order_id) : undefined;
    const reason = window.prompt(
      `Motivo do reembolso de ${formatMoney(payment.amount_cents, payment.currency)} ` +
      `(${payment.request_code ?? ""}). Obrigatório: fica auditado e aparece para o comprador.`,
      "",
    );
    if (reason === null) return;
    if (reason.trim().length < 3) {
      onError("Informe o motivo do reembolso.");
      return;
    }
    let restock = true;
    if (order && ["shipped", "delivered"].includes(order.fulfillment_status ?? "")) {
      restock = window.confirm(
        "O produto já voltou para o estoque?\n\nOK = já voltou, repõe o estoque. " +
        "Cancelar = ainda não voltou, reembolsa sem repor estoque.",
      );
    }
    if (!window.confirm(
      `Registrar reembolso de ${formatMoney(payment.amount_cents, payment.currency)} ` +
      `(${payment.request_code ?? ""})?\n\n` +
      (payment.program_id
        ? "O acesso do comprador ao programa é encerrado. "
        : restock
          ? "O estoque dos itens é reposto. "
          : "O estoque não é reposto. ") +
      "Faça a devolução do Pix na sua conta e guarde o comprovante.",
    )) return;
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("admin_refund_manual_pix", {
        target_payment_id: payment.id,
        refund_reason_input: reason.trim(),
        restock_input: restock,
      });
      if (error) throw error;
      const result = data as { already_refunded?: boolean };
      onNotice(result.already_refunded
        ? `Solicitação ${payment.request_code ?? ""} já estava reembolsada.`
        : `Reembolso de ${payment.request_code ?? ""} registrado e comprador notificado.`);
      setSelected(null);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirmManualPix(payment: Payment) {
    const pendingOrder = payment.order_id ? orderById.get(payment.order_id) : undefined;
    if (
      pendingOrder
      && pendingOrder.status === "pending_payment"
      && (pendingOrder.shipping_mode ?? "to_arrange") === "to_arrange"
      && !pendingOrder.shipping_agreed_at
    ) {
      const registered = await promptAndSetShipping(pendingOrder);
      if (!registered) return;
      // reload() já atualizou a lista; o valor confirmado é o total novo.
      onNotice("Frete registrado. Confira o total final na lista e confirme o Pix.");
      return;
    }
    const target = payment.challenge
      ? `o desafio "${payment.challenge.title}"`
      : payment.program
        ? `o programa "${payment.program.title}"`
      : `o pedido ${payment.request_code}`;
    if (!window.confirm(
      `Você conferiu o Pix de ${formatMoney(payment.amount_cents, payment.currency)} ` +
      `na sua conta, referente a ${target} (${payment.request_code})?\n\n` +
      "Só confirme se o dinheiro realmente caiu. Ao confirmar, " +
      (payment.challenge
        ? "a pessoa entra no desafio e no grupo da turma imediatamente."
        : payment.program
          ? "o acesso do usuário é liberado imediatamente."
          : "o pedido é marcado como pago e o estoque é baixado."),
    )) return;
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("admin_confirm_manual_pix", {
        target_payment_id: payment.id,
      });
      if (error) throw error;
      const result = data as { expired?: boolean; already_confirmed?: boolean };
      if (result.expired) {
        onError(`A solicitação ${payment.request_code} expirou e não foi confirmada. Peça uma nova solicitação ao usuário.`);
      } else {
        onNotice(
          result.already_confirmed
            ? `Solicitação ${payment.request_code} já estava confirmada. Nada foi liberado em duplicidade.`
            : `Pix manual ${payment.request_code} confirmado e registrado.`,
        );
      }
      setSelected(null);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function cancelManualPix(payment: Payment) {
    const reported = Boolean(payment.buyer_paid_reported_at);
    if (reported && !window.confirm(
      `O comprador avisou que já pagou ${formatMoney(payment.amount_cents, payment.currency)} ` +
      `(${payment.request_code ?? ""}).\n\n` +
      "Só cancele se a devolução do Pix já foi tratada com ele. " +
      "Se o dinheiro caiu e a compra vale, confirme em vez de cancelar.\n\n" +
      "A devolução já foi tratada?",
    )) return;
    const reason = window.prompt(
      reported
        ? `Motivo do cancelamento de ${payment.request_code} (obrigatório), ` +
          "registrando como a devolução foi tratada. Aparece para o usuário."
        : `Motivo do cancelamento da solicitação ${payment.request_code} (opcional). ` +
          "Ele aparece para o usuário na notificação e em Minhas compras.",
      "",
    );
    if (reason === null) return;
    if (reported && !reason.trim()) {
      onError("Registre o motivo, incluindo como a devolução foi tratada.");
      return;
    }
    if (!window.confirm(`Cancelar a solicitação ${payment.request_code}? O usuário precisará fazer uma nova se quiser comprar.`)) return;
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("admin_cancel_manual_pix", {
        target_payment_id: payment.id,
        cancellation_reason_input: reason.trim() || null,
        refund_handled_input: reported,
      });
      if (error) throw error;
      const result = data as { expired?: boolean };
      onNotice(
        result.expired
          ? `Solicitação ${payment.request_code} já tinha expirado.`
          : `Solicitação ${payment.request_code} cancelada e usuário notificado.`,
      );
      setSelected(null);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function openOrder(order: Order) {
    setSelected(order);
    setFulfillment({
      status: order.fulfillment_status ?? "not_started",
      tracking_code: order.tracking_code ?? "",
      admin_notes: order.admin_notes ?? "",
    });
  }

  async function saveFulfillment(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    if (fulfillment.status === "cancelled"
      && !window.confirm("Cancelar a operação deste pedido pago? Isso não reembolsa o Pix automaticamente.")) {
      return;
    }
    setBusy(true);
    try {
      const { error } = await getSupabase().rpc("admin_update_order_fulfillment", {
        target_order_id: selected.id,
        next_fulfillment_status: fulfillment.status,
        next_tracking_code: fulfillment.tracking_code.trim() || null,
        next_admin_notes: fulfillment.admin_notes.trim() || null,
      });
      if (error) throw error;
      onNotice("Operação do pedido atualizada e auditada.");
      setSelected(null);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function moveFulfillment(order: Order, nextStatus: FulfillmentStatus) {
    if ((order.fulfillment_status ?? "not_started") === nextStatus) return;
    if (nextStatus === "cancelled"
      && !window.confirm(
        `Cancelar a operação do pedido ${order.request_code ?? order.id.slice(0, 8)}? ` +
        "Isso não reembolsa o Pix automaticamente.",
      )) {
      return;
    }
    setBusy(true);
    try {
      const { error } = await getSupabase().rpc("admin_update_order_fulfillment", {
        target_order_id: order.id,
        next_fulfillment_status: nextStatus,
        next_tracking_code: order.tracking_code,
        next_admin_notes: order.admin_notes,
      });
      if (error) throw error;
      onNotice(`Pedido ${order.request_code ?? order.id.slice(0, 8)} movido para “${fulfillmentLabels[nextStatus]}” e auditado.`);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const canOperate = selected
    ? ["paid", "processing", "shipped", "delivered"].includes(selected.status)
    : false;
  const selectedPayment = selected
    ? payments.find((payment) => payment.order_id === selected.id && payment.provider === "manual_whatsapp")
    : undefined;

  function shippingLines(order: Order): string[] {
    return shippingAddressLines(order.shipping_address ?? {});
  }

  const orderModal = selected ? (
        <Modal title={`Pedido ${selected.request_code ?? selected.id.slice(0, 8)}`} onClose={() => setSelected(null)} wide>
          <div className="list">
            <div className="row" style={{ flexWrap: "wrap" }}>
              <span className="badge">{orderLabels[selected.status] ?? selected.status}</span>
              <span className="badge">{fulfillmentLabels[selected.fulfillment_status ?? "not_started"]}</span>
              <span className="muted small">
                {selected.buyer ? `@${selected.buyer.username}` : "Comprador (conta excluída)"} · {formatDate(selected.created_at)}
                {selected.expires_at && selected.status === "pending_payment"
                  ? ` · expira ${formatDate(selected.expires_at)}`
                  : ""}
              </span>
            </div>

            {selected.status === "pending_payment" && selectedPayment && isPaymentPending(selectedPayment) && (
              <div className="notice">
                {selectedPayment.buyer_paid_reported_at
                  ? <>💸 <strong>Comprador avisou que já pagou</strong> em {formatDate(selectedPayment.buyer_paid_reported_at)}. </>
                  : "Aguardando conversa/Pix no WhatsApp. "}
                Confirme somente após conferir
                o Pix de {formatMoney(selected.total_cents, selected.currency)} na sua conta.
                <div className="row" style={{ marginTop: ".75rem", flexWrap: "wrap" }}>
                  {(selected.shipping_mode ?? "to_arrange") === "to_arrange" && !selectedPayment.buyer_paid_reported_at && (
                    <button className="btn secondary small" disabled={busy} onClick={() => void promptAndSetShipping(selected)}>
                      {selected.shipping_agreed_at
                        ? `Frete combinado: ${formatMoney(selected.shipping_cents, selected.currency)} (alterar)`
                        : "Registrar frete combinado"}
                    </button>
                  )}
                  <button className="btn small" disabled={busy} onClick={() => void confirmManualPix(selectedPayment)}>
                    Conferi o Pix, confirmar pedido
                  </button>
                  <button className="btn danger small" disabled={busy} onClick={() => void cancelManualPix(selectedPayment)}>
                    Cancelar solicitação
                  </button>
                </div>
                {(selected.shipping_mode ?? "to_arrange") === "to_arrange" && !selected.shipping_agreed_at && (
                  <p className="muted small" style={{ marginBottom: 0 }}>
                    Valor atual é só dos produtos, <strong>sem frete</strong>. Registre o
                    frete combinado na conversa antes de confirmar.
                  </p>
                )}
              </div>
            )}

            <section>
              <h3>Itens</h3>
              <div className="list">
                {(selected.items ?? []).length === 0 && <p className="muted">Nenhum item registrado.</p>}
                {(selected.items ?? []).map((item) => (
                  <div className="list-item" key={item.id}>
                    <div className="grow">
                      <strong>{item.product_name}</strong>
                      {item.variant_name && <div className="muted small">{item.variant_name}</div>}
                    </div>
                    <span>{item.quantity} × {formatMoney(item.unit_price_cents, selected.currency)}</span>
                    <strong>{formatMoney(item.quantity * item.unit_price_cents, selected.currency)}</strong>
                  </div>
                ))}
              </div>
              <p className="muted small">
                Subtotal {formatMoney(selected.subtotal_cents, selected.currency)}
                {" · "}{orderShippingLabel(selected)}
                {" · "}Desconto {formatMoney(selected.discount_cents, selected.currency)}
                {" · "}<strong>Total {formatMoney(selected.total_cents, selected.currency)}</strong>
                {selected.preparation_estimate_text
                  ? <>{" · "}Preparação: {selected.preparation_estimate_text}</>
                  : null}
                {selected.delivery_estimate_text
                  ? <>{" · "}Entrega: {selected.delivery_estimate_text}</>
                  : null}
              </p>
            </section>

            <section>
              <h3>Endereço de entrega</h3>
              {shippingLines(selected).length ? (
                <div className="list">
                  {shippingLines(selected).map((line) => <div key={line}>{line}</div>)}
                </div>
              ) : (
                <p className="muted">Endereço não registrado neste pedido.</p>
              )}
              {(selected.address_correction_count ?? 0) > 0 && (
                <div className="notice" style={{ marginTop: ".75rem" }}>
                  <strong>
                    Comprador corrigiu o endereço {selected.address_correction_count}×
                    {selected.shipping_address_updated_at
                      ? ` (última em ${formatDate(selected.shipping_address_updated_at)})`
                      : ""}.
                  </strong>{" "}
                  Confira o endereço atual acima antes de enviar.
                  {(selected.shipping_address_history ?? []).map((entry, index) => (
                    <div className="muted small" key={`${entry.corrected_at}-${index}`}>
                      Antes ({formatDate(entry.corrected_at)}):{" "}
                      {shippingAddressLines(entry.previous_address).join(" · ")}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h3>Pagamentos ligados</h3>
              <div className="list">
                {(selected.payments ?? []).length === 0 && <p className="muted">Nenhum pagamento ligado.</p>}
                {(selected.payments ?? []).map((payment) => (
                  <div className="list-item" key={payment.id}>
                    <div className="grow">
                      <strong>
                        {payment.provider === "manual_whatsapp" ? "Pix manual WhatsApp" : payment.provider}
                        {" · "}{purchaseStatusLabel(payment)}
                      </strong>
                      <div className="muted small">
                        {payment.request_code ?? payment.provider_payment_id} · {formatDate(payment.created_at)}
                        {payment.cancellation_reason ? ` · ${payment.cancellation_reason}` : ""}
                      </div>
                    </div>
                    <strong>{formatMoney(payment.amount_cents, payment.currency)}</strong>
                    {payment.status === "approved" && payment.provider === "manual_whatsapp" && (
                      <button className="btn danger small" disabled={busy} onClick={() => void refundManualPix(payment)}>
                        Reembolsar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <form className="form" onSubmit={saveFulfillment}>
              <h3>Operação logística</h3>
              {!canOperate && (
                <div className="notice">
                  A operação só pode ser alterada depois que o Pix manual for
                  confirmado por você nesta tela.
                </div>
              )}
              <div className="form-row">
                <label>Status operacional
                  <select
                    value={fulfillment.status}
                    disabled={!canOperate || busy}
                    onChange={(e) => setFulfillment({ ...fulfillment, status: e.target.value as FulfillmentStatus })}
                  >
                    {Object.entries(fulfillmentLabels).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </label>
                <label>Código de rastreio
                  <input
                    value={fulfillment.tracking_code}
                    disabled={!canOperate || busy}
                    maxLength={120}
                    onChange={(e) => setFulfillment({ ...fulfillment, tracking_code: e.target.value })}
                  />
                </label>
              </div>
              <label>Notas internas
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={fulfillment.admin_notes}
                  disabled={!canOperate || busy}
                  onChange={(e) => setFulfillment({ ...fulfillment, admin_notes: e.target.value })}
                />
              </label>
              <div className="row">
                <button className="btn" disabled={!canOperate || busy}>
                  {busy ? "Salvando..." : "Salvar operação"}
                </button>
                <button type="button" className="btn secondary" onClick={() => setSelected(null)}>Fechar</button>
              </div>
              <p className="muted small">Admin responsável: @{me.username}. Confirmações e alterações ficam registradas na auditoria pelo banco.</p>
            </form>
          </div>
        </Modal>
  ) : null;

  if (view === "crm") {
    return (
      <div className="list">
        <AdminSalesKanban
          orders={orders}
          payments={payments}
          settings={settings}
          globalQuery={globalQuery}
          busy={busy}
          onConfirm={confirmManualPix}
          onCancel={cancelManualPix}
          onRefund={refundManualPix}
          onOpenOrder={openOrder}
          onMoveFulfillment={moveFulfillment}
          onError={onError}
        />
        {orderModal}
      </div>
    );
  }


  return (
    <div className="list">


      {(submenu === "pix" || submenu === "frete") && (
      <section className="card panel">
        <h2>{submenu === "pix" ? "Pix manual e WhatsApp de vendas" : "Frete e prazos"}</h2>
        <p className="muted">
          {submenu === "pix"
            ? "Cadastre o número de vendas da Movah com DDI e DDD e o nome de quem recebe o Pix. Sem isso ativado, nenhum botão de compra quebrado aparece para o comprador."
            : "Como o frete da loja é cobrado e os prazos que o comprador vê antes de pagar."}
        </p>
        {!settings && (
          <div className="notice" style={{ marginBottom: "1rem" }}>
            Configuração de vendas não encontrada. Confira o cadastro do WhatsApp Business e do Pix nesta seção.
          </div>
        )}
        <form className="form" onSubmit={saveSettings}>
          {submenu === "pix" && (<>
          <div className="form-row">
            <label>Número de WhatsApp de vendas (DDI 55 + DDD + número)
              <input
                inputMode="tel"
                value={settingsForm.number}
                onChange={(e) => setSettingsForm({ ...settingsForm, number: e.target.value })}
                placeholder="Ex.: 55 11 99999-9999"
              />
              <span className="muted small">
                {isValidSalesWhatsapp(settingsForm.number)
                  ? <>Número válido: <strong>{formatWhatsappNumber(settingsForm.number)}</strong></>
                  : "Precisa ter 12 ou 13 dígitos começando com 55 (DDI) + DDD."}
              </span>
            </label>
            <label>Nome exibido nas mensagens
              <input
                required
                maxLength={80}
                value={settingsForm.displayName}
                onChange={(e) => setSettingsForm({ ...settingsForm, displayName: e.target.value })}
                placeholder="Movah"
              />
            </label>
          </div>
          <label>Nome do recebedor do Pix (como aparece para quem paga)
            <input
              maxLength={160}
              value={settingsForm.pixRecipientName}
              onChange={(e) => setSettingsForm({ ...settingsForm, pixRecipientName: e.target.value })}
              placeholder="Ex.: nome completo ou razão social da conta que recebe"
            />
            <span className="muted small">
              O comprador vê este nome e o número oficial{" "}
              {settings?.sales_whatsapp_number
                ? `(${formatWhatsappNumber(settings.sales_whatsapp_number)}) `
                : ""}
              antes de pagar, com aviso anti-golpe.{" "}
              <strong>Sem este nome as vendas não ativam</strong> (novas solicitações ficam pausadas).
            </span>
          </label>
          </>)}
          {submenu === "frete" && (<>
          <div className="form-row">
            <label>Regra de frete da loja
              <select
                value={settingsForm.shippingMode}
                onChange={(e) => setSettingsForm({ ...settingsForm, shippingMode: e.target.value as typeof settingsForm.shippingMode })}
              >
                <option value="to_arrange">A combinar na conversa (antes do Pix)</option>
                <option value="fixed">Valor fixo</option>
                <option value="free">Frete grátis</option>
              </select>
            </label>
            <label>Valor do frete fixo (R$)
              <input
                inputMode="numeric"
                disabled={settingsForm.shippingMode !== "fixed"}
                value={settingsForm.shippingFixed}
                placeholder="Ex.: 19,90"
                onChange={(e) => setSettingsForm({ ...settingsForm, shippingFixed: formatMoneyInput(e.target.value) })}
              />
            </label>
          </div>
          <div className="form-row">
            <label>Prazo de preparação (texto para o comprador)
              <input
                maxLength={200}
                value={settingsForm.preparationEstimate}
                onChange={(e) => setSettingsForm({ ...settingsForm, preparationEstimate: e.target.value })}
                placeholder="Ex.: até 2 dias úteis após a confirmação do Pix"
              />
            </label>
            <label>Prazo de entrega (texto para o comprador)
              <input
                maxLength={200}
                value={settingsForm.deliveryEstimate}
                onChange={(e) => setSettingsForm({ ...settingsForm, deliveryEstimate: e.target.value })}
                placeholder="Ex.: 3 a 7 dias úteis após a postagem"
              />
            </label>
          </div>
          </>)}
          {submenu === "pix" && (<>
          <label>Limite de solicitações aguardando Pix por pessoa
            <input
              type="number"
              min={1}
              max={20}
              value={settingsForm.maxPendingRequests}
              onChange={(e) => setSettingsForm({ ...settingsForm, maxPendingRequests: e.target.value })}
            />
            <span className="muted small">
              Somando programas e loja. Quem atingir o limite precisa concluir,
              cancelar em Minhas compras ou aguardar expirar.
            </span>
          </label>
          <label>Instruções Pix opcionais (aparecem para o comprador)
            <textarea
              rows={3}
              maxLength={1000}
              value={settingsForm.instructions}
              onChange={(e) => setSettingsForm({ ...settingsForm, instructions: e.target.value })}
              placeholder="Ex.: Envie o comprovante nesta conversa. Confirmamos e liberamos após conferir na conta."
            />
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={settingsForm.enabled}
              onChange={(e) => setSettingsForm({ ...settingsForm, enabled: e.target.checked })}
            />
            Ativar vendas pelo WhatsApp
          </label>
          </>)}
          <div className="row">
            <button className="btn" disabled={busy}>
              {busy ? "Salvando..." : submenu === "frete" ? "Salvar frete e prazos" : "Salvar Pix e WhatsApp"}
            </button>
            <span className={`badge ${isWhatsappSalesActive(settings) ? "green" : ""}`}>
              {isWhatsappSalesActive(settings) ? "Vendas ativadas" : "Vendas não ativadas"}
            </span>
          </div>
        </form>
      </section>
      )}

      {submenu === "lei" && (
      <section className="card panel">
        <h2>Identidade do vendedor e privacidade (lei)</h2>
        <Accordion
          title="Por que preencher isto"
          summary="Quem vende precisa estar identificado para o consumidor; estes dados aparecem nos Termos, na Privacidade e na loja."
        >
          <p>
            Quem vende na Movah precisa estar identificado para o consumidor
            (nome/razão social, documento, contato e endereço) e a LGPD pede um
            canal do encarregado de dados (DPO). Preencha com os dados reais:
            eles aparecem nos Termos de Uso, na Política de Privacidade e na loja.
            Enquanto faltar algo, o dashboard mostra um alerta.
          </p>
        </Accordion>
        {missingLegalIdentityFields(legalIdentityFromSettings(settings)).length > 0 && (
          <div className="notice" style={{ marginBottom: "1rem" }} role="alert">
            Ainda falta: {missingLegalIdentityFields(legalIdentityFromSettings(settings)).join(", ")}.
          </div>
        )}
        <form className="form" onSubmit={saveLegalIdentity}>
          <div className="form-row">
            <label>Nome / razão social do vendedor
              <input value={legalForm.sellerLegalName} maxLength={160}
                onChange={(e) => setLegalForm({ ...legalForm, sellerLegalName: e.target.value })}
                placeholder="Ex.: Seu nome completo ou razão social" />
            </label>
            <label>Documento (CPF ou CNPJ)
              <input value={legalForm.sellerDocument} maxLength={40}
                onChange={(e) => setLegalForm({ ...legalForm, sellerDocument: e.target.value })}
                placeholder="Ex.: 00.000.000/0001-00" />
            </label>
          </div>
          <div className="form-row">
            <label>E-mail de contato do vendedor
              <input type="email" value={legalForm.sellerContactEmail} maxLength={160}
                onChange={(e) => setLegalForm({ ...legalForm, sellerContactEmail: e.target.value })}
                placeholder="contato@exemplo.com.br" />
            </label>
            <label>Telefone / WhatsApp de contato
              <input value={legalForm.sellerContactPhone} maxLength={40}
                onChange={(e) => setLegalForm({ ...legalForm, sellerContactPhone: e.target.value })}
                placeholder="Ex.: (11) 99999-9999" />
            </label>
          </div>
          <label>Endereço do vendedor
            <input value={legalForm.sellerAddress} maxLength={300}
              onChange={(e) => setLegalForm({ ...legalForm, sellerAddress: e.target.value })}
              placeholder="Rua, número, bairro, cidade/UF, CEP" />
          </label>
          <div className="form-row">
            <label>Nome do encarregado de dados (DPO)
              <input value={legalForm.dpoName} maxLength={160}
                onChange={(e) => setLegalForm({ ...legalForm, dpoName: e.target.value })}
                placeholder="Pode ser você mesmo" />
            </label>
            <label>E-mail do encarregado (DPO)
              <input type="email" value={legalForm.dpoContactEmail} maxLength={160}
                onChange={(e) => setLegalForm({ ...legalForm, dpoContactEmail: e.target.value })}
                placeholder="privacidade@exemplo.com.br" />
            </label>
          </div>
          <div className="row">
            <button className="btn" disabled={busy}>
              {busy ? "Salvando..." : "Salvar identidade do vendedor"}
            </button>
            {settings?.legal_identity_updated_at && (
              <span className="muted small">Atualizado em {formatDate(settings.legal_identity_updated_at)}</span>
            )}
          </div>
        </form>
      </section>
      )}

      {submenu === "pedidos" && (<>
      <section className="card panel">
        <h2>Solicitações e pedidos Pix manual</h2>
        <div className="notice">
          Confirme somente depois de conferir o Pix na sua conta. Ao confirmar,
          programa é liberado ou pedido entra em operação com baixa de estoque.
          Tudo fica registrado com seu usuário, data, valor e código.
        </div>
        <label className="admin-filter-select" style={{ marginTop: "1rem", maxWidth: 340 }}>
          Mostrar
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value as typeof filter)}
          >
            <option value="pending">Aguardando ({manualPayments.filter((p) => isPaymentPending(p)).length})</option>
            <option value="approved">Confirmados</option>
            <option value="closed">Cancelados/expirados</option>
            <option value="all">Todos</option>
          </select>
        </label>
        <div className="list" style={{ marginTop: "1rem" }}>
          {visiblePayments.length === 0 && <p className="muted">Nenhuma solicitação neste filtro.</p>}
          {visiblePayments.map((payment) => {
            const order = payment.order_id ? orderById.get(payment.order_id) : undefined;
            return (
              <div
                className={`list-item${isPaymentPending(payment) && payment.buyer_paid_reported_at ? " reported-paid" : ""}`}
                key={payment.id}
                style={{ alignItems: "flex-start", flexWrap: "wrap" }}
              >
                <div className="grow">
                  <strong className="purchase-code">{payment.request_code}</strong>
                  <span className={`badge ${effectivePaymentStatus(payment) === "approved" ? "green" : ""}`} style={{ marginLeft: ".5rem" }}>
                    {purchaseStatusLabel(payment)}
                  </span>
                  {isPaymentPending(payment) && payment.buyer_paid_reported_at && (
                    <span className="badge green" style={{ marginLeft: ".5rem" }}>
                      💸 Comprador avisou que já pagou — conferir na conta
                    </span>
                  )}
                  <div className="muted small">
                    {payment.buyer ? `@${payment.buyer.username}` : "Comprador (conta excluída)"}
                    {payment.challenge ? ` · Desafio: ${payment.challenge.title}` : payment.program ? ` · Programa: ${payment.program.title}` : payment.professional_service_id ? ` · Serviço: ${payment.professional_service_title ?? ""} de @${payment.professional_username ?? ""}` : ""}
                    {order ? ` · Loja: ${(order.items ?? []).map((item) => `${item.quantity}× ${item.product_name}${item.variant_name ? ` (${item.variant_name})` : ""}`).join(", ")}` : ""}
                    {" · "}{formatDate(payment.created_at)}
                    {isPaymentPending(payment) && payment.buyer_paid_reported_at
                      ? " · aguardando conferência, sem expiração"
                      : isPaymentPending(payment) && payment.pix_expires_at
                        ? ` · expira ${formatDate(payment.pix_expires_at)}`
                        : ""}
                    {order && (order.shipping_mode ?? "to_arrange") === "to_arrange"
                      ? order.shipping_agreed_at
                        ? ` · frete combinado ${formatMoney(order.shipping_cents, order.currency)}`
                        : " · valor sem frete (a combinar)"
                      : ""}
                    {payment.refund_reason ? ` · reembolso: ${payment.refund_reason}` : ""}
                    {payment.buyer_paid_reported_at
                      ? ` · avisou que pagou ${formatDate(payment.buyer_paid_reported_at)}`
                      : ""}
                    {payment.confirmed_at ? ` · confirmado ${formatDate(payment.confirmed_at)}` : ""}
                    {payment.cancellation_reason ? ` · ${payment.cancellation_reason}` : ""}
                  </div>
                </div>
                <strong>{formatMoney(payment.amount_cents, payment.currency)}</strong>
                <div className="row" style={{ flexWrap: "wrap" }}>
                  {order && (
                    <button className="btn secondary small" disabled={busy} onClick={() => openOrder(order)}>
                      Detalhes
                    </button>
                  )}
                  {isPaymentPending(payment) && (
                    <>
                      {order && (order.shipping_mode ?? "to_arrange") === "to_arrange" && !payment.buyer_paid_reported_at && (
                        <button className="btn secondary small" disabled={busy} onClick={() => void promptAndSetShipping(order)}>
                          {order.shipping_agreed_at ? "Alterar frete" : "Registrar frete"}
                        </button>
                      )}
                      <button className="btn small" disabled={busy} onClick={() => void confirmManualPix(payment)}>
                        Conferi o Pix, confirmar
                      </button>
                      <button className="btn danger small" disabled={busy} onClick={() => void cancelManualPix(payment)}>
                        Cancelar
                      </button>
                    </>
                  )}
                  {payment.status === "approved" && (
                    <button className="btn danger small" disabled={busy} onClick={() => void refundManualPix(payment)}>
                      Reembolsar / revogar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card panel">
        <h2>Pedidos da loja</h2>
        <div className="list">
          {visibleOrders.length === 0 && <p className="muted">Nenhum pedido neste filtro.</p>}
          {visibleOrders.map((order) => (
            <div className="list-item" key={order.id}>
              <div className="grow">
                <strong>{order.request_code ?? `Pedido ${order.id.slice(0, 8)}`}</strong>
                <div className="muted small">
                  {order.buyer ? `@${order.buyer.username}` : "Comprador (conta excluída)"}
                  {" · "}{orderLabels[order.status] ?? order.status}
                  {" · "}{fulfillmentLabels[order.fulfillment_status ?? "not_started"]}
                  {" · "}{formatDate(order.created_at)}
                </div>
              </div>
              <strong>{formatMoney(order.total_cents, order.currency)}</strong>
              <button className="btn secondary small" onClick={() => openOrder(order)}>Detalhes</button>
            </div>
          ))}
        </div>
      </section>

      <section className="card panel">
        <h2>Pagamentos Pix</h2>
        <div className="list">
          {visibleAllPayments.length === 0 && <p className="muted">Nenhum pagamento Pix neste filtro.</p>}
          {visibleAllPayments.map((payment) => (
            <div className="list-item" key={payment.id}>
              <div className="grow">
                <strong>
                  {payment.provider === "manual_whatsapp" ? "Pix manual WhatsApp" : payment.provider}
                  {" · "}{purchaseStatusLabel(payment)}
                </strong>
                <div className="muted small">
                  {payment.buyer ? `@${payment.buyer.username}` : "Pagador (conta excluída)"}
                  {payment.challenge ? ` · Desafio: ${payment.challenge.title}` : payment.program ? ` · Programa: ${payment.program.title}` : payment.professional_service_id ? ` · Serviço: ${payment.professional_service_title ?? ""} de @${payment.professional_username ?? ""}` : ""}
                  {payment.request_code ? ` · ${payment.request_code}` : ` · ${payment.provider_payment_id}`}
                  {" · "}{formatDate(payment.created_at)}
                </div>
              </div>
              <strong>{formatMoney(payment.amount_cents, payment.currency)}</strong>
            </div>
          ))}
        </div>
      </section>
      </>)}

      {orderModal}
    </div>
  );
}

function AdminPrograms({ me, globalQuery, programs, reload, onNotice, onError }: { me: Profile; globalQuery: string; programs: TrainingProgram[]; reload: () => Promise<void>; onNotice: (m: string) => void; onError: (m: string) => void }) {
  const [editing, setEditing] = useState<TrainingProgram | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    title: "", subtitle: "", description: "", goal: "", level: "todos", duration_days: "", price: "0", status: "draft",
  });
  const [audience, setAudience] = useState<AudienceFormValue>({ ...EMPTY_AUDIENCE });
  const { options: relatedOptions, loaded: relatedLoaded } = useRelatedOptions(
    editing ? { type: "program", id: editing.id } : null,
  );
  const [contentProgram, setContentProgram] = useState<TrainingProgram | null>(null);
  const [accessProgram, setAccessProgram] = useState<TrainingProgram | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [step, setStep] = useState(0);
  const formRef = useRef<HTMLElement | null>(null);
  const coverPreviewUrl = useAdminUxObjectUrl(cover);
  const normalizedQuery = globalQuery.trim().toLowerCase();
  const visiblePrograms = programs.filter((program) =>
    !normalizedQuery || [program.title, program.subtitle, program.goal, program.status]
      .some((value) => value?.toLowerCase().includes(normalizedQuery)),
  );

  function startNewProgram() {
    setEditing(null);
    setAudience({ ...EMPTY_AUDIENCE });
    setCover(null);
    setStep(0);
    setForm({ title: "", subtitle: "", description: "", goal: "", level: "todos", duration_days: "", price: "0", status: "draft" });
    setShowForm(true);
  }

  function startEdit(program?: TrainingProgram) {
    setEditing(program ?? null);
    setAudience(audienceFromRow(program));
    setCover(null);
    setStep(0);
    setShowForm(Boolean(program));
    setForm(program ? {
      title: program.title,
      subtitle: program.subtitle ?? "",
      description: program.description,
      goal: program.goal ?? "",
      level: program.level,
      duration_days: program.duration_days ? String(program.duration_days) : "",
      price: String(program.price_cents / 100),
      status: program.status,
    } : { title: "", subtitle: "", description: "", goal: "", level: "todos", duration_days: "", price: "0", status: "draft" });
  }

  // Atalho ?novo=1: abre direto o cadastro de um programa novo.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (new URLSearchParams(window.location.search).get("novo") === "1") startNewProgram();
  }, []);

  useEffect(() => {
    if (showForm) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [showForm]);

  async function save(event: FormEvent) {
    event.preventDefault();
    // Enter no meio do passo a passo só avança; salvar é no passo final.
    if (step < 2) {
      if (step === 0 && !form.title.trim()) { onError("Dê um título ao programa para continuar."); return; }
      setStep(step + 1);
      return;
    }
    if (!form.title.trim()) { setStep(0); onError("Dê um título ao programa para continuar."); return; }
    const audienceError = validateAudience(audience, relatedLoaded ? relatedOptions : null);
    if (audienceError) { setStep(1); onError(audienceError); return; }
    setBusy(true);
    const supabase = getSupabase();
    // Publicar só depois que a capa subir: sem capa anterior, o
    // programa nasce/continua rascunho até o upload concluir.
    const publishAfterCover = Boolean(cover) && form.status === "published" && !editing?.cover_path;
    let createdProgram: TrainingProgram | null = null;
    let coverStored = false;
    try {
      const payload = {
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || null,
        description: form.description,
        goal: form.goal.trim() || null,
        level: form.level,
        duration_days: form.duration_days ? Number(form.duration_days) : null,
        price_cents: Math.round(Number(form.price.replace(",", ".")) * 100),
        currency: "BRL",
        status: publishAfterCover ? "draft" : form.status,
        ...audiencePayload(audience),
        published_at: form.status === "published" && !publishAfterCover ? new Date().toISOString() : null,
      };
      let programId = editing?.id;
      if (editing) {
        const { error } = await supabase.from("training_programs").update(payload).eq("id", editing.id);
        if (error) throw error;
      } else {
        const slug = `${slugify(form.title) || "programa"}-${crypto.randomUUID().slice(0, 6)}`;
        const { data, error } = await supabase.from("training_programs").insert({
          ...payload,
          slug,
          created_by: me.id,
        }).select("*").single();
        if (error) throw error;
        programId = data.id;
        createdProgram = data as TrainingProgram;
      }
      const results: OptimizeResult[] = [];
      if (cover && programId) {
        const result = await optimizeMediaForUpload(cover);
        results.push(result);
        const path = `${programId}/cover/${safeFileName(result.file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("program-media", path, result.file, { upsert: true });
        if (uploadError) throw uploadError;
        const { error } = await supabase.from("training_programs").update({ cover_path: path }).eq("id", programId);
        if (error) throw error;
        coverStored = true;
        if (createdProgram) createdProgram = { ...createdProgram, cover_path: path };
      }
      if (publishAfterCover && programId) {
        const { error } = await supabase.from("training_programs")
          .update({ status: "published", published_at: new Date().toISOString() })
          .eq("id", programId);
        if (error) throw error;
      }
      if (programId) {
        await logAdminAction(me.id, editing ? "update_program" : "create_program", "program", programId, {
          title: payload.title,
          status: form.status,
          price_cents: payload.price_cents,
          cover_updated: Boolean(cover),
        });
      }
      onNotice(withOptimizationNotice(
        form.status === "published"
          ? "Programa publicado: já aparece para as pessoas."
          : form.status === "archived"
            ? "Programa arquivado: saiu do ar, e quem comprou mantém o acesso."
            : editing
              ? "Programa salvo como rascunho: só você vê."
              : "Programa criado como rascunho: só você vê. Agora adicione módulos e aulas aqui embaixo, colando o link de cada uma.",
        results,
      ));
      const wasNewProgram = !editing && createdProgram;
      startEdit(undefined);
      await reload();
      if (wasNewProgram) setContentProgram(createdProgram);
    } catch (err) {
      if (publishAfterCover && (createdProgram || editing)) {
        if (createdProgram) { setEditing(createdProgram); setShowForm(true); }
        if (coverStored) setCover(null);
        onError(
          `O programa ficou como rascunho (não foi publicado) porque ${coverStored ? "a publicação não concluiu" : "a capa não subiu"}: ` +
          `${errorMessage(err)} Confira e salve de novo.`,
        );
        await reload();
      } else {
        onError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function setProgramStatus(program: TrainingProgram, status: "draft" | "archived") {
    const question = status === "archived"
      ? `Arquivar "${program.title}"? Ele sai do ar para novas pessoas, e quem já comprou mantém o acesso.`
      : `Voltar "${program.title}" para rascunho? Ele continua fora do ar, só você vê, até você publicar de novo.`;
    if (!window.confirm(question)) return;
    setBusy(true);
    try {
      const { error } = await getSupabase().from("training_programs")
        .update({ status, published_at: null }).eq("id", program.id);
      if (error) throw error;
      await logAdminAction(me.id, "update_program", "program", program.id, { title: program.title, status });
      onNotice(status === "archived"
        ? "Programa arquivado: saiu do ar, e quem comprou mantém o acesso."
        : "Programa voltou para rascunho: só você vê.");
      if (editing?.id === program.id) startEdit(undefined);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function duplicateProgram(program: TrainingProgram) {
    if (!window.confirm(`Duplicar "${program.title}"? A cópia nasce como rascunho (só você vê), com as informações e a capa. Os módulos e as aulas não são copiados.`)) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase.from("training_programs").insert({
        title: `${program.title} (cópia)`,
        subtitle: program.subtitle,
        description: program.description,
        goal: program.goal,
        level: program.level,
        duration_days: program.duration_days,
        price_cents: program.price_cents,
        currency: program.currency,
        audience_gender: program.audience_gender ?? "all",
        audience_age_min: program.audience_age_min ?? null,
        audience_age_max: program.audience_age_max ?? null,
        related_type: program.related_type ?? null,
        related_id: program.related_id ?? null,
        status: "draft",
        published_at: null,
        slug: `${slugify(program.title) || "programa"}-${crypto.randomUUID().slice(0, 6)}`,
        created_by: me.id,
      }).select("*").single();
      if (error) throw error;
      let coverPath: string | null = null;
      if (program.cover_path && !program.cover_path.startsWith("examples/")) {
        const fileName = program.cover_path.split("/").pop() || "capa.jpg";
        const copiedPath = `${data.id}/cover/${fileName}`;
        const { error: copyError } = await supabase.storage.from("program-media").copy(program.cover_path, copiedPath);
        if (!copyError) {
          const { error: coverError } = await supabase.from("training_programs").update({ cover_path: copiedPath }).eq("id", data.id);
          if (!coverError) coverPath = copiedPath;
        }
      }
      await logAdminAction(me.id, "create_program", "program", data.id, {
        title: data.title,
        status: "draft",
        duplicated_from: program.id,
        cover_copied: Boolean(coverPath),
      });
      onNotice(coverPath || !program.cover_path
        ? "Programa duplicado como rascunho: só você vê. Ajuste o que quiser e adicione os módulos e aulas."
        : "Programa duplicado como rascunho, mas sem a capa: escolha uma capa nova no passo 2.");
      await reload();
      startEdit({ ...(data as TrainingProgram), cover_path: coverPath, cover_url: coverPath ? program.cover_url : null });
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteAllExamplePrograms() {
    const count = programs.filter((program) => program.is_example).length;
    if (!count) return;
    if (!window.confirm(`Apagar todos os ${count} programas de exemplo, com módulos e aulas? Programas de verdade não são tocados.`)) return;
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("delete_example_programs");
      if (error) throw error;
      await logAdminAction(me.id, "delete_example_programs", "program", me.id, { deleted: Number(data) || count });
      onNotice(`${Number(data) || count} programa(s) de exemplo apagado(s).`);
      startEdit(undefined);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(program: TrainingProgram) {
    if (!window.confirm(`Excluir definitivamente o programa "${program.title}", módulos e aulas? Se já teve matrícula ou solicitação, a exclusão é bloqueada: arquive em vez disso (quem comprou mantém o acesso).`)) return;
    try {
      const { error } = await getSupabase().from("training_programs").delete().eq("id", program.id);
      if (error) throw error;
      await logAdminAction(me.id, "delete_program", "program", program.id, { title: program.title });
      onNotice("Programa excluído.");
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  return (
    <div className="list">
      <section className="card panel">
        <div className="row" style={{ flexWrap: "wrap" }}>
          <div className="grow">
            <p className="muted small">Seus programas de videoaulas. Rascunho só você vê; publicado aparece para todo mundo.</p>
          </div>
          {programs.some((program) => program.is_example) && (
            <button type="button" className="btn danger" disabled={busy} onClick={() => void deleteAllExamplePrograms()}>
              Apagar programas de exemplo ({programs.filter((program) => program.is_example).length})
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={startNewProgram}>+ Novo programa</button>
        </div>
      </section>

      {showForm && (
      <section className="card panel admin-ux-wizard" ref={formRef}>
        <h2>{editing ? "Editar programa" : "Novo programa"}</h2>
        <AdminUxSteps steps={["Informações", "Preço e capa", "Revisar e publicar"]} step={step} onStep={setStep} />
        <form className="form" onSubmit={save}>
          {step === 0 && (
            <>
              <label>Título do programa<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ex.: Treino em casa em 30 dias" /></label>
              <label>Subtítulo (uma frase curta)<input value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} placeholder="Ex.: Sem equipamentos, no seu ritmo" /></label>
              <label>Descrição<textarea rows={5} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Conte o que a pessoa vai encontrar no programa." /></label>
              <div className="form-row">
                <label>Objetivo<input value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} placeholder="Ex.: emagrecimento" /></label>
                <label>Nível
                  <select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}>
                    <option value="todos">Todos</option><option value="iniciante">Iniciante</option>
                    <option value="intermediario">Intermediário</option><option value="avancado">Avançado</option>
                  </select>
                </label>
                <label>Duração (dias, opcional)<input type="number" min={1} value={form.duration_days} onChange={(e) => setForm({ ...form, duration_days: e.target.value })} /></label>
              </div>
              {!form.title.trim() && <p className="muted small">Dê um título ao programa para continuar.</p>}
            </>
          )}
          {step === 1 && (
            <>
              <label>Capa do programa (foto que aparece na vitrine)
                <FramedFileInput aspect={3 / 2} title="Enquadre a capa do programa" onChange={setCover} onError={onError} />
              </label>
              {(coverPreviewUrl || editing?.cover_url) && (
                <div className="admin-thumb admin-ux-preview-cover">
                  {coverPreviewUrl
                    ? // eslint-disable-next-line @next/next/no-img-element
                      <img src={coverPreviewUrl} alt="Prévia da capa escolhida" />
                    : <SignedImage bucket="program-media" path={editing?.cover_path} url={editing?.cover_url} alt={form.title || "Capa atual"} transformWidth={540} width={540} height={360} />}
                </div>
              )}
              <label>Preço via Pix (R$ — deixe 0 para gratuito)<input type="number" min={0} step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></label>
              <p className="muted small">A pessoa vê: <strong>{adminUxPriceLabel(form.price)}</strong></p>
              <AudienceFields
                value={audience}
                onChange={setAudience}
                relatedOptions={relatedOptions}
                itemLabel="este programa"
              />
            </>
          )}
          {step === 2 && (
            <>
              <label>Situação do programa
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="draft">Rascunho — só você vê</option>
                  <option value="published">Publicado — visível na vitrine</option>
                  <option value="archived">Arquivado — fora do ar (quem comprou mantém o acesso)</option>
                </select>
              </label>
              <p className="muted small">É assim que a pessoa vê o programa:</p>
              <article className="admin-ux-preview">
                <div className="admin-thumb admin-ux-preview-cover">
                  {coverPreviewUrl
                    ? // eslint-disable-next-line @next/next/no-img-element
                      <img src={coverPreviewUrl} alt="" />
                    : editing?.cover_url
                      ? <SignedImage bucket="program-media" path={editing.cover_path} url={editing.cover_url} alt="" transformWidth={540} width={540} height={360} />
                      : <span className="muted small">Sem capa ainda</span>}
                </div>
                <AdminUxStatusBadge status={form.status} long />
                <strong>{form.title.trim() || "Sem título ainda"}</strong>
                {form.subtitle.trim() && <p className="muted">{form.subtitle.trim()}</p>}
                <p>
                  <strong>{adminUxPriceLabel(form.price)}</strong>
                  {form.duration_days ? <span className="muted"> · {form.duration_days} dias</span> : null}
                  {form.goal.trim() ? <span className="muted"> · {form.goal.trim()}</span> : null}
                </p>
                {form.status === "draft" && <p className="muted small">Como rascunho, ninguém além de você vê este programa. Você pode publicar depois, quando as aulas estiverem prontas.</p>}
              </article>
            </>
          )}
          <div className="row" style={{ flexWrap: "wrap" }}>
            {step > 0 && <button type="button" className="btn secondary" disabled={busy} onClick={() => setStep(step - 1)}>← Voltar</button>}
            {step < 2 && (
              <button type="button" className="btn" disabled={busy || (step === 0 && !form.title.trim())} onClick={() => setStep(step + 1)}>Continuar →</button>
            )}
            {step === 2 && (
              <button className="btn" disabled={busy}>
                {busy ? "Salvando..." : form.status === "published" ? "Publicar programa" : form.status === "archived" ? "Salvar arquivado" : "Salvar como rascunho"}
              </button>
            )}
            <button type="button" className="btn secondary" disabled={busy} onClick={() => startEdit(undefined)}>Fechar sem salvar</button>
          </div>
        </form>
      </section>
      )}

      <section className="list">
        {visiblePrograms.length === 0 && <Empty title="Nenhum programa neste filtro"><p>Toque em “Novo programa” acima ou limpe a busca global.</p></Empty>}
        {visiblePrograms.map((program) => (
          <article className="card list-item" key={program.id}>
            <div className="admin-thumb small-thumb admin-ux-list-thumb">
              {program.cover_url
                ? <SignedImage bucket={program.is_example ? undefined : "program-media"} path={program.is_example ? undefined : program.cover_path} url={program.cover_url} alt={program.title} transformWidth={360} width={360} height={360} />
                : <span className="muted small">Sem capa</span>}
            </div>
            <div className="grow">
              <strong>{program.title}</strong>
              <div className="muted small">
                {program.is_example && <span className="badge">Exemplo</span>}{" "}
                <AdminUxStatusBadge status={program.status} />{" "}
                {program.price_cents === 0 ? "Gratuito" : formatMoney(program.price_cents, program.currency)}
                {program.duration_days ? ` · ${program.duration_days} dias` : ""}
                {` · público: ${audienceLabel(program)}`}
              </div>
            </div>
            <button className="btn secondary small" disabled={busy} onClick={() => setContentProgram(program)}>Plataforma de aulas</button>
            <button className="btn secondary small" disabled={busy} onClick={() => setAccessProgram(program)}>Acessos</button>
            <button className="btn secondary small" disabled={busy} onClick={() => startEdit(program)}>Editar</button>
            <AdminMoreActions>
            <button className="btn secondary small" disabled={busy} onClick={() => void duplicateProgram(program)}>Duplicar</button>
            {program.status === "archived"
              ? <button className="btn secondary small" disabled={busy} onClick={() => void setProgramStatus(program, "draft")}>Voltar a rascunho</button>
              : <button className="btn secondary small" disabled={busy} onClick={() => void setProgramStatus(program, "archived")}>Arquivar</button>}
            <button className="btn danger small" disabled={busy} onClick={() => void remove(program)}>Excluir</button>
            </AdminMoreActions>
          </article>
        ))}
      </section>

      {contentProgram && (
        <AdminProgramContent me={me} program={contentProgram} onClose={() => setContentProgram(null)} onNotice={onNotice} onError={onError} />
      )}
      {accessProgram && (
        <AdminProgramAccess program={accessProgram} onClose={() => setAccessProgram(null)} onNotice={onNotice} onError={onError} />
      )}
    </div>
  );
}

/** Acessos do programa: cortesia sem pagamento e tirar acesso,
 *  com registro de quem liberou e aviso pra pessoa. */
function AdminProgramAccess({
  program, onClose, onNotice, onError,
}: {
  program: TrainingProgram;
  onClose: () => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [rows, setRows] = useState<Array<{
    user_id: string; status: string; source: string;
    granted_by: string | null; granted_at: string | null;
    username: string; display_name: string; granted_by_username: string | null;
  }>>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [addUsername, setAddUsername] = useState("");

  const load = useCallback(async () => {
    try {
      const { data, error } = await getSupabase().from("program_enrollments")
        .select("user_id,status,source,granted_by,granted_at")
        .eq("program_id", program.id).order("created_at");
      if (error) throw error;
      const enrollments = (data ?? []) as Array<{
        user_id: string; status: string; source: string;
        granted_by: string | null; granted_at: string | null;
      }>;
      if (!enrollments.length) { setRows([]); return; }
      const profileIds = [...new Set(enrollments.flatMap((row) =>
        [row.user_id, row.granted_by].filter(Boolean) as string[]))];
      const { data: profiles } = await getSupabase().from("profiles")
        .select("id,username,display_name").in("id", profileIds);
      const byId = new Map(((profiles ?? []) as Array<{
        id: string; username: string; display_name: string;
      }>).map((profile) => [profile.id, profile]));
      setRows(enrollments.map((row) => ({
        ...row,
        username: byId.get(row.user_id)?.username ?? "?",
        display_name: byId.get(row.user_id)?.display_name ?? "",
        granted_by_username: row.granted_by
          ? byId.get(row.granted_by)?.username ?? null
          : null,
      })));
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [program.id, onError]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function setAccess(userId: string, active: boolean, username?: string) {
    if (!active && !window.confirm(
      `Tirar o acesso de @${username ?? "esta pessoa"} ao programa "${program.title}"?\n\n` +
      "Ela perde as aulas e não volta sem pagar de novo. Isso não é reembolso: " +
      "devolução do Pix é separada, nas regras de compra. A pessoa é avisada.",
    )) return;
    setBusy(true);
    try {
      const { error } = await getSupabase().rpc("admin_set_program_enrollment", {
        target_program_id: program.id,
        target_user_id: userId,
        make_active: active,
      });
      if (error) throw error;
      onNotice(active
        ? "Acesso liberado sem pagamento (cortesia). A pessoa foi avisada."
        : "Acesso tirado. A pessoa foi avisada.");
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function addByUsername(event: FormEvent) {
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
    await setAccess(data.id, true, username);
  }

  return (
    <Modal title={`Acessos — ${program.title}`} onClose={onClose} wide>
      <div className="list">
        <p className="muted small" style={{ margin: 0 }}>
          Quem tem acesso ao programa. Dá para liberar alguém de cortesia pelo
          @usuário, sem pagamento: a pessoa é avisada e fica registrado quem
          liberou. Tirar o acesso encerra as aulas pra ela.
        </p>
        <form className="form" onSubmit={addByUsername}>
          <label>Liberar acesso de cortesia pelo @usuário
            <input value={addUsername} onChange={(e) => setAddUsername(e.target.value)}
              placeholder="@usuario" />
          </label>
          <button className="btn secondary small" disabled={busy}>
            Liberar acesso de cortesia
          </button>
        </form>
        {loading ? <Loading inline /> : rows.length === 0 ? (
          <p className="muted small">Ninguém tem acesso a este programa ainda.</p>
        ) : rows.map((row) => (
          <div className="list-item" key={row.user_id}>
            <div className="grow">
              <strong>@{row.username}</strong>
              <span className="muted small">
                {" "}{row.display_name} · {{
                  active: "dentro", left: "saiu por vontade própria",
                  expired: "acesso vencido", revoked: "acesso tirado",
                  refunded: "reembolsado",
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
                  <button type="button" className="btn secondary small" disabled={busy}
                    onClick={() => void setAccess(row.user_id, true, row.username)}>
                    Liberar de novo
                  </button>
                )}
                <button type="button" className="btn danger small" disabled={busy}
                  onClick={() => void setAccess(row.user_id, false, row.username)}>
                  Tirar acesso
                </button>
              </>
            ) : (
              <button type="button" className="btn secondary small" disabled={busy}
                onClick={() => void setAccess(row.user_id, true, row.username)}>
                Liberar acesso
              </button>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}

function AdminProgramContent({
  me, program, onClose, onNotice, onError,
}: {
  me: Profile;
  program: TrainingProgram;
  onClose: () => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [modules, setModules] = useState<ProgramModule[]>([]);
  const [editingModule, setEditingModule] = useState<ProgramModule | null>(null);
  const [moduleTitle, setModuleTitle] = useState("");
  const [moduleDescription, setModuleDescription] = useState("");
  const [editingLesson, setEditingLesson] = useState<ProgramLesson | null>(null);
  const [existingContent, setExistingContent] = useState<LessonContent | null>(null);
  const [lesson, setLesson] = useState({
    module_id: "", title: "", description: "", lesson_type: "video",
    duration_minutes: "", is_preview: false, body: "", external_video_url: "", youtube_link: "",
  });
  const [video, setVideo] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [ingredientRows, setIngredientRows] = useState<IngredientDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [optimizing, setOptimizing] = useState<OptimizeProgress | null>(null);
  const optimizeAbortRef = useRef<AbortController | null>(null);
  const [lessonThumbs, setLessonThumbs] = useState<Record<string, { videoUrl: string | null; externalUrl: string | null }>>({});
  const [quickLink, setQuickLink] = useState("");
  const [quickModuleId, setQuickModuleId] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [ytInfo, setYtInfo] = useState<{ title: string | null; channel: string | null; id: string } | null>(null);
  const [dragModuleId, setDragModuleId] = useState<string | null>(null);
  const [dragLesson, setDragLesson] = useState<{ moduleId: string; lessonId: string } | null>(null);

  const load = useCallback(async () => {
    const supabase = getSupabase();
    const { data: moduleRows, error } = await supabase
      .from("program_modules").select("*").eq("program_id", program.id).order("position");
    if (error) { onError(errorMessage(error)); return; }
    const ids = (moduleRows ?? []).map((m: { id: string }) => m.id);
    const { data: lessonRows, error: lessonError } = ids.length
      ? await supabase.from("program_lessons").select("*").in("module_id", ids).order("position")
      : { data: [], error: null };
    if (lessonError) { onError(lessonError.message); return; }
    const rows = ((moduleRows ?? []) as ProgramModule[]).map((module) => ({
      ...module,
      lessons: ((lessonRows ?? []) as ProgramLesson[])
        .filter((item) => item.module_id === module.id)
        .sort((a, b) => a.position - b.position),
    }));
    setModules(rows);
    setLesson((current) => ({ ...current, module_id: current.module_id || rows[0]?.id || "" }));
    // Capas das aulas (primeiro frame do vídeo) para reconhecer cada aula de olho.
    const lessonIds = rows.flatMap((module) => (module.lessons ?? []).map((item) => item.id));
    if (lessonIds.length) {
      const { data: contentRows } = await supabase
        .from("program_lesson_contents")
        .select("lesson_id,video_path,external_video_url")
        .in("lesson_id", lessonIds);
      const contents = (contentRows ?? []) as Array<{ lesson_id: string; video_path: string | null; external_video_url: string | null }>;
      const urls = await signedUrls("program-media", contents.map((item) => item.video_path));
      setLessonThumbs(Object.fromEntries(contents.map((item) => [item.lesson_id, {
        videoUrl: item.video_path ? urls.get(item.video_path) ?? null : null,
        externalUrl: item.external_video_url,
      }])));
    } else {
      setLessonThumbs({});
    }
  }, [onError, program.id]);

  // Busca de dados no Supabase ao montar/trocar dependências; setState ocorre após awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  function startEditModule(module?: ProgramModule) {
    setEditingModule(module ?? null);
    setModuleTitle(module?.title ?? "");
    setModuleDescription(module?.description ?? "");
  }

  async function saveModule(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const supabase = getSupabase();
      if (editingModule) {
        const { error } = await supabase.from("program_modules").update({
          title: moduleTitle.trim(),
          description: moduleDescription,
        }).eq("id", editingModule.id);
        if (error) throw error;
        await logAdminAction(me.id, "update_program_module", "program", program.id, {
          module_id: editingModule.id,
          title: moduleTitle.trim(),
        });
        onNotice("Módulo atualizado.");
      } else {
        const position = Math.max(-1, ...modules.map((module) => module.position)) + 1;
        const { data, error } = await supabase.from("program_modules").insert({
          program_id: program.id,
          title: moduleTitle.trim(),
          description: moduleDescription,
          position,
        }).select("*").single();
        if (error) throw error;
        await logAdminAction(me.id, "create_program_module", "program", program.id, {
          module_id: data.id,
          title: moduleTitle.trim(),
        });
        onNotice("Módulo adicionado.");
      }
      startEditModule(undefined);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteModule(module: ProgramModule) {
    if (!window.confirm(`Excluir o módulo "${module.title}" e suas aulas?`)) return;
    setBusy(true);
    try {
      const { error } = await getSupabase().from("program_modules").delete().eq("id", module.id);
      if (error) throw error;
      await logAdminAction(me.id, "delete_program_module", "program", program.id, {
        module_id: module.id,
        title: module.title,
      });
      if (editingModule?.id === module.id) startEditModule(undefined);
      onNotice("Módulo excluído.");
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function moveModule(module: ProgramModule, delta: -1 | 1) {
    const index = modules.findIndex((item) => item.id === module.id);
    const other = modules[index + delta];
    if (!other) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const temporaryPosition = Math.max(module.position, other.position) + 10_000;
      let result = await supabase.from("program_modules").update({ position: temporaryPosition }).eq("id", module.id);
      if (result.error) throw result.error;
      result = await supabase.from("program_modules").update({ position: module.position }).eq("id", other.id);
      if (result.error) throw result.error;
      result = await supabase.from("program_modules").update({ position: other.position }).eq("id", module.id);
      if (result.error) throw result.error;
      await logAdminAction(me.id, "reorder_program_module", "program", program.id, {
        module_id: module.id,
        direction: delta < 0 ? "up" : "down",
      });
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function resetLessonForm(moduleId = lesson.module_id) {
    setEditingLesson(null);
    setExistingContent(null);
    setIngredientRows([]);
    setVideo(null);
    setCover(null);
    setAttachment(null);
    setLesson({
      module_id: moduleId,
      title: "",
      description: "",
      lesson_type: "video",
      duration_minutes: "",
      is_preview: false,
      body: "",
      external_video_url: "",
      youtube_link: "",
    });
  }

  async function startEditLesson(item: ProgramLesson) {
    setBusy(true);
    try {
      const { data, error } = await getSupabase()
        .from("program_lesson_contents")
        .select("*")
        .eq("lesson_id", item.id)
        .maybeSingle();
      if (error) throw error;
      const content = (data ?? null) as LessonContent | null;
      const ingredients = item.lesson_type === "recipe"
        ? await loadRecipeIngredients({ lessonIds: [item.id] }).catch(() => [])
        : [];
      setIngredientRows(ingredients.map((row) => ({
        name: row.name, quantity: row.quantity, unit: row.unit, section: row.section,
      })));
      setEditingLesson(item);
      setExistingContent(content);
      setVideo(null);
      setCover(null);
      setAttachment(null);
      setLesson({
        module_id: item.module_id,
        title: item.title,
        description: item.description,
        lesson_type: item.lesson_type,
        duration_minutes: item.duration_seconds ? String(item.duration_seconds / 60) : "",
        is_preview: item.is_preview,
        body: content?.body ?? "",
        external_video_url: content?.external_video_url ?? "",
        youtube_link: content?.youtube_video_id
          ? `https://www.youtube.com/watch?v=${content.youtube_video_id}` : "",
      });
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveLesson(event: FormEvent) {
    event.preventDefault();
    if (!lesson.module_id) { onError("Crie um módulo antes de adicionar aulas."); return; }
    if (lesson.lesson_type === "recipe") {
      const ingredientError = validateRecipeIngredients(ingredientRows);
      if (ingredientError) { onError(ingredientError); return; }
    }
    // Vídeo por URL do YouTube (pode ser não listado): confere se
    // toca incorporado antes de salvar, e guarda o canal pro crédito.
    let youtubeId: string | null = null;
    let youtubeChannel: string | null = null;
    if (lesson.youtube_link.trim()) {
      youtubeId = parseYouTubeVideoId(lesson.youtube_link);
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
      const selectedModule = modules.find((item) => item.id === lesson.module_id);
      const lessonPayload = {
        module_id: lesson.module_id,
        title: lesson.title.trim(),
        description: lesson.description,
        lesson_type: lesson.lesson_type,
        duration_seconds: lesson.duration_minutes ? Math.round(Number(lesson.duration_minutes) * 60) : null,
        is_preview: lesson.lesson_type === "video" && lesson.is_preview,
      };

      // Mídia sobe ANTES de criar/atualizar a aula: se o upload
      // falhar, nenhuma aula nova sem vídeo aparece para quem comprou
      // e a aula editada continua como estava.
      const lessonId = editingLesson?.id ?? crypto.randomUUID();
      let videoPath = existingContent?.video_path ?? null;
      let coverPath = existingContent?.cover_path ?? null;
      let attachmentPath = existingContent?.attachment_path ?? null;
      const results: OptimizeResult[] = [];
      if (video) {
        const controller = new AbortController();
        optimizeAbortRef.current = controller;
        const result = await optimizeMediaForUpload(video, {
          signal: controller.signal,
          onProgress: setOptimizing,
        });
        setOptimizing(null);
        results.push(result);
        videoPath = `${program.id}/lessons/${lessonId}/${safeFileName(result.file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("program-media", videoPath, result.file, { upsert: true });
        if (uploadError) throw uploadError;
      }
      if (cover) {
        const result = await optimizeMediaForUpload(cover);
        results.push(result);
        coverPath = `${program.id}/lessons/${lessonId}/capa-${safeFileName(result.file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("program-media", coverPath, result.file, { upsert: true });
        if (uploadError) throw uploadError;
      }
      if (attachment) {
        const result = await optimizeMediaForUpload(attachment);
        results.push(result);
        attachmentPath = `${program.id}/lessons/${lessonId}/anexo-${safeFileName(result.file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("program-media", attachmentPath, result.file, { upsert: true });
        if (uploadError) throw uploadError;
      }

      if (editingLesson) {
        const position = editingLesson.module_id === lesson.module_id
          ? editingLesson.position
          : Math.max(-1, ...(selectedModule?.lessons ?? []).map((item) => item.position)) + 1;
        const { error } = await supabase.from("program_lessons")
          .update({ ...lessonPayload, position })
          .eq("id", editingLesson.id);
        if (error) throw error;
      } else {
        const position = Math.max(-1, ...(selectedModule?.lessons ?? []).map((item) => item.position)) + 1;
        const { error } = await supabase.from("program_lessons").insert({
          id: lessonId,
          ...lessonPayload,
          position,
        });
        if (error) throw error;
      }

      const { error: contentError } = await supabase.from("program_lesson_contents").upsert({
        lesson_id: lessonId,
        body: lesson.body,
        video_path: videoPath,
        youtube_video_id: youtubeId,
        youtube_channel: youtubeChannel,
        cover_path: coverPath,
        external_video_url: lesson.external_video_url.trim() || null,
        attachment_path: attachmentPath,
      });
      if (contentError) throw contentError;

      await saveRecipeIngredients(
        { lessonId },
        lesson.lesson_type === "recipe" ? ingredientRows : [],
      );

      await logAdminAction(
        me.id,
        editingLesson ? "update_program_lesson" : "create_program_lesson",
        "program",
        program.id,
        { lesson_id: lessonId, module_id: lesson.module_id, title: lesson.title.trim() },
      );
      onNotice(withOptimizationNotice(editingLesson ? "Aula atualizada." : "Aula adicionada.", results));
      resetLessonForm(lesson.module_id);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setOptimizing(null);
      setBusy(false);
    }
  }

  async function fetchYouTubeInfo(link: string) {
    const id = parseYouTubeVideoId(link);
    if (!id) { setYtInfo(null); return; }
    const check = await checkYouTubeVideo(id);
    if (!check.ok) { setYtInfo(null); onError(check.message); return; }
    setYtInfo({ title: check.title, channel: check.channelName, id });
    setLesson((current) => ({
      ...current,
      title: current.title.trim() ? current.title : (check.title ?? current.title),
    }));
  }

  async function ensureModule(): Promise<ProgramModule> {
    const existing = modules.find((m) => m.id === quickModuleId) ?? modules[modules.length - 1];
    if (existing) return existing;
    const { data, error } = await getSupabase().from("program_modules").insert({
      program_id: program.id, title: "Módulo 1", description: "", position: 0,
    }).select("*").single();
    if (error) throw error;
    return { ...(data as ProgramModule), lessons: [] };
  }

  async function quickAddLesson(event: FormEvent) {
    event.preventDefault();
    const youtubeId = parseYouTubeVideoId(quickLink);
    if (!youtubeId) { onError("Cole o link do vídeo do YouTube (pode ser não listado)."); return; }
    setBusy(true);
    try {
      const check = await checkYouTubeVideo(youtubeId);
      if (!check.ok) { onError(check.message); return; }
      const targetModule = await ensureModule();
      const lessonId = crypto.randomUUID();
      const position = Math.max(-1, ...(targetModule.lessons ?? []).map((item) => item.position)) + 1;
      const supabase = getSupabase();
      const { error } = await supabase.from("program_lessons").insert({
        id: lessonId, module_id: targetModule.id,
        title: check.title?.trim() || "Videoaula", description: "",
        lesson_type: "video", duration_seconds: null, is_preview: false, position,
      });
      if (error) throw error;
      const { error: contentError } = await supabase.from("program_lesson_contents").upsert({
        lesson_id: lessonId, body: "", video_path: null,
        youtube_video_id: youtubeId, youtube_channel: check.channelName,
        cover_path: null, external_video_url: null, attachment_path: null,
      });
      if (contentError) throw contentError;
      onNotice(`Aula "${check.title ?? "Videoaula"}" adicionada. Cole o próximo link pra continuar.`);
      setQuickLink("");
      setQuickModuleId(targetModule.id);
      await load();
    } catch (err) { onError(errorMessage(err)); } finally { setBusy(false); }
  }

  async function addModuleQuick() {
    const number = modules.length + 1;
    setBusy(true);
    try {
      const { error } = await getSupabase().from("program_modules").insert({
        program_id: program.id, title: `Módulo ${number}`, description: "",
        position: Math.max(-1, ...modules.map((m) => m.position)) + 1,
      });
      if (error) throw error;
      onNotice(`Módulo ${number} criado. Adicione as aulas dele colando os links.`);
      await load();
    } catch (err) { onError(errorMessage(err)); } finally { setBusy(false); }
  }

  async function duplicateModule(module: ProgramModule) {
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase.from("program_modules").insert({
        program_id: program.id, title: `${module.title} (cópia)`,
        description: module.description,
        position: Math.max(-1, ...modules.map((m) => m.position)) + 1,
      }).select("*").single();
      if (error) throw error;
      for (const [index, item] of (module.lessons ?? []).entries()) {
        const { data: content } = await supabase.from("program_lesson_contents")
          .select("*").eq("lesson_id", item.id).maybeSingle();
        const newId = crypto.randomUUID();
        const { error: lessonError } = await supabase.from("program_lessons").insert({
          id: newId, module_id: (data as ProgramModule).id, title: item.title,
          description: item.description, lesson_type: item.lesson_type,
          duration_seconds: item.duration_seconds, is_preview: false, position: index,
        });
        if (lessonError) throw lessonError;
        const c = content as LessonContent | null;
        const { error: contentError } = await supabase.from("program_lesson_contents").upsert({
          lesson_id: newId, body: c?.body ?? "", video_path: c?.video_path ?? null,
          youtube_video_id: c?.youtube_video_id ?? null, youtube_channel: c?.youtube_channel ?? null,
          cover_path: c?.cover_path ?? null, external_video_url: c?.external_video_url ?? null,
          attachment_path: c?.attachment_path ?? null,
        });
        if (contentError) throw contentError;
      }
      onNotice(`Módulo "${module.title}" duplicado com as aulas junto.`);
      await load();
    } catch (err) { onError(errorMessage(err)); } finally { setBusy(false); }
  }

  async function duplicateLesson(module: ProgramModule, item: ProgramLesson) {
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { data: content } = await supabase.from("program_lesson_contents")
        .select("*").eq("lesson_id", item.id).maybeSingle();
      const newId = crypto.randomUUID();
      const { error } = await supabase.from("program_lessons").insert({
        id: newId, module_id: module.id, title: `${item.title} (cópia)`,
        description: item.description, lesson_type: item.lesson_type,
        duration_seconds: item.duration_seconds, is_preview: false,
        position: Math.max(-1, ...(module.lessons ?? []).map((row) => row.position)) + 1,
      });
      if (error) throw error;
      const c = content as LessonContent | null;
      const { error: contentError } = await supabase.from("program_lesson_contents").upsert({
        lesson_id: newId, body: c?.body ?? "", video_path: c?.video_path ?? null,
        youtube_video_id: c?.youtube_video_id ?? null, youtube_channel: c?.youtube_channel ?? null,
        cover_path: c?.cover_path ?? null, external_video_url: c?.external_video_url ?? null,
        attachment_path: c?.attachment_path ?? null,
      });
      if (contentError) throw contentError;
      onNotice(`Aula "${item.title}" duplicada.`);
      await load();
    } catch (err) { onError(errorMessage(err)); } finally { setBusy(false); }
  }

  function startNewLessonIn(module: ProgramModule) {
    resetLessonForm(module.id);
    setYtInfo(null);
    window.setTimeout(() => {
      document.getElementById("admin-program-lesson-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  async function setPreviewLesson(item: ProgramLesson) {
    const { error } = await getSupabase().from("program_lessons")
      .update({ is_preview: true }).eq("id", item.id);
    if (error) { onError(errorMessage(error)); return; }
    onNotice(`"${item.title}" é agora a aula liberada grátis (chamada) deste programa.`);
    await load();
  }

  async function deleteLesson(item: ProgramLesson) {
    if (!window.confirm(`Excluir a aula "${item.title}"?`)) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { data: content } = await supabase
        .from("program_lesson_contents")
        .select("video_path,attachment_path")
        .eq("lesson_id", item.id)
        .maybeSingle();
      const { error } = await supabase.from("program_lessons").delete().eq("id", item.id);
      if (error) throw error;
      const paths = [content?.video_path, content?.attachment_path].filter(Boolean) as string[];
      if (paths.length) await supabase.storage.from("program-media").remove(withVariantPaths(paths));
      await logAdminAction(me.id, "delete_program_lesson", "program", program.id, {
        lesson_id: item.id,
        title: item.title,
      });
      if (editingLesson?.id === item.id) resetLessonForm(item.module_id);
      onNotice("Aula excluída.");
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function moveLesson(module: ProgramModule, item: ProgramLesson, delta: -1 | 1) {
    const lessons = module.lessons ?? [];
    const index = lessons.findIndex((lessonItem) => lessonItem.id === item.id);
    const other = lessons[index + delta];
    if (!other) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const temporaryPosition = Math.max(item.position, other.position) + 10_000;
      let result = await supabase.from("program_lessons").update({ position: temporaryPosition }).eq("id", item.id);
      if (result.error) throw result.error;
      result = await supabase.from("program_lessons").update({ position: item.position }).eq("id", other.id);
      if (result.error) throw result.error;
      result = await supabase.from("program_lessons").update({ position: other.position }).eq("id", item.id);
      if (result.error) throw result.error;
      await logAdminAction(me.id, "reorder_program_lesson", "program", program.id, {
        lesson_id: item.id,
        module_id: module.id,
        direction: delta < 0 ? "up" : "down",
      });
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function persistOrder(table: "program_modules" | "program_lessons", ordered: Array<{ id: string }>) {
    const supabase = getSupabase();
    // Duas voltas com posições temporárias para não bater em posição repetida.
    const base = 10_000;
    for (const [index, item] of ordered.entries()) {
      const { error } = await supabase.from(table).update({ position: base + index }).eq("id", item.id);
      if (error) throw error;
    }
    for (const [index, item] of ordered.entries()) {
      const { error } = await supabase.from(table).update({ position: index }).eq("id", item.id);
      if (error) throw error;
    }
  }

  async function reorderModules(fromId: string, toId: string) {
    if (fromId === toId || busy) return;
    const fromIndex = modules.findIndex((item) => item.id === fromId);
    const toIndex = modules.findIndex((item) => item.id === toId);
    if (fromIndex < 0 || toIndex < 0) return;
    const ordered = [...modules];
    const [moved] = ordered.splice(fromIndex, 1);
    ordered.splice(toIndex, 0, moved);
    setModules(ordered);
    setBusy(true);
    try {
      await persistOrder("program_modules", ordered);
      await logAdminAction(me.id, "reorder_program_module", "program", program.id, { module_id: fromId, direction: "drag" });
      onNotice("Ordem dos módulos atualizada.");
      await load();
    } catch (err) {
      onError(errorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function reorderLessons(module: ProgramModule, fromId: string, toId: string) {
    if (fromId === toId || busy) return;
    const lessons = module.lessons ?? [];
    const fromIndex = lessons.findIndex((item) => item.id === fromId);
    const toIndex = lessons.findIndex((item) => item.id === toId);
    if (fromIndex < 0 || toIndex < 0) return;
    const ordered = [...lessons];
    const [moved] = ordered.splice(fromIndex, 1);
    ordered.splice(toIndex, 0, moved);
    setModules((current) => current.map((item) => item.id === module.id ? { ...item, lessons: ordered } : item));
    setBusy(true);
    try {
      await persistOrder("program_lessons", ordered);
      await logAdminAction(me.id, "reorder_program_lesson", "program", program.id, { lesson_id: fromId, module_id: module.id, direction: "drag" });
      onNotice("Ordem das aulas atualizada.");
      await load();
    } catch (err) {
      onError(errorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Plataforma de aulas: ${program.title}`} onClose={onClose} wide>
      <div className="list">
        <div className="row" style={{ flexWrap: "wrap" }}>
          <AdminUxStatusBadge status={program.status} long />
          <span className="muted small">
            {program.status === "published"
              ? "Este programa está no ar: as aulas abaixo são o que a pessoa vê."
              : program.status === "archived"
                ? "Este programa está arquivado: fora do ar para novas pessoas."
                : "Este programa ainda é rascunho: monte os módulos e as aulas e publique quando estiver pronto."}
          </span>
        </div>
        <section className="card panel admin-quick-add">
          <h3>Adicionar aula pelo link do YouTube</h3>
          <form className="form" onSubmit={quickAddLesson}>
            <label>Link da aula (pode ser não listado)
              <input type="url" value={quickLink} required
                onChange={(e) => setQuickLink(e.target.value)}
                placeholder="Cole aqui: https://www.youtube.com/watch?v=..." />
              <span className="muted small">A Movah traz o título e o crédito do canal sozinha. Sem módulo ainda? Ela cria o Módulo 1 pra você.</span>
            </label>
            {modules.length > 0 && (
              <label>Em qual módulo
                <select value={quickModuleId || modules[modules.length - 1].id}
                  onChange={(e) => setQuickModuleId(e.target.value)}>
                  {modules.map((module, index) => (
                    <option key={module.id} value={module.id}>Módulo {index + 1} · {module.title}</option>
                  ))}
                </select>
              </label>
            )}
            <button className="btn" disabled={busy}>{busy ? "Adicionando..." : "+ Adicionar aula"}</button>
          </form>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => void addModuleQuick()}>
              + Adicionar módulo
            </button>
            <button type="button" className="btn secondary" onClick={() => setShowPreview((v) => !v)}>
              {showPreview ? "Esconder prévia" : "Ver como a pessoa vê"}
            </button>
          </div>
          {showPreview && (
            <div className="admin-preview-schedule">
              <strong>{program.title}</strong>
              {modules.length === 0 && <p className="muted small">Nenhum módulo ainda. Adicione a primeira aula pelo link acima.</p>}
              {modules.map((module, moduleIndex) => (
                <div key={module.id}>
                  <p><strong>Módulo {moduleIndex + 1} · {module.title}</strong></p>
                  {(module.lessons ?? []).length === 0
                    ? <p className="muted small">Sem aulas neste módulo ainda.</p>
                    : (module.lessons ?? []).map((item, index) => (
                      <p key={item.id} className="muted small">
                        {moduleIndex + 1}.{index + 1} {item.title} · {lessonTypeLabelAdmin(item.lesson_type)}
                        {item.is_preview ? " · aula liberada grátis" : ""}
                      </p>
                    ))}
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="card panel">
          <h3>{editingModule ? "Editar módulo" : "Novo módulo"}</h3>
          <form className="form" onSubmit={saveModule}>
            <label>Título<input required value={moduleTitle} onChange={(e) => setModuleTitle(e.target.value)} /></label>
            <label>Descrição<textarea rows={2} value={moduleDescription} onChange={(e) => setModuleDescription(e.target.value)} /></label>
            <div className="row">
              <button className="btn" disabled={busy}>{busy ? "Salvando..." : editingModule ? "Salvar módulo" : "Adicionar módulo"}</button>
              {editingModule && <button type="button" className="btn secondary" onClick={() => startEditModule(undefined)}>Cancelar</button>}
            </div>
          </form>
        </section>

        {modules.length > 0 && <p className="muted small">Arraste um módulo ou uma aula para mudar a ordem — ou use as setinhas ↑ ↓.</p>}
        {modules.map((module, moduleIndex) => (
          <section
            className={`card panel admin-ux-module${dragModuleId === module.id ? " admin-ux-dragging" : ""}`}
            key={module.id}
            draggable={!busy}
            onDragStart={(e) => { setDragModuleId(module.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", module.id); }}
            onDragOver={(e) => { if (dragModuleId && dragModuleId !== module.id) e.preventDefault(); }}
            onDrop={(e) => { e.preventDefault(); if (dragModuleId) void reorderModules(dragModuleId, module.id); setDragModuleId(null); }}
            onDragEnd={() => setDragModuleId(null)}
          >
            <div className="row" style={{ flexWrap: "wrap" }}>
              <span className="muted small" title="Arraste para reordenar" aria-hidden="true">⠿</span>
              <h3 className="grow">Módulo {moduleIndex + 1} · {module.title}</h3>
              <button className="btn secondary small" disabled={busy || moduleIndex === 0} onClick={() => void moveModule(module, -1)}>↑</button>
              <button className="btn secondary small" disabled={busy || moduleIndex === modules.length - 1} onClick={() => void moveModule(module, 1)}>↓</button>
              <button className="btn secondary small" disabled={busy} onClick={() => startEditModule(module)}>Editar</button>
              <button className="btn secondary small" disabled={busy} onClick={() => void duplicateModule(module)}>Duplicar módulo</button>
              <button className="btn danger small" disabled={busy} onClick={() => void deleteModule(module)}>Excluir módulo</button>
            </div>
            {module.description && <p className="muted">{module.description}</p>}
            <div className="list">
              {(module.lessons ?? []).map((item, lessonIndex) => {
                const thumb = lessonThumbs[item.id];
                const externalVideo = thumb?.externalUrl && /\.(mp4|webm|mov)(\?|$)/i.test(thumb.externalUrl) ? thumb.externalUrl : null;
                const thumbSrc = thumb?.videoUrl ?? externalVideo;
                return (
                <div
                  className={`list-item admin-ux-lesson${dragLesson?.lessonId === item.id ? " admin-ux-dragging" : ""}`}
                  key={item.id}
                  draggable={!busy}
                  onDragStart={(e) => { e.stopPropagation(); setDragLesson({ moduleId: module.id, lessonId: item.id }); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", item.id); }}
                  onDragOver={(e) => { if (dragLesson?.moduleId === module.id && dragLesson.lessonId !== item.id) { e.preventDefault(); e.stopPropagation(); } }}
                  onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (dragLesson?.moduleId === module.id) void reorderLessons(module, dragLesson.lessonId, item.id); setDragLesson(null); }}
                  onDragEnd={() => setDragLesson(null)}
                >
                  <span className="muted small" title="Arraste para reordenar" aria-hidden="true">⠿</span>
                  <div className="admin-thumb small-thumb admin-ux-lesson-thumb">
                    {thumbSrc
                      ? <VideoThumb src={thumbSrc} />
                      : <span className="muted small">{lessonTypeLabelAdmin(item.lesson_type)}</span>}
                  </div>
                  <span className="grow">
                    <strong>Aula {moduleIndex + 1}.{lessonIndex + 1} · {item.title}</strong>
                    <span className="muted small" style={{ display: "block" }}>
                      {lessonTypeLabelAdmin(item.lesson_type)}{item.is_preview ? " · aula liberada grátis" : ""}
                      {item.duration_seconds ? ` · ${Math.round(item.duration_seconds / 60)} min` : ""}
                    </span>
                  </span>
                  <button className="btn secondary small" disabled={busy || lessonIndex === 0} onClick={() => void moveLesson(module, item, -1)}>↑</button>
                  <button className="btn secondary small" disabled={busy || lessonIndex === (module.lessons?.length ?? 1) - 1} onClick={() => void moveLesson(module, item, 1)}>↓</button>
                  {item.lesson_type === "video" && !item.is_preview && (
                    <button className="btn secondary small" disabled={busy} onClick={() => void setPreviewLesson(item)}>Liberar grátis</button>
                  )}
                  <button className="btn secondary small" disabled={busy} onClick={() => void startEditLesson(item)}>Editar</button>
                  <button className="btn secondary small" disabled={busy} onClick={() => void duplicateLesson(module, item)}>Duplicar</button>
                  <button className="btn danger small" disabled={busy} onClick={() => void deleteLesson(item)}>Excluir</button>
                </div>
                );
              })}
              {(module.lessons ?? []).length === 0 && <p className="muted">Sem aulas neste módulo.</p>}
              <button type="button" className="btn small" disabled={busy}
                onClick={() => startNewLessonIn(module)}>
                + Adicionar aula neste módulo
              </button>
            </div>
          </section>
        ))}

        <section className="card panel" id="admin-program-lesson-form">
          <h3>{editingLesson ? "Editar aula" : "Nova aula"}</h3>
          <form className="form" onSubmit={saveLesson}>
            <label>Módulo
              <select required value={lesson.module_id} onChange={(e) => setLesson({ ...lesson, module_id: e.target.value })}>
                <option value="">Selecione</option>
                {modules.map((module, index) => <option key={module.id} value={module.id}>Módulo {index + 1} · {module.title}</option>)}
              </select>
            </label>
            <label>Título<input required value={lesson.title} onChange={(e) => setLesson({ ...lesson, title: e.target.value })} /></label>
            <label>Descrição<textarea rows={2} value={lesson.description} onChange={(e) => setLesson({ ...lesson, description: e.target.value })} /></label>
            <div className="form-row">
              <label>Tipo
                <select value={lesson.lesson_type} onChange={(e) => setLesson({ ...lesson, lesson_type: e.target.value })}>
                  <option value="video">Vídeo</option><option value="workout">Treino</option>
                  <option value="recipe">Receita</option>
                  <option value="text">Texto</option><option value="live">Ao vivo</option>
                </select>
              </label>
              <label>Duração (minutos)<input type="number" min={0} step="0.5" value={lesson.duration_minutes} onChange={(e) => setLesson({ ...lesson, duration_minutes: e.target.value })} /></label>
            </div>
            <label>
              {editingLesson && existingContent?.video_path ? "Substituir vídeo da aula" : "Vídeo da aula"}
              <input type="file" accept="video/*" onChange={(e) => setVideo(e.target.files?.[0] ?? null)} />
            </label>
            <label>Link do YouTube da aula (pode ser não listado)
              <input type="url" value={lesson.youtube_link}
                onChange={(e) => setLesson({ ...lesson, youtube_link: e.target.value })}
                onBlur={(e) => void fetchYouTubeInfo(e.target.value)}
                onPaste={(e) => {
                  const text = e.clipboardData.getData("text");
                  if (text) window.setTimeout(() => void fetchYouTubeInfo(text), 50);
                }}
                placeholder="Cole o link: título, capa e crédito vêm sozinhos" />
              <span className="muted small">Suba o vídeo no YouTube como não listado, cole o link e a aula toca dentro da Movah. Conferimos se toca incorporado antes de salvar.</span>
            </label>
            {ytInfo && (
              <div className="admin-yt-preview">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={youTubeThumbnailUrl(ytInfo.id)} alt="" />
                <span><strong>{ytInfo.title ?? "Videoaula"}</strong>
                  {ytInfo.channel && <small>Crédito: {ytInfo.channel}</small>}</span>
              </div>
            )}
            <label>Capa da aula (foto)
              <input type="file" accept="image/*" onChange={(e) => setCover(e.target.files?.[0] ?? null)} />
              <span className="muted small">{existingContent?.cover_path && !cover ? "Já tem capa. Escolha outra só se quiser trocar." : "Aparece no cronograma, ao lado do título da aula."}</span>
            </label>
            <label>Ou outro link de vídeo (endereço https)<input type="url" value={lesson.external_video_url} onChange={(e) => setLesson({ ...lesson, external_video_url: e.target.value })} placeholder="https://..." /></label>
            <label>
              {editingLesson && existingContent?.attachment_path ? "Substituir material complementar" : "Material complementar"}
              <input type="file" accept="application/pdf,image/*" onChange={(e) => setAttachment(e.target.files?.[0] ?? null)} />
            </label>
            <label>{lesson.lesson_type === "recipe" ? "Modo de preparo" : "Texto / ficha de treino"}<textarea rows={6} value={lesson.body} onChange={(e) => setLesson({ ...lesson, body: e.target.value })} /></label>
            {lesson.lesson_type === "recipe" && (
              <IngredientEditor value={ingredientRows} onChange={setIngredientRows} />
            )}
            <label className="checkbox">
              <input type="checkbox" checked={lesson.is_preview && lesson.lesson_type === "video"} disabled={lesson.lesson_type !== "video"} onChange={(e) => setLesson({ ...lesson, is_preview: e.target.checked })} />
              Aula liberada grátis — vídeo de chamada que qualquer pessoa assiste antes de entrar (só uma por programa; marcar esta troca a anterior)
            </label>
            {optimizing && (
              <MediaOptimizeProgress
                percent={optimizing.percent}
                label={optimizing.label}
                onCancel={() => optimizeAbortRef.current?.abort()}
              />
            )}
            <div className="row">
              <button className="btn" disabled={busy}>{optimizing ? "Preparando vídeo..." : busy ? "Salvando aula..." : editingLesson ? "Salvar aula" : "Adicionar aula"}</button>
              {editingLesson && <button type="button" className="btn secondary" onClick={() => resetLessonForm(lesson.module_id)}>Cancelar edição</button>}
            </div>
          </form>
        </section>
      </div>
    </Modal>
  );
}

function AdminProducts({
  me, globalQuery, products, categories, reload, onNotice, onError,
}: {
  me: Profile;
  globalQuery: string;
  products: Product[];
  categories: ProductCategory[];
  reload: () => Promise<void>;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [editing, setEditing] = useState<Product | null>(null);
  const [image, setImage] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ProductCategory | null>(null);
  const [categoryForm, setCategoryForm] = useState({ name: "", description: "", position: "0", is_active: true });
  const [form, setForm] = useState({
    category_id: "", name: "", description: "", price: "0", compare_at: "", stock: "0", sku: "", status: "draft",
  });
  const [audience, setAudience] = useState<AudienceFormValue>({ ...EMPTY_AUDIENCE });
  const { options: relatedOptions, loaded: relatedLoaded } = useRelatedOptions(
    editing ? { type: "product", id: editing.id } : null,
  );
  const [variantProduct, setVariantProduct] = useState<Product | null>(null);
  const [editingVariant, setEditingVariant] = useState<ProductVariant | null>(null);
  const [variant, setVariant] = useState({ name: "", price: "", stock: "0", sku: "", is_active: true });
  const [imageProduct, setImageProduct] = useState<Product | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [step, setStep] = useState(0);
  const formRef = useRef<HTMLElement | null>(null);
  const imagePreviewUrl = useAdminUxObjectUrl(image);
  const [imageAltDrafts, setImageAltDrafts] = useState<Record<string, string>>({});
  const normalizedQuery = globalQuery.trim().toLowerCase();
  const visibleProducts = products.filter((product) =>
    !normalizedQuery || [product.name, product.sku, product.category?.name, product.status]
      .some((value) => value?.toLowerCase().includes(normalizedQuery)),
  );

  function startNewProduct() {
    setEditing(null);
    setAudience({ ...EMPTY_AUDIENCE });
    setImage(null);
    setStep(0);
    setForm({
      category_id: categories.find((category) => category.is_active)?.id ?? "",
      name: "", description: "", price: "0", compare_at: "", stock: "0", sku: "", status: "draft",
    });
    setShowForm(true);
  }

  function startEdit(product?: Product) {
    setEditing(product ?? null);
    setAudience(audienceFromRow(product));
    setImage(null);
    setStep(0);
    setShowForm(Boolean(product));
    setForm(product ? {
      category_id: product.category_id ?? "",
      name: product.name,
      description: product.description,
      price: String(product.price_cents / 100),
      compare_at: product.compare_at_price_cents ? String(product.compare_at_price_cents / 100) : "",
      stock: String(product.stock_quantity),
      sku: product.sku ?? "",
      status: product.status,
    } : {
      category_id: categories.find((category) => category.is_active)?.id ?? "",
      name: "", description: "", price: "0", compare_at: "", stock: "0", sku: "", status: "draft",
    });
  }

  function startEditCategory(category?: ProductCategory) {
    setEditingCategory(category ?? null);
    setCategoryForm(category ? {
      name: category.name,
      description: category.description,
      position: String(category.position),
      is_active: category.is_active,
    } : {
      name: "",
      description: "",
      position: String(Math.max(-1, ...categories.map((item) => item.position)) + 1),
      is_active: true,
    });
  }

  async function saveCategory(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const supabase = getSupabase();
      const payload = {
        name: categoryForm.name.trim(),
        description: categoryForm.description,
        position: Number(categoryForm.position) || 0,
        is_active: categoryForm.is_active,
      };
      let categoryId = editingCategory?.id;
      if (editingCategory) {
        const { error } = await supabase.from("product_categories").update(payload).eq("id", editingCategory.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("product_categories").insert({
          ...payload,
          slug: `${slugify(categoryForm.name) || "categoria"}-${crypto.randomUUID().slice(0, 5)}`,
        }).select("*").single();
        if (error) throw error;
        categoryId = data.id;
      }
      if (categoryId) {
        await logAdminAction(
          me.id,
          editingCategory ? "update_product_category" : "create_product_category",
          "product_category",
          categoryId,
          { name: payload.name, is_active: payload.is_active },
        );
      }
      onNotice(editingCategory ? "Categoria atualizada." : "Categoria criada.");
      startEditCategory(undefined);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteCategory(category: ProductCategory) {
    if (!window.confirm(`Excluir a categoria "${category.name}"? Produtos nela ficarão sem categoria.`)) return;
    setBusy(true);
    try {
      const { error } = await getSupabase().from("product_categories").delete().eq("id", category.id);
      if (error) throw error;
      await logAdminAction(me.id, "delete_product_category", "product_category", category.id, { name: category.name });
      if (editingCategory?.id === category.id) startEditCategory(undefined);
      onNotice("Categoria excluída.");
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  // Atalho ?novo=1: abre direto o cadastro de um produto novo.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (new URLSearchParams(window.location.search).get("novo") === "1") startNewProduct();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (showForm) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [showForm]);

  async function save(event: FormEvent) {
    event.preventDefault();
    // Enter no meio do passo a passo só avança; salvar é no passo final.
    if (step < 2) {
      if (step === 0 && !form.name.trim()) { onError("Dê um nome ao produto para continuar."); return; }
      setStep(step + 1);
      return;
    }
    if (!form.name.trim()) { setStep(0); onError("Dê um nome ao produto para continuar."); return; }
    const audienceError = validateAudience(audience, relatedLoaded ? relatedOptions : null);
    if (audienceError) { setStep(1); onError(audienceError); return; }
    setBusy(true);
    const supabase = getSupabase();
    // Colocar à venda só depois que a foto subir: sem foto anterior,
    // o produto nasce/continua rascunho até o upload concluir.
    const activateAfterImage = Boolean(image) && form.status === "active"
      && !(editing?.images?.length);
    let createdProduct: Product | null = null;
    let imageStored = false;
    try {
      const payload = {
        category_id: form.category_id || null,
        name: form.name.trim(),
        description: form.description,
        price_cents: Math.round(Number(form.price.replace(",", ".")) * 100),
        compare_at_price_cents: form.compare_at ? Math.round(Number(form.compare_at.replace(",", ".")) * 100) : null,
        currency: "BRL",
        stock_quantity: Number(form.stock) || 0,
        sku: form.sku.trim() || null,
        status: activateAfterImage ? "draft" : form.status,
        ...audiencePayload(audience),
      };
      let productId = editing?.id;
      if (editing) {
        const { error } = await supabase.from("products").update(payload).eq("id", editing.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("products").insert({
          ...payload,
          slug: `${slugify(form.name) || "produto"}-${crypto.randomUUID().slice(0, 6)}`,
          created_by: me.id,
        }).select("*").single();
        if (error) throw error;
        productId = data.id;
        createdProduct = data as Product;
      }
      const results: OptimizeResult[] = [];
      if (image && productId) {
        const result = await optimizeMediaForUpload(image);
        results.push(result);
        const path = `${productId}/${safeFileName(result.file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("product-media", path, result.file, { upsert: true });
        if (uploadError) throw uploadError;
        const nextPosition = Math.max(-1, ...(editing?.images ?? []).map((item) => item.position)) + 1;
        const { data: imageRow, error } = await supabase.from("product_images").insert({
          product_id: productId,
          storage_path: path,
          alt_text: form.name,
          position: nextPosition,
        }).select("*").single();
        if (error) throw error;
        imageStored = true;
        if (createdProduct) {
          createdProduct = { ...createdProduct, images: [imageRow] };
        }
      }
      if (activateAfterImage && productId) {
        const { error } = await supabase.from("products")
          .update({ status: "active" }).eq("id", productId);
        if (error) throw error;
      }
      if (productId) {
        await logAdminAction(me.id, editing ? "update_product" : "create_product", "product", productId, {
          name: payload.name,
          status: form.status,
          price_cents: payload.price_cents,
          stock_quantity: payload.stock_quantity,
          image_added: Boolean(image),
        });
      }
      onNotice(withOptimizationNotice(
        form.status === "active"
          ? "Produto publicado na loja: já está à venda."
          : form.status === "archived"
            ? "Produto arquivado: saiu da loja."
            : "Produto salvo como rascunho: só você vê, ainda não está à venda.",
        results,
      ));
      startEdit(undefined);
      await reload();
    } catch (err) {
      if (activateAfterImage && (createdProduct || editing)) {
        if (createdProduct) { setEditing(createdProduct); setShowForm(true); }
        if (imageStored) setImage(null);
        onError(
          `O produto ficou como rascunho (não entrou à venda) porque ${imageStored ? "a publicação não concluiu" : "a foto não subiu"}: ` +
          `${errorMessage(err)} Confira e salve de novo.`,
        );
        await reload();
      } else {
        onError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function setProductStatus(product: Product, status: "draft" | "archived") {
    const question = status === "archived"
      ? `Arquivar "${product.name}"? Ele sai da loja e ninguém mais consegue comprar.`
      : `Voltar "${product.name}" para rascunho? Ele continua fora da loja, só você vê, até você colocar à venda de novo.`;
    if (!window.confirm(question)) return;
    setBusy(true);
    try {
      const { error } = await getSupabase().from("products").update({ status }).eq("id", product.id);
      if (error) throw error;
      await logAdminAction(me.id, "update_product", "product", product.id, { name: product.name, status });
      onNotice(status === "archived"
        ? "Produto arquivado: saiu da loja."
        : "Produto voltou para rascunho: só você vê.");
      if (editing?.id === product.id) startEdit(undefined);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function duplicateProduct(product: Product) {
    if (!window.confirm(`Duplicar "${product.name}"? A cópia nasce como rascunho (só você vê), com fotos e variações. O código do produto não é copiado.`)) return;
    setBusy(true);
    let copyCreated = false;
    const copyFailures: string[] = [];
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase.from("products").insert({
        category_id: product.category_id,
        name: `${product.name} (cópia)`,
        description: product.description,
        price_cents: product.price_cents,
        compare_at_price_cents: product.compare_at_price_cents,
        currency: product.currency,
        stock_quantity: product.stock_quantity,
        sku: null,
        audience_gender: product.audience_gender ?? "all",
        audience_age_min: product.audience_age_min ?? null,
        audience_age_max: product.audience_age_max ?? null,
        related_type: product.related_type ?? null,
        related_id: product.related_id ?? null,
        is_example: false,
        status: "draft",
        slug: `${slugify(product.name) || "produto"}-${crypto.randomUUID().slice(0, 6)}`,
        created_by: me.id,
      }).select("*").single();
      if (error) throw error;
      copyCreated = true;
      const copiedImages: NonNullable<Product["images"]> = [];
      const sortedImages = [...(product.images ?? [])].sort((a, b) => a.position - b.position);
      for (const [index, item] of sortedImages.entries()) {
        if (item.storage_path.startsWith("examples/")) {
          copyFailures.push(`a foto ${index + 1} (é de exemplo, envie uma foto de verdade)`);
          continue;
        }
        const fileName = item.storage_path.split("/").pop() || `foto-${index + 1}.jpg`;
        const copiedPath = `${data.id}/${index + 1}-${fileName}`;
        const { error: copyError } = await supabase.storage.from("product-media").copy(item.storage_path, copiedPath);
        if (copyError) {
          copyFailures.push(`a foto ${index + 1}`);
          continue;
        }
        const { data: imageRow, error: imageError } = await supabase.from("product_images").insert({
          product_id: data.id,
          storage_path: copiedPath,
          alt_text: item.alt_text,
          position: item.position,
        }).select("*").single();
        if (imageError || !imageRow) {
          copyFailures.push(`a foto ${index + 1}`);
        } else {
          copiedImages.push({ ...imageRow, url: item.url });
        }
      }
      const copiedVariants: ProductVariant[] = [];
      for (const item of product.variants ?? []) {
        const { data: variantRow, error: variantError } = await supabase.from("product_variants").insert({
          product_id: data.id,
          name: item.name,
          sku: null,
          price_cents: item.price_cents,
          stock_quantity: item.stock_quantity,
          is_active: item.is_active,
        }).select("*").single();
        if (variantError || !variantRow) {
          copyFailures.push(`a variação "${item.name}"`);
        } else {
          copiedVariants.push(variantRow as ProductVariant);
        }
      }
      await logAdminAction(me.id, "create_product", "product", data.id, {
        name: data.name,
        status: "draft",
        duplicated_from: product.id,
        images_copied: copiedImages.length,
        variants_copied: copiedVariants.length,
        copy_failures: copyFailures.length,
      });
      await reload();
      startEdit({ ...(data as Product), category: product.category, images: copiedImages, variants: copiedVariants });
      if (copyFailures.length) {
        onError(
          `Produto duplicado como rascunho, mas não foi possível copiar ${copyFailures.join(", ")}. ` +
          "Confira a cópia aberta abaixo e complete o que faltou antes de colocar à venda.",
        );
      } else {
        onNotice("Produto duplicado como rascunho: só você vê. Ajuste o que quiser antes de colocar à venda.");
      }
    } catch (err) {
      onError(copyCreated
        ? `A cópia ficou como rascunho incompleto (só você vê) porque a duplicação parou no meio: ${errorMessage(err)} Confira a cópia ou exclua e duplique de novo.`
        : errorMessage(err));
      if (copyCreated) await reload();
    } finally {
      setBusy(false);
    }
  }

  async function remove(product: Product) {
    if (!window.confirm(`Excluir definitivamente o produto "${product.name}", imagens e variações? Se já teve pedido, a exclusão é bloqueada: arquive em vez disso.`)) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const paths = product.images?.map((item) => item.storage_path).filter((path) => !path.startsWith("examples/")) ?? [];
      const { error } = await supabase.from("products").delete().eq("id", product.id);
      if (error) throw error;
      if (paths.length) await supabase.storage.from("product-media").remove(withVariantPaths(paths));
      await logAdminAction(me.id, "delete_product", "product", product.id, { name: product.name });
      onNotice("Produto excluído.");
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteAllExamples() {
    const count = products.filter((product) => product.is_example).length;
    if (!count) return;
    if (!window.confirm(`Apagar todos os ${count} produtos de exemplo da loja? Produtos de verdade não são tocados.`)) return;
    setBusy(true);
    try {
      const { data, error } = await getSupabase().rpc("delete_example_products");
      if (error) throw error;
      await logAdminAction(me.id, "delete_example_products", "product", me.id, { deleted: Number(data) || count });
      onNotice(`${Number(data) || count} produto(s) de exemplo apagado(s). A loja ficou só com produtos de verdade.`);
      startEdit(undefined);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function startEditVariant(item?: ProductVariant) {
    setEditingVariant(item ?? null);
    setVariant(item ? {
      name: item.name,
      price: item.price_cents === null ? "" : String(item.price_cents / 100),
      stock: String(item.stock_quantity),
      sku: item.sku ?? "",
      is_active: item.is_active,
    } : { name: "", price: "", stock: "0", sku: "", is_active: true });
  }

  async function saveVariant(event: FormEvent) {
    event.preventDefault();
    if (!variantProduct) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const payload = {
        name: variant.name.trim(),
        sku: variant.sku.trim() || null,
        price_cents: variant.price ? Math.round(Number(variant.price.replace(",", ".")) * 100) : null,
        stock_quantity: Number(variant.stock) || 0,
        is_active: variant.is_active,
      };
      let variantId = editingVariant?.id;
      if (editingVariant) {
        const { error } = await supabase.from("product_variants").update(payload).eq("id", editingVariant.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("product_variants").insert({
          ...payload,
          product_id: variantProduct.id,
        }).select("*").single();
        if (error) throw error;
        variantId = data.id;
      }
      await logAdminAction(
        me.id,
        editingVariant ? "update_product_variant" : "create_product_variant",
        "product",
        variantProduct.id,
        { variant_id: variantId, name: payload.name, stock_quantity: payload.stock_quantity, is_active: payload.is_active },
      );
      onNotice(editingVariant ? "Variação atualizada." : "Variação adicionada.");
      startEditVariant(undefined);
      setVariantProduct(null);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteVariant(item: ProductVariant) {
    if (!variantProduct || !window.confirm(`Excluir a variação "${item.name}"? Se já teve pedido, a exclusão é bloqueada: desative em vez disso.`)) return;
    setBusy(true);
    try {
      const { error } = await getSupabase().from("product_variants").delete().eq("id", item.id);
      if (error) throw error;
      await logAdminAction(me.id, "delete_product_variant", "product", variantProduct.id, {
        variant_id: item.id,
        name: item.name,
      });
      onNotice("Variação excluída.");
      startEditVariant(undefined);
      setVariantProduct(null);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveImageAlt(product: Product, imageId: string) {
    setBusy(true);
    try {
      const altText = imageAltDrafts[imageId] ?? "";
      const { error } = await getSupabase().from("product_images").update({ alt_text: altText }).eq("id", imageId);
      if (error) throw error;
      await logAdminAction(me.id, "update_product_image", "product", product.id, { image_id: imageId });
      onNotice("Texto da imagem atualizado.");
      setImageProduct(null);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteImage(product: Product, imageId: string, storagePath: string) {
    if (!window.confirm("Excluir esta imagem do produto?")) return;
    setBusy(true);
    try {
      const supabase = getSupabase();
      const { error } = await supabase.from("product_images").delete().eq("id", imageId);
      if (error) throw error;
      await supabase.storage.from("product-media").remove(withVariantPaths([storagePath]));
      await logAdminAction(me.id, "delete_product_image", "product", product.id, { image_id: imageId });
      onNotice("Imagem excluída.");
      setImageProduct(null);
      await reload();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="list">
      <section className="card panel">
        <div className="row" style={{ flexWrap: "wrap" }}>
          <div className="grow">
            <p className="muted small">Rascunho só você vê; à venda aparece na loja para todo mundo.</p>
          </div>
          {products.some((product) => product.is_example) && (
            <button type="button" className="btn danger" disabled={busy} onClick={() => void deleteAllExamples()}>
              Apagar produtos de exemplo ({products.filter((product) => product.is_example).length})
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={startNewProduct}>+ Novo produto</button>
        </div>
      </section>

      {showForm && (
      <section className="card panel admin-ux-wizard" ref={formRef}>
        <h2>{editing ? "Editar produto" : "Novo produto"}</h2>
        <AdminUxSteps steps={["Foto e nome", "Preço e estoque", "Revisar e publicar"]} step={step} onStep={setStep} />
        <form className="form" onSubmit={save}>
          {step === 0 && (
            <>
              <label>{editing ? "Adicionar foto do produto" : "Foto do produto"}
                <FramedFileInput aspect={1} title="Enquadre a foto do produto" onChange={setImage} onError={onError} />
              </label>
              {(imagePreviewUrl || (editing?.images?.length ?? 0) > 0) && (
                <div className="admin-thumb admin-ux-preview-cover">
                  {imagePreviewUrl
                    ? // eslint-disable-next-line @next/next/no-img-element
                      <img src={imagePreviewUrl} alt="Prévia da foto escolhida" />
                    : (() => {
                        const first = [...(editing?.images ?? [])].sort((a, b) => a.position - b.position)[0];
                        return first?.url
                          ? <SignedImage bucket={editing?.is_example ? undefined : "product-media"} path={editing?.is_example ? undefined : first.storage_path} url={first.url} alt={form.name || "Foto atual"} transformWidth={540} width={540} height={540} />
                          : <span className="muted small">Foto já cadastrada</span>;
                      })()}
                </div>
              )}
              <label>Nome do produto<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Whey protein 900 g" /></label>
              <label>Descrição<textarea rows={5} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Conte o que é, para quem é e o que vem na embalagem." /></label>
              <label>Categoria
                <select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
                  <option value="">Sem categoria</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}{category.is_active ? "" : " (escondida da loja)"}
                    </option>
                  ))}
                </select>
              </label>
              {!form.name.trim() && <p className="muted small">Dê um nome ao produto para continuar.</p>}
            </>
          )}
          {step === 1 && (
            <>
              <div className="form-row">
                <label>Preço via Pix (R$)<input type="number" min={0} step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></label>
                <label>Preço anterior (R$, opcional — mostra o desconto)<input type="number" min={0} step="0.01" value={form.compare_at} onChange={(e) => setForm({ ...form, compare_at: e.target.value })} /></label>
                <label>Estoque (quantos você tem)<input type="number" min={0} value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} /></label>
                <label>Código do produto (opcional)<input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} placeholder="Seu código interno, se tiver" /></label>
              </div>
              <p className="muted small">
                A pessoa vê: <strong>{adminUxPriceLabel(form.price)}</strong>
                {form.compare_at ? <> · antes <s>{adminUxPriceLabel(form.compare_at)}</s></> : null}
                {" "}· estoque {Number(form.stock) || 0}
              </p>
              {(Number(form.stock) || 0) === 0 && <p className="muted small">Com estoque zero, a pessoa vê o produto como esgotado.</p>}
              <AudienceFields
                value={audience}
                onChange={setAudience}
                relatedOptions={relatedOptions}
                itemLabel="este produto"
              />
            </>
          )}
          {step === 2 && (
            <>
              <label>Situação na loja
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="draft">Rascunho — só você vê</option>
                  <option value="active">À venda — aparece na loja</option>
                  <option value="archived">Arquivado — fora da loja</option>
                </select>
              </label>
              <p className="muted small">É assim que a pessoa vê o produto na loja:</p>
              <article className="admin-ux-preview">
                <div className="admin-thumb admin-ux-preview-cover">
                  {imagePreviewUrl
                    ? // eslint-disable-next-line @next/next/no-img-element
                      <img src={imagePreviewUrl} alt="" />
                    : (() => {
                        const first = [...(editing?.images ?? [])].sort((a, b) => a.position - b.position)[0];
                        return first?.url
                          ? <SignedImage bucket={editing?.is_example ? undefined : "product-media"} path={editing?.is_example ? undefined : first.storage_path} url={first.url} alt="" transformWidth={540} width={540} height={540} />
                          : <span className="muted small">Sem foto ainda</span>;
                      })()}
                </div>
                <AdminUxStatusBadge status={form.status} long />
                <strong>{form.name.trim() || "Sem nome ainda"}</strong>
                <p>
                  <strong>{adminUxPriceLabel(form.price)}</strong>
                  {form.compare_at ? <span className="muted"> · antes <s>{adminUxPriceLabel(form.compare_at)}</s></span> : null}
                  <span className="muted"> · estoque {Number(form.stock) || 0}</span>
                </p>
                {form.status === "draft" && <p className="muted small">Como rascunho, ninguém além de você vê este produto. Você coloca à venda quando estiver pronto.</p>}
              </article>
            </>
          )}
          <div className="row" style={{ flexWrap: "wrap" }}>
            {step > 0 && <button type="button" className="btn secondary" disabled={busy} onClick={() => setStep(step - 1)}>← Voltar</button>}
            {step < 2 && (
              <button type="button" className="btn" disabled={busy || (step === 0 && !form.name.trim())} onClick={() => setStep(step + 1)}>Continuar →</button>
            )}
            {step === 2 && (
              <button className="btn" disabled={busy}>
                {busy ? "Salvando..." : form.status === "active" ? "Publicar na loja" : form.status === "archived" ? "Salvar arquivado" : "Salvar como rascunho"}
              </button>
            )}
            <button type="button" className="btn secondary" disabled={busy} onClick={() => startEdit(undefined)}>Fechar sem salvar</button>
          </div>
        </form>
      </section>
      )}

      <section className="list">
        {visibleProducts.length === 0 && <Empty title="Nenhum produto neste filtro"><p>Toque em “Novo produto” acima ou limpe a busca global.</p></Empty>}
        {visibleProducts.map((product) => {
          const firstImage = [...(product.images ?? [])].sort((a, b) => a.position - b.position)[0];
          return (
          <article className="card list-item" key={product.id}>
            <div className="admin-thumb small-thumb admin-ux-list-thumb">
              {firstImage?.url
                ? <SignedImage bucket={product.is_example ? undefined : "product-media"} path={product.is_example ? undefined : firstImage.storage_path} url={firstImage.url} alt={product.name} transformWidth={360} width={360} height={360} />
                : <span className="muted small">Sem foto</span>}
            </div>
            <div className="grow">
              <strong>{product.name}</strong>
              <div className="muted small">
                {product.is_example && <span className="badge">Exemplo — não está à venda</span>}{" "}
                <AdminUxStatusBadge status={product.status} />{" "}
                {formatMoney(product.price_cents, product.currency)} · estoque {product.stock_quantity}
                {product.category?.name ? ` · ${product.category.name}` : " · Sem categoria"}
                {(product.variants?.length ?? 0) > 0 ? ` · ${product.variants?.length} variações` : ""}
                {(product.images?.length ?? 0) > 0 ? ` · ${product.images?.length} fotos` : ""}
                {` · público: ${audienceLabel(product)}`}
              </div>
            </div>
            <button className="btn secondary small" disabled={busy} onClick={() => startEdit(product)}>Editar</button>
            <AdminMoreActions>
            <button className="btn secondary small" disabled={busy} onClick={() => { setImageProduct(product); setImageAltDrafts(Object.fromEntries((product.images ?? []).map((item) => [item.id, item.alt_text]))); }}>Fotos</button>
            <button className="btn secondary small" disabled={busy} onClick={() => { setVariantProduct(product); startEditVariant(undefined); }}>Variações</button>
            <button className="btn secondary small" disabled={busy} onClick={() => void duplicateProduct(product)}>Duplicar</button>
            {product.status === "archived"
              ? <button className="btn secondary small" disabled={busy} onClick={() => void setProductStatus(product, "draft")}>Voltar a rascunho</button>
              : <button className="btn secondary small" disabled={busy} onClick={() => void setProductStatus(product, "archived")}>Arquivar</button>}
            <button className="btn danger small" disabled={busy} onClick={() => void remove(product)}>Excluir</button>
            </AdminMoreActions>
          </article>
          );
        })}
      </section>

      <section className="card panel">
        <h2>Categorias da loja</h2>
        <div className="list">
          {categories.map((category) => (
            <div className="list-item" key={category.id}>
              <div className="grow">
                <strong>{category.name}</strong>
                <div className="muted small">
                  {category.is_active ? "Aparece na loja" : "Escondida da loja"} · ordem {category.position}
                  {category.description ? ` · ${category.description}` : ""}
                </div>
              </div>
              <button className="btn secondary small" disabled={busy} onClick={() => startEditCategory(category)}>Editar</button>
              <button className="btn danger small" disabled={busy} onClick={() => void deleteCategory(category)}>Excluir</button>
            </div>
          ))}
        </div>
        <form className="form" onSubmit={saveCategory} style={{ marginTop: "1rem" }}>
          <h3>{editingCategory ? "Editar categoria" : "Nova categoria"}</h3>
          <div className="form-row">
            <label>Nome<input required value={categoryForm.name} onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })} /></label>
            <label>Ordem na loja (número menor aparece antes)<input type="number" value={categoryForm.position} onChange={(e) => setCategoryForm({ ...categoryForm, position: e.target.value })} /></label>
          </div>
          <label>Descrição<textarea rows={2} value={categoryForm.description} onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })} /></label>
          <label className="checkbox">
            <input type="checkbox" checked={categoryForm.is_active} onChange={(e) => setCategoryForm({ ...categoryForm, is_active: e.target.checked })} />
            Categoria ativa na loja
          </label>
          <div className="row">
            <button className="btn secondary" disabled={busy}>{editingCategory ? "Salvar categoria" : "Adicionar categoria"}</button>
            {editingCategory && <button type="button" className="btn secondary" onClick={() => startEditCategory(undefined)}>Cancelar</button>}
          </div>
        </form>
      </section>


      {imageProduct && (
        <Modal title={`Imagens: ${imageProduct.name}`} onClose={() => setImageProduct(null)} wide>
          <div className="list">
            {(imageProduct.images ?? []).length === 0 && <p className="muted">Nenhuma imagem cadastrada. Edite o produto para adicionar uma foto.</p>}
            {(imageProduct.images ?? []).map((item) => (
              <div className="list-item" key={item.id}>
                <div className="admin-thumb small-thumb">
                  {item.url ? (
<SignedImage bucket={imageProduct.is_example ? undefined : "product-media"} path={imageProduct.is_example ? undefined : item.storage_path} url={item.url} alt={item.alt_text || imageProduct.name} transformWidth={360} width={360} height={360} />
                  ) : <span>Sem prévia</span>}
                </div>
                <label className="grow">Texto alternativo
                  <input
                    value={imageAltDrafts[item.id] ?? item.alt_text}
                    onChange={(e) => setImageAltDrafts({ ...imageAltDrafts, [item.id]: e.target.value })}
                  />
                </label>
                <button className="btn secondary small" disabled={busy} onClick={() => void saveImageAlt(imageProduct, item.id)}>Salvar</button>
                <button className="btn danger small" disabled={busy} onClick={() => void deleteImage(imageProduct, item.id, item.storage_path)}>Excluir</button>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {variantProduct && (
        <Modal title={`Variações: ${variantProduct.name}`} onClose={() => { setVariantProduct(null); startEditVariant(undefined); }} wide>
          <div className="list">
            {(variantProduct.variants ?? []).map((item) => (
              <div className="list-item" key={item.id}>
                <span className="grow">
                  <strong>{item.name}</strong>
                  <span className="muted small" style={{ display: "block" }}>
                    {item.is_active ? "Ativa" : "Inativa"} · Estoque {item.stock_quantity}{item.sku ? ` · código ${item.sku}` : ""}
                  </span>
                </span>
                <strong>{formatMoney(item.price_cents ?? variantProduct.price_cents, variantProduct.currency)}</strong>
                <button className="btn secondary small" disabled={busy} onClick={() => startEditVariant(item)}>Editar</button>
                <button className="btn danger small" disabled={busy} onClick={() => void deleteVariant(item)}>Excluir</button>
              </div>
            ))}
            <form className="form" onSubmit={saveVariant}>
              <h3>{editingVariant ? "Editar variação" : "Nova variação"}</h3>
              <label>Nome (ex.: M, Preto, 900 g)<input required value={variant.name} onChange={(e) => setVariant({ ...variant, name: e.target.value })} /></label>
              <div className="form-row">
                <label>Preço específico (R$, opcional)<input type="number" min={0} step="0.01" value={variant.price} onChange={(e) => setVariant({ ...variant, price: e.target.value })} /></label>
                <label>Estoque<input type="number" min={0} value={variant.stock} onChange={(e) => setVariant({ ...variant, stock: e.target.value })} /></label>
                <label>Código da variação (opcional)<input value={variant.sku} onChange={(e) => setVariant({ ...variant, sku: e.target.value })} /></label>
              </div>
              <label className="checkbox">
                <input type="checkbox" checked={variant.is_active} onChange={(e) => setVariant({ ...variant, is_active: e.target.checked })} />
                Variação ativa na loja
              </label>
              <div className="row">
                <button className="btn" disabled={busy}>{editingVariant ? "Salvar variação" : "Adicionar variação"}</button>
                {editingVariant && <button type="button" className="btn secondary" onClick={() => startEditVariant(undefined)}>Cancelar</button>}
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
