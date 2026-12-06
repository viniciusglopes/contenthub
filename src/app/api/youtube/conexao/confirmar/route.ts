import { json, route } from "@/lib/api";
import { SESSION_COOKIE } from "@/lib/auth";
import { confirmConnect } from "@/lib/google/connection";
import { audit } from "@/lib/orgs";
import { clientIp } from "@/lib/session";

// "É este canal?": { pendente, aceitar: true } grava a conexão; aceitar: false revoga e descarta.
export const POST = route("owner", async ({ org, session, req, body }) => {
  const b = await body();
  const r = await confirmConnect({ org, userId: session!.userId, name: session!.user?.name || "", session: req.cookies.get(SESSION_COOKIE)?.value || "" }, b.pendente, b.aceitar === true);
  if (r.connected) await audit({ action: "youtube.conectado", actor: session!.user, organization: org, target: r.project, ip: clientIp(req) });
  return json({ connected: r.connected });
});
