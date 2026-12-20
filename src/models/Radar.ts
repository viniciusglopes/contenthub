import mongoose, { Schema } from "mongoose";
import { tenantPlugin } from "@/lib/tenant";

// RADAR DE VIRAIS (ES-0350). Tudo aditivo: coleções novas. Regras em src/lib/radar/spec.ts.

const SourceSchema = new Schema({ status: { type: String, default: "" }, message: { type: String, default: "" }, found: { type: Number, default: 0 }, at: { type: Date, default: null } }, { _id: false });

const RadarThemeSchema = new Schema(
  {
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    name: { type: String, required: true },
    query: { type: String, required: true },
    lang: { type: String, default: "pt" },
    region: { type: String, default: "BR" },
    active: { type: Boolean, default: true },
    /** tirado da tela (nada é apagado) */
    archived: { type: Boolean, default: false },
    sources: { youtube: { type: SourceSchema, default: () => ({}) }, tiktok: { type: SourceSchema, default: () => ({}) }, instagram: { type: SourceSchema, default: () => ({}) } },
    lastScanAt: { type: Date, default: null },
    /** último dia (AAAA-MM-DD, Brasília) em que a varredura diária pegou este tema */
    autoDay: { type: String, default: "" },
    /** trava contra duas varreduras ao mesmo tempo */
    lockUntil: { type: Date, default: null },
    lockToken: { type: String, default: "" },
  },
  { timestamps: true }
);
RadarThemeSchema.plugin(tenantPlugin, { model: "RadarTheme" });
RadarThemeSchema.index({ organization: 1, project: 1, createdAt: 1 });

const TextSchema = new Schema({ text: { type: String, default: "" }, data: { type: Schema.Types.Mixed, default: null }, provider: { type: String, default: "" }, edited: { type: Boolean, default: false }, at: { type: Date, default: null }, by: { type: String, default: "" }, post: { type: Schema.Types.ObjectId, ref: "Post", default: null } }, { _id: false });

const RadarVideoSchema = new Schema(
  {
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    theme: { type: Schema.Types.ObjectId, ref: "RadarTheme", required: true },
    /** busca que trouxe o vídeo (termo|idioma|região): mudou a busca do tema, o ranking recomeça */
    search: { type: String, default: "" },
    network: { type: String, required: true },
    videoId: { type: String, required: true },
    title: { type: String, default: "" },
    caption: { type: String, default: "" },
    author: { type: String, default: "" },
    url: { type: String, required: true },
    thumbnail: { type: String, default: "" },
    /** null = a fonte não informou ou o canal esconde */
    followers: { type: Number, default: null },
    views: { type: Number, default: 0 },
    likes: { type: Number, default: null },
    comments: { type: Number, default: null },
    seconds: { type: Number, default: null },
    publishedAt: { type: Date, default: null },
    /** quando estes números foram lidos */
    measuredAt: { type: Date, required: true },
    why: { type: TextSchema, default: () => ({}) },
    script: { type: TextSchema, default: () => ({}) },
  },
  { timestamps: true, minimize: false }
);
RadarVideoSchema.plugin(tenantPlugin, { model: "RadarVideo" });
RadarVideoSchema.index({ organization: 1, theme: 1, network: 1, videoId: 1 }, { unique: true });
RadarVideoSchema.index({ organization: 1, project: 1, views: -1 });

/** Contadores: "monid:AAAA-MM" = gasto do mês em dólar (usd) e reservado (held); "dia:AAAA-MM-DD" = varreduras. */
const RadarMeterSchema = new Schema({ key: { type: String, required: true }, usd: { type: Number, default: 0 }, held: { type: Number, default: 0 }, calls: { type: Number, default: 0 } }, { timestamps: true });
RadarMeterSchema.plugin(tenantPlugin, { model: "RadarMeter" });
RadarMeterSchema.index({ organization: 1, key: 1 }, { unique: true });

export const RadarTheme = mongoose.models.RadarTheme || mongoose.model("RadarTheme", RadarThemeSchema);
export const RadarVideo = mongoose.models.RadarVideo || mongoose.model("RadarVideo", RadarVideoSchema);
export const RadarMeter = mongoose.models.RadarMeter || mongoose.model("RadarMeter", RadarMeterSchema);
