import { formatMoney, getSupabase } from "@/lib/supabase";
import {
  PLATFORM_SETTINGS_COLUMNS,
  PLATFORM_SETTINGS_COLUMNS_LEGACY,
  PLATFORM_SETTINGS_COLUMNS_LOTE1,
} from "@/lib/legal";

/**
 * Colunas que o comprador pode ler. admin_notes (nota interna),
 * raw_event (evento bruto) e o histórico de correções de endereço
 * ficam fora: o banco também bloqueia essas colunas para o
 * cliente (privilégio por coluna).
 */
export const ORDER_BUYER_COLUMNS =
  "id,user_id,status,fulfillment_status,tracking_code,subtotal_cents,shipping_cents," +
  "discount_cents,total_cents,currency,shipping_address,request_code,purchase_channel," +
  "expires_at,confirmed_by,confirmed_at,cancelled_by,cancelled_at,cancellation_reason," +
  "stock_decremented_at,shipping_mode,preparation_estimate_text,delivery_estimate_text," +
  "shipping_address_updated_at,address_correction_count,shipping_agreed_at," +
  "created_at,updated_at";
export const PAYMENT_BUYER_COLUMNS =
  "id,user_id,order_id,program_id,challenge_id,professional_id,professional_service_id," +
  "professional_service_title,professional_username,provider,provider_payment_id,payment_method," +
  "pix_expires_at,status,amount_cents,currency,request_code,purchase_channel," +
  "confirmed_by,confirmed_at,cancelled_by,cancelled_at,cancellation_reason," +
  "buyer_paid_reported_at,buyer_paid_reported_by,sales_whatsapp_number_snapshot," +
  "pix_recipient_name_snapshot,refunded_at,refunded_by,refund_reason,coupon_id,discount_cents," +
  "created_at,updated_at";
import type {
  Order,
  Product,
  Payment,
  PlatformSettings,
  Profile,
  ChallengeWhatsappRequestResult,
  ProgramWhatsappRequestResult,
  ShippingAddress,
  ShopWhatsappOrderResult,
} from "@/lib/types";

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

/** Configuração pública de vendas. Retorna null se a migration ainda não foi aplicada. */
export async function loadPlatformSettings(): Promise<PlatformSettings | null> {
  const query = (columns: string) => getSupabase()
    .from("platform_settings")
    .select(columns)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  const { data, error } = await query(PLATFORM_SETTINGS_COLUMNS);
  if (!error) return (data as PlatformSettings | null) ?? null;
  // Banco ainda sem as colunas do Lote 2: lê o formato do Lote 1.
  const lote1 = await query(PLATFORM_SETTINGS_COLUMNS_LOTE1);
  if (!lote1.error) return (lote1.data as PlatformSettings | null) ?? null;
  // Banco ainda sem as colunas de identidade legal: lê o formato antigo.
  const legacy = await query(PLATFORM_SETTINGS_COLUMNS_LEGACY);
  if (legacy.error) return null;
  return (legacy.data as PlatformSettings | null) ?? null;
}

/** WhatsApp brasileiro de vendas: DDI 55 + DDD + número (12/13 dígitos). */
export function isValidSalesWhatsapp(number: string | null | undefined): boolean {
  return /^55[1-9][0-9]{9,10}$/.test((number ?? "").replace(/\D/g, ""));
}

export function isWhatsappSalesActive(settings: PlatformSettings | null): boolean {
  return Boolean(
    settings?.sales_whatsapp_enabled
      && isValidSalesWhatsapp(settings.sales_whatsapp_number)
      && settings.pix_recipient_name?.trim(),
  );
}

/** Motivo honesto de as vendas estarem pausadas (ou null se ativas). */
export function salesInactiveReason(settings: PlatformSettings | null): string | null {
  if (isWhatsappSalesActive(settings)) return null;
  if (!settings?.sales_whatsapp_enabled) {
    return "As vendas pelo WhatsApp ainda não foram ativadas pela Movah.";
  }
  if (!isValidSalesWhatsapp(settings.sales_whatsapp_number)) {
    return "Vendas pausadas por segurança: o WhatsApp oficial precisa estar com DDI 55 e DDD. A Movah está corrigindo o cadastro.";
  }
  return "Vendas pausadas por segurança: falta cadastrar o nome do recebedor do Pix, para você conferir no banco antes de pagar. A Movah está completando o cadastro.";
}

/** Número oficial de vendas formatado para o comprador conferir. */
export function formatWhatsappNumber(number: string | null | undefined): string {
  const digits = (number ?? "").replace(/\D/g, "");
  if (digits.startsWith("55") && digits.length === 13) {
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 9)}-${digits.slice(9)}`;
  }
  if (digits.startsWith("55") && digits.length === 12) {
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 8)}-${digits.slice(8)}`;
  }
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return digits ? `+${digits}` : "";
}

export function whatsappUrl(settings: PlatformSettings, message: string): string {
  const number = (settings.sales_whatsapp_number ?? "").replace(/\D/g, "");
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export function openWhatsapp(settings: PlatformSettings, message: string) {
  window.open(whatsappUrl(settings, message), "_blank", "noopener,noreferrer");
}

/** Abre a aba no clique (antes do await) para o navegador não bloquear o popup. */
export function reserveWhatsappPopup(): Window | null {
  return window.open("", "_blank");
}

export function sendWhatsappPopup(
  popup: Window | null,
  settings: PlatformSettings,
  message: string,
) {
  const url = whatsappUrl(settings, message);
  if (popup && !popup.closed) {
    popup.opener = null;
    popup.location.href = url;
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/** Texto honesto da regra de frete configurada. */
export function shippingRuleLabel(settings: PlatformSettings | null): string {
  const mode = settings?.shipping_mode ?? "to_arrange";
  if (mode === "free") return "Frete grátis";
  if (mode === "fixed") {
    return `Frete fixo de ${formatMoney(settings?.shipping_fixed_cents ?? 0)}`;
  }
  return "Frete a combinar na conversa, antes do Pix (não está incluído no total dos produtos)";
}

/** Frete de um pedido já criado, pelo que foi congelado nele. */
export function orderShippingLabel(order: Order): string {
  const mode = order.shipping_mode ?? "to_arrange";
  if (mode === "free") return "Frete grátis";
  if (mode === "fixed") return `Frete ${formatMoney(order.shipping_cents, order.currency)}`;
  if (order.shipping_agreed_at) {
    return order.shipping_cents === 0
      ? "Frete combinado: grátis"
      : `Frete combinado ${formatMoney(order.shipping_cents, order.currency)}`;
  }
  return "Frete a combinar na conversa (ainda não incluído no valor)";
}

export function programWhatsappMessage(
  me: Profile,
  result: ProgramWhatsappRequestResult,
  settings: PlatformSettings,
): string {
  const lines = [
    `Olá, ${settings.sales_whatsapp_display_name || "Movah"}! Quero comprar um programa pelo Pix.`,
    "",
    `Código: ${result.payment.request_code}`,
    `Usuário: @${me.username}`,
    `Programa: ${result.program_title}`,
    `Valor: ${formatMoney(result.payment.amount_cents, result.payment.currency)}${result.payment.discount_cents ? ` (com cupom, desconto de ${formatMoney(result.payment.discount_cents, result.payment.currency)})` : ""}`,
    "",
    "Pode me passar a chave Pix? Depois que eu pagar, aviso em Minhas compras e aguardo a confirmação para liberar meu acesso.",
  ];
  return lines.join("\n");
}

export function shopWhatsappMessage(
  me: Profile,
  result: ShopWhatsappOrderResult,
  settings: PlatformSettings,
): string {
  const mode = result.order.shipping_mode ?? settings.shipping_mode ?? "to_arrange";
  const totalLine = mode === "to_arrange"
    ? `Total dos produtos: ${formatMoney(result.order.subtotal_cents, result.order.currency)} (frete a combinar antes do Pix)`
    : mode === "free"
      ? `Total: ${formatMoney(result.order.total_cents, result.order.currency)} (frete grátis)`
      : `Produtos: ${formatMoney(result.order.subtotal_cents, result.order.currency)} + frete ${formatMoney(result.order.shipping_cents, result.order.currency)} = total ${formatMoney(result.order.total_cents, result.order.currency)}`;
  const lines = [
    `Olá, ${settings.sales_whatsapp_display_name || "Movah"}! Quero finalizar meu pedido pelo Pix.`,
    "",
    `Código: ${result.order.request_code}`,
    `Usuário: @${me.username}`,
    "",
    "Itens:",
    ...result.items.map((item) => {
      const variant = item.variant_name ? ` (${item.variant_name})` : "";
      return `- ${item.quantity}× ${item.product_name}${variant} — ${formatMoney(item.unit_price_cents * item.quantity, result.order.currency)}`;
    }),
    "",
    totalLine,
    "",
    mode === "to_arrange"
      ? "Pode me passar a chave Pix e confirmar o frete? Depois que eu pagar, aviso em Minhas compras e aguardo a confirmação."
      : "Pode me passar a chave Pix? Depois que eu pagar, aviso em Minhas compras e aguardo a confirmação.",
  ];
  return lines.join("\n");
}

export async function createProgramWhatsappRequest(
  programId: string,
  couponCode?: string,
): Promise<ProgramWhatsappRequestResult> {
  const { data, error } = await getSupabase().rpc("create_program_whatsapp_request", {
    target_program_id: programId,
    coupon_code_input: couponCode || null,
  });
  throwIfError(error);
  return data as ProgramWhatsappRequestResult;
}


export function challengeWhatsappMessage(
  me: Profile,
  result: ChallengeWhatsappRequestResult,
  settings: PlatformSettings,
): string {
  const lines = [
    `Olá, ${settings.sales_whatsapp_display_name || "Movah"}! Quero entrar em um desafio pelo Pix.`,
    "",
    `Código: ${result.payment.request_code}`,
    `Usuário: @${me.username}`,
    `Desafio: ${result.challenge_title}`,
    `Valor: ${formatMoney(result.payment.amount_cents, result.payment.currency)}${result.payment.discount_cents ? ` (com cupom, desconto de ${formatMoney(result.payment.discount_cents, result.payment.currency)})` : ""}`,
    "",
    "Pode me passar a chave Pix? Depois que eu pagar, aviso em Minhas compras e aguardo a confirmação para entrar no desafio.",
  ];
  return lines.join("\n");
}

export async function createChallengeWhatsappRequest(
  challengeId: string,
  couponCode?: string,
): Promise<ChallengeWhatsappRequestResult> {
  const { data, error } = await getSupabase().rpc("create_challenge_whatsapp_request", {
    target_challenge_id: challengeId,
    coupon_code_input: couponCode || null,
  });
  throwIfError(error);
  return data as ChallengeWhatsappRequestResult;
}

export async function createShopWhatsappOrder(
  shippingAddress: ShippingAddress,
  couponCode?: string,
): Promise<ShopWhatsappOrderResult> {
  const { data, error } = await getSupabase().rpc("create_shop_whatsapp_order", {
    shipping_address_input: shippingAddress,
    coupon_code_input: couponCode || null,
  });
  throwIfError(error);
  return data as ShopWhatsappOrderResult;
}

/** "Já paguei": avisa a Movah, sem liberar nada. Idempotente. */
export async function reportManualPixPaid(paymentId: string): Promise<{
  payment: Payment;
  already_reported?: boolean;
  already_confirmed?: boolean;
  expired?: boolean;
}> {
  const { data, error } = await getSupabase().rpc("report_manual_pix_paid", {
    target_payment_id: paymentId,
  });
  throwIfError(error);
  return data as { payment: Payment; already_reported?: boolean; already_confirmed?: boolean; expired?: boolean };
}

/** Comprador cancela a própria solicitação pendente. */
export async function cancelMyManualPixRequest(paymentId: string): Promise<{
  payment: Payment;
  already_closed?: boolean;
  expired?: boolean;
}> {
  const { data, error } = await getSupabase().rpc("cancel_my_manual_pix_request", {
    target_payment_id: paymentId,
    cancellation_reason_input: null,
  });
  throwIfError(error);
  return data as { payment: Payment; already_closed?: boolean; expired?: boolean };
}

/** Corrigir endereço enquanto o pedido aguarda Pix. */
export async function updateMyOrderShippingAddress(
  orderId: string,
  address: ShippingAddress,
): Promise<{ order: Order; unchanged?: boolean }> {
  const { data, error } = await getSupabase().rpc("update_my_order_shipping_address", {
    target_order_id: orderId,
    shipping_address_input: address,
  });
  throwIfError(error);
  return data as { order: Order; unchanged?: boolean };
}

/** Último endereço de entrega usado, para reaproveitar no carrinho. */
export async function loadLastShippingAddress(meId: string): Promise<ShippingAddress | null> {
  const { data, error } = await getSupabase()
    .from("orders")
    .select("shipping_address")
    .eq("user_id", meId)
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) return null;
  for (const row of (data ?? []) as Array<{ shipping_address: Record<string, unknown> }>) {
    const address = row.shipping_address ?? {};
    if (typeof address.recipient_name === "string" && address.recipient_name
      && typeof address.address_line === "string" && address.address_line) {
      return {
        recipient_name: String(address.recipient_name ?? ""),
        phone: String(address.phone ?? ""),
        postal_code: String(address.postal_code ?? ""),
        address_line: String(address.address_line ?? ""),
        address_number: String(address.address_number ?? ""),
        complement: String(address.complement ?? ""),
        neighborhood: String(address.neighborhood ?? ""),
        city: String(address.city ?? ""),
        state: String(address.state ?? ""),
      };
    }
  }
  return null;
}

export interface MyPurchases {
  payments: Payment[];
  orders: Order[];
  /** Há compras mais antigas além desta página. */
  hasMore: boolean;
}

/** Solicitações/pedidos do próprio usuário, já expirando os vencidos. */
const PURCHASES_PAGE = 50;

/**
 * Pagamentos e pedidos paginam com offsets SEPARADOS: as quantidades
 * diferem (programa/desafio não gera pedido), e um offset único
 * pulava pedidos ao carregar mais. Ordenação com desempate por id
 * para não pular/repetir registro criado no mesmo instante.
 */
export async function loadMyPurchases(
  meId: string,
  offsets: { payments?: number; orders?: number } = {},
): Promise<MyPurchases> {
  const supabase = getSupabase();
  await supabase.rpc("expire_manual_pix_requests");
  const paymentsOffset = offsets.payments ?? 0;
  const ordersOffset = offsets.orders ?? 0;

  const [paymentResult, orderResult] = await Promise.all([
    supabase
      .from("payments")
      .select(PAYMENT_BUYER_COLUMNS)
      .eq("user_id", meId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(paymentsOffset, paymentsOffset + PURCHASES_PAGE),
    supabase
      .from("orders")
      .select(ORDER_BUYER_COLUMNS)
      .eq("user_id", meId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(ordersOffset, ordersOffset + PURCHASES_PAGE),
  ]);
  throwIfError(paymentResult.error);
  throwIfError(orderResult.error);

  const allPayments = (paymentResult.data ?? []) as unknown as Payment[];
  const allOrders = (orderResult.data ?? []) as unknown as Order[];
  const hasMore = allPayments.length > PURCHASES_PAGE || allOrders.length > PURCHASES_PAGE;
  const payments = allPayments.slice(0, PURCHASES_PAGE);
  const orders = allOrders.slice(0, PURCHASES_PAGE);
  const programIds = [...new Set(payments.map((p) => p.program_id).filter(Boolean) as string[])];
  const challengeIds = [...new Set(payments.map((p) => p.challenge_id).filter(Boolean) as string[])];

  const [itemsResult, programsResult, enrollmentsResult, challengesResult] = await Promise.all([
    orders.length
      ? supabase.from("order_items").select("*").in("order_id", orders.map((o) => o.id)).order("created_at")
      : Promise.resolve({ data: [], error: null }),
    programIds.length
      ? supabase.from("training_programs").select("id,title,duration_days").in("id", programIds)
      : Promise.resolve({ data: [], error: null }),
    programIds.length
      ? supabase.from("program_enrollments").select("program_id,status,expires_at")
        .eq("user_id", meId).in("program_id", programIds)
      : Promise.resolve({ data: [], error: null }),
    challengeIds.length
      ? supabase.from("challenges").select("id,title,duration_days").in("id", challengeIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  throwIfError(itemsResult.error);
  throwIfError(programsResult.error);

  const enrollments = (enrollmentsResult.data ?? []) as Array<{
    program_id: string;
    status: string;
    expires_at: string | null;
  }>;

  return {
    payments: payments.map((payment) => {
      const enrollment = enrollments.find(
        (row) => row.program_id === payment.program_id && row.status === "active",
      );
      return {
        ...payment,
        program: (programsResult.data ?? []).find(
          (program: { id: string }) => program.id === payment.program_id,
        ) ?? null,
        challenge: (challengesResult.data ?? []).find(
          (challenge: { id: string }) => challenge.id === payment.challenge_id,
        ) ?? null,
        program_enrolled: Boolean(enrollment),
        program_access_expires_at: enrollment ? enrollment.expires_at : undefined,
      };
    }),
    orders: orders.map((order) => ({
      ...order,
      fulfillment_status: order.fulfillment_status ?? "not_started",
      items: ((itemsResult.data ?? []) as Order["items"] extends Array<infer T> | undefined ? T[] : never[])
        .filter((item) => item.order_id === order.id),
      payments: payments.filter((payment) => payment.order_id === order.id),
    })),
    hasMore,
  };
}

/**
 * Status de verdade na tela: pendente vencida aparece expirada
 * pelo relógio, mesmo antes da limpeza do banco (pg_cron a cada
 * 10 min + limpeza ao abrir Minhas compras/Admin).
 */
export function effectivePaymentStatus(payment: Payment): Payment["status"] {
  // Quem avisou "já paguei" aguarda conferência sem prazo: não expira.
  if (
    payment.status === "pending"
    && !payment.buyer_paid_reported_at
    && payment.pix_expires_at
    && new Date(payment.pix_expires_at).getTime() <= Date.now()
  ) {
    return "expired";
  }
  return payment.status;
}

export function isPaymentPending(payment: Payment): boolean {
  return effectivePaymentStatus(payment) === "pending";
}

export function purchaseStatusLabel(payment: Payment, meId?: string): string {
  const status = effectivePaymentStatus(payment);
  if (payment.provider === "manual_whatsapp") {
    switch (status) {
      case "pending":
        return payment.buyer_paid_reported_at
          ? "Aguardando conferência do Pix (sem prazo de expiração)"
          : "Aguardando conversa/Pix no WhatsApp";
      case "approved": return "Pix confirmado pela Movah";
      case "cancelled":
        return meId && payment.cancelled_by === meId
          ? "Cancelado por você"
          : "Cancelado pela Movah";
      case "expired": return "Expirado (48h sem confirmação)";
      case "refunded": return "Reembolsado";
      default: return status;
    }
  }
  switch (status) {
    case "pending": return "Aguardando pagamento";
    case "approved": return "Pago";
    case "cancelled": return "Cancelado";
    case "expired": return "Expirado";
    case "refunded": return "Reembolsado";
    default: return status;
  }
}

/* ------------------------------------------------------------------ */
/* Endereço: máscaras e validação no cliente (banco valida de novo)   */
/* ------------------------------------------------------------------ */

export const BRAZIL_UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS",
  "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC",
  "SP", "SE", "TO",
];

export function formatCep(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

export function formatPhone(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

/** Erro em pt-BR ou null se o endereço está válido. */
export function validateShippingAddress(address: ShippingAddress): string | null {
  if (!address.recipient_name.trim()) return "Informe o nome de quem recebe.";
  const phoneDigits = address.phone.replace(/\D/g, "");
  if (phoneDigits.length < 10 || phoneDigits.length > 15) {
    return "Confira o telefone de entrega: informe DDD + número.";
  }
  if (address.postal_code.replace(/\D/g, "").length !== 8) {
    return "Confira o CEP: ele precisa ter 8 dígitos (ex.: 01310-100).";
  }
  if (!address.address_line.trim()) return "Informe a rua/avenida.";
  if (!address.address_number.trim()) return "Informe o número do endereço.";
  if (!address.neighborhood.trim()) return "Informe o bairro.";
  if (!address.city.trim()) return "Informe a cidade.";
  if (!BRAZIL_UFS.includes(address.state.trim().toUpperCase())) {
    return "Confira o estado (UF): escolha uma sigla válida, como SP, RJ ou MG.";
  }
  return null;
}

export function shippingAddressLines(address: Record<string, unknown> | ShippingAddress): string[] {
  const get = (key: string) => {
    const value = (address as Record<string, unknown>)[key];
    return typeof value === "string" ? value : "";
  };
  if (!get("recipient_name") && !get("address_line")) return [];
  return [
    get("recipient_name"),
    get("phone"),
    `${get("address_line")}, ${get("address_number")}${get("complement") ? ` — ${get("complement")}` : ""}`,
    `${get("neighborhood")} · ${get("city")}/${get("state")} · CEP ${get("postal_code")}`,
  ].filter(Boolean);
}

/**
 * Preço exibido na vitrine = preço pagável: com variações ativas,
 * vale a variação DISPONÍVEL mais barata (variação sem preço próprio
 * usa o preço base); variação esgotada ou preço base inalcançável
 * (quando há variação obrigatória) não entra na vitrine. Sem nenhuma
 * disponível, mostra a variação ativa mais barata (produto esgotado).
 */
export function purchasableProductPrice(product: Product): { cents: number; from: boolean } {
  const activeVariants = (product.variants ?? []).filter((variant) => variant.is_active);
  if (!activeVariants.length) return { cents: product.price_cents, from: false };
  const priceOf = (variant: (typeof activeVariants)[number]) =>
    variant.price_cents ?? product.price_cents;
  const available = activeVariants.filter(
    (variant) => (variant.available_quantity ?? variant.stock_quantity) > 0,
  );
  const pool = available.length ? available : activeVariants;
  const prices = pool.map(priceOf);
  const cents = Math.min(...prices);
  return { cents, from: prices.some((price) => price > cents) };
}

/** Variação padrão ao abrir o produto: uma comprável, se houver. */
export function defaultVariantId(product: Product): string {
  const activeVariants = (product.variants ?? []).filter((variant) => variant.is_active);
  const available = activeVariants.find(
    (variant) => (variant.available_quantity ?? variant.stock_quantity) > 0,
  );
  return (available ?? activeVariants[0])?.id ?? "";
}
