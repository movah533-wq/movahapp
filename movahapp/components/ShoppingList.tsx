"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { Empty, Loading, Modal } from "@/components/ui";
import { friendlyErrorMessage } from "@/lib/auth";
import {
  INGREDIENT_UNITS,
  MARKET_SECTIONS,
  addShoppingItem,
  aggregateIngredients,
  createShoppingList,
  deleteShoppingList,
  formatQuantity,
  loadMyShoppingLists,
  loadShoppingListItems,
  marketSectionLabel,
  removeShoppingItem,
  shoppingListText,
  updateShoppingItem,
  validateRecipeIngredients,
  type RecipeForList,
} from "@/lib/shoppingList";
import type {
  MarketSection,
  RecipeIngredient,
  ShoppingList as ShoppingListRow,
  ShoppingListItem,
} from "@/lib/types";

function errorMessage(err: unknown): string {
  console.error("[Movah]", err);
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

export type IngredientDraft = Pick<RecipeIngredient, "name" | "quantity" | "unit" | "section">;

/**
 * Editor de ingredientes da receita no Admin: uma linha por ingrediente
 * (item, quantidade, unidade e seção do mercado). É isso que alimenta
 * a lista de mercado da pessoa.
 */
export function IngredientEditor({
  value,
  onChange,
}: {
  value: IngredientDraft[];
  onChange: (next: IngredientDraft[]) => void;
}) {
  function update(index: number, patch: Partial<IngredientDraft>) {
    onChange(value.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }
  const validationError = validateRecipeIngredients(value);
  return (
    <div className="ingredient-editor">
      <strong>Ingredientes pra lista de mercado</strong>
      <p className="muted small" style={{ margin: 0 }}>
        Um por linha: o que comprar, quanto e em que parte do mercado fica.
        Prefira coisas que se acha em qualquer mercado. É com isso que a
        pessoa monta a lista e marca as compras no celular.
      </p>
      {value.map((row, index) => (
        <div className="ingredient-row" key={index}>
          <label className="ingredient-name">
            Item
            <input
              value={row.name}
              placeholder="Ex.: Peito de frango"
              onChange={(e) => update(index, { name: e.target.value })}
            />
          </label>
          <label className="ingredient-qty">
            Qtd.
            <input
              type="number"
              min={0}
              step="0.5"
              aria-invalid={row.quantity !== null && row.quantity <= 0}
              value={row.quantity ?? ""}
              placeholder="—"
              onChange={(e) => update(index, {
                quantity: e.target.value === "" ? null : Number(e.target.value),
              })}
            />
          </label>
          <label className="ingredient-unit">
            Unidade
            <input
              value={row.unit}
              placeholder="g, un…"
              list="movah-ingredient-units"
              onChange={(e) => update(index, { unit: e.target.value })}
            />
          </label>
          <label className="ingredient-section">
            Seção do mercado
            <select
              value={row.section}
              onChange={(e) => update(index, { section: e.target.value as MarketSection })}
            >
              {MARKET_SECTIONS.map((section) => (
                <option key={section.id} value={section.id}>{section.label}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn danger small ingredient-remove"
            aria-label={`Tirar ${row.name || "ingrediente"} da receita`}
            onClick={() => onChange(value.filter((_, i) => i !== index))}
          >
            <Icon name="trash" size={17} />
          </button>
        </div>
      ))}
      <datalist id="movah-ingredient-units">
        {INGREDIENT_UNITS.map((unit) => <option key={unit} value={unit} />)}
      </datalist>
      {validationError && (
        <p className="notice" role="alert" style={{ margin: 0 }}>{validationError}</p>
      )}
      <button
        type="button"
        className="btn secondary small"
        style={{ justifySelf: "start" }}
        onClick={() => onChange([...value, { name: "", quantity: null, unit: "", section: "outros" }])}
      >
        <Icon name="plus" size={17} />Adicionar ingrediente
      </button>
    </div>
  );
}

export interface ShoppingScope {
  id: string;
  label: string;
  recipes: RecipeForList[];
}

/**
 * Botão + tela da lista de mercado dentro do desafio/programa:
 * gerar a lista (dia, semana, módulo ou tudo), reabrir as salvas e
 * marcar as compras no mercado.
 */
export function ShoppingListLauncher({
  userId,
  sourceType,
  sourceId,
  sourceTitle,
  scopes,
  onNotice,
  onError,
}: {
  userId: string;
  sourceType: "challenge" | "program";
  sourceId: string;
  sourceTitle: string;
  scopes: ShoppingScope[];
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<ShoppingListRow[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [activeList, setActiveList] = useState<ShoppingListRow | null>(null);
  const [items, setItems] = useState<ShoppingListItem[]>([]);

  const usableScopes = useMemo(
    () => scopes.filter((scope) => aggregateIngredients(scope.recipes).length > 0),
    [scopes],
  );

  const loadSaved = useCallback(async (silent = false) => {
    setLoadingSaved(true);
    try {
      setSaved(await loadMyShoppingLists(userId, sourceType, sourceId));
    } catch (err) {
      if (!silent) onError(errorMessage(err));
    } finally {
      setLoadingSaved(false);
    }
  }, [onError, sourceId, sourceType, userId]);

  // Pré-carrega as salvas ao montar: mesmo se as receitas sumirem ou
  // não der para gerar lista nova, as listas já salvas continuam
  // acessíveis pelo botão.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadSaved(true);
  }, [loadSaved]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open && !activeList) void loadSaved();
  }, [activeList, loadSaved, open]);

  async function generate(scope: ShoppingScope) {
    setBusy(true);
    try {
      const list = await createShoppingList({
        userId,
        title: `Lista de mercado — ${sourceTitle}`,
        sourceType,
        sourceId,
        scopeLabel: scope.label,
        recipes: scope.recipes,
      });
      setActiveList(list);
      setItems(list.items ?? []);
      onNotice("Lista pronta! Abra no mercado e vá marcando o que pegar.");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function openSaved(list: ShoppingListRow) {
    setBusy(true);
    try {
      setItems(await loadShoppingListItems(list.id));
      setActiveList(list);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!usableScopes.length && !saved.length) return null;

  return (
    <>
      <button type="button" className="btn secondary" onClick={() => setOpen(true)}>
        <Icon name="list" size={19} />Lista de mercado das receitas
      </button>
      {open && (
        <Modal
          title={activeList ? "Minha lista de mercado" : "Lista de mercado"}
          wide
          onClose={() => { setOpen(false); setActiveList(null); }}
        >
          {activeList ? (
            <ShoppingListView
              list={activeList}
              items={items}
              setItems={setItems}
              onBack={() => setActiveList(null)}
              onNotice={onNotice}
              onError={onError}
            />
          ) : (
            <div className="list">
              <p className="muted" style={{ margin: 0 }}>
                Monte a lista com os ingredientes das receitas e abra no
                mercado: você marca o que já pegou, o que não achou e o
                que trocou por outra coisa. Fica salva aqui.
              </p>
              <strong>Gerar uma lista nova</strong>
              {usableScopes.length === 0 && (
                <p className="muted small" style={{ margin: 0 }}>
                  No momento não há receitas com ingredientes para gerar uma
                  lista nova aqui — mas suas listas salvas abaixo continuam
                  disponíveis.
                </p>
              )}
              <div className="shopping-scope-grid">
                {usableScopes.map((scope) => (
                  <button
                    key={scope.id}
                    type="button"
                    className="shopping-scope"
                    disabled={busy}
                    onClick={() => void generate(scope)}
                  >
                    <Icon name="cart" size={22} />
                    <span>{scope.label}</span>
                    <span className="muted small">
                      {aggregateIngredients(scope.recipes).length} itens
                    </span>
                  </button>
                ))}
              </div>
              <strong>Minhas listas salvas</strong>
              {loadingSaved ? <Loading inline /> : saved.length === 0 ? (
                <p className="muted small" style={{ margin: 0 }}>
                  {usableScopes.length
                    ? "Nenhuma lista ainda. Gere a primeira acima."
                    : "Nenhuma lista salva ainda."}
                </p>
              ) : (
                <div className="list">
                  {saved.map((list) => (
                    <div className="list-item" key={list.id}>
                      <span className="challenge-item-icon"><Icon name="list" size={20} /></span>
                      <div className="grow">
                        <strong>{list.scope_label || list.title}</strong>
                        <div className="muted small">
                          {new Date(list.updated_at).toLocaleDateString("pt-BR", {
                            day: "2-digit", month: "short",
                          })}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn secondary small"
                        disabled={busy}
                        onClick={() => void openSaved(list)}
                      >
                        Abrir
                      </button>
                      <button
                        type="button"
                        className="btn danger small"
                        aria-label="Apagar esta lista"
                        disabled={busy}
                        onClick={async () => {
                          if (!window.confirm("Apagar esta lista de mercado?")) return;
                          try {
                            await deleteShoppingList(list.id);
                            setSaved((rows) => rows.filter((row) => row.id !== list.id));
                            onNotice("Lista apagada.");
                          } catch (err) {
                            onError(errorMessage(err));
                          }
                        }}
                      >
                        <Icon name="trash" size={17} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

function ShoppingListView({
  list,
  items,
  setItems,
  onBack,
  onNotice,
  onError,
}: {
  list: ShoppingListRow;
  items: ShoppingListItem[];
  setItems: (items: ShoppingListItem[]) => void;
  onBack: () => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [newItem, setNewItem] = useState("");
  const [substitutingId, setSubstitutingId] = useState<string | null>(null);
  const [substituteDraft, setSubstituteDraft] = useState("");

  const resolved = items.filter((item) => item.status !== "pending").length;
  const bought = items.filter((item) => item.status === "bought" || item.status === "substituted").length;
  const progress = items.length ? Math.round((resolved / items.length) * 100) : 0;

  async function patchItem(item: ShoppingListItem, patch: Partial<ShoppingListItem>) {
    const previous = items;
    setItems(items.map((row) => (row.id === item.id ? { ...row, ...patch } : row)));
    try {
      await updateShoppingItem(item.id, patch);
    } catch (err) {
      setItems(previous);
      onError(errorMessage(err));
    }
  }

  function toggleBought(item: ShoppingListItem) {
    void patchItem(item, {
      status: item.status === "bought" ? "pending" : "bought",
      substitute_name: item.status === "bought" ? item.substitute_name : "",
    });
  }

  async function share() {
    const text = shoppingListText(list, items);
    try {
      if (navigator.share) {
        await navigator.share({ title: list.title, text });
      } else {
        await navigator.clipboard.writeText(text);
        onNotice("Lista copiada. Cole onde quiser mandar.");
      }
    } catch {
      // Pessoa fechou o compartilhamento: nada a fazer.
    }
  }

  function print() {
    const text = shoppingListText(list, items);
    const win = window.open("", "_blank");
    if (!win) {
      onError("O navegador bloqueou a janela de impressão. Use Compartilhar e copie a lista.");
      return;
    }
    const escaped = text
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    win.document.write(
      `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">` +
      `<title>${list.title.replace(/</g, "&lt;")}</title>` +
      `<style>body{font-family:system-ui,sans-serif;font-size:18px;line-height:1.7;padding:24px;color:#111}` +
      `pre{white-space:pre-wrap;font:inherit}</style></head>` +
      `<body><pre>${escaped}</pre><script>window.print()</script></body></html>`,
    );
    win.document.close();
  }

  if (!items.length) {
    return (
      <div className="list">
        <button type="button" className="btn secondary" onClick={onBack} style={{ justifySelf: "start" }}>
          <Icon name="back" size={19} />Voltar às listas
        </button>
        <Empty title="Lista vazia">
          <p>Esta lista não tem itens. Gere outra a partir das receitas.</p>
        </Empty>
      </div>
    );
  }

  return (
    <div className="list shopping-list-view">
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button type="button" className="btn secondary small" onClick={onBack}>
          <Icon name="back" size={18} />Minhas listas
        </button>
        <span className="grow" />
        <button type="button" className="btn secondary small" onClick={() => void share()}>
          <Icon name="share" size={18} />Compartilhar
        </button>
        <button type="button" className="btn secondary small" onClick={print}>
          <Icon name="printer" size={18} />Imprimir
        </button>
      </div>
      <div>
        <strong style={{ fontSize: "1.05rem" }}>{list.scope_label || list.title}</strong>
        <div className="challenge-progress" aria-label={`Progresso da compra: ${progress}%`}>
          <div className="challenge-progress-bar">
            <span style={{ width: `${progress}%` }} />
          </div>
          <strong>{bought} de {items.length} no carrinho</strong>
        </div>
        <p className="muted small" style={{ margin: "0.3rem 0 0" }}>
          Toque no item quando pegar. Não achou? Marque e anote a troca.
        </p>
      </div>

      {MARKET_SECTIONS.map((section) => {
        const sectionItems = items.filter((item) => item.section === section.id);
        if (!sectionItems.length) return null;
        return (
          <section key={section.id} className="shopping-section">
            <h3>{marketSectionLabel(section.id)}</h3>
            <div className="list">
              {sectionItems.map((item) => (
                <div key={item.id} className={`shopping-item status-${item.status}`}>
                  <button
                    type="button"
                    className="shopping-item-main"
                    aria-pressed={item.status === "bought"}
                    onClick={() => toggleBought(item)}
                  >
                    <span className={`shopping-check ${item.status === "bought" ? "checked" : ""}`}>
                      {item.status === "bought" && <Icon name="check" size={22} />}
                      {item.status === "not_found" && <Icon name="close" size={20} />}
                      {item.status === "substituted" && <Icon name="swap" size={20} />}
                    </span>
                    <span className="grow">
                      <span className="shopping-item-name">
                        {item.status === "substituted" && item.substitute_name
                          ? item.substitute_name
                          : item.name}
                      </span>
                      <span className="muted shopping-item-meta">
                        {formatQuantity(item.quantity, item.unit)}
                        {item.status === "not_found" && " · não achei"}
                        {item.status === "substituted" && item.substitute_name &&
                          ` · no lugar de ${item.name}`}
                      </span>
                    </span>
                  </button>
                  <span className="shopping-item-actions">
                    <button
                      type="button"
                      className={`btn secondary small ${item.status === "not_found" ? "shopping-action-on" : ""}`}
                      aria-pressed={item.status === "not_found"}
                      onClick={() => void patchItem(item, {
                        status: item.status === "not_found" ? "pending" : "not_found",
                      })}
                    >
                      Não achei
                    </button>
                    <button
                      type="button"
                      className="btn secondary small"
                      onClick={() => {
                        setSubstitutingId(substitutingId === item.id ? null : item.id);
                        setSubstituteDraft(item.substitute_name);
                      }}
                    >
                      <Icon name="swap" size={16} />Troquei
                    </button>
                    <button
                      type="button"
                      className="btn danger small"
                      aria-label={`Tirar ${item.name} da lista`}
                      onClick={async () => {
                        try {
                          await removeShoppingItem(item.id);
                          setItems(items.filter((row) => row.id !== item.id));
                        } catch (err) {
                          onError(errorMessage(err));
                        }
                      }}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </span>
                  {substitutingId === item.id && (
                    <form
                      className="shopping-substitute"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const name = substituteDraft.trim();
                        if (!name) return;
                        void patchItem(item, { status: "substituted", substitute_name: name });
                        setSubstitutingId(null);
                      }}
                    >
                      <label className="grow">
                        Pegou o quê no lugar de {item.name}?
                        <input
                          autoFocus
                          value={substituteDraft}
                          placeholder="Ex.: patinho moído"
                          onChange={(e) => setSubstituteDraft(e.target.value)}
                        />
                      </label>
                      <button type="submit" className="btn small">Salvar troca</button>
                    </form>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      })}

      <form
        className="shopping-add"
        onSubmit={async (event) => {
          event.preventDefault();
          const name = newItem.trim();
          if (!name) return;
          try {
            const created = await addShoppingItem(
              list.id, name, Math.max(-1, ...items.map((item) => item.position)) + 1,
            );
            setItems([...items, created]);
            setNewItem("");
          } catch (err) {
            onError(errorMessage(err));
          }
        }}
      >
        <label className="grow">
          Faltou alguma coisa? Adicione aqui
          <input
            value={newItem}
            placeholder="Ex.: papel-toalha"
            onChange={(e) => setNewItem(e.target.value)}
          />
        </label>
        <button type="submit" className="btn secondary">
          <Icon name="plus" size={18} />Adicionar
        </button>
      </form>
    </div>
  );
}
