"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Modal, SignedImage, VideoThumb } from "@/components/ui";
import { loadAds, recordAdEvent, setOfferPreference } from "@/lib/sales";
import type { AdCreative, AdPlacement, SalesSourceType } from "@/lib/types";

export type OpenDestination = (type: SalesSourceType, id: string) => void;

function useAds(placement: AdPlacement) {
  const [ads, setAds] = useState<AdCreative[]>([]);
  useEffect(() => {
    let cancelled = false;
    loadAds(placement)
      .then((rows) => { if (!cancelled) setAds(rows); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [placement]);
  return [ads, setAds] as const;
}

function useImpression(creativeId: string, placement: AdPlacement) {
  const ref = useRef<HTMLElement | null>(null);
  const sentRef = useRef(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || sentRef.current) return;
    if (typeof IntersectionObserver === "undefined") {
      sentRef.current = true;
      void recordAdEvent(creativeId, placement, "impression").catch(() => undefined);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !sentRef.current) {
          sentRef.current = true;
          void recordAdEvent(creativeId, placement, "impression").catch(() => undefined);
          observer.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [creativeId, placement]);
  return ref;
}

function AdMedia({ ad }: { ad: AdCreative }) {
  if (ad.media_type === "video" && ad.media_url) {
    return (
      <span className="ad-media">
        <VideoThumb src={ad.media_url} coverUrl={ad.cover_url} />
        <span className="challenge-play"><Icon name="play" size={28} /></span>
      </span>
    );
  }
  if (ad.media_url) {
    return (
      <SignedImage
        bucket="program-media"
        path={ad.media_path}
        url={ad.media_url}
        alt=""
        className="ad-media-image"
        transformWidth={900}
        width={900}
        height={600}
      />
    );
  }
  return <span className="ad-media ad-media-fallback">MOVAH</span>;
}

function AdCard({
  ad,
  placement,
  onOpenDestination,
  onDismiss,
  onOptOut,
}: {
  ad: AdCreative;
  placement: AdPlacement;
  onOpenDestination: OpenDestination;
  onDismiss: (ad: AdCreative) => void;
  onOptOut: () => void;
}) {
  const ref = useImpression(ad.id, placement);
  const [menuOpen, setMenuOpen] = useState(false);
  function open() {
    void recordAdEvent(ad.id, placement, "click").catch(() => undefined);
    onOpenDestination(ad.destination_type, ad.destination_id);
  }
  return (
    <article
      ref={(element) => { ref.current = element; }}
      className="card ad-card"
      aria-label={`Anúncio oficial da Movah: ${ad.title}`}
    >
      <div className="ad-head">
        <span className="ad-badge">Oficial Movah · Patrocinado</span>
        <span className="ad-head-actions">
          <button
            type="button"
            className="icon-btn"
            aria-label="Opções do anúncio"
            onClick={() => setMenuOpen((value) => !value)}
          >
            <Icon name="more" size={20} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Fechar anúncio por hoje"
            onClick={() => onDismiss(ad)}
          >
            <Icon name="close" size={20} />
          </button>
        </span>
      </div>
      {menuOpen && (
        <div className="ad-menu">
          <button type="button" onClick={() => { setMenuOpen(false); onDismiss(ad); }}>
            Não mostrar este anúncio hoje
          </button>
          <button type="button" onClick={onOptOut}>
            Não quero receber ofertas da Movah
          </button>
        </div>
      )}
      <button type="button" className="ad-media-button" onClick={open} aria-label={ad.title}>
        <AdMedia ad={ad} />
      </button>
      <div className="card-body">
        <h3 style={{ margin: 0 }}>{ad.title}</h3>
        {ad.body && <p className="muted" style={{ margin: 0 }}>{ad.body}</p>}
        <button type="button" className="btn" onClick={open}>
          {ad.cta_label}
          <Icon name="chevronRight" size={19} />
        </button>
      </div>
    </article>
  );
}

/** Anúncios do feed (intercalados com as publicações). */
export function FeedAds({
  onOpenDestination,
  onNotice,
  onError,
}: {
  onOpenDestination: OpenDestination;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [ads, setAds] = useAds("feed");
  if (!ads.length) return null;
  const ad = ads[0];
  return (
    <AdCard
      ad={ad}
      placement="feed"
      onOpenDestination={onOpenDestination}
      onDismiss={(row) => {
        void recordAdEvent(row.id, "feed", "dismiss").catch(() => undefined);
        setAds((rows) => rows.filter((item) => item.id !== row.id));
      }}
      onOptOut={() => {
        void setOfferPreference(false)
          .then(() => {
            setAds([]);
            onNotice("Pronto: você não recebe mais ofertas da Movah. Dá pra voltar atrás nas Configurações.");
          })
          .catch(() => onError("Não consegui salvar agora. Tente de novo."));
      }}
    />
  );
}

/** Anúncio global: aparece pra todo mundo, mesmo quem não segue o oficial. */
export function GlobalAdBanner({
  onOpenDestination,
  onNotice,
  onError,
}: {
  onOpenDestination: OpenDestination;
  onNotice: (m: string) => void;
  onError: (m: string) => void;
}) {
  const [ads, setAds] = useAds("global");
  if (!ads.length) return null;
  const ad = ads[0];
  return (
    <AdCard
      ad={ad}
      placement="global"
      onOpenDestination={onOpenDestination}
      onDismiss={(row) => {
        void recordAdEvent(row.id, "global", "dismiss").catch(() => undefined);
        setAds((rows) => rows.filter((item) => item.id !== row.id));
      }}
      onOptOut={() => {
        void setOfferPreference(false)
          .then(() => {
            setAds([]);
            onNotice("Pronto: você não recebe mais ofertas da Movah. Dá pra voltar atrás nas Configurações.");
          })
          .catch(() => onError("Não consegui salvar agora. Tente de novo."));
      }}
    />
  );
}

/** Bolinha de anúncio junto dos stories, abrindo o criativo. */
export function StoryAdButton({
  onOpenDestination,
}: {
  onOpenDestination: OpenDestination;
}) {
  const [ads] = useAds("stories");
  const [open, setOpen] = useState(false);
  if (!ads.length) return null;
  const ad = ads[0];
  return (
    <>
      <button
        type="button"
        className="story-item story-ad"
        onClick={() => {
          void recordAdEvent(ad.id, "stories", "impression").catch(() => undefined);
          setOpen(true);
        }}
        aria-label={`Anúncio oficial da Movah: ${ad.title}`}
      >
        <span className="story-ring story-ad-ring">
          {ad.cover_url || (ad.media_type === "image" && ad.media_url) ? (
            <SignedImage
              bucket="program-media"
              path={ad.cover_path ?? ad.media_path}
              url={ad.cover_url ?? ad.media_url}
              alt=""
              transformWidth={240}
              width={240}
              height={240}
            />
          ) : (
            <span className="story-ad-fallback">M</span>
          )}
        </span>
        <span className="story-name">Movah oficial</span>
      </button>
      {open && (
        <Modal title="Oficial Movah · Patrocinado" onClose={() => setOpen(false)}>
          <div className="list">
            <AdMedia ad={ad} />
            <h3 style={{ margin: 0 }}>{ad.title}</h3>
            {ad.body && <p className="muted" style={{ margin: 0 }}>{ad.body}</p>}
            <button
              type="button"
              className="btn"
              onClick={() => {
                void recordAdEvent(ad.id, "stories", "click").catch(() => undefined);
                setOpen(false);
                onOpenDestination(ad.destination_type, ad.destination_id);
              }}
            >
              {ad.cta_label}
              <Icon name="chevronRight" size={19} />
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
