"use client";
import { useEffect, useRef } from "react";

/** Restrained "data network": ~36 slow drifting nodes with faint links. Paused when hidden; static under reduced motion. */
export function BackgroundFx() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    const ctx = canvas.getContext("2d"); if (!ctx) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, raf = 0, nodes: { x: number; y: number; vx: number; vy: number; r: number; p: number }[] = [];
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const resize = () => {
      w = innerWidth; h = innerHeight; canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = w + "px"; canvas.style.height = h + "px"; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(40, Math.max(16, (w * h) / 40000)));
      nodes = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - .5) * .18, vy: (Math.random() - .5) * .18, r: 1 + Math.random() * 1.4, p: Math.random() * 6.28 }));
    };
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      const dark = document.documentElement.dataset.theme === "dark";
      const rgb = dark ? "110,210,150" : "30,110,70";
      const link = 140;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        if (!reduce) { a.x += a.vx; a.y += a.vy; if (a.x < 0 || a.x > w) a.vx *= -1; if (a.y < 0 || a.y > h) a.vy *= -1; }
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j], d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < link) { ctx.strokeStyle = `rgba(${rgb},${(1 - d / link) * (dark ? .13 : .10)})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
        }
        const glow = .5 + .5 * Math.sin(t / 2200 + a.p);
        ctx.fillStyle = `rgba(${rgb},${(dark ? .22 : .16) + glow * .14})`;
        ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, 6.283); ctx.fill();
      }
    };
    const loop = (t: number) => { draw(t); raf = requestAnimationFrame(loop); };
    const vis = () => { cancelAnimationFrame(raf); if (!document.hidden && !reduce) raf = requestAnimationFrame(loop); };
    resize(); draw(0);
    if (!reduce) raf = requestAnimationFrame(loop);
    addEventListener("resize", resize); document.addEventListener("visibilitychange", vis);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", resize); document.removeEventListener("visibilitychange", vis); };
  }, []);
  return (
    <div className="fx-layer" aria-hidden="true">
      <div className="fx-blob a" /><div className="fx-blob b" /><div className="fx-grid" />
      <canvas ref={ref} className="absolute inset-0" />
    </div>
  );
}
