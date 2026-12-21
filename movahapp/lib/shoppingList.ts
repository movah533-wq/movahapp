import { getSupabase } from "@/lib/supabase";
import type {
  MarketSection,
  RecipeIngredient,
  ShoppingItemStatus,
  ShoppingList,
  ShoppingListItem,
} from "@/lib/types";

export const MARKET_SECTIONS: Array<{ id: MarketSection; label: string }> = [
  { id: "hortifruti", label: "Hortifruti" },
  { id: "acougue", label: "Açougue e peixaria" },
  { id: "frios", label: "Frios e laticínios" },
  { id: "mercearia", label: "Mercearia" },
  { id: "padaria", label: "Padaria" },
  { id: "bebidas", label: "Bebidas" },
  { id: "outros", label: "Outros" },
];

export function marketSectionLabel(section: MarketSection): string {
  return MARKET_SECTIONS.find((row) => row.id === section)?.label ?? "Outros";
}

export const INGREDIENT_UNITS = [
  "un", "g", "kg", "ml", "l", "xícara", "xícaras", "colher", "colheres",
  "dentes", "maço", "lata", "pacote", "caixa", "a gosto",
];

/** Receita pronta pra virar lista: título + ingredientes estruturados. */
export interface RecipeForList {
  id: string;
  title: string;
  ingredients: Array<Pick<RecipeIngredient, "name" | "quantity" | "unit" | "section">>;
}

/** Sem acento e sem caixa, pra juntar "Tomate" com "tomate". */
function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeUnit(unit: string): string {
  const clean = normalizeName(unit);
  if (clean === "xicaras") return "xícara";
  if (clean === "colheres") return "colher";
  if (clean === "unidade" || clean === "unidades") return "un";
  return unit.trim();
}

/** "2 un", "500 g", "1,5 xícara", "a gosto". */
export function formatQuantity(quantity: number | null, unit: string): string {
  if (quantity === null || quantity === undefined) return unit || "";
  const value = Number.isInteger(quantity)
    ? String(quantity)
    : String(quantity).replace(".", ",");
  return unit ? `${value} ${unit}` : value;
}

export interface AggregatedIngredient {
  name: string;
  quantity: number | null;
  unit: string;
  section: MarketSection;
}

/**
 * Junta os ingredientes das receitas: repetido soma a quantidade
 * (mesmo nome e mesma unidade) e o resultado sai na ordem das
 * seções do mercado, pra pessoa andar uma vez só pelos corredores.
 */
export function aggregateIngredients(recipes: RecipeForList[]): AggregatedIngredient[] {
  const byKey = new Map<string, AggregatedIngredient>();
  for (const recipe of recipes) {
    for (const ingredient of recipe.ingredients) {
      const name = ingredient.name.trim();
      if (!name) continue;
      const unit = normalizeUnit(ingredient.unit ?? "");
      const key = `${normalizeName(name)}|${normalizeName(unit)}`;
      const existing = byKey.get(key);
      if (existing) {
        if (existing.quantity !== null && ingredient.quantity !== null) {
          existing.quantity = Math.round((existing.quantity + ingredient.quantity) * 100) / 100;
        } else if (existing.quantity === null) {
          existing.quantity = ingredient.quantity;
        }
      } else {
        byKey.set(key, {
          name,
          quantity: ingredient.quantity,
          unit,
          section: ingredient.section ?? "outros",
        });
      }
    }
  }
  const sectionOrder = new Map(MARKET_SECTIONS.map((row, index) => [row.id, index]));
  return [...byKey.values()].sort((a, b) => {
    const bySection = (sectionOrder.get(a.section) ?? 99) - (sectionOrder.get(b.section) ?? 99);
    return bySection !== 0 ? bySection : a.name.localeCompare(b.name, "pt-BR");
  });
}

/**
 * Receita antiga, só com texto livre: cada pedaço separado por linha
 * ou ponto e vírgula vira um item da lista, sem inventar quantidade.
 */
export function ingredientsFromFreeText(text: string): RecipeForList["ingredients"] {
  return text
    .split(/[\n;]+/)
    .map((part) => part.replace(/^[-•\s]+/, "").replace(/\.$/, "").trim())
    .filter((part) => part.length > 1)
    .map((name) => ({ name, quantity: null, unit: "", section: "outros" as MarketSection }));
}

/** Ingredientes estruturados de receitas de desafio e/ou de programa. */
export async function loadRecipeIngredients(options: {
  challengeItemIds?: string[];
  lessonIds?: string[];
}): Promise<RecipeIngredient[]> {
  const supabase = getSupabase();
  const queries = [];
  if (options.challengeItemIds?.length) {
    queries.push(
      supabase.from("recipe_ingredients").select("*")
        .in("challenge_item_id", options.challengeItemIds).order("position"),
    );
  }
  if (options.lessonIds?.length) {
    queries.push(
      supabase.from("recipe_ingredients").select("*")
        .in("lesson_id", options.lessonIds).order("position"),
    );
  }
  const results = await Promise.all(queries);
  const rows: RecipeIngredient[] = [];
  for (const result of results) {
    if (result.error) throw result.error;
    rows.push(...((result.data ?? []) as RecipeIngredient[]));
  }
  return rows;
}

/**
 * Valida os ingredientes ANTES de gravar qualquer coisa: quantidade
 * preenchida precisa ser maior que zero. Retorna o erro em linguagem
 * simples ou null se está tudo certo.
 */
export function validateRecipeIngredients(
  ingredients: Array<Pick<RecipeIngredient, "name" | "quantity" | "unit" | "section">>,
): string | null {
  const sections = new Set(MARKET_SECTIONS.map((row) => row.id));
  for (const row of ingredients) {
    const name = row.name.trim();
    if (!name) continue;
    if (name.length > 120) {
      return `O ingrediente "${name.slice(0, 40)}…" está com nome muito longo (máximo 120 letras).`;
    }
    if (
      row.quantity !== null
      && row.quantity !== undefined
      && (!Number.isFinite(row.quantity) || row.quantity <= 0)
    ) {
      return `A quantidade de "${name}" precisa ser maior que zero (ex.: 2, 0,5, 500). ` +
        "Se não quiser quantidade, deixe o campo vazio. Nada foi apagado.";
    }
    if ((row.unit ?? "").trim().length > 30) {
      return `A unidade de "${name}" está muito longa (máximo 30 letras, ex.: g, un, xícara).`;
    }
    if (!sections.has(row.section)) {
      return `Escolha a seção do mercado do ingrediente "${name}".`;
    }
  }
  return null;
}

/**
 * Salva os ingredientes de uma receita (Admin) sem risco de perder os
 * atuais: valida tudo primeiro, grava os novos e só então apaga os
 * antigos. Se gravar falhar, os antigos continuam lá; se apagar os
 * antigos falhar, os novos são removidos de volta (restaura).
 */
export async function saveRecipeIngredients(
  parent: { challengeItemId?: string; lessonId?: string },
  ingredients: Array<Pick<RecipeIngredient, "name" | "quantity" | "unit" | "section">>,
): Promise<void> {
  const validationError = validateRecipeIngredients(ingredients);
  if (validationError) throw new Error(validationError);
  const supabase = getSupabase();
  const clean = ingredients
    .map((row) => ({ ...row, name: row.name.trim() }))
    .filter((row) => row.name);
  const parentColumn = parent.challengeItemId ? "challenge_item_id" : "lesson_id";
  const parentId = parent.challengeItemId ?? parent.lessonId ?? "";
  const { data: existingRows, error: existingError } = await supabase
    .from("recipe_ingredients")
    .select("id")
    .eq(parentColumn, parentId);
  if (existingError) throw existingError;
  const existingIds = ((existingRows ?? []) as Array<{ id: string }>).map((row) => row.id);

  let insertedIds: string[] = [];
  if (clean.length) {
    const { data: inserted, error } = await supabase.from("recipe_ingredients").insert(
      clean.map((row, position) => ({
        challenge_item_id: parent.challengeItemId ?? null,
        lesson_id: parent.lessonId ?? null,
        name: row.name,
        quantity: row.quantity,
        unit: row.unit.trim(),
        section: row.section,
        position,
      })),
    ).select("id");
    if (error) throw error;
    insertedIds = ((inserted ?? []) as Array<{ id: string }>).map((row) => row.id);
  }

  if (existingIds.length) {
    const { error: deleteError } = await supabase
      .from("recipe_ingredients")
      .delete()
      .in("id", existingIds);
    if (deleteError) {
      // Restaura: tira os novos para não duplicar a receita.
      if (insertedIds.length) {
        await supabase.from("recipe_ingredients").delete().in("id", insertedIds);
      }
      throw deleteError;
    }
  }
}

/** Minhas listas salvas deste desafio/programa, mais recente primeiro. */
export async function loadMyShoppingLists(
  userId: string,
  sourceType: "challenge" | "program",
  sourceId: string,
): Promise<ShoppingList[]> {
  const { data, error } = await getSupabase()
    .from("shopping_lists")
    .select("*")
    .eq("user_id", userId)
    .eq("source_type", sourceType)
    .eq("source_id", sourceId)
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as ShoppingList[];
}

export async function loadShoppingListItems(listId: string): Promise<ShoppingListItem[]> {
  const { data, error } = await getSupabase()
    .from("shopping_list_items")
    .select("*")
    .eq("list_id", listId)
    .order("position");
  if (error) throw error;
  return (data ?? []) as ShoppingListItem[];
}

/** Cria a lista já com os itens somados e agrupados por seção. */
export async function createShoppingList(options: {
  userId: string;
  title: string;
  sourceType: "challenge" | "program";
  sourceId: string;
  scopeLabel: string;
  recipes: RecipeForList[];
}): Promise<ShoppingList> {
  const supabase = getSupabase();
  const aggregated = aggregateIngredients(options.recipes)
    .filter((item) => item.quantity === null || item.quantity > 0);
  if (!aggregated.length) {
    throw new Error("Essas receitas ainda não têm ingredientes para montar a lista.");
  }
  const { data, error } = await supabase
    .from("shopping_lists")
    .insert({
      user_id: options.userId,
      title: options.title,
      source_type: options.sourceType,
      source_id: options.sourceId,
      scope_label: options.scopeLabel,
    })
    .select("*")
    .single();
  if (error) throw error;
  const list = data as ShoppingList;
  const { error: itemsError } = await supabase.from("shopping_list_items").insert(
    aggregated.map((item, position) => ({
      list_id: list.id,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      section: item.section,
      position,
    })),
  );
  if (itemsError) {
    // Não deixa lista vazia salva: desfaz a lista e a pessoa tenta de
    // novo sem acumular listas vazias repetidas.
    await supabase.from("shopping_lists").delete().eq("id", list.id);
    throw new Error(
      "Não foi possível montar os itens da lista agora. Nenhuma lista vazia ficou salva — tente gerar de novo.",
    );
  }
  return { ...list, items: await loadShoppingListItems(list.id) };
}

export async function updateShoppingItem(
  itemId: string,
  patch: Partial<Pick<ShoppingListItem, "status" | "substitute_name" | "name" | "quantity" | "unit" | "section">>,
): Promise<void> {
  const { error } = await getSupabase()
    .from("shopping_list_items")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", itemId);
  if (error) throw error;
}

export async function addShoppingItem(
  listId: string,
  name: string,
  position: number,
): Promise<ShoppingListItem> {
  const { data, error } = await getSupabase()
    .from("shopping_list_items")
    .insert({ list_id: listId, name: name.trim(), section: "outros", position })
    .select("*")
    .single();
  if (error) throw error;
  return data as ShoppingListItem;
}

export async function removeShoppingItem(itemId: string): Promise<void> {
  const { error } = await getSupabase()
    .from("shopping_list_items").delete().eq("id", itemId);
  if (error) throw error;
}

export async function deleteShoppingList(listId: string): Promise<void> {
  const { error } = await getSupabase()
    .from("shopping_lists").delete().eq("id", listId);
  if (error) throw error;
}

const STATUS_MARK: Record<ShoppingItemStatus, string> = {
  pending: "☐",
  bought: "☑",
  not_found: "✗ não achei —",
  substituted: "⇄ troquei por",
};

/** Texto da lista pra compartilhar (WhatsApp etc.) ou imprimir. */
export function shoppingListText(list: ShoppingList, items: ShoppingListItem[]): string {
  const lines: string[] = [`🛒 ${list.title}`];
  if (list.scope_label) lines.push(list.scope_label);
  for (const section of MARKET_SECTIONS) {
    const sectionItems = items.filter((item) => item.section === section.id);
    if (!sectionItems.length) continue;
    lines.push("", section.label.toUpperCase());
    for (const item of sectionItems) {
      const quantity = formatQuantity(item.quantity, item.unit);
      const base = quantity ? `${item.name} — ${quantity}` : item.name;
      if (item.status === "substituted" && item.substitute_name) {
        lines.push(`${STATUS_MARK.substituted} ${item.substitute_name} (no lugar de ${base})`);
      } else if (item.status === "not_found") {
        lines.push(`${STATUS_MARK.not_found} ${base}`);
      } else {
        lines.push(`${STATUS_MARK[item.status]} ${base}`);
      }
    }
  }
  return lines.join("\n");
}
