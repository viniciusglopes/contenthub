import { type Result, send } from "@/components/http";

export interface Step { text: string; data: any; source: string; provider: string; promptVersion: string; at: string | null; by: string; versions: { text: string; at: string; by: string; source: string }[] } // eslint-disable-line @typescript-eslint/no-explicit-any
export interface Candidate { _id: string; niche: string; factors: Record<string, { score: number | null; why: string }>; total: number | null; verdict: string; enter: boolean | null; risk: string; angle: string; cpm: string; competitors: string[]; at: string | null; by: string }
export interface CompVideo { videoId: string; title: string; views: number | null; duration: string; publishedAt: string; thumbnail: string; asset: string | null }
export interface Channel {
  _id: string; project: string; candidates: Candidate[]; niche: string; nicheScore: number | null; risk: string; angle: string;
  competitor: { name: string; url: string; channelId: string; subscribers: number | null; source: string; fetchedAt: string | null; gap: string; videos: CompVideo[] };
  competitorStep: Step; name: string; positioning: string; tone: string[]; toneAvoid: string; audience: string; series: { premise: string; formula: string }; identityStep: Step;
  keywords: string[]; keywordsStep: Step; perWeek: number; days: string[]; startDate: string; narration: string; rules: string; calendarStep: Step;
  ficha: string; progress: { done: number; total: number; missing: string[] }; videoCounts?: Record<string, number>;
}
export interface Video {
  _id: string; channel: string; project: string; day: number | null; date: string; week: number | null; workingTitle: string; format: string; keyword: string; role: string; purpose: string; order: number; status: string; chosenTitle: string;
  steps: Record<"titulos" | "gancho" | "roteiro" | "thumbnail", Step>; checklist: Record<string, boolean>; checklistBy: string; checklistAt: string | null; missing: string[];
}
export interface GenOut { needsConfirm?: boolean; message?: string; channel?: Channel; videos?: Video[]; video?: Video; provider?: string; warnings?: string[] }

export const input = "block w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-100 mt-1";
export const primary = "inline-flex items-center justify-center gap-1.5 bg-brand-500 text-brand-ink px-4 py-2 rounded-lg font-semibold text-sm hover:bg-brand-400 transition disabled:opacity-60";
export const btn = "inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm border border-gray-700 text-gray-200 hover:bg-gray-800 disabled:opacity-50 whitespace-nowrap";

async function post(url: string, body: Record<string, unknown>): Promise<Result<GenOut>> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 401) return send<GenOut>("POST", url, body); // send leva ao login
    const data = await res.json().catch(() => null);
    if (res.status === 409 && data?.needsConfirm) return { ok: false, status: 409, data, error: "" };
    if (!res.ok) return { ok: false, status: res.status, data: null, error: data?.error || "Não deu certo. Tente de novo.", field: data?.field };
    return { ok: true, status: res.status, data, error: "" };
  } catch {
    return { ok: false, status: 0, data: null, error: "Sem conexão com o servidor. Tente de novo." };
  }
}
/** Pedido de geração com IA: se passar do valor de confirmação (409 needsConfirm), pergunta o custo e manda de novo com confirm. */
export async function generate(url: string, body: Record<string, unknown>): Promise<Result<GenOut>> {
  const first = await post(url, body);
  if (first.status !== 409 || !first.data?.needsConfirm) return first;
  if (!window.confirm(first.data.message || "Confirmar a geração?")) return { ok: false, status: 409, data: null, error: "" };
  return post(url, { ...body, confirm: true });
}

export const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às") : "";
