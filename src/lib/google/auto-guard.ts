/* eslint-disable @typescript-eslint/no-explicit-any */
import { nowMs } from "@/lib/clock";
import Project from "@/models/Project";

// ES-0369: checagens da publicação automática que o executor de envio (uploads.ts) também usa.
// Arquivo separado para não criar import circular entre uploads.ts e auto.ts.

/** Interruptor geral do servidor: sem YT_AUTO_PUBLISH_ENABLED=true nenhuma política vale. */
export const autoGlobalOn = () => process.env.YT_AUTO_PUBLISH_ENABLED === "true";

/** Folga mínima entre começar a mandar o arquivo e o horário de publicação. */
export const START_MARGIN_MS = 60 * 60_000;

/** Motivo para NÃO abrir a sessão de envio de um envio automático, ou "" se pode. */
export async function autoStartProblem(u: any, now = nowMs()): Promise<string> {
  if (u.block) return "Publicação barrada antes do envio. Nada foi enviado.";
  if (!autoGlobalOn()) return "A publicação automática está desligada no servidor. Nada foi enviado.";
  const p: any = await Project.findOne({ organization: u.organization, _id: u.project }).select("ytAuto active").lean();
  if (!p?.active || p.ytAuto?.enabled !== true) return "A publicação automática foi desligada neste projeto. Nada foi enviado.";
  if (!u.publishAt) return "Envio automático sem horário de publicação. Nada foi enviado.";
  // a prévia sai só com o vídeo no YouTube: se o envio não terminou até a hora da prévia, não publica
  if (u.previewAt && now >= new Date(u.previewAt).getTime()) return "O envio não terminou antes da hora da prévia: para dar tempo de barrar, nada foi publicado. Agende de novo com outro horário.";
  if (new Date(u.publishAt).getTime() - now < START_MARGIN_MS) return "Faltava menos de 1 hora para o horário de publicação: o envio não começou (o YouTube publicaria na hora). Escolha outro horário.";
  return "";
}
