import { json, route } from "@/lib/api";
import { refreshNumbers } from "@/lib/google/numbers";

// Atualiza os números do canal ligado: { project }. Com menos de 10 minutos devolve os guardados.
export const POST = route("org", async ({ org, body }) => json(await refreshNumbers(org, (await body()).project)));
