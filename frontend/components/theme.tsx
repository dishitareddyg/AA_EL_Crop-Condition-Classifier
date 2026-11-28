"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type ThemeMode = "light" | "dark" | "system";
const Ctx = createContext<{ mode: ThemeMode; setMode: (m: ThemeMode) => void }>({ mode: "system", setMode: () => {} });
export const useTheme = () => useContext(Ctx);

/** Runs before hydration (inlined in <head>) so there is no flash of the wrong theme. */
export const themeScript = `(function(){try{var m=localStorage.getItem('agrivision.theme')||'system';var d=m==='dark'||(m==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light'}catch(e){document.documentElement.dataset.theme='light'}})()`;

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("system");
  const apply = useCallback((m: ThemeMode) => {
    const dark = m === "dark" || (m === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, []);
  useEffect(() => {
    let m: ThemeMode = "system";
    try { const s = localStorage.getItem("agrivision.theme"); if (s === "light" || s === "dark" || s === "system") m = s; } catch {}
    setModeState(m); apply(m);
  }, [apply]);
  useEffect(() => {
    if (mode !== "system") return;
    const q = matchMedia("(prefers-color-scheme: dark)");
    const h = () => apply("system");
    q.addEventListener("change", h);
    return () => q.removeEventListener("change", h);
  }, [mode, apply]);
  const setMode = (m: ThemeMode) => { setModeState(m); apply(m); try { localStorage.setItem("agrivision.theme", m); } catch {} };
  return <Ctx.Provider value={{ mode, setMode }}>{children}</Ctx.Provider>;
}
