"use client";
import { useCallback, useEffect, useRef, useState } from "react";

const LS_URL = "agrivision.apiUrl";
const LS_KEY = "agrivision.apiKey";
const safe = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} },
  del: (k: string) => { try { localStorage.removeItem(k); } catch {} },
};
export const settingsStore = {
  getUrl: () => (safe.get(LS_URL) || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, ""),
  getKey: () => safe.get(LS_KEY) || "",
  setUrl: (v: string) => (v ? safe.set(LS_URL, v) : safe.del(LS_URL)),
  setKey: (v: string) => (v ? safe.set(LS_KEY, v) : safe.del(LS_KEY)),
  hasUrlOverride: () => !!safe.get(LS_URL),
};

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) { super(message); }
}
const headers = (): Record<string, string> => { const k = settingsStore.getKey(); return k ? { "X-API-Key": k } : {}; };

async function parse(res: Response) {
  if (res.ok) return res;
  let body: any = null;
  try { body = await res.json(); } catch {}
  const e = body?.error;
  throw new ApiError(res.status, e?.code ?? "http_error", e?.message ?? `Request failed (${res.status})`, e?.details);
}
async function request(path: string, init: RequestInit = {}) {
  try {
    return await parse(await fetch(settingsStore.getUrl() + path, { ...init, headers: { ...headers(), ...(init.headers || {}) } }));
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, "network", "Cannot reach the analysis server. Check that the backend is running and the API URL in Settings is correct.");
  }
}
export const api = {
  get: async <T,>(path: string): Promise<T> => (await request(path)).json(),
  post: async <T,>(path: string, body?: FormData): Promise<T> => (await request(path, { method: "POST", body })).json(),
  del: async <T,>(path: string): Promise<T> => (await request(path, { method: "DELETE" })).json(),
  blob: async (path: string) => (await request(path)).blob(),
  /** Upload with progress events (fetch cannot report upload progress). */
  upload<T>(path: string, form: FormData, onProgress: (f: number) => void): Promise<T> {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open("POST", settingsStore.getUrl() + path);
      Object.entries(headers()).forEach(([k, v]) => x.setRequestHeader(k, v));
      x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      x.onerror = () => reject(new ApiError(0, "network", "Upload failed: cannot reach the analysis server."));
      x.onload = () => {
        let body: any = null; try { body = JSON.parse(x.responseText); } catch {}
        if (x.status >= 200 && x.status < 300) resolve(body as T);
        else reject(new ApiError(x.status, body?.error?.code ?? "http_error", body?.error?.message ?? `Upload failed (${x.status})`, body?.error?.details));
      };
      x.send(form);
    });
  },
};
export async function download(path: string, fallbackName: string) {
  const res = await request(path);
  const cd = res.headers.get("content-disposition") || "";
  const name = /filename="([^"]+)"/.exec(cd)?.[1] || fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Minimal data hook: loads, optionally polls, exposes reload. */
export function useApi<T>(path: string | null, opts: { poll?: number | ((d: T | null) => number | false) } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const alive = useRef(true);
  const dataRef = useRef<T | null>(null);
  const load = useCallback(async () => {
    if (!path) return;
    try { const d = await api.get<T>(path); if (alive.current) { dataRef.current = d; setData(d); setError(null); } }
    catch (e) { if (alive.current) setError(e as ApiError); }
    finally { if (alive.current) setLoading(false); }
  }, [path]);
  useEffect(() => {
    alive.current = true; setLoading(!!path); dataRef.current = null; setData(null);
    load();
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      const p = typeof opts.poll === "function" ? opts.poll(dataRef.current) : opts.poll;
      if (p) t = setTimeout(async () => { await load(); tick(); }, p);
    };
    tick();
    return () => { alive.current = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, load]);
  return { data, error, loading, reload: load };
}
