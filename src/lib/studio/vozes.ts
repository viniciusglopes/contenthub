// VOZES DA NUVEM: Azure Speech e Google Cloud Text-to-Speech (arquivo puro: tela e servidor).
// O catálogo vem de voices-catalog.json, gerado por scripts/vozes-nuvem.mjs a partir das listas
// oficiais (Azure: GET <região>.tts.speech.microsoft.com/cognitiveservices/voices/list;
// Google: GET texttospeech.googleapis.com/v1/voices). Só os idiomas dos canais: pt-BR e espanhol.
// A prévia de cada voz é gerada UMA VEZ (estudio/vozes/<provedor>-<voz>.mp3) e servida como
// arquivo: ouvir não gasta cota. Quando o provedor falha ou a cota acaba, a narração cai no
// edge-tts com a voz gratuita mais parecida (mesmo idioma e gênero).

import catalog from "./voices-catalog.json";
import { VOICES } from "./cenas-spec";

export type CloudProvider = "azure" | "google";
export type VoiceKind = "padrao" | "hd" | "nova";
export interface CloudVoice { provider: CloudProvider; id: string; name: string; locale: string; gender: "M" | "F"; kind: VoiceKind; variant: string; styles: string[]; preview: boolean }

export const CLOUD_VOICES = catalog.voices as CloudVoice[];
export const VOICES_CHECKED = catalog.checkedAt;
export const CLOUD_LOCALES = ["pt-BR", "es-MX", "es-US", "es-ES"] as const;
export const LOCALE_LABEL: Record<string, string> = { "pt-BR": "Português (Brasil)", "es-MX": "Espanhol (México)", "es-US": "Espanhol (EUA, neutro)", "es-ES": "Espanhol (Espanha)" };
export const KIND_LABEL: Record<VoiceKind, string> = { padrao: "Padrão", hd: "HD", nova: "Nova" };
export const KIND_HINT: Record<VoiceKind, string> = {
  padrao: "voz neural padrão",
  hd: "voz HD (Azure Dragon, Google Chirp ou Studio): mais natural",
  nova: "geração nova (Azure MAI-Voice), em prévia na Microsoft",
};

/**
 * Provedores: serviço da chave (Hub de IA › Chaves de IA) e cota grátis mensal padrão em caracteres.
 * Azure F0: 500 mil caracteres por mês (página de preços do Azure Speech). Google: a cota grátis
 * muda por tipo de voz (Standard/WaveNet maior, Neural2/Chirp 3 HD menor); usamos 1 milhão como
 * padrão conservador. Os dois valores podem ser trocados no campo "Cota mensal" da chave.
 */
export const PROVIDERS: Record<CloudProvider, { label: string; service: string; freeChars: number }> = {
  azure: { label: "Azure", service: "azure", freeChars: 500_000 },
  google: { label: "Google", service: "googletts", freeChars: 1_000_000 },
};
export const providerOfService = (service: string): CloudProvider | null => (service === "azure" ? "azure" : service === "googletts" ? "google" : null);
export const AZURE_FREE_CHARS = PROVIDERS.azure.freeChars;
export const QUOTA_WARN = 0.8;

export const PREVIEW_TEXT = {
  pt: "Olá! Esta é uma prévia da minha voz. Posso narrar os vídeos do seu canal com calma e clareza.",
  es: "¡Hola! Esta es una muestra de mi voz. Puedo narrar los videos de tu canal con calma y claridad.",
} as const;
export const previewText = (locale: string) => (locale.startsWith("es") ? PREVIEW_TEXT.es : PREVIEW_TEXT.pt);

export const isCloudProvider = (p: unknown): p is CloudProvider => p === "azure" || p === "google";
export const cloudVoiceOf = (provider: unknown, id: string): CloudVoice | null => CLOUD_VOICES.find((v) => v.provider === provider && v.id === id) || null;
/** Nome de arquivo da prévia: provedor + voz, sem ":" nem ".". */
export const slugOf = (provider: CloudProvider, id: string) => `${provider}-${id.replace(":", "__").replace(/\./g, "-")}`;
export const SLUG_RE = /^(azure|google)-[A-Za-z]{2}-[A-Za-z]{2}-[A-Za-z0-9_-]{1,70}$/;
export const voiceBySlug = (slug: string) => CLOUD_VOICES.find((v) => slugOf(v.provider, v.id) === slug) || null;
export const previewUrl = (v: Pick<CloudVoice, "provider" | "id">) => `/api/estudio/vozes/previa/${slugOf(v.provider, v.id)}`;
export const voiceLabel = (v: CloudVoice) => `${v.name}${v.variant ? ` (${v.variant})` : ""}`;
/** Chirp HD do Google não aceita tom (pitch) nem SSML completo. */
export const acceptsPitch = (v: CloudVoice) => !(v.provider === "google" && /Chirp/.test(v.id)) && v.kind !== "nova";

const EDGE_FALLBACK: Record<string, { M: string; F: string }> = {
  "pt-BR": { M: "pt-BR-AntonioNeural", F: "pt-BR-FranciscaNeural" },
  "es-MX": { M: "es-MX-JorgeNeural", F: "es-MX-DaliaNeural" },
  "es-US": { M: "es-US-AlonsoNeural", F: "es-US-PalomaNeural" },
  "es-ES": { M: "es-ES-AlvaroNeural", F: "es-ES-ElviraNeural" },
};
/** Voz gratuita do edge-tts usada quando a nuvem não responde: a mesma, se existir lá; senão a do idioma e gênero. */
export function edgeFallback(provider: unknown, id: string): string {
  if (provider === "azure" && VOICES.some((v) => v.id === id)) return id;
  const v = cloudVoiceOf(provider, id);
  const pair = EDGE_FALLBACK[v?.locale || "pt-BR"] || EDGE_FALLBACK["pt-BR"];
  return v?.gender === "F" ? pair.F : pair.M;
}

export interface QuotaState { used: number; limit: number; pct: number; level: "ok" | "alerta" | "esgotada" }
export function quotaState(used: number, limit: number, fallback: number = AZURE_FREE_CHARS): QuotaState {
  const lim = limit > 0 ? limit : fallback;
  const pct = used / lim;
  return { used, limit: lim, pct: Math.round(pct * 1000) / 10, level: pct >= 1 ? "esgotada" : pct >= QUOTA_WARN ? "alerta" : "ok" };
}
export function quotaText(q: QuotaState, provider: CloudProvider = "azure"): string {
  const p = PROVIDERS[provider].label;
  const n = (v: number) => v.toLocaleString("pt-BR");
  if (q.level === "esgotada") return `${p}: a cota grátis do mês acabou (${n(q.used)} de ${n(q.limit)} caracteres). Os vídeos com voz do ${p} seguem com a voz gratuita do edge-tts até o mês virar.`;
  if (q.level === "alerta") return `${p}: ${n(q.pct)}% da cota grátis do mês já foi usada (${n(q.used)} de ${n(q.limit)} caracteres). Em 100%, os vídeos passam para a voz gratuita do edge-tts.`;
  return `${p}: ${n(q.used)} de ${n(q.limit)} caracteres da cota grátis usados no mês (${n(q.pct)}%).`;
}
