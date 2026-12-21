import { ORDER_BUYER_COLUMNS, PAYMENT_BUYER_COLUMNS } from "@/lib/commerce";
import { getSupabase } from "@/lib/supabase";
import type { Profile } from "@/lib/types";

const PAGE_SIZE = 1000;
const MAX_ROWS = 10000;

/**
 * Exportação dos dados do próprio usuário (LGPD: acesso/portabilidade).
 * Lê somente o que as regras do banco (RLS) permitem para a própria
 * conta. Erro em uma seção NÃO vira lista vazia silenciosa: fica
 * registrado no arquivo, em "erros", e a tela avisa.
 */
export async function buildMyDataExport(me: Profile): Promise<{
  payload: Record<string, unknown>;
  errorCount: number;
}> {
  const supabase = getSupabase();
  const errors: Record<string, string> = {};
  const truncated: string[] = [];

  async function section(
    name: string,
    build: (from: number, to: number) => PromiseLike<{
      data: unknown[] | null;
      error: { message: string } | null;
    }>,
  ): Promise<unknown[]> {
    const rows: unknown[] = [];
    try {
      for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
        const { data, error } = await build(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(error.message);
        const page = data ?? [];
        rows.push(...page);
        if (page.length < PAGE_SIZE) break;
        if (from + PAGE_SIZE >= MAX_ROWS) truncated.push(name);
      }
    } catch (err) {
      errors[name] = err instanceof Error ? err.message : "Erro desconhecido ao ler esta seção.";
    }
    return rows;
  }

  const byUser = (table: string, column = "user_id") =>
    section(table, (from, to) =>
      supabase.from(table).select("*").eq(column, me.id).range(from, to),
    );

  const [
    settings,
    consent,
    posts,
    comments,
    postLikes,
    storyLikes,
    savedPosts,
    shares,
    following,
    followers,
    blocks,
    stories,
    storyViews,
    evolution,
    healthConsent,
    healthProfile,
    healthWater,
    healthVacuum,
    enrollments,
    lessonProgress,
    orders,
    payments,
    cart,
    notifications,
    reports,
    participations,
  ] = await Promise.all([
    byUser("user_settings"),
    byUser("user_legal_consents"),
    byUser("posts", "author_id"),
    byUser("comments", "author_id"),
    byUser("likes"),
    byUser("story_likes"),
    byUser("saved_posts"),
    byUser("post_shares"),
    section("seguindo", (from, to) =>
      supabase.from("follows").select("*").eq("follower_id", me.id).range(from, to)),
    section("seguidores", (from, to) =>
      supabase.from("follows").select("*").eq("following_id", me.id).range(from, to)),
    section("bloqueios_que_fiz", (from, to) =>
      supabase.from("blocks").select("*").eq("blocker_id", me.id).range(from, to)),
    byUser("stories", "author_id"),
    section("stories_que_vi", (from, to) =>
      supabase.from("story_views").select("*").eq("viewer_id", me.id).range(from, to)),
    byUser("evolution_entries"),
    byUser("health_consents"),
    byUser("health_profiles"),
    byUser("health_water_logs"),
    byUser("health_vacuum_sessions"),
    byUser("program_enrollments"),
    byUser("lesson_progress"),
    section("orders", (from, to) =>
      supabase.from("orders").select(ORDER_BUYER_COLUMNS).eq("user_id", me.id).range(from, to)),
    section("payments", (from, to) =>
      supabase.from("payments").select(PAYMENT_BUYER_COLUMNS).eq("user_id", me.id).range(from, to)),
    byUser("cart_items"),
    section("notifications", (from, to) =>
      supabase.from("notifications").select("*").eq("recipient_id", me.id).range(from, to)),
    section("reports", (from, to) =>
      supabase.from("reports").select("*").eq("reporter_id", me.id).range(from, to)),
    section("conversation_participants", (from, to) =>
      supabase.from("conversation_participants").select("*").eq("user_id", me.id).range(from, to)),
  ]);

  const postIds = (posts as Array<{ id: string }>).map((post) => post.id);
  const orderIds = (orders as Array<{ id: string }>).map((order) => order.id);
  const conversationIds = (participations as Array<{ conversation_id: string }>)
    .map((row) => row.conversation_id);

  const [postMedia, orderItems, conversations, messages] = await Promise.all([
    postIds.length
      ? section("post_media", (from, to) =>
          supabase.from("post_media").select("*").in("post_id", postIds).range(from, to))
      : Promise.resolve([] as unknown[]),
    orderIds.length
      ? section("order_items", (from, to) =>
          supabase.from("order_items").select("*").in("order_id", orderIds).range(from, to))
      : Promise.resolve([] as unknown[]),
    conversationIds.length
      ? section("conversations", (from, to) =>
          supabase.from("conversations").select("*").in("id", conversationIds).range(from, to))
      : Promise.resolve([] as unknown[]),
    conversationIds.length
      ? section("messages", (from, to) =>
          supabase.from("messages").select("*").in("conversation_id", conversationIds)
            .order("created_at", { ascending: true }).range(from, to))
      : Promise.resolve([] as unknown[]),
  ]);

  const { data: authData } = await supabase.auth.getUser();

  const payload: Record<string, unknown> = {
    exportado_em: new Date().toISOString(),
    sobre_este_arquivo:
      "Dados da sua conta na Movah, lidos com as permissões da sua própria conta. " +
      "Se alguma seção falhou, ela aparece em \"erros\" (não é lista vazia disfarçada). " +
      "O que não pôde entrar está declarado em \"nao_incluido\".",
    conta: {
      email: authData.user?.email ?? null,
      provedores_de_login: (authData.user?.identities ?? []).map((i) => i.provider),
      criada_em: authData.user?.created_at ?? null,
    },
    perfil: me,
    configuracoes: settings,
    aceite_e_maioridade: consent,
    publicacoes: posts,
    midias_das_publicacoes: postMedia,
    comentarios: comments,
    curtidas_em_publicacoes: postLikes,
    curtidas_em_stories: storyLikes,
    publicacoes_salvas: savedPosts,
    compartilhamentos: shares,
    seguindo: following,
    seguidores: followers,
    bloqueios_que_fiz: blocks,
    stories: stories,
    stories_que_vi: storyViews,
    evolucao: evolution,
    saude: {
      consentimento: healthConsent,
      perfil_de_saude: healthProfile,
      agua: healthWater,
      vacuo: healthVacuum,
    },
    programas_matriculas: enrollments,
    progresso_nas_aulas: lessonProgress,
    pedidos: orders,
    itens_dos_pedidos: orderItems,
    pagamentos: payments,
    carrinho: cart,
    notificacoes: notifications,
    denuncias_que_fiz: reports,
    conversas: conversations,
    participantes_das_conversas: participations,
    mensagens_das_minhas_conversas: messages,
    nao_incluido: [
      "Arquivos de foto/vídeo em si: o arquivo traz os caminhos (storage_path/photo_path/avatar_path). Baixe as mídias pelo aplicativo enquanto a conta existir.",
      "Senha e credenciais de login: nunca são exportadas.",
      "Notas internas da Movah sobre pedidos e evento bruto de pagamento: são registros internos da operação, não dados seus de perfil/compra (seus pedidos e pagamentos vão completos nas seções próprias).",
      "Bloqueios que outras pessoas fizeram contra você: não são visíveis para a sua conta.",
      "Curtidas/comentários em conteúdo que hoje não está mais visível para você (apagado, privado ou de conta que bloqueou você): o banco não libera a leitura.",
      "Dados de outras pessoas além do que aparece nas suas conversas, seguidores/seguindo e notificações (identificadores).",
      "Registros internos de moderação/auditoria e cópias de segurança dos provedores.",
      "Conversa e comprovante do Pix no WhatsApp e dados da sua conta Google: ficam nesses serviços, fora da Movah.",
      truncated.length
        ? `Seções cortadas no limite de ${MAX_ROWS} registros: ${truncated.join(", ")}. Peça o restante pelo contato do encarregado na Política de Privacidade.`
        : "Nenhuma seção foi cortada por limite de tamanho nesta exportação.",
    ],
    erros: errors,
  };

  return { payload, errorCount: Object.keys(errors).length };
}
