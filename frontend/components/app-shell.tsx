"use client";
import { BarChart3, Boxes, Cpu, History, LayoutDashboard, Leaf, Menu, Monitor, Moon, PanelLeftClose, PanelLeftOpen, ScanSearch, Settings, Sun, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { BackgroundFx } from "./background-fx";
import { useTheme, type ThemeMode } from "./theme";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/analyze", label: "Single Image Analysis", icon: ScanSearch },
  { href: "/batch", label: "Batch Dataset Analysis", icon: Boxes },
  { href: "/metrics", label: "Evaluation Metrics", icon: BarChart3 },
  { href: "/history", label: "Prediction History", icon: History },
  { href: "/model", label: "Model Information", icon: Cpu },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function ThemeToggle() {
  const { mode, setMode } = useTheme();
  const opts: { m: ThemeMode; i: React.ElementType; l: string }[] = [{ m: "light", i: Sun, l: "Light" }, { m: "dark", i: Moon, l: "Dark" }, { m: "system", i: Monitor, l: "System" }];
  return (
    <div role="radiogroup" aria-label="Theme" className="flex rounded-lg border bg-card p-0.5">
      {opts.map(({ m, i: I, l }) => (
        <button key={m} role="radio" aria-checked={mode === m} aria-label={`${l} theme`} title={`${l} theme`} onClick={() => setMode(m)}
          className={cn("rounded-md p-1.5 transition", mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
          <I className="h-3.5 w-3.5" />
        </button>
      ))}
    </div>
  );
}

function NavList({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav className="flex flex-col gap-0.5 px-2" aria-label="Main">
      {NAV.map(({ href, label, icon: I }) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} onClick={onNavigate} title={collapsed ? label : undefined} aria-current={active ? "page" : undefined}
            className={cn("flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition", active ? "bg-primary/12 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground", collapsed && "justify-center px-0")}>
            <I className="h-4 w-4 shrink-0" />{!collapsed && <span className="truncate">{label}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
const Brand = ({ collapsed }: { collapsed?: boolean }) => (
  <div className={cn("flex items-center gap-2.5 px-4 py-4", collapsed && "justify-center px-0")}>
    <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><Leaf className="h-4 w-4" /></div>
    {!collapsed && <div className="leading-tight"><div className="text-sm font-semibold tracking-tight">AgriVision AI</div><div className="text-[10px] uppercase tracking-wider text-muted-foreground">Crop Analysis</div></div>}
  </div>
);

export function AppShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false); const [mobile, setMobile] = useState(false); const path = usePathname();
  useEffect(() => { try { setCollapsed(localStorage.getItem("agrivision.sidebar") === "1"); } catch {} }, []);
  useEffect(() => setMobile(false), [path]);
  const toggle = () => { setCollapsed(!collapsed); try { localStorage.setItem("agrivision.sidebar", collapsed ? "0" : "1"); } catch {} };
  const title = NAV.find((n) => (n.href === "/" ? path === "/" : path.startsWith(n.href)))?.label ?? "AgriVision AI";
  return (
    <>
      <BackgroundFx />
      <div className="relative z-10 flex min-h-screen">
        <aside className={cn("sticky top-0 hidden h-screen shrink-0 border-r bg-card/80 backdrop-blur md:block", collapsed ? "w-[60px]" : "w-60")}>
          <Brand collapsed={collapsed} /><NavList collapsed={collapsed} />
        </aside>
        {mobile && (
          <div className="fixed inset-0 z-40 md:hidden" onClick={() => setMobile(false)}>
            <div className="absolute inset-0 bg-black/50" />
            <aside className="absolute left-0 top-0 h-full w-64 bg-card shadow-xl" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between pr-3"><Brand /><button aria-label="Close menu" onClick={() => setMobile(false)}><X className="h-4 w-4" /></button></div>
              <NavList collapsed={false} onNavigate={() => setMobile(false)} />
            </aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur">
            <button className="rounded p-1.5 hover:bg-muted md:hidden" aria-label="Open menu" onClick={() => setMobile(true)}><Menu className="h-5 w-5" /></button>
            <button className="hidden rounded p-1.5 text-muted-foreground hover:bg-muted md:block" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={toggle}>
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
            <div className="min-w-0 flex-1 truncate text-sm font-medium"><span className="hidden text-muted-foreground sm:inline">AgriVision AI — Intelligent Crop Analysis<span className="mx-2">/</span></span>{title}</div>
            <ThemeToggle />
          </header>
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
          <footer className="px-6 pb-6 text-center text-[11px] text-muted-foreground">Research candidate model — outputs are model predictions, not validated agricultural diagnoses.</footer>
        </div>
      </div>
    </>
  );
}
