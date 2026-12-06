import { json, route } from "@/lib/api";
import { deleteChannel, getChannel, updateChannel } from "@/lib/youtube/service";

// Um canal: ficha, nichos, concorrente, identidade, palavras-chave, calendário e os vídeos.
export const GET = route("org", async ({ org, params }) => json(await getChannel(org, params.id)));

// Salvar a ficha (um botão) e as edições à mão dos textos das etapas.
export const PUT = route("org", async ({ org, params, body, session }) => json(await updateChannel({ org, userId: session!.userId, name: session!.user?.name || "" }, params.id, await body())));

export const DELETE = route("owner", async ({ org, params }) => json(await deleteChannel(org, params.id)));
