import { json, route } from "@/lib/api";
import { connectInstagramFlow, publicAccount } from "@/lib/instagram/accounts";

// Cola o token -> valida -> guarda criptografado. Projeto e conta têm de ser da organização.
// Token do login unificado (EAA) que enxerga mais de uma conta do Instagram: devolve 200 com
// `choose` (a lista, sem token) e a tela manda de novo com `igUserId`.
export const POST = route("org", async ({ org, body }) => {
  const b = await body();
  const r = await connectInstagramFlow(org, {
    project: String(b.project || ""),
    token: String(b.token || ""),
    accountId: b.accountId ? String(b.accountId) : undefined,
    igUserId: b.igUserId ? String(b.igUserId) : undefined,
  });
  if (r.choose) return json({ choose: r.choose }, 200);
  return json(publicAccount(r.account), 201);
});
