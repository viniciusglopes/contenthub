import { json, route } from "@/lib/api";
import { trackFile } from "@/lib/studio/trilhas-server";
import { TRACKS, TRACKS_LICENSE, TRACKS_LICENSE_NOTE, TRACK_STYLES } from "@/lib/studio/trilhas";

// BIBLIOTECA DE TRILHAS: o catálogo (igual para todos os clientes) e quais arquivos estão no servidor.
export const GET = route("org", async () => {
  const ready = await Promise.all(TRACKS.map(async (t) => Boolean(await trackFile(t.id)) && Boolean(await trackFile(t.id, true))));
  return json({
    styles: TRACK_STYLES, license: TRACKS_LICENSE, licenseNote: TRACKS_LICENSE_NOTE,
    tracks: TRACKS.map((t, i) => ({ ...t, ready: ready[i] })),
  });
});
