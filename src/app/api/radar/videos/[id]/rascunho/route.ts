import { json, route } from "@/lib/api";
import { scriptToDraft } from "@/lib/radar/service";

// O roteiro vira um post em rascunho no calendário do projeto.
export const POST = route("org", async ({ org, params, session }) => json(await scriptToDraft({ org, userId: session!.userId, name: session!.user?.name || "" }, params.id), 201));
