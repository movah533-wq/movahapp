"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import VideoCoverPicker from "@/components/VideoCoverPicker";
import { Icon } from "@/components/icons";
import { Empty, Loading, Modal } from "@/components/ui";
import { logAdminAction } from "@/lib/admin";
import { friendlyErrorMessage } from "@/lib/auth";
import { loadChallengeContent, loadChallenges } from "@/lib/challenges";
import { optimizeMediaForUpload, withOptimizationNotice, type OptimizeResult } from "@/lib/mediaCompression";
import { formatMoney, getSupabase, safeFileName, slugify } from "@/lib/supabase";
import type { Challenge, ChallengeDay, ChallengeItem, ChallengeItemType, Profile } from "@/lib/types";

function errorMessage(err: unknown): string {
  console.error("[Movah]", err);
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

const STATUS_LABEL: Record<Challenge["status"], string> = {
  draft: "Rascunho",
  published: "Publicado",
  archived: "Arquivado",
};

export default function AdminChallenges({
  me,
  globalQuery,
  onNotice,
  onError,
}: {
  me: Profile;
  globalQuery: string;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Challenge | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [contentChallenge, setContentChallenge] = useState<Challenge | null>(null);
  const [form, setForm] = useState({
    title: "", subtitle: "", description: "", duration_days: "21",
    starts_on: "", ends_on: "", price: "0", max_participants: "", status: "draft",
  });

  const load = useCallback(async () => {
    try {
      setChallenges(await loadChallenges());
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  function startEdit(challenge?: Challenge) {
    setEditing(challenge ?? null);
    setCover(null);
    setForm(challenge ? {
      title: challenge.title,
      subtitle: challenge.subtitle ?? "",
      description: challenge.description,
      duration_days: String(challenge.duration_days),
      starts_on: challenge.starts_on ?? "",
      ends_on: challenge.ends_on ?? "",
      price: String(challenge.price_cents / 100),
      max_participants: challenge.max_participants ? String(challenge.max_participants) : "",
      status: challenge.status,
    } : {
      title: "", subtitle: "", description: "", duration_days: "21",
      starts_on: "", ends_on: "", price: "0", max_participants: "", status: "draft",
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const supabase = getSupabase();
    try {
      const payload = {
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || null,
        description: form.description,
        duration_days: Math.max(1, Number(form.duration_days) || 21),
        starts_on: form.starts_on || null,
        ends_on: form.ends_on || null,
        price_cents: Math.round(Number(form.price.replace(",", ".")) * 100),
        currency: "BRL",
        max_participants: form.max_participants ? Number(form.max_participants) : null,
        status: form.status as Challenge["status"],
        published_at: form.status === "published" ? new Date().toISOString() : editing?.published_at ?? null,
        updated_at: new Date().toISOString(),
      };
      let challengeId = editing?.id;
      if (editing) {
        const { error } = await supabase.from("challenges").update(payload).eq("id", editing.id);
        if (error) throw error;
      } else {
        const slug = `${slugify(form.title) || "desafio"}-${crypto.randomUUID().slice(0, 6)}`;
        const { data, error } = await supabase.from("challenges")
          .insert({ ...payload, slug, created_by: me.id })
          .select("*").single();
        if (error) throw error;
        challengeId = data.id;
      }
      const results: OptimizeResult[] = [];
      if (cover && challengeId) {
        const result = await optimizeMediaForUpload(cover);
        results.push(result);
        const path = `challenges/${challengeId}/cover/${safeFileName(result.file.name)}`;
        const { error: uploadError } = await supabase.storage
          .from("program-media").upload(path, result.file, { contentType: result.file.type });
        if (uploadError) throw uploadError;
        const { error } = await supabase.from("challenges")
          .update({ cover_path: path }).eq("id", challengeId);
        if (error) throw error;
      }
      if (challengeId) {
        await logAdminAction(me.id, editing ? "update_challenge" : "create_challenge", "challenge", challengeId, {
          title: payload.title, status: payload.status, price_cents: payload.price_cents,
        });
      }
      onNotice(withOptimizationNotice(
        editing
          ? "Desafio atualizado."
          : "Desafio criado. Agora monte os dias com videoaulas, receitas e tarefas, e publique quando estiver pronto.",
        results,
      ));
      startEdit(undefined);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(challenge: Challenge) {
    if (!window.confirm(
      `Excluir o desafio "${challenge.title}"?\n\nSe já tiver participante ou solicitação, a exclusão é bloqueada: arquive em vez disso (quem entrou mantém o acesso).`,
    )) return;
    try {
      const { error } = await getSupabase().from("challenges").delete().eq("id", challenge.id);
      if (error) throw error;
      await logAdminAction(me.id, "delete_challenge", "challenge", challenge.id, { title: challenge.title });
      onNotice("Desafio excluído.");
      await load();
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  const query = globalQuery.trim().toLowerCase();
  const visible = challenges.filter((challenge) =>
    !query || [challenge.title, challenge.subtitle, challenge.status]
      .some((value) => value?.toLowerCase().includes(query)),
  );

  return (
    <div className="list">
      <section className="card panel">
        <h2>{editing ? "Editar desafio" : "Novo desafio"}</h2>
        <p className="muted small">
          O desafio publicado aparece no carrossel logo abaixo dos stories no feed e na
          tela Desafios. Preço zero é grátis (entra direto); com preço, a entrada é pelo
          Pix no WhatsApp e libera depois que você confirmar em Pedidos e Pix.
        </p>
        <form className="form" onSubmit={save}>
          <label>Nome do desafio
            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Ex.: Desafio 21 dias — constância" />
          </label>
          <label>Chamada curta
            <input value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
              placeholder="Ex.: Treino e receita todo dia, junto com a turma" />
          </label>
          <label>Descrição
            <textarea rows={5} value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Conte como o desafio funciona, o que tem dentro e pra quem é. Sem promessa de resultado." />
          </label>
          <div className="form-row">
            <label>Duração (dias)
              <input type="number" min={1} max={365} value={form.duration_days}
                onChange={(e) => setForm({ ...form, duration_days: e.target.value })} />
            </label>
            <label>Preço via Pix (R$)
              <input type="number" min={0} step="0.01" value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })} />
            </label>
            <label>Vagas (vazio = sem limite)
              <input type="number" min={1} value={form.max_participants}
                onChange={(e) => setForm({ ...form, max_participants: e.target.value })} />
            </label>
          </div>
          <div className="form-row">
            <label>Começa em
              <input type="date" value={form.starts_on}
                onChange={(e) => setForm({ ...form, starts_on: e.target.value })} />
            </label>
            <label>Termina em
              <input type="date" value={form.ends_on}
                onChange={(e) => setForm({ ...form, ends_on: e.target.value })} />
            </label>
            <label>Status
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="draft">Rascunho (só você vê)</option>
                <option value="published">Publicado (aparece no feed)</option>
                <option value="archived">Arquivado (quem entrou mantém acesso)</option>
              </select>
            </label>
          </div>
          <label>Capa do desafio
            <input type="file" accept="image/*" onChange={(e) => setCover(e.target.files?.[0] ?? null)} />
          </label>
          <div className="row">
            <button className="btn" disabled={busy}>
              {busy ? "Salvando..." : editing ? "Salvar desafio" : "Criar desafio"}
            </button>
            {editing && (
              <button type="button" className="btn secondary" onClick={() => startEdit(undefined)}>
                Cancelar edição
              </button>
            )}
          </div>
        </form>
      </section>

      {loading ? <Loading inline /> : visible.length === 0 ? (
        <Empty title="Nenhum desafio ainda">
          <p>Crie o primeiro desafio no formulário acima.</p>
        </Empty>
      ) : (
        <section className="list">
          {visible.map((challenge) => (
            <article className="card list-item" key={challenge.id}>
              <div className="grow">
                <strong>{challenge.title}</strong>
                <div className="muted small">
                  {STATUS_LABEL[challenge.status]} · {challenge.duration_days} dias ·{" "}
                  {challenge.price_cents === 0 ? "Grátis" : formatMoney(challenge.price_cents, challenge.currency)}
                  {" · "}{challenge.participants_count ?? 0} participando
                  {" · "}{challenge.days_count ?? 0} dias montados
                </div>
              </div>
              <button className="btn secondary small" onClick={() => setContentChallenge(challenge)}>
                Dias e conteúdo
              </button>
              <button className="btn secondary small" onClick={() => startEdit(challenge)}>Editar</button>
              <button className="btn danger small" onClick={() => void remove(challenge)}>Excluir</button>
            </article>
          ))}
        </section>
      )}

      {contentChallenge && (
        <AdminChallengeContent
          me={me}
          challenge={contentChallenge}
          onClose={() => { setContentChallenge(null); void load(); }}
          onNotice={onNotice}
          onError={onError}
        />
      )}
    </div>
  );
}

function AdminChallengeContent({
  me,
  challenge,
  onClose,
  onNotice,
  onError,
}: {
  me: Profile;
  challenge: Challenge;
  onClose: () => void;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [days, setDays] = useState<ChallengeDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dayForm, setDayForm] = useState({ day_number: "1", title: "", description: "" });
  const [editingDay, setEditingDay] = useState<ChallengeDay | null>(null);
  const [itemDayId, setItemDayId] = useState("");
  const [editingItem, setEditingItem] = useState<ChallengeItem | null>(null);
  const [itemForm, setItemForm] = useState({
    item_type: "video" as ChallengeItemType, title: "", body: "", ingredients: "", preparation: "",
  });
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoCover, setVideoCover] = useState<File | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [participants, setParticipants] = useState<Array<{
    user_id: string; status: string; username: string; display_name: string;
  }>>([]);
  const [addUsername, setAddUsername] = useState("");

  const load = useCallback(async () => {
    try {
      const [content, participantsResult] = await Promise.all([
        loadChallengeContent(challenge.id, me.id),
        getSupabase().from("challenge_participants")
          .select("user_id,status").eq("challenge_id", challenge.id).order("joined_at"),
      ]);
      setDays(content);
      const rows = (participantsResult.data ?? []) as Array<{ user_id: string; status: string }>;
      if (rows.length) {
        const { data: profiles } = await getSupabase().from("profiles")
          .select("id,username,display_name").in("id", rows.map((row) => row.user_id));
        const byId = new Map(((profiles ?? []) as Array<{ id: string; username: string; display_name: string }>)
          .map((profile) => [profile.id, profile]));
        setParticipants(rows.map((row) => ({
          ...row,
          username: byId.get(row.user_id)?.username ?? "?",
          display_name: byId.get(row.user_id)?.display_name ?? "",
        })));
      } else {
        setParticipants([]);
      }
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [challenge.id, me.id, onError]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function saveDay(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = {
        challenge_id: challenge.id,
        day_number: Math.max(1, Number(dayForm.day_number) || 1),
        title: dayForm.title.trim(),
        description: dayForm.description,
        updated_at: new Date().toISOString(),
      };
      const query = editingDay
        ? getSupabase().from("challenge_days").update(payload).eq("id", editingDay.id)
        : getSupabase().from("challenge_days").insert(payload);
      const { error } = await query;
      if (error) throw error;
      onNotice(editingDay ? "Dia atualizado." : "Dia criado. Agora adicione videoaula, receita ou tarefa nele.");
      setEditingDay(null);
      setDayForm({ day_number: String(days.length + 2), title: "", description: "" });
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeDay(day: ChallengeDay) {
    if (!window.confirm(`Excluir o Dia ${day.day_number} e tudo dentro dele?`)) return;
    const { error } = await getSupabase().from("challenge_days").delete().eq("id", day.id);
    if (error) { onError(errorMessage(error)); return; }
    onNotice("Dia excluído.");
    await load();
  }

  function startEditItem(day: ChallengeDay, item?: ChallengeItem) {
    setItemDayId(day.id);
    setEditingItem(item ?? null);
    setVideoFile(null);
    setVideoCover(null);
    setImageFile(null);
    setItemForm(item ? {
      item_type: item.item_type, title: item.title, body: item.body,
      ingredients: item.ingredients, preparation: item.preparation,
    } : { item_type: "video", title: "", body: "", ingredients: "", preparation: "" });
  }

  async function uploadTo(path: string, file: File, results: OptimizeResult[]): Promise<string> {
    const result = await optimizeMediaForUpload(file);
    results.push(result);
    const finalPath = `${path}/${safeFileName(result.file.name)}`;
    const { error } = await getSupabase().storage
      .from("program-media").upload(finalPath, result.file, { contentType: result.file.type });
    if (error) throw error;
    return finalPath;
  }

  async function saveItem(event: FormEvent) {
    event.preventDefault();
    if (!itemDayId) {
      onError("Escolha o dia deste conteúdo primeiro (botão Adicionar no dia).");
      return;
    }
    setBusy(true);
    const supabase = getSupabase();
    try {
      const day = days.find((row) => row.id === itemDayId);
      const payload: Record<string, unknown> = {
        day_id: itemDayId,
        item_type: itemForm.item_type,
        title: itemForm.title.trim(),
        body: itemForm.body,
        ingredients: itemForm.item_type === "recipe" ? itemForm.ingredients : "",
        preparation: itemForm.item_type === "recipe" ? itemForm.preparation : "",
        position: editingItem ? editingItem.position : (day?.items?.length ?? 0),
        updated_at: new Date().toISOString(),
      };
      let itemId = editingItem?.id;
      if (editingItem) {
        const { error } = await supabase.from("challenge_items").update(payload).eq("id", editingItem.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("challenge_items")
          .insert(payload).select("id").single();
        if (error) throw error;
        itemId = data.id;
      }
      const results: OptimizeResult[] = [];
      const mediaUpdate: Record<string, string> = {};
      const base = `challenges/${challenge.id}/items/${itemId}`;
      if (videoFile && itemId) mediaUpdate.video_path = await uploadTo(base, videoFile, results);
      if (videoCover && itemId) mediaUpdate.video_cover_path = await uploadTo(base, videoCover, results);
      if (imageFile && itemId) mediaUpdate.image_path = await uploadTo(base, imageFile, results);
      if (Object.keys(mediaUpdate).length && itemId) {
        const { error } = await supabase.from("challenge_items").update(mediaUpdate).eq("id", itemId);
        if (error) throw error;
      }
      await logAdminAction(me.id, editingItem ? "update_challenge_item" : "create_challenge_item",
        "challenge", challenge.id, { item_id: itemId, type: itemForm.item_type, title: itemForm.title });
      onNotice(withOptimizationNotice(editingItem ? "Conteúdo atualizado." : "Conteúdo adicionado ao dia.", results));
      setEditingItem(null);
      setItemForm({ item_type: "video", title: "", body: "", ingredients: "", preparation: "" });
      setVideoFile(null);
      setVideoCover(null);
      setImageFile(null);
      await load();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(item: ChallengeItem) {
    if (!window.confirm(`Excluir "${item.title}"?`)) return;
    const { error } = await getSupabase().from("challenge_items").delete().eq("id", item.id);
    if (error) { onError(errorMessage(error)); return; }
    onNotice("Conteúdo excluído.");
    await load();
  }

  async function setParticipant(userId: string, active: boolean) {
    const { error } = await getSupabase().rpc("admin_set_challenge_participant", {
      target_challenge_id: challenge.id,
      target_user_id: userId,
      make_active: active,
    });
    if (error) { onError(errorMessage(error)); return; }
    onNotice(active ? "Participante adicionado (e entrou no grupo)." : "Participante removido do desafio e do grupo.");
    await load();
  }

  async function addParticipantByUsername(event: FormEvent) {
    event.preventDefault();
    const username = addUsername.trim().replace(/^@/, "");
    if (!username) return;
    const { data } = await getSupabase().from("profiles")
      .select("id").ilike("username", username).maybeSingle();
    if (!data) {
      onError("Pessoa não encontrada. Confira o @usuário.");
      return;
    }
    setAddUsername("");
    await setParticipant(data.id, true);
  }

  return (
    <Modal title={`Dias e conteúdo — ${challenge.title}`} onClose={onClose} wide>
      <div className="list">
        <section className="card panel">
          <h3>{editingDay ? `Editar Dia ${editingDay.day_number}` : "Adicionar dia"}</h3>
          <form className="form" onSubmit={saveDay}>
            <div className="form-row">
              <label>Dia número
                <input type="number" min={1} max={365} value={dayForm.day_number}
                  onChange={(e) => setDayForm({ ...dayForm, day_number: e.target.value })} />
              </label>
              <label>Título do dia
                <input required value={dayForm.title}
                  onChange={(e) => setDayForm({ ...dayForm, title: e.target.value })}
                  placeholder="Ex.: Começando com constância" />
              </label>
            </div>
            <label>Explicação do dia
              <textarea rows={2} value={dayForm.description}
                onChange={(e) => setDayForm({ ...dayForm, description: e.target.value })} />
            </label>
            <div className="row">
              <button className="btn small" disabled={busy}>{editingDay ? "Salvar dia" : "Criar dia"}</button>
              {editingDay && (
                <button type="button" className="btn secondary small"
                  onClick={() => { setEditingDay(null); setDayForm({ day_number: "1", title: "", description: "" }); }}>
                  Cancelar
                </button>
              )}
            </div>
          </form>
        </section>

        {loading ? <Loading inline /> : days.length === 0 ? (
          <Empty title="Nenhum dia montado ainda">
            <p>Crie o Dia 1 acima e adicione a primeira videoaula, receita ou tarefa.</p>
          </Empty>
        ) : days.map((day) => (
          <section className="card panel" key={day.id}>
            <div className="row">
              <h3 className="grow" style={{ margin: 0 }}>Dia {day.day_number} — {day.title}</h3>
              <button type="button" className="btn secondary small"
                onClick={() => { setEditingDay(day); setDayForm({ day_number: String(day.day_number), title: day.title, description: day.description }); }}>
                Editar dia
              </button>
              <button type="button" className="btn danger small" onClick={() => void removeDay(day)}>
                Excluir dia
              </button>
            </div>
            {(day.items ?? []).map((item) => (
              <div className="list-item" key={item.id}>
                <div className="grow">
                  <strong>{item.title}</strong>
                  <div className="muted small">
                    {{ video: "Videoaula", recipe: "Receita", task: "Tarefa", text: "Leitura" }[item.item_type]}
                    {item.video_path ? " · com vídeo" : ""}
                    {item.image_path ? " · com foto" : ""}
                  </div>
                </div>
                <button type="button" className="btn secondary small" onClick={() => startEditItem(day, item)}>Editar</button>
                <button type="button" className="btn danger small" onClick={() => void removeItem(item)}>Excluir</button>
              </div>
            ))}
            <button type="button" className="btn small" onClick={() => startEditItem(day)}>
              <Icon name="plus" size={18} />Adicionar conteúdo no Dia {day.day_number}
            </button>
          </section>
        ))}

        {itemDayId && (
          <section className="card panel">
            <h3>{editingItem ? "Editar conteúdo" : "Novo conteúdo"}</h3>
            <form className="form" onSubmit={saveItem}>
              <div className="form-row">
                <label>Tipo
                  <select value={itemForm.item_type}
                    onChange={(e) => setItemForm({ ...itemForm, item_type: e.target.value as ChallengeItemType })}>
                    <option value="video">Videoaula</option>
                    <option value="recipe">Receita</option>
                    <option value="task">Tarefa do dia</option>
                    <option value="text">Leitura / aviso</option>
                  </select>
                </label>
                <label>Título
                  <input required value={itemForm.title}
                    onChange={(e) => setItemForm({ ...itemForm, title: e.target.value })} />
                </label>
              </div>
              <label>{itemForm.item_type === "task" ? "O que fazer" : "Texto / explicação"}
                <textarea rows={3} value={itemForm.body}
                  onChange={(e) => setItemForm({ ...itemForm, body: e.target.value })} />
              </label>
              {itemForm.item_type === "recipe" && (
                <>
                  <label>Ingredientes (um por linha)
                    <textarea rows={4} value={itemForm.ingredients}
                      onChange={(e) => setItemForm({ ...itemForm, ingredients: e.target.value })} />
                  </label>
                  <label>Modo de preparo
                    <textarea rows={4} value={itemForm.preparation}
                      onChange={(e) => setItemForm({ ...itemForm, preparation: e.target.value })} />
                  </label>
                </>
              )}
              {itemForm.item_type === "video" && (
                <>
                  <label>Vídeo da aula
                    <input type="file" accept="video/*"
                      onChange={(e) => { setVideoFile(e.target.files?.[0] ?? null); setVideoCover(null); }} />
                  </label>
                  {videoFile && (
                    <VideoCoverPicker
                      file={videoFile}
                      cover={videoCover}
                      disabled={busy}
                      onChange={setVideoCover}
                      onError={onError}
                    />
                  )}
                </>
              )}
              <label>Foto (receita, exercício, exemplo)
                <input type="file" accept="image/*"
                  onChange={(e) => setImageFile(e.target.files?.[0] ?? null)} />
              </label>
              <div className="row">
                <button className="btn" disabled={busy}>{busy ? "Salvando..." : editingItem ? "Salvar conteúdo" : "Adicionar conteúdo"}</button>
                <button type="button" className="btn secondary" onClick={() => { setItemDayId(""); setEditingItem(null); }}>
                  Fechar
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="card panel">
          <h3>Participantes ({participants.filter((row) => row.status === "active").length} ativos)</h3>
          <form className="form" onSubmit={addParticipantByUsername}>
            <label>Adicionar pessoa de cortesia pelo @usuário
              <input value={addUsername} onChange={(e) => setAddUsername(e.target.value)}
                placeholder="@usuario" />
            </label>
            <button className="btn secondary small">Adicionar ao desafio e ao grupo</button>
          </form>
          {participants.map((row) => (
            <div className="list-item" key={row.user_id}>
              <div className="grow">
                <strong>@{row.username}</strong>
                <span className="muted small"> {row.display_name} · {row.status === "active" ? "ativo" : row.status}</span>
              </div>
              {row.status === "active" ? (
                <button type="button" className="btn danger small"
                  onClick={() => void setParticipant(row.user_id, false)}>Remover</button>
              ) : (
                <button type="button" className="btn secondary small"
                  onClick={() => void setParticipant(row.user_id, true)}>Readmitir</button>
              )}
            </div>
          ))}
        </section>
      </div>
    </Modal>
  );
}
