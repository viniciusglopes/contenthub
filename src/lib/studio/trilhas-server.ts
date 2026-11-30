import { stat } from "node:fs/promises";
import path from "node:path";
import type { Types } from "mongoose";
import { FriendlyError } from "@/lib/errors";
import { orgDir } from "@/lib/media/store";
import MediaAsset from "@/models/MediaAsset";
import type { TemplateSettings } from "./cenas-spec";
import { studioDir } from "./engine";
import { type Track, pickTrack, styleOf, trackOf } from "./trilhas";

/* eslint-disable @typescript-eslint/no-explicit-any */

// Arquivos da biblioteca de trilhas (estudio/trilhas/<id>.mp3 e previa/<id>.mp3). O nome do arquivo
// sai SEMPRE do catálogo (id conferido), nunca do navegador.
export async function trackFile(id: string, preview = false): Promise<string | null> {
  const t = trackOf(id);
  if (!t) return null;
  const file = path.join(studioDir(), "trilhas", ...(preview ? ["previa"] : []), `${t.id}.mp3`);
  const info = await stat(file).catch(() => null);
  return info?.isFile() && info.size > 1000 ? file : null;
}

export interface MusicPlan {
  /** o que vai para o motor (op render, campo "trilha"); null = sem trilha da biblioteca/cliente */
  trilha: { path: string; volume: number; duck_db: number; loop: [number, number] | null; normalizar: boolean } | null;
  /** pad sintetizado antigo */
  pad: boolean;
  track: Track | null;
  /** texto para as notas do post */
  label: string;
}

/**
 * Decide a trilha de UM vídeo. `voiceOnly` (modo "postar pelo celular") = sem trilha nenhuma: a música
 * entra no aplicativo do Instagram. Faixa sumida ou áudio do cliente apagado = erro claro (não toca
 * outra coisa no lugar).
 */
export async function planMusic(org: Types.ObjectId, s: TemplateSettings, seed: string, voiceOnly = false): Promise<MusicPlan> {
  const m = s.music;
  if (voiceOnly) return { trilha: null, pad: false, track: null, label: "Sem trilha (só voz): a música é escolhida no aplicativo do Instagram." };
  if (!m.on) return { trilha: null, pad: false, track: null, label: "Sem trilha." };
  if (m.source === "sintetizada") return { trilha: null, pad: true, track: null, label: "Trilha: pad sintetizado na hora, sem direito autoral." };
  const base = { volume: m.volume, duck_db: m.duckDb };
  if (m.source === "minha") {
    const a: any = await MediaAsset.findOne({ organization: org, _id: m.asset, kind: "audio" }).lean();
    if (!a) throw new FriendlyError("A trilha enviada para este padrão não existe mais. Envie de novo ou escolha uma da biblioteca em Padrões de vídeo.", 409, "trilha");
    return { trilha: { path: path.join(orgDir(org), a.file), loop: null, normalizar: true, ...base }, pad: false, track: null, label: `Trilha: enviada pelo cliente (${m.assetName || a.originalName || "arquivo próprio"}); o direito de uso é de quem enviou.` };
  }
  const track = m.source === "faixa" ? trackOf(m.track) : pickTrack(m.style, seed);
  if (!track) throw new FriendlyError(m.source === "faixa" ? "A faixa escolhida não está na biblioteca. Escolha outra em Padrões de vídeo." : `Nenhuma faixa no estilo "${styleOf(m.style)?.label || m.style}".`, 409, "trilha");
  const file = await trackFile(track.id);
  if (!file) throw new FriendlyError("O arquivo da trilha não está no servidor. Avise o suporte.", 500, "trilha");
  return { trilha: { path: file, loop: [track.loopStartS, track.loopEndS], normalizar: false, ...base }, pad: false, track, label: `Trilha: "${track.title}" (${styleOf(track.style)?.label || track.style}, ${track.bpm} bpm), original Vínculo Digital, sem direito autoral de terceiros.` };
}
