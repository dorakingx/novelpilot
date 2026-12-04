"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { CoverStyle } from "../domain/types";

export function BrandMark({ size = 30 }: { size?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id={`bm${id}`} x1="0" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#4F8FC0" />
          <stop offset="1" stopColor="#244A6E" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill={`url(#bm${id})`} />
      <path d="M7 49c8.5-3.6 17-3.6 24 0.8V26.5c-7-4-15.5-4-24 0z" fill="#FFFEFA" />
      <path d="M57 49c-8.5-3.6-17-3.6-24 0.8V26.5c7-4 15.5-4 24 0z" fill="#E9DFD3" />
      <path d="M11.5 34.5c5-1.8 10-1.8 15 0M11.5 40.5c5-1.8 10-1.8 15 0" stroke="#A9BCCC" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      <g transform="rotate(14 32 30)">
        <path d="M32 6l8.5 17c0 5.2-3.8 9.4-8.5 13-4.7-3.6-8.5-7.8-8.5-13z" fill="#F0A46E" />
        <path d="M32 22v14" stroke="#244A6E" strokeWidth="2" strokeLinecap="round" />
        <circle cx="32" cy="20.5" r="2.4" fill="#244A6E" />
      </g>
    </svg>
  );
}

/** Typeset cover: title, colour and a quiet pattern. No AI image, no network. */
export function Cover({ title, cover, language, sample }: { title: string; cover: CoverStyle; language: string; sample?: boolean }) {
  const id = useId().replace(/:/g, "");
  const h = cover.hue;
  const bg = `hsl(${h} 28% 34%)`;
  const ink = `hsl(${h} 30% 94%)`;
  const line = `hsl(${h} 30% 70% / .35)`;
  const short = title.length > 24 ? title.slice(0, 23) + "…" : title;
  const vertical = language === "ja" && short.length <= 12;
  return (
    <svg className="np-cover" viewBox="0 0 120 160" role="img" aria-label={title}>
      <defs>
        <clipPath id={`c${id}`}>
          <rect width="120" height="160" rx="4" />
        </clipPath>
      </defs>
      <g clipPath={`url(#c${id})`}>
        <rect width="120" height="160" fill={bg} />
        <rect x="0" y="0" width="7" height="160" fill={`hsl(${h} 30% 26%)`} />
        {cover.pattern === "lines" && Array.from({ length: 9 }, (_, i) => <line key={i} x1="7" x2="120" y1={108 + i * 6} y2={108 + i * 6} stroke={line} strokeWidth="1" />)}
        {cover.pattern === "grid" &&
          Array.from({ length: 6 }, (_, i) => <rect key={i} x={18 + (i % 3) * 30} y={112 + Math.floor(i / 3) * 22} width="18" height="14" fill="none" stroke={line} />)}
        {cover.pattern === "arcs" && Array.from({ length: 4 }, (_, i) => <circle key={i} cx="120" cy="160" r={30 + i * 16} fill="none" stroke={line} strokeWidth="1.2" />)}
        <line x1="18" x2="60" y1="22" y2="22" stroke={`hsl(${(h + 30) % 360} 45% 62%)`} strokeWidth="2" />
        {vertical ? (
          <text x="96" y="30" fill={ink} fontSize="13" fontFamily="var(--np-font-serif)" style={{ writingMode: "vertical-rl" }} letterSpacing="2">
            {short}
          </text>
        ) : (
          <foreignObject x="16" y="30" width="94" height="76">
            <div style={{ color: ink, fontFamily: "var(--np-font-serif)", fontSize: 12.5, lineHeight: 1.3, fontWeight: 600, overflowWrap: "anywhere" }}>{short}</div>
          </foreignObject>
        )}
        {sample && <rect x="78" y="146" width="36" height="8" rx="4" fill={`hsl(${h} 30% 94% / .25)`} />}
      </g>
    </svg>
  );
}

/** Empty-shelf illustration: a page from which a story rises. Original, vector, theme-aware. */
export function EmptyIllustration() {
  return (
    <svg viewBox="0 0 360 260" aria-hidden="true">
      <ellipse cx="180" cy="232" rx="130" ry="10" fill="var(--np-surface-2)" />
      <path d="M70 200 L180 222 L290 200 L290 196 L180 216 L70 196 Z" fill="var(--np-line)" />
      <path d="M70 196 L180 216 L180 120 C150 112 110 108 70 112 Z" fill="var(--np-surface)" stroke="var(--np-line-strong)" />
      <path d="M290 196 L180 216 L180 120 C210 112 250 108 290 112 Z" fill="var(--np-surface)" stroke="var(--np-line-strong)" />
      {[0, 1, 2, 3, 4].map((i) => (
        <line key={`l${i}`} x1="88" x2="166" y1={132 + i * 13} y2={135 + i * 13} stroke="var(--np-line)" strokeWidth="2" strokeLinecap="round" />
      ))}
      {[0, 1, 2].map((i) => (
        <line key={`r${i}`} x1="194" x2={250 - i * 18} y1={135 + i * 13} y2={132 + i * 13} stroke="var(--np-line)" strokeWidth="2" strokeLinecap="round" />
      ))}
      <path d="M196 120 C196 90 214 70 232 56 L246 70 C232 82 214 98 212 122 Z" fill="var(--np-primary)" opacity=".9" />
      <path d="M232 56 L246 70 L262 40 Z" fill="var(--np-accent)" />
      <path d="M150 104 C140 84 150 60 168 48" fill="none" stroke="var(--np-accent)" strokeWidth="2" strokeDasharray="3 6" strokeLinecap="round" />
      <circle cx="170" cy="44" r="4" fill="var(--np-accent)" />
      <path d="M120 92 C112 74 118 58 130 50" fill="none" stroke="var(--np-primary)" strokeWidth="2" strokeDasharray="2 7" strokeLinecap="round" opacity=".6" />
    </svg>
  );
}

/** In-app modal built on <dialog>: focus trap and Esc come from the platform; focus returns on close. */
export function Dialog({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  open: boolean;
  title: string;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<Element | null>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnTo.current = document.activeElement;
      d.showModal();
      // React's autoFocus runs before the dialog is open, so the platform would focus the Close button.
      d.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onCloseEvt = () => {
      (returnTo.current as HTMLElement | null)?.focus?.();
      onClose();
    };
    d.addEventListener("close", onCloseEvt);
    return () => d.removeEventListener("close", onCloseEvt);
  }, [onClose]);
  return (
    <dialog ref={ref} className={`np-dialog${wide ? " wide" : ""}`} aria-labelledby={titleId}>
      {open && (
        <div className="np-dialog-inner">
          <header>
            <h2 id={titleId}>{title}</h2>
            <button className="np-btn quiet icon" onClick={() => ref.current?.close()} aria-label="Close">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>
          <div className="np-dialog-body">{children}</div>
          {footer && <footer>{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

/**
 * Confirmation for a permanent delete. Cancel has focus first (Enter does not delete); the delete button stays
 * disabled while the delete runs, and failures are shown inside the dialog instead of closing it.
 */
export function ConfirmDeleteDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  onCancel(): void;
  /** Resolves when done; a thrown error's message is shown in the dialog. */
  onConfirm(): Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open={open}
      title={title}
      onClose={() => {
        if (!busy) onCancel();
      }}
      footer={
        <>
          <button className="np-btn quiet" onClick={onCancel} disabled={busy} data-autofocus>
            {cancelLabel}
          </button>
          <button
            className="np-btn danger solid"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onConfirm();
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>{body}</p>
      {error && (
        <p className="np-banner bad" role="alert" style={{ marginTop: 12 }}>
          {error}
        </p>
      )}
    </Dialog>
  );
}
