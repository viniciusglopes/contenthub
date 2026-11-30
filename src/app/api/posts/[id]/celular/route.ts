import { json, route } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { projectOf } from "@/lib/instagram/data";
import { buildCaption } from "@/lib/instagram/publish";
import { mediaPath } from "@/lib/media/store";
import { mobileVideo, promoteMobileDue } from "@/lib/mobile";
import Post from "@/models/Post";

/* eslint-disable @typescript-eslint/no-explicit-any */

// PÁGINA "POSTAR PELO CELULAR" (/postar/<id>): o vídeo para baixar/compartilhar (a versão só com a
// voz quando existe), a legenda pronta (legenda + hashtags) e a situação. Só a organização da sessão.
export const GET = route("org", async ({ org, params, id }) => {
  const postId = id(params.id, "Post");
  await promoteMobileDue(org);
  const post: any = await Post.findOne({ _id: postId, organization: org }).populate(projectOf(org));
  if (!post) throw notFound("Post");
  const { asset, voiceOnly } = await mobileVideo(org, post);
  const e = post.externalIds instanceof Map ? Object.fromEntries(post.externalIds) : post.externalIds || {};
  return json({
    _id: String(post._id), title: post.title, format: post.format, status: post.status, publishMode: post.publishMode || "api",
    scheduledDate: post.scheduledDate, scheduledTime: post.scheduledTime, publishAt: post.publishAt,
    project: post.project ? { _id: String(post.project._id), name: post.project.name, icon: post.project.icon, color: post.project.color } : null,
    caption: buildCaption({ title: post.title, caption: post.caption, hashtags: post.hashtags, format: post.format, platforms: post.platforms, status: post.status, mediaUrls: [] }),
    video: asset ? { url: mediaPath(org, asset.file), bytes: asset.bytes, durationMs: asset.durationMs, name: `${String(post.title || "reel").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40).toLowerCase() || "reel"}.mp4`, voiceOnly } : null,
    approved: Boolean(post.approval?.at),
    mobile: {
      readyAt: post.mobile?.readyAt || null, postedAt: post.mobile?.postedAt || null, postedByName: post.mobile?.postedByName || "",
      matchPending: Boolean(post.mobile?.matchPending), matchedAt: post.mobile?.matchedAt || null, matchNote: post.mobile?.matchNote || "",
    },
    permalink: e.instagramPermalink || "",
  });
});
