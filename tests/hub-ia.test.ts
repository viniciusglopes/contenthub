import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AI_USES, hasAi, hubUrl, isOldHubLink } from "@/lib/hub-ia";

describe("Hub de IA", () => {
  it("só os links antigos das duas abas vão para o Hub", () => {
    expect(isOldHubLink("estudio", "chaves")).toBe(true);
    expect(isOldHubLink("estudio", "uso")).toBe(true);
    for (const t of [null, "reel", "vozes", "kit"]) expect(isOldHubLink("estudio", t)).toBe(false);
    expect(isOldHubLink("youtube", "chaves")).toBe(false);
    expect(hubUrl("uso")).toBe("/?view=hub-ia&aba=uso");
  });
  it("chave de texto: ligada e preenchida, ou a da casa", () => {
    const k = { active: true, hasKey: true, purposes: ["texto"] };
    expect(hasAi({ keys: [k], house: {} }, "texto")).toBe(true);
    expect(hasAi({ keys: [{ ...k, active: false }], house: {} }, "texto")).toBe(false);
    expect(hasAi({ keys: [{ ...k, hasKey: false }], house: {} }, "texto")).toBe(false);
    expect(hasAi({ keys: [{ ...k, purposes: ["voz"] }], house: { voz: ["azure"] } }, "texto")).toBe(false);
    expect(hasAi({ keys: [], house: { texto: ["google"] } }, "texto")).toBe(true);
  });
  it("toda finalidade usada em runChain está no quadro, e só elas", () => {
    const out = execFileSync("grep", ["-rhoE", 'runChain\\(\\{[^}]*purpose: "[a-z]+"', path.join(import.meta.dirname, "..", "src")]).toString();
    const used = new Set([...out.matchAll(/purpose: "([a-z]+)"/g)].map((m) => m[1]));
    expect([...used].sort()).toEqual(AI_USES.map((u) => u.purpose).sort());
  });
});
