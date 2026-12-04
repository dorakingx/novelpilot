"use client";

import { Archive, ArchiveRestore, BookOpen, Copy, FileUp, Pencil, Plus, Search, Settings2, Sparkles, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createProjectMeta, orderedChapters, projectStats } from "../domain/project";
import { buildSample } from "../domain/sample";
import { ImportError, exportProjectFile, importProjectJson, importText, type ImportedWork } from "../domain/transfer";
import type { ProjectMeta, WorkLanguage } from "../domain/types";
import { isStorageError } from "../storage/adapter";
import type { Stored } from "../storage/adapter";
import { clearResume, loadResume, useStudio } from "./context";
import { formatCount, formatDate } from "./i18n";
import { ConfirmDeleteDialog, Cover, Dialog, EmptyIllustration, BrandMark } from "./parts";
import { SettingsDialog } from "./SettingsDialog";

export function Shelf({ onOpen }: { onOpen(projectId: string): void }) {
  const { env, t, lang } = useStudio();
  const [works, setWorks] = useState<Stored<ProjectMeta>[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [dialog, setDialog] = useState<null | "new" | "import" | "settings" | { rename: ProjectMeta } | { del: ProjectMeta }>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      setWorks(await env.repo.listProjects(true));
      setError(null);
    } catch (e) {
      setError(isStorageError(e) ? e.message : String(e));
      setWorks([]);
    }
  }, [env.repo]);

  useEffect(() => {
    let cancelled = false;
    env.repo
      .listProjects(true)
      .then((list) => !cancelled && setWorks(list))
      .catch((e) => {
        if (cancelled) return;
        setError(isStorageError(e) ? e.message : String(e));
        setWorks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [env.repo]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (works ?? []).filter(
      (w) => (showArchived ? true : !w.value.archivedAt) && (!q || w.value.title.toLowerCase().includes(q) || w.value.logline.toLowerCase().includes(q))
    );
  }, [works, query, showArchived]);

  const latest = useMemo(() => (works ?? []).find((w) => !w.value.archivedAt && !w.value.sample) ?? (works ?? []).find((w) => !w.value.archivedAt), [works]);
  const archivedCount = (works ?? []).filter((w) => w.value.archivedAt).length;

  async function createFrom(work: ImportedWork | { meta: ProjectMeta; bible?: ImportedWork["bible"]; bodies?: ImportedWork["bodies"] }) {
    setBusy(true);
    try {
      await env.repo.createProject(work.meta, { bible: work.bible, bodies: work.bodies, kind: "import" });
      onOpen(work.meta.id);
    } catch (e) {
      setError(isStorageError(e) ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function setArchived(meta: ProjectMeta, archived: boolean) {
    await env.repo.mutateMeta(meta.id, (m) => ({ ...m, archivedAt: archived ? new Date().toISOString() : null }));
    await reload();
  }

  async function duplicate(meta: ProjectMeta) {
    setBusy(true);
    try {
      const bodies = await env.repo.loadAllBodies(meta);
      const bible = (await env.repo.loadBible(meta.id)).value;
      const copy = importProjectJson(exportProjectFile({ ...meta, title: `${meta.title} (${lang === "ja" ? "複製" : "copy"})` }, bible, bodies));
      await env.repo.createProject(copy.meta, { bible: copy.bible, bodies: copy.bodies, kind: "import" });
      await reload();
    } finally {
      setBusy(false);
    }
  }

  const hasWorks = (works ?? []).length > 0;

  return (
    <div className="np-shelf">
      <div className="np-topbar">
        <div className="np-brand">
          <BrandMark />
          <span>NovelPilot</span>
        </div>
        <span className="np-chip" aria-hidden="true">
          {t.shelf}
        </span>
        <div className="np-spacer" />
        {hasWorks && (
          <label className="np-search" style={{ position: "relative" }}>
            <span className="sr-only">{t.search}</span>
            <Search size={16} style={{ position: "absolute", left: 10, top: 10, color: "var(--np-ink-2)" }} aria-hidden="true" />
            <input className="np-input" style={{ paddingLeft: 32 }} type="search" placeholder={t.search} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        )}
        <button className="np-btn quiet icon" onClick={() => setDialog("settings")} aria-label={t.settings} title={t.settings}>
          <Settings2 />
        </button>
      </div>

      {env.devPreview && <div className="np-banner warn">{t.devPreview}</div>}
      {notice && (
        <div className="np-banner info" role="status">
          <div className="np-banner-body">
            <span>{notice}</span>
          </div>
          <button className="np-btn small quiet" onClick={() => setNotice(null)}>
            {t.close}
          </button>
        </div>
      )}
      {error && (
        <div className="np-banner bad" role="alert">
          <div className="np-banner-body">
            <strong>{t.loadFailed}</strong>
            <span>{error}</span>
          </div>
          <button className="np-btn small" onClick={() => void reload()}>
            {t.retry}
          </button>
        </div>
      )}

      {works === null ? (
        <p aria-live="polite">{t.loading}</p>
      ) : !hasWorks ? (
        <section className="np-empty" aria-labelledby="np-empty-title">
          <div>
            <h1 id="np-empty-title" style={{ fontSize: 26, marginBottom: 10 }}>
              {t.emptyShelfTitle}
            </h1>
            <p>{t.emptyShelfBody}</p>
            <div className="np-hero-actions">
              <button className="np-btn primary" onClick={() => setDialog("new")} disabled={busy}>
                <Plus /> {t.startFromIdea}
              </button>
              <button className="np-btn" onClick={() => setDialog("import")} disabled={busy}>
                <FileUp /> {t.importManuscript}
              </button>
              <button className="np-btn quiet" onClick={() => void createFrom(buildSample(lang))} disabled={busy}>
                <Sparkles /> {t.sampleWork}
              </button>
            </div>
          </div>
          <EmptyIllustration />
        </section>
      ) : (
        <>
          {latest && !query && (
            <section className="np-continue" aria-label={t.continueWriting}>
              <Cover title={latest.value.title} cover={latest.value.cover} language={latest.value.language} sample={latest.value.sample} />
              <div style={{ minWidth: 0 }}>
                <p className="np-meta">{t.continueWriting}</p>
                <h1 style={{ fontSize: 24, lineHeight: 1.3, overflowWrap: "anywhere" }}>{latest.value.title}</h1>
                <ResumeLine meta={latest.value} />
                <div className="np-row">
                  <button className="np-btn primary" onClick={() => onOpen(latest.value.id)}>
                    <BookOpen /> {t.continueWriting}
                  </button>
                  <button className="np-btn" onClick={() => setDialog("new")}>
                    <Plus /> {t.newWork}
                  </button>
                  <button className="np-btn quiet" onClick={() => setDialog("import")}>
                    <FileUp /> {t.importManuscript}
                  </button>
                  {!(works ?? []).some((w) => w.value.sample) && (
                    <button className="np-btn quiet" onClick={() => void createFrom(buildSample(lang))} disabled={busy}>
                      <Sparkles /> {t.sampleWork}
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
          {!latest && !query && (
            // Every work is archived: still offer a way to start one.
            <div className="np-row" style={{ marginBottom: 16 }}>
              <button className="np-btn primary" onClick={() => setDialog("new")} disabled={busy}>
                <Plus /> {t.newWork}
              </button>
              <button className="np-btn quiet" onClick={() => setDialog("import")} disabled={busy}>
                <FileUp /> {t.importManuscript}
              </button>
            </div>
          )}
          {((works ?? []).length > 0 || query || showArchived) && (
          <section aria-label={t.shelf}>
            <div className="np-grid">
              {visible.map((w) => (
                <article key={w.value.id} className={`np-card${w.value.archivedAt ? " archived" : ""}`}>
                  <button className="np-open" onClick={() => onOpen(w.value.id)} disabled={Boolean(w.value.archivedAt)}>
                    <Cover title={w.value.title} cover={w.value.cover} language={w.value.language} sample={w.value.sample} />
                    <h3>{w.value.title}</h3>
                    <span className="np-meta">
                      {w.value.sample && <span className="np-chip accent" style={{ marginRight: 6 }}>{t.sampleBadge}</span>}
                      {w.value.archivedAt && <span className="np-chip" style={{ marginRight: 6 }}>{t.archived}</span>}
                      {w.value.chapterOrder.length} {t.chapterShort} ·{" "}
                      {w.value.language === "ja"
                        ? `${formatCount(projectStats(w.value).characters, lang)} ${t.characters}`
                        : `${formatCount(projectStats(w.value).words, lang)} ${t.words}`}
                    </span>
                    <span className="np-meta">
                      {t.lastEdited} {formatDate(w.value.updatedAt, lang)}
                    </span>
                  </button>
                  <div className="np-card-actions">
                    {w.value.archivedAt ? (
                      <>
                        <button className="np-btn small quiet" onClick={() => void setArchived(w.value, false)}>
                          <ArchiveRestore /> {t.restore}
                        </button>
                        <button className="np-btn small quiet danger" onClick={() => setDialog({ del: w.value })} aria-label={`${t.deleteForever}: ${w.value.title}`}>
                          <Trash2 /> {t.deleteForever}
                        </button>
                      </>
                    ) : (
                      <>
                        <button className="np-btn small quiet" onClick={() => setDialog({ rename: w.value })} aria-label={`${t.rename}: ${w.value.title}`}>
                          <Pencil /> {t.rename}
                        </button>
                        <button className="np-btn small quiet" onClick={() => void duplicate(w.value)} aria-label={`${t.duplicate}: ${w.value.title}`} disabled={busy}>
                          <Copy /> {t.duplicate}
                        </button>
                        <button className="np-btn small quiet" onClick={() => void setArchived(w.value, true)} aria-label={`${t.archive}: ${w.value.title}`}>
                          <Archive /> {t.archive}
                        </button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
          )}
          <section aria-label={t.archived}>
            {archivedCount > 0 && (
              <p style={{ marginTop: 16 }}>
                <button className="np-btn small quiet" onClick={() => setShowArchived((v) => !v)} aria-pressed={showArchived}>
                  <Archive /> {showArchived ? t.hideArchived : `${t.showArchived} (${archivedCount})`}
                </button>
              </p>
            )}
          </section>
        </>
      )}

      {dialog === "new" && <NewWorkDialog open onClose={() => setDialog(null)} onCreate={(m) => void createFrom({ meta: m })} />}
      {dialog === "import" && <ImportDialog open onClose={() => setDialog(null)} onImport={(w) => void createFrom(w)} />}
      <SettingsDialog open={dialog === "settings"} onClose={() => setDialog(null)} />
      {typeof dialog === "object" && dialog && "del" in dialog && (
        <ConfirmDeleteDialog
          open
          title={t.deleteWorkTitle(dialog.del.title)}
          body={t.deleteWorkBody(env.repo.storage.location)}
          confirmLabel={t.deleteForever}
          cancelLabel={t.cancel}
          onCancel={() => setDialog(null)}
          onConfirm={async () => {
            const r = await env.repo.deleteProject(dialog.del.id);
            clearResume(dialog.del.id);
            setDialog(null);
            setNotice(r.leftover ? t.deleteLeftover(r.leftover) : t.deleted);
            await reload();
          }}
        />
      )}
      {typeof dialog === "object" && dialog && "rename" in dialog && (
        <RenameDialog
          meta={dialog.rename}
          onClose={() => setDialog(null)}
          onRename={async (title) => {
            await env.repo.mutateMeta(dialog.rename.id, (m) => ({ ...m, title, updatedAt: new Date().toISOString() }));
            setDialog(null);
            await reload();
          }}
        />
      )}
    </div>
  );
}

function ResumeLine({ meta }: { meta: ProjectMeta }) {
  const { t, lang } = useStudio();
  const resume = loadResume(meta.id);
  const chapters = orderedChapters(meta);
  const idx = resume ? meta.chapterOrder.indexOf(resume.chapterId) : -1;
  const ch = idx >= 0 ? chapters[idx] : chapters[0];
  return (
    <p className="np-meta" style={{ marginTop: 6 }}>
      {ch && `${idx >= 0 ? idx + 1 : 1}. ${ch.title}`} · {t.lastEdited} {formatDate(meta.updatedAt, lang)}
      {meta.logline && <span style={{ display: "block", marginTop: 4 }}>{meta.logline}</span>}
    </p>
  );
}

function NewWorkDialog({ open, onClose, onCreate }: { open: boolean; onClose(): void; onCreate(m: ProjectMeta): void }) {
  const { t, lang } = useStudio();
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState<WorkLanguage>(lang);
  const [logline, setLogline] = useState("");
  const composing = useRef(false);
  const submit = () => {
    if (composing.current) return; // IME confirmation Enter must not create the work
    onCreate(createProjectMeta({ title: title.trim() || (language === "ja" ? "無題の作品" : "Untitled work"), language, logline: logline.trim() }));
    onClose();
  };
  return (
    <Dialog
      open={open}
      title={t.newWork}
      onClose={onClose}
      footer={
        <>
          <button className="np-btn quiet" onClick={onClose}>
            {t.cancel}
          </button>
          <button className="np-btn primary" onClick={submit}>
            {t.create}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 14 }}
      >
        <label className="np-field">
          <span>{t.workTitle}</span>
          <input className="np-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={language === "ja" ? "無題の作品" : "Untitled work"} data-autofocus maxLength={200}
            onCompositionStart={() => (composing.current = true)} onCompositionEnd={() => setTimeout(() => (composing.current = false), 0)} />
        </label>
        <fieldset className="np-field" style={{ border: 0, padding: 0, margin: 0 }}>
          <span>{t.workLanguage}</span>
          <div style={{ display: "flex", gap: 16 }}>
            {(["ja", "en"] as const).map((l) => (
              <label key={l} className="np-check">
                <input type="radio" name="np-lang" checked={language === l} onChange={() => setLanguage(l)} /> {l === "ja" ? t.langJa : t.langEn}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="np-field">
          <span>{t.logline}</span>
          <textarea className="np-textarea" value={logline} onChange={(e) => setLogline(e.target.value)} rows={2} maxLength={400} />
        </label>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function ImportDialog({ open, onClose, onImport }: { open: boolean; onClose(): void; onImport(w: ImportedWork): void }) {
  const { t } = useStudio();
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  async function onFile(file: File) {
    setError(null);
    try {
      if (file.size > 8 * 1024 * 1024) throw new ImportError("too-large", "too large");
      const text = await file.text();
      const work = /\.json$/i.test(file.name) ? importProjectJson(text) : /\.(txt|md|markdown)$/i.test(file.name) ? importText(file.name, text) : null;
      if (!work) throw new ImportError("unsupported", file.name);
      onImport(work);
      onClose();
    } catch (e) {
      setError(e instanceof ImportError ? t.importErrors[e.code] : String(e));
    }
  }
  return (
    <Dialog open={open} title={t.importTitle} onClose={onClose}>
      <p>{t.importHelp}</p>
      <div>
        <input ref={input} type="file" accept=".txt,.md,.markdown,.json,text/plain,text/markdown,application/json" hidden onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
        <button className="np-btn primary" onClick={() => input.current?.click()}>
          <FileUp /> {t.chooseFile}
        </button>
      </div>
      {error && (
        <div className="np-banner bad" role="alert">
          {error}
        </div>
      )}
    </Dialog>
  );
}

function RenameDialog({ meta, onClose, onRename }: { meta: ProjectMeta; onClose(): void; onRename(title: string): void }) {
  const { t } = useStudio();
  const [title, setTitle] = useState(meta.title);
  return (
    <Dialog
      open
      title={t.rename}
      onClose={onClose}
      footer={
        <>
          <button className="np-btn quiet" onClick={onClose}>
            {t.cancel}
          </button>
          <button className="np-btn primary" onClick={() => title.trim() && onRename(title.trim())}>
            {t.save}
          </button>
        </>
      }
    >
      <label className="np-field">
        <span>{t.workTitle}</span>
        <input
          className="np-input"
          value={title}
          maxLength={200}
          data-autofocus
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && title.trim()) onRename(title.trim());
          }}
        />
      </label>
    </Dialog>
  );
}
