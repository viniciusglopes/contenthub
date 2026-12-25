import mongoose, { Schema } from "mongoose";
import { tenantPlugin } from "@/lib/tenant";

// CANAL DO YOUTUBE LIGADO PELO GOOGLE (ES-0184). Coleções novas, inertes no código antigo.
// Todo token fica criptografado (src/lib/crypto.ts) e só sai daqui para o Google.

/** Um canal por projeto. */
const YtConnectionSchema = new Schema(
  {
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    status: { type: String, enum: ["ativa", "caida"], default: "ativa" },
    channelId: { type: String, required: true },
    title: { type: String, default: "" },
    handle: { type: String, default: "" },
    thumb: { type: String, default: "" },
    scopes: { type: [String], default: [] },
    clientId: { type: String, default: "" },
    refreshToken: { type: String, default: "" },
    accessToken: { type: String, default: "" },
    accessExpiresAt: { type: Date, default: null },
    /** só quando a pessoa deu acesso por tempo limitado (ou o app está em "Testing" no Google) */
    refreshExpiresAt: { type: Date, default: null },
    /** última vez que o Google confirmou que a autorização continua valendo */
    verifiedAt: { type: Date, default: null },
    downAt: { type: Date, default: null },
    /** números do canal (dados da API: no máximo 30 dias sem renovar) */
    stats: { type: Schema.Types.Mixed, default: null },
    statsAt: { type: Date, default: null },
    statsTryAt: { type: Date, default: null },
    connectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    connectedByName: { type: String, default: "" },
    connectedAt: { type: Date, default: null },
  },
  { timestamps: true, minimize: false }
);
YtConnectionSchema.plugin(tenantPlugin, { model: "YtConnection" });
YtConnectionSchema.index({ organization: 1, project: 1 }, { unique: true });
YtConnectionSchema.index({ organization: 1, channelId: 1 }, { unique: true });

/** Ida ao Google em andamento: uso único, e depois a espera da confirmação "é este canal?". */
const YtPendingSchema = new Schema(
  {
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    stage: { type: String, enum: ["iniciado", "usado", "confirmar", "gravando"], default: "iniciado" },
    sessionHash: { type: String, required: true },
    nonceHash: { type: String, required: true },
    verifier: { type: String, default: "" },
    clientId: { type: String, default: "" },
    refreshToken: { type: String, default: "" },
    accessToken: { type: String, default: "" },
    accessExpiresAt: { type: Date, default: null },
    refreshExpiresAt: { type: Date, default: null },
    scopes: { type: [String], default: [] },
    channel: { type: Schema.Types.Mixed, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, minimize: false }
);
YtPendingSchema.plugin(tenantPlugin, { model: "YtPending" });
YtPendingSchema.index({ expiresAt: 1 });

/** Envio de um vídeo ao canal. `slot` = "ativo" enquanto ocupa o cartão: o índice único impede dois. */
const YtUploadSchema = new Schema(
  {
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    video: { type: Schema.Types.ObjectId, ref: "YtVideo", required: true },
    channelId: { type: String, required: true },
    asset: { type: Schema.Types.ObjectId, ref: "MediaAsset", required: true },
    /** nós marcamos `keep` no arquivo por causa deste envio (solta no fim) */
    keepSet: { type: Boolean, default: false },
    fileName: { type: String, default: "" },
    bytes: { type: Number, required: true },
    mime: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    tags: { type: [String], default: [] },
    madeForKids: { type: Boolean, required: true },
    synthetic: { type: Boolean, required: true },
    status: { type: String, enum: ["fila", "enviando", "enviado", "falhou", "cancelado", "conferir"], default: "fila" },
    slot: { type: String, default: "ativo" },
    sessionUri: { type: String, default: "" },
    sessionAt: { type: Date, default: null },
    sent: { type: Number, default: 0 },
    /** o último pedaço já saiu: daqui em diante o vídeo pode existir no YouTube */
    finalAt: { type: Date, default: null },
    attempts: { type: Number, default: 0 },
    runAfter: { type: Date, default: null },
    lockId: { type: String, default: "" },
    lockedAt: { type: Date, default: null },
    videoId: { type: String, default: "" },
    privacy: { type: String, default: "" },
    error: { type: String, default: "" },
    by: { type: Schema.Types.ObjectId, ref: "User", default: null },
    byName: { type: String, default: "" },
    finishedAt: { type: Date, default: null },
    // ---- ES-0369: publicação automática ----
    /** quando o YouTube torna público (vai no envio como status.publishAt, com privacyStatus private) */
    publishAt: { type: Date, default: null },
    /** criado pela automação (token de servidor), com a política do projeto ligada */
    auto: { type: Boolean, default: false },
    /** retrato da política no momento do envio (versão, quem ligou, quando, declaração) */
    policy: { type: Schema.Types.Mixed, default: null },
    kind: { type: String, default: "" }, // video | short
    /** chave de idempotência dada pelo script (ex.: mz-video02-short1) */
    ref: { type: String, default: "" },
    /** Short: o longo dele ({ ref, videoId }). A Data API não tem campo de "vídeo relacionado": vai na prévia. */
    related: { type: Schema.Types.Mixed, default: null },
    /** código curto para "barrar <código>" no Telegram */
    code: { type: String, default: "" },
    previewAt: { type: Date, default: null },
    previewSentAt: { type: Date, default: null },
    problemSentAt: { type: Date, default: null },
    /** "" | barrado (não publica) | manual (precisa tirar o agendamento no Studio) | conferir */
    block: { type: String, default: "" },
    blockedAt: { type: Date, default: null },
    blockedBy: { type: String, default: "" },
    blockNote: { type: String, default: "" },
  },
  { timestamps: true, minimize: false }
);
YtUploadSchema.index({ organization: 1, ref: 1 }, { unique: true, partialFilterExpression: { ref: { $type: "string", $gt: "" } } });
YtUploadSchema.index({ code: 1 }, { partialFilterExpression: { code: { $type: "string", $gt: "" } } });
YtUploadSchema.plugin(tenantPlugin, { model: "YtUpload" });
YtUploadSchema.index({ organization: 1, video: 1, slot: 1 }, { unique: true, partialFilterExpression: { slot: "ativo" } });
YtUploadSchema.index({ status: 1, runAfter: 1 });

export const YtConnection = mongoose.models.YtConnection || mongoose.model("YtConnection", YtConnectionSchema);
export const YtPending = mongoose.models.YtPending || mongoose.model("YtPending", YtPendingSchema);
export const YtUpload = mongoose.models.YtUpload || mongoose.model("YtUpload", YtUploadSchema);
