import { json, route } from "@/lib/api";
import { setTemplateVoice } from "@/lib/studio/cenas";

// "Usar no canal": { project, template?, voice: { name, rate, pitch, style } } grava a voz do Azure
// no padrão de vídeo do projeto (o escolhido ou o principal; sem padrão, cria um).
export const POST = route("org", async ({ org, body, id, session }) => {
  const b = await body();
  return json(await setTemplateVoice(org, id(b.project, "Projeto"), b, session!.user._id));
});
