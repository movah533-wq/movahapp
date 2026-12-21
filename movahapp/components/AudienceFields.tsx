"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import type { AudienceGender, SalesSourceType } from "@/lib/types";

/**
 * Bloco "Público" dos cadastros do Admin (produto, programa,
 * desafio e anúncio): para quem a oferta é destinada e, se
 * quiser, um item atrelado a ela. Quem clicou no item atrelado
 * vê esta oferta na frente nas próximas vezes.
 */
export interface AudienceFormValue {
  audience_gender: AudienceGender;
  audience_age_min: string;
  audience_age_max: string;
  /** "challenge:<id>" | "program:<id>" | "product:<id>" | "" */
  related: string;
}

export const EMPTY_AUDIENCE: AudienceFormValue = {
  audience_gender: "all",
  audience_age_min: "",
  audience_age_max: "",
  related: "",
};

interface AudienceRow {
  audience_gender?: AudienceGender | null;
  audience_age_min?: number | null;
  audience_age_max?: number | null;
  related_type?: SalesSourceType | null;
  related_id?: string | null;
}

export function audienceFromRow(row: AudienceRow | null | undefined): AudienceFormValue {
  if (!row) return { ...EMPTY_AUDIENCE };
  return {
    audience_gender: row.audience_gender ?? "all",
    audience_age_min: row.audience_age_min ? String(row.audience_age_min) : "",
    audience_age_max: row.audience_age_max ? String(row.audience_age_max) : "",
    related: row.related_type && row.related_id
      ? `${row.related_type}:${row.related_id}`
      : "",
  };
}

/**
 * Erro em linguagem simples, ou null se está tudo certo. Com
 * `relatedOptions` (já carregadas), o item atrelado precisa estar
 * entre os publicados/ativos e não-exemplo oferecidos na tela.
 */
export function validateAudience(
  value: AudienceFormValue,
  relatedOptions?: RelatedOption[] | null,
): string | null {
  if (
    value.related
    && relatedOptions
    && !relatedOptions.some((option) => `${option.type}:${option.id}` === value.related)
  ) {
    return "O item atrelado não está mais publicado/à venda (ou é um exemplo). " +
      "Escolha outro item atrelado ou deixe sem atrelar.";
  }
  const min = value.audience_age_min.trim() ? Number(value.audience_age_min) : null;
  const max = value.audience_age_max.trim() ? Number(value.audience_age_max) : null;
  if (min !== null && (!Number.isInteger(min) || min < 18 || min > 120)) {
    return "A idade mínima do público vai de 18 a 120 anos (ou deixe em branco).";
  }
  if (max !== null && (!Number.isInteger(max) || max < 18 || max > 120)) {
    return "A idade máxima do público vai de 18 a 120 anos (ou deixe em branco).";
  }
  if (min !== null && max !== null && min > max) {
    return "A idade mínima do público está maior que a máxima. Confira a faixa.";
  }
  return null;
}

export function audiencePayload(value: AudienceFormValue) {
  const [relatedType, relatedId] = value.related.split(":");
  return {
    audience_gender: value.audience_gender,
    audience_age_min: value.audience_age_min.trim()
      ? Number(value.audience_age_min)
      : null,
    audience_age_max: value.audience_age_max.trim()
      ? Number(value.audience_age_max)
      : null,
    related_type: (relatedType || null) as SalesSourceType | null,
    related_id: relatedId || null,
  };
}

/** Resumo curto do público, para as listas do Admin. */
export function audienceLabel(row: AudienceRow | null | undefined): string {
  if (!row) return "Todo mundo";
  const who = row.audience_gender === "male"
    ? "Homens"
    : row.audience_gender === "female"
      ? "Mulheres"
      : "Todo mundo";
  const min = row.audience_age_min ?? null;
  const max = row.audience_age_max ?? null;
  if (min !== null && max !== null) return `${who} · ${min} a ${max} anos`;
  if (min !== null) return `${who} · a partir de ${min} anos`;
  if (max !== null) return `${who} · até ${max} anos`;
  return who;
}

export interface RelatedOption {
  type: SalesSourceType;
  id: string;
  title: string;
}

/**
 * Itens para atrelar: só publicado (desafio/programa) ou à venda
 * (produto), nunca exemplo — atrelar a rascunho/arquivado/exemplo
 * apontaria a oferta para algo que a pessoa não consegue abrir.
 * `loaded` distingue "ainda carregando" de "nenhum item válido".
 */
export function useRelatedOptions(
  exclude?: { type: SalesSourceType; id: string } | null,
): { options: RelatedOption[]; loaded: boolean } {
  const [options, setOptions] = useState<RelatedOption[]>([]);
  const [loaded, setLoaded] = useState(false);
  const excludeKey = exclude ? `${exclude.type}:${exclude.id}` : "";
  useEffect(() => {
    let cancelled = false;
    const supabase = getSupabase();
    void Promise.all([
      supabase.from("challenges").select("id,title")
        .eq("status", "published").eq("is_example", false)
        .order("created_at", { ascending: false }),
      supabase.from("training_programs").select("id,title")
        .eq("status", "published").eq("is_example", false)
        .order("created_at", { ascending: false }),
      supabase.from("products").select("id,name")
        .eq("status", "active").eq("is_example", false)
        .order("created_at", { ascending: false }),
    ]).then(([challenges, programs, products]) => {
      if (cancelled) return;
      const rows: RelatedOption[] = [
        ...(((challenges.data ?? []) as Array<{ id: string; title: string }>).map(
          (row) => ({ type: "challenge" as const, id: row.id, title: `Desafio: ${row.title}` }),
        )),
        ...(((programs.data ?? []) as Array<{ id: string; title: string }>).map(
          (row) => ({ type: "program" as const, id: row.id, title: `Programa: ${row.title}` }),
        )),
        ...(((products.data ?? []) as Array<{ id: string; name: string }>).map(
          (row) => ({ type: "product" as const, id: row.id, title: `Produto: ${row.name}` }),
        )),
      ];
      setOptions(rows.filter((row) => `${row.type}:${row.id}` !== excludeKey));
      setLoaded(true);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [excludeKey]);
  return { options, loaded };
}

export function AudienceFields({
  value,
  onChange,
  relatedOptions,
  itemLabel,
}: {
  value: AudienceFormValue;
  onChange: (next: AudienceFormValue) => void;
  relatedOptions: RelatedOption[];
  /** Ex.: "este produto", "este desafio", "este anúncio". */
  itemLabel: string;
}) {
  return (
    <fieldset className="audience-fields">
      <legend>Público — para quem {itemLabel} aparece</legend>
      <div className="form-row">
        <label>Mostrar para
          <select
            value={value.audience_gender}
            onChange={(e) => onChange({
              ...value,
              audience_gender: e.target.value as AudienceGender,
            })}
          >
            <option value="all">Todo mundo</option>
            <option value="male">Homens</option>
            <option value="female">Mulheres</option>
          </select>
          <span className="muted small">
            Vale para anúncios e banners desta oferta. Quem não informou
            como se identifica só vê o que é para todo mundo.
          </span>
        </label>
        <label>Idade mínima (opcional)
          <input
            type="number" min={18} max={120} inputMode="numeric"
            value={value.audience_age_min}
            onChange={(e) => onChange({ ...value, audience_age_min: e.target.value })}
            placeholder="Ex.: 25"
          />
          <span className="muted small">Vazio = sem limite de idade.</span>
        </label>
        <label>Idade máxima (opcional)
          <input
            type="number" min={18} max={120} inputMode="numeric"
            value={value.audience_age_max}
            onChange={(e) => onChange({ ...value, audience_age_max: e.target.value })}
            placeholder="Ex.: 45"
          />
          <span className="muted small">A idade vem da data de nascimento do cadastro.</span>
        </label>
      </div>
      <label>Atrelar a outro item (opcional)
        <select
          value={value.related}
          onChange={(e) => onChange({ ...value, related: e.target.value })}
        >
          <option value="">Nenhum item atrelado</option>
          {value.related
            && !relatedOptions.some((option) => `${option.type}:${option.id}` === value.related) && (
            <option value={value.related}>
              Item atrelado atual (não está publicado/à venda — escolha outro)
            </option>
          )}
          {relatedOptions.map((option) => (
            <option
              key={`${option.type}:${option.id}`}
              value={`${option.type}:${option.id}`}
            >
              {option.title}
            </option>
          ))}
        </select>
        <span className="muted small">
          Ex.: atrele um produto ao desafio dele. Quem clicar no item
          atrelado passa a ver esta oferta na frente nos anúncios e banners.
        </span>
      </label>
    </fieldset>
  );
}
