import type { RadarNetwork, SourceStatus } from "@/lib/radar/spec";

export interface SourceT { status: SourceStatus | ""; message: string; found: number; at: string | null }
export interface ThemeT { _id: string; project: string; name: string; query: string; lang: string; region: string; active: boolean; lastScanAt: string | null; scanning: boolean; nextManualAt: string | null; sources: Record<RadarNetwork, SourceT> }
export interface RadarState { themes: ThemeT[]; youtube: boolean; monid: { configured: boolean; usd: number; capUsd: number; calls: number }; daily: boolean }
export interface TextT { text: string; provider: string; edited: boolean; at: string | null; by: string; post: string | null }
export interface RadarVideoT {
  _id: string; theme: string; network: RadarNetwork; title: string; author: string; url: string; thumbnail: string; followers: number | null; views: number; likes: number | null; comments: number | null;
  seconds: number | null; publishedAt: string | null; measuredAt: string; ratio: number | null; age: number | null; perDay: number | null; why: TextT | null; script: TextT | null;
}

const short = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
export const fmtN = (v: number) => short.format(v).replace(/\u00a0/g, " ");
export const fmtRatio = (r: number) => `${r.toLocaleString("pt-BR", { maximumFractionDigits: r >= 10 ? 0 : 1 })}×`;
export const fmtAge = (d: number | null) => (d == null ? "data não informada" : d < 1 ? "hoje" : d < 2 ? "há 1 dia" : `há ${Math.floor(d)} dias`);
export const fmtSecs = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
