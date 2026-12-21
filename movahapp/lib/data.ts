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
  return profiles.map((p) => ({
    ...p,
    // Foto enviada pela pessoa (Storage) tem prioridade; a do Google
    // (URL externa validada no banco) é só o ponto de partida.
    avatar_url: p.avatar_path ? urls.get(p.avatar_path) ?? null : p.avatar_external_url ?? null,
  }));
}

/** Escapa o termo para ILIKE: %, _ e \ viram texto comum, não curinga. */
export function escapeIlike(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function normalizeGoal(goal: string | null | undefined): string {
  return (goal ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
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
  // Quem está bloqueado/suspenso some da leitura normal de perfil —
  // mas numa conversa compartilhada a pessoa não pode sumir nem
  // travar a tela: entra só o nome mínimo de co-participante (sem
  // abrir perfil), vindo de função do banco que confere a conversa.
  const missing = unique.filter((id) => !map.has(id));
  if (missing.length) {
    try {
      const { data: minimal, error: rpcError } = await getSupabase()
        .rpc("co_participant_profiles", { p_user_ids: missing });
      if (!rpcError && Array.isArray(minimal)) {
        for (const row of minimal as Array<Record<string, unknown>>) {
          const profile = {
            id: String(row.id),
            username: String(row.username ?? "usuario"),
            display_name: String(row.display_name ?? "Pessoa da conversa"),
            bio: "",
            avatar_path: (row.avatar_path as string | null) ?? null,
            avatar_external_url: (row.avatar_external_url as string | null) ?? null,
            website: null,
            fitness_goal: null,
            is_private: true,
            role: "user",
            is_suspended: Boolean(row.is_suspended),
            created_at: "",
            updated_at: "",
            co_participant_only: true,
            blocked_between: Boolean(row.blocked_between),
          } as Profile;
          map.set(profile.id, (await hydrateProfiles([profile]))[0]);
        }
      }
    } catch {
      // Banco ainda sem a função: segue como antes.
    }
  }
  return map;
}

export interface Page<T> {
  items: T[];
  hasMore: boolean;
  nextCursor: string | null;
}

interface Cursor {
  created_at: string;
  id: string;
}

function cursorFilter(cursor: Cursor): string {
  return `created_at.lt."${cursor.created_at}",and(created_at.eq."${cursor.created_at}",id.lt.${cursor.id})`;
}

function encodeCursors(cursors: Record<string, Cursor | null>): string {
  return JSON.stringify(cursors);
}

function decodeCursors(raw: string | null | undefined): Record<string, Cursor | null> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, Cursor | null>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

interface EngagementRow {
  post_id: string;
  likes_count: number;
  comments_count: number;
  shares_count: number;
  liked_by_me: boolean;
  saved_by_me: boolean;
}

export async function hydratePosts(posts: Post[], meId: string): Promise<Post[]> {
  if (!posts.length) return [];
  const supabase = getSupabase();
  const postIds = posts.map((p) => p.id);
  const authorIds = [...new Set(posts.map((p) => p.author_id))];
  const programIds = [...new Set(posts.map((p) => p.cta_program_id).filter((id): id is string => Boolean(id)))];
  const productIds = [...new Set(posts.map((p) => p.cta_product_id).filter((id): id is string => Boolean(id)))];
  const [authors, mediaResult, engagement, followsResult, programsResult, productsResult] = await Promise.all([
    getProfiles(authorIds),
    supabase.from("post_media").select("*").in("post_id", postIds).order("position"),
    // Contagens agregadas no banco: uma linha por publicação, sem baixar
    // cada curtida/comentário/compartilhamento para contar no aparelho.
    supabase.rpc("post_engagement_counts", { p_post_ids: postIds }).then(
      async (result) => {
        if (!result.error && result.data) {
          return new Map((result.data as EngagementRow[]).map((row) => [row.post_id, row]));
        }
        // Banco ainda sem a função nova: conta do jeito antigo.
        const [likes, comments, shares, saved] = await Promise.all([
          supabase.from("likes").select("post_id,user_id").in("post_id", postIds),
          supabase.from("comments").select("id,post_id").in("post_id", postIds),
          supabase.from("post_shares").select("id,post_id").in("post_id", postIds),
          supabase.from("saved_posts").select("post_id").eq("user_id", meId).in("post_id", postIds),
        ]);
        const savedSet = new Set((saved.data ?? []).map((r: { post_id: string }) => r.post_id));
        return new Map(postIds.map((postId) => {
          const postLikes = (likes.data ?? []).filter((r: { post_id: string }) => r.post_id === postId);
          return [postId, {
            post_id: postId,
            likes_count: postLikes.length,
            comments_count: (comments.data ?? []).filter((r: { post_id: string }) => r.post_id === postId).length,
            shares_count: (shares.data ?? []).filter((r: { post_id: string }) => r.post_id === postId).length,
            liked_by_me: postLikes.some((r: { user_id: string; post_id: string }) => r.user_id === meId),
            saved_by_me: savedSet.has(postId),
          }] as const;
        }));
      },
    ),
    supabase.from("follows").select("following_id,status").eq("follower_id", meId).in("following_id", authorIds),
    programIds.length
      ? supabase.from("training_programs").select("id,title,price_cents,currency,status").in("id", programIds)
      : Promise.resolve({ data: [], error: null }),
    productIds.length
      ? supabase.from("products").select("id,name,price_cents,currency,status").in("id", productIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  throwIfError(mediaResult.error);
  throwIfError(followsResult.error);
  throwIfError(programsResult.error);
  throwIfError(productsResult.error);
  const media = (mediaResult.data ?? []) as Array<Post["media"] extends Array<infer T> | undefined ? T : never>;
  const mediaUrls = await signedUrls("post-media", [
    ...media.map((m) => m.storage_path),
    ...media.map((m) => m.cover_path).filter((path): path is string => Boolean(path)),
  ]);
  return posts.map((post) => {
    const counts = engagement.get(post.id);
    return {
      ...post,
      author: authors.get(post.author_id),
      media: media
        .filter((m) => m.post_id === post.id)
        .map((m) => ({
          ...m,
          url: mediaUrls.get(m.storage_path) ?? null,
          cover_url: m.cover_path ? mediaUrls.get(m.cover_path) ?? null : null,
        })),
      likes_count: Number(counts?.likes_count ?? 0),
      comments_count: Number(counts?.comments_count ?? 0),
      shares_count: Number(counts?.shares_count ?? 0),
      liked_by_me: Boolean(counts?.liked_by_me),
      saved_by_me: Boolean(counts?.saved_by_me),
      follow_status:
        ((followsResult.data ?? []).find((r: { following_id: string }) => r.following_id === post.author_id)
          ?.status as Post["follow_status"]) ?? null,
      cta_program: (programsResult.data ?? []).find((program: { id: string }) => program.id === post.cta_program_id) ?? null,
      cta_product: (productsResult.data ?? []).find((product: { id: string }) => product.id === post.cta_product_id) ?? null,
    };
  });
}

type PostsQuery = ReturnType<typeof basePostsQuery>;

function basePostsQuery(limit: number) {
  // Post temporário expirado não aparece em feed, explorar, perfil,
  // busca nem vídeo do Movah Play — mesmo antes da limpeza apagar do banco.
  const now = new Date().toISOString();
  return getSupabase()
    .from("posts")
    .select("*")
    .or(`expires_at.is.null,expires_at.gt.${now}`)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);
}

interface PostsSourcePage {
  posts: Post[];
  hasMore: boolean;
}

/** Uma fonte de publicações paginada por cursor (data + id), sem teto silencioso. */
async function postsSourcePage(
  meId: string,
  cursor: Cursor | null,
  limit: number,
  apply: (query: PostsQuery) => PostsQuery,
): Promise<PostsSourcePage> {
  let query = apply(basePostsQuery(limit + 1));
  if (cursor) query = query.or(cursorFilter(cursor));
  const { data, error } = await query;
  throwIfError(error);
  const rows = ((data ?? []) as Array<Post & { post_hashtags?: unknown }>).map((row) => {
    const post = { ...row };
    delete post.post_hashtags;
    return post as Post;
  });
  return {
    posts: await hydratePosts(rows.slice(0, limit), meId),
    hasMore: rows.length > limit,
  };
}

/**
 * Junta fontes paginadas (ex.: quem sigo + oficiais) numa página só,
 * guardando um cursor por fonte para "carregar mais" não pular nem
 * repetir publicação. Quem chama também deduplica ao anexar.
 */
function mergePostSources(
  sources: Array<{ key: string; page: PostsSourcePage }>,
  previous: Record<string, Cursor | null>,
  limit: number,
  sort: (posts: Post[]) => Post[],
): Page<Post> {
  const merged = new Map<string, Post>();
  for (const source of sources) {
    for (const post of source.page.posts) {
      if (!merged.has(post.id)) merged.set(post.id, post);
    }
  }
  const sorted = sort([...merged.values()]);
  const items = sorted.slice(0, limit);
  const selected = new Set(items.map((post) => post.id));
  const cursors: Record<string, Cursor | null> = { ...previous };
  let hasMore = sorted.length > limit;
  for (const source of sources) {
    let lastConsumed: Cursor | null = previous[source.key] ?? null;
    let consumedAll = true;
    for (const post of source.page.posts) {
      if (!selected.has(post.id)) {
        consumedAll = false;
        break;
      }
      lastConsumed = { created_at: post.created_at, id: post.id };
    }
    cursors[source.key] = lastConsumed;
    if (source.page.hasMore || !consumedAll) hasMore = true;
  }
  return { items, hasMore, nextCursor: hasMore ? encodeCursors(cursors) : null };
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
    return +new Date(b.created_at) - +new Date(a.created_at) || (a.id < b.id ? 1 : -1);
  });
}

function sortDiscoveryPosts(posts: Post[]): Post[] {
  return [...posts].sort((a, b) => {
    const rankDifference = officialRank(b) - officialRank(a);
    if (rankDifference !== 0) return rankDifference;
    return +new Date(b.created_at) - +new Date(a.created_at) || (a.id < b.id ? 1 : -1);
  });
}

const byRecency = (a: Post, b: Post) =>
  +new Date(b.created_at) - +new Date(a.created_at) || (a.id < b.id ? 1 : -1);

/**
 * Explorar: oficial aparece, mas não domina. No máximo 1 oficial a
 * cada 4 publicações da página (fixado ativo pode abrir); o restante
 * oficial espera as próximas páginas. Se só houver oficial, ele ocupa
 * a grade — vazio de mentira seria pior.
 */
function sortExplorePosts(limit: number) {
  return (posts: Post[]): Post[] => {
    const official = posts.filter((post) => isOfficialPostActive(post))
      .sort((a, b) => officialRank(b) - officialRank(a) || byRecency(a, b));
    const others = posts.filter((post) => !isOfficialPostActive(post)).sort(byRecency);
    if (!others.length) return official;
    const maxOfficial = Math.max(1, Math.floor(limit / 4));
    const pickedOfficial = official.slice(0, maxOfficial);
    const deferredOfficial = official.slice(maxOfficial);
    const result: Post[] = [];
    let officialIndex = 0;
    for (const post of others) {
      result.push(post);
      if (result.length % 4 === 3 && officialIndex < pickedOfficial.length) {
        result.push(pickedOfficial[officialIndex]);
        officialIndex += 1;
      }
    }
    while (officialIndex < pickedOfficial.length) {
      result.push(pickedOfficial[officialIndex]);
      officialIndex += 1;
    }
    // Deferidos vão pro fim da lista ordenada: a paginação por cursor
    // não os consome nesta página e eles voltam na próxima.
    return [...result, ...deferredOfficial];
  };
}

function officialApply(postType?: Post["post_type"]) {
  const now = new Date().toISOString();
  return (q: PostsQuery) => {
    let query = q
      .eq("is_official", true)
      .or(`promotion_starts_at.is.null,promotion_starts_at.lte.${now}`)
      .or(`promotion_ends_at.is.null,promotion_ends_at.gt.${now}`);
    if (postType) query = query.eq("post_type", postType);
    return query;
  };
}

function dropFutureOfficial(posts: Post[]): Post[] {
  return posts.filter(
    (post) => !(post.is_official && post.promotion_starts_at && new Date(post.promotion_starts_at) > new Date()),
  );
}

export async function loadFeedPage(meId: string, cursor: string | null = null, limit = 20): Promise<Page<Post>> {
  const { data: follows, error } = await getSupabase()
    .from("follows")
    .select("following_id")
    .eq("follower_id", meId)
    .eq("status", "accepted");
  throwIfError(error);
  const authorIds = [meId, ...(follows ?? []).map((f: { following_id: string }) => f.following_id)];
  const cursors = decodeCursors(cursor);
  const [followed, official] = await Promise.all([
    postsSourcePage(meId, cursors.followed ?? null, limit, (q) => q.in("author_id", authorIds)),
    postsSourcePage(meId, cursors.official ?? null, limit, officialApply()),
  ]);
  official.posts = dropFutureOfficial(official.posts.filter(isOfficialPostActive));
  return mergePostSources(
    [
      { key: "official", page: official },
      { key: "followed", page: followed },
    ],
    cursors,
    limit,
    sortFeedPosts,
  );
}

export async function loadExplorePage(
  meId: string,
  cursor: string | null = null,
  limit = 20,
  goal: string | null = null,
): Promise<Page<Post>> {
  // Descoberta é gente nova: as próprias publicações ficam fora.
  // Com meta escolhida, só autores com aquela meta real no perfil.
  let goalAuthorIds: string[] | null = null;
  if (goal) {
    const { data, error } = await getSupabase()
      .from("profiles").select("id").eq("fitness_goal", goal).neq("id", meId);
    throwIfError(error);
    goalAuthorIds = ((data ?? []) as Array<{ id: string }>).map((row) => row.id);
    if (!goalAuthorIds.length) return { items: [], hasMore: false, nextCursor: null };
  }
  const scope = (q: PostsQuery) => {
    let query = q.neq("author_id", meId);
    if (goalAuthorIds) query = query.in("author_id", goalAuthorIds);
    return query;
  };
  const cursors = decodeCursors(cursor);
  const [all, official] = await Promise.all([
    postsSourcePage(meId, cursors.all ?? null, limit, scope),
    postsSourcePage(meId, cursors.official ?? null, limit, (q) => scope(officialApply()(q))),
  ]);
  official.posts = dropFutureOfficial(official.posts.filter(isOfficialPostActive));
  all.posts = dropFutureOfficial(all.posts);
  return mergePostSources(
    [
      { key: "official", page: official },
      { key: "all", page: all },
    ],
    cursors,
    limit,
    sortExplorePosts(limit),
  );
}

export async function loadReelsPage(
  meId: string,
  cursor: string | null = null,
  limit = 10,
  excludeOwn = false,
  friendsOnly = false,
): Promise<Page<Post>> {
  const cursors = decodeCursors(cursor);
  if (friendsOnly) {
    // Aba Amigos tem consulta própria (quem sigo + eu), paginada por
    // cursor — não é filtro do que já carregou na aba geral.
    const { data: follows, error } = await getSupabase()
      .from("follows")
      .select("following_id")
      .eq("follower_id", meId)
      .eq("status", "accepted");
    throwIfError(error);
    const authorIds = [meId, ...((follows ?? []) as Array<{ following_id: string }>)
      .map((row) => row.following_id)];
    const page = await postsSourcePage(meId, cursors.friends ?? null, limit, (q) =>
      q.eq("post_type", "reel").in("author_id", authorIds));
    page.posts = dropFutureOfficial(page.posts);
    return mergePostSources([{ key: "friends", page }], cursors, limit, sortFeedPosts);
  }
  const [all, official] = await Promise.all([
    postsSourcePage(meId, cursors.all ?? null, limit, (q) => {
      const query = q.eq("post_type", "reel");
      return excludeOwn ? query.neq("author_id", meId) : query;
    }),
    postsSourcePage(meId, cursors.official ?? null, limit, (q) => {
      const query = officialApply("reel")(q);
      return excludeOwn ? query.neq("author_id", meId) : query;
    }),
  ]);
  official.posts = dropFutureOfficial(official.posts.filter(isOfficialPostActive));
  all.posts = dropFutureOfficial(all.posts);
  return mergePostSources(
    [
      { key: "official", page: official },
      { key: "all", page: all },
    ],
    cursors,
    limit,
    sortDiscoveryPosts,
  );
}

export async function loadProfilePostsPage(
  meId: string,
  authorId: string,
  cursor: string | null = null,
  limit = 24,
): Promise<Page<Post>> {
  const cursors = decodeCursors(cursor);
  const page = await postsSourcePage(meId, cursors.profile ?? null, limit, (q) => q.eq("author_id", authorId));
  return mergePostSources([{ key: "profile", page }], cursors, limit, sortFeedPosts);
}

/** Publicação compartilhada buscada direto pelo id. A RLS continua
 * valendo: perfil privado/bloqueado não vaza. */
export async function loadPostById(meId: string, postId: string): Promise<Post | null> {
  const page = await postsSourcePage(meId, null, 1, (q) => q.eq("id", postId));
  return page.posts[0] ?? null;
}

export async function loadSavedPostsPage(meId: string, cursor: string | null = null, limit = 24): Promise<Page<Post>> {
  const cursors = decodeCursors(cursor);
  const savedCursor = cursors.saved ?? null;
  let query = getSupabase()
    .from("saved_posts")
    .select("post_id,created_at")
    .eq("user_id", meId)
    .order("created_at", { ascending: false })
    .order("post_id", { ascending: false })
    .limit(limit + 1);
  if (savedCursor) {
    query = query.or(
      `created_at.lt."${savedCursor.created_at}",and(created_at.eq."${savedCursor.created_at}",post_id.lt.${savedCursor.id})`,
    );
  }
  const { data, error } = await query;
  throwIfError(error);
  const rows = (data ?? []) as Array<{ post_id: string; created_at: string }>;
  const pageRows = rows.slice(0, limit);
  const ids = pageRows.map((row) => row.post_id);
  if (!ids.length) return { items: [], hasMore: false, nextCursor: null };
  const { data: postRows, error: postsError } = await getSupabase().from("posts").select("*").in("id", ids);
  throwIfError(postsError);
  const now = Date.now();
  const aliveRows = ((postRows ?? []) as Post[]).filter(
    (post) => !post.expires_at || new Date(post.expires_at).getTime() > now,
  );
  const hydrated = await hydratePosts(aliveRows, meId);
  const order = new Map(ids.map((id, index) => [id, index]));
  const items = hydrated.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const hasMore = rows.length > limit;
  const last = pageRows[pageRows.length - 1];
  return {
    items,
    hasMore,
    nextCursor: hasMore && last ? encodeCursors({ saved: { created_at: last.created_at, id: last.post_id } }) : null,
  };
}

export async function searchPostsPage(
  meId: string,
  term: string,
  cursor: string | null = null,
  limit = 20,
): Promise<Page<Post>> {
  // Hashtag é guardada sem acento: #saúde e #saude acham o mesmo assunto.
  const clean = term.trim().replace(/^#/, "").toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (!clean) return loadExplorePage(meId, cursor, limit);
  const cursors = decodeCursors(cursor);
  const { data: hashtag } = await getSupabase().from("hashtags").select("id").eq("name", clean).maybeSingle();
  const captionSource = postsSourcePage(meId, cursors.caption ?? null, limit, (q) =>
    q.neq("author_id", meId).ilike("caption", `%${escapeIlike(term.trim())}%`),
  );
  const hashtagSource = hashtag?.id
    ? postsSourcePage(meId, cursors.hashtag ?? null, limit, (q) =>
        // Join interno: só publicações com a hashtag, já paginadas.
        (q as unknown as { select: (columns: string) => PostsQuery })
          .select("*, post_hashtags!inner(hashtag_id)")
          .eq("post_hashtags.hashtag_id", hashtag.id)
          .neq("author_id", meId) as PostsQuery,
      )
    : Promise.resolve<PostsSourcePage>({ posts: [], hasMore: false });
  const [caption, tagged] = await Promise.all([captionSource, hashtagSource]);
  return mergePostSources(
    [
      { key: "hashtag", page: tagged },
      { key: "caption", page: caption },
    ],
    cursors,
    limit,
    sortDiscoveryPosts,
  );
}

export async function loadFeed(meId: string): Promise<Post[]> {
  return (await loadFeedPage(meId)).items;
}

export async function loadExplore(meId: string): Promise<Post[]> {
  return (await loadExplorePage(meId)).items;
}

export async function loadReels(meId: string): Promise<Post[]> {
  return (await loadReelsPage(meId)).items;
}

export async function loadProfilePosts(meId: string, authorId: string): Promise<Post[]> {
  return (await loadProfilePostsPage(meId, authorId)).items;
}

export async function loadSavedPosts(meId: string): Promise<Post[]> {
  return (await loadSavedPostsPage(meId)).items;
}

export async function searchPosts(meId: string, term: string): Promise<Post[]> {
  return (await searchPostsPage(meId, term)).items;
}

export async function searchProfiles(term: string, meId?: string): Promise<Profile[]> {
  const clean = term.trim().replace(/^@/, "");
  const supabase = getSupabase();
  // RPC no banco: ignora acento e caixa ("joao" acha "João", "rafael"
  // acha Rafael Ponticelli) e respeita a RLS de profiles — perfil
  // privado aparece na busca, só o conteúdo é privado.
  let found: Profile[] | null = null;
  const { data: rpcData, error: rpcError } = await supabase.rpc("search_profiles", {
    term: clean,
    max_results: 40,
  });
  if (!rpcError && Array.isArray(rpcData)) {
    found = rpcData as Profile[];
  } else {
    // Banco ainda sem a migration: duas consultas separadas em vez de
    // .or() com o termo cru, pra vírgula/parêntese/%/_ não quebrarem.
    const pattern = `%${escapeIlike(clean)}%`;
    const base = () => supabase.from("profiles").select("*").order("created_at", { ascending: false }).limit(40);
    const [byUsername, byName] = clean
      ? await Promise.all([base().ilike("username", pattern), base().ilike("display_name", pattern)])
      : [await base(), { data: [], error: null }];
    throwIfError(byUsername.error);
    throwIfError(byName.error);
    const merged = new Map<string, Profile>();
    for (const profile of [...((byUsername.data ?? []) as Profile[]), ...((byName.data ?? []) as Profile[])]) {
      if (!merged.has(profile.id)) merged.set(profile.id, profile);
    }
    found = [...merged.values()];
  }
  const profiles = await hydrateProfiles(found.slice(0, 40));
  if (!meId || !profiles.length) return profiles;
  const { data: follows } = await supabase
    .from("follows")
    .select("following_id,status")
    .eq("follower_id", meId)
    .in("following_id", profiles.map((profile) => profile.id));
  const statusById = new Map(
    ((follows ?? []) as Array<{ following_id: string; status: string }>).map((row) => [row.following_id, row.status]),
  );
  return profiles.map((profile) => ({
    ...profile,
    follow_status: (statusById.get(profile.id) as Profile["follow_status"]) ?? null,
  }));
}

/**
 * Pessoas pra começar uma conversa sem precisar digitar: quem você
 * segue, quem segue você e, pra completar, gente recente da Movah.
 * Nunca inclui você nem quem você bloqueou.
 */
export async function loadChatSuggestions(meId: string, limit = 12): Promise<Profile[]> {
  const supabase = getSupabase();
  const [{ data: following }, { data: followers }, { data: blocks }] = await Promise.all([
    supabase.from("follows").select("following_id").eq("follower_id", meId).eq("status", "accepted"),
    supabase.from("follows").select("follower_id").eq("following_id", meId).eq("status", "accepted"),
    supabase.from("blocks").select("blocked_id").eq("blocker_id", meId),
  ]);
  const blocked = new Set(((blocks ?? []) as Array<{ blocked_id: string }>).map((row) => row.blocked_id));
  const reasonById = new Map<string, string>();
  for (const row of (following ?? []) as Array<{ following_id: string }>) {
    if (row.following_id !== meId && !blocked.has(row.following_id)) reasonById.set(row.following_id, "Você segue");
  }
  for (const row of (followers ?? []) as Array<{ follower_id: string }>) {
    if (row.follower_id !== meId && !blocked.has(row.follower_id) && !reasonById.has(row.follower_id)) {
      reasonById.set(row.follower_id, "Segue você");
    }
  }
  const known = await getProfiles([...reasonById.keys()]);
  const result: Profile[] = [];
  for (const [id, reason] of reasonById.entries()) {
    const profile = known.get(id);
    if (profile) result.push({ ...profile, suggestion_reason: reason });
  }
  if (result.length < limit) {
    const recent = await searchProfiles("", meId);
    for (const profile of recent) {
      if (result.length >= limit) break;
      if (profile.id === meId || blocked.has(profile.id) || reasonById.has(profile.id)) continue;
      result.push({ ...profile, suggestion_reason: "Na Movah" });
    }
  }
  return result.slice(0, limit);
}

export async function loadSuggestions(
  meId: string,
  options: { goal?: string | null; excludeIds?: string[]; limit?: number } = {},
): Promise<Profile[]> {
  const supabase = getSupabase();
  const [{ data: follows }, { data: blocks }] = await Promise.all([
    supabase.from("follows").select("following_id,status").eq("follower_id", meId),
    supabase.from("blocks").select("blocked_id").eq("blocker_id", meId),
  ]);
  const followingIds = ((follows ?? []) as Array<{ following_id: string; status: string }>)
    .filter((row) => row.status === "accepted")
    .map((row) => row.following_id);
  const excluded = new Set([
    meId,
    ...((follows ?? []) as Array<{ following_id: string }>).map((row) => row.following_id),
    ...((blocks ?? []) as Array<{ blocked_id: string }>).map((row) => row.blocked_id),
    ...(options.excludeIds ?? []),
  ]);
  // Quem as pessoas que você segue também seguem (dado real da rede).
  const mutualCount = new Map<string, number>();
  if (followingIds.length) {
    const { data: secondDegree } = await supabase
      .from("follows")
      .select("follower_id,following_id")
      .in("follower_id", followingIds)
      .eq("status", "accepted")
      .limit(500);
    for (const row of (secondDegree ?? []) as Array<{ follower_id: string; following_id: string }>) {
      if (!excluded.has(row.following_id)) {
        mutualCount.set(row.following_id, (mutualCount.get(row.following_id) ?? 0) + 1);
      }
    }
  }
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(80);
  throwIfError(error);
  const myGoal = normalizeGoal(options.goal);
  const candidates = ((data ?? []) as Profile[]).filter((profile) => !excluded.has(profile.id));
  const scored = candidates.map((profile) => {
    const sameGoal = Boolean(myGoal) && normalizeGoal(profile.fitness_goal) === myGoal;
    const mutuals = mutualCount.get(profile.id) ?? 0;
    const complete = (profile.avatar_path || profile.avatar_external_url ? 1 : 0)
      + (profile.bio ? 1 : 0) + (profile.fitness_goal ? 1 : 0);
    const score = (sameGoal ? 30 : 0) + Math.min(mutuals, 5) * 8 + complete * 2
      + (profile.role === "admin" ? 4 : 0);
    const reason = sameGoal
      ? "Mesma meta que você"
      : mutuals > 0
        ? mutuals === 1 ? "Seguido por quem você segue" : `Seguido por ${mutuals} pessoas que você segue`
        : profile.role === "admin"
          ? "Conta oficial da Movah"
          : profile.fitness_goal
            ? `Meta: ${profile.fitness_goal}`
            : "Novo na Movah";
    return { profile: { ...profile, suggestion_reason: reason }, score };
  });
  scored.sort((a, b) => b.score - a.score
    || +new Date(b.profile.created_at) - +new Date(a.profile.created_at));
  return hydrateProfiles(scored.slice(0, options.limit ?? 8).map((entry) => entry.profile));
}

/** Hashtags em destaque no Explorar, contadas no banco. */
export async function loadTrendingHashtags(meId: string, limit = 10): Promise<Array<{ name: string; count: number }>> {
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc("trending_hashtags", { p_limit: limit });
  if (!error && data) {
    return (data as Array<{ name: string; post_count: number }>).map((row) => ({
      name: row.name,
      count: Number(row.post_count),
    }));
  }
  // Banco ainda sem a função nova: conta no aparelho, sem as próprias
  // publicações nem as temporárias já vencidas (Explorar é dos outros).
  const { data: rows, error: rowsError } = await supabase
    .from("post_hashtags")
    .select("hashtag_id, posts!inner(author_id, expires_at)")
    .neq("posts.author_id", meId)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`, { referencedTable: "posts" })
    .limit(1000);
  throwIfError(rowsError);
  const counts = new Map<string, number>();
  for (const row of (rows ?? []) as Array<{ hashtag_id: string }>) {
    counts.set(row.hashtag_id, (counts.get(row.hashtag_id) ?? 0) + 1);
  }
  if (!counts.size) return [];
  const topIds = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
  const { data: tags, error: tagsError } = await supabase.from("hashtags").select("id,name").in("id", topIds);
  throwIfError(tagsError);
  return ((tags ?? []) as Array<{ id: string; name: string }>)
    .map((tag) => ({ name: tag.name, count: counts.get(tag.id) ?? 0 }))
    .sort((a, b) => b.count - a.count);
}

/**
 * Busca de hashtag pelo termo, direto no banco (não só entre as mais
 * usadas): nome sem acento/caixa, contagem só de publicação dos outros
 * e ainda visível. Termo vazio devolve lista vazia.
 */
export async function searchHashtags(
  meId: string,
  term: string,
  limit = 20,
): Promise<Array<{ name: string; count: number }>> {
  const clean = term.trim().replace(/^#/, "").toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (!clean) return [];
  const supabase = getSupabase();
  const { data: tags, error } = await supabase
    .from("hashtags")
    .select("id,name")
    .ilike("name", `%${escapeIlike(clean)}%`)
    .limit(limit);
  throwIfError(error);
  const rows = (tags ?? []) as Array<{ id: string; name: string }>;
  if (!rows.length) return [];
  const { data: links, error: linksError } = await supabase
    .from("post_hashtags")
    .select("hashtag_id, posts!inner(author_id, expires_at)")
    .in("hashtag_id", rows.map((row) => row.id))
    .neq("posts.author_id", meId)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`, { referencedTable: "posts" })
    .limit(1000);
  throwIfError(linksError);
  const counts = new Map<string, number>();
  for (const row of (links ?? []) as Array<{ hashtag_id: string }>) {
    counts.set(row.hashtag_id, (counts.get(row.hashtag_id) ?? 0) + 1);
  }
  return rows
    .map((row) => ({ name: row.name, count: counts.get(row.id) ?? 0 }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "pt-BR"));
}

/** Metas reais cadastradas nos perfis (sem inventar categoria):
 * nome como a pessoa escreveu + quantas pessoas têm aquela meta. */
export async function loadGoalChips(meId: string): Promise<Array<{ goal: string; count: number }>> {
  const { data, error } = await getSupabase()
    .from("profiles")
    .select("fitness_goal")
    .neq("id", meId)
    .not("fitness_goal", "is", null)
    .limit(500);
  throwIfError(error);
  const counts = new Map<string, { goal: string; count: number }>();
  for (const row of (data ?? []) as Array<{ fitness_goal: string | null }>) {
    const goal = (row.fitness_goal ?? "").trim();
    if (!goal) continue;
    const key = normalizeGoal(goal);
    const current = counts.get(key);
    if (current) current.count += 1;
    else counts.set(key, { goal, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.goal.localeCompare(b.goal, "pt-BR"));
}

/** Seguidores/seguindo de um perfil (só aceitos). Quem chama decide se
 * pode ver a lista (perfil privado só para o dono e seguidores); a RLS
 * de follows/profiles continua como segunda barreira. */
export async function loadFollowList(
  profileId: string,
  kind: "followers" | "following",
  meId: string,
  offset = 0,
  limit = 100,
  search = "",
): Promise<Page<Profile>> {
  const supabase = getSupabase();
  const column = kind === "followers" ? "following_id" : "follower_id";
  const otherColumn = kind === "followers" ? "follower_id" : "following_id";
  // Busca no servidor (não só na página já carregada): primeiro os
  // perfis que combinam com o nome/@, depois quem deles está na lista.
  const term = search.trim().toLowerCase().replace(/^@/, "").replace(/[%_,()]/g, "");
  let searchIds: string[] | null = null;
  if (term) {
    const { data: matches, error: matchError } = await supabase
      .from("profiles")
      .select("id")
      .or(`username.ilike.%${term}%,display_name.ilike.%${term}%`)
      .limit(500);
    throwIfError(matchError);
    searchIds = ((matches ?? []) as Array<{ id: string }>).map((row) => row.id);
    if (!searchIds.length) return { items: [], hasMore: false, nextCursor: null };
  }
  let query = supabase
    .from("follows")
    .select(otherColumn)
    .eq(column, profileId)
    .eq("status", "accepted");
  if (searchIds) query = query.in(otherColumn, searchIds);
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .range(offset, offset + limit);
  throwIfError(error);
  const allIds = ((data ?? []) as Array<Record<string, string>>).map((row) => row[otherColumn]);
  const hasMore = allIds.length > limit;
  const ids = allIds.slice(0, limit);
  const profiles = await getProfiles(ids);
  const ordered = ids.map((id) => profiles.get(id)).filter((profile): profile is Profile => Boolean(profile));
  if (!ordered.length) return { items: [], hasMore, nextCursor: hasMore ? String(offset + limit) : null };
  const { data: myFollows } = await supabase
    .from("follows")
    .select("following_id,status")
    .eq("follower_id", meId)
    .in("following_id", ordered.map((profile) => profile.id));
  const statusById = new Map(
    ((myFollows ?? []) as Array<{ following_id: string; status: string }>).map((row) => [row.following_id, row.status]),
  );
  return {
    items: ordered.map((profile) => ({
      ...profile,
      follow_status: (statusById.get(profile.id) as Profile["follow_status"]) ?? null,
    })),
    hasMore,
    nextCursor: hasMore ? String(offset + limit) : null,
  };
}

/** Quem viu o story — só o autor enxerga (policy de story_views). */
export async function loadStoryViewers(
  storyId: string,
  offset = 0,
  limit = 100,
): Promise<Page<{ profile: Profile; viewedAt: string }> & { total: number }> {
  const { data, error, count } = await getSupabase()
    .from("story_views")
    .select("viewer_id,viewed_at", { count: "exact" })
    .eq("story_id", storyId)
    .order("viewed_at", { ascending: false })
    .range(offset, offset + limit);
  throwIfError(error);
  const allRows = (data ?? []) as Array<{ viewer_id: string; viewed_at: string }>;
  const hasMore = allRows.length > limit;
  const rows = allRows.slice(0, limit);
  const profiles = await getProfiles(rows.map((row) => row.viewer_id));
  return {
    items: rows
      .map((row) => ({ profile: profiles.get(row.viewer_id), viewedAt: row.viewed_at }))
      .filter((entry): entry is { profile: Profile; viewedAt: string } => Boolean(entry.profile)),
    hasMore,
    nextCursor: hasMore ? String(offset + limit) : null,
    total: count ?? rows.length,
  };
}

export async function loadStories(meId: string): Promise<Story[]> {
  const supabase = getSupabase();
  const now = new Date().toISOString();
  // O próprio story vem em consulta separada: com muita gente postando,
  // ele nunca pode ficar fora do limite e sumir da barra.
  const [othersResult, ownResult] = await Promise.all([
    supabase
      .from("stories")
      .select("*")
      .neq("author_id", meId)
      .gt("expires_at", now)
      .order("created_at", { ascending: false })
      .limit(80),
    supabase
      .from("stories")
      .select("*")
      .eq("author_id", meId)
      .gt("expires_at", now)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);
  throwIfError(othersResult.error);
  throwIfError(ownResult.error);
  const byId = new Map<string, Story>();
  for (const story of [...((ownResult.data ?? []) as Story[]), ...((othersResult.data ?? []) as Story[])]) {
    if (!byId.has(story.id)) byId.set(story.id, story);
  }
  const stories = [...byId.values()];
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

export async function loadNotifications(
  meId: string,
  cursor: string | null = null,
  limit = 40,
): Promise<Page<NotificationRow>> {
  const supabase = getSupabase();
  // Economia de espaço: notificação lida há mais de 30 minutos some de
  // verdade do banco. A RPC apaga só as do próprio usuário; se ela ainda
  // não existir no banco (SQL não aplicado), a tela carrega do mesmo jeito.
  try {
    await supabase.rpc("cleanup_my_read_notifications");
  } catch {
    // Limpeza é manutenção: nunca pode travar a tela de notificações.
  }
  const cursors = decodeCursors(cursor);
  let query = supabase
    .from("notifications")
    .select("*")
    .eq("recipient_id", meId)
    // Mensagem não é item da aba de notificações: avisa por push, som e
    // contador de mensagens. A lista é curtida/comentário/seguidor/Admin.
    .neq("type", "message")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);
  if (cursors.notifications) query = query.or(cursorFilter(cursors.notifications));
  const { data, error } = await query;
  throwIfError(error);
  const allRows = (data ?? []) as NotificationRow[];
  const hasMore = allRows.length > limit;
  const pageRows = allRows.slice(0, limit);
  // Cinto e suspensório: mesmo se a limpeza ainda não rodou, lida antiga
  // não volta a aparecer num carregamento novo. Na sessão atual, quem
  // acabou de ler continua vendo até sair da tela.
  const cutoff = Date.now() - 30 * 60 * 1000;
  const rows = pageRows.filter(
    (row) => !row.read_at || new Date(row.read_at).getTime() >= cutoff,
  );
  const actors = await getProfiles(rows.map((r) => r.actor_id ?? ""));
  const last = pageRows[pageRows.length - 1];
  return {
    items: rows.map((row) => ({ ...row, actor: row.actor_id ? actors.get(row.actor_id) : undefined })),
    hasMore,
    nextCursor: hasMore && last
      ? encodeCursors({ notifications: { created_at: last.created_at, id: last.id } })
      : null,
  };
}

interface ConversationSummaryRow {
  conversation_id: string;
  last_message_id: string | null;
  last_message_sender_id: string | null;
  last_message_body: string | null;
  last_message_media_type: MessageRow["media_type"];
  last_message_created_at: string | null;
  last_message_deleted_at: string | null;
  last_message_forwarded: boolean;
  unread_count: number;
}

export async function loadConversations(meId: string, keepConversationId?: string): Promise<Conversation[]> {
  const supabase = getSupabase();
  const { data: memberships, error } = await supabase
    .from("conversation_participants")
    .select("conversation_id,last_read_at,cleared_at")
    .eq("user_id", meId);
  throwIfError(error);
  const membershipRows = (memberships ?? []) as Array<{ conversation_id: string; last_read_at: string | null; cleared_at: string | null }>;
  const ids = membershipRows.map((row) => row.conversation_id);
  if (!ids.length) return [];
  const myReadAt = new Map(membershipRows.map((row) => [row.conversation_id, row.last_read_at]));

  // Última mensagem e não lidas calculadas no banco, conversa a conversa:
  // nenhum teto global esconde a prévia de conversa antiga.
  const summariesPromise = supabase.rpc("conversation_summaries").then(
    (result) => (result.error || !result.data
      ? null
      : new Map((result.data as ConversationSummaryRow[]).map((row) => [row.conversation_id, row]))),
    () => null,
  );

  const [{ data: conversations, error: convError }, { data: participants }, summaries] = await Promise.all([
    supabase.from("conversations").select("*").in("id", ids).order("updated_at", { ascending: false }),
    supabase.from("conversation_participants").select("conversation_id,user_id,last_read_at,role").in("conversation_id", ids),
    summariesPromise,
  ]);
  throwIfError(convError);
  const participantRows = (participants ?? []) as Array<{ conversation_id: string; user_id: string; last_read_at: string | null; role?: string }>;
  const profileMap = await getProfiles(participantRows.map((participant) => participant.user_id));

  // Banco ainda sem a função nova: busca a última de cada conversa.
  let fallbackLast = new Map<string, MessageRow>();
  let fallbackUnread = new Map<string, number>();
  if (!summaries) {
    const [lastMessages, unreadCounts] = await Promise.all([
      Promise.all(ids.map(async (conversationId) => {
        const { data } = await supabase
          .from("messages")
          .select("*")
          .eq("conversation_id", conversationId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle();
        return [conversationId, (data as MessageRow | null) ?? null] as const;
      })),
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
    fallbackLast = new Map(lastMessages.filter((entry): entry is readonly [string, MessageRow] => Boolean(entry[1])));
    fallbackUnread = new Map(unreadCounts);
  }

  return ((conversations ?? []) as Conversation[])
    .map((conversation) => {
      const summary = summaries?.get(conversation.id);
      const lastMessage: MessageRow | null = summary
        ? summary.last_message_id && summary.last_message_created_at && summary.last_message_sender_id
          ? {
              id: summary.last_message_id,
              conversation_id: conversation.id,
              sender_id: summary.last_message_sender_id,
              body: summary.last_message_body,
              media_path: null,
              media_type: summary.last_message_media_type,
              created_at: summary.last_message_created_at,
              deleted_at: summary.last_message_deleted_at,
              forwarded: summary.last_message_forwarded,
            }
          : null
        : fallbackLast.get(conversation.id) ?? null;
      return {
        ...conversation,
        participants: participantRows
          .filter((participant) => participant.conversation_id === conversation.id)
          .map((participant) => profileMap.get(participant.user_id))
          .filter((profile): profile is Profile => Boolean(profile)),
        participant_roles: Object.fromEntries(
          participantRows
            .filter((participant) => participant.conversation_id === conversation.id)
            .map((participant) => [participant.user_id, participant.role ?? "member"]),
        ),
        participant_reads: Object.fromEntries(
          participantRows
            .filter((participant) => participant.conversation_id === conversation.id)
            .map((participant) => [participant.user_id, participant.last_read_at]),
        ),
        unread_count: summary ? Number(summary.unread_count) : fallbackUnread.get(conversation.id) ?? 0,
        last_message: lastMessage,
        cleared_at: membershipRows.find((row) => row.conversation_id === conversation.id)?.cleared_at ?? null,
      };
    })
    // Conversa apagada pra mim some da lista, mas a que a pessoa acabou
    // de abrir de propósito (escolheu a pessoa de novo) fica: sem isso
    // ela abria travada em "Selecione uma conversa".
    .filter((conversation) => !conversation.cleared_at || Boolean(conversation.last_message) || conversation.id === keepConversationId)
    .sort((a, b) => {
      const aTime = new Date(a.last_message?.created_at ?? a.updated_at).getTime();
      const bTime = new Date(b.last_message?.created_at ?? b.updated_at).getTime();
      return bTime - aTime;
    });
}

/** Total de mensagens não lidas para o badge fora da tela de mensagens. */
export async function loadUnreadMessagesCount(meId: string): Promise<number> {
  const supabase = getSupabase();
  const { data, error } = await supabase.rpc("unread_messages_count");
  if (!error && typeof data === "number") return data;
  if (!error && data !== null && data !== undefined) return Number(data) || 0;
  // Banco ainda sem a função nova: soma pelas conversas.
  const conversations = await loadConversations(meId);
  return conversations.reduce((sum, conversation) => sum + (conversation.unread_count ?? 0), 0);
}

/**
 * Mensagens da conversa paginadas das mais recentes para as antigas.
 * Sem cursor: as últimas `limit`. Com cursor: as anteriores a ele
 * (rolar para cima carrega o passado, sem teto que esconda o começo).
 */
export async function loadMessagesPage(
  conversationId: string,
  cursor: string | null = null,
  limit = 50,
): Promise<Page<MessageRow>> {
  const cursors = decodeCursors(cursor);
  let query = getSupabase()
    .from("messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);
  if (cursors.messages) query = query.or(cursorFilter(cursors.messages));
  const { data, error } = await query;
  throwIfError(error);
  const allRows = (data ?? []) as MessageRow[];
  const hasMore = allRows.length > limit;
  const rows = allRows.slice(0, limit).reverse();
  const replyIds = [...new Set(rows.map((r) => r.reply_to_id).filter((id): id is string => Boolean(id)))];
  const knownIds = new Set(rows.map((r) => r.id));
  const missingReplyIds = replyIds.filter((id) => !knownIds.has(id));
  let replyRows: MessageRow[] = [];
  if (missingReplyIds.length) {
    const { data: replyData } = await getSupabase()
      .from("messages")
      .select("*")
      .in("id", missingReplyIds)
      .eq("conversation_id", conversationId);
    replyRows = (replyData ?? []) as MessageRow[];
  }
  const [senders, urls] = await Promise.all([
    getProfiles([...rows.map((r) => r.sender_id), ...replyRows.map((r) => r.sender_id)]),
    signedUrls("message-media", rows.map((r) => r.media_path)),
  ]);
  const byId = new Map<string, MessageRow>();
  for (const row of [...replyRows, ...rows]) {
    byId.set(row.id, { ...row, sender: senders.get(row.sender_id) });
  }
  const oldest = rows[0];
  return {
    items: rows.map((row) => ({
      ...row,
      sender: senders.get(row.sender_id),
      media_url: row.media_path ? urls.get(row.media_path) ?? null : null,
      reply_to: row.reply_to_id ? byId.get(row.reply_to_id) ?? null : null,
    })),
    hasMore,
    nextCursor: hasMore && oldest
      ? encodeCursors({ messages: { created_at: oldest.created_at, id: oldest.id } })
      : null,
  };
}

export async function loadMessages(conversationId: string): Promise<MessageRow[]> {
  return (await loadMessagesPage(conversationId)).items;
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
  const urls = await signedUrls(
    "program-media",
    rows.map((r) => r.cover_path).filter((path) => path && !path.startsWith("examples/")),
  );
  return rows.map((row) => ({
    ...row,
    cover_url: row.cover_path?.startsWith("examples/")
      ? `/${row.cover_path}`
      : row.cover_path ? urls.get(row.cover_path) ?? null : null,
    enrolled: enrolled.has(row.id),
  }));
}

export async function loadProducts(): Promise<Product[]> {
  const supabase = getSupabase();
  const [{ data, error }, { data: categories }, { data: images }, { data: variants }, availability, salesCounts] = await Promise.all([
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
    // Vendas confirmadas de verdade (para "mais vendidos"); sem a
    // RPC, nenhum número é inventado e a ordenação some da tela.
    supabase.rpc("product_sales_counts").then(
      (result) => (result.error ? [] : (result.data ?? [])),
      () => [],
    ) as Promise<Array<{ product_id: string; sold_quantity: number }>>,
  ]);
  throwIfError(error);
  const rows = (data ?? []) as Product[];
  const urls = await signedUrls(
    "product-media",
    (images ?? [])
      .map((i: { storage_path: string }) => i.storage_path)
      .filter((path: string) => !path.startsWith("examples/")),
  );
  const availableFor = (productId: string, variantId: string | null, fallback: number) =>
    availability.find((row) => row.product_id === productId && row.variant_id === variantId)
      ?.available_quantity ?? fallback;
  return rows.map((product) => ({
    ...product,
    available_quantity: availableFor(product.id, null, product.stock_quantity),
    sold_quantity: salesCounts.find((row) => row.product_id === product.id)?.sold_quantity ?? 0,
    category: (categories ?? []).find((c: { id: string }) => c.id === product.category_id) ?? null,
    images: (images ?? [])
      .filter((i: { product_id: string }) => i.product_id === product.id)
      .map((i: { id: string; storage_path: string; alt_text: string; position: number }) => ({
        ...i,
        url: i.storage_path.startsWith("examples/")
          ? `/${i.storage_path}`
          : urls.get(i.storage_path) ?? null,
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
