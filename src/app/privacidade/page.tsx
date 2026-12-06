import type { Metadata } from "next";

// Política pública (abre sem login). O Google exige esta página na tela de consentimento do app.
export const metadata: Metadata = {
  title: "Política de Privacidade | ContentHub",
  description: "Quais dados o ContentHub usa, para quê, por quanto tempo e como apagar.",
  robots: { index: true, follow: true },
};

// Falta o Vinicius confirmar o e-mail de privacidade. Vazio: a página indica o canal de atendimento.
const CONTACT = "";
const A = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} className="underline underline-offset-2 text-gray-100 break-words" rel="noreferrer">{children}</a>;
const S = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="space-y-2.5"><h2 className="text-lg font-semibold text-white">{title}</h2>{children}</section>;
const Contact = () => CONTACT ? <>escreva para <A href={`mailto:${CONTACT}`}>{CONTACT}</A></> : <>fale com a Vínculo Digital pelo canal de atendimento da sua conta</>;
const ul = "list-disc pl-5 space-y-1.5";

export default function Privacidade() {
  return (
    <main className="h-dvh overflow-auto bg-gray-950 text-gray-300">
      <article className="max-w-2xl mx-auto px-5 py-10 space-y-8 text-[15px] leading-relaxed" data-testid="privacidade">
        <header className="space-y-2">
          <p className="text-sm text-gray-400">ContentHub, da Vínculo Digital</p>
          <h1 className="text-3xl font-bold text-white">Política de Privacidade</h1>
          <p className="text-sm text-gray-400">Atualizada em 6 de dezembro de 2026</p>
        </header>
        <p>O ContentHub é uma ferramenta para planejar, produzir e acompanhar conteúdo de redes sociais. Esta página explica quais dados usamos e como você controla cada um.</p>
        <S title="Dados da sua conta no ContentHub">
          <ul className={ul}>
            <li>Nome, e-mail e senha. A senha é guardada de forma que ninguém consegue ler.</li>
            <li>O conteúdo que você cria ou envia: projetos, textos, imagens, vídeos e contatos.</li>
            <li>Registro de ações importantes, com data e endereço IP, para segurança.</li>
          </ul>
        </S>
        <S title="Dados do Google e do YouTube">
          <p>O ContentHub usa os Serviços de API do YouTube. Se o dono da conta clicar em Conectar com Google, acessamos só o canal que ele escolher:</p>
          <ul className={ul}>
            <li><strong>Ver o canal</strong> (youtube.readonly): nome, foto, @, inscritos, visualizações e lista de vídeos. Serve para confirmar o canal e mostrar os números.</li>
            <li><strong>Ver os relatórios</strong> (yt-analytics.readonly): retenção, tempo assistido e inscritos ganhos. Serve para mostrar o desempenho.</li>
            <li><strong>Enviar vídeos</strong> (youtube.upload): enviar ao canal o vídeo que a pessoa escolher e confirmar. O envio é sempre privado.</li>
          </ul>
          <p>Nunca vemos a sua senha do Google. Não vendemos esses dados, não usamos para publicidade e não enviamos dados do canal conectado a serviços de inteligência artificial. Eles aparecem só para os usuários da sua conta no ContentHub e, quando preciso para suporte ou segurança, para o administrador da plataforma.</p>
          <p>O uso e a transferência, pelo ContentHub, de informações recebidas das APIs do Google seguem a <A href="https://developers.google.com/terms/api-services-user-data-policy">Política de Dados do Usuário dos Serviços de API do Google</A>, incluindo os requisitos de Uso Limitado.</p>
          <p lang="en" className="text-sm text-gray-400">ContentHub&apos;s use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements.</p>
          <p>Ao ligar um canal você também aceita os <A href="https://www.youtube.com/t/terms">Termos de Serviço do YouTube</A>. Veja a <A href="https://policies.google.com/privacy">Política de Privacidade do Google</A>.</p>
        </S>
        <S title="Onde ficam e com quem são compartilhados">
          <p>O sistema e os arquivos de vídeo ficam no servidor da Vínculo Digital. Os demais dados ficam no banco MongoDB Atlas. Os dados do canal conectado não são compartilhados com mais ninguém. O vídeo e os textos que você confirmar são enviados ao YouTube.</p>
        </S>
        <S title="Por quanto tempo guardamos">
          <ul className={ul}>
            <li>A autorização do Google fica criptografada no servidor enquanto o canal estiver ligado.</li>
            <li>Os números do canal são atualizados ou apagados em até 30 dias.</li>
            <li>Ao desconectar, a autorização é revogada no Google e os dados do canal são apagados na hora.</li>
            <li>Se você remover o acesso direto no Google, percebemos em cerca de um dia. A autorização e os números são apagados nesse momento, e o nome do canal em até 7 dias.</li>
            <li>O título, a descrição e as tags que você escreveu para um envio ficam no histórico do seu projeto.</li>
            <li>Cópias de segurança do banco podem conter esses dados até serem apagadas.</li>
          </ul>
        </S>
        <S title="Como desconectar e apagar">
          <ul className={ul}>
            <li>No ContentHub: YouTube, aba Canal conectado, Desconectar.</li>
            <li>No Google: <A href="https://security.google.com/settings/security/permissions">página de permissões da sua conta</A>, escolha ContentHub e remova o acesso.</li>
            <li>Para apagar os dados da sua conta no ContentHub, <Contact />. Dados vindos do YouTube são apagados em até 7 dias depois do pedido.</li>
          </ul>
        </S>
        <S title="Outros serviços">
          <p>Usamos provedores de hospedagem e de banco de dados. Quando você pede um texto, uma voz, uma imagem ou um vídeo por inteligência artificial, o conteúdo desse pedido vai para o provedor escolhido. A análise de concorrentes pode incluir dados públicos de canais do YouTube. Redes e contas de anúncio que você ligar recebem só o que você mandar publicar ou consultar.</p>
        </S>
        <S title="Cookies">
          <p>Usamos cookies próprios para manter você conectado e para proteger a ligação com o Google. Também guardamos no navegador algumas preferências de tela. Não usamos cookies de publicidade no ContentHub.</p>
        </S>
        <S title="Seus direitos e contato">
          <p>Pela LGPD, você pode pedir acesso, correção ou exclusão dos seus dados. Para isso, <Contact />.</p>
        </S>
      </article>
    </main>
  );
}
