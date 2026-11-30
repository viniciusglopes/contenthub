import type { Types } from "mongoose";
import { nowMs } from "@/lib/clock";
import { FriendlyError, notFound } from "@/lib/errors";
import { formatDateTimeBR } from "@/lib/instagram/dates";
import { audit } from "@/lib/orgs";
import type { Session } from "@/lib/session";
import { InstagramMedia } from "@/models/InstagramMedia";
import MediaAsset from "@/models/MediaAsset";
import Post from "@/models/Post";

/* eslint-disable @typescript-eslint/no-explicit-any */

// MODO "POSTAR PELO CELULAR" (escolher o áudio em alta no app do Instagram).
//   aprovado/agendado (publishMode "celular") --horário--> "mobile" (pronto para postar pelo celular)
//   --"Marcar como publicado" (qualquer pessoa da equipe)--> "posted" + matchPending
//   --próxima sincronização acha a mídia no perfil--> externalIds.instagram + permalink
// O agendador NUNCA chama a API do Instagram para esses posts (scheduler.ts filtra publishMode).
// AVISO NO HORÁRIO: o ContentHub não tem canal externo (sem e-mail/WhatsApp/Telegram). O aviso é a
// fila "Para postar pelo celular" em Aprovações, com contador no menu. `mobile.notifiedAt` fica null
// e `pendingNotifications()` devolve o que falta avisar: é o ponto para ligar um aviso externo depois.

type Org = Types.ObjectId;

/** Janela para casar "marquei como publicado" com a mídia que apareceu no perfil. */
export const MATCH_BEFORE_MS = 12 * 3_600_000;
export const MATCH_AFTER_MS = 3 * 3_600_000;
export const MATCH_GIVE_UP_MS = 7 * 86_400_000;

const pushHistory = (type: string, by: string, note: string, at: Date) => ({ history: { $each: [{ at, type, by, note }], $slice: -60 } });

/** Posts "celular" aprovados cujo horário chegou viram "pronto para postar pelo celular". Idempotente. */
export async function promoteMobileDue(org: Org, now: number = nowMs()): Promise<number> {
  const due: any[] = await Post.find({ organization: org, status: "scheduled", publishMode: "celular", publishAt: { $lte: new Date(now) }, "approval.at": { $ne: null } }).select("_id title").limit(200).lean();
  let n = 0;
  for (const p of due) {
    const at = new Date(now);
    const r = await Post.findOneAndUpdate(
      { _id: p._id, organization: org, status: "scheduled", publishMode: "celular" },
      { $set: { status: "mobile", "mobile.readyAt": at, "mobile.notifiedAt": null }, $push: pushHistory("pronto_celular", "ContentHub", "Horário chegou: pronto para postar pelo celular", at) },
      { returnDocument: "after" }
    );
    if (!r) continue;
    n++;
    await audit({ action: "post.pronto_celular", organization: org, target: String(p._id), meta: { title: p.title } });
  }
  return n;
}

/** O que ainda não foi avisado por canal externo (não existe canal hoje; ver o topo do arquivo). */
export async function pendingNotifications(org: Org): Promise<any[]> {
  return Post.find({ organization: org, status: "mobile", "mobile.notifiedAt": null }).select("_id title project publishAt mobile.readyAt").lean();
}

export async function mobileCount(org: Org): Promise<number> {
  return Post.countDocuments({ organization: org, status: "mobile" });
}

/** "Marcar como publicado" do modo celular: qualquer pessoa da equipe; guarda quem e quando. */
export async function markPostedFromPhone(s: Session, postId: Types.ObjectId, input: { ip?: string; now?: number } = {}): Promise<any> {
  const org = s.orgId;
  const now = input.now ?? nowMs();
  const who = s.user?.name || s.user?.email || "Alguém";
  const post: any = await Post.findOne({ _id: postId, organization: org });
  if (!post) throw notFound("Post");
  if (post.publishMode !== "celular") throw new FriendlyError("Esse post sai pela publicação automática, não pelo celular.", 409);
  if (post.status === "posted") return post;
  if (!["mobile", "scheduled", "missed"].includes(post.status)) throw new FriendlyError("Esse post ainda não foi aprovado para postar.", 409);
  const at = new Date(now);
  const updated = await Post.findOneAndUpdate(
    { _id: postId, organization: org, status: { $in: ["mobile", "scheduled", "missed"] }, publishMode: "celular" },
    {
      $set: { status: "posted", "publish.publishedAt": at, "mobile.postedAt": at, "mobile.postedBy": s.user._id, "mobile.postedByName": who, "mobile.matchPending": true, "mobile.matchedAt": null, "mobile.matchNote": "" },
      $push: pushHistory("postado_celular", who, `Postado pelo celular em ${formatDateTimeBR(at)}`, at),
    },
    { returnDocument: "after" }
  );
  if (!updated) throw new FriendlyError("O post mudou de situação enquanto você olhava. Abra de novo.", 409);
  await audit({ action: "post.postado_celular", actor: s.user, organization: org, target: String(postId), ip: input.ip, meta: { title: post.title } });
  return updated;
}

const norm = (t: string) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
/** Quanto do começo da legenda do post aparece na legenda da mídia (0 a 1). */
export function captionScore(postCaption: string, mediaCaption: string): number {
  const a = norm(postCaption).split(" ").filter((w) => w.length > 2).slice(0, 12);
  if (!a.length) return 0;
  const b = new Set(norm(mediaCaption).split(" "));
  return a.filter((w) => b.has(w)).length / a.length;
}

/**
 * Depois da sincronização de uma conta: casa os posts "postados pelo celular" com a mídia que
 * apareceu no perfil (Reel/vídeo publicado perto da hora marcada, ainda sem post). Na dúvida entre
 * duas, vence a legenda mais parecida e depois a hora mais perto. Sem achar em 7 dias, desiste e anota.
 */
export async function matchMobilePosts(org: Org, account: { _id: Types.ObjectId; project: Types.ObjectId }, now: number = nowMs()): Promise<number> {
  const posts: any[] = await Post.find({ organization: org, project: account.project, status: "posted", "mobile.matchPending": true }).sort({ "mobile.postedAt": 1 }).limit(50);
  let matched = 0;
  for (const post of posts) {
    const at = new Date(post.mobile?.postedAt || post.publish?.publishedAt || now).getTime();
    const cands: any[] = await InstagramMedia.find({
      organization: org, account: account._id, post: null,
      timestamp: { $gte: new Date(at - MATCH_BEFORE_MS), $lte: new Date(at + MATCH_AFTER_MS) },
      $or: [{ productType: "REELS" }, { mediaType: "VIDEO" }, { kind: { $in: ["reel", "video"] } }],
    }).lean();
    const ranked = cands
      .map((m) => ({ m, score: captionScore(post.caption, m.caption || ""), dist: Math.abs(new Date(m.timestamp).getTime() - at) }))
      .sort((x, y) => y.score - x.score || x.dist - y.dist);
    const best = ranked[0];
    if (best && (best.score >= 0.3 || ranked.length === 1 || best.dist < 30 * 60_000)) {
      const ok = await InstagramMedia.updateOne({ _id: best.m._id, organization: org, post: null }, { $set: { post: post._id } });
      if (!ok.modifiedCount) continue;
      await Post.updateOne(
        { _id: post._id, organization: org },
        { $set: { "externalIds.instagram": best.m.igId, ...(best.m.permalink ? { "externalIds.instagramPermalink": best.m.permalink } : {}), "publish.publishedAt": best.m.timestamp, "mobile.matchPending": false, "mobile.matchedAt": new Date(now), "mobile.matchNote": `Achado no perfil: publicado em ${formatDateTimeBR(new Date(best.m.timestamp))}` } }
      );
      matched++;
    } else if (now - at > MATCH_GIVE_UP_MS) {
      await Post.updateOne({ _id: post._id, organization: org }, { $set: { "mobile.matchPending": false, "mobile.matchNote": "Não achei esse Reel no perfil em 7 dias de sincronização. As métricas dele não aparecem aqui." } });
    }
  }
  return matched;
}

/** O vídeo para postar pelo celular: a versão só com voz, se existir; senão o vídeo do post. */
export async function mobileVideo(org: Org, post: any): Promise<{ asset: any | null; voiceOnly: boolean }> {
  if (post.mobile?.voiceAsset) {
    const v: any = await MediaAsset.findOne({ organization: org, _id: post.mobile.voiceAsset, post: post._id }).lean();
    if (v) return { asset: v, voiceOnly: true };
  }
  const id = (post.media || [])[0];
  const a: any = id ? await MediaAsset.findOne({ organization: org, _id: id?._id ?? id }).lean() : null;
  return { asset: a, voiceOnly: false };
}
