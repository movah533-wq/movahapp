export type Role = "user" | "moderator" | "admin";

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_path: string | null;
  /** Foto do Google (URL externa validada); avatar_path tem prioridade. */
  avatar_external_url?: string | null;
  website: string | null;
  fitness_goal: string | null;
  is_private: boolean;
  /** Sexo informado pela pessoa (opcional): só pra mostrar ofertas certas. */
  gender?: "male" | "female" | "other" | null;
  role: Role;
  is_suspended: boolean;
  /** Permissões concedidas pelo admin (admin tem tudo sem precisar). */
  can_publish_reels?: boolean;
  can_publish_permanent?: boolean;
  created_at: string;
  updated_at: string;
  avatar_url?: string | null;
  /** Por que esta pessoa foi sugerida (dado real, sem fingir algoritmo). */
  suggestion_reason?: string;
  /** Segue você / você segue, para botões em listas e busca. */
  follow_status?: "accepted" | "pending" | null;
  /** Só nome mínimo de co-participante de conversa (bloqueado/suspenso):
   * aparece na conversa, mas não abre perfil. */
  co_participant_only?: boolean;
  blocked_between?: boolean;
  /** Cor escolhida pela pessoa: o perfil dela aparece nessa cor pra quem visita. */
  theme?: string;
  /** Selo de profissional aprovado pelo dono (especialidade). Nulo = sem selo. */
  professional_specialty?: string | null;
}

export interface PostMedia {
  id: string;
  post_id: string;
  storage_path: string;
  media_type: "image" | "video";
  position: number;
  /** Capa escolhida pela pessoa (frame ou imagem); nulo = primeiro frame. */
  cover_path?: string | null;
  url?: string | null;
  cover_url?: string | null;
}

export interface Post {
  id: string;
  author_id: string;
  caption: string;
  location: string | null;
  post_type: "feed" | "reel";
  /** Movah Play por link: código do vídeo no YouTube (arquivo fica lá). */
  youtube_video_id?: string | null;
  /** Curadoria externa da Movah: só no Movah Play, fora do feed/Explorar. */
  is_external_curation?: boolean;
  /** Nulo = fixo. Preenchido = temporário, some ao expirar (24h). */
  expires_at?: string | null;
  allow_comments: boolean;
  is_official: boolean;
  is_pinned: boolean;
  promotion_priority: number;
  promotion_starts_at: string | null;
  promotion_ends_at: string | null;
  cta_label: string | null;
  cta_program_id: string | null;
  cta_product_id: string | null;
  created_at: string;
  updated_at: string;
  author?: Profile;
  media?: PostMedia[];
  likes_count?: number;
  comments_count?: number;
  shares_count?: number;
  liked_by_me?: boolean;
  saved_by_me?: boolean;
  follow_status?: "accepted" | "pending" | null;
  cta_program?: Pick<TrainingProgram, "id" | "title" | "price_cents" | "currency" | "status"> | null;
  cta_product?: Pick<Product, "id" | "name" | "price_cents" | "currency" | "status"> | null;
}

export function isOfficialPostActive(post: Pick<Post, "is_official" | "promotion_starts_at" | "promotion_ends_at">): boolean {
  if (!post.is_official) return false;
  const now = Date.now();
  return (!post.promotion_starts_at || new Date(post.promotion_starts_at).getTime() <= now)
    && (!post.promotion_ends_at || new Date(post.promotion_ends_at).getTime() > now);
}

export interface CommentRow {
  id: string;
  post_id: string;
  author_id: string;
  parent_id: string | null;
  body: string;
  created_at: string;
  author?: Profile;
}

export interface Story {
  id: string;
  author_id: string;
  storage_path: string;
  media_type: "image" | "video";
  caption: string;
  expires_at: string;
  created_at: string;
  author?: Profile;
  url?: string | null;
  viewed?: boolean;
  liked_by_me?: boolean;
  likes_count?: number;
}

export interface NotificationRow {
  id: string;
  recipient_id: string;
  actor_id: string | null;
  type: string;
  entity_type: string | null;
  entity_id: string | null;
  message: string;
  read_at: string | null;
  created_at: string;
  actor?: Profile;
}

export interface Conversation {
  id: string;
  type: "direct" | "group";
  title: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  participants?: Profile[];
  participant_reads?: Record<string, string | null>;
  participant_roles?: Record<string, string>;
  /** Quando apaguei esta conversa pra mim (histórico até aqui não volta). */
  cleared_at?: string | null;
  unread_count?: number;
  last_message?: MessageRow | null;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string | null;
  media_path: string | null;
  media_type: "image" | "video" | "file" | null;
  created_at: string;
  sender?: Profile;
  media_url?: string | null;
  /** Mensagem citada nesta resposta (mesma conversa). */
  reply_to_id?: string | null;
  reply_to?: MessageRow | null;
  /** Cópia encaminhada de outra conversa. */
  forwarded?: boolean;
  /** Apagada pra todos: conteúdo zerado, vira "Mensagem apagada". */
  deleted_at?: string | null;
  deleted_by?: string | null;
  /** Id gerado no aparelho: tentar de novo não duplica a mensagem. */
  client_id?: string | null;
  /** Só no aparelho: enviando agora (otimista) ou falhou e pode reenviar. */
  pending?: boolean;
  failed?: boolean;
}

export interface EvolutionEntry {
  id: string;
  user_id: string;
  recorded_on: string;
  title: string | null;
  notes: string;
  weight_kg: number | null;
  body_fat_percent: number | null;
  measurements: Record<string, number | string>;
  photo_path: string | null;
  visibility: "private" | "followers" | "public";
  created_at: string;
  photo_url?: string | null;
}

export interface TrainingProgram {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string;
  cover_path: string | null;
  level: string;
  goal: string | null;
  duration_days: number | null;
  price_cents: number;
  currency: string;
  status: "draft" | "published" | "archived";
  created_by: string | null;
  created_at: string;
  cover_url?: string | null;
  enrolled?: boolean;
  /** Meu estado no programa: dentro, saiu, removido etc. */
  enrollment_status?: "active" | "left" | "expired" | "revoked" | "refunded" | null;
  /** Saí tendo pago/cortesia: posso voltar sem pagar de novo. */
  can_return?: boolean;
  enrollment_source?: "free" | "payment" | "admin" | null;
  is_example?: boolean;
  audience_gender?: AudienceGender;
  audience_age_min?: number | null;
  audience_age_max?: number | null;
  related_type?: SalesSourceType | null;
  related_id?: string | null;
}

export interface ProgramModule {
  id: string;
  program_id: string;
  title: string;
  description: string;
  position: number;
  lessons?: ProgramLesson[];
}

export interface ProgramLesson {
  id: string;
  module_id: string;
  title: string;
  description: string;
  lesson_type: string;
  duration_seconds: number | null;
  is_preview: boolean;
  position: number;
  completed?: boolean;
  cover_url?: string | null;
  youtube_video_id?: string | null;
}

export interface LessonContent {
  lesson_id: string;
  body: string;
  video_path: string | null;
  external_video_url: string | null;
  youtube_video_id?: string | null;
  youtube_channel?: string | null;
  cover_path?: string | null;
  attachment_path: string | null;
  video_url?: string | null;
  cover_url?: string | null;
  attachment_url?: string | null;
}

export interface ProductCategory {
  id: string;
  slug: string;
  name: string;
  description: string;
  position: number;
  is_active: boolean;
}

export interface ProductVariant {
  id: string;
  product_id: string;
  name: string;
  sku: string | null;
  price_cents: number | null;
  stock_quantity: number;
  /** Disponível de verdade: estoque menos reservas aguardando Pix. */
  available_quantity?: number;
  attributes: Record<string, unknown>;
  is_active: boolean;
}

export interface Product {
  id: string;
  category_id: string | null;
  slug: string;
  name: string;
  description: string;
  price_cents: number;
  compare_at_price_cents: number | null;
  currency: string;
  stock_quantity: number;
  /** Disponível de verdade: estoque menos reservas aguardando Pix. */
  available_quantity?: number;
  sku: string | null;
  status: "draft" | "active" | "archived";
  /** Produto ilustrativo para ver a vitrine: nunca pode ser comprado. */
  is_example?: boolean;
  /** Unidades em pedidos pagos/confirmados de verdade. */
  sold_quantity?: number;
  created_by: string | null;
  created_at: string;
  audience_gender?: AudienceGender;
  audience_age_min?: number | null;
  audience_age_max?: number | null;
  related_type?: SalesSourceType | null;
  related_id?: string | null;
  category?: ProductCategory | null;
  images?: Array<{ id: string; storage_path: string; alt_text: string; position: number; url?: string | null }>;
  variants?: ProductVariant[];
}

export interface CartItem {
  id: string;
  user_id: string;
  product_id: string;
  variant_id: string | null;
  quantity: number;
  product?: Product;
  variant?: ProductVariant | null;
}

export interface ReportRow {
  id: string;
  reporter_id: string;
  target_type: string;
  target_id: string;
  reason: string;
  details: string | null;
  status: "open" | "reviewing" | "resolved" | "dismissed";
  created_at: string;
  reporter?: Profile;
}

export type OrderStatus = "pending_payment" | "paid" | "processing" | "shipped" | "delivered" | "cancelled" | "expired" | "refunded";
export type FulfillmentStatus = "not_started" | "preparing" | "shipped" | "delivered" | "cancelled";
export type PaymentStatus = "pending" | "approved" | "rejected" | "cancelled" | "expired" | "refunded" | "charged_back";
export type PurchaseChannel = "provider" | "manual_whatsapp";

export interface Order {
  id: string;
  user_id: string | null;
  status: OrderStatus;
  fulfillment_status: FulfillmentStatus;
  tracking_code: string | null;
  /** Nota interna da Movah: só vem nas RPCs do Admin, nunca para o comprador. */
  admin_notes?: string | null;
  subtotal_cents: number;
  shipping_cents: number;
  discount_cents: number;
  total_cents: number;
  currency: string;
  shipping_address: Record<string, unknown>;
  request_code: string | null;
  purchase_channel: PurchaseChannel;
  expires_at: string | null;
  confirmed_by: string | null;
  confirmed_at: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  stock_decremented_at: string | null;
  shipping_mode?: ShippingMode;
  preparation_estimate_text?: string | null;
  delivery_estimate_text?: string | null;
  shipping_address_updated_at?: string | null;
  address_correction_count?: number;
  /** Frete a combinar já registrado pelo admin (valor em shipping_cents). */
  shipping_agreed_at?: string | null;
  shipping_agreed_by?: string | null;
  /** Histórico de correções de endereço: só vem nas RPCs do Admin. */
  shipping_address_history?: Array<{
    previous_address: Record<string, unknown>;
    corrected_at: string;
    corrected_by?: string;
  }>;
  created_at: string;
  updated_at: string;
  buyer?: Profile | null;
  items?: OrderItem[];
  payments?: Payment[];
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  variant_id: string | null;
  product_name: string;
  variant_name: string | null;
  unit_price_cents: number;
  quantity: number;
  created_at: string;
}

export interface Payment {
  id: string;
  user_id: string | null;
  order_id: string | null;
  program_id: string | null;
  challenge_id?: string | null;
  /** Contratação de serviço de profissional aprovado. */
  professional_id?: string | null;
  professional_service_id?: string | null;
  professional_service_title?: string | null;
  professional_username?: string | null;
  coupon_id?: string | null;
  discount_cents?: number;
  provider: string;
  provider_payment_id: string;
  payment_method: "pix";
  pix_expires_at: string | null;
  status: PaymentStatus;
  amount_cents: number;
  currency: string;
  request_code: string | null;
  purchase_channel: PurchaseChannel;
  confirmed_by: string | null;
  confirmed_at: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  /** Comprador avisou "já paguei" (não confirma nada sozinho). */
  buyer_paid_reported_at?: string | null;
  buyer_paid_reported_by?: string | null;
  /** Snapshot congelado na criação da solicitação (número/recebedor). */
  sales_whatsapp_number_snapshot?: string | null;
  pix_recipient_name_snapshot?: string | null;
  refunded_at?: string | null;
  refunded_by?: string | null;
  refund_reason?: string | null;
  created_at: string;
  updated_at: string;
  /** Evento bruto interno: só vem nas RPCs do Admin, nunca para o comprador. */
  raw_event?: Record<string, unknown>;
  buyer?: Profile | null;
  program?: Pick<TrainingProgram, "id" | "title" | "duration_days"> | null;
  challenge?: { id: string; title: string; duration_days: number } | null;
  /** Acesso ao programa: null = sem prazo definido (vitalício). */
  program_access_expires_at?: string | null;
  program_enrolled?: boolean;
}

export type ShippingMode = "to_arrange" | "fixed" | "free";

export interface ModerationAction {
  id: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string;
  details: Record<string, unknown>;
  created_at: string;
  actor?: Profile | null;
}

export interface AdminCommercialMetrics {
  users: number;
  suspended_users: number;
  published_programs: number;
  draft_programs: number;
  active_products: number;
  draft_products: number;
  active_enrollments: number;
  total_enrollments: number;
  official_posts_active: number;
  official_posts_scheduled: number;
  open_reports: number;
  orders_by_status: Record<string, number>;
  orders_by_fulfillment_status: Record<string, number>;
  payments_by_status: Record<string, number>;
  approved_pix_count: number;
  approved_pix_revenue_cents: number;
  manual_pix_approved_count: number;
  manual_pix_revenue_cents: number;
  provider_pix_approved_count: number;
  provider_pix_revenue_cents: number;
  manual_pix_pending_count: number;
  manual_pix_pending_cents: number;
  refunded_pix_count: number;
  refunded_pix_cents: number;
}

export interface PlatformSettings {
  id: string;
  sales_whatsapp_number: string | null;
  sales_whatsapp_display_name: string;
  pix_instructions: string | null;
  sales_whatsapp_enabled: boolean;
  updated_by?: string | null;
  /** Identidade do vendedor e encarregado (DPO), configurados no Admin. */
  seller_legal_name?: string | null;
  seller_document?: string | null;
  seller_contact_email?: string | null;
  seller_contact_phone?: string | null;
  seller_address?: string | null;
  dpo_name?: string | null;
  dpo_contact_email?: string | null;
  legal_identity_updated_at?: string | null;
  /** Nome esperado do recebedor do Pix (anti-golpe), configurado no Admin. */
  pix_recipient_name?: string | null;
  shipping_mode?: ShippingMode;
  shipping_fixed_cents?: number;
  preparation_estimate_text?: string | null;
  delivery_estimate_text?: string | null;
  max_pending_requests?: number;
  commerce_settings_updated_at?: string | null;
  created_at: string;
  updated_at: string;
}

/** Aceite de termos/privacidade e declaração de maioridade do próprio usuário. */
export interface UserLegalConsent {
  user_id: string;
  terms_version: string;
  terms_accepted_at: string;
  privacy_version: string;
  privacy_accepted_at: string;
  birth_date: string | null;
  adult_declared_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShippingAddress {
  recipient_name: string;
  phone: string;
  postal_code: string;
  address_line: string;
  address_number: string;
  complement?: string | null;
  neighborhood: string;
  city: string;
  state: string;
}

export interface ProgramWhatsappRequestResult {
  payment: Payment;
  program_title: string;
  settings: PlatformSettings;
  reused: boolean;
}

export interface Challenge {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string;
  cover_path: string | null;
  duration_days: number;
  starts_on: string | null;
  ends_on: string | null;
  price_cents: number;
  currency: string;
  max_participants: number | null;
  status: "draft" | "published" | "archived";
  conversation_id: string | null;
  created_by: string;
  published_at: string | null;
  created_at: string;
  cover_url?: string | null;
  is_example?: boolean;
  audience_gender?: AudienceGender;
  audience_age_min?: number | null;
  audience_age_max?: number | null;
  related_type?: SalesSourceType | null;
  related_id?: string | null;
  participants_count?: number;
  spots_taken?: number;
  days_count?: number;
  items_count?: number;
  videos_count?: number;
  recipes_count?: number;
  tasks_count?: number;
  my_status?: "active" | "left" | "revoked" | "refunded" | null;
  /** Saí tendo pago/cortesia: posso voltar sem pagar de novo. */
  my_can_return?: boolean;
  my_source?: "free" | "payment" | "admin" | null;
  my_checkins?: number;
  /** Premiação opcional cadastrada pelo dono no Admin. */
  prize_title?: string | null;
  prize_description?: string;
  prize_image_path?: string | null;
  prize_image_url?: string | null;
  prize_winners_count?: number | null;
  prize_rules?: string;
}

export interface ChallengeDay {
  id: string;
  challenge_id: string;
  day_number: number;
  title: string;
  description: string;
  items?: ChallengeItem[];
}

export type ChallengeItemType = "video" | "recipe" | "task" | "text";

export interface ChallengeItem {
  id: string;
  day_id: string;
  item_type: ChallengeItemType;
  title: string;
  body: string;
  ingredients: string;
  preparation: string;
  video_path: string | null;
  video_cover_path: string | null;
  youtube_video_id?: string | null;
  youtube_channel?: string | null;
  duration_seconds?: number | null;
  /** Videoaula de chamada liberada antes de entrar (uma por desafio). */
  is_preview?: boolean;
  image_path: string | null;
  position: number;
  video_url?: string | null;
  video_cover_url?: string | null;
  image_url?: string | null;
  done?: boolean;
  recipe_ingredients?: RecipeIngredient[];
}

export interface ChallengeRankingRow {
  user_id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  avatar_external_url: string | null;
  avatar_url?: string | null;
  checkins: number;
  /** Pontos de participação (= itens feitos). */
  points?: number;
  days_done?: number;
  joined_at: string;
  position?: number;
  in_prize_zone?: boolean;
}

export interface ChallengeWinnersResult {
  ended: boolean;
  winners_count: number;
  winners: ChallengeRankingRow[];
}

export interface ChallengeWhatsappRequestResult {
  payment: Payment;
  challenge_title: string;
  settings: PlatformSettings;
  reused: boolean;
}

export interface ShopWhatsappOrderResult {
  order: Order;
  payment: Payment;
  items: Array<{
    product_name: string;
    variant_name: string | null;
    unit_price_cents: number;
    quantity: number;
  }>;
  settings: PlatformSettings;
  reused: boolean;
}

export interface AdminDashboardData {
  period_days: number;
  generated_at: string;
  kpis: {
    users_total: number;
    users_new_today: number;
    users_new_7d: number;
    users_new_30d: number;
    users_suspended: number;
    posts_total: number;
    reels_total: number;
    stories_active: number;
    comments_total: number;
    programs_total: number;
    programs_published: number;
    enrollments_active: number;
    products_total: number;
    products_active: number;
    orders_waiting_pix: number;
    pix_waiting_cents: number;
    manual_pix_revenue_period_cents: number;
    manual_pix_confirmed_period_count: number;
    // Quinta migration (CRM desktop). Opcionais para o dashboard continuar
    // abrindo, com aviso honesto, se ela ainda não tiver sido aplicada.
    manual_pix_requests_period_count?: number;
    manual_pix_requests_period_cents?: number;
    manual_pix_requests_period_confirmed_count?: number;
    manual_pix_requests_period_confirmed_cents?: number;
    manual_pix_requests_period_pending_count?: number;
    manual_pix_requests_period_closed_count?: number;
    manual_pix_average_ticket_period_cents?: number;
    reports_open: number;
  };
  series: Array<{
    day: string;
    signups: number;
    posts: number;
    reels: number;
    orders: number;
    manual_pix_revenue_cents: number;
  }>;
  rankings: {
    top_content: Array<{
      id: string;
      post_type: "feed" | "reel";
      caption: string;
      author_username: string | null;
      likes_count: number;
      comments_count: number;
      shares_count: number;
      interactions: number;
      created_at: string;
    }>;
    top_programs: Array<{
      id: string;
      title: string;
      status: string;
      enrollments: number;
      active_enrollments: number;
    }>;
    top_products: Array<{
      id: string | null;
      name: string;
      quantity: number;
      orders: number;
      revenue_cents: number;
    }>;
    top_users: Array<{
      id: string;
      username: string;
      display_name: string;
      posts: number;
      reels: number;
      comments: number;
      stories: number;
      public_actions: number;
    }>;
  };
  alerts: {
    oldest_waiting_pix: Array<{
      id: string;
      request_code: string | null;
      buyer_username: string | null;
      amount_cents: number;
      currency: string;
      created_at: string;
      expires_at: string | null;
      kind: "program" | "shop";
    }>;
    low_stock: Array<{
      id: string;
      name: string;
      variant_name: string | null;
      stock_quantity: number;
      status: string;
    }>;
    open_reports: Array<{
      id: string;
      target_type: string;
      reason: string;
      status: string;
      reporter_username: string | null;
      created_at: string;
    }>;
    official_posts: Array<{
      id: string;
      caption: string;
      state: "scheduled" | "expiring";
      starts_at: string | null;
      ends_at: string | null;
    }>;
  };
}

export interface AdminUserDirectoryRow extends Profile {
  followers_count: number;
  following_count: number;
  posts_count: number;
  reels_count: number;
  stories_count: number;
  comments_count: number;
  enrollments_count: number;
  orders_count: number;
  reports_against_count: number;
  public_actions_count: number;
  last_public_activity_at: string | null;
  // Quinta migration (CRM desktop). Opcionais para compatibilidade com a
  // quarta migration; a UI mostra "—" em vez de inventar valor.
  active_enrollments_count?: number;
  pending_pix_count?: number;
  pending_pix_cents?: number;
  confirmed_pix_count?: number;
  confirmed_pix_cents?: number;
  last_commercial_activity_at?: string | null;
  last_known_activity_at?: string | null;
}

export interface AdminUserDetail {
  profile: Profile;
  counts: {
    followers: number;
    following: number;
    posts: number;
    reels: number;
    stories: number;
    comments: number;
    evolution_entries: number;
    evolution_public_entries: number;
    enrollments: number;
    orders: number;
    payments_pending: number;
    reports_made: number;
    reports_against: number;
    moderation_actions_received: number;
  };
  recent_posts: Array<{
    id: string;
    post_type: "feed" | "reel";
    caption: string;
    is_official: boolean;
    created_at: string;
    likes_count: number;
    comments_count: number;
    shares_count: number;
  }>;
  recent_stories: Array<{ id: string; caption: string; media_type: string; created_at: string; expires_at: string }>;
  recent_comments: Array<{ id: string; post_id: string; body: string; created_at: string }>;
  enrollments: Array<{
    id: string;
    program_id: string;
    program_title: string;
    status: string;
    source: string;
    starts_at: string;
    expires_at: string | null;
    created_at: string;
  }>;
  orders: Array<{
    id: string;
    request_code: string | null;
    status: string;
    fulfillment_status: string;
    total_cents: number;
    currency: string;
    created_at: string;
  }>;
  payments: Array<{
    id: string;
    request_code: string | null;
    status: string;
    amount_cents: number;
    currency: string;
    program_title: string | null;
    order_id: string | null;
    created_at: string;
    confirmed_at: string | null;
  }>;
  reports_against: Array<{
    id: string;
    reporter_username: string | null;
    reason: string;
    status: string;
    created_at: string;
  }>;
  admin_actions: Array<{
    id: string;
    actor_username: string | null;
    action: string;
    details: Record<string, unknown>;
    created_at: string;
  }>;
}

export interface AdminActivityEvent {
  event_id: string;
  event_type: string;
  category: string;
  title: string;
  description: string;
  actor_id: string | null;
  actor_username: string | null;
  actor_display_name: string | null;
  target_type: string;
  target_id: string;
  amount_cents: number | null;
  currency: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AdminGlobalSearchResult {
  kind: "user" | "post" | "program" | "product" | "order" | "payment" | "report";
  id: string;
  title: string;
  subtitle: string;
  section: "users" | "content" | "programs" | "products" | "orders" | "reports";
  created_at: string | null;
}

/** Quem pode publicar no Movah Play / post fixo (admin sempre pode). */
export function canPublishReels(profile: Pick<Profile, "role" | "can_publish_reels"> | null | undefined): boolean {
  return Boolean(profile && (profile.role === "admin" || profile.can_publish_reels));
}

export function canPublishPermanent(profile: Pick<Profile, "role" | "can_publish_permanent"> | null | undefined): boolean {
  return Boolean(profile && (profile.role === "admin" || profile.can_publish_permanent));
}

/** Selo discreto do post temporário: "some em 5h" / "some em 40min". */
export function temporaryPostLabel(post: Pick<Post, "expires_at">): string | null {
  if (!post.expires_at) return null;
  const ms = new Date(post.expires_at).getTime() - Date.now();
  if (ms <= 0) return null;
  const minutes = Math.ceil(ms / 60000);
  if (minutes < 60) return `some em ${minutes}min`;
  // Hora cheia pra baixo: 1h59 restante é "some em 1h", não 2h.
  return `some em ${Math.floor(minutes / 60)}h`;
}

export type AdPlacement = "feed" | "stories" | "global";
export type SalesSourceType = "challenge" | "program" | "product";

export interface AdCreative {
  id: string;
  title: string;
  body: string;
  media_path: string | null;
  media_type: "image" | "video" | null;
  cover_path: string | null;
  destination_type: SalesSourceType;
  destination_id: string;
  destination_title?: string | null;
  cta_label: string;
  placements: AdPlacement[];
  starts_at: string | null;
  ends_at: string | null;
  max_impressions_per_day: number;
  is_active: boolean;
  created_by: string;
  created_at: string;
  media_url?: string | null;
  cover_url?: string | null;
  impressions_today?: number;
  audience_gender?: AudienceGender;
  audience_age_min?: number | null;
  audience_age_max?: number | null;
  related_type?: SalesSourceType | null;
  related_id?: string | null;
}

/** Público de uma oferta: todo mundo, homens ou mulheres (+ idade opcional). */
export type AudienceGender = "all" | "male" | "female";

/** Banner da coluna da direita: item real publicado/ativo pra esta pessoa. */
export interface SideBanner {
  item_type: SalesSourceType;
  item_id: string;
  title: string;
  subtitle: string | null;
  cover_path: string | null;
  cover_bucket: string;
  price_cents: number;
  /** Preço é "a partir de" (variações disponíveis com preços diferentes). */
  price_from?: boolean;
  currency: string;
  cta_label: string;
  cover_url?: string | null;
}

export type LeadStage = "new" | "interested" | "talking" | "coupon_sent" | "bought" | "lost";

export interface SalesLead {
  id: string;
  user_id: string;
  source_type: SalesSourceType;
  source_id: string;
  source_title: string | null;
  creative_id: string | null;
  creative_title: string | null;
  stage: LeadStage;
  click_count: number;
  first_seen_at: string;
  last_seen_at: string;
  last_notified_at: string | null;
  notes: string;
  user: {
    id: string;
    username: string;
    display_name: string;
    avatar_path: string | null;
    avatar_external_url: string | null;
    avatar_url?: string | null;
  };
}

export interface Coupon {
  id: string;
  code: string;
  discount_type: "percent" | "fixed";
  discount_value: number;
  target_type: "any" | SalesSourceType;
  target_id: string | null;
  target_title?: string | null;
  user_id: string | null;
  username?: string | null;
  lead_id: string | null;
  expires_at: string | null;
  is_active: boolean;
  redemptions?: number;
  created_at: string;
}

/** Seção do mercado onde o ingrediente fica. */
export type MarketSection =
  | "hortifruti" | "acougue" | "frios" | "mercearia" | "padaria" | "bebidas" | "outros";

/** Ingrediente estruturado de uma receita (desafio ou programa). */
export interface RecipeIngredient {
  id: string;
  challenge_item_id: string | null;
  lesson_id: string | null;
  name: string;
  quantity: number | null;
  unit: string;
  section: MarketSection;
  position: number;
}

export type ShoppingItemStatus = "pending" | "bought" | "not_found" | "substituted";

export interface ShoppingList {
  id: string;
  user_id: string;
  title: string;
  source_type: "challenge" | "program";
  source_id: string;
  scope_label: string;
  created_at: string;
  updated_at: string;
  items?: ShoppingListItem[];
}

export interface ShoppingListItem {
  id: string;
  list_id: string;
  name: string;
  quantity: number | null;
  unit: string;
  section: MarketSection;
  status: ShoppingItemStatus;
  substitute_name: string;
  position: number;
}

/** Podcast ou faixa da Rádio Movah: só o link do YouTube, crédito do canal. */
export interface AudioCatalogItem {
  id: string;
  kind: "podcast" | "radio";
  title: string;
  channel_name: string;
  youtube_video_id: string;
  category: string;
  duration_label: string | null;
  description: string;
  is_external_curation: boolean;
  status: "draft" | "published" | "archived";
  sort_order: number;
  created_at: string;
  /**
   * Item do catálogo por trás desta faixa quando ela veio de uma
   * playlist: undefined = o próprio id é do catálogo; null =
   * música colada por link, fora do catálogo.
   */
  catalog_id?: string | null;
}

/** Playlist própria da pessoa, mostrada no perfil dela. */
export interface UserPlaylist {
  id: string;
  owner_id: string;
  title: string;
  visibility: "public" | "private";
  created_at: string;
  updated_at: string;
}

/** Música dentro de uma playlist (snapshot com crédito do canal). */
export interface PlaylistItem {
  id: string;
  playlist_id: string;
  catalog_item_id: string | null;
  youtube_video_id: string;
  title: string;
  channel_name: string;
  position: number;
  created_at: string;
}

/* ------------------------------------------------------------------ */
/* Perfil de profissional (aprovado pelo dono no Admin)               */
/* ------------------------------------------------------------------ */

export type ProfessionalStatus = "pending" | "approved" | "rejected" | "suspended";
export type ProfessionalServiceMode = "online" | "presencial" | "ambos";

export interface ProfessionalProfile {
  user_id: string;
  specialty: string;
  professional_bio: string;
  photo_path: string | null;
  photo_url?: string | null;
  registration_label: string | null;
  service_mode: ProfessionalServiceMode;
  location_text: string | null;
  status: ProfessionalStatus;
  is_active: boolean;
  requested_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string;
  created_at: string;
  updated_at: string;
}

export interface ProfessionalService {
  id: string;
  professional_id: string;
  title: string;
  description: string;
  price_cents: number;
  currency: string;
  duration_text: string | null;
  service_mode: ProfessionalServiceMode;
  is_active: boolean;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface ProfessionalServiceWhatsappResult {
  payment: Payment;
  service_title: string;
  professional_username: string;
  professional_display_name: string;
  specialty: string;
  settings: PlatformSettings;
  reused: boolean;
}

export type CommissionType = "percent" | "fixed";

export interface ProfessionalCommissionSettings {
  id: string;
  commission_type: CommissionType;
  commission_percent: number;
  commission_fixed_cents: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProfessionalCommissionOverride {
  user_id: string;
  commission_type: CommissionType;
  commission_percent: number;
  commission_fixed_cents: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminProfessionalRow {
  user_id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
  avatar_external_url: string | null;
  avatar_url?: string | null;
  is_private: boolean;
  is_suspended: boolean;
  specialty: string;
  professional_bio: string;
  photo_path: string | null;
  photo_url?: string | null;
  registration_label: string | null;
  service_mode: ProfessionalServiceMode;
  location_text: string | null;
  status: ProfessionalStatus;
  is_active: boolean;
  requested_at: string;
  reviewed_by: string | null;
  reviewed_by_username: string | null;
  reviewed_at: string | null;
  review_note: string;
  services: ProfessionalService[];
  commission_override: ProfessionalCommissionOverride | null;
  sales_confirmed_count: number;
  sales_revenue_cents: number;
  commission_confirmed_cents: number;
  sales_pending_count: number;
}

export interface AdminProfessionalCommissionRow {
  id: string;
  payment_id: string;
  request_code: string | null;
  buyer_username: string | null;
  professional_id: string | null;
  professional_username: string;
  service_title: string;
  amount_cents: number;
  commission_type: CommissionType;
  commission_percent: number;
  commission_fixed_cents: number;
  commission_cents: number;
  status: "pending" | "confirmed" | "reversed" | "cancelled";
  confirmed_at: string | null;
  created_at: string;
}

export interface AdminProfessionalsData {
  settings: ProfessionalCommissionSettings | null;
  professionals: AdminProfessionalRow[];
  commissions: AdminProfessionalCommissionRow[];
}
