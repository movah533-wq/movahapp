"use client";

/**
 * Plataforma de videoaulas da Movah: área focada de estudo dentro
 * do desafio/programa. Cronograma em capítulos (dias/módulos),
 * aulas em sequência, medidor de progresso, continuar de onde
 * parou, marcar concluída e ir pra próxima. Quem monta o conteúdo
 * é a administração; aqui só assiste quem já tem acesso liberado.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons";

export interface CourseLesson {
  id: string;
  title: string;
  /** Ex.: "Videoaula · 12 min" */
  meta: string;
  icon: "video" | "flame" | "checkCircle" | "file" | "dumbbell";
  done: boolean;
  thumbUrl?: string | null;
}

export interface CourseSection {
  id: string;
  title: string;
  description?: string;
  lessons: CourseLesson[];
}

export function CoursePlatform({
  storageKey,
  sections,
  selectedId,
  onSelect,
  canMarkDone,
  onToggleDone,
  renderLesson,
  emptyText,
}: {
  /** Chave pra lembrar a última aula aberta neste aparelho. */
  storageKey: string;
  sections: CourseSection[];
  selectedId: string | null;
  onSelect: (lessonId: string) => void;
  canMarkDone: boolean;
  onToggleDone: (lessonId: string) => void;
  renderLesson: (lessonId: string) => ReactNode;
  emptyText: string;
}) {
  const flat = useMemo(
    () => sections.flatMap((section) =>
      section.lessons.map((lesson) => ({ section, lesson }))),
    [sections],
  );
  const total = flat.length;
  const doneCount = flat.filter(({ lesson }) => lesson.done).length;
  const percent = total ? Math.round((doneCount / total) * 100) : 0;
  const remaining = total - doneCount;
  const selectedIndex = flat.findIndex(({ lesson }) => lesson.id === selectedId);
  const selected = selectedIndex >= 0 ? flat[selectedIndex] : null;
  const nextPending = flat.find(({ lesson }) => !lesson.done) ?? null;
  const playerRef = useRef<HTMLElement>(null);
  const restoredRef = useRef(false);
  const [hasVideo, setHasVideo] = useState(false);

  // Botão próprio de tela inteira só aparece quando a aula tem vídeo.
  useEffect(() => {
    const check = () => setHasVideo(Boolean(
      playerRef.current?.querySelector("iframe, video, .challenge-video-thumb"),
    ));
    check();
    const timer = window.setTimeout(check, 400);
    return () => window.clearTimeout(timer);
  }, [selectedId]);

  // Tela inteira da aula: abre o tocador tomando a tela toda e
  // tenta deitar o celular; sair volta ao normal sem reiniciar.
  function openFullscreen() {
    const el = playerRef.current?.querySelector<HTMLElement>(
      "iframe, video, .challenge-video-thumb",
    );
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    void el.requestFullscreen?.().then(() => {
      const orientation = window.screen?.orientation as
        ScreenOrientation & { lock?: (o: string) => Promise<void> };
      void orientation?.lock?.("landscape").catch(() => undefined);
    }).catch(() => undefined);
  }

  // Continuar de onde parou: última aula aberta neste aparelho;
  // sem registro, a primeira que ainda não foi concluída.
  useEffect(() => {
    if (restoredRef.current || !flat.length) return;
    restoredRef.current = true;
    if (selectedId && flat.some(({ lesson }) => lesson.id === selectedId)) return;
    let last: string | null = null;
    try { last = window.localStorage.getItem(storageKey); } catch { /* sem registro */ }
    const target = (last && flat.find(({ lesson }) => lesson.id === last))
      || nextPending
      || flat[0];
    if (target) onSelect(target.lesson.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flat.length]);

  function select(lessonId: string, scroll = true) {
    try { window.localStorage.setItem(storageKey, lessonId); } catch { /* segue sem lembrar */ }
    onSelect(lessonId);
    if (scroll) {
      window.setTimeout(() => {
        playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  }

  if (!total) {
    return (
      <section className="card panel course-empty">
        <Icon name="video" size={30} />
        <p className="muted" style={{ margin: 0 }}>{emptyText}</p>
      </section>
    );
  }

  return (
    <section className="course-platform" aria-label="Plataforma de aulas">
      <header className="course-progress card panel">
        <div className="course-progress-ring" aria-hidden="true">
          <svg viewBox="0 0 72 72">
            <circle className="course-ring-track" cx="36" cy="36" r="31" />
            <circle
              className="course-ring-fill"
              cx="36" cy="36" r="31"
              strokeDasharray={`${(percent / 100) * 195} 195`}
            />
          </svg>
          <strong>{percent}%</strong>
        </div>
        <div className="grow">
          <strong>
            {remaining === 0
              ? "Você concluiu tudo. Parabéns!"
              : doneCount === 0
                ? "Pronto pra começar?"
                : "Você está no caminho"}
          </strong>
          <div className="muted small">
            {doneCount} de {total} {total === 1 ? "aula feita" : "aulas feitas"}
            {remaining > 0 && ` · faltam ${remaining}`}
          </div>
          <div className="course-progress-bar" role="progressbar"
            aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}
            aria-label={`Progresso: ${percent}%`}>
            <span style={{ width: `${percent}%` }} />
          </div>
        </div>
        {nextPending && nextPending.lesson.id !== selectedId && (
          <button type="button" className="btn course-continue"
            onClick={() => select(nextPending.lesson.id)}>
            <Icon name="play" size={19} />
            {doneCount === 0 ? "Começar" : "Continuar"}
          </button>
        )}
      </header>

      <div className="course-layout">
        <article className="course-player card panel" ref={playerRef}>
          {selected ? (
            <>
              <span className="muted small">
                {selected.section.title} · Aula {selectedIndex + 1} de {total}
              </span>
              <h2 style={{ margin: "4px 0 2px" }}>{selected.lesson.title}</h2>
              <span className="muted small">{selected.lesson.meta}</span>
              <div className="course-lesson-body">
                {renderLesson(selected.lesson.id)}
              </div>
              <div className="course-lesson-actions">
                <button type="button" className="btn secondary small"
                  disabled={selectedIndex <= 0}
                  onClick={() => select(flat[selectedIndex - 1].lesson.id)}>
                  <Icon name="back" size={17} />Anterior
                </button>
                {canMarkDone && (
                  <button type="button"
                    className={`btn small${selected.lesson.done ? " secondary" : ""}`}
                    onClick={() => onToggleDone(selected.lesson.id)}>
                    <Icon name="checkCircle" size={18} />
                    {selected.lesson.done ? "Concluída ✓" : "Marcar como concluída"}
                  </button>
                )}
                {hasVideo && (
                  <button type="button" className="btn secondary small"
                    onClick={openFullscreen}>
                    <Icon name="expand" size={17} />Tela inteira
                  </button>
                )}
                <button type="button" className="btn secondary small"
                  disabled={selectedIndex >= total - 1}
                  onClick={() => select(flat[selectedIndex + 1].lesson.id)}>
                  Próxima aula<Icon name="play" size={17} />
                </button>
              </div>
            </>
          ) : (
            <p className="muted">Escolha uma aula no cronograma pra assistir.</p>
          )}
        </article>

        <nav className="course-playlist card panel" aria-label="Cronograma de aulas">
          <h3 style={{ marginTop: 0 }}>Cronograma</h3>
          {sections.map((section) => {
            const sectionDone = section.lessons.filter((lesson) => lesson.done).length;
            return (
              <div className="course-section" key={section.id}>
                <div className="course-section-head">
                  <strong>{section.title}</strong>
                  <span className="muted small">
                    {sectionDone}/{section.lessons.length}
                  </span>
                </div>
                {section.description && (
                  <p className="muted small" style={{ margin: "2px 0 6px" }}>
                    {section.description}
                  </p>
                )}
                <div className="course-section-bar" aria-hidden="true">
                  <span style={{
                    width: section.lessons.length
                      ? `${(sectionDone / section.lessons.length) * 100}%` : "0%",
                  }} />
                </div>
                {section.lessons.map((lesson) => {
                  const index = flat.findIndex((row) => row.lesson.id === lesson.id);
                  const active = lesson.id === selectedId;
                  return (
                    <button
                      key={lesson.id}
                      type="button"
                      className={`course-lesson-row${active ? " active" : ""}${lesson.done ? " done" : ""}`}
                      onClick={() => select(lesson.id)}
                      aria-current={active ? "true" : undefined}
                    >
                      <span className="course-lesson-thumb">
                        {lesson.thumbUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={lesson.thumbUrl} alt="" loading="lazy" />
                        ) : (
                          <Icon name={lesson.icon} size={20} />
                        )}
                        {lesson.done && (
                          <span className="course-lesson-done">
                            <Icon name="check" size={13} />
                          </span>
                        )}
                      </span>
                      <span className="grow course-lesson-text">
                        <strong>{index + 1}. {lesson.title}</strong>
                        <span className="muted small">{lesson.meta}</span>
                      </span>
                      {active
                        ? <span className="badge">Assistindo</span>
                        : <Icon name="play" size={17} />}
                    </button>
                  );
                })}
                {section.lessons.length === 0 && (
                  <p className="muted small">Nenhuma aula aqui ainda.</p>
                )}
              </div>
            );
          })}
        </nav>
      </div>
    </section>
  );
}
