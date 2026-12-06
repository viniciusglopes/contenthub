"use client";

import { NETWORKS, NETWORK_KEYS, type Network, areasOf, areasText } from "@/lib/studio/areas";
import { PURPOSES, type Purpose } from "@/lib/studio/catalog";
import { Notice } from "./shared";

/** Para quais redes é o conteúdo: vai no rascunho e decide quais chaves de IA podem ser usadas. */
export default function Destino({ redes, setRedes, blocked }: { redes: Network[]; setRedes: (r: Network[]) => void; blocked: Purpose[] }) {
  return (
    <div className="space-y-2" data-testid="destino">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Para quais redes">
        <span className="text-xs text-gray-400 mr-1">Para quais redes</span>
        {NETWORK_KEYS.map((n) => {
          const on = redes.includes(n);
          return <button key={n} type="button" aria-pressed={on} onClick={() => setRedes(NETWORK_KEYS.filter((x) => (x === n ? !on : redes.includes(x))))} className={`px-3 py-1.5 rounded-full text-xs border ${on ? "border-brand-500 bg-brand-500/15 text-gray-100 font-semibold" : "border-gray-700 text-gray-400 hover:border-gray-500"}`} data-testid={`rede-${n}`}>{NETWORKS[n]}</button>;
        })}
        {redes.length === 0 && <span className="text-xs text-gray-500">nenhuma: rascunho sem rede definida</span>}
      </div>
      {blocked.length > 0 && <div data-testid="sem-liberacao"><Notice tone="warn">{`Nenhuma chave de ${blocked.map((p) => PURPOSES[p].label.toLowerCase()).join(", ")} está liberada para ${areasText(areasOf(redes))}. Veja em Hub de IA › Chaves de IA.`}</Notice></div>}
    </div>
  );
}
