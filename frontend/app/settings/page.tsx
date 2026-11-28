"use client";
import { CheckCircle2, Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useTheme, type ThemeMode } from "@/components/theme";
import { Button, Callout, Card, CardBody, CardHeader, PageHeader } from "@/components/ui";
import { api, settingsStore } from "@/lib/api";
import { bytes } from "@/lib/format";

export default function SettingsPage() {
  const { mode, setMode } = useTheme();
  const [url, setUrl] = useState(""); const [key, setKey] = useState("");
  const [test, setTest] = useState<{ ok: boolean; msg: string } | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { setUrl(settingsStore.hasUrlOverride() ? settingsStore.getUrl() : ""); setKey(settingsStore.getKey()); }, []);
  const save = () => { settingsStore.setUrl(url.trim().replace(/\/+$/, "")); settingsStore.setKey(key.trim()); setTest(null); };
  const check = async () => {
    save(); setBusy(true);
    try { const h = await api.get<{ status: string; model_loaded: boolean }>("/api/health"); const m = await api.get<any>("/api/model"); setTest({ ok: true, msg: `Connected · ${m.model_name} (${m.model_version}) · model ${h.model_loaded ? "loaded" : "loading"} · ${m.device}` }); }
    catch (e: any) { setTest({ ok: false, msg: e.message }); } finally { setBusy(false); }
  };
  const themes: [ThemeMode, React.ElementType, string][] = [["light", Sun, "Light"], ["dark", Moon, "Dark"], ["system", Monitor, "System"]];
  return (
    <div className="animate-fade-up max-w-3xl space-y-5">
      <PageHeader title="Settings" description="Preferences are stored in this browser only." />
      <Card><CardHeader title="Appearance" /><CardBody>
        <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Theme">
          {themes.map(([m, I, l]) => <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`flex flex-col items-center gap-2 rounded-xl border p-4 text-sm transition ${mode === m ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted"}`}><I className="h-5 w-5" />{l}</button>)}
        </div>
      </CardBody></Card>
      <Card><CardHeader title="Analysis server" description={`Default: ${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"} (set at build time via NEXT_PUBLIC_API_URL)`} /><CardBody className="space-y-3">
        <label className="block text-xs font-medium">API URL override<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://your-backend.onrender.com" className="mt-1 h-9 w-full rounded-lg border bg-card px-3 text-sm font-normal" /></label>
        <label className="block text-xs font-medium">Access key (only if the backend sets AGRI_API_KEY)<input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} className="mt-1 h-9 w-full rounded-lg border bg-card px-3 text-sm font-normal" /></label>
        <p className="text-[11px] text-muted-foreground">The key is typed by you and kept in this browser’s local storage. It is never part of the deployed frontend code.</p>
        <div className="flex gap-2"><Button variant="primary" loading={busy} onClick={check}>Save &amp; test connection</Button><Button onClick={() => { setUrl(""); setKey(""); settingsStore.setUrl(""); settingsStore.setKey(""); setTest(null); }}>Reset</Button></div>
        {test && <Callout tone={test.ok ? "success" : "danger"}>{test.msg}</Callout>}
      </CardBody></Card>
    </div>
  );
}
