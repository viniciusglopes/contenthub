"use client";

import { Check, LockKeyhole, X } from "lucide-react";

const STEPS = [
  { img: "youtube-1-conectar", title: "Clique em Conectar com Google", text: "Marque o aceite acima e clique no botão. O site do Google abre." },
  { img: "youtube-2-conta", title: "Entre na conta certa", text: "Escolha o e-mail que você usa para cuidar do canal no YouTube." },
  { img: "youtube-3-canal", title: "Escolha o canal", text: "Se o Google listar mais de um, escolha o que vai neste projeto. Canal de marca aparece com o nome da marca." },
  { img: "youtube-4-aviso", title: "Passe pelo aviso de app não verificado", text: "Ele aparece porque o Google ainda não verificou o ContentHub. Clique em Avançado e em Acessar ContentHub. Só continue se você começou por esta tela." },
  { img: "youtube-5-permissoes", title: "Marque as permissões", text: "São três: ver o canal, ver os relatórios e enviar vídeos (o Google pode chamar de gerenciar seus vídeos). Depois clique em Continuar." },
  { img: "youtube-6-confirmar", title: "Confirme o canal aqui", text: "Você volta para esta tela. Confira nome e foto e clique em Sim, ligar este canal." },
];
const CAN = ["Ver nome, foto e números do canal", "Enviar o vídeo que você mandar, sempre como privado"];
const CANNOT = ["Ver ou guardar a sua senha", "Publicar, editar ou apagar vídeos", "Responder comentários", "Ler seu Gmail, suas fotos ou seus arquivos"];
const link = "underline underline-offset-2 hover:text-white";
const FAQ = [
  { q: "Escolhi o canal errado", a: <>Na confirmação, clique em <b>Não é este</b> e conecte de novo. Se já ligou, clique em <b>Desconectar</b> e depois em <b>Conectar com Google</b>.</> },
  { q: "Não tenho canal no YouTube", a: <>Entre em <a className={link} href="https://www.youtube.com/create_channel" target="_blank" rel="noreferrer">youtube.com/create_channel</a> com a sua conta Google, crie o canal e volte aqui.</> },
  { q: "Meu canal não aparece na lista", a: <>Você pode estar em outra conta Google. Volte e escolha outro e-mail. Canal de marca só aparece para quem é dono ou administrador dele.</> },
  { q: "Quero trocar de canal", a: <>Cada projeto tem um canal. Clique em <b>Desconectar</b>, depois em <b>Conectar com Google</b> e escolha o outro.</> },
  { q: "Como desconectar", a: <>Clique em <b>Desconectar</b> nesta tela: o acesso acaba no Google e os dados do canal saem daqui. Também dá pelo Google, em <a className={link} href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">myaccount.google.com/permissions</a>: escolha ContentHub e remova o acesso.</> },
  { q: "Deu erro ou a conexão caiu", a: <>Clique em <b>Conectar</b> ou <b>Reconectar com Google</b> e siga os passos até o fim, no mesmo navegador e em até 10 minutos. Se repetir, mande um print da mensagem ao suporte.</> },
];

/** Passo a passo para quem nunca ligou um canal. Aberto antes de conectar; depois fica recolhido em "Como funciona". */
export default function ConnectGuide({ connected }: { connected: boolean }) {
  return (
    <details open={!connected} className="group bg-gray-900 border border-gray-800 rounded-xl" data-testid="yt-guia">
      <summary className="cursor-pointer px-4 md:px-5 py-3.5 text-sm font-semibold text-gray-100">{connected ? "Como funciona" : "Como ligar o seu canal, passo a passo"}</summary>
      <div className="px-4 md:px-5 pb-5 space-y-6">
        <p className="flex items-start gap-2 text-sm text-gray-200"><LockKeyhole size={16} className="mt-0.5 shrink-0 text-green-300" /><span>Sua senha só é digitada no site do Google (accounts.google.com). O ContentHub nunca pede nem vê a sua senha.</span></p>
        <ol className="grid sm:grid-cols-2 xl:grid-cols-3 gap-x-5 gap-y-6">
          {STEPS.map((s, i) => (
            <li key={s.img}>
              {/* eslint-disable-next-line @next/next/no-img-element -- desenho estático da ajuda */}
              <img src={`/ajuda/externo/${s.img}.svg`} alt="" width={360} height={200} loading="lazy" className="w-full h-auto rounded-lg" />
              <p className="text-sm font-semibold text-gray-100 mt-2.5">{i + 1}. {s.title}</p>
              <p className="text-sm text-gray-400 mt-0.5">{s.text}</p>
            </li>
          ))}
        </ol>
        <p className="text-xs text-gray-500">O Google pode mudar a ordem ou os nomes. Se uma dessas telas não aparecer, siga para a próxima.</p>
        <div className="grid sm:grid-cols-2 gap-5" data-testid="yt-pode">
          {[{ t: "O ContentHub faz", l: CAN, ok: true }, { t: "O ContentHub não faz", l: CANNOT, ok: false }].map((b) => (
            <div key={b.t}>
              <h4 className="text-sm font-semibold text-gray-100">{b.t}</h4>
              <ul className="mt-2 space-y-1.5">{b.l.map((x) => <li key={x} className="flex items-start gap-2 text-sm text-gray-300">{b.ok ? <Check size={15} className="mt-0.5 shrink-0 text-green-300" /> : <X size={15} className="mt-0.5 shrink-0 text-red-300" />}{x}</li>)}</ul>
            </div>
          ))}
        </div>
        <div>
          <h4 className="text-sm font-semibold text-gray-100 mb-1">Dúvidas</h4>
          <div className="divide-y divide-gray-800">
            {FAQ.map((f) => <details key={f.q}><summary className="cursor-pointer py-2.5 text-sm text-gray-200">{f.q}</summary><p className="pb-3 text-sm text-gray-400">{f.a}</p></details>)}
          </div>
        </div>
      </div>
    </details>
  );
}
