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

  // Ordenação estável em toda seção paginada: sem order, página
  // pode repetir/pular linha entre uma leitura e outra.
  const byUser = (table: string, column = "user_id", orderBy = "created_at") =>
    section(table, (from, to) =>
      supabase.from(table).select("*").eq(column, me.id)
        .order(orderBy, { ascending: true }).range(from, to),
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
    challengeParticipations,
    challengeCheckins,
    workoutCheckins,
    gameCompletions,
    professionalProfile,
    professionalServices,
    shoppingLists,
    salesLeads,
    offerPreferences,
    orders,
    payments,
    cart,
    notifications,
    reports,
    participations,
    pushDevices,
    deletedForMe,
  ] = await Promise.all([
    byUser("user_settings", "user_id", "user_id"),
    byUser("user_legal_consents"),
    byUser("posts", "author_id"),
    byUser("comments", "author_id"),
    byUser("likes"),
    byUser("story_likes"),
    byUser("saved_posts"),
    byUser("post_shares"),
    section("seguindo", (from, to) =>
      supabase.from("follows").select("*").eq("follower_id", me.id).order("created_at", { ascending: true }).range(from, to)),
    section("seguidores", (from, to) =>
      supabase.from("follows").select("*").eq("following_id", me.id).order("created_at", { ascending: true }).range(from, to)),
    section("bloqueios_que_fiz", (from, to) =>
      supabase.from("blocks").select("*").eq("blocker_id", me.id).order("created_at", { ascending: true }).range(from, to)),
    byUser("stories", "author_id"),
    section("stories_que_vi", (from, to) =>
      supabase.from("story_views").select("*").eq("viewer_id", me.id).order("viewed_at", { ascending: true }).range(from, to)),
    byUser("evolution_entries", "user_id", "recorded_on"),
    byUser("health_consents", "user_id", "user_id"),
    byUser("health_profiles", "user_id", "user_id"),
    byUser("health_water_logs"),
    byUser("health_vacuum_sessions"),
    byUser("program_enrollments"),
    byUser("lesson_progress", "user_id", "lesson_id"),
    byUser("challenge_participants", "user_id", "joined_at"),
    byUser("challenge_checkins", "user_id", "completed_at"),
    byUser("workout_checkins", "user_id", "checkin_date"),
    byUser("game_completions", "user_id", "completion_date"),
    byUser("professional_profiles", "user_id", "user_id"),
    byUser("professional_services", "professional_id"),
    byUser("shopping_lists", "user_id", "updated_at"),
    byUser("sales_leads"),
    byUser("offer_preferences", "user_id", "user_id"),
    section("orders", (from, to) =>
      supabase.from("orders").select(ORDER_BUYER_COLUMNS).eq("user_id", me.id).order("created_at", { ascending: true }).range(from, to)),
    section("payments", (from, to) =>
      supabase.from("payments").select(PAYMENT_BUYER_COLUMNS).eq("user_id", me.id).order("created_at", { ascending: true }).range(from, to)),
    byUser("cart_items"),
    section("notifications", (from, to) =>
      supabase.from("notifications").select("*").eq("recipient_id", me.id).order("created_at", { ascending: true }).range(from, to)),
    section("reports", (from, to) =>
      supabase.from("reports").select("*").eq("reporter_id", me.id).order("created_at", { ascending: true }).range(from, to)),
    section("conversation_participants", (from, to) =>
      supabase.from("conversation_participants").select("*").eq("user_id", me.id).order("conversation_id", { ascending: true }).range(from, to)),
    // Aparelhos com aviso ativado: sem as chaves de envio (segredo
    // do aparelho, não serve pra portabilidade e vazaria acesso).
    section("aparelhos_com_aviso", (from, to) =>
      supabase.from("push_subscriptions")
        .select("id,user_agent,created_at,updated_at")
        .eq("user_id", me.id)
        .order("created_at", { ascending: true }).range(from, to)),
    section("mensagens_apagadas_so_pra_mim", (from, to) =>
      supabase.from("message_deletions").select("*").eq("user_id", me.id)
        .order("created_at", { ascending: true }).range(from, to)),
  ]);

  const postIds = (posts as Array<{ id: string }>).map((post) => post.id);
  const orderIds = (orders as Array<{ id: string }>).map((order) => order.id);
  const conversationIds = (participations as Array<{ conversation_id: string }>)
    .map((row) => row.conversation_id);

  const shoppingListIds = (shoppingLists as Array<{ id: string }>).map((row) => row.id);
  const [postMedia, orderItems, conversations, messages, shoppingListItems] = await Promise.all([
    postIds.length
      ? section("post_media", (from, to) =>
          supabase.from("post_media").select("*").in("post_id", postIds).order("created_at", { ascending: true }).range(from, to))
      : Promise.resolve([] as unknown[]),
    orderIds.length
      ? section("order_items", (from, to) =>
          supabase.from("order_items").select("*").in("order_id", orderIds).order("created_at", { ascending: true }).range(from, to))
      : Promise.resolve([] as unknown[]),
    conversationIds.length
      ? section("conversations", (from, to) =>
          supabase.from("conversations").select("*").in("id", conversationIds).order("created_at", { ascending: true }).range(from, to))
      : Promise.resolve([] as unknown[]),
    conversationIds.length
      ? section("messages", (from, to) =>
          supabase.from("messages").select("*").in("conversation_id", conversationIds)
            .order("created_at", { ascending: true }).range(from, to))
      : Promise.resolve([] as unknown[]),
    shoppingListIds.length
      ? section("shopping_list_items", (from, to) =>
          supabase.from("shopping_list_items").select("*").in("list_id", shoppingListIds)
            .order("position", { ascending: true }).range(from, to))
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
    desafios_participacoes: challengeParticipations,
    desafios_checkins: challengeCheckins,
    treinos_marcados: workoutCheckins,
    movah_game_missoes_e_pontos: gameCompletions,
    pagina_de_profissional: professionalProfile,
    servicos_de_profissional: professionalServices,
    listas_de_mercado: shoppingLists,
    itens_das_listas_de_mercado: shoppingListItems,
    interesses_de_compra: salesLeads,
    preferencia_de_ofertas: offerPreferences,
    pedidos: orders,
    itens_dos_pedidos: orderItems,
    pagamentos: payments,
    carrinho: cart,
    notificacoes: notifications,
    denuncias_que_fiz: reports,
    aparelhos_com_aviso_ativado: pushDevices,
    mensagens_apagadas_so_pra_mim: deletedForMe,
    conversas: conversations,
    participantes_das_conversas: participations,
    mensagens_das_minhas_conversas: messages,
    nao_incluido: [
      "As fotos e vídeos em si não vão neste arquivo — vão os registros deles (data, legenda e caminho interno), que não abrem a mídia fora da Movah. Pra guardar as mídias, baixe uma a uma pelo aplicativo enquanto a conta existir; não há download de todas de uma vez.",
      "Senha, credenciais de login e as chaves de envio de aviso do aparelho: nunca são exportadas (os aparelhos com aviso ativado vão listados sem as chaves).",
      "Anotações internas da Movah sobre pedidos: seus pedidos e pagamentos vão completos nas seções próprias.",
      "Bloqueios que outras pessoas fizeram contra você: não são visíveis para a sua conta.",
      "Curtidas e comentários em conteúdo que hoje não está mais visível para você (apagado, privado ou de conta que bloqueou você).",
      "Dados de outras pessoas além do que aparece nas suas conversas, seguidores/seguindo e notificações (identificadores).",
      "Registros internos de moderação da Movah.",
      "Conversa e comprovante do Pix no WhatsApp e dados da sua conta Google: ficam nesses serviços, fora da Movah.",
      truncated.length
        ? `Algumas seções vieram incompletas nesta exportação: ${truncated.join(", ")}. Peça o restante pelo contato do encarregado na Política de Privacidade.`
        : "Todas as seções vieram completas nesta exportação.",
    ],
    erros: errors,
  };

  return { payload, errorCount: Object.keys(errors).length };
}
