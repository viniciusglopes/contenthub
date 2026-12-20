// Roda uma vez quando o servidor sobe. Liga o laço da fila do Estúdio: é ele que retoma os
// trabalhos de Reel que estavam no meio quando o servidor reiniciou (ver src/lib/studio/jobs.ts).
// STUDIO_LOOP=0 desliga todos os laços (fica só a rota /api/estudio/worker com CRON_TOKEN).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.STUDIO_LOOP === "0" || !process.env.MONGODB_URI) return;
  const { startLoop } = await import("@/lib/studio/jobs");
  startLoop();
  // Automações do direct: o laço só trabalha com AUTOMACOES_ENABLED=true (confere a cada volta).
  const { startAutomationLoop } = await import("@/lib/automations/engine");
  startAutomationLoop();
  // CRM: avisos dos formulários da Meta; só trabalha com CRM_LEAD_ADS_ENABLED=true.
  const { startLeadAdsLoop } = await import("@/lib/crm/leadads");
  startLeadAdsLoop();
  // YouTube: retoma envios pedidos pela pessoa e confere as autorizações do Google. Nunca cria envio sozinho.
  const { startYoutubeLoop } = await import("@/lib/google/uploads");
  startYoutubeLoop();
  // Radar de Virais: varredura diária dos temas; só trabalha com RADAR_DIARIO=true.
  const { startRadarLoop } = await import("@/lib/radar/loop");
  startRadarLoop();
}
