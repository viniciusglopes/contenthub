/* eslint-disable @typescript-eslint/no-explicit-any */
import { FriendlyError } from "@/lib/errors";
import type { RadarNetwork } from "./spec";

// Resposta de cada fonte -> um formato só (arquivo puro). Campo que a fonte não trouxe fica null.
// Formato conferido com respostas reais de 20/12/2026 (scrapecreators, pela Monid).

export interface Found {
  network: RadarNetwork; videoId: string; title: string; caption: string; author: string; url: string; thumbnail: string;
  followers: number | null; views: number; likes: number | null; comments: number | null; seconds: number | null; publishedAt: Date | null;
}

const int = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");
const firstLine = (t: string) => (t.split("\n").map((l) => l.trim()).find(Boolean) || "").slice(0, 200);
const date = (v: number | string | null | undefined) => {
  const d = new Date(v ?? NaN);
  return Number.isFinite(d.getTime()) ? d : null;
};
const list = (v: unknown, where: string): any[] => {
  if (!Array.isArray(v)) throw new FriendlyError(`A resposta do ${where} mudou de formato. Avise o suporte.`, 502);
  return v;
};

export function fromTiktok(out: any): Found[] {
  return list(out?.search_item_list, "TikTok").flatMap((a): Found[] => {
    const id = String(a?.aweme_id || "");
    const user = txt(a?.author?.unique_id, 60);
    const views = int(a?.statistics?.play_count);
    // anúncio vem misturado na busca (is_ad, região "FAKE-AD" ou perfil marcado como anúncio)
    if (!/^\d{5,25}$/.test(id) || !/^[\w.]{1,40}$/.test(user) || views == null || a.is_ad || a.region === "FAKE-AD" || a.author?.is_ad_fake) return [];
    const caption = txt(a.desc, 2000);
    return [{
      network: "tiktok", videoId: id, title: firstLine(caption) || "(sem legenda)", caption, author: `@${user}`, url: `https://www.tiktok.com/@${user}/video/${id}`, thumbnail: "",
      followers: int(a.author?.follower_count) || null, views, likes: int(a.statistics?.digg_count), comments: int(a.statistics?.comment_count),
      seconds: int(a.video?.duration) ? Math.round(a.video.duration / 1000) : null, publishedAt: a.create_time ? date(Number(a.create_time) * 1000) : null,
    }];
  });
}

export function fromInstagram(out: any): Found[] {
  return list(out?.reels, "Instagram").flatMap((a): Found[] => {
    const code = String(a?.shortcode || "");
    const views = int(a?.video_play_count) ?? int(a?.video_view_count);
    if (!/^[\w-]{5,40}$/.test(code) || views == null || a.is_ad) return [];
    const caption = txt(a.caption, 2000);
    return [{
      network: "instagram", videoId: code, title: firstLine(caption) || "(sem legenda)", caption, author: a.owner?.username ? `@${txt(a.owner.username, 60)}` : "", url: `https://www.instagram.com/reel/${code}/`, thumbnail: "",
      followers: int(a.owner?.follower_count) || null, views, likes: int(a.like_count), comments: int(a.comment_count),
      seconds: int(a.video_duration), publishedAt: date(a.taken_at),
    }];
  });
}
