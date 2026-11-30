import { existsSync } from "node:fs";
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { mediaDir } from "@/lib/media/store";
import type { Cred } from "./chain";
import { studioDir } from "./engine";
import { azureSpeak, googleSpeak } from "./providers";
import { CLOUD_VOICES, type CloudProvider, SLUG_RE, previewText, slugOf, voiceBySlug } from "./vozes";

// PRÉVIAS DAS VOZES DA NUVEM (Azure, Google): geradas UMA VEZ por voz e servidas como arquivo.
//   1) <MEDIA_DIR>/_vozes/<provedor>-<voz>.mp3  (regeradas pela rota de administrador, no volume)
//   2) estudio/vozes/<provedor>-<voz>.mp3       (scripts/vozes-nuvem.mjs, versionadas no repositório)
// Ouvir não chama o Azure. O nome do arquivo sai do catálogo, nunca do navegador.

const houseDir = () => path.join(mediaDir(), "_vozes");

export async function findPreview(slug: string): Promise<string | null> {
  if (!SLUG_RE.test(slug) || !voiceBySlug(slug)) return null;
  for (const dir of [houseDir(), path.join(studioDir(), "vozes")]) {
    const file = path.join(dir, `${slug}.mp3`);
    const info = await stat(file).catch(() => null);
    if (info?.isFile() && info.size > 500) return file;
  }
  return null;
}

export function previewCoverage(): { total: number; ready: number; missing: string[] } {
  const dirs = [houseDir(), path.join(studioDir(), "vozes")];
  const missing = CLOUD_VOICES.filter((v) => !dirs.some((d) => existsSync(path.join(d, `${slugOf(v.provider, v.id)}.mp3`)))).map((v) => `${v.provider}:${v.id}`);
  return { total: CLOUD_VOICES.length, ready: CLOUD_VOICES.length - missing.length, missing };
}

/** (Re)gera as prévias de UM provedor com a chave da casa. `force` refaz as que já existem; `locale` limita a um idioma. */
export async function regeneratePreviews(provider: CloudProvider, cred: Cred, o: { force?: boolean; locale?: string; ids?: string[] } = {}) {
  await mkdir(houseDir(), { recursive: true });
  let made = 0, chars = 0, skipped = 0;
  const failed: string[] = [];
  for (const v of CLOUD_VOICES) {
    if (v.provider !== provider) continue;
    if (o.locale && v.locale !== o.locale) continue;
    if (o.ids?.length && !o.ids.includes(v.id)) continue;
    const slug = slugOf(v.provider, v.id);
    const file = path.join(houseDir(), `${slug}.mp3`);
    if (!o.force && (await findPreview(slug))) { skipped++; continue; }
    const text = previewText(v.locale);
    try {
      const audio = await (provider === "azure" ? azureSpeak : googleSpeak)(cred, { voice: v.id, text }, AbortSignal.timeout(30_000));
      await writeFile(`${file}.tmp`, audio);
      await rename(`${file}.tmp`, file);
      made++; chars += text.length;
    } catch {
      failed.push(v.id);
    }
    await new Promise((r) => setTimeout(r, 350)); // Azure F0: no máximo 20 pedidos por minuto
  }
  return { made, chars, skipped, failed };
}
