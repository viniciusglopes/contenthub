import { nowMs } from "@/lib/clock";
import { type Reading, durationMs } from "./consumo-spec";
import { type Purpose, clipSeconds, costUsd, modelSpec, tokensOf } from "./catalog";

/* eslint-disable @typescript-eslint/no-explicit-any */

// ADAPTADORES DOS PROVEDORES DE IA. Só transportam: montam o pedido, leem a resposta e
// classificam o erro. Escritos pela documentação oficial lida em 12/10/2026
// (docs/estudio-provedores.md); até esta entrega NENHUM foi chamado de verdade, porque não
// existe chave cadastrada. Toda saída é tratada como dado e conferida por quem chama.
// A chave vai só em cabeçalho; nunca em endereço, registro ou mensagem de erro.

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
let override: FetchFn | null = null;
/** Os testes trocam a rede inteira do Estúdio por um simulador. */
export function setStudioFetch(fn: FetchFn | null): void {
  override = fn;
}
export const studioFetch: FetchFn = (url, init) => (override ? override(url, init) : fetch(url, init));

export type ErrorKind = "chave" | "saldo" | "limite" | "tempo" | "rede" | "recusado" | "invalido" | "provedor" | "minuto" | "dia" | "modelo" | "grande" | "cortado" | "vazio" | "privacidade";
export class ProviderError extends Error {
  kind: ErrorKind;
  /** cota informada na resposta e tokens gastos antes da falha, quando o provedor conta */
  limits?: Reading;
  used?: { inTokens: number; outTokens: number };
  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.name = "ProviderError";
    this.kind = kind;
  }
}

export interface Key { service: string; apiKey: string; model: string; extra?: Record<string, string>; free?: boolean }

/** O que um erro HTTP quer dizer. 429 diz se foi o limite do minuto ou do dia quando o provedor informa. */
export function classify(status: number, raw: string): ErrorKind {
  const b = raw.toLowerCase();
  if (status === 429) {
    if (/insufficient_quota|insufficient credit|credit balance/.test(b)) return "saldo";
    if (/per[\s_-]?day|\(?\b(rpd|tpd)\b|daily/.test(b)) return "dia";
    if (/per[\s_-]?min|\(?\b(rpm|tpm)\b/.test(b)) return "minuto";
    return "limite";
  }
  if (status === 413 || (status === 400 && /context.?length|maximum context|too large|too many tokens/.test(b))) return "grande";
  if ((status === 404 || status === 403) && /data policy|privacy/.test(b)) return "privacidade";
  if (status === 410 || ((status === 404 || status === 400) && /model.{0,80}(not.?found|not exist|decommission|deprecat|no longer|retired|unavailable)|function.{0,120}not found|model_not_found|no endpoints found/.test(b))) return "modelo";
  return status === 402 || /insufficient|credit|quota|billing|balance|saldo|payment/.test(b) ? "saldo"
    : status === 401 || status === 403 ? "chave"
    : status === 408 ? "tempo"
    : status >= 500 ? "provedor"
    : "recusado";
}

async function http(url: string, init: RequestInit & { signal?: AbortSignal }, as: "json" | "bytes" = "json", seen?: (h: Headers) => Reading | undefined): Promise<any> {
  let res: Response;
  try {
    res = await studioFetch(url, init);
  } catch (e) {
    throw new ProviderError((e as any)?.name === "AbortError" || (e as any)?.name === "TimeoutError" ? "tempo" : "rede", "sem resposta do provedor");
  }
  if (!res.ok) {
    const err = new ProviderError(classify(res.status, (await res.text().catch(() => "")).slice(0, 6000)), `HTTP ${res.status}`);
    err.limits = seen?.(res.headers);
    throw err;
  }
  seen?.(res.headers);
  if (as === "bytes") return Buffer.from(await res.arrayBuffer());
  return res.json().catch(() => {
    throw new ProviderError("invalido", "resposta sem JSON");
  });
}
const J = { "Content-Type": "application/json" };
const post = (url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal, as: "json" | "bytes" = "json", seen?: (h: Headers) => Reading | undefined) =>
  http(url, { method: "POST", headers: { ...J, ...headers }, body: JSON.stringify(body), signal }, as, seen);
const get = (url: string, headers: Record<string, string>, signal?: AbortSignal, as: "json" | "bytes" = "json") => http(url, { method: "GET", headers, signal }, as);

const anthropicH = (k: Key) => ({ "X-Api-Key": k.apiKey, "anthropic-version": "2023-06-01" });
const googleH = (k: Key) => ({ "x-goog-api-key": k.apiKey });
const bearer = (k: Key) => ({ Authorization: `Bearer ${k.apiKey}` });
const GOOGLE = "https://generativelanguage.googleapis.com/v1beta";
const RUNWAY = "https://api.dev.runwayml.com";
const runwayH = (k: Key) => ({ ...bearer(k), "X-Runway-Version": "2024-11-06" });
const LUMA = "https://agents.lumalabs.ai/v1";
const KLING = "https://api-singapore.klingai.com";

const need = (v: unknown, what: string) => {
  if (v === undefined || v === null || v === "") throw new ProviderError("invalido", `resposta sem ${what}`);
  return v;
};
/** conteúdo de um tipo dentro da resposta de /interactions do Gemini */
function interactionPart(r: any, type: string): any {
  for (const step of r?.steps || []) if (step?.type === "model_output") for (const c of step.content || []) if (c?.type === type) return c;
  return null;
}

// ---------- TEXTO ----------
/** `images`: imagens anexadas ao pedido (ex.: thumbnails de concorrente no módulo YouTube), em base64. */
export interface TextImage { mime: "image/jpeg" | "image/png" | "image/webp"; data: string }
export interface TextRequest { system: string; user: string; maxTokens: number; images?: TextImage[] }
export interface TextResult { text: string; inTokens: number; outTokens: number; limits?: Reading }
/** Texto inteiro ou erro: resposta vazia ou cortada no limite de tamanho nunca segue adiante. */
function whole(r: TextResult, cut: boolean): TextResult {
  if (!cut && r.text.trim()) return r;
  const e = new ProviderError(cut ? "cortado" : "vazio", cut ? "resposta cortada" : "resposta vazia");
  e.used = r;
  e.limits = r.limits;
  throw e;
}
export const TEXT: Record<string, (k: Key, r: TextRequest, signal?: AbortSignal) => Promise<TextResult>> = {
  async anthropic(k, r, signal) {
    // sem temperature/top_p: os modelos atuais recusam valor diferente do padrão
    const d = await post("https://api.anthropic.com/v1/messages", anthropicH(k), { model: k.model, max_tokens: r.maxTokens, system: r.system, messages: [{ role: "user", content: r.images?.length ? [...r.images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.data } })), { type: "text", text: r.user }] : r.user }] }, signal);
    if (d.stop_reason === "refusal") throw new ProviderError("recusado", "o modelo recusou o pedido");
    const text = (d.content || []).filter((c: any) => c?.type === "text").map((c: any) => c.text).join("");
    return whole({ text, inTokens: d.usage?.input_tokens ?? tokensOf(r.system + r.user), outTokens: d.usage?.output_tokens ?? tokensOf(text) }, d.stop_reason === "max_tokens");
  },
  async google(k, r, signal) {
    const d = await post(`${GOOGLE}/models/${encodeURIComponent(k.model)}:generateContent`, googleH(k), { contents: [{ role: "user", parts: [...(r.images || []).map((i) => ({ inline_data: { mime_type: i.mime, data: i.data } })), { text: r.user }] }], systemInstruction: { parts: [{ text: r.system }] }, generationConfig: { maxOutputTokens: r.maxTokens * 2 } }, signal);
    const text = (d.candidates?.[0]?.content?.parts || []).map((p: any) => p?.text || "").join("");
    return whole({ text, inTokens: d.usageMetadata?.promptTokenCount ?? tokensOf(r.system + r.user), outTokens: (d.usageMetadata?.candidatesTokenCount ?? tokensOf(text)) + (d.usageMetadata?.thoughtsTokenCount || 0) }, d.candidates?.[0]?.finishReason === "MAX_TOKENS");
  },
  async openai(k, r, signal) {
    const d = await post("https://api.openai.com/v1/responses", bearer(k), { model: k.model, instructions: r.system, input: r.images?.length ? [{ role: "user", content: [...r.images.map((i) => ({ type: "input_image", image_url: `data:${i.mime};base64,${i.data}` })), { type: "input_text", text: r.user }] }] : r.user }, signal);
    const text = (d.output || []).filter((o: any) => o?.type === "message").flatMap((o: any) => o.content || []).filter((c: any) => c?.type === "output_text").map((c: any) => c.text).join("");
    return whole({ text, inTokens: d.usage?.input_tokens ?? tokensOf(r.system + r.user), outTokens: d.usage?.output_tokens ?? tokensOf(text) }, d.status === "incomplete");
  },
};

// ---------- TEXTO NO FORMATO "CHAT COMPLETIONS" (NVIDIA, Groq, OpenRouter) ----------
// Documentação lida em 06/12/2026; até esta entrega nenhum foi chamado com chave de verdade.
// Endereços FIXOS: ninguém digita URL. O raciocínio do modelo fica no mínimo, porque ele gasta o
// mesmo espaço da resposta.
const num = (h: Headers, k: string) => (h.get(k) === null || h.get(k) === "" ? NaN : Number(h.get(k)));
/** Cabeçalhos x-ratelimit do Groq: "requests" é por dia, "tokens" é por minuto. */
function groqLimits(model: string, h: Headers): Reading | undefined {
  const limit = num(h, "x-ratelimit-limit-requests"), left = num(h, "x-ratelimit-remaining-requests"), tpm = num(h, "x-ratelimit-limit-tokens");
  if (!(limit > 0) || !(left >= 0)) return undefined;
  const reset = durationMs(h.get("x-ratelimit-reset-requests"));
  return { items: [{ label: `Pedidos por dia (${model.split("/").pop()})`, used: Math.max(0, limit - left), limit, unit: "pedidos", resetsAt: reset === null ? null : nowMs() + reset }], text: tpm > 0 ? `Limite de ${tpm.toLocaleString("pt-BR")} tokens por minuto.` : "" };
}
const CHAT: Record<string, { url: string; extra: (k: Key, max: number) => Record<string, unknown>; seen?: (model: string, h: Headers) => Reading | undefined }> = {
  groq: { url: "https://api.groq.com/openai/v1/chat/completions", extra: (_k, max) => ({ max_completion_tokens: max, reasoning_effort: "low", include_reasoning: false }), seen: groqLimits },
  openrouter: {
    url: "https://openrouter.ai/api/v1/chat/completions",
    // preço máximo = o do catálogo: modelo grátis nunca cai num provedor pago
    extra: (k, max) => { const p = modelSpec("openrouter", "texto", k.model)!.price; return { max_tokens: max, reasoning: { enabled: false }, provider: { max_price: { prompt: p.in, completion: p.out } } }; },
  },
  nvidia: { url: "https://integrate.api.nvidia.com/v1/chat/completions", extra: (k, max) => ({ max_tokens: max, reasoning_effort: k.model.startsWith("nvidia/") ? "none" : "low" }) },
};
/** Espaço de resposta a pedir. 0 = não cabe no plano grátis (melhor nem mandar do que receber cortado). */
export function chatRoom(service: string, model: string, free: boolean, inTokens: number, maxTokens: number): number {
  const spec = modelSpec(service, "texto", model);
  const room = Math.min(Math.max(maxTokens * 2, maxTokens + 1000), spec?.maxOut || Infinity, free && spec?.freeTpm ? spec.freeTpm - inTokens - 100 : Infinity);
  return room >= maxTokens + 300 ? Math.floor(room) : 0;
}
for (const [service, c] of Object.entries(CHAT))
  TEXT[service] = async (k, r, signal) => {
    const max = chatRoom(service, k.model, Boolean(k.free), tokensOf(r.system + r.user), r.maxTokens);
    if (!max) throw new ProviderError("grande", "pedido maior que o limite do plano");
    let limits: Reading | undefined;
    const user = r.images?.length ? [{ type: "text", text: r.user }, ...r.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.data}` } }))] : r.user;
    const d = await post(c.url, bearer(k), { model: k.model, messages: [{ role: "system", content: r.system }, { role: "user", content: user }], stream: false, ...c.extra(k, max) }, signal, "json", (h) => (limits = c.seen?.(k.model, h)));
    // o OpenRouter pode responder 200 com o erro de quem hospeda o modelo
    const fail = d.error || d.choices?.[0]?.error;
    if (fail) throw new ProviderError(classify(Number(fail.code) || 502, JSON.stringify(fail)), "erro do modelo");
    const ch = d.choices?.[0];
    const text = String(ch?.message?.content || "").replace(/^\s*<think>[\s\S]*?<\/think>/, "").trim();
    return whole({ text, inTokens: d.usage?.prompt_tokens ?? tokensOf(r.system + r.user), outTokens: d.usage?.completion_tokens ?? tokensOf(text), limits }, ch?.finish_reason === "length");
  };

// ---------- VOZ ----------
export interface VoiceResult { audio: Buffer; ext: "mp3" | "wav" }
export const VOICE: Record<string, (k: Key, text: string, signal?: AbortSignal) => Promise<VoiceResult>> = {
  async elevenlabs(k, text, signal) {
    const voice = k.extra?.voiceId;
    if (!voice || !/^[A-Za-z0-9]{8,40}$/.test(voice)) throw new ProviderError("recusado", "falta o ID da voz na chave da ElevenLabs");
    const audio = await post(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, { "xi-api-key": k.apiKey }, { text, model_id: k.model }, signal, "bytes");
    return { audio, ext: "mp3" };
  },
  async openai(k, text, signal) {
    const voice = /^[a-z]{3,12}$/.test(k.extra?.voice || "") ? k.extra!.voice : "coral";
    const audio = await post("https://api.openai.com/v1/audio/speech", bearer(k), { model: k.model, input: text, voice, response_format: "mp3" }, signal, "bytes");
    return { audio, ext: "mp3" };
  },
  async google(k, text, signal) {
    const d = await post(`${GOOGLE}/interactions`, googleH(k), {
      model: k.model,
      input: [{ type: "user_input", content: [{ type: "text", text, annotations: [{ type: "speech_metadata", style: "narração calma e clara em português do Brasil" }] }] }],
      response_format: { type: "audio" },
      generation_config: { speech_config: [{ voice: "Kore" }] },
    }, signal);
    return { audio: Buffer.from(String(need(interactionPart(d, "audio")?.data, "áudio")), "base64"), ext: "wav" };
  },
};

// ---------- AZURE SPEECH (SSML) ----------
// Lista e síntese: https://<região>.tts.speech.microsoft.com/cognitiveservices/{voices/list,v1}
// (doc lida e chamada de verdade em 30/11/2026 com o recurso F0 eastus). Chave no cabeçalho
// Ocp-Apim-Subscription-Key; a região é campo não secreto da chave.
const AZURE_REGION = /^[a-z0-9]{3,30}$/;
export const azureBase = (region: string) => {
  if (!AZURE_REGION.test(region || "")) throw new ProviderError("recusado", "falta a região na chave do Azure");
  return `https://${region}.tts.speech.microsoft.com/cognitiveservices`;
};
const xmlEsc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const AZ_VOICE = /^[a-z]{2}-[A-Z]{2}-[A-Za-z0-9]+(:[A-Za-z0-9.-]+)?$/;
/** SSML com voz, velocidade (%), tom (Hz) e estilo opcional (mstts:express-as). */
export function azureSsml(o: { voice: string; text: string; rate?: number; pitch?: number; style?: string }): string {
  if (!AZ_VOICE.test(o.voice)) throw new ProviderError("recusado", "voz do Azure inválida");
  const lang = o.voice.slice(0, 5);
  const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
  let inner = xmlEsc(o.text);
  if (o.rate || o.pitch) inner = `<prosody rate="${sign(o.rate || 0)}%" pitch="${sign(o.pitch || 0)}Hz">${inner}</prosody>`;
  if (o.style && /^[a-z_]{2,40}$/.test(o.style)) inner = `<mstts:express-as style="${o.style}">${inner}</mstts:express-as>`;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="http://www.w3.org/2001/mstts" xml:lang="${lang}"><voice name="${o.voice}">${inner}</voice></speak>`;
}
export async function azureSpeak(k: Key, o: { voice: string; text: string; rate?: number; pitch?: number; style?: string }, signal?: AbortSignal): Promise<Buffer> {
  const url = `${azureBase(k.extra?.region || "")}/v1`;
  const audio: Buffer = await http(url, { method: "POST", headers: { "Ocp-Apim-Subscription-Key": k.apiKey, "Content-Type": "application/ssml+xml", "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "contenthub" }, body: azureSsml(o), signal }, "bytes");
  if (audio.length < 500) throw new ProviderError("invalido", "áudio vazio");
  return audio;
}
VOICE.azure = async (k, text, signal) => {
  const voice = AZ_VOICE.test(k.extra?.voice || "") ? k.extra!.voice : "pt-BR-FranciscaNeural";
  return { audio: await azureSpeak(k, { voice, text }, signal), ext: "mp3" };
};

// ---------- GOOGLE CLOUD TEXT-TO-SPEECH ----------
// GET /v1/voices e POST /v1/text:synthesize (cabeçalho X-Goog-Api-Key; audioContent em base64).
// Chamado de verdade em 30/11/2026. Chirp HD não aceita SSML completo nem tom: vai texto puro e
// só a velocidade (audioConfig.speakingRate).
const GTTS = "https://texttospeech.googleapis.com/v1";
const G_VOICE = /^[a-z]{2}-[A-Z]{2}-[A-Za-z0-9]+(-[A-Za-z0-9]+){1,3}$/;
export function googleTtsBody(o: { voice: string; text: string; rate?: number; pitch?: number }) {
  if (!G_VOICE.test(o.voice)) throw new ProviderError("recusado", "voz do Google inválida");
  const chirp = /Chirp/.test(o.voice);
  const audioConfig: Record<string, unknown> = { audioEncoding: "MP3", sampleRateHertz: 24000 };
  if (o.rate) audioConfig.speakingRate = Math.round((1 + o.rate / 100) * 100) / 100;
  if (o.pitch && !chirp) audioConfig.pitch = Math.round(Math.max(-20, Math.min(20, o.pitch / 8)) * 10) / 10; // Hz do padrão -> semitons (~8 Hz por semitom na voz falada)
  return { input: { text: o.text }, voice: { languageCode: o.voice.slice(0, 5), name: o.voice }, audioConfig };
}
export async function googleSpeak(k: Key, o: { voice: string; text: string; rate?: number; pitch?: number }, signal?: AbortSignal): Promise<Buffer> {
  const d = await post(`${GTTS}/text:synthesize`, { "X-Goog-Api-Key": k.apiKey }, googleTtsBody(o), signal);
  const audio = Buffer.from(String(need(d.audioContent, "áudio")), "base64");
  if (audio.length < 500) throw new ProviderError("invalido", "áudio vazio");
  return audio;
}
VOICE.googletts = async (k, text, signal) => {
  const voice = G_VOICE.test(k.extra?.voice || "") ? k.extra!.voice : "pt-BR-Chirp3-HD-Kore";
  return { audio: await googleSpeak(k, { voice, text }, signal), ext: "mp3" };
};

// ---------- IMAGEM (vertical, para fundo de cena) ----------
export const IMAGE: Record<string, (k: Key, prompt: string, signal?: AbortSignal) => Promise<Buffer>> = {
  async google(k, prompt, signal) {
    const d = await post(`${GOOGLE}/interactions`, googleH(k), { model: k.model, input: prompt, response_format: { type: "image", mime_type: "image/jpeg", aspect_ratio: "9:16", image_size: "1K" } }, signal);
    return Buffer.from(String(need(interactionPart(d, "image")?.data, "imagem")), "base64");
  },
  async openai(k, prompt, signal) {
    const d = await post("https://api.openai.com/v1/images/generations", bearer(k), { model: k.model, prompt, size: "1024x1536", quality: "medium", n: 1 }, signal);
    return Buffer.from(String(need(d.data?.[0]?.b64_json, "imagem")), "base64");
  },
};

// ---------- VÍDEO (assíncrono: pedir, consultar, baixar) ----------
export interface VideoPoll { state: "pending" | "done" | "failed"; url?: string; error?: string }
export interface VideoAdapter {
  submit(k: Key, req: { prompt: string; seconds: number }, signal?: AbortSignal): Promise<{ id: string }>;
  poll(k: Key, id: string, signal?: AbortSignal): Promise<VideoPoll>;
  /** cabeçalhos para baixar o arquivo (o Veo exige a chave) */
  downloadHeaders?(k: Key): Record<string, string>;
}
export const VIDEO: Record<string, VideoAdapter> = {
  google: {
    async submit(k, req, signal) {
      const d = await post(`${GOOGLE}/models/${encodeURIComponent(k.model)}:predictLongRunning`, googleH(k), { instances: [{ prompt: req.prompt }], parameters: { aspectRatio: "9:16", resolution: "720p", durationSeconds: req.seconds } }, signal);
      return { id: String(need(d.name, "operação")) };
    },
    async poll(k, id, signal) {
      if (!/^[A-Za-z0-9._\-/]{3,300}$/.test(id) || id.includes("..")) throw new ProviderError("invalido", "operação inválida");
      const d = await get(`${GOOGLE}/${id}`, googleH(k), signal);
      if (d.error) return { state: "failed", error: "o provedor não gerou o vídeo" };
      if (!d.done) return { state: "pending" };
      const url = d.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
      return url ? { state: "done", url } : { state: "failed", error: "o provedor terminou sem vídeo (pedido possivelmente barrado pelo filtro dele)" };
    },
    downloadHeaders: (k) => googleH(k),
  },
  runway: {
    async submit(k, req, signal) {
      const d = await post(`${RUNWAY}/v1/text_to_video`, runwayH(k), { model: k.model, promptText: req.prompt, ratio: "720:1280", duration: req.seconds }, signal);
      return { id: String(need(d.id, "tarefa")) };
    },
    async poll(k, id, signal) {
      const d = await get(`${RUNWAY}/v1/tasks/${encodeURIComponent(id)}`, runwayH(k), signal);
      if (d.status === "SUCCEEDED") return d.output?.[0] ? { state: "done", url: d.output[0] } : { state: "failed", error: "tarefa concluída sem vídeo" };
      if (d.status === "FAILED" || d.status === "CANCELLED" || d.status === "CANCELED") return { state: "failed", error: /SAFETY/i.test(String(d.failureCode)) ? "o filtro de segurança do provedor barrou a cena" : "o provedor não gerou o vídeo" };
      return { state: "pending" };
    },
  },
  luma: {
    async submit(k, req, signal) {
      const d = await post(`${LUMA}/generations`, bearer(k), { model: k.model, type: "video", prompt: req.prompt, aspect_ratio: "9:16", video: { resolution: "720p", duration: `${req.seconds}s` } }, signal);
      return { id: String(need(d.id, "geração")) };
    },
    async poll(k, id, signal) {
      const d = await get(`${LUMA}/generations/${encodeURIComponent(id)}`, bearer(k), signal);
      if (d.state === "completed") return d.output?.[0]?.url ? { state: "done", url: d.output[0].url } : { state: "failed", error: "geração concluída sem vídeo" };
      if (d.state === "failed") return { state: "failed", error: "o provedor não gerou o vídeo" };
      return { state: "pending" };
    },
  },
  kling: {
    async submit(k, req, signal) {
      const d = await post(`${KLING}/text-to-video/${encodeURIComponent(k.model)}`, bearer(k), { prompt: req.prompt, settings: { duration: req.seconds, resolution: "720p", aspect_ratio: "9:16" } }, signal);
      if (d.code !== 0) throw new ProviderError("recusado", "pedido recusado");
      return { id: String(need(d.data?.id, "tarefa")) };
    },
    async poll(k, id, signal) {
      const d = await get(`${KLING}/tasks?task_ids=${encodeURIComponent(id)}`, bearer(k), signal);
      const t = d.data?.[0];
      if (t?.status === "succeeded") {
        const url = (t.outputs || []).find((o: any) => o?.type === "video")?.url;
        return url ? { state: "done", url } : { state: "failed", error: "tarefa concluída sem vídeo" };
      }
      if (t?.status === "failed") return { state: "failed", error: "o provedor não gerou o vídeo" };
      return { state: "pending" };
    },
  },
};

const MAX_DOWNLOAD = 200 * 1024 * 1024;
/** Baixa o vídeo pronto (só https). */
export async function downloadVideo(k: Key, url: string, signal?: AbortSignal): Promise<Buffer> {
  if (!/^https:\/\//i.test(url)) throw new ProviderError("invalido", "endereço do vídeo não é https");
  const buf: Buffer = await get(url, VIDEO[k.service]?.downloadHeaders?.(k) || {}, signal, "bytes");
  if (buf.length < 1000 || buf.length > MAX_DOWNLOAD) throw new ProviderError("invalido", "arquivo de vídeo fora do tamanho esperado");
  return buf;
}

// ---------- TESTAR CHAVE: uma consulta de leitura, que não gera nada ----------
export interface TestResult { ok: boolean; message: string }
/** Consultas GRATUITAS de cota e saldo, dos provedores que documentam uma. A conta é a do provedor inteiro (inclui uso fora do ContentHub). */
export const READERS: Record<string, (k: Key, signal: AbortSignal) => Promise<Reading>> = {
  openrouter: async (k, s) => {
    const d = (await get("https://openrouter.ai/api/v1/key", bearer(k), s)).data || {};
    const f = d.free_model_daily_requests;
    const items: Reading["items"] = [];
    const now = new Date(nowMs());
    if (f && Number(f.limit) > 0 && Number(f.used) >= 0) items.push({ label: "Modelos grátis hoje", used: Number(f.used), limit: Number(f.limit), unit: "pedidos", resetsAt: Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) });
    if (typeof d.limit === "number" && d.limit > 0 && typeof d.limit_remaining === "number") items.push({ label: "Limite de gasto da chave", used: Math.max(0, d.limit - d.limit_remaining), limit: d.limit, unit: "US$", resetsAt: null });
    return { items };
  },
  elevenlabs: async (k, s) => {
    const d = await get("https://api.elevenlabs.io/v1/user/subscription", { "xi-api-key": k.apiKey }, s);
    const used = Number(d.character_count), limit = Number(d.character_limit), reset = Number(d.next_character_count_reset_unix);
    return { items: limit > 0 && used >= 0 ? [{ label: "Créditos do plano no ciclo", used, limit, unit: "créditos", resetsAt: reset > 0 ? reset * 1000 : null }] : [] };
  },
  runway: async (k, s) => { const d = await get(`${RUNWAY}/v1/organization`, runwayH(k), s); return { items: [], text: Number.isFinite(d.creditBalance) ? `Saldo: ${Number(d.creditBalance).toLocaleString("pt-BR")} créditos.` : "" }; },
};
const TESTS: Record<string, (k: Key, signal: AbortSignal) => Promise<string>> = {
  anthropic: async (k, s) => { const d = await get("https://api.anthropic.com/v1/models", anthropicH(k), s); return `Chave aceita (${(d.data || []).length} modelos disponíveis).`; },
  google: async (k, s) => { const d = await get(`${GOOGLE}/models`, googleH(k), s); return `Chave aceita (${(d.models || []).length} modelos disponíveis).`; },
  openai: async (k, s) => { const d = await get("https://api.openai.com/v1/models", bearer(k), s); return `Chave aceita (${(d.data || []).length} modelos disponíveis).`; },
  groq: async (k, s) => { const d = await get("https://api.groq.com/openai/v1/models", bearer(k), s); return `Chave aceita (${(d.data || []).length} modelos disponíveis).`; },
  // a lista de modelos do OpenRouter e a da NVIDIA são públicas e não provam a chave
  openrouter: async (k, s) => { const d = (await get("https://openrouter.ai/api/v1/key", bearer(k), s)).data; if (!d) throw new ProviderError("invalido", "sem dados"); const f = d.free_model_daily_requests; return `Chave aceita.${f?.limit > 0 ? ` Modelos grátis hoje: ${f.used} de ${f.limit} pedidos.` : ""}`; },
  elevenlabs: async (k, s) => {
    const d = await get("https://api.elevenlabs.io/v1/user/subscription", { "xi-api-key": k.apiKey }, s);
    const left = Number(d.character_limit) - Number(d.character_count);
    return `Chave aceita. Plano ${String(d.tier || "?").slice(0, 30)}${Number.isFinite(left) ? `, ${left.toLocaleString("pt-BR")} caracteres restantes` : ""}.`;
  },
  azure: async (k, s) => {
    const d = await get(`${azureBase(k.extra?.region || "")}/voices/list`, { "Ocp-Apim-Subscription-Key": k.apiKey }, s);
    const n = Array.isArray(d) ? d.filter((v: any) => /^(pt-BR|es-)/.test(String(v?.Locale))).length : 0;
    return `Chave aceita (${n} vozes em português e espanhol na região ${k.extra?.region}).`;
  },
  googletts: async (k, s) => {
    const d = await get(`${GTTS}/voices?languageCode=pt-BR`, { "X-Goog-Api-Key": k.apiKey }, s);
    return `Chave aceita (${(d.voices || []).length} vozes em português do Brasil).`;
  },
  runway: async (k, s) => { const d = await get(`${RUNWAY}/v1/organization`, runwayH(k), s); return `Chave aceita. Saldo: ${Number(d.creditBalance ?? 0).toLocaleString("pt-BR")} créditos.`; },
  kling: async (k, s) => { const now = Date.now(); const d = await get(`${KLING}/account/costs?start_time=${now - 30 * 86_400_000}&end_time=${now}`, bearer(k), s); if (d.code !== 0) throw new ProviderError("chave", "recusada"); return "Chave aceita."; },
};
const TEST_FAIL: Partial<Record<ErrorKind, string>> = {
  chave: "O provedor recusou a chave. Confira se copiou inteira e se ela está ativa.", saldo: "A chave é válida, mas a conta está sem saldo ou cota.", limite: "O provedor limitou os pedidos agora. Tente de novo em instantes.",
  tempo: "O provedor não respondeu a tempo. Tente de novo.", rede: "Não foi possível falar com o provedor. Tente de novo.", recusado: "O provedor recusou a consulta.", invalido: "O provedor respondeu de um jeito inesperado.", provedor: "O provedor está com erro agora. Tente mais tarde.",
};
/** Só roda quando alguém clica em "Testar chave". */
export async function testKey(k: Key): Promise<TestResult> {
  const fn = TESTS[k.service];
  if (!fn) return { ok: true, message: "Este provedor não tem consulta gratuita de teste documentada: a chave será conferida na primeira geração." };
  try {
    return { ok: true, message: await fn(k, AbortSignal.timeout(12_000)) };
  } catch (e) {
    return { ok: false, message: e instanceof ProviderError ? TEST_FAIL[e.kind === "minuto" || e.kind === "dia" ? "limite" : e.kind] || TEST_FAIL.provedor! : "Não foi possível testar a chave." };
  }
}

// ---------- preço de cada chamada ----------
export const textCost = (k: Key, r: TextResult) => costUsd(modelSpec(k.service, "texto", k.model), r);
export const estimate = (service: string, purpose: Purpose, model: string, u: Parameters<typeof costUsd>[1]) => costUsd(modelSpec(service, purpose, model), u);
export { clipSeconds };
