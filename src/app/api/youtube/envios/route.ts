import { json, route } from "@/lib/api";
import { createUpload, uploadOptions } from "@/lib/google/uploads";
import { audit } from "@/lib/orgs";
import { clientIp } from "@/lib/session";

// Envios de um cartão (?video=), vídeos da biblioteca e o canal que vai receber.
export const GET = route("org", async ({ org, req }) => json(await uploadOptions(org, req.nextUrl.searchParams.get("video"))));

// Envia ao canal, SEMPRE privado: { video, asset, title, description, tags, madeForKids, synthetic, channelId, confirm: true, again? }.
export const POST = route("owner", async ({ org, session, req, body }) => {
  const u = await createUpload({ org, userId: session!.userId, name: session!.user?.name || "" }, await body());
  await audit({ action: "youtube.envio_pedido", actor: session!.user, organization: org, target: u._id, ip: clientIp(req) });
  return json(u, 201);
});
