"use client";
import { ImageOff } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/** Loads thumbnails via fetch so the optional X-API-Key header can be sent. */
export function AuthImage({ path, alt, className }: { path: string; alt: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null); const [err, setErr] = useState(false);
  useEffect(() => {
    let url: string | null = null; let dead = false; setSrc(null); setErr(false);
    api.blob(path).then((b) => { if (dead) return; url = URL.createObjectURL(b); setSrc(url); }).catch(() => !dead && setErr(true));
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [path]);
  if (err) return <div className={`flex items-center justify-center bg-muted text-muted-foreground ${className}`}><ImageOff className="h-5 w-5" /></div>;
  if (!src) return <div className={`skeleton ${className}`} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} />;
}
