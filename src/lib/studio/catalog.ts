// CATÁLOGO DE PROVEDORES DE IA (arquivo puro: serve ao servidor e à tela).
// Modelos e preços lidos na documentação oficial em 12/10/2026 (tabela completa, fontes e o
// que NÃO foi confirmado em docs/estudio-provedores.md). O custo que o sistema mostra é
// ESTIMADO por esta tabela; o valor de verdade é o do extrato de cada provedor.

export const PRICES_CHECKED = "12/10/2026";
/** Google (texto), NVIDIA, Groq e OpenRouter: preços, modelos grátis, limites e termos */
export const TERMS_CHECKED = "06/12/2026";

export const PURPOSES = {
  texto: { label: "Texto", hint: "roteiros do Estúdio e etapas do YouTube" },
  voz: { label: "Voz", hint: "narração do Reel em português" },
  imagem: { label: "Imagem", hint: "imagem de fundo das cenas do Reel" },
  video: { label: "Vídeo", hint: "cenas de vídeo geradas por IA" },
  musica: { label: "Música", hint: "trilha (ainda sem provedor: envie a sua trilha)" },
} as const;
export type Purpose = keyof typeof PURPOSES;
export const PURPOSE_KEYS = Object.keys(PURPOSES) as Purpose[];

export interface ModelSpec {
  id: string;
  label: string;
  /** dólar por 1 milhão de tokens (texto), por 1.000 caracteres (voz), por imagem, por segundo (vídeo) */
  price: { in?: number; out?: number; kchars?: number; image?: number; second?: number };
  /** texto: o provedor oferece este modelo de graça (só vale com "plano grátis" marcado na chave) */
  free?: boolean;
  /** texto: plano grátis com teto de tokens por minuto; pedido + resposta precisam caber */
  freeTpm?: number;
  /** texto: máximo de tokens de saída; noImages = não lê imagem */
  maxOut?: number;
  noImages?: boolean;
  /** vídeo: durações aceitas por geração, em segundos */
  seconds?: number[];
  note?: string;
}
export interface ServiceSpec {
  label: string;
  /** onde o cliente cria a chave */
  site: string;
  pay: string;
  /** campos extras (não secretos) que o provedor exige */
  extra?: { key: string; label: string; hint: string; purpose: Purpose; required?: boolean; pattern?: RegExp }[];
  /** existe chamada gratuita para testar a chave? */
  freeTest: boolean;
  /** o sistema conta a cota grátis do mês e para nela: só estes podem ser marcados como "plano grátis" */
  freeQuota?: boolean;
  /** painel oficial de uso */
  panel?: string;
  /** quando a cota diária vira, se documentado (senão, dia de Brasília) */
  day?: { tz: string; text: string };
  /** avisos do cadastro: termos oficiais lidos em TERMS_CHECKED */
  terms?: { tone: "warn" | "info"; text: string; url: string };
  /** artigo da ajuda com o passo a passo */
  guide?: string;
  purposes: Partial<Record<Purpose, ModelSpec[]>>;
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// O primeiro modelo de cada finalidade é o padrão (o mais barato que serve).
export const SERVICES: Record<string, ServiceSpec> = {
  anthropic: {
    label: "Anthropic (Claude)", site: "console.anthropic.com", pay: "créditos pré-pagos", freeTest: true,
    purposes: {
      texto: [
        { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (mais barato)", price: { in: 0.1, out: 0.5 } },
        { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", price: { in: 2, out: 10 } },
        { id: "claude-opus-5-5", label: "Claude Opus 5.5", price: { in: 4, out: 20 } },
      ],
    },
  },
  google: {
    label: "Google (Gemini e Veo)", site: "aistudio.google.com", pay: "pré-pago (mínimo US$ 5) ou pós-pago; alguns modelos de texto têm plano grátis", freeTest: true,
    panel: "https://aistudio.google.com/rate-limit", day: { tz: "America/Los_Angeles", text: "a cota do Google vira à meia-noite do Pacífico" }, guide: "chave-google-gemini",
    terms: { tone: "info", text: "No plano grátis o Google usa os textos para melhorar os produtos dele e pessoas podem ler: não envie dado pessoal nem confidencial. Uso profissional é permitido no Brasil.", url: "https://ai.google.dev/gemini-api/terms" },
    purposes: {
      texto: [
        { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (mais barato)", price: { in: 0.3, out: 2.5 }, free: true },
        { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", price: { in: 0.75, out: 3.75 }, free: true, note: "preço dobra em 01/01/2027" },
      ],
      voz: [{ id: "gemini-3.8-flash-tts", label: "Gemini 3.8 Flash TTS", price: { kchars: 0.015 }, note: "cobrado por token de áudio; valor por caractere é estimativa nossa" }],
      imagem: [
        { id: "gemini-nano-banana-2.1", label: "Nano Banana 2.1 (1K)", price: { image: 0.0336 } },
        { id: "gemini-3.1-flash-image", label: "Gemini 3.1 Flash Image (1K)", price: { image: 0.067 } },
      ],
      video: [
        { id: "veo-3.1-lite-generate-preview", label: "Veo 3.1 Lite 720p", price: { second: 0.05 }, seconds: [4, 6, 8] },
        { id: "veo-3.1-fast-generate-preview", label: "Veo 3.1 Fast 720p", price: { second: 0.1 }, seconds: [4, 6, 8] },
      ],
    },
  },
  openai: {
    label: "OpenAI", site: "platform.openai.com", pay: "não confirmado (a página de cobrança não abriu)", freeTest: true,
    extra: [{ key: "voice", label: "Voz", hint: "nome da voz (padrão: coral)", purpose: "voz" }],
    purposes: {
      texto: [
        { id: "gpt-6-luna", label: "GPT-6 Luna (mais barato)", price: { in: 0.1, out: 0.5 } },
        { id: "gpt-6.1-sol", label: "GPT-6.1 Sol", price: { in: 2, out: 10 } },
      ],
      voz: [
        { id: "tts-1", label: "TTS-1", price: { kchars: 0.015 } },
        { id: "tts-1-hd", label: "TTS-1 HD", price: { kchars: 0.03 } },
      ],
      imagem: [{ id: "gpt-image-2", label: "GPT Image 2 (média, 1024x1536)", price: { image: 0.041 }, note: "exige organização verificada na OpenAI" }],
    },
  },
  groq: {
    label: "Groq", site: "console.groq.com", pay: "plano grátis com limites, ou pago por uso", freeTest: true, panel: "https://console.groq.com/settings/limits", guide: "chave-groq",
    terms: { tone: "info", text: "O Groq não usa os textos para treinar modelos. Os termos são para empresas e desenvolvedores, então uso comercial é permitido. No plano grátis cabem 8 mil tokens por minuto: roteiro longo passa para a próxima chave.", url: "https://console.groq.com/docs/legal/services-agreement" },
    purposes: {
      texto: [
        { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B", price: { in: 0.33, out: 0.71 }, free: true, freeTpm: 8000, maxOut: 65536, noImages: true },
        { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B (mais barato)", price: { in: 0.17, out: 0.36 }, free: true, freeTpm: 8000, maxOut: 65536, noImages: true },
      ],
    },
  },
  openrouter: {
    label: "OpenRouter", site: "openrouter.ai", pay: "modelos grátis com limite por dia; os outros usam créditos pré-pagos", freeTest: true, panel: "https://openrouter.ai/activity", day: { tz: "UTC", text: "a cota do OpenRouter vira às 21h de Brasília" }, guide: "chave-openrouter",
    terms: { tone: "info", text: "Uso comercial é permitido, mas o próprio OpenRouter diz que modelo grátis costuma não servir para produção (50 pedidos por dia). Quem hospeda o modelo grátis pode guardar ou treinar com os textos: não envie dado pessoal.", url: "https://openrouter.ai/terms" },
    purposes: {
      texto: [
        { id: "google/gemma-4-31b-it:free", label: "Gemma 4 31B", price: { in: 0, out: 0 }, free: true, maxOut: 32768 },
        { id: "google/gemma-4-26b-a4b-it:free", label: "Gemma 4 26B (mais rápido)", price: { in: 0, out: 0 }, free: true, maxOut: 32768 },
        { id: "google/gemma-4-31b-it", label: "Gemma 4 31B pago", price: { in: 0.2, out: 0.4 }, maxOut: 16384 },
      ],
    },
  },
  nvidia: {
    label: "NVIDIA", site: "build.nvidia.com", pay: "acesso de teste, sem preço por token", freeTest: false, panel: "https://build.nvidia.com", guide: "chave-nvidia",
    terms: { tone: "warn", text: "SÓ PARA TESTE: os termos da NVIDIA proíbem usar este acesso, e os textos gerados, em produção. Não publique o que sair daqui sem ter uma assinatura da NVIDIA. Ela também usa os textos para melhorar os modelos: não envie dado pessoal.", url: "https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf" },
    purposes: {
      texto: [
        { id: "nvidia/nemotron-3-ultra-550b-a55b", label: "Nemotron 3 Ultra", price: { in: 0, out: 0 }, free: true, maxOut: 32768, noImages: true },
        { id: "mistralai/mistral-large-4-1t-a52b", label: "Mistral Large 4", price: { in: 0, out: 0 }, free: true, maxOut: 32768 },
      ],
    },
  },
  elevenlabs: {
    label: "ElevenLabs", site: "elevenlabs.io", pay: "assinatura ou uso avulso; uso comercial só em plano pago", freeTest: true,
    extra: [{ key: "voiceId", label: "ID da voz", hint: "copie em Voices no painel da ElevenLabs (obrigatório)", purpose: "voz" }],
    purposes: {
      voz: [
        { id: "eleven_flash_v2_5", label: "Flash v2.5 (mais barato)", price: { kchars: 0.04 } },
        { id: "eleven_multilingual_v2", label: "Multilingual v2", price: { kchars: 0.08 } },
      ],
    },
  },
  azure: {
    label: "Microsoft Azure Speech", site: "portal.azure.com", pay: "plano grátis F0 (500 mil caracteres por mês) ou pago por uso (S0)", freeTest: true, freeQuota: true,
    extra: [
      { key: "region", label: "Região", hint: "a região do recurso Speech (ex.: eastus, brazilsouth)", purpose: "voz", required: true, pattern: /^[a-z0-9]{3,30}$/ },
      { key: "voice", label: "Voz do Reel simples", hint: "opcional; os vídeos com cenas usam a voz do padrão (Estúdio › Vozes). Ex.: pt-BR-FranciscaNeural", purpose: "voz", pattern: /^[a-z]{2}-[A-Z]{2}-[A-Za-z0-9]+(:[A-Za-z0-9.-]+)?$/ },
      { key: "monthlyChars", label: "Cota mensal (caracteres)", hint: "padrão 500000 (plano F0); avisa em 80% e passa para o edge-tts em 100%", purpose: "voz", pattern: /^\d{4,10}$/ },
    ],
    purposes: { voz: [{ id: "azure-neural", label: "Vozes neurais, HD e MAI-Voice", price: { kchars: 0 }, note: "custo zero dentro da cota grátis do F0; a voz é escolhida no padrão de vídeo" }] },
  },
  googletts: {
    label: "Google Cloud Text-to-Speech", site: "console.cloud.google.com", pay: "cota grátis mensal por tipo de voz, depois pago por caractere", freeTest: true, freeQuota: true,
    extra: [
      { key: "voice", label: "Voz do Reel simples", hint: "opcional; os vídeos com cenas usam a voz do padrão (Estúdio › Vozes). Ex.: pt-BR-Chirp3-HD-Kore", purpose: "voz", pattern: /^[a-z]{2}-[A-Z]{2}-[A-Za-z0-9]+(-[A-Za-z0-9]+){1,3}$/ },
      { key: "monthlyChars", label: "Cota mensal (caracteres)", hint: "padrão 1000000; avisa em 80% e passa para o edge-tts em 100%", purpose: "voz", pattern: /^\d{4,10}$/ },
    ],
    purposes: { voz: [{ id: "google-cloud-tts", label: "Chirp 3 HD, Neural2, WaveNet e Standard", price: { kchars: 0 }, note: "custo zero dentro da cota grátis do mês; a voz é escolhida no padrão de vídeo" }] },
  },
  runway: {
    label: "Runway", site: "dev.runwayml.com", pay: "créditos pré-pagos (US$ 0,01 por crédito)", freeTest: true,
    purposes: { video: [{ id: "gen4.5", label: "Gen-4.5 720p", price: { second: 0.12 }, seconds: range(2, 10) }] },
  },
  luma: {
    label: "Luma", site: "lumalabs.ai", pay: "por geração, sem mínimo", freeTest: false,
    purposes: { video: [{ id: "ray-3.2", label: "Ray 3.2 720p (5 s)", price: { second: 0.06 }, seconds: [5] }] },
  },
  kling: {
    label: "Kling", site: "klingai.com", pay: "saldo ou pacotes pré-pagos", freeTest: true,
    purposes: { video: [{ id: "kling-3.0-turbo", label: "Kling 3.0 Turbo 720p", price: { second: 0.112 }, seconds: range(3, 15) }] },
  },
};

export const isService = (s: unknown): s is string => typeof s === "string" && s in SERVICES;
export const isPurpose = (p: unknown): p is Purpose => typeof p === "string" && p in PURPOSES;
export const defaultModel = (service: string, purpose: Purpose) => SERVICES[service]?.purposes[purpose]?.[0]?.id || "";
export function modelSpec(service: string, purpose: Purpose, model?: string): ModelSpec | null {
  const list = SERVICES[service]?.purposes[purpose] || [];
  return list.find((m) => m.id === model) || list[0] || null;
}

/** pics = imagens anexadas ao pedido de texto (não entram no preço) */
export interface Units { pics?: number; inTokens?: number; outTokens?: number; chars?: number; images?: number; seconds?: number }
/** Dá para marcar "plano grátis" nesta chave? */
export const canBeFree = (service: string) => Boolean(SERVICES[service]?.freeQuota || SERVICES[service]?.purposes.texto?.some((m) => m.free));
/** Esta chave, nesta finalidade e modelo, é grátis? Só com a confirmação do dono E o provedor oferecendo. */
export const isFreeUse = (service: string, purpose: Purpose, model: string | undefined, freePlan: unknown) => freePlan === true && Boolean(SERVICES[service]?.freeQuota || (purpose === "texto" && modelSpec(service, purpose, model)?.free));
/** Custo estimado em dólar de uma chamada. */
export function costUsd(spec: ModelSpec | null, u: Units): number {
  if (!spec) return 0;
  const p = spec.price;
  return ((u.inTokens || 0) * (p.in || 0) + (u.outTokens || 0) * (p.out || 0)) / 1e6 + ((u.chars || 0) * (p.kchars || 0)) / 1000 + (u.images || 0) * (p.image || 0) + (u.seconds || 0) * (p.second || 0);
}
/** Tokens aproximados de um texto em português (cerca de 3 caracteres por token, arredondado para cima). */
export const tokensOf = (text: string) => Math.ceil(text.length / 3);
/** Vídeo: a menor duração aceita pelo modelo que cobre a cena (ou a maior que ele faz). */
export function clipSeconds(spec: ModelSpec | null, wanted: number): number {
  const list = [...(spec?.seconds || [5])].sort((a, b) => a - b);
  return list.find((s) => s >= wanted - 0.25) ?? list[list.length - 1];
}
