"use client";

/**
 * Admin → Movah Game (só dono): cadastrar, editar, ativar/
 * desativar e apagar missões diárias — as prontas da Movah e
 * as suas. Moderador não entra aqui, igual ao comercial, e
 * prova privada de ninguém aparece no Admin.
 */

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { Empty, Loading, Modal } from "@/components/ui";
import { logAdminAction } from "@/lib/admin";
import { friendlyErrorMessage } from "@/lib/auth";
import { GAME_MISSION_ICONS, type GameMission } from "@/lib/game";
import { getSupabase } from "@/lib/supabase";
import type { Profile } from "@/lib/types";

function errorMessage(err: unknown): string {
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

const ICON_LABELS: Record<string, string> = {
  trophy: "Troféu", droplet: "Água", activity: "Movimento", dumbbell: "Treino",
  moon: "Sono", apple: "Fruta", timer: "Tempo", flame: "Energia",
  globe: "Ar livre", heart: "Cuidado", music: "Música", users: "Amigos",
  eyeOff: "Pausa", checkCircle: "Feito", crown: "Coroa", game: "Jogo",
};

interface MissionForm {
  title: string;
  description: string;
  points: string;
  icon: string;
  is_active: boolean;
}

const EMPTY_FORM: MissionForm = {
  title: "", description: "", points: "10", icon: "trophy", is_active: true,
};

export default function AdminGame({
  me,
  globalQuery,
  onNotice,
  onError,
}: {
  me: Profile;
  globalQuery: string;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [missions, setMissions] = useState<GameMission[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<GameMission | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<MissionForm>(EMPTY_FORM);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await getSupabase()
      .from("game_missions")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw error;
    setMissions((data ?? []) as GameMission[]);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    void load()
      .catch((err) => onError(errorMessage(err)))
      .finally(() => setLoading(false));
    // Atalho "+ Nova missão" abre direto no cadastro.
    if (new URLSearchParams(window.location.search).get("novo") === "1") {
      setForm(EMPTY_FORM);
      setCreating(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  function openCreate() {
    setForm(EMPTY_FORM);
    setFormError("");
    setCreating(true);
  }

  function openEdit(mission: GameMission) {
    setForm({
      title: mission.title,
      description: mission.description,
      points: String(mission.points),
      icon: mission.icon,
      is_active: mission.is_active,
    });
    setFormError("");
    setEditing(mission);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const title = form.title.trim();
    const points = Number(form.points);
    if (title.length < 3) {
      setFormError("Dê um título pra missão (pelo menos 3 letras).");
      return;
    }
    if (!Number.isInteger(points) || points < 1 || points > 1000) {
      setFormError("Pontos: um número inteiro entre 1 e 1000.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      const payload = {
        title,
        description: form.description.trim(),
        points,
        icon: form.icon,
        is_active: form.is_active,
        updated_at: new Date().toISOString(),
      };
      if (editing) {
        const { error } = await getSupabase()
          .from("game_missions").update(payload).eq("id", editing.id);
        if (error) throw error;
        await logAdminAction(me.id, "update_game_mission", "game_mission", editing.id, {
          title, points, is_active: form.is_active,
        });
        onNotice(`Missão “${title}” salva.`);
      } else {
        const nextOrder = missions.reduce((max, mission) => Math.max(max, mission.sort_order), 0) + 10;
        const { data, error } = await getSupabase()
          .from("game_missions")
          .insert({ ...payload, is_preset: false, sort_order: nextOrder, created_by: me.id })
          .select("id")
          .single();
        if (error) throw error;
        await logAdminAction(me.id, "create_game_mission", "game_mission", String(data.id), {
          title, points, is_active: form.is_active,
        });
        onNotice(form.is_active
          ? `Missão “${title}” criada e já valendo hoje no Movah Game.`
          : `Missão “${title}” criada como inativa. Ative quando quiser valer.`);
      }
      setEditing(null);
      setCreating(false);
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(mission: GameMission) {
    if (busy) return;
    setBusy(true);
    try {
      const next = !mission.is_active;
      const { error } = await getSupabase()
        .from("game_missions")
        .update({ is_active: next, updated_at: new Date().toISOString() })
        .eq("id", mission.id);
      if (error) throw error;
      await logAdminAction(me.id, "update_game_mission", "game_mission", mission.id, {
        title: mission.title, is_active: next,
      });
      onNotice(next
        ? `Missão “${mission.title}” ativa: já aparece no Movah Game.`
        : `Missão “${mission.title}” desativada: some do Movah Game, pontos já ganhos ficam.`);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(mission: GameMission) {
    if (busy) return;
    if (!window.confirm(
      `Apagar a missão “${mission.title}” de vez? Quem já fez continua com os pontos. Pra só tirar do ar, prefira desativar.`,
    )) return;
    setBusy(true);
    try {
      const { error } = await getSupabase()
        .from("game_missions").delete().eq("id", mission.id);
      if (error) throw error;
      await logAdminAction(me.id, "delete_game_mission", "game_mission", mission.id, {
        title: mission.title,
      });
      onNotice(`Missão “${mission.title}” apagada. Pontos já ganhos continuam.`);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const query = globalQuery.trim().toLowerCase();
  const visible = query
    ? missions.filter((mission) =>
        `${mission.title} ${mission.description}`.toLowerCase().includes(query))
    : missions;
  const activeCount = missions.filter((mission) => mission.is_active).length;

  if (loading) return <Loading text="Carregando as missões do Movah Game..." />;

  return (
    <section className="admin-game" aria-label="Missões do Movah Game">
      <div className="row" style={{ flexWrap: "wrap", gap: ".6rem" }}>
        <div className="grow">
          <h3 style={{ margin: 0 }}>Missões diárias</h3>
          <p className="muted small" style={{ margin: ".25rem 0 0" }}>
            {activeCount} {activeCount === 1 ? "missão ativa" : "missões ativas"} valendo hoje.
            As prontas da Movah você pode editar, desativar ou apagar — e cadastrar as suas.
            Prova privada de ninguém aparece aqui.
          </p>
        </div>
        <button type="button" className="btn" onClick={openCreate}>
          <Icon name="plus" size={18} /> Nova missão
        </button>
      </div>

      {visible.length === 0 ? (
        <Empty title={query ? "Nenhuma missão com essa busca" : "Nenhuma missão cadastrada"}>
          <p>{query ? "Tente outro termo." : "Cadastre a primeira missão do Movah Game."}</p>
          {!query && (
            <button type="button" className="btn" onClick={openCreate}>
              <Icon name="plus" size={18} /> Nova missão
            </button>
          )}
        </Empty>
      ) : (
        <ul className="admin-game-list">
          {visible.map((mission) => (
            <li key={mission.id} className={`card admin-game-item${mission.is_active ? "" : " inactive"}`}>
              <span className="game-mission-icon" aria-hidden="true">
                <Icon
                  name={(GAME_MISSION_ICONS as readonly string[]).includes(mission.icon)
                    ? (mission.icon as IconName)
                    : "trophy"}
                  size={22}
                />
              </span>
              <div className="grow">
                <strong>{mission.title}</strong>
                {mission.description && <p className="muted small" style={{ margin: ".15rem 0" }}>{mission.description}</p>}
                <p className="muted small" style={{ margin: 0 }}>
                  +{mission.points} pontos · {mission.is_preset ? "Pronta da Movah" : "Cadastrada por você"} ·{" "}
                  {mission.is_active ? "Ativa" : "Inativa"}
                </p>
              </div>
              <div className="admin-game-actions">
                <button type="button" className="btn secondary small" onClick={() => openEdit(mission)}>
                  <Icon name="edit" size={16} /> Editar
                </button>
                <button
                  type="button"
                  className="btn secondary small"
                  disabled={busy}
                  onClick={() => void toggleActive(mission)}
                >
                  {mission.is_active ? "Desativar" : "Ativar"}
                </button>
                <button
                  type="button"
                  className="btn secondary small"
                  disabled={busy}
                  onClick={() => void remove(mission)}
                  aria-label={`Apagar missão ${mission.title}`}
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {(creating || editing) && (
        <Modal
          title={editing ? "Editar missão" : "Nova missão"}
          onClose={() => { setCreating(false); setEditing(null); }}
        >
          <form className="form" onSubmit={save}>
            <label>
              Título da missão
              <input
                required
                maxLength={80}
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                placeholder="Ex.: Caminhar 20 minutos depois do almoço"
              />
            </label>
            <label>
              Descrição curta (opcional)
              <textarea
                rows={2}
                maxLength={200}
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                placeholder="Explique em linguagem simples, sem promessa de resultado."
              />
            </label>
            <div className="form-row">
              <label>
                Pontos
                <input
                  required
                  type="number"
                  min={1}
                  max={1000}
                  step={1}
                  value={form.points}
                  onChange={(event) => setForm({ ...form, points: event.target.value })}
                />
              </label>
              <label>
                Ícone
                <select
                  value={form.icon}
                  onChange={(event) => setForm({ ...form, icon: event.target.value })}
                >
                  {GAME_MISSION_ICONS.map((icon) => (
                    <option key={icon} value={icon}>{ICON_LABELS[icon] ?? icon}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="admin-game-active">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(event) => setForm({ ...form, is_active: event.target.checked })}
              />
              <span><strong>Ativa</strong> — aparece hoje no Movah Game pra todo mundo aceitar.</span>
            </label>
            {formError && <div className="error" role="alert">{formError}</div>}
            <div className="row" style={{ flexWrap: "wrap" }}>
              <button type="submit" className="btn" disabled={busy}>
                {busy ? "Salvando…" : editing ? "Salvar missão" : "Criar missão"}
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => { setCreating(false); setEditing(null); }}
              >
                Voltar
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
