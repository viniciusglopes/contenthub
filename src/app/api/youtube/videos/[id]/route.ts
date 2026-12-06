import { json, route } from "@/lib/api";
import { deleteVideo, updateVideo } from "@/lib/youtube/service";

// Editar um vídeo: campos da linha, texto das etapas (com histórico), título escolhido, checklist e situação.
// "pronto" só passa com o checklist de monetização inteiro e o roteiro escrito (409 com o que falta).
export const PUT = route("org", async ({ org, params, body, session }) => json(await updateVideo({ org, userId: session!.userId, name: session!.user?.name || "" }, params.id, await body())));

export const DELETE = route("org", async ({ org, params }) => json(await deleteVideo(org, params.id)));
