import { json, route } from "@/lib/api";
import { saveScript } from "@/lib/radar/service";

// Guarda o roteiro editado à mão { script }.
export const PUT = route("org", async ({ org, params, body, session }) => json(await saveScript({ org, userId: session!.userId, name: session!.user?.name || "" }, params.id, (await body()).script)));
