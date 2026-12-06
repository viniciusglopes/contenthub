"use client";

import { useState } from "react";
import { History } from "lucide-react";
import { type Step, input, when } from "./types";

/** Texto de uma etapa: editável, com quem/quando/qual IA e o histórico de versões (restaurar = volta para o campo). */
export default function StepText({ label, value, onChange, step, rows = 10, testid, placeholder }: { label: string; value: string; onChange: (v: string) => void; step?: Step; rows?: number; testid?: string; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const versions = step?.versions || [];
  const meta = step?.at ? `${step.source === "ia" ? `IA (${step.provider.replace(/^anthropic:/, "").replace(/^google:/, "").replace(/^openai:/, "")})` : "editado à mão"} · ${step.by || "?"} · ${when(step.at)}` : "";
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-xs text-gray-400">{label}</span>
        <span className="flex items-center gap-3 text-[11px] text-gray-500 min-w-0">
          {meta && <span className="truncate" title={meta}>{meta}</span>}
          {versions.length > 0 && (
            <button type="button" className="inline-flex items-center gap-1 text-gray-400 hover:text-gray-200 shrink-0" onClick={() => setOpen(!open)} aria-expanded={open} data-testid={testid ? `${testid}-historico` : undefined}>
              <History size={12} /> Histórico ({versions.length})
            </button>
          )}
        </span>
      </div>
      {open && (
        <ul className="border border-gray-800 rounded-lg divide-y divide-gray-800 max-h-56 overflow-auto">
          {versions.map((v, i) => (
            <li key={i} className="flex items-center gap-2 px-3 py-2 text-xs">
              <span className="text-gray-500 shrink-0 tabular-nums">{when(v.at)}</span>
              <span className="text-gray-500 shrink-0">{v.source === "ia" ? "IA" : "à mão"} · {v.by || "?"}</span>
              <span className="text-gray-300 truncate flex-1" title={v.text.slice(0, 400)}>{v.text.replace(/\s+/g, " ").slice(0, 140)}</span>
              <button type="button" className="text-gray-300 hover:text-white underline underline-offset-2 shrink-0" onClick={() => { onChange(v.text); setOpen(false); }}>Usar esta</button>
            </li>
          ))}
        </ul>
      )}
      <textarea className={`${input} font-[inherit] leading-relaxed`} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} data-testid={testid} />
    </div>
  );
}
