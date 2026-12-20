import { json, route } from "@/lib/api";
import { generate } from "@/lib/radar/service";

export const maxDuration = 300;

// IA sob clique: { etapa: "porque" | "roteiro", confirm? }. Acima do valor de confirmação responde 409 { needsConfirm }.
export const POST = route("org", async ({ org, params, body, session }) => {
  const b = await body();
  const r = await generate({ org, userId: session!.userId, name: session!.user?.name || "" }, params.id, String(b.etapa || ""), b.confirm === true);
  return json(r, r.needsConfirm ? 409 : 200);
});
