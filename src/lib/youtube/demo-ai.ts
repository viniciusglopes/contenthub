// RESPOSTAS DE EXEMPLO da IA do módulo YouTube, para o demo local e para os testes (nenhuma chave
// de verdade é usada). Só liga com YT_DEMO_AI=1 FORA de produção (src/instrumentation.ts).
// Nicho de exemplo neutro: "mistérios da aviação comercial para quem viaja".

/* eslint-disable @typescript-eslint/no-explicit-any */
import { setStudioFetch } from "@/lib/studio/providers";

const NICHE_SCORES: Record<string, number[]> = {
  aviacao: [7, 8, 6, 9, 7],
  trem: [6, 5, 7, 8, 6],
  naufragio: [6, 7, 5, 9, 6],
};

function niche(name: string) {
  const k = /trem|ferrov/i.test(name) ? "trem" : /naufr|navio/i.test(name) ? "naufragio" : "aviacao";
  const [m, d, c, l, p] = NICHE_SCORES[k];
  const why = {
    aviacao: ["Público que viaja atrai turismo, cartão de milhas e seguro viagem; CPM de viagem costuma ficar acima da média de curiosidades.", "Busca constante por acidentes famosos, regras de bordo e curiosidades de voo; dá para 2 vídeos por semana sem repetir.", "Há canais grandes de aviação técnica, mas poucos falam com o passageiro comum em português.", "Mistérios e regras de aviação não envelhecem; o interesse volta a cada notícia do setor.", "Dá para produzir só com narração, mapas, gráficos e acervo público; exige pesquisa cuidadosa."],
    trem: ["Patrocínio mais estreito (turismo ferroviário é nicho no Brasil).", "Busca menor em português; muito do interesse é por trens de outros países.", "Pouca concorrência em português.", "Assunto atemporal.", "Imagens de acervo mais difíceis de achar com licença."],
    naufragio: ["Patrocínio genérico (curiosidades), afiliados fracos.", "Busca boa puxada por casos muito famosos.", "Concorrência alta em canais de história e mistério.", "Atemporal.", "Muito acervo, mas casos repetidos entre canais."],
  }[k];
  const total = m + d + c + l + p;
  return {
    fatores: { monetizacao: { nota: m, porque: why[0] }, demanda: { nota: d, porque: why[1] }, concorrencia: { nota: c, porque: why[2] }, longevidade: { nota: l, porque: why[3] }, producao: { nota: p, porque: why[4] } },
    faixa_cpm: k === "aviacao" ? "ESTIMATIVA: R$ 8 a R$ 20 por mil impressões no Brasil" : "ESTIMATIVA: R$ 5 a R$ 12 por mil impressões no Brasil",
    total,
    veredito: total >= 35 ? "Vale entrar: demanda constante e espaço para quem fala com o passageiro, não com o piloto." : "Dá para entrar, mas o teto é menor que o dos outros candidatos.",
    entrar: total >= 33,
    maior_risco: k === "aviacao" ? "Cair em sensacionalismo sobre acidentes recentes e perder a confiança de quem tem medo de voar." : "Pouca busca em português limita o crescimento depois dos primeiros vídeos.",
    angulo: k === "aviacao" ? "Explicar o porquê das regras de bordo pelos casos reais que criaram cada uma: o mistério vira resposta prática para o próximo voo." : "Contar os casos pela pessoa comum que estava lá, não pela engenharia.",
    concorrentes: k === "aviacao" ? ["@AviacaoEmFoco (conferir)", "@MayDayAirDisasters", "@PilotoExplica (conferir)"] : ["conferir"],
  };
}

const COMPETITOR = {
  formato: "Vídeos de 12 a 20 minutos, abertura com o momento do incidente, depois linha do tempo, investigação e conclusão; ritmo lento com reconstrução 3D, produção consistente entre os vídeos.",
  formula_titulo: "Número ou nome do voo + o que deu errado + promessa de explicação. Ex.: \"O voo que desapareceu: o que a investigação descobriu\". Gatilho de mistério resolvido.",
  gatilhos: ["mistério", "medo", "revelação"],
  palavras_recorrentes: ["voo", "desapareceu", "investigação", "verdade", "minutos finais"],
  thumbnail: "Avião em ângulo dramático sobre fundo escuro, texto curto em amarelo, sem rosto; paleta azul escuro e amarelo; marca visual bem consistente.",
  lacuna: "Ninguém liga o caso à experiência do passageiro: qual regra ou detalhe do seu voo de hoje nasceu daquele acidente.",
};

const IDENTITY = {
  nomes: ["Caixa-Preta Aberta", "Assento 14C", "Portão de Embarque"],
  nome: "Assento 14C",
  posicionamento: "Para quem viaja de avião e quer entender o porquê de cada regra e barulho a bordo: cada mistério da aviação vira uma resposta prática para o próximo voo, sem sensacionalismo.",
  tom: ["curioso", "calmo", "preciso"],
  tom_evitar: "alarmista",
  tom_evitar_porque: "Quem tem medo de voar abandona o vídeo e o canal no primeiro exagero.",
  espectador: { faixa_etaria: "25 a 45 anos", como_assiste: "No celular, em fila de embarque e à noite no sofá", o_que_assiste: "Curiosidades, documentários curtos, canais de viagem", o_que_falta: "Explicação simples, em português, ligando o caso ao voo dele", por_que_se_inscreve: "Sair do vídeo sabendo algo útil para a próxima viagem", resumo: "Viajante de 25 a 45 anos que assiste no celular e quer entender a aviação sem jargão. Se inscreve quando sai do vídeo voando mais tranquilo." },
  serie: { premissa: "Cada episódio parte de uma regra, objeto ou som do avião e conta o caso real que criou aquilo. Muda o caso, a época e o foco a cada episódio.", formula: "Por que [regra ou objeto do avião]: o caso que mudou tudo", exemplos: ["Por que as janelas do avião são redondas: o caso que mudou tudo", "Por que pedem para abrir a janela no pouso: o caso que mudou tudo", "Por que o celular vai em modo avião: o caso que mudou tudo"], por_que_fideliza: "O espectador passa a reparar no avião e volta para entender o próximo detalhe." },
};

const KEYWORDS = {
  principais: [
    { termo: "curiosidades da aviação", buscas: "ESTIMATIVA: 10 a 30 mil por mês", intencao: "entretenimento", concorrencia: "média, canais de aviação técnica" },
    { termo: "por que avião", buscas: "ESTIMATIVA: 5 a 15 mil por mês", intencao: "informacional", concorrencia: "baixa em português" },
    { termo: "acidentes aéreos famosos", buscas: "ESTIMATIVA: 10 a 40 mil por mês", intencao: "entretenimento", concorrencia: "alta" },
    { termo: "medo de avião", buscas: "ESTIMATIVA: 5 a 20 mil por mês", intencao: "informacional", concorrencia: "média, psicólogos e pilotos" },
    { termo: "regras de voo", buscas: "ESTIMATIVA: 2 a 8 mil por mês", intencao: "informacional", concorrencia: "baixa" },
  ],
  cauda_longa: ["por que a janela do avião é redonda", "por que abrir a janela no pouso", "modo avião é obrigatório", "o que é turbulência de céu claro", "por que as luzes apagam no pouso", "o que acontece se a porta abrir em voo", "por que o avião não voa em linha reta", "para que serve o furinho da janela", "quanto tempo dura a caixa-preta", "por que não pode levar líquido"],
  perguntas: ["Por que a janela do avião é redonda?", "Por que as luzes do avião apagam no pouso?", "O avião pode cair por turbulência?", "Para que serve o furinho na janela do avião?", "O que acontece se usar o celular no avião?"],
  subtemas: [{ tema: "turbulência e mudança climática", porque: "Notícias recentes puxam a busca e pouca gente explica com calma (ESTIMATIVA)." }, { tema: "aviões elétricos regionais", porque: "Tema novo, ainda sem canal forte em português (ESTIMATIVA)." }, { tema: "bastidores de aeroportos", porque: "Interesse alto em vídeos curtos, pouco aprofundado em vídeo longo (ESTIMATIVA)." }],
};

const CAL = {
  videos: [
    { dia: 1, semana: 1, titulo: "Por que as janelas do avião são redondas: o caso que mudou tudo", formato: "história", palavra_chave: "por que a janela do avião é redonda", papel: "base", proposito: "Apresenta a série e o tom do canal." },
    { dia: 4, semana: 1, titulo: "7 regras de bordo que nasceram de acidentes reais", formato: "lista", palavra_chave: "regras de voo", papel: "base", proposito: "Mostra a promessa: regra explicada pelo caso." },
    { dia: 8, semana: 2, titulo: "Por que as luzes apagam no pouso: o caso que mudou tudo", formato: "explicativo", palavra_chave: "por que as luzes do avião apagam no pouso", papel: "base", proposito: "Segundo episódio da série." },
    { dia: 11, semana: 2, titulo: "Turbulência derruba avião? O que os números dizem", formato: "explicativo", palavra_chave: "medo de avião", papel: "base", proposito: "Conversa com quem tem medo de voar." },
    { dia: 15, semana: 3, titulo: "Para que serve o furinho da janela do avião", formato: "explicativo", palavra_chave: "para que serve o furinho da janela", papel: "seo", proposito: "Busca estável, vídeo curto de 8 minutos." },
    { dia: 18, semana: 3, titulo: "O voo em que a cabine ficou em silêncio por 20 minutos", formato: "história", palavra_chave: "acidentes aéreos famosos", papel: "entretenimento", proposito: "Aposta de alcance com caso pouco contado." },
    { dia: 22, semana: 4, titulo: "Modo avião é obrigatório? A resposta curta e a longa", formato: "explicativo", palavra_chave: "modo avião é obrigatório", papel: "seo", proposito: "Pergunta frequente, título que serve sem edição." },
    { dia: 25, semana: 4, titulo: "5 sons do avião que assustam e o que cada um significa", formato: "lista", palavra_chave: "curiosidades da aviação", papel: "entretenimento", proposito: "Formato de lista para compartilhamento." },
    { dia: 29, semana: 5, titulo: "Por que o avião não voa em linha reta no mapa", formato: "comparação", palavra_chave: "por que avião", papel: "seo", proposito: "Fecha o mês com busca estável." },
  ],
  destaque: { dia: 18, porque: "Caso de tensão com começo, meio e fim claros, ainda pouco contado em português.", o_que_precisa: "Gancho forte nos 5 primeiros segundos e thumbnail com um único elemento." },
};

const TITLES = {
  titulos: [
    { titulo: "Por que as janelas do avião são redondas: o caso que mudou tudo", tipo: "historia" },
    { titulo: "O detalhe da janela que derrubou os primeiros jatos", tipo: "curiosidade" },
    { titulo: "3 acidentes que mudaram o formato da janela do avião", tipo: "lista" },
    { titulo: "5 coisas que a janela do seu avião esconde", tipo: "lista" },
    { titulo: "7 detalhes de segurança que você vê pela janela", tipo: "lista" },
    { titulo: "O jato mais moderno do mundo caiu por causa de um canto", tipo: "risco" },
    { titulo: "Uma janela quadrada custou o futuro de uma fábrica inteira", tipo: "risco" },
    { titulo: "O que os engenheiros acharam no tanque de água gigante", tipo: "curiosidade" },
    { titulo: "Parecia só estética, mas a janela redonda salva vidas", tipo: "contraste" },
    { titulo: "O avião que era o futuro e virou uma lição", tipo: "historia" },
  ],
  melhor: "O jato mais moderno do mundo caiu por causa de um canto",
  porque: "Contraste entre \"mais moderno\" e um detalhe banal cria a lacuna de curiosidade mais forte.",
  thumbnail: "Janela quadrada de avião em close com uma rachadura saindo do canto, fundo azul escuro e o texto \"UM CANTO\" em amarelo.",
};

const HOOK = `[0 a 5s]
Em 1954, o avião mais moderno do mundo se partiu no ar. O culpado era um canto. O canto de uma janela.

[5 a 20s]
Era o primeiro jato de passageiros da história. Voava mais alto e mais rápido que qualquer outro. E em poucos meses, dois deles sumiram do céu sobre o Mediterrâneo [CONFERIR datas e rotas].

[20 a 40s]
Neste vídeo você vai ver como os investigadores colocaram um avião inteiro dentro de um tanque de água para achar a falha, o que eles encontraram e por que, desde então, toda janela que você vê num avião tem os cantos arredondados.

[40 a 60s]
Mas a parte mais estranha não é a janela. É que os sinais estavam lá desde o começo, e quase ninguém olhou para eles.`;

const PARAGRAPH = "O Comet era o orgulho da aviação britânica. A cabine pressurizada deixava os passageiros voarem acima do mau tempo, num silêncio que os aviões a hélice nunca tiveram. Cada voo enchia e esvaziava a fuselagem como um balão, e o metal, a cada ciclo, sofria um pouco. Ninguém via, ninguém ouvia, mas ali estava o começo de tudo. Os engenheiros sabiam calcular a força que o metal aguentava uma vez; o que ainda não se entendia direito era quanto ele aguentava repetida milhares de vezes.";
const SCRIPT = `${HOOK.replace("[0 a 5s]", "[Fase 1 · Gancho]\n[0 a 5s]")}

[Fase 2 · Preparação]
${[PARAGRAPH, PARAGRAPH.replace("O Comet era o orgulho", "Para entender o tamanho do problema, pense no que o Comet representava. Ele era o orgulho")].join("\n\n")}

[Fase 3 · Núcleo]
${[PARAGRAPH, "Então veio a reviravolta. Os investigadores perceberam que o problema não estava num avião só, mas no jeito como todos eram construídos. Num hangar, colocaram uma fuselagem inteira dentro de um tanque de água e encheram e esvaziaram a cabine milhares de vezes, simulando anos de voo em semanas [CONFERIR detalhes do teste]. Um dia, a pressão caiu de uma vez. Uma rachadura tinha nascido no canto de uma abertura e corrido pelo metal.", PARAGRAPH.replace("O Comet era o orgulho da aviação britânica.", "E aqui está o mini gancho: se a falha estava no desenho, quantos outros aviões já voavam com ela?")].join("\n\n")}

[Fase 4 · Recompensa]
${["Canto vivo concentra força. Canto arredondado espalha. A solução parece simples hoje, mas mudou o desenho de todo avião que veio depois. Da próxima vez que você olhar pela janela oval do seu voo, saiba que ela é a resposta a uma pergunta que custou caro.", PARAGRAPH.replace("O Comet era o orgulho da aviação britânica.", "O fato inesperado: o nome Comet voltou a voar depois, já redesenhado, mas a liderança do mercado tinha ido para outros fabricantes.")].join("\n\n")}`;

const THUMB = `[Fundo]
Azul-noite liso com leve degradê, sem nuvens: some no feed claro e destaca o primeiro plano.
[Primeiro plano]
Janela quadrada de avião ocupando 60% da área à esquerda, com uma rachadura branca saindo do canto superior direito em direção ao texto.
[Texto sobreposto]
"UM CANTO" em fonte extra negrito, canto superior direito, duas linhas no máximo. Curto e sem explicar: obriga o clique.
[Emoção]
Curiosidade: a rachadura aponta para o texto e o olho pergunta "um canto fez o quê?".
[Paleta de cores]
#0B1E3F dominante (fundo), #FFD23F destaque (texto), #F4F4F4 destaque (rachadura).
[Risco de CTR]
Mostrar avião inteiro caindo: vira imagem genérica de acidente, afasta quem tem medo de voar e parece sensacionalismo.
[Variações A/B]
A: janela redonda e quadrada lado a lado com "SÓ UMA SOBROU", testando comparação. B: close extremo só no canto rachado, sem texto, testando mistério puro.`;

// Radar de Virais: respostas de exemplo, genéricas de propósito (servem a qualquer vídeo).
const RADAR_WHY = {
  formato: "Comparação direta entre dois caminhos, anunciada já no título.",
  gancho: "A pessoa quer saber em qual dos dois lados ela está.",
  motivos: ["Título que se entende sem som nem contexto (dado: título).", "Muito mais views do que inscritos, sinal de que a rede entregou para quem não segue (dado: views por inscrito).", "Vídeo curto, fácil de rever (dado: duração)."],
  como_aproveitar: "Escolha uma decisão comum do seu público e mostre os dois caminhos lado a lado, com a diferença aparecendo aos poucos.",
  nao_da_para_saber: ["Se houve impulsionamento pago.", "Quanto tempo as pessoas assistiram."],
};
const RADAR_SCRIPT = {
  titulo: "Dez minutos por dia ou tudo no domingo?",
  gancho: "Duas pessoas, a mesma meta, um mês.",
  cenas: [
    { tempo: "0 a 3 s", visual: "Tela dividida com dois calendários vazios.", narracao: "Duas pessoas querem ler um livro neste mês.", texto_tela: "Quem termina?" },
    { tempo: "3 a 15 s", visual: "À esquerda, um X por dia. À direita, nada.", narracao: "Uma lê dez minutos toda noite. A outra deixa para o domingo.", texto_tela: "Dia 7" },
    { tempo: "15 a 30 s", visual: "O lado direito acumula páginas em atraso.", narracao: "No terceiro domingo aparece um compromisso, e a pilha dobra.", texto_tela: "Dia 21" },
    { tempo: "30 a 40 s", visual: "O lado esquerdo fecha o livro.", narracao: "O livro termina do lado de quem quase não percebeu o esforço.", texto_tela: "10 min x 30 dias = 5 horas" },
  ],
  legenda: "Qual dos dois é você esta semana?",
  hashtags: ["habitos", "leitura", "constancia"],
};

/** Resposta de exemplo para o pedido (pelo texto do prompt). */
export function demoAnswer(user: string): string {
  if (/Levante a HIPÓTESE/.test(user)) return JSON.stringify(RADAR_WHY);
  if (/Escreva um roteiro ORIGINAL de vídeo vertical/.test(user)) return JSON.stringify(RADAR_SCRIPT);
  if (/Analise este canal do YouTube/.test(user)) return JSON.stringify(COMPETITOR);
  if (/Defina a identidade de marca/.test(user)) return JSON.stringify(IDENTITY);
  if (/pesquisa de palavras-chave/.test(user)) return JSON.stringify(KEYWORDS);
  if (/calendário completo de uploads/.test(user)) return JSON.stringify(CAL);
  if (/Escreva 10 títulos/.test(user)) return JSON.stringify(TITLES);
  if (/primeiros 60 segundos de um roteiro/.test(user)) return HOOK;
  if (/roteiro de narração completo/.test(user)) return SCRIPT;
  if (/briefing completo de design de thumbnail/.test(user)) return THUMB;
  const m = /no nicho: (.+?)\. Antes de investir/.exec(user);
  return JSON.stringify(niche(m ? m[1] : "aviação"));
}

/** Simula a API da Anthropic (Messages) só com as respostas de exemplo acima. */
export function demoTextFetch(): (url: string, init?: RequestInit) => Promise<Response> {
  return async (url, init) => {
    const u = new URL(url);
    if (u.hostname === "olinda.bcb.gov.br") return new Response(JSON.stringify({ value: [{ cotacaoVenda: 5.5, dataHoraCotacao: "2026-12-04 13:07:00.000" }] }), { status: 200 });
    if (u.hostname === "i.ytimg.com") return fetch(url, init);
    if (u.hostname !== "api.anthropic.com") return new Response(JSON.stringify({ error: { message: "demo: só Anthropic" } }), { status: 400 });
    if (u.pathname.endsWith("/models")) return new Response(JSON.stringify({ data: [{ id: "claude-haiku-5-5" }] }), { status: 200 });
    const body = JSON.parse(String(init?.body || "{}"));
    const content = body.messages?.[0]?.content;
    const user = typeof content === "string" ? content : (content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
    const text = demoAnswer(user);
    await new Promise((r) => setTimeout(r, 400));
    return new Response(JSON.stringify({ content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: Math.ceil(user.length / 3), output_tokens: Math.ceil(text.length / 3) } }), { status: 200, headers: { "content-type": "application/json" } });
  };
}

export function installDemoAi(): boolean {
  if (process.env.YT_DEMO_AI !== "1" || process.env.NODE_ENV === "production") return false;
  setStudioFetch(demoTextFetch());
  return true;
}
