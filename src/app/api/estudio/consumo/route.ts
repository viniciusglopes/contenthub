import { json, route } from "@/lib/api";
import { consumption, refreshReadings } from "@/lib/studio/consumo";
import ApiCredential from "@/models/ApiCredential";
import { HouseCredential } from "@/models/Platform";

// CONSUMO DE CADA CHAVE, depois de consultar (de graça, com cache de 5 minutos) os provedores que
// informam cota ou saldo. A tela já abre com a contagem de /api/estudio/chaves; isto só atualiza.
// As chaves da casa somam todos os clientes: só o administrador, fora do "entrar como".
export const GET = route("org", async ({ org, session }) => {
  const admin = session!.isAdmin && !session!.impersonating;
  await Promise.all([refreshReadings(org), admin ? refreshReadings(null) : null]);
  const use = await consumption(org, await ApiCredential.find({ organization: org }).lean());
  return json({ use, house: admin ? await consumption(null, await HouseCredential.find({}).lean()) : null });
});
