import { json, route } from "@/lib/api";
import { archiveTheme, updateTheme } from "@/lib/radar/service";

// Edita o tema { name?, query?, lang?, region?, active? }. DELETE só tira da tela: nada é apagado.
export const PUT = route("org", async ({ org, params, body }) => json(await updateTheme(org, params.id, await body())));
export const DELETE = route("org", async ({ org, params }) => json(await archiveTheme(org, params.id)));
