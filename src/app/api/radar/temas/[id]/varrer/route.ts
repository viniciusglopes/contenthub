import { json, route } from "@/lib/api";
import { scanNow } from "@/lib/radar/service";

export const maxDuration = 300;

// "Varrer agora": YouTube, TikTok e Instagram do tema. Uma fonte que falha não derruba as outras.
export const POST = route("org", async ({ org, params }) => json(await scanNow(org, params.id)));
