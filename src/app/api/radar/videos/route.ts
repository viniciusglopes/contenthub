import { json, route } from "@/lib/api";
import { listVideos } from "@/lib/radar/service";

// Ranking (?project=&tema=&rede=&dias=&min=&ordem=) ou roteiros guardados (&salvos=1).
export const GET = route("org", async ({ org, req }) => {
  const q = req.nextUrl.searchParams;
  return json(await listVideos(org, { project: q.get("project"), tema: q.get("tema"), rede: q.get("rede"), dias: q.get("dias"), min: q.get("min"), ordem: q.get("ordem"), salvos: q.get("salvos") }));
});
