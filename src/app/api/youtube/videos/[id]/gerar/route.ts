import { json, route } from "@/lib/api";
import { generateVideoStep } from "@/lib/youtube/service";

export const maxDuration = 300;

// IA de uma etapa do vídeo: { etapa: "titulos" | "gancho" | "roteiro" | "thumbnail", confirm? }.
export const POST = route("org", async ({ org, params, body, session }) => {
  const b = await body();
  const r = await generateVideoStep({ org, userId: session!.userId, name: session!.user?.name || "" }, params.id, String(b.etapa || ""), b);
  return json(r, r.needsConfirm ? 409 : 200);
});
