import { json, route } from "@/lib/api";
import { generateChannelStep } from "@/lib/youtube/service";

export const maxDuration = 300;

// IA de uma etapa do canal: { etapa: "nicho" | "concorrente" | "identidade" | "palavras" | "calendario", niche?, confirm? }.
// Acima do valor de confirmação responde 409 { needsConfirm, message } e só gera com confirm: true.
export const POST = route("org", async ({ org, params, body, session }) => {
  const b = await body();
  const r = await generateChannelStep({ org, userId: session!.userId, name: session!.user?.name || "" }, params.id, String(b.etapa || ""), b);
  return json(r, r.needsConfirm ? 409 : 200);
});
