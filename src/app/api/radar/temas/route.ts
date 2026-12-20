import { json, route } from "@/lib/api";
import { createTheme, listThemes } from "@/lib/radar/service";

// RADAR DE VIRAIS: temas do projeto (?project=) com o estado das fontes, e criação { project, name, query, lang, region }.
export const GET = route("org", async ({ org, req }) => json(await listThemes(org, req.nextUrl.searchParams.get("project"))));
export const POST = route("org", async ({ org, body }) => json(await createTheme(org, await body()), 201));
