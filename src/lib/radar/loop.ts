import { nowMs } from "@/lib/clock";
import { connectDB } from "@/lib/mongodb";
import Organization from "@/models/Organization";
import { scanDaily } from "./service";

// LAÇO DA VARREDURA DIÁRIA. DESLIGADO por padrão: só trabalha com RADAR_DIARIO=true (confere a cada volta).
// A partir das 6h de Brasília; cada tema ligado roda uma vez por dia. A vez é tomada no banco, então dois
// servidores no ar ao mesmo tempo (troca de versão) não varrem o mesmo tema duas vezes.
export const radarDailyDue = (now: number = nowMs()): boolean => process.env.RADAR_DIARIO === "true" && new Date(now - 3 * 3_600_000).getUTCHours() >= 6;

export async function radarRoutine(): Promise<number> {
  if (!radarDailyDue()) return 0;
  await connectDB();
  let n = 0;
  for (const o of await Organization.find({ active: true }).select("_id").sort({ createdAt: 1 }).lean()) {
    try {
      n += await scanDaily(o._id as Parameters<typeof scanDaily>[0]);
    } catch (e) {
      console.error("[radar] rotina:", e instanceof Error ? e.name : "erro");
    }
  }
  return n;
}

let timer = false;
let busy = false;
export function startRadarLoop(): void {
  if (timer) return;
  timer = true;
  setInterval(() => {
    if (busy) return;
    busy = true;
    void radarRoutine().catch((e) => console.error("[radar] laço:", e instanceof Error ? e.name : "erro")).finally(() => { busy = false; });
  }, 10 * 60_000).unref?.();
}
