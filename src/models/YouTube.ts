import mongoose, { Schema } from "mongoose";
import { tenantPlugin } from "@/lib/tenant";

// MÓDULO YOUTUBE (planejar e produzir um canal, ES-0177). Tudo aditivo: coleções novas.
// Canal = a FICHA DO CANAL (o bloco que o método dos 10 prompts manda colar no topo de toda
// conversa) + a análise de nicho (até 3 candidatos) + o DNA do concorrente.
// Vídeo = uma linha do calendário de 30 dias e as etapas dela (títulos, gancho, roteiro,
// briefing de thumbnail), com o texto de cada etapa editável e histórico de versões.
// Formatos e regras em src/lib/youtube/spec.ts (arquivo puro, serve à tela e ao servidor).

const Factor = { score: { type: Number, default: null }, why: { type: String, default: "" } };
const NicheCandidateSchema = new Schema(
  {
    niche: { type: String, required: true },
    factors: {
      monetizacao: Factor,
      demanda: Factor,
      concorrencia: Factor,
      longevidade: Factor,
      producao: Factor,
    },
    total: { type: Number, default: null },
    verdict: { type: String, default: "" },
    enter: { type: Boolean, default: null },
    risk: { type: String, default: "" },
    angle: { type: String, default: "" },
    cpm: { type: String, default: "" },
    competitors: { type: [String], default: [] },
    text: { type: String, default: "" },
    at: { type: Date, default: null },
    by: { type: String, default: "" },
  },
  { _id: true }
);

const CompetitorVideoSchema = new Schema(
  {
    videoId: { type: String, default: "" },
    title: { type: String, default: "" },
    views: { type: Number, default: null },
    duration: { type: String, default: "" },
    publishedAt: { type: String, default: "" },
    thumbnail: { type: String, default: "" },
    asset: { type: Schema.Types.ObjectId, ref: "MediaAsset", default: null },
  },
  { _id: false }
);

/** Versão anterior de um texto (o atual fica em `text`). */
const VersionSchema = new Schema(
  { text: { type: String, default: "" }, data: { type: Schema.Types.Mixed, default: null }, at: { type: Date, default: Date.now }, by: { type: String, default: "" }, source: { type: String, default: "" } },
  { _id: false }
);
/** Uma etapa com texto (gerado pela IA ou escrito à mão). `data` = a versão estruturada que a IA devolveu. */
const StepSchema = new Schema(
  {
    text: { type: String, default: "" },
    data: { type: Schema.Types.Mixed, default: null },
    source: { type: String, default: "" }, // ia | manual
    provider: { type: String, default: "" },
    promptVersion: { type: String, default: "" },
    at: { type: Date, default: null },
    by: { type: String, default: "" },
    versions: { type: [VersionSchema], default: [] },
  },
  { _id: false }
);

const YtChannelSchema = new Schema(
  {
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    // ---- nicho (prompt 1) ----
    candidates: { type: [NicheCandidateSchema], default: [] },
    niche: { type: String, default: "" },
    nicheScore: { type: Number, default: null },
    risk: { type: String, default: "" },
    angle: { type: String, default: "" },
    // ---- concorrente (prompt 2) ----
    competitor: {
      name: { type: String, default: "" },
      url: { type: String, default: "" },
      channelId: { type: String, default: "" },
      subscribers: { type: Number, default: null },
      source: { type: String, default: "" }, // api | manual
      fetchedAt: { type: Date, default: null },
      videos: { type: [CompetitorVideoSchema], default: [] },
      gap: { type: String, default: "" },
    },
    competitorStep: { type: StepSchema, default: () => ({}) },
    // ---- identidade (prompt 8) ----
    name: { type: String, default: "" },
    positioning: { type: String, default: "" },
    tone: { type: [String], default: [] },
    toneAvoid: { type: String, default: "" },
    audience: { type: String, default: "" },
    series: { premise: { type: String, default: "" }, formula: { type: String, default: "" } },
    identityStep: { type: StepSchema, default: () => ({}) },
    // ---- palavras-chave (prompt 9) ----
    keywords: { type: [String], default: [] },
    keywordsStep: { type: StepSchema, default: () => ({}) },
    // ---- ritmo e produção ----
    perWeek: { type: Number, default: 2 },
    days: { type: [String], default: [] },
    startDate: { type: String, default: "" }, // AAAA-MM-DD, 1º dia do calendário
    narration: { type: String, default: "" },
    rules: { type: String, default: "" },
    // ---- calendário (prompt 7) ----
    calendarStep: { type: StepSchema, default: () => ({}) },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, minimize: false }
);
YtChannelSchema.plugin(tenantPlugin, { model: "YtChannel" });
YtChannelSchema.index({ organization: 1, project: 1, createdAt: 1 });

const YtVideoSchema = new Schema(
  {
    channel: { type: Schema.Types.ObjectId, ref: "YtChannel", required: true },
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    // linha do calendário
    day: { type: Number, default: null }, // 1 a 30
    date: { type: String, default: "" }, // AAAA-MM-DD (se o canal tem data de início)
    week: { type: Number, default: null },
    workingTitle: { type: String, required: true },
    format: { type: String, default: "" },
    keyword: { type: String, default: "" },
    role: { type: String, default: "" },
    purpose: { type: String, default: "" },
    order: { type: Number, default: 0 },
    status: { type: String, default: "ideia" },
    chosenTitle: { type: String, default: "" },
    steps: {
      titulos: { type: StepSchema, default: () => ({}) },
      gancho: { type: StepSchema, default: () => ({}) },
      roteiro: { type: StepSchema, default: () => ({}) },
      thumbnail: { type: StepSchema, default: () => ({}) },
    },
    checklist: { type: Schema.Types.Mixed, default: () => ({}) },
    checklistBy: { type: String, default: "" },
    checklistAt: { type: Date, default: null },
    /** ES-0369: cartão criado pela automação (sem checklist humano; vale a política do projeto) */
    auto: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true, minimize: false }
);
YtVideoSchema.plugin(tenantPlugin, { model: "YtVideo" });
YtVideoSchema.index({ organization: 1, channel: 1, order: 1 });

export const YtChannel = mongoose.models.YtChannel || mongoose.model("YtChannel", YtChannelSchema);
export const YtVideo = mongoose.models.YtVideo || mongoose.model("YtVideo", YtVideoSchema);
