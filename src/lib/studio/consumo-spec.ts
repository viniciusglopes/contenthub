// CONSUMO DE CADA API (arquivo puro: serve ao servidor e à tela).
import type { LimitLevel } from "./areas";

/** Pedidos (inclusive os que falharam), o que foi consumido por unidade e o custo. */
export interface Count { calls: number; failed: number; limited: number; units: Record<string, number>; brl: number }
export interface QuotaT { id: string; service: string; house: boolean; label: string; used: number; limit: number; unit: string; level: LimitLevel; source: "provedor" | "contagem"; at: string | null }
export interface KeyUse { today: Count; month: Count; since: string; dayOf: string; quotas: QuotaT[]; text: string; readAt: string | null; stale: boolean }
export const emptyCount = (): Count => ({ calls: 0, failed: 0, limited: 0, units: {}, brl: 0 });

/** Leitura guardada do provedor (cabeçalho da resposta ou consulta gratuita). */
export interface ReadItem { label: string; used: number; limit: number; unit: string; resetsAt: number | null }
export interface Reading { items: ReadItem[]; text?: string }

const n = (v: number) => Math.round(v).toLocaleString("pt-BR");
const one: Record<string, string> = { tokens: "token", caracteres: "caractere", imagens: "imagem", segundos: "segundo" };
export const unitsText = (u: Record<string, number>) => Object.entries(u).filter(([k, v]) => k && v > 0).map(([k, v]) => `${n(v)} ${Math.round(v) === 1 ? one[k] || k : k}`).join(" · ");
export const countText = (c: Count) => [`${n(c.calls)} ${c.calls === 1 ? "pedido" : "pedidos"}`, unitsText(c.units)].filter(Boolean).join(" · ");
export const failText = (c: Count) => [c.failed ? `${n(c.failed)} ${c.failed === 1 ? "falha" : "falhas"}` : "", c.limited ? `${n(c.limited)} por limite do provedor` : ""].filter(Boolean).join(", ");
export const quotaText = (q: QuotaT) => `${q.unit === "US$" ? `US$ ${q.used.toFixed(2)} de ${q.limit.toFixed(2)}`.replace(/\./g, ",") : `${n(q.used)} de ${n(q.limit)} ${q.unit}`}`;

/** Começo do "hoje" num fuso (a cota de cada provedor vira num horário). */
export function dayStart(tz: string, now: number): Date {
  const parts = (ms: number) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(ms).map((p) => [p.type, Number(p.value)]));
  const offset = (ms: number) => { const p = parts(ms); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000; };
  const p = parts(now);
  const wall = Date.UTC(p.year, p.month - 1, p.day);
  // duas passadas: no dia em que o horário de verão muda, o deslocamento da meia-noite é outro
  return new Date(wall - offset(wall - offset(now)));
}
/** "2m59.56s", "7.66s", "1h2m" (cabeçalhos do Groq) em milissegundos. */
export function durationMs(v: string | null): number | null {
  const m = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?(?:([\d.]+)ms)?$/.exec(String(v || ""));
  return v && m ? Number(m[1] || 0) * 86_400_000 + Number(m[2] || 0) * 3_600_000 + Number(m[3] || 0) * 60_000 + Number(m[4] || 0) * 1000 + Number(m[5] || 0) : null;
}
