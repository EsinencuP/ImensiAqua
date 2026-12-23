"use client";

import { useId } from "react";
import type { Messages } from "@/lib/i18n";

type Props = {
  value: number;
  max: number;
  disabled: boolean;
  t: Messages;
  onChange: (value: number) => void;
};

const BOTTLE =
  "M64 8h32a4 4 0 0 1 4 4v12c0 12 40 14 40 38v110a16 16 0 0 1-16 16H36a16 16 0 0 1-16-16V62c0-24 40-26 40-38V12a4 4 0 0 1 4-4z";
const WAVE = "M-320 0q40-12 80 0t80 0t80 0t80 0t80 0t80 0t80 0t80 0V220H-320z";
const FULL_AT = 8;

function Step({ sign, label, disabled, onClick }: { sign: "minus" | "plus"; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      className="grid size-12 shrink-0 place-items-center rounded-full bg-control disabled:opacity-45"
      onClick={onClick}
    >
      <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
        <path d={sign === "plus" ? "M10 3v14M3 10h14" : "M3 10h14"} />
      </svg>
    </button>
  );
}

function CountInput({ id, value, disabled, className, onChange }: { id: string; value: number; disabled: boolean; className: string; onChange: (value: number) => void }) {
  return (
    <input
      id={id}
      inputMode="numeric"
      autoComplete="off"
      className={`rounded-xl bg-transparent text-center font-bold tabular-nums ${className}`}
      value={value}
      disabled={disabled}
      onFocus={(event) => event.target.select()}
      onChange={(event) => onChange(Number(event.target.value.replace(/\D/g, "").slice(0, 4)))}
    />
  );
}

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

export function WaterCounter({ value, max, disabled, t, onChange }: Props) {
  const id = useId();
  const set = (next: number) => onChange(clamp(next, max));
  const level = value === 0 ? 0 : 0.25 + 0.6 * (Math.min(value, FULL_AT) / FULL_AT);
  const surface = value === 0 ? 212 : 196 - level * 160;

  return (
    <div role="group" aria-labelledby={`${id}-label`} className="scene rounded-[1.75rem] px-5 pt-3.5 pb-4">
      <label id={`${id}-label`} htmlFor={id} className="block text-center font-semibold">{t.waterQuestion}</label>
      <div className="mt-3 flex items-center justify-center gap-4">
        <Step sign="minus" label={`${t.less}: ${t.waterQuestion}`} disabled={disabled || value <= 0} onClick={() => set(value - 1)} />
        <div className="relative w-36">
          <svg viewBox="0 0 160 192" className="block w-full" aria-hidden>
            <clipPath id={`${id}-bottle`}><path d={BOTTLE} /></clipPath>
            <path d={BOTTLE} fill="var(--glass)" />
            <g clipPath={`url(#${id}-bottle)`}>
              <path className="wave" d={WAVE} fill="var(--water-back)" style={{ transform: `translate(${(value % 4) * 40}px, ${surface - 7}px)` }} />
              <g className="wave" style={{ transform: `translate(${(value % 4) * -40 + 160}px, ${surface}px)` }}>
                <path d={WAVE} fill="var(--water)" />
              </g>
              <g className="wave" fill="#ffffff" opacity="0.85" style={{ transform: `translateY(${surface}px)` }}>
                <circle cx="42" cy="26" r="2.5" /><circle cx="118" cy="20" r="2" /><circle cx="126" cy="48" r="3" />
                <circle cx="36" cy="66" r="2" /><circle cx="108" cy="84" r="2.5" /><circle cx="52" cy="104" r="3" />
              </g>
            </g>
            <rect x="56" y="2" width="48" height="14" rx="5" fill="var(--outline)" />
          </svg>
          <CountInput id={id} value={value} disabled={disabled} className="absolute inset-x-3 top-[42%] h-16 text-5xl text-navy" onChange={set} />
        </div>
        <Step sign="plus" label={`${t.more}: ${t.waterQuestion}`} disabled={disabled || value >= max} onClick={() => set(value + 1)} />
      </div>
    </div>
  );
}

export function EmptiesCounter({ value, max, disabled, t, onChange }: Props) {
  const id = useId();
  const set = (next: number) => onChange(clamp(next, max));

  return (
    <div role="group" aria-labelledby={`${id}-label`} className="flex items-center gap-3 rounded-[1.75rem] bg-mist py-4 pr-4 pl-5">
      <label id={`${id}-label`} htmlFor={id} className="flex-1 leading-snug font-semibold">{t.emptiesQuestion}</label>
      <div className="flex items-center">
        <Step sign="minus" label={`${t.less}: ${t.emptiesQuestion}`} disabled={disabled || value <= 0} onClick={() => set(value - 1)} />
        <CountInput id={id} value={value} disabled={disabled} className="h-12 w-13 text-2xl" onChange={set} />
        <Step sign="plus" label={`${t.more}: ${t.emptiesQuestion}`} disabled={disabled || value >= max} onClick={() => set(value + 1)} />
      </div>
    </div>
  );
}
