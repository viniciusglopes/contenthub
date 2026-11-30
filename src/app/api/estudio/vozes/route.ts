import { json, route } from "@/lib/api";
import { cloudStatus } from "@/lib/studio/tts-cloud";
import { previewCoverage } from "@/lib/studio/vozes-server";
import { VOICES_CHECKED, quotaText } from "@/lib/studio/vozes";

// VOZES: o catálogo vai junto com a tela (arquivo puro); aqui só o que depende da conta, POR
// PROVEDOR (Azure, Google): se há chave (própria ou da casa), região e a cota grátis do mês
// (avisos de 80% e 100%).
export const GET = route("org", async ({ org }) => {
  const providers = await Promise.all((["azure", "google"] as const).map(async (p) => {
    const st = await cloudStatus(org, p);
    return { ...st, quotaText: st.quota ? quotaText(st.quota, p) : "" };
  }));
  const cov = previewCoverage();
  return json({ providers, checkedAt: VOICES_CHECKED, previews: { total: cov.total, ready: cov.ready } });
});
