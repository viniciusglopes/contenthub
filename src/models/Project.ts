/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose, { Schema, Document, Types } from "mongoose";
import { tenantPlugin } from "@/lib/tenant";

export interface IProject extends Document {
  organization: Types.ObjectId;
  name: string;
  slug: string;
  description: string;
  color: string;
  icon: string;
  platforms: string[];
  active: boolean;
  /** ES-0369: política "publicação automática" do YouTube (desligada por padrão) */
  ytAuto?: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectSchema = new Schema<IProject>(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true },
    description: { type: String, default: "" },
    color: { type: String, default: "#f5c518" },
    icon: { type: String, default: "📱" },
    platforms: [{ type: String, enum: ["instagram", "tiktok", "youtube", "facebook", "twitter"] }],
    active: { type: Boolean, default: true },
    // ES-0369: PUBLICAÇÃO AUTOMÁTICA DO YOUTUBE. Ligada, ela É a declaração do dono: o vídeo enviado pela
    // automação (token de servidor) não passa pelo checklist humano, sobe AGENDADO (privado + publishAt),
    // com conteúdo sintético declarado e "não é para crianças", e a prévia vai ao Telegram antes.
    ytAuto: {
      enabled: { type: Boolean, default: false },
      /** horário padrão do vídeo longo e dos Shorts (Brasília, HH:MM) */
      // padrão = cadência do Midnight Zone em jan/2027 (Vinicius, tg 40721, revisa a 40712): 1 longo por
      // semana na quinta 14h; 2 Shorts por semana, segunda e sábado 14h (espaçados do longo)
      time: { type: String, default: "14:00" },
      shortsTime: { type: String, default: "14:00" },
      /** dias da semana dos longos e dos Shorts sem data (0 = domingo ... 6 = sábado): a fila pega o próximo livre */
      longWeekdays: { type: [Number], default: () => [4] },
      shortWeekdays: { type: [Number], default: () => [1, 6] },
      /** Short preso a um longo (after + n): dias depois do vídeo longo (1 = no dia seguinte) */
      shortsDays: { type: [Number], default: () => [1, 2, 3] },
      previewHours: { type: Number, default: 24 },
      /** chat do Telegram que recebe a prévia (o ContentHub não manda: o Billy busca e manda) */
      previewTo: { type: String, default: "" },
      version: { type: Number, default: 0 },
      declaration: { type: String, default: "" },
      enabledByName: { type: String, default: "" },
      enabledByEmail: { type: String, default: "" },
      enabledAt: { type: Date, default: null },
      changedAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

ProjectSchema.plugin(tenantPlugin, { model: "Project" });
// O endereço curto do projeto só precisa ser único dentro do cliente.
ProjectSchema.index({ organization: 1, slug: 1 }, { unique: true });

export default mongoose.models.Project || mongoose.model<IProject>("Project", ProjectSchema);
