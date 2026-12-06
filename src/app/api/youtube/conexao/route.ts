import { type Ctx, json, route } from "@/lib/api";
import { SESSION_COOKIE } from "@/lib/auth";
import { FriendlyError } from "@/lib/errors";
import { OAUTH_COOKIE, STATE_TTL_MS, connectionState, disconnect, startConnect } from "@/lib/google/connection";
import { audit } from "@/lib/orgs";
import { clientIp } from "@/lib/session";

const actor = ({ org, session, req }: Ctx) => ({ org, userId: session!.userId, name: session!.user?.name || "", session: req.cookies.get(SESSION_COOKIE)?.value || "" });

// Canal do YouTube ligado ao projeto (?project=): situação, números guardados e autorização esperando confirmação.
export const GET = route("org", async (ctx) => json(await connectionState(actor(ctx), ctx.req.nextUrl.searchParams.get("project"))));

// "Conectar com Google": { project, aceite: true } -> { url } da autorização (o navegador vai para lá).
export const POST = route("owner", async (ctx) => {
  const b = await ctx.body();
  if (b.aceite !== true) throw new FriendlyError("Leia e aceite a Política de Privacidade e os Termos do YouTube para continuar.", 400, "aceite");
  const { url, nonce } = await startConnect(actor(ctx), b.project);
  await audit({ action: "youtube.autorizacao_iniciada", actor: ctx.session!.user, organization: ctx.org, target: String(b.project), ip: clientIp(ctx.req), meta: { aceitouPrivacidade: true } });
  const res = json({ url });
  res.cookies.set(OAUTH_COOKIE, nonce, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/youtube/conexao", maxAge: STATE_TTL_MS / 1000 });
  return res;
});

// Desconectar: revoga no Google e apaga token e dados do canal. ?so_aqui=1 apaga mesmo sem resposta do Google.
export const DELETE = route("owner", async ({ org, req, session }) => {
  const q = req.nextUrl.searchParams;
  const r = await disconnect(org, q.get("project"), q.get("so_aqui") === "1");
  await audit({ action: "youtube.desconectado", actor: session!.user, organization: org, target: String(q.get("project")), ip: clientIp(req), meta: { revogadoNoGoogle: r.revoked } });
  return json({ revoked: r.revoked });
});
