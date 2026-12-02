"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { StudioPrefs } from "../domain/types";
import { Ctx, loadPrefs, savePrefs, stringsFor, type StudioEnv } from "./context";
import { Room } from "./Room";
import { Shelf } from "./Shelf";
import "./studio.css";

function useResolvedTheme(pref: StudioPrefs["theme"], host?: "light" | "dark") {
  const [system, setSystem] = useState<"light" | "dark">("light");
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const set = () => setSystem(mq.matches ? "dark" : "light");
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);
  if (pref === "light" || pref === "dark") return pref;
  return host ?? system;
}

export function StudioApp({ env }: { env: StudioEnv }) {
  const [prefs, setPrefsState] = useState<StudioPrefs>(() => loadPrefs(env.hostLocale));
  const [route, setRoute] = useState<{ view: "shelf" } | { view: "work"; id: string }>(() => {
    if (typeof location !== "undefined") {
      const m = /#work=([A-Za-z0-9_]+)/.exec(location.hash);
      if (m) return { view: "work", id: m[1] };
    }
    return { view: "shelf" };
  });
  const setPrefs = useCallback((p: Partial<StudioPrefs>) => {
    setPrefsState((cur) => {
      const next = { ...cur, ...p };
      savePrefs(next);
      return next;
    });
  }, []);
  const theme = useResolvedTheme(prefs.theme, env.hostTheme);
  const lang = prefs.uiLanguage;
  const ctx = useMemo(() => ({ env, t: stringsFor(lang), prefs, setPrefs, lang }), [env, lang, prefs, setPrefs]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.style.colorScheme = theme;
    document.body.style.background = theme === "dark" ? "#171c23" : "#f6f3ed";
  }, [lang, theme]);

  useEffect(() => {
    if (typeof history === "undefined") return;
    const hash = route.view === "work" ? `#work=${route.id}` : "";
    if (location.hash !== hash) history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
  }, [route]);

  return (
    <Ctx.Provider value={ctx}>
      <div className="np" data-theme={theme}>
        {route.view === "shelf" ? (
          <Shelf onOpen={(id) => setRoute({ view: "work", id })} />
        ) : (
          <Room key={route.id} projectId={route.id} onBack={() => setRoute({ view: "shelf" })} />
        )}
      </div>
    </Ctx.Provider>
  );
}
