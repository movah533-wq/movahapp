"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Accordion } from "@/components/Accordion";
import { ConsumerRightsBlock, PixTrustBlock } from "@/components/CommerceInfo";
import { Icon } from "@/components/icons";
import MediaPicker from "@/components/MediaPicker";
import { Avatar, Empty, Loading, Modal, ProfileName } from "@/components/ui";
import { friendlyErrorMessage } from "@/lib/auth";
import {
  isWhatsappSalesActive,
  loadPlatformSettings,
  reserveWhatsappPopup,
  salesInactiveReason,
  sendWhatsappPopup,
} from "@/lib/commerce";
import { optimizeMediaForUpload, withOptimizationNotice } from "@/lib/mediaCompression";
import { uploadMediaWithVariants, withVariantPaths } from "@/lib/mediaVariants";
import {
  SPECIALTY_SUGGESTIONS,
  createProfessionalServiceWhatsappRequest,
  deleteMyProfessionalProfile,
  deleteProfessionalService,
  loadExploreProfessionals,
  loadProfessionalPage,
  professionalServiceWhatsappMessage,
  professionalStatusLabel,
  requestProfessionalProfile,
  saveProfessionalService,
  serviceModeLabel,
  setMyProfessionalActive,
} from "@/lib/professionals";
import { formatMoney, getSupabase, safeFileName } from "@/lib/supabase";
import type {
  PlatformSettings,
  ProfessionalProfile as ProfessionalProfileRow,
  ProfessionalService,
  ProfessionalServiceMode,
  Profile,
} from "@/lib/types";

/** Selo de profissional aprovado pelo dono da Movah. */
export function ProfessionalBadge({
  specialty,
  className = "",
}: {
  specialty?: string | null;
  className?: string;
}) {
  if (!specialty) return null;
  return (
    <span
      className={`badge professional-badge ${className}`.trim()}
      title={`Profissional aprovado pela Movah: ${specialty}`}
    >
      <Icon name="badgeCheck" size={15} />
      {specialty}
    </span>
  );
}

function errorMessage(err: unknown): string {
  return friendlyErrorMessage(err, "Algo não saiu como esperado. Tente de novo.");
}

/** "149,90" / "149.90" / "1.234,56" -> centavos (null se não der pra ler). */
function parseReaisToCents(raw: string): number | null {
  const text = raw.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (!text || !/^[0-9.,]+$/.test(text)) return null;
  let normalized: string;
  if (text.includes(",") && text.includes(".")) {
    if (!/^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(text)) return null;
    normalized = text.replaceAll(".", "").replace(",", ".");
  } else if (text.includes(",")) {
    if (!/^\d+,\d{1,2}$/.test(text)) return null;
    normalized = text.replace(",", ".");
  } else if (text.includes(".")) {
    if (/^\d+\.\d{1,2}$/.test(text)) normalized = text;
    else if (/^\d{1,3}(\.\d{3})+$/.test(text)) normalized = text.replaceAll(".", "");
    else return null;
  } else {
    normalized = text;
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

function centsToInput(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function ProfessionalTab({
  me,
  profile,
  isMine,
  onNotice,
  onError,
  onMessage,
  onOpenPurchases,
}: {
  me: Profile;
  profile: Profile;
  isMine: boolean;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onMessage: (profileId: string) => Promise<void>;
  onOpenPurchases: () => void;
}) {
  const [professional, setProfessional] = useState<ProfessionalProfileRow | null>(null);
  const [services, setServices] = useState<ProfessionalService[]>([]);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [hiring, setHiring] = useState<ProfessionalService | null>(null);
  const [editingService, setEditingService] = useState<ProfessionalService | "new" | null>(null);
  const [confirmDeletePage, setConfirmDeletePage] = useState(false);

  const load = useCallback(async () => {
    try {
      const [page, salesSettings] = await Promise.all([
        loadProfessionalPage(profile.id),
        loadPlatformSettings().catch(() => null),
      ]);
      setProfessional(page.professional);
      setServices(page.services);
      setSettings(salesSettings);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [onError, profile.id]);

  useEffect(() => {
    // Busca no Supabase ao montar; setState ocorre após os awaits.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function hire(service: ProfessionalService) {
    if (busy) return;
    const popup = reserveWhatsappPopup();
    setBusy(true);
    try {
      const result = await createProfessionalServiceWhatsappRequest(service.id);
      sendWhatsappPopup(
        popup,
        result.settings,
        professionalServiceWhatsappMessage(me, result, result.settings),
      );
      setHiring(null);
      onNotice(
        result.reused
          ? `Você já tinha a solicitação ${result.payment.request_code} aguardando Pix. Reabrimos a conversa no WhatsApp.`
          : `Solicitação ${result.payment.request_code} criada. Conclua a conversa e o Pix em até 48 horas; depois avise em Minhas compras.`,
      );
    } catch (err) {
      popup?.close();
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Loading inline text="Carregando página do profissional..." />;

  if (!professional && !isMine) {
    return (
      <Empty title="Sem página de profissional">
        <p>Este perfil não tem página de profissional aprovada e ativa no momento.</p>
      </Empty>
    );
  }

  const approved = professional?.status === "approved";
  const visibleServices = isMine ? services : services.filter((s) => s.is_active);
  const salesActive = isWhatsappSalesActive(settings);

  return (
    <div className="list professional-tab">
      {professional && (approved || isMine) && (
        <section className="card panel professional-head">
          <div className="professional-head-top">
            {professional.photo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="professional-photo"
                src={professional.photo_url}
                alt={`Foto de ${profile.display_name}`}
              />
            ) : (
              <Avatar profile={profile} size={84} linkToProfile={false} />
            )}
            <div className="grow">
              <h2 style={{ margin: 0 }}>{profile.display_name}</h2>
              <div className="muted">@{profile.username}</div>
              <div className="row" style={{ flexWrap: "wrap", marginTop: ".45rem" }}>
                {approved && professional.is_active
                  ? <ProfessionalBadge specialty={professional.specialty} />
                  : <span className="badge">{professional.specialty} · {professionalStatusLabel(professional.status)}{approved && !professional.is_active ? " · pausado" : ""}</span>}
                <span className="badge">{serviceModeLabel(professional.service_mode)}</span>
                {professional.location_text && <span className="badge">{professional.location_text}</span>}
              </div>
            </div>
          </div>
          {professional.professional_bio && (
            <p className="caption" style={{ marginBottom: 0 }}>{professional.professional_bio}</p>
          )}
          {professional.registration_label && (
            <p className="muted small" style={{ marginBottom: 0 }}>
              Registro informado pelo profissional: <strong>{professional.registration_label}</strong>
            </p>
          )}
          {!isMine && approved && (
            <div className="row" style={{ flexWrap: "wrap" }}>
              <button type="button" className="btn secondary small" onClick={() => void onMessage(profile.id)}>
                <Icon name="message" size={17} />Enviar mensagem
              </button>
            </div>
          )}
          <Accordion title="Como funciona contratar">
            <p>
              Toque em <strong>Contratar pelo WhatsApp</strong> no serviço que você quer.
              A Movah cria uma solicitação com código e prazo de 48 horas e abre a
              conversa no WhatsApp de vendas da Movah. Lá você recebe a chave Pix,
              paga, volta aqui e toca em <strong>“Já paguei”</strong> em Minhas compras.
              A Movah confere o dinheiro na conta e confirma — só então a contratação
              vale e você combina a entrega com o profissional.
            </p>
          </Accordion>
          <Accordion title="Informações importantes">
            <ul>
              <li>O selo mostra que a Movah aprovou esta página de profissional. O registro profissional, quando aparece, foi informado pela própria pessoa — você pode conferir no conselho da profissão.</li>
              <li>Nenhum serviço promete resultado de saúde: cada pessoa responde de um jeito. Serviço de profissional não substitui diagnóstico nem tratamento médico.</li>
              <li>Você pode desistir em até 7 dias corridos da contratação (Código de Defesa do Consumidor), pelo WhatsApp de vendas da Movah.</li>
              <li>Só pague pelo número oficial e para o nome de recebedor mostrados na contratação. A Movah nunca pede Pix por outro número.</li>
            </ul>
          </Accordion>
        </section>
      )}

      {isMine && (
        <MyProfessionalManager
          me={me}
          professional={professional}
          services={services}
          busy={busy}
          setBusy={setBusy}
          onReload={load}
          onNotice={onNotice}
          onError={onError}
          onEditService={setEditingService}
          onDeletePage={() => setConfirmDeletePage(true)}
        />
      )}

      {professional && approved && (
        <section className="list" aria-label="Serviços do profissional">
          <h2 className="explore-section-title" style={{ margin: 0 }}>
            Serviços{isMine ? " (como quem visita vê)" : ""}
          </h2>
          {visibleServices.length === 0 ? (
            <Empty title="Nenhum serviço no momento">
              <p>
                {isMine
                  ? "Cadastre seu primeiro serviço no botão acima para começar a receber contratações."
                  : "Este profissional ainda não cadastrou serviços. Volte daqui a pouco ou mande uma mensagem."}
              </p>
            </Empty>
          ) : visibleServices.map((service) => (
            <article className="card panel professional-service" key={service.id}>
              <div className="row" style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
                <div className="grow">
                  <strong>{service.title}</strong>
                  <div className="row" style={{ flexWrap: "wrap", marginTop: ".35rem" }}>
                    <span className="badge">{serviceModeLabel(service.service_mode)}</span>
                    {service.duration_text && <span className="badge">{service.duration_text}</span>}
                    {isMine && !service.is_active && <span className="badge">Pausado</span>}
                  </div>
                </div>
                <strong className="price">{formatMoney(service.price_cents, service.currency)}</strong>
              </div>
              {service.description && <p className="muted" style={{ margin: 0 }}>{service.description}</p>}
              {!isMine && (
                salesActive ? (
                  <button
                    type="button"
                    className="btn whatsapp-btn"
                    disabled={busy || me.is_suspended}
                    onClick={() => setHiring(service)}
                  >
                    Contratar pelo WhatsApp
                  </button>
                ) : (
                  <div className="notice">
                    {salesInactiveReason(settings)
                      ?? "As vendas pelo WhatsApp ainda não foram ativadas pela Movah."}
                  </div>
                )
              )}
            </article>
          ))}
          {!isMine && visibleServices.length > 0 && (
            <section className="card panel">
              <ConsumerRightsBlock settings={settings} />
            </section>
          )}
        </section>
      )}

      {hiring && professional && (
        <Modal title={`Contratar: ${hiring.title}`} onClose={() => setHiring(null)} wide>
          <div className="list">
            <p style={{ margin: 0 }}>
              <strong>{profile.display_name}</strong> (@{profile.username}) · {professional.specialty}
              {professional.registration_label ? ` · registro informado: ${professional.registration_label}` : ""}
            </p>
            <div className="row">
              <span className="grow muted">
                {serviceModeLabel(hiring.service_mode)}
                {hiring.duration_text ? ` · ${hiring.duration_text}` : ""}
              </span>
              <strong className="price">{formatMoney(hiring.price_cents, hiring.currency)}</strong>
            </div>
            {hiring.description && <p className="muted" style={{ margin: 0 }}>{hiring.description}</p>}
            <PixTrustBlock
              settings={settings}
              amountCents={hiring.price_cents}
              currency={hiring.currency}
              expiresAt={null}
            />
            <p className="muted small" style={{ margin: 0 }}>
              Ao confirmar, criamos sua solicitação com código e prazo de 48 horas e
              abrimos o WhatsApp de vendas da Movah. A contratação só vale depois que
              a Movah conferir o Pix na conta e confirmar. Sem promessa de resultado:
              o serviço é o acompanhamento descrito acima.
            </p>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn whatsapp-btn"
                disabled={busy}
                onClick={() => void hire(hiring)}
              >
                {busy ? "Criando solicitação..." : "Confirmar e ir pro WhatsApp"}
              </button>
              <button type="button" className="btn secondary" disabled={busy} onClick={() => setHiring(null)}>
                Voltar
              </button>
              <button type="button" className="btn secondary" disabled={busy} onClick={onOpenPurchases}>
                Minhas compras
              </button>
            </div>
            <ConsumerRightsBlock settings={settings} />
          </div>
        </Modal>
      )}

      {editingService && (
        <ServiceEditor
          me={me}
          service={editingService === "new" ? null : editingService}
          nextPosition={services.length}
          onClose={() => setEditingService(null)}
          onSaved={async (message) => {
            setEditingService(null);
            onNotice(message);
            await load();
          }}
          onError={onError}
        />
      )}

      {confirmDeletePage && (
        <Modal title="Apagar sua página de profissional?" onClose={() => setConfirmDeletePage(false)}>
          <div className="list">
            <p style={{ margin: 0 }}>
              Seu selo, sua página e seus serviços somem da Movah. Vendas já feitas
              continuam registradas em Minhas compras de quem contratou e no Admin.
              Você pode solicitar de novo depois, passando por nova análise.
            </p>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn danger"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await deleteMyProfessionalProfile();
                    setConfirmDeletePage(false);
                    onNotice("Página de profissional apagada.");
                    await load();
                  } catch (err) {
                    onError(errorMessage(err));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Apagar página e serviços
              </button>
              <button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirmDeletePage(false)}>
                Voltar
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function MyProfessionalManager({
  me,
  professional,
  services,
  busy,
  setBusy,
  onReload,
  onNotice,
  onError,
  onEditService,
  onDeletePage,
}: {
  me: Profile;
  professional: ProfessionalProfileRow | null;
  services: ProfessionalService[];
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onReload: () => Promise<void>;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onEditService: (service: ProfessionalService | "new") => void;
  onDeletePage: () => void;
}) {
  const [showForm, setShowForm] = useState(!professional);
  const status = professional?.status;

  return (
    <section className="card panel list">
      <div className="row" style={{ flexWrap: "wrap" }}>
        <h2 className="grow" style={{ margin: 0 }}>
          <Icon name="briefcase" size={20} /> Ser profissional na Movah
        </h2>
        {professional && <span className="badge">{professionalStatusLabel(professional.status)}</span>}
      </div>

      {!professional && (
        <p className="muted" style={{ margin: 0 }}>
          Você é personal, nutricionista ou trabalha com saúde e bem-estar?
          Solicite sua página de profissional: a equipe Movah analisa e, se aprovar,
          seu perfil ganha o selo com sua especialidade e você cadastra serviços
          com preço pra receber contratações pelo Pix manual da Movah.
        </p>
      )}
      {status === "pending" && (
        <div className="notice" role="status">
          Sua solicitação está aguardando a análise da equipe Movah. Você recebe
          uma notificação quando a Movah aprovar ou recusar. Enquanto isso, o selo e
          os serviços ainda não aparecem pra ninguém.
        </div>
      )}
      {status === "rejected" && (
        <div className="notice" role="status">
          Sua solicitação não foi aprovada agora.
          {professional?.review_note ? <> Motivo: <strong>{professional.review_note}</strong></> : null}
          {" "}Ajuste as informações e solicite de novo quando quiser.
        </div>
      )}
      {status === "suspended" && (
        <div className="error" role="status">
          Sua página de profissional foi suspensa pela Movah.
          {professional?.review_note ? <> Motivo: <strong>{professional.review_note}</strong></> : null}
          {" "}Fale com a Movah para pedir revisão. Seu selo e seus serviços estão fora do ar.
        </div>
      )}
      {status === "approved" && (
        <p className="muted" style={{ margin: 0 }}>
          {professional?.is_active
            ? "Sua página está no ar: selo no perfil e serviços visíveis pra quem pode ver seu perfil."
            : "Sua página está pausada: selo e serviços escondidos. Volte quando quiser, sem nova análise."}
          {" "}Trocar a especialidade manda a página pra nova análise.
        </p>
      )}

      {status === "approved" && (
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button type="button" className="btn" disabled={busy} onClick={() => onEditService("new")}>
            <Icon name="plus" size={18} />Novo serviço
          </button>
          <button
            type="button"
            className="btn secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await setMyProfessionalActive(!professional?.is_active);
                onNotice(professional?.is_active
                  ? "Página pausada: selo e serviços escondidos."
                  : "Página no ar de novo.");
                await onReload();
              } catch (err) {
                onError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            {professional?.is_active ? "Pausar página" : "Voltar a mostrar"}
          </button>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => setShowForm((v) => !v)}>
            <Icon name="edit" size={17} />Editar página
          </button>
        </div>
      )}

      {status === "approved" && services.length > 0 && (
        <div className="list">
          <strong>Meus serviços</strong>
          {services.map((service) => (
            <div className="list-item" key={service.id}>
              <div className="grow">
                <strong>{service.title}</strong>
                <div className="muted small">
                  {formatMoney(service.price_cents, service.currency)} · {serviceModeLabel(service.service_mode)}
                  {service.is_active ? "" : " · pausado"}
                </div>
              </div>
              <button type="button" className="btn secondary small" disabled={busy} onClick={() => onEditService(service)}>
                <Icon name="edit" size={16} />Editar
              </button>
            </div>
          ))}
        </div>
      )}

      {(showForm || status === "pending" || status === "rejected") && status !== "suspended" && (
        <ProfessionalRequestForm
          me={me}
          professional={professional}
          busy={busy}
          setBusy={setBusy}
          onSaved={async (message) => {
            setShowForm(false);
            onNotice(message);
            await onReload();
          }}
          onError={onError}
        />
      )}

      {professional && (
        <div className="row">
          <button type="button" className="btn danger small" disabled={busy} onClick={onDeletePage}>
            Apagar página de profissional
          </button>
        </div>
      )}
    </section>
  );
}

function ProfessionalRequestForm({
  me,
  professional,
  busy,
  setBusy,
  onSaved,
  onError,
}: {
  me: Profile;
  professional: ProfessionalProfileRow | null;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onSaved: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const knownSpecialty = professional
    && SPECIALTY_SUGGESTIONS.includes(professional.specialty)
    ? professional.specialty
    : professional
      ? "__outra"
      : SPECIALTY_SUGGESTIONS[0];
  const [specialtyChoice, setSpecialtyChoice] = useState(knownSpecialty);
  const [specialtyOther, setSpecialtyOther] = useState(
    professional && !SPECIALTY_SUGGESTIONS.includes(professional.specialty)
      ? professional.specialty
      : "",
  );
  const [bio, setBio] = useState(professional?.professional_bio ?? "");
  const [registration, setRegistration] = useState(professional?.registration_label ?? "");
  const [mode, setMode] = useState<ProfessionalServiceMode>(professional?.service_mode ?? "online");
  const [location, setLocation] = useState(professional?.location_text ?? "");
  const [accepted, setAccepted] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const photoFiles = useMemo(() => (photo ? [photo] : []), [photo]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const specialty = specialtyChoice === "__outra" ? specialtyOther.trim() : specialtyChoice;
    if (specialty.length < 2) {
      onError("Informe sua especialidade.");
      return;
    }
    if (bio.trim().length < 20) {
      onError("Conte um pouco do seu trabalho (pelo menos 20 caracteres), sem prometer resultado.");
      return;
    }
    if (!accepted) {
      onError("Confirme que as informações são verdadeiras e que você responde pelo serviço.");
      return;
    }
    setBusy(true);
    let photoPath = professional?.photo_path ?? null;
    let uploadedPath: string | null = null;
    let optimization: Awaited<ReturnType<typeof optimizeMediaForUpload>> | null = null;
    try {
      if (photo) {
        const result = await optimizeMediaForUpload(photo, { maxDimension: 900, quality: 0.85 });
        uploadedPath = `${me.id}/profissional-${Date.now()}-${safeFileName(result.file.name)}`;
        const { error: uploadError } = await uploadMediaWithVariants("avatars", uploadedPath, result.file);
        if (uploadError) throw uploadError;
        photoPath = uploadedPath;
        optimization = result;
      }
      const saved = await requestProfessionalProfile({
        specialty,
        professional_bio: bio.trim(),
        photo_path: photoPath,
        registration_label: registration.trim() || null,
        service_mode: mode,
        location_text: location.trim() || null,
        responsibility_accepted: accepted,
      });
      if (uploadedPath && professional?.photo_path && professional.photo_path !== uploadedPath) {
        await getSupabase().storage.from("avatars").remove(withVariantPaths([professional.photo_path]));
      }
      const message = saved.status === "approved"
        ? "Página de profissional atualizada."
        : "Solicitação enviada! A equipe Movah vai analisar e você recebe uma notificação com a resposta.";
      await onSaved(photo ? withOptimizationNotice(message, optimization ? [optimization] : []) : message);
    } catch (err) {
      if (uploadedPath) {
        await getSupabase().storage.from("avatars").remove(withVariantPaths([uploadedPath]));
      }
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <div className="form-row">
        <label>
          Especialidade
          <select value={specialtyChoice} onChange={(e) => setSpecialtyChoice(e.target.value)}>
            {SPECIALTY_SUGGESTIONS.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
            <option value="__outra">Outra especialidade...</option>
          </select>
          <span className="muted small">Outra especialidade também passa pela análise da equipe Movah.</span>
        </label>
        {specialtyChoice === "__outra" && (
          <label>
            Qual é a sua especialidade?
            <input
              required
              maxLength={80}
              value={specialtyOther}
              onChange={(e) => setSpecialtyOther(e.target.value)}
              placeholder="Ex.: Instrutor de cross training"
            />
          </label>
        )}
      </div>
      <label>
        Sobre o seu trabalho
        <textarea
          required
          rows={4}
          maxLength={2000}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="Conte sua experiência, quem você atende e como é o acompanhamento. Sem prometer resultado, tá?"
        />
      </label>
      <MediaPicker
        label="Foto da página profissional (opcional — sem ela, usamos sua foto de perfil)"
        frameAspect={1}
        roundFrame
        frameTitle="Enquadre a foto da página profissional"
        frameConfirmLabel="Usar esta foto"
        files={photoFiles}
        onChange={(next) => setPhoto(next[0] ?? null)}
        allowPhoto
        allowVideo={false}
        maxSizeMb={10}
        disabled={busy}
        onError={onError}
      />
      <div className="form-row">
        <label>
          Registro profissional (opcional)
          <input
            maxLength={80}
            value={registration}
            onChange={(e) => setRegistration(e.target.value)}
            placeholder="Ex.: CREF 012345-G/SP ou CRN-3 12345"
          />
          <span className="muted small">Aparece na página como informado por você.</span>
        </label>
        <label>
          Como você atende
          <select value={mode} onChange={(e) => setMode(e.target.value as ProfessionalServiceMode)}>
            <option value="online">Online</option>
            <option value="presencial">Presencial</option>
            <option value="ambos">Online e presencial</option>
          </select>
        </label>
      </div>
      {mode !== "online" && (
        <label>
          Cidade/bairro do atendimento presencial
          <input
            maxLength={120}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Ex.: Moema, São Paulo/SP"
          />
          <span className="muted small">Não coloque seu endereço completo aqui.</span>
        </label>
      )}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={accepted}
          onChange={(e) => setAccepted(e.target.checked)}
        />
        Confirmo que as informações são verdadeiras, que tenho habilitação para o
        serviço que ofereço e que respondo pelo atendimento. Não vou prometer
        resultado de saúde nem fazer diagnóstico pela Movah.
      </label>
      <button type="submit" className="btn" disabled={busy}>
        {busy
          ? "Enviando..."
          : professional?.status === "approved"
            ? "Salvar página"
            : professional
              ? "Enviar solicitação de novo"
              : "Solicitar página de profissional"}
      </button>
      <Accordion title="Como a Movah aprova e como você recebe">
        <p>
          A equipe Movah lê sua solicitação e aprova, recusa ou pede ajuste —
          você é avisado por notificação. Aprovado, seu selo aparece no perfil e
          você cadastra serviços com preço. Quem contrata paga pelo Pix manual no
          WhatsApp de vendas da Movah; depois que a Movah confirma o Pix, vocês
          combinam a entrega. A Movah pode cobrar uma comissão combinada sobre as
          vendas confirmadas, registrada no Admin.
        </p>
      </Accordion>
    </form>
  );
}

function ServiceEditor({
  me,
  service,
  nextPosition,
  onClose,
  onSaved,
  onError,
}: {
  me: Profile;
  service: ProfessionalService | null;
  nextPosition: number;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [title, setTitle] = useState(service?.title ?? "");
  const [description, setDescription] = useState(service?.description ?? "");
  const [price, setPrice] = useState(service ? centsToInput(service.price_cents) : "");
  const [duration, setDuration] = useState(service?.duration_text ?? "");
  const [mode, setMode] = useState<ProfessionalServiceMode>(service?.service_mode ?? "online");
  const [isActive, setIsActive] = useState(service?.is_active ?? true);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const priceCents = parseReaisToCents(price);
    if (title.trim().length < 3) {
      onError("Dê um título claro pro serviço (ex.: Avaliação e plano de treino).");
      return;
    }
    if (!priceCents) {
      onError("Confira o preço: use um valor como 149,90.");
      return;
    }
    setBusy(true);
    try {
      await saveProfessionalService(me.id, service?.id ?? null, {
        title: title.trim(),
        description: description.trim(),
        price_cents: priceCents,
        duration_text: duration.trim() || null,
        service_mode: mode,
        is_active: isActive,
        position: service?.position ?? nextPosition,
      });
      await onSaved(service ? "Serviço atualizado." : "Serviço cadastrado e já visível na sua página.");
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={service ? "Editar serviço" : "Novo serviço"} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <label>
          Título do serviço
          <input
            required
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex.: Avaliação e plano de treino do mês"
          />
        </label>
        <label>
          O que está incluído
          <textarea
            rows={4}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descreva o que a pessoa recebe, como funciona e o que não está incluído. Sem prometer resultado."
          />
        </label>
        <div className="form-row">
          <label>
            Preço (R$)
            <input
              required
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="149,90"
            />
          </label>
          <label>
            Duração / formato
            <input
              maxLength={80}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              placeholder="Ex.: 60 minutos ou 4 semanas"
            />
          </label>
          <label>
            Atendimento
            <select value={mode} onChange={(e) => setMode(e.target.value as ProfessionalServiceMode)}>
              <option value="online">Online</option>
              <option value="presencial">Presencial</option>
              <option value="ambos">Online e presencial</option>
            </select>
          </label>
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          Serviço visível e aberto pra contratação
        </label>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? "Salvando..." : service ? "Salvar serviço" : "Cadastrar serviço"}
          </button>
          <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>
            Voltar
          </button>
          {service && !confirmDelete && (
            <button type="button" className="btn danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
              <Icon name="trash" size={17} />Apagar serviço
            </button>
          )}
          {service && confirmDelete && (
            <button
              type="button"
              className="btn danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await deleteProfessionalService(service.id);
                  await onSaved("Serviço apagado.");
                } catch (err) {
                  onError(errorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Confirmar apagar
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

/** Faixa de descoberta no Explorar: só aparece com profissional real aprovado. */
export function ProfessionalExploreStrip({
  meId,
  onOpenProfessional,
}: {
  meId: string;
  onOpenProfessional: (profileId: string) => void;
}) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof loadExploreProfessionals>>>([]);

  useEffect(() => {
    let cancelled = false;
    void loadExploreProfessionals(meId)
      .then((result) => {
        if (!cancelled) setRows(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [meId]);

  if (!rows.length) return null;
  return (
    <section aria-label="Profissionais da Movah">
      <h2 className="explore-section-title">Profissionais</h2>
      <div className="professional-explore-rail">
        {rows.map(({ professional, profile, servicesCount, fromPriceCents }) => (
          <article className="card professional-explore-card" key={professional.user_id}>
            {professional.photo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="professional-photo" src={professional.photo_url} alt="" />
            ) : (
              <Avatar profile={profile} size={64} linkToProfile={false} />
            )}
            <ProfileName profile={profile}><strong>{profile.display_name}</strong></ProfileName>
            <ProfessionalBadge specialty={professional.specialty} />
            <span className="muted small">
              {servicesCount === 0
                ? "Página aprovada"
                : `${servicesCount} ${servicesCount === 1 ? "serviço" : "serviços"}`}
              {fromPriceCents ? ` · a partir de ${formatMoney(fromPriceCents)}` : ""}
            </span>
            <button
              type="button"
              className="btn small"
              onClick={() => onOpenProfessional(profile.id)}
            >
              Ver serviços
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
