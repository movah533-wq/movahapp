"use client";

import { FormEvent, useEffect, useState } from "react";
import MovahLogo from "@/components/MovahLogo";
import { Avatar, Loading } from "@/components/ui";
import { Icon } from "@/components/icons";
import MediaPicker from "@/components/MediaPicker";
import { hydrateProfiles, loadSuggestions } from "@/lib/data";
import { optimizeMediaForUpload } from "@/lib/mediaCompression";
import { getSupabase, safeFileName } from "@/lib/supabase";
import type { Profile } from "@/lib/types";

const GOALS = [
  "Ganhar massa muscular",
  "Perder peso",
  "Condicionamento físico",
  "Força",
  "Saúde e bem-estar",
  "Performance esportiva",
];

/**
 * Boas-vindas de primeiro acesso (depois do aceite legal): foto, meta
 * fitness, seguir pessoas sugeridas e convite ao primeiro registro de
 * evolução. Tudo pulável, nada trava: "Pular por agora" e "Concluir"
 * marcam onboarding_completed_at e a tela nunca repete. Quem já
 * completou o perfil (foto + meta) ou já tinha conta não vê.
 */
export default function Onboarding({
  me,
  onDone,
  onOpenEvolution,
}: {
  me: Profile;
  onDone: (profile: Profile) => void;
  onOpenEvolution: (profile: Profile) => void;
}) {
  const [step, setStep] = useState(0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [goal, setGoal] = useState(me.fitness_goal ?? "");
  const [suggestions, setSuggestions] = useState<Profile[]>([]);
  const [followed, setFollowed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void loadSuggestions(me.id, { goal: goal || me.fitness_goal, limit: 6 })
      .then((rows) => { if (!cancelled) setSuggestions(rows); })
      .catch(() => { if (!cancelled) setSuggestions([]); });
    return () => { cancelled = true; };
    // Sugestões carregam uma vez; a meta escolhida entra no passo seguinte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.id]);

  async function finish(openEvolution: boolean) {
    setBusy(true);
    setError("");
    const supabase = getSupabase();
    let profile = me;
    try {
      const updates: Record<string, unknown> = {};
      if (goal.trim()) updates.fitness_goal = goal.trim().slice(0, 120);
      if (photo) {
        const optimized = await optimizeMediaForUpload(photo, {});
        const path = `${me.id}/${safeFileName(optimized.file.name)}`;
        const { error: uploadError } = await supabase.storage
          .from("avatars")
          .upload(path, optimized.file, { contentType: optimized.file.type });
        if (uploadError) throw uploadError;
        updates.avatar_path = path;
        updates.avatar_external_url = null;
      }
      if (Object.keys(updates).length) {
        const { data, error: updateError } = await supabase
          .from("profiles")
          .update(updates)
          .eq("id", me.id)
          .select("*")
          .single();
        if (updateError) throw updateError;
        profile = (await hydrateProfiles([data as Profile]))[0];
      }
    } catch {
      // Foto/meta são opcionais: falhar aqui não prende ninguém no onboarding.
      setError("Não foi possível salvar foto/meta agora — você pode completar depois em Configurações.");
    }
    try {
      await supabase
        .from("user_settings")
        .upsert({ user_id: me.id, onboarding_completed_at: new Date().toISOString() });
    } catch {
      // Sem a coluna (janela de publicação), o perfil completo também
      // impede a tela de repetir.
    }
    setBusy(false);
    if (openEvolution) onOpenEvolution(profile);
    else onDone(profile);
  }

  async function toggleFollow(profile: Profile) {
    const supabase = getSupabase();
    const isFollowed = followed.has(profile.id);
    setFollowed((current) => {
      const next = new Set(current);
      if (isFollowed) next.delete(profile.id); else next.add(profile.id);
      return next;
    });
    try {
      const { error: followError } = isFollowed
        ? await supabase.from("follows").delete().eq("follower_id", me.id).eq("following_id", profile.id)
        : await supabase.from("follows").insert({
            follower_id: me.id,
            following_id: profile.id,
            status: profile.is_private ? "pending" : "accepted",
          });
      if (followError) throw followError;
    } catch {
      setFollowed((current) => {
        const next = new Set(current);
        if (isFollowed) next.add(profile.id); else next.delete(profile.id);
        return next;
      });
      setError("Não foi possível seguir agora. Você pode fazer isso depois em Explorar.");
    }
  }

  function nextStep(event: FormEvent) {
    event.preventDefault();
    setStep((value) => Math.min(value + 1, 3));
  }

  const steps = ["Sua foto", "Sua meta", "Pessoas para seguir", "Sua evolução"];

  return (
    <main className="auth-wrap">
      <section className="card auth-card onboarding-card">
        <MovahLogo className="brand-logo" />
        <h1>Bem-vindo à Movah, {me.display_name.split(/\s+/)[0]}!</h1>
        <p className="muted">
          Quatro passos rápidos para deixar seu perfil pronto. Pode pular
          qualquer um — nada aqui é obrigatório.
        </p>
        <ol className="onboarding-steps" aria-label="Progresso">
          {steps.map((label, index) => (
            <li key={label} className={index === step ? "active" : index < step ? "done" : ""} aria-current={index === step ? "step" : undefined}>
              {label}
            </li>
          ))}
        </ol>
        {error && <div className="error" role="alert">{error}</div>}

        <form className="form" onSubmit={nextStep}>
          {step === 0 && (
            <>
              <div className="row">
                <Avatar profile={me} size={72} />
                <p className="muted grow">
                  {me.avatar_url
                    ? "Já trouxemos sua foto do Google. Quer trocar por outra?"
                    : "Uma foto ajuda as pessoas a reconhecerem você."}
                </p>
              </div>
              <MediaPicker
                label="Foto de perfil (opcional)"
                files={photo ? [photo] : []}
                onChange={(files) => setPhoto(files[0] ?? null)}
                allowPhoto
                allowVideo={false}
                maxSizeMb={10}
                disabled={busy}
                onError={setError}
              />
            </>
          )}

          {step === 1 && (
            <>
              <p className="muted">Qual é sua meta fitness? Ela aparece no seu perfil e ajuda a sugerir pessoas com a mesma meta.</p>
              <div className="goal-chips" role="group" aria-label="Metas sugeridas">
                {GOALS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`goal-chip ${goal === option ? "active" : ""}`}
                    aria-pressed={goal === option}
                    onClick={() => setGoal(goal === option ? "" : option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
              <label>
                Ou escreva a sua
                <input value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={120} placeholder="Ex.: correr 10 km" />
              </label>
            </>
          )}

          {step === 2 && (
            <>
              <p className="muted">Siga algumas pessoas para seu feed já nascer movimentado.</p>
              {suggestions.length === 0 ? (
                <p className="muted">Sem sugestões agora — você encontra pessoas em Explorar a qualquer momento.</p>
              ) : (
                <div className="list">
                  {suggestions.map((profile) => (
                    <div className="list-item" key={profile.id}>
                      <Avatar profile={profile} />
                      <span className="grow">
                        <strong>@{profile.username}</strong>
                        <span className="muted small" style={{ display: "block" }}>
                          {profile.display_name}
                          {profile.suggestion_reason ? ` · ${profile.suggestion_reason}` : ""}
                        </span>
                      </span>
                      <button
                        type="button"
                        className={`btn small ${followed.has(profile.id) ? "secondary" : ""}`}
                        onClick={() => void toggleFollow(profile)}
                      >
                        {followed.has(profile.id) ? "Seguindo" : profile.is_private ? "Solicitar" : "Seguir"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <p className="muted">
                Registre seu primeiro ponto de evolução — foto, peso e medidas
                numa linha do tempo <strong>privada por padrão</strong>. Só você
                vê, até decidir compartilhar.
              </p>
              <button type="button" className="btn" disabled={busy} onClick={() => void finish(true)}>
                <Icon name="chart" size={19} />
                {busy ? "Salvando..." : "Registrar minha evolução"}
              </button>
            </>
          )}

          <div className="row" style={{ flexWrap: "wrap" }}>
            {step < 3 ? (
              <button className="btn" disabled={busy}>Continuar</button>
            ) : (
              <button type="button" className="btn secondary" disabled={busy} onClick={() => void finish(false)}>
                {busy ? "Salvando..." : "Concluir e entrar"}
              </button>
            )}
            {step > 0 && (
              <button type="button" className="btn secondary" disabled={busy} onClick={() => setStep(step - 1)}>
                Voltar
              </button>
            )}
            <button type="button" className="btn secondary" disabled={busy} onClick={() => void finish(false)}>
              Pular por agora
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

export function OnboardingLoading() {
  return (
    <main className="auth-wrap">
      <Loading text="Carregando sua conta..." />
    </main>
  );
}
