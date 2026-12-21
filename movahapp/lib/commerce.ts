import { formatMoney, getSupabase } from "@/lib/supabase";
import {
  PLATFORM_SETTINGS_COLUMNS,
  PLATFORM_SETTINGS_COLUMNS_LEGACY,
} from "@/lib/legal";

/**
 * Colunas que o comprador pode ler. admin_notes (nota interna) e
 * raw_event (evento bruto) ficam fora: o banco também bloqueia
 * essas colunas para o cliente (privilégio por coluna).
 */
export const ORDER_BUYER_COLUMNS =
  "id,user_id,status,fulfillment_status,tracking_code,subtotal_cents,shipping_cents," +
  "discount_cents,total_cents,currency,shipping_address,request_code,purchase_channel," +
  "expires_at,confirmed_by,confirmed_at,cancelled_by,cancelled_at,cancellation_reason," +
  "stock_decremented_at,created_at,updated_at";
export const PAYMENT_BUYER_COLUMNS =
  "id,user_id,order_id,program_id,provider,provider_payment_id,payment_method," +
  "pix_expires_at,status,amount_cents,currency,request_code,purchase_channel," +
  "confirmed_by,confirmed_at,cancelled_by,cancelled_at,cancellation_reason,created_at,updated_at";
import type {
  Order,
  Payment,
  PlatformSettings,
  Profile,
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
  // Banco ainda sem as colunas de identidade legal: lê o formato antigo.
  const legacy = await query(PLATFORM_SETTINGS_COLUMNS_LEGACY);
  if (legacy.error) return null;
  return (legacy.data as PlatformSettings | null) ?? null;
}

export function isWhatsappSalesActive(settings: PlatformSettings | null): boolean {
  return Boolean(
    settings?.sales_whatsapp_enabled
      && settings.sales_whatsapp_number
      && /^[0-9]{10,15}$/.test(settings.sales_whatsapp_number),
  );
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
    `Valor: ${formatMoney(result.payment.amount_cents, result.payment.currency)}`,
    "",
    "Pode me passar a chave Pix? Depois que eu pagar, aguardo a confirmação para liberar meu acesso.",
  ];
  if (settings.pix_instructions) lines.push("", settings.pix_instructions);
  return lines.join("\n");
}

export function shopWhatsappMessage(
  me: Profile,
  result: ShopWhatsappOrderResult,
  settings: PlatformSettings,
): string {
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
    `Total dos produtos: ${formatMoney(result.order.total_cents, result.order.currency)} (frete a combinar)`,
    "",
    "Pode me passar a chave Pix e confirmar o frete? Aguardo a confirmação do pagamento.",
  ];
  if (settings.pix_instructions) lines.push("", settings.pix_instructions);
  return lines.join("\n");
}

export async function createProgramWhatsappRequest(
  programId: string,
): Promise<ProgramWhatsappRequestResult> {
  const { data, error } = await getSupabase().rpc("create_program_whatsapp_request", {
    target_program_id: programId,
  });
  throwIfError(error);
  return data as ProgramWhatsappRequestResult;
}

export async function createShopWhatsappOrder(
  shippingAddress: ShippingAddress,
): Promise<ShopWhatsappOrderResult> {
  const { data, error } = await getSupabase().rpc("create_shop_whatsapp_order", {
    shipping_address_input: shippingAddress,
  });
  throwIfError(error);
  return data as ShopWhatsappOrderResult;
}

export interface MyPurchases {
  payments: Payment[];
  orders: Order[];
}

/** Solicitações/pedidos do próprio usuário, já expirando os vencidos. */
export async function loadMyPurchases(meId: string): Promise<MyPurchases> {
  const supabase = getSupabase();
  await supabase.rpc("expire_manual_pix_requests");

  const [paymentResult, orderResult] = await Promise.all([
    supabase
      .from("payments")
      .select(PAYMENT_BUYER_COLUMNS)
      .eq("user_id", meId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("orders")
      .select(ORDER_BUYER_COLUMNS)
      .eq("user_id", meId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  throwIfError(paymentResult.error);
  throwIfError(orderResult.error);

  const payments = (paymentResult.data ?? []) as unknown as Payment[];
  const orders = (orderResult.data ?? []) as unknown as Order[];
  const programIds = [...new Set(payments.map((p) => p.program_id).filter(Boolean) as string[])];

  const [itemsResult, programsResult] = await Promise.all([
    orders.length
      ? supabase.from("order_items").select("*").in("order_id", orders.map((o) => o.id)).order("created_at")
      : Promise.resolve({ data: [], error: null }),
    programIds.length
      ? supabase.from("training_programs").select("id,title").in("id", programIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  throwIfError(itemsResult.error);
  throwIfError(programsResult.error);

  return {
    payments: payments.map((payment) => ({
      ...payment,
      program: (programsResult.data ?? []).find(
        (program: { id: string }) => program.id === payment.program_id,
      ) ?? null,
    })),
    orders: orders.map((order) => ({
      ...order,
      fulfillment_status: order.fulfillment_status ?? "not_started",
      items: ((itemsResult.data ?? []) as Order["items"] extends Array<infer T> | undefined ? T[] : never[])
        .filter((item) => item.order_id === order.id),
      payments: payments.filter((payment) => payment.order_id === order.id),
    })),
  };
}

export function purchaseStatusLabel(payment: Payment): string {
  if (payment.provider === "manual_whatsapp") {
    switch (payment.status) {
      case "pending": return "Aguardando conversa/Pix no WhatsApp";
      case "approved": return "Pix confirmado pela Movah";
      case "cancelled": return "Cancelado pela Movah";
      case "expired": return "Expirado (48h sem confirmação)";
      case "refunded": return "Reembolsado";
      default: return payment.status;
    }
  }
  switch (payment.status) {
    case "pending": return "Aguardando pagamento";
    case "approved": return "Pago";
    case "cancelled": return "Cancelado";
    case "expired": return "Expirado";
    case "refunded": return "Reembolsado";
    default: return payment.status;
  }
}
