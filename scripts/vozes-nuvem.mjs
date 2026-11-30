#!/usr/bin/env node
// VOZES DA NUVEM (Azure Speech e Google Cloud Text-to-Speech): catálogo e prévias.
//
//   catálogo  -> src/lib/studio/voices-catalog.json   (as duas listas oficiais, só pt-BR e espanhol)
//   prévias   -> estudio/vozes/<provedor>-<voz>.mp3    (UMA por voz, texto curto e neutro)
//
//   AZURE_SPEECH_KEY=... AZURE_SPEECH_REGION=eastus GOOGLE_TTS_API_KEY=... node scripts/vozes-nuvem.mjs catalogo
//   ... node scripts/vozes-nuvem.mjs previas [--force] [--provider azure|google] [--locale pt-BR]
//
// As chaves vêm SÓ do ambiente e vão só no cabeçalho; nunca são impressas. Ouvir a prévia na tela
// não gasta cota. A rota de administrador POST /api/admin/vozes faz o mesmo no servidor (pasta de mídia).

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CATALOG = path.join(ROOT, "src/lib/studio/voices-catalog.json");
const OUT = path.join(ROOT, "estudio/vozes");
const LOCALES = ["pt-BR", "es-MX", "es-US", "es-ES"];
const KINDS = ["padrao", "hd", "nova"];
// mesmo texto de src/lib/studio/vozes.ts (PREVIEW_TEXT)
const TEXT = {
  pt: "Olá! Esta é uma prévia da minha voz. Posso narrar os vídeos do seu canal com calma e clareza.",
  es: "¡Hola! Esta es una muestra de mi voz. Puedo narrar los videos de tu canal con calma y claridad.",
};
const textOf = (locale) => (locale.startsWith("es") ? TEXT.es : TEXT.pt);

const AZ_KEY = process.env.AZURE_SPEECH_KEY || "";
const AZ_REGION = process.env.AZURE_SPEECH_REGION || "";
const G_KEY = process.env.GOOGLE_TTS_API_KEY || "";
const azBase = () => `https://${AZ_REGION}.tts.speech.microsoft.com/cognitiveservices`;
const G_BASE = "https://texttospeech.googleapis.com/v1";
const slugOf = (provider, id) => `${provider}-${id.replace(":", "__").replace(/\./g, "-")}`;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Azure
function azKind(v) {
  if (/MAI-Voice/i.test(v.ShortName)) return "nova";
  if (/Dragon/i.test(v.ShortName) || v.VoiceType === "NeuralHD") return "hd";
  return "padrao";
}
function azVariant(v) {
  const suffix = v.ShortName.split(":")[1] || "";
  if (suffix) return suffix.replace(/Neural$/, "").replace(/^Dragon(HD)?/, (m) => (m === "DragonHD" ? "Dragon HD " : "Dragon ")).replace(/MAI-Voice-([\d.]+)(-Flash)?/, (_, n, f) => `MAI-Voice ${n}${f ? " Flash" : ""}`).trim();
  if (/Multilingual/.test(v.ShortName)) return "Multilíngue";
  return "";
}
const azName = (v) => String(v.LocalName || v.DisplayName).replace(/\s+(Multilingual|multilíngue)$/i, "").replace(/\s+(Dragon|MAI-Voice).*$/i, "").trim();
async function azureList() {
  const res = await fetch(`${azBase()}/voices/list`, { headers: { "Ocp-Apim-Subscription-Key": AZ_KEY } });
  if (!res.ok) throw new Error(`Azure, lista de vozes: HTTP ${res.status}`);
  return (await res.json()).filter((v) => LOCALES.includes(v.Locale)).map((v) => ({ provider: "azure", id: v.ShortName, name: azName(v), locale: v.Locale, gender: v.Gender === "Female" ? "F" : "M", kind: azKind(v), variant: azVariant(v), styles: v.StyleList || [], preview: v.Status !== "GA" }));
}
async function azureSynth(v) {
  const text = textOf(v.locale);
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="http://www.w3.org/2001/mstts" xml:lang="${v.locale}"><voice name="${v.id}">${esc(text)}</voice></speak>`;
  for (let t = 0; t < 4; t++) {
    const res = await fetch(`${azBase()}/v1`, { method: "POST", headers: { "Ocp-Apim-Subscription-Key": AZ_KEY, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "contenthub-vozes" }, body: ssml });
    if (res.ok) return { audio: Buffer.from(await res.arrayBuffer()), chars: text.length };
    if (res.status === 429 || res.status >= 500) { await sleep(2000 * (t + 1)); continue; }
    throw new Error(`HTTP ${res.status}`);
  }
  throw new Error("limite de pedidos (429) persistente");
}

// ---------- Google
// pt-BR-Chirp3-HD-Achernar | es-US-Chirp-HD-D | pt-BR-Neural2-A | es-ES-Wavenet-B | es-US-Studio-B ...
function gParse(name) {
  const rest = name.slice(6);
  const chirp = /^(Chirp3?)-HD-(.+)$/.exec(rest);
  if (chirp) return { name: chirp[2], variant: chirp[1] === "Chirp3" ? "Chirp 3 HD" : "Chirp HD", kind: "hd" };
  const m = /^([A-Za-z0-9]+)-([A-Z0-9]+)$/.exec(rest);
  const tier = m ? m[1] : rest;
  return { name: m ? `${tier} ${m[2]}` : rest, variant: "", kind: tier === "Studio" ? "hd" : "padrao" };
}
async function googleList() {
  const out = [];
  for (const loc of LOCALES) {
    const res = await fetch(`${G_BASE}/voices?languageCode=${loc}`, { headers: { "X-Goog-Api-Key": G_KEY } });
    if (!res.ok) throw new Error(`Google, lista de vozes: HTTP ${res.status}`);
    for (const v of (await res.json()).voices || []) {
      if (v.languageCodes?.[0] !== loc) continue; // es-MX devolve as de es-US: ficam só uma vez
      const p = gParse(v.name);
      out.push({ provider: "google", id: v.name, name: p.name, locale: loc, gender: v.ssmlGender === "FEMALE" ? "F" : "M", kind: p.kind, variant: p.variant, styles: [], preview: false });
    }
  }
  return out;
}
async function googleSynth(v) {
  const text = textOf(v.locale);
  for (let t = 0; t < 4; t++) {
    const res = await fetch(`${G_BASE}/text:synthesize`, { method: "POST", headers: { "X-Goog-Api-Key": G_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ input: { text }, voice: { languageCode: v.locale, name: v.id }, audioConfig: { audioEncoding: "MP3", sampleRateHertz: 24000 } }) });
    if (res.ok) return { audio: Buffer.from((await res.json()).audioContent || "", "base64"), chars: text.length };
    if (res.status === 429 || res.status >= 500) { await sleep(2000 * (t + 1)); continue; }
    throw new Error(`HTTP ${res.status}`);
  }
  throw new Error("limite de pedidos (429) persistente");
}

async function catalogo() {
  const prev = existsSync(CATALOG) ? JSON.parse(readFileSync(CATALOG, "utf8")) : { voices: [] };
  const keep = (p) => prev.voices.filter((v) => v.provider === p);
  const az = AZ_KEY && /^[a-z0-9]{3,30}$/.test(AZ_REGION) ? await azureList() : (console.log("sem chave do Azure: mantém a lista anterior"), keep("azure"));
  const g = G_KEY ? await googleList() : (console.log("sem chave do Google: mantém a lista anterior"), keep("google"));
  const list = [...az, ...g].sort((a, b) => LOCALES.indexOf(a.locale) - LOCALES.indexOf(b.locale) || a.provider.localeCompare(b.provider) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  writeFileSync(CATALOG, JSON.stringify({ checkedAt: new Date().toISOString().slice(0, 10), voices: list }, null, 1) + "\n");
  const by = {};
  for (const v of list) by[`${v.provider} ${v.locale}`] = (by[`${v.provider} ${v.locale}`] || 0) + 1;
  console.log(`catálogo: ${list.length} vozes`, by);
}

async function previas(force, provider, locale) {
  const { voices } = JSON.parse(readFileSync(CATALOG, "utf8"));
  mkdirSync(OUT, { recursive: true });
  let made = 0, chars = 0, skipped = 0;
  const fails = [];
  for (const v of voices) {
    if ((provider && v.provider !== provider) || (locale && v.locale !== locale)) continue;
    if (v.provider === "azure" ? !AZ_KEY : !G_KEY) { skipped++; continue; }
    const file = path.join(OUT, `${slugOf(v.provider, v.id)}.mp3`);
    if (!force && existsSync(file) && statSync(file).size > 1000) { skipped++; continue; }
    try {
      const r = v.provider === "azure" ? await azureSynth(v) : await googleSynth(v);
      if (r.audio.length < 1000) throw new Error("áudio vazio");
      writeFileSync(file, r.audio);
      made++; chars += r.chars;
    } catch (e) { fails.push(`${v.provider} ${v.id}: ${e.message}`); }
    await sleep(350); // Azure F0: 20 pedidos por minuto de folga
  }
  console.log(`prévias: ${made} geradas (${chars} caracteres), ${skipped} puladas, ${fails.length} falharam`);
  for (const f of fails) console.log("  falhou", f);
}

const [cmd, ...rest] = process.argv.slice(2);
const opt = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : ""; };
if (cmd === "catalogo") await catalogo();
else if (cmd === "previas") await previas(rest.includes("--force"), opt("--provider"), opt("--locale"));
else { console.error("uso: vozes-nuvem.mjs catalogo | previas [--force] [--provider azure|google] [--locale pt-BR]"); process.exit(2); }
