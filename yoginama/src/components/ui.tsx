import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
const base =
  "inline-flex items-center justify-center gap-2 rounded-full px-5 min-h-11 font-medium text-[1rem] transition-colors disabled:opacity-50 disabled:cursor-not-allowed no-underline";
const variants: Record<Variant, string> = {
  primary: "bg-brand text-brand-ink hover:brightness-110",
  secondary: "border-2 border-brand text-ink bg-surface hover:bg-bg",
  ghost: "text-ink hover:bg-surface underline-offset-4 hover:underline",
  danger: "bg-danger text-white hover:brightness-110",
};

export function Button({ variant = "primary", className = "", ...props }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button className={`${base} ${variants[variant]} ${className}`} {...props} />;
}

export function ButtonLink({ variant = "primary", className = "", ...props }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={`${base} ${variants[variant]} ${className}`} {...props} />;
}

export function Card({ className = "", children, ...props }: ComponentProps<"div">) {
  return (
    <div className={`rounded-2xl border border-line bg-surface p-5 shadow-[0_1px_0_rgba(0,0,0,0.03)] ${className}`} {...props}>
      {children}
    </div>
  );
}

type Tone = "neutral" | "ready" | "production" | "keep" | "modify" | "skip" | "brand" | "free";
const tones: Record<Tone, string> = {
  neutral: "bg-bg text-muted border-line",
  ready: "bg-[#e3f1e5] text-[#1f5129] border-[#b9dcbf]",
  production: "bg-[#f6ead2] text-[#6b4a00] border-[#e6cf9f]",
  keep: "bg-[#e3f1e5] text-[#1f5129] border-[#b9dcbf]",
  modify: "bg-[#fbecc8] text-[#6b4a00] border-[#ecd08b]",
  skip: "bg-[#f8dcd6] text-[#7f1f12] border-[#eab5aa]",
  brand: "bg-brand text-brand-ink border-transparent",
  free: "bg-[#e6eef8] text-[#1d4374] border-[#bcd0ea]",
};

export function Badge({ tone = "neutral", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-sm font-medium ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function PageTitle({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>{title}</h1>
        {sub ? <p className="mt-1 max-w-2xl text-muted">{sub}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">
      <p className="font-serif text-xl text-maroon">{title}</p>
      {children ? <div className="mt-2">{children}</div> : null}
    </div>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function formatINR(cents: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(cents / 100);
}

export function formatMinutes(sec: number | null | undefined) {
  if (!sec) return "";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function Mark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path d="M8 42V24a16 16 0 0 1 32 0v18" fill="none" stroke="var(--saffron)" strokeWidth="3" />
      <circle cx="24" cy="21" r="4" fill="var(--maroon)" />
      <path d="M14 38c3-8 7-11 10-11s7 3 10 11z" fill="var(--maroon)" />
      <path d="M6 42h36" stroke="var(--maroon)" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
