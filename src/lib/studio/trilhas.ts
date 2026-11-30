// BIBLIOTECA DE TRILHAS PRÓPRIAS (arquivo puro: tela e servidor).
// As faixas são compostas e sintetizadas por script (estudio/trilhas/gerar.py, numpy + ffmpeg), sem
// samples nem obra de terceiros: licença "original Vínculo Digital". Ficam no repositório
// (estudio/trilhas/<id>.mp3 e estudio/trilhas/previa/<id>.mp3), iguais para todos os clientes: NÃO
// são dado de organização. O catálogo (trilhas-catalog.json) traz estilo, andamento, tom, duração,
// trecho que repete sem emenda (loop) e a loudness MEDIDA de cada arquivo (-16 LUFS).

import catalog from "./trilhas-catalog.json";

export interface TrackStyle { id: string; label: string }
export interface Track {
  id: string; title: string; style: string; description: string; bpm: number; key: string;
  durationS: number; loopStartS: number; loopEndS: number; lufs: number; truePeakDb: number;
  bytes: number; previewBytes: number; sha256: string;
}

export const TRACK_STYLES = catalog.styles as TrackStyle[];
export const TRACKS = catalog.tracks as Track[];
export const TRACKS_LICENSE = catalog.license as string;
export const TRACKS_LICENSE_NOTE = (catalog as { licenseNote?: string }).licenseNote || "";

export const TRACK_ID_RE = /^[a-z]{3,14}-\d{2}$/;
export const trackOf = (id: unknown): Track | null => (typeof id === "string" && TRACK_ID_RE.test(id) ? TRACKS.find((t) => t.id === id) || null : null);
export const styleOf = (id: unknown): TrackStyle | null => TRACK_STYLES.find((s) => s.id === id) || null;
export const tracksOfStyle = (style: string) => TRACKS.filter((t) => t.style === style);
export const trackUrl = (id: string) => `/api/estudio/trilhas/${id}`;
export const trackPreviewUrl = (id: string) => `/api/estudio/trilhas/${id}?previa=1`;
export const trackLabel = (t: Track) => `${t.title} · ${styleOf(t.style)?.label || t.style} · ${t.bpm} bpm · ${Math.round(t.durationS)} s`;

/** Estilo sugerido para cada tema de base do padrão (impacto = motivacional; sereno = reflexiva/fé). */
export const PRESET_STYLE: Record<string, string> = { impacto: "motivacional", sereno: "reflexiva" };

/**
 * Faixa usada num vídeo quando o padrão escolhe só o ESTILO: sorteio fixo pela semente (o id do
 * trabalho), então o mesmo vídeo refeito usa a mesma faixa e vídeos diferentes variam.
 */
export function pickTrack(style: string, seed: string): Track | null {
  const list = tracksOfStyle(style);
  if (!list.length) return null;
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return list[h % list.length];
}

/** Volume da trilha: "volume" é o nível nas PAUSAS (ganho linear sobre a faixa a -16 LUFS, a mesma loudness da voz). */
export const dbOf = (gain: number) => (gain <= 0 ? -Infinity : Math.round(20 * Math.log10(gain) * 10) / 10);
/** Nível sob a fala: o menor entre o das pausas e "duck" dB abaixo da voz. */
export const underVoiceDb = (volume: number, duckDb: number) => Math.min(dbOf(volume), -duckDb);
