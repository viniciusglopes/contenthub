"use client";

import { createContext, useContext } from "react";
import { type HubTab, hubUrl } from "@/lib/hub-ia";

/** A casca diz como abrir o Hub de IA sem recarregar a página. */
export const HubNav = createContext<((tab: HubTab) => void) | null>(null);

const PATH = /(Hub de IA › Chaves de IA)/;

/** Texto de aviso (muitos vêm prontos do servidor): "Hub de IA › Chaves de IA" vira link. */
export function HubText({ text }: { text: string }) {
  const go = useContext(HubNav);
  return text.split(PATH).map((part, i) => PATH.test(part)
    ? <a key={i} href={hubUrl("chaves")} onClick={(e) => { if (go && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); go("chaves"); } }} className="font-semibold underline underline-offset-2" data-testid="link-hub-ia">{part}</a>
    : part);
}
