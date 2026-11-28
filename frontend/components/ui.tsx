"use client";
import { AlertTriangle, CheckCircle2, ChevronDown, Info, Loader2, X, XCircle } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";

export function Card({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("card-surface", className)} {...p}>{children}</div>;
}
export function CardHeader({ title, description, action, className }: { title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-3 px-5 pt-4", className)}>
      <div className="min-w-0">
        <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}
export const CardBody = ({ className, children }: { className?: string; children: React.ReactNode }) => <div className={cn("p-5", className)}>{children}</div>;

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "outline" | "ghost" | "danger"; size?: "sm" | "md" | "lg"; loading?: boolean };
export function Button({ variant = "outline", size = "md", loading, className, children, disabled, ...p }: BtnProps) {
  const v = {
    primary: "bg-primary text-primary-foreground hover:opacity-90 shadow-sm",
    outline: "border bg-card hover:bg-muted",
    ghost: "hover:bg-muted",
    danger: "bg-danger text-white hover:opacity-90",
  }[variant];
  const s = { sm: "h-8 px-3 text-xs", md: "h-9 px-4 text-sm", lg: "h-11 px-6 text-sm" }[size];
  return (
    <button disabled={disabled || loading} className={cn("inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50", v, s, className)} {...p}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}{children}
    </button>
  );
}

export type Tone = "success" | "warning" | "danger" | "info" | "neutral";
const tones: Record<Tone, string> = {
  success: "bg-success/12 text-success", warning: "bg-warning/15 text-warning", danger: "bg-danger/12 text-danger",
  info: "bg-info/12 text-info", neutral: "bg-muted text-muted-foreground",
};
const toneIcon: Record<Tone, React.ElementType | null> = { success: CheckCircle2, warning: AlertTriangle, danger: XCircle, info: Info, neutral: null };
/** Status is always icon + text, never colour alone. */
export function Badge({ tone = "neutral", children, className, icon = true }: { tone?: Tone; children: React.ReactNode; className?: string; icon?: boolean }) {
  const I = toneIcon[tone];
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium", tones[tone], className)}>{icon && I && <I className="h-3 w-3" />}{children}</span>;
}

export function Skeleton({ className }: { className?: string }) { return <div className={cn("skeleton h-4 w-full", className)} />; }

export function Stat({ label, value, hint, tone, icon: Icon }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: Tone; icon?: React.ElementType }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between text-xs text-muted-foreground"><span>{label}</span>{Icon && <Icon className="h-4 w-4" />}</div>
      <div className={cn("mt-1.5 text-2xl font-semibold tabular-nums tracking-tight", tone && tones[tone].split(" ")[1])}>{value}</div>
      {hint && <div className="mt-1 text-[11px] leading-snug text-muted-foreground">{hint}</div>}
    </Card>
  );
}

export function EmptyState({ icon: Icon, title, text, action }: { icon: React.ElementType; title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 rounded-full bg-muted p-3"><Icon className="h-6 w-6 text-muted-foreground" /></div>
      <p className="text-sm font-medium">{title}</p>
      {text && <p className="mt-1 max-w-sm text-xs text-muted-foreground">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Callout({ tone = "info", title, children }: { tone?: Tone; title?: string; children: React.ReactNode }) {
  const I = toneIcon[tone] ?? Info;
  return (
    <div className={cn("flex gap-3 rounded-lg border p-3 text-sm", tone === "warning" && "border-warning/30 bg-warning/8", tone === "danger" && "border-danger/30 bg-danger/8", tone === "info" && "border-info/25 bg-info/8", tone === "success" && "border-success/30 bg-success/8", tone === "neutral" && "bg-muted")}>
      <I className={cn("mt-0.5 h-4 w-4 shrink-0", tones[tone].split(" ")[1])} />
      <div className="min-w-0 text-[13px] leading-relaxed">{title && <p className="mb-0.5 font-medium">{title}</p>}{children}</div>
    </div>
  );
}

export function Collapsible({ title, children, defaultOpen = false }: { title: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen); const id = useId();
  return (
    <div className="rounded-lg border">
      <button className="flex w-full items-center justify-between px-4 py-2.5 text-sm font-medium" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {title}<ChevronDown className={cn("h-4 w-4 transition", open && "rotate-180")} />
      </button>
      {open && <div id={id} className="border-t px-4 py-3">{children}</div>}
    </div>
  );
}

export function Dialog({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean; footer?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", k); ref.current?.focus();
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = ""; prev?.focus(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={cn("flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-card shadow-2xl outline-none sm:rounded-2xl", wide ? "sm:max-w-4xl" : "sm:max-w-md")}>
        <div className="flex items-center justify-between border-b px-5 py-3"><h2 className="text-sm font-semibold">{title}</h2><button aria-label="Close" onClick={onClose} className="rounded p-1 hover:bg-muted"><X className="h-4 w-4" /></button></div>
        <div className="overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, text, confirmLabel = "Confirm", danger }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; text: string; confirmLabel?: string; danger?: boolean }) {
  return (
    <Dialog open={open} onClose={onClose} title={title} footer={<><Button onClick={onClose}>Keep going</Button><Button variant={danger ? "danger" : "primary"} onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</Button></>}>
      <p className="text-sm text-muted-foreground">{text}</p>
    </Dialog>
  );
}

export function Progress({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}

export function Select({ value, onChange, options, label, className }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string; className?: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cn("h-9 max-w-full rounded-lg border bg-card px-2.5 text-xs", className)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Toast({ message, tone = "success", onDone }: { message: string | null; tone?: Tone; onDone: () => void }) {
  useEffect(() => { if (!message) return; const t = setTimeout(onDone, 3500); return () => clearTimeout(t); }, [message, onDone]);
  if (!message) return null;
  return <div role="status" className="fixed bottom-4 right-4 z-[60] animate-fade-up"><Callout tone={tone}>{message}</Callout></div>;
}

export function PageHeader({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>{description && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>}</div>
      {action}
    </div>
  );
}
export function ErrorState({ error, retry }: { error: { message: string }; retry?: () => void }) {
  return <Callout tone="danger" title="Something went wrong"><p>{error.message}</p>{retry && <Button size="sm" className="mt-2" onClick={retry}>Retry</Button>}</Callout>;
}
