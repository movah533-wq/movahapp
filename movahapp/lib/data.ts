import { getSupabase, signedUrls } from "@/lib/supabase";
import { isOfficialPostActive } from "@/lib/types";
import type {
  CartItem,
  Conversation,
  EvolutionEntry,
  MessageRow,
  NotificationRow,
  Post,
  Product,
  Profile,
  ReportRow,
  Story,
  TrainingProgram,
} from "@/lib/types";

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export async function hydrateProfiles(profiles: Profile[]): Promise<Profile[]> {
  const urls = await signedUrls("avatars", profiles.map((p) => p.avatar_path));
  return profiles.map((p) => ({ ...p, avatar_url: p.avatar_path ? urls.get(p.avatar_path) ?? null : null }));
}

export async function getProfile(id: string): Promise<Profile | null> {
  const { data, error } = await getSupabase().from("profiles").select("*").eq("id", id).maybeSingle();
  throwIfError(error);
  if (!data) return null;
  return (await hydrateProfiles([data as Profile]))[0];
}

export async function getProfiles(ids: string[]): Promise<Map<string, Profile>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, Profile>();
  if (!unique.length) return map;
  const { data, error } = await getSupabase().from("profiles").select("*").in("id", unique);
  throwIfError(error);
  for (const profile of await hydrateProfiles((data ?? []) as Profile[])) map.set(profile.id, profile);
  return map;
}

export async function hydratePosts(posts: Post[], meId: string): Promise<Post[]> {
  if (!posts.length) return [];
  const supabase = getSupabase();
  const postIds = posts.map((p) => p.id);
  const authorIds = [...new Set(posts.map((p) => p.author_id))];
  const programIds = [...new Set(posts.map((p) => p.cta_program_id).filter((id): id is string => Boolean(id)))];
  const productIds = [...new Set(posts.map((p) => p.cta_product_id).filter((id): id is string => Boolean(id)))];
  const [authors, mediaResult, likesResult, commentsResult, sharesResult, savedResult, followsResult, programsResult, productsResult] = await Promise.all([
    getProfiles(authorIds),
    supabase.from("post_media").select("*").in("post_id", postIds).order("position"),
    supabase.from("likes").select("post_id,user_id").in("post_id", postIds),
    supabase.from("comments").select("id,post_id").in("post_id", postIds),
    supabase.from("post_shares").select("id,post_id").in("post_id", postIds),
    supabase.from("saved_posts").select("post_id").eq("user_id", meId).in("post_id", postIds),
    supabase.from("follows").select("following_id,status").eq("follower_id", meId).in("following_id", authorIds),
    programIds.length
      ? supabase.from("training_programs").select("id,title,price_cents,currency,status").in("id", programIds)
      : Promise.resolve({ data: [], error: null }),
    productIds.length
      ? supabase.from("products").select("id,name,price_cents,currency,status").in("id", productIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  throwIfError(mediaResult.error);
  throwIfError(likesResult.error);
  throwIfError(commentsResult.error);
  throwIfError(sharesResult.error);
  throwIfError(savedResult.error);
  throwIfError(followsResult.error);
  throwIfError(programsResult.error);
  throwIfError(productsResult.error);
  const media = (mediaResult.data ?? []) as Array<Post["media"] extends Array<infer T> | undefined ? T : never>;
  const mediaUrls = await signedUrls("post-media", media.map((m) => m.storage_path));
  const saved = new Set((savedResult.data ?? []).map((r: { post_id: string }) => r.post_id));
  return posts.map((post) => {
    const postLikes = (likesResult.data ?? []).filter((r: { post_id: string }) => r.post_id === post.id);
    return {
      ...post,
      author: authors.get(post.author_id),
      media: media
        .filter((m) => m.post_id === post.id)
        .map((m) => ({ ...m, url: mediaUrls.get(m.storage_path) ?? null })),
      likes_count: postLikes.length,
      comments_count: (commentsResult.data ?? []).filter((r: { post_id: string }) => r.post_id === post.id).length,
      shares_count: (sharesResult.data ?? []).filter((r: { post_id: string }) => r.post_id === post.id).length,
      liked_by_me: postLikes.some((r: { user_id: string }) => r.user_id === meId),
      saved_by_me: saved.has(post.id),
      follow_status:
        ((followsResult.data ?? []).find((r: { following_id: string }) => r.following_id === post.author_id)
          ?.status as Post["follow_status"]) ?? null,
      cta_program: (programsResult.data ?? []).find((program: { id: string }) => program.id === post.cta_program_id) ?? null,
      cta_product: (productsResult.data ?? []).find((product: { id: string }) => product.id === post.cta_product_id) ?? null,
    };
  });
}

async function postsQuery(meId: string, apply: (query: ReturnType<typeof basePostsQuery>) => ReturnType<typeof basePostsQuery>) {
  const { data, error } = await apply(basePostsQuery());
  throwIfError(error);
  return hydratePosts((data ?? []) as Post[], meId);
}
function basePostsQuery() {
  return getSupabase().from("posts").select("*").order("created_at", { ascending: false }).limit(60);
}

function officialRank(post: Post): number {
  if (!isOfficialPostActive(post)) return 0;
  return 1 + (post.is_pinned ? 1000 : 0) + post.promotion_priority;
}

function sortFeedPosts(posts: Post[]): Post[] {
  return [...posts].sort((a, b) => {
    const aPinned = isOfficialPostActive(a) && a.is_pinned;
    const bPinned = isOfficialPostActive(b) && b.is_pinned;
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    if (aPinned && bPinned && a.promotion_priority !== b.promotion_priority) {
      return b.promotion_priority - a.promotion_priority;
    }
    return +new Date(b.created_at) - +new Date(a.created_at);
  });
}

function sortDiscoveryPosts(posts: Post[]): Post[] {
  return [...posts].sort((a, b) => {
    const rankDifference = officialRank(b) - officialRank(a);
    if (rankDifference !== 0) return rankDifference;
    return +new Date(b.created_at) - +new Date(a.created_at);
  });
}

async function loadActiveOfficialPosts(meId: string, postType?: Post["post_type"]): Promise<Post[]> {
  const now = new Date().toISOString();
  const posts = await postsQuery(meId, (q) => {
    let query = q
      .eq("is_official", true)
      .or(`promotion_starts_at.is.null,promotion_starts_at.lte.${now}`)
      .or(`promotion_ends_at.is.null,promotion_ends_at.gt.${now}`);
    if (postType) query = query.eq("post_type", postType);
    return query;
  });
  // Defesa adicional no cliente, especialmente para o próprio admin ver
  // agendadas no painel sem vazá-las para o feed antes do início.
  return posts.filter(isOfficialPostActive);
}

export async function loadFeed(meId: string): Promise<Post[]> {
  const { data: follows, error } = await getSupabase()
    .from("follows")
    .select("following_id")
    .eq("follower_id", meId)
    .eq("status", "accepted");
  throwIfError(error);
  const authorIds = [meId, ...(follows ?? []).map((f: { following_id: string }) => f.following_id)];
  const [followedPosts, officialPosts] = await Promise.all([
    postsQuery(meId, (q) => q.in("author_id", authorIds)),
    loadActiveOfficialPosts(meId),
  ]);
  const merged = new Map<string, Post>();
  for (const post of [...officialPosts, ...followedPosts]) {
    // Publicação oficial encerrada/agendada do próprio admin não entra como
    // promoção; se ele já a segue/é o autor, ela permanece como post normal
    // apenas quando não está agendada para o futuro.
    if (post.is_official && post.promotion_starts_at && new Date(post.promotion_starts_at) > new Date()) continue;
    merged.set(post.id, post);
  }
  return sortFeedPosts([...merged.values()]);
}

export async function loadExplore(meId: string): Promise<Post[]> {
  const [posts, officialPosts] = await Promise.all([
    postsQuery(meId, (q) => q),
    loadActiveOfficialPosts(meId),
  ]);
  const merged = new Map<string, Post>();
  for (const post of [...officialPosts, ...posts]) {
    if (post.is_official && post.promotion_starts_at && new Date(post.promotion_starts_at) > new Date()) continue;
    merged.set(post.id, post);
  }
  return sortDiscoveryPosts([...merged.values()]);
}

export async function loadReels(meId: string): Promise<Post[]> {
  const [posts, officialPosts] = await Promise.all([
    postsQuery(meId, (q) => q.eq("post_type", "reel")),
    loadActiveOfficialPosts(meId, "reel"),
  ]);
  const merged = new Map<string, Post>();
  for (const post of [...officialPosts, ...posts]) {
    if (post.is_official && post.promotion_starts_at && new Date(post.promotion_starts_at) > new Date()) continue;
    merged.set(post.id, post);
  }
  return sortDiscoveryPosts([...merged.values()]);
}

export async function loadProfilePosts(meId: string, authorId: string): Promise<Post[]> {
  return sortFeedPosts(await postsQuery(meId, (q) => q.eq("author_id", authorId)));
}

export async function loadSavedPosts(meId: string): Promise<Post[]> {
  const { data, error } = await getSupabase()
    .from("saved_posts")
    .select("post_id,created_at")
    .eq("user_id", meId)
    .order("created_at", { ascending: false })
    .limit(60);
  throwIfError(error);
  const ids = (data ?? []).map((r: { post_id: string }) => r.post_id);
  if (!ids.length) return [];
  const posts = await postsQuery(meId, (q) => q.in("id", ids));
  const order = new Map(ids.map((id, index) => [id, index]));
  return posts.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

export async function searchPosts(meId: string, term: string): Promise<Post[]> {
  const clean = term.trim().replace(/^#/, "").toLowerCase();
  if (!clean) return loadExplore(meId);
  const { data: hashtag } = await getSupabase().from("hashtags").select("id").eq("name", clean).maybeSingle();
  let hashtagPostIds: string[] = [];
  if (hashtag?.id) {
    const { data } = await getSupabase().from("post_hashtags").select("post_id").eq("hashtag_id", hashtag.id).limit(60);
    hashtagPostIds = (data ?? []).map((r: { post_id: string }) => r.post_id);
  }
  const captionPosts = await postsQuery(meId, (q) => q.ilike("caption", `%${term.trim()}%`));
  const hashtagPosts = hashtagPostIds.length ? await postsQuery(meId, (q) => q.in("id", hashtagPostIds)) : [];
  const merged = new Map<string, Post>();
  for (const post of [...hashtagPosts, ...captionPosts]) merged.set(post.id, post);
  return sortDiscoveryPosts([...merged.values()]);
}

export async function searchProfiles(term: string): Promise<Profile[]> {
  const clean = term.trim().replace(/^@/, "");
  let query = getSupabase().from("profiles").select("*").order("created_at", { ascending: false }).limit(40);
  if (clean) query = query.or(`username.ilike.%${clean}%,display_name.ilike.%${clean}%`);
  const { data, error } = await query;
  throwIfError(error);
  return hydrateProfiles((data ?? []) as Profile[]);
}

export async function loadSuggestions(meId: string): Promise<Profile[]> {
  const supabase = getSupabase();
  const [{ data: follows }, { data: blocks }] = await Promise.all([
    supabase.from("follows").select("following_id").eq("follower_id", meId),
    supabase.from("blocks").select("blocked_id").eq("blocker_id", meId),
  ]);
  const excluded = new Set([
    meId,
    ...(follows ?? []).map((f: { following_id: string }) => f.following_id),
    ...(blocks ?? []).map((b: { blocked_id: string }) => b.blocked_id),
  ]);
  const { data, error } = await supabase.from("profiles").select("*").order("created_at", { ascending: false }).limit(40);
  throwIfError(error);
  return hydrateProfiles(((data ?? []) as Profile[]).filter((p) => !excluded.has(p.id)).slice(0, 8));
}

export async function loadStories(meId: string): Promise<Story[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("stories")
    .select("*")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(80);
  throwIfError(error);
  const stories = (data ?? []) as Story[];
  const [authors, urls, viewsResult, likesResult] = await Promise.all([
    getProfiles(stories.map((s) => s.author_id)),
    signedUrls("story-media", stories.map((s) => s.storage_path)),
    supabase.from("story_views").select("story_id").eq("viewer_id", meId),
    // story_likes entra por migration complementar; sem ela, curtidas vêm zeradas.
    stories.length
      ? supabase.from("story_likes").select("story_id, user_id").in("story_id", stories.map((s) => s.id))
      : Promise.resolve({ data: [] as Array<{ story_id: string; user_id: string }> }),
  ]);
  const viewed = new Set((viewsResult.data ?? []).map((r: { story_id: string }) => r.story_id));
  const likeRows = (likesResult.data ?? []) as Array<{ story_id: string; user_id: string }>;
  return stories.map((story) => ({
    ...story,
    author: authors.get(story.author_id),
    url: urls.get(story.storage_path) ?? null,
    viewed: viewed.has(story.id),
    liked_by_me: likeRows.some((r) => r.story_id === story.id && r.user_id === meId),
    likes_count: likeRows.filter((r) => r.story_id === story.id).length,
  }));
}

export async function loadNotifications(meId: string): Promise<NotificationRow[]> {
  const supabase = getSupabase();
  // Economia de espaço: notificação lida há mais de 30 minutos some de
  // verdade do banco. A RPC apaga só as do próprio usuário; se ela ainda
  // não existir no banco (SQL não aplicado), a tela carrega do mesmo jeito.
  try {
    await supabase.rpc("cleanup_my_read_notifications");
  } catch {
    // Limpeza é manutenção: nunca pode travar a tela de notificações.
  }
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("recipient_id", meId)
    .order("created_at", { ascending: false })
    .limit(80);
  throwIfError(error);
  // Cinto e suspensório: mesmo se a limpeza ainda não rodou, lida antiga
  // não volta a aparecer num carregamento novo. Na sessão atual, quem
  // acabou de ler continua vendo até sair da tela.
  const cutoff = Date.now() - 30 * 60 * 1000;
  const rows = ((data ?? []) as NotificationRow[]).filter(
    (row) => !row.read_at || new Date(row.read_at).getTime() >= cutoff,
  );
  const actors = await getProfiles(rows.map((r) => r.actor_id ?? ""));
  return rows.map((row) => ({ ...row, actor: row.actor_id ? actors.get(row.actor_id) : undefined }));
}

export async function loadConversations(meId: string): Promise<Conversation[]> {
  const supabase = getSupabase();
  const { data: memberships, error } = await supabase
    .from("conversation_participants")
    .select("conversation_id,last_read_at")
    .eq("user_id", meId);
  throwIfError(error);
  const membershipRows = (memberships ?? []) as Array<{ conversation_id: string; last_read_at: string | null }>;
  const ids = membershipRows.map((row) => row.conversation_id);
  if (!ids.length) return [];
  const myReadAt = new Map(membershipRows.map((row) => [row.conversation_id, row.last_read_at]));
  const [{ data: conversations, error: convError }, { data: participants }, { data: messages }, unreadCounts] = await Promise.all([
    supabase.from("conversations").select("*").in("id", ids).order("updated_at", { ascending: false }),
    supabase.from("conversation_participants").select("conversation_id,user_id,last_read_at").in("conversation_id", ids),
    supabase.from("messages").select("*").in("conversation_id", ids).order("created_at", { ascending: false }).limit(500),
    Promise.all(ids.map(async (conversationId) => {
      let query = supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("conversation_id", conversationId)
        .neq("sender_id", meId);
      const readAt = myReadAt.get(conversationId);
      if (readAt) query = query.gt("created_at", readAt);
      const { count } = await query;
      return [conversationId, count ?? 0] as const;
    })),
  ]);
  throwIfError(convError);
  const participantRows = (participants ?? []) as Array<{ conversation_id: string; user_id: string; last_read_at: string | null }>;
  const profileMap = await getProfiles(participantRows.map((participant) => participant.user_id));
  const unreadMap = new Map(unreadCounts);
  return ((conversations ?? []) as Conversation[])
    .map((conversation) => ({
      ...conversation,
      participants: participantRows
        .filter((participant) => participant.conversation_id === conversation.id)
        .map((participant) => profileMap.get(participant.user_id))
        .filter((profile): profile is Profile => Boolean(profile)),
      participant_reads: Object.fromEntries(
        participantRows
          .filter((participant) => participant.conversation_id === conversation.id)
          .map((participant) => [participant.user_id, participant.last_read_at]),
      ),
      unread_count: unreadMap.get(conversation.id) ?? 0,
      last_message: ((messages ?? []) as MessageRow[]).find((message) => message.conversation_id === conversation.id) ?? null,
    }))
    .sort((a, b) => {
      const aTime = new Date(a.last_message?.created_at ?? a.updated_at).getTime();
      const bTime = new Date(b.last_message?.created_at ?? b.updated_at).getTime();
      return bTime - aTime;
    });
}

export async function loadMessages(conversationId: string): Promise<MessageRow[]> {
  const { data, error } = await getSupabase()
    .from("messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(300);
  throwIfError(error);
  const rows = (data ?? []) as MessageRow[];
  const [senders, urls] = await Promise.all([
    getProfiles(rows.map((r) => r.sender_id)),
    signedUrls("message-media", rows.map((r) => r.media_path)),
  ]);
  return rows.map((row) => ({
    ...row,
    sender: senders.get(row.sender_id),
    media_url: row.media_path ? urls.get(row.media_path) ?? null : null,
  }));
}

export async function loadEvolution(userId: string): Promise<EvolutionEntry[]> {
  const { data, error } = await getSupabase()
    .from("evolution_entries")
    .select("*")
    .eq("user_id", userId)
    .order("recorded_on", { ascending: true });
  throwIfError(error);
  const rows = (data ?? []) as EvolutionEntry[];
  const urls = await signedUrls("evolution-media", rows.map((r) => r.photo_path));
  return rows.map((row) => ({ ...row, photo_url: row.photo_path ? urls.get(row.photo_path) ?? null : null }));
}

export async function loadPrograms(meId: string): Promise<TrainingProgram[]> {
  const supabase = getSupabase();
  const [{ data, error }, { data: enrollments }] = await Promise.all([
    supabase.from("training_programs").select("*").order("created_at", { ascending: false }),
    supabase.from("program_enrollments").select("program_id,status,expires_at").eq("user_id", meId).eq("status", "active"),
  ]);
  throwIfError(error);
  const enrolled = new Set(
    (enrollments ?? [])
      .filter((e: { expires_at: string | null }) => !e.expires_at || new Date(e.expires_at) > new Date())
      .map((e: { program_id: string }) => e.program_id),
  );
  const rows = (data ?? []) as TrainingProgram[];
  const urls = await signedUrls("program-media", rows.map((r) => r.cover_path));
  return rows.map((row) => ({
    ...row,
    cover_url: row.cover_path ? urls.get(row.cover_path) ?? null : null,
    enrolled: enrolled.has(row.id),
  }));
}

export async function loadProducts(): Promise<Product[]> {
  const supabase = getSupabase();
  const [{ data, error }, { data: categories }, { data: images }, { data: variants }, availability] = await Promise.all([
    supabase.from("products").select("*").order("created_at", { ascending: false }),
    supabase.from("product_categories").select("*").order("position"),
    supabase.from("product_images").select("*").order("position"),
    supabase.from("product_variants").select("*").order("created_at"),
    // Disponível de verdade (estoque menos reservas aguardando Pix).
    // Sem a RPC (migration pendente), cai para o estoque cadastrado.
    supabase.rpc("commerce_availability").then(
      (result) => (result.error ? [] : (result.data ?? [])),
      () => [],
    ) as Promise<Array<{ product_id: string; variant_id: string | null; available_quantity: number }>>,
  ]);
  throwIfError(error);
  const rows = (data ?? []) as Product[];
  const urls = await signedUrls("product-media", (images ?? []).map((i: { storage_path: string }) => i.storage_path));
  const availableFor = (productId: string, variantId: string | null, fallback: number) =>
    availability.find((row) => row.product_id === productId && row.variant_id === variantId)
      ?.available_quantity ?? fallback;
  return rows.map((product) => ({
    ...product,
    available_quantity: availableFor(product.id, null, product.stock_quantity),
    category: (categories ?? []).find((c: { id: string }) => c.id === product.category_id) ?? null,
    images: (images ?? [])
      .filter((i: { product_id: string }) => i.product_id === product.id)
      .map((i: { id: string; storage_path: string; alt_text: string; position: number }) => ({
        ...i,
        url: urls.get(i.storage_path) ?? null,
      })),
    variants: (variants ?? [])
      .filter((v: { product_id: string }) => v.product_id === product.id)
      .map((variant: Product["variants"] extends Array<infer T> | undefined ? T : never) => ({
        ...variant,
        available_quantity: availableFor(product.id, variant.id, variant.stock_quantity),
      })),
  }));
}

export async function loadCart(meId: string): Promise<CartItem[]> {
  const { data, error } = await getSupabase()
    .from("cart_items")
    .select("*")
    .eq("user_id", meId)
    .order("created_at", { ascending: false });
  throwIfError(error);
  const rows = (data ?? []) as CartItem[];
  const products = await loadProducts();
  const productMap = new Map(products.map((p) => [p.id, p]));
  return rows.map((row) => {
    const product = productMap.get(row.product_id);
    return {
      ...row,
      product,
      variant: product?.variants?.find((v) => v.id === row.variant_id) ?? null,
    };
  });
}

export async function loadReports(limit = 100): Promise<ReportRow[]> {
  const { data, error } = await getSupabase()
    .from("reports")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 1000));
  throwIfError(error);
  const rows = (data ?? []) as ReportRow[];
  const reporters = await getProfiles(rows.map((r) => r.reporter_id));
  return rows.map((row) => ({ ...row, reporter: reporters.get(row.reporter_id) }));
}
