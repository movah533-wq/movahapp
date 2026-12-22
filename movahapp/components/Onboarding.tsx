"use client";

import { FormEvent, useState } from "react";
import MovahLogo from "@/components/MovahLogo";
import { Avatar, Loading } from "@/components/ui";
import { Icon } from "@/components/icons";
import MediaPicker from "@/components/MediaPicker";
import { hydrateProfiles } from "@/lib/data";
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
 * fitness e convite ao primeiro registro de evolução.
 * Tudo pulável, nada trava: "Pular por agora" e "Concluir"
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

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

  function nextStep(event: FormEvent) {
    event.preventDefault();
    setStep((value) => Math.min(value + 1, 2));
  }

  const steps = ["Sua foto", "Sua meta", "Sua evolução"];

  return (
    <main className="auth-wrap">
      <section className="card auth-card onboarding-card">
        <MovahLogo className="brand-logo" />
        <h1>Bem-vindo à Movah, {me.display_name.split(/\s+/)[0]}!</h1>
        <p className="muted">
          Três passos rápidos para deixar seu perfil pronto. Pode pular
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
                frameAspect={1}
                roundFrame
                frameTitle="Enquadre sua foto de perfil"
                frameConfirmLabel="Usar esta foto"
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
              <p className="muted">Qual é sua meta fitness? Ela aparece no seu perfil.</p>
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
            {step < 2 ? (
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
