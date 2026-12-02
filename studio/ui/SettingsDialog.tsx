"use client";

import { useStudio } from "./context";
import { Dialog } from "./parts";

export function SettingsDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t, prefs, setPrefs } = useStudio();
  return (
    <Dialog open={open} title={t.settings} onClose={onClose}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
        <label className="np-field">
          <span>{t.uiLanguage}</span>
          <select className="np-select" value={prefs.uiLanguage} onChange={(e) => setPrefs({ uiLanguage: e.target.value as "ja" | "en" })}>
            <option value="ja">日本語</option>
            <option value="en">English</option>
          </select>
        </label>
        <label className="np-field">
          <span>{t.theme}</span>
          <select className="np-select" value={prefs.theme} onChange={(e) => setPrefs({ theme: e.target.value as "system" | "light" | "dark" })}>
            {(["system", "light", "dark"] as const).map((k) => (
              <option key={k} value={k}>
                {t.themes[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="np-field">
          <span>
            {t.fontSize}: {prefs.fontSize}px
          </span>
          <input type="range" min={14} max={28} step={1} value={prefs.fontSize} onChange={(e) => setPrefs({ fontSize: Number(e.target.value) })} />
        </label>
        <label className="np-field">
          <span>
            {t.lineHeight}: {prefs.lineHeight.toFixed(2)}
          </span>
          <input type="range" min={1.5} max={2.2} step={0.05} value={prefs.lineHeight} onChange={(e) => setPrefs({ lineHeight: Number(e.target.value) })} />
        </label>
        <label className="np-field">
          <span>{t.measure}</span>
          <select className="np-select" value={prefs.measure} onChange={(e) => setPrefs({ measure: e.target.value as "narrow" | "normal" | "wide" })}>
            {(["narrow", "normal", "wide"] as const).map((k) => (
              <option key={k} value={k}>
                {t.measures[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="np-field">
          <span>{t.bodyFont}</span>
          <select className="np-select" value={prefs.bodyFont} onChange={(e) => setPrefs({ bodyFont: e.target.value as "serif" | "sans" })}>
            {(["serif", "sans"] as const).map((k) => (
              <option key={k} value={k}>
                {t.fonts[k]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <section>
        <h3 style={{ fontSize: 14, margin: "8px 0" }}>{t.shortcuts}</h3>
        <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 16px", margin: 0, fontSize: 14 }}>
          {t.helpShortcuts.map(([k, v]) => (
            <div key={k} style={{ display: "contents" }}>
              <dt>
                <kbd>{k}</kbd>
              </dt>
              <dd style={{ margin: 0 }}>{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Dialog>
  );
}
