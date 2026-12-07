import { json, route } from "@/lib/api";
import { FriendlyError } from "@/lib/errors";
import { PURPOSE_KEYS, isService } from "@/lib/studio/catalog";
import { budgetOf, settings } from "@/lib/studio/cost";
import { limitsOf, spentByArea, spentByKey } from "@/lib/studio/limits";
import { consumption } from "@/lib/studio/consumo";
import { houseAllowed } from "@/lib/studio/chain";
import { cleanAreaLimits, cleanChains, saveKey, studioKeys } from "@/lib/studio/keys";
import { audit } from "@/lib/orgs";
import ApiCredential from "@/models/ApiCredential";
import Organization from "@/models/Organization";
import { HouseCredential } from "@/models/Platform";

/* eslint-disable @typescript-eslint/no-explicit-any */

// CHAVES DE IA da organização da sessão: o que existe, para que serve e a ordem de preferência.
// A chave em si nunca volta. Da casa só se informa QUAIS finalidades estão cobertas.
export const GET = route("org", async ({ org, session }) => {
  const [docs, o, house, cfg, budget, used, areaSpent]: [any[], any, any[], any, any, any, any] = await Promise.all([
    ApiCredential.find({ organization: org }).lean(),
    Organization.findById(org).select("ai studio").lean(),
    HouseCredential.find({ active: true }).select("service purposes areas").lean(),
    settings(),
    budgetOf(org),
    spentByKey(org),
    spentByArea(org),
  ]);
  const useHouse = o?.studio?.useHouse !== false;
  const covered = Object.fromEntries(PURPOSE_KEYS.map((p) => [p, useHouse ? cleanChains({ [p]: [...(cfg.chains?.[p] || []), ...house.map((h) => h.service)] })[p].filter((s) => houseAllowed(o, s) && house.some((h) => h.service === s && (h.purposes || []).includes(p))) : []]));
  const inUse = new Set(Object.values(covered).flat());
  const admin = session!.isAdmin && !session!.impersonating;
  const [use, houseUse] = [await consumption(org, docs), admin ? await consumption(null, await HouseCredential.find({}).lean()) : {}];
  return json({
    keys: studioKeys(docs).map((k) => ({ ...k, spentBrl: used[k.service] || 0, use: use[k.service] })),
    quotas: [...Object.values(use), ...Object.values(houseUse)].flatMap((u) => u.quotas), chains: cleanChains(o?.ai?.chains), house: covered, useHouse, canManage: session!.canManage,
    houseAreas: Object.fromEntries(house.filter((h) => inUse.has(h.service)).map((h) => [h.service, h.areas || []])),
    areaLimits: o?.ai?.areaLimits || {}, areaSpent, freeFirst: o?.ai?.freeFirst !== false,
    limits: await limitsOf(org, budget, admin),
  });
});

// Salva UMA chave ({ service, apiKey?, purposes, models, extra, active, areas, limitBrl, freePlan }), a ordem
// ({ chains, freeFirst }) e/ou os limites por área em reais ({ areaLimits }).
export const PUT = route("owner", async ({ org, body, session, req }) => {
  const b = await body();
  if (b.service !== undefined) {
    await saveKey(ApiCredential, { organization: org }, b);
    await audit({ action: "estudio.chave_salva", actor: session!.user, organization: org, target: String(b.service), ip: req.headers.get("x-forwarded-for") || "" });
  }
  if (b.chains !== undefined) await Organization.updateOne({ _id: org }, { $set: { "ai.chains": cleanChains(b.chains) } });
  const ai: Record<string, unknown> = {};
  if (b.areaLimits !== undefined) ai["ai.areaLimits"] = cleanAreaLimits(b.areaLimits);
  if (b.freeFirst !== undefined) ai["ai.freeFirst"] = Boolean(b.freeFirst);
  if (Object.keys(ai).length) {
    await Organization.updateOne({ _id: org }, { $set: ai });
    await audit({ action: "estudio.limites", actor: session!.user, organization: org, meta: ai });
  }
  if (b.service === undefined && b.chains === undefined && !Object.keys(ai).length) throw new FriendlyError("Nada para salvar.", 400);
  const [docs, o]: [any[], any] = await Promise.all([ApiCredential.find({ organization: org }).lean(), Organization.findById(org).select("ai").lean()]);
  return json({ keys: studioKeys(docs), chains: cleanChains(o?.ai?.chains) });
});

export const DELETE = route("owner", async ({ org, req, session }) => {
  const service = req.nextUrl.searchParams.get("service");
  if (!isService(service)) throw new FriendlyError("Provedor não informado.", 400);
  await ApiCredential.deleteOne({ organization: org, service });
  await audit({ action: "estudio.chave_apagada", actor: session!.user, organization: org, target: service });
  return json({ ok: true });
});
