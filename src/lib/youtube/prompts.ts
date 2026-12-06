// PROMPTS DO MÓDULO YOUTUBE, em português, adaptados do PDF "Os 10 prompts do Claude pra montar
// um canal dark no YouTube" (recebido em 05/12/2026). Mudou o texto de um prompt? Suba a versão:
// cada geração guarda `PROMPTS_VERSION`, então dá para saber com qual texto cada resposta saiu.
// A FICHA DO CANAL entra sozinha no topo de todo pedido (fichaText). Diferença do PDF: aqui a
// resposta vem em formato fixo (JSON ou seções com título) para o sistema guardar cada parte no
// lugar certo; o conteúdo pedido é o mesmo do PDF.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { fichaText } from "./spec";

export const PROMPTS_VERSION = "yt-2026-12-05.1";

export interface YtPrompt { system: string; user: string; maxTokens: number; json: boolean }

const SYSTEM = [
  "Você é um estrategista de canais do YouTube sem rosto (canal dark) que escreve em português do Brasil.",
  "Respeite SEMPRE a ficha do canal que vem no topo do pedido: nicho, tom, série, palavras-chave e regras.",
  "Regras fixas: nada de ler ou copiar texto de site ou notícia; cada vídeo traz análise, história ou explicação própria;",
  "número que não veio do usuário ou de fonte com link vai marcado como ESTIMATIVA; não invente fatos sobre pessoas reais;",
  "não use travessão (—) nem markdown com asteriscos. Seja específico, nunca genérico.",
].join(" ");

const head = (channel: any) => `${fichaText(channel)}\n\n---\n\n`;
const onlyJson = "\n\nResponda SÓ com o JSON, sem texto antes ou depois.";

// ---------- SEMANA 1: O CANAL ----------

/** Prompt 1: nota do nicho (um candidato por pedido, como o método manda: uma conversa por nicho). */
export function nichePrompt(channel: any, niche: string): YtPrompt {
  return {
    system: SYSTEM,
    json: true,
    maxTokens: 1800,
    user:
      head(channel) +
      `Quero começar um canal dark no YouTube no nicho: ${niche}. Antes de investir qualquer tempo ou dinheiro, dê uma nota para o quanto realmente vale a pena seguir com ele.

Avalie em 5 fatores, de 1 a 10, com uma justificativa curta para cada um:
1. monetizacao: teto de monetização: faixa de CPM, categorias de patrocinadores, potencial de afiliados.
2. demanda: tamanho do público e demanda de busca: tem volume constante suficiente para 2 a 3 vídeos por semana?
3. concorrencia: os canais do topo dá para superar ou já estão consolidados?
4. longevidade: atemporal ou depende de tendência?
5. producao: dificuldade de produção para um criador dark que trabalha sozinho (10 = fácil de produzir).

Depois dê um total de 0 a 50, um veredito de uma linha sobre entrar ou não, o maior risco de construir aqui e um ângulo pouco explorado que um canal novo poderia realisticamente dominar em 6 meses de postagem consistente. Cite até 5 canais do YouTube que você conhece nesse nicho (eles são os candidatos para a análise de concorrente; se não tiver certeza de que existem, diga "conferir").
A faixa de CPM é sempre ESTIMATIVA para comparar nichos, nunca previsão de ganho; CPM muda com a região de quem assiste.

Formato:
{"fatores":{"monetizacao":{"nota":0,"porque":""},"demanda":{"nota":0,"porque":""},"concorrencia":{"nota":0,"porque":""},"longevidade":{"nota":0,"porque":""},"producao":{"nota":0,"porque":""}},"faixa_cpm":"ESTIMATIVA: ...","total":0,"veredito":"","entrar":true,"maior_risco":"","angulo":"","concorrentes":[""]}` +
      onlyJson,
  };
}

/** Prompt 2: DNA do concorrente, com os 10 vídeos mais vistos (lidos da API do YouTube ou colados). */
export function competitorPrompt(channel: any, list: string, withImages: boolean): YtPrompt {
  const c = channel.competitor || {};
  return {
    system: SYSTEM,
    json: true,
    maxTokens: 2200,
    user:
      head(channel) +
      `Analise este canal do YouTube: ${c.name || "(sem nome)"} ${c.url || ""}${c.subscribers != null ? ` (${c.subscribers} inscritos)` : ""}

Faça engenharia reversa de exatamente por que ele funciona para eu construir um concorrente mais afiado. Seja específico, não superficial.

Formato do conteúdo: duração média dos vídeos, a estrutura da abertura ao fechamento, ritmo e se a produção se mantém consistente ou varia.
Fórmula de título: estude os 10 vídeos com mais visualizações e encontre o padrão exato que se repete. Qual gatilho emocional, qual formato e quais palavras continuam aparecendo.
Estratégia de thumbnail: paleta de cores, rostos vs objetos, estilo do texto sobreposto, a emoção dominante e o quanto a marca visual é consistente.${withImages ? " As thumbnails vão anexadas, na mesma ordem da lista." : " ATENÇÃO: as thumbnails NÃO vieram; nessa parte diga com todas as letras que é suposição a partir dos títulos."}

Termine apontando uma lacuna de conteúdo clara: um tema, ângulo ou formato que esse público quer mas não está recebendo. Essa lacuna é minha porta de entrada.

OS 10 VÍDEOS MAIS VISTOS (título | visualizações | duração | publicado em):
${list}

Formato:
{"formato":"","formula_titulo":"","gatilhos":[""],"palavras_recorrentes":[""],"thumbnail":"","lacuna":""}` +
      onlyJson,
  };
}

/** Prompt 8: identidade do canal (entra o nicho e a lacuna do prompt 2). */
export function identityPrompt(channel: any): YtPrompt {
  return {
    system: SYSTEM,
    json: true,
    maxTokens: 2000,
    user:
      head(channel) +
      `Defina a identidade de marca completa de um novo canal dark do YouTube no nicho: ${channel.niche || "(veja a ficha)"}. Este é o briefing criativo que toda decisão de produção vai usar como referência.
Lacuna do concorrente (a porta de entrada): ${channel.competitor?.gap || "(ainda sem análise de concorrente)"}

Nome: 3 sugestões de nome curto e fácil de buscar (confira que não é igual a canal grande conhecido) e a sua escolhida.
Posicionamento: uma frase sobre para quem o canal é, o que ele entrega com consistência e o que o torna realmente diferente dos canais que já lideram esse nicho. Faça soar como um briefing afiado, não como uma declaração de missão.
Tom de voz: 3 adjetivos precisos. Depois aponte um tom que o canal tem que evitar e por que ele afastaria esse público.
Espectador-alvo: descreva o espectador principal em detalhes. Faixa etária, como ele encontra e assiste ao YouTube, o que mais ele assiste, o que ele não está encontrando lá e o que faria ele se inscrever depois de um vídeo. Feche com um resumo de 2 linhas.
Série recorrente: proponha uma série que poderia ter 50+ episódios sem se desgastar e em que CADA episódio muda de tema, enredo ou foco (a política de conteúdo repetitivo do YouTube exige). Dê a premissa em 2 frases, a fórmula de título dos episódios, 3 exemplos de episódio e por que ela aumenta a fidelidade dos inscritos ao longo do tempo.

Formato:
{"nomes":["","",""],"nome":"","posicionamento":"","tom":["","",""],"tom_evitar":"","tom_evitar_porque":"","espectador":{"faixa_etaria":"","como_assiste":"","o_que_assiste":"","o_que_falta":"","por_que_se_inscreve":"","resumo":""},"serie":{"premissa":"","formula":"","exemplos":["","",""],"por_que_fideliza":""}}` +
      onlyJson,
  };
}

/** Prompt 9: palavras-chave (as buscas mensais são sempre ESTIMATIVA: a IA não tem o volume do YouTube). */
export function keywordsPrompt(channel: any): YtPrompt {
  return {
    system: SYSTEM,
    json: true,
    maxTokens: 2000,
    user:
      head(channel) +
      `Gere um relatório completo de pesquisa de palavras-chave para um canal dark do YouTube no nicho: ${channel.niche || "(veja a ficha)"}. Ele vai moldar os 3 primeiros meses de conteúdo, então mantenha cada resultado específico e utilizável, não teórico.

Palavras-chave principais: 5 de alto volume para os temas centrais. Para cada uma, a faixa estimada de buscas mensais (sempre começando com "ESTIMATIVA:", porque você não tem o volume real de busca do YouTube), a intenção principal (informacional, entretenimento ou comparação) e a concorrência com base em quem ranqueia hoje.
Cauda longa: 10 frases de menor concorrência e maior intenção pelas quais um vídeo focado de um canal novo poderia realisticamente ranquear em poucos meses.
Perguntas: 5 palavras-chave escritas como perguntas completas que funcionam sozinhas como títulos, sem edição.
Subtemas em alta: 3 subtemas desse nicho que estão crescendo em busca e ainda não estão saturados, com uma linha sobre por que o momento é uma oportunidade (é leitura sua, marque como ESTIMATIVA).

Formato:
{"principais":[{"termo":"","buscas":"ESTIMATIVA: ...","intencao":"","concorrencia":""}],"cauda_longa":[""],"perguntas":[""],"subtemas":[{"tema":"","porque":""}]}` +
      onlyJson,
  };
}

/** Prompt 7: calendário de 30 dias (entra o nicho, a frequência, a série e as palavras-chave). */
export function calendarPrompt(channel: any): YtPrompt {
  const days = (channel.days || []).length ? channel.days.join(", ") : "dias à sua escolha";
  return {
    system: SYSTEM,
    json: true,
    maxTokens: 4000,
    user:
      head(channel) +
      `Crie um calendário completo de uploads de 30 dias para um canal dark do YouTube totalmente novo no nicho: ${channel.niche || "(veja a ficha)"}. Frequência: ${channel.perWeek || 2} vídeos por semana, publicando em ${days}.

Para cada vídeo, inclua o dia de upload (1 a 30) e o número da semana (1 a 5), um título provisório ajustado para CTR ou para busca dependendo do papel dele, o formato (lista, história, explicativo, comparação ou estudo de caso), a palavra-chave principal e o propósito estratégico daquele vídeo no mês.

Estruture com intenção. Os 4 primeiros vídeos estabelecem o que o canal é e constroem confiança: eles são a base (papel "base"), não apostas virais. A partir da semana 2, alterne vídeos ancorados em SEO (papel "seo"), focados em buscas estáveis, com vídeos de maior risco focados em entretenimento (papel "entretenimento"), que podem viralizar. Pelo menos 1 vídeo por semana tem que mirar uma palavra-chave com busca mensal constante, não apelo de tendência. Use a série recorrente da ficha em pelo menos 2 vídeos e as palavras-chave principais da ficha.

Feche com uma nota apontando o vídeo com o maior potencial de estourar, por que ele tem esse potencial e o que precisaria dar certo para ele performar acima do esperado.

Formato:
{"videos":[{"dia":1,"semana":1,"titulo":"","formato":"lista","palavra_chave":"","papel":"base","proposito":""}],"destaque":{"dia":0,"porque":"","o_que_precisa":""}}` +
      onlyJson,
  };
}

// ---------- CICLO DE CADA VÍDEO (prompts 3, 4, 5 e 6) ----------

const lineOf = (v: any) =>
  `Linha do calendário: dia ${v.day ?? "?"}, semana ${v.week ?? "?"}, título provisório "${v.workingTitle}", formato ${v.format || "livre"}, palavra-chave "${v.keyword || "(nenhuma)"}", papel ${v.role || "livre"}${v.purpose ? `, propósito: ${v.purpose}` : ""}.`;

/** Prompt 3: 10 títulos para a ideia da linha do calendário. */
export function titlesPrompt(channel: any, v: any): YtPrompt {
  return {
    system: SYSTEM,
    json: true,
    maxTokens: 1500,
    user:
      head(channel) +
      `${lineOf(v)}

Escreva 10 títulos de YouTube para este conceito: ${v.workingTitle}${v.keyword ? ` (palavra-chave: ${v.keyword})` : ""}

Construa cada título pensando só na taxa de cliques, usando esta combinação:
2+ títulos de lacuna de curiosidade que escondem um detalhe crucial (tipo "curiosidade")
3+ títulos de lista baseados em número (tipo "lista")
2+ títulos de alto risco em que algo grande é perdido ou está em jogo (tipo "risco")
1+ título de história construído em torno de uma pessoa ou evento específico (tipo "historia")
1+ título de contraste que prepara um desfecho que o espectador não esperaria (tipo "contraste")

Regras: todo título tem que ser possível de cumprir por inteiro, ter de 6 a 12 palavras, e pelo menos 3 têm que começar com um número. Não invente fato sobre caso real: se citar evento real, ele tem que existir.

Depois escolha o título mais forte de todos, explique em uma frase por que ele vence no CTR e descreva a thumbnail que combina com ele em 2 a 3 frases.

Formato:
{"titulos":[{"titulo":"","tipo":"curiosidade"}],"melhor":"","porque":"","thumbnail":""}` +
      onlyJson,
  };
}

const prevTitles = (v: any) => {
  const d = v.steps?.titulos?.data;
  return d?.thumbnail ? `\nThumbnail combinada na etapa de títulos: ${d.thumbnail}` : "";
};

/** Prompt 4: os primeiros 60 segundos, em 4 blocos. */
export function hookPrompt(channel: any, v: any, title: string): YtPrompt {
  return {
    system: SYSTEM,
    json: false,
    maxTokens: 1500,
    user:
      head(channel) +
      `${lineOf(v)}${prevTitles(v)}

Escreva os primeiros 60 segundos de um roteiro de narração para um vídeo do YouTube com o título: ${title}

Construa o gancho para segurar os espectadores durante o primeiro minuto, onde acontece a maior parte do abandono. Siga isto exatamente:
0 a 5s: abra com o fato mais extremo ou contraintuitivo do vídeo. Ele tem que bater exatamente com a thumbnail, com zero desconexão entre o clique e o conteúdo. Sem saudação, sem introdução, sem vinheta de música.
5 a 20s: aumente a tensão com um detalhe específico, um número ou um momento da história que aprofunde o envolvimento e faça sair parecer uma perda.
20 a 40s: dê uma prévia da recompensa completa. Diga exatamente o que eles vão descobrir se ficarem. Seja específico, porque promessas vagas perdem as pessoas aqui.
40 a 60s: plante um segundo gancho. Solte uma contradição ou uma pergunta em aberto que reinicie a curiosidade e faça parar parecer desconfortável.

Escreva uma narração limpa e direta em que cada frase puxa para a próxima. Responda só com o texto da narração, em 4 blocos, cada um começando EXATAMENTE pela linha de título abaixo:
[0 a 5s]
[5 a 20s]
[20 a 40s]
[40 a 60s]`,
  };
}

/** Prompt 5: roteiro completo em 4 fases (o gancho da etapa anterior vira a Fase 1). */
export function scriptPrompt(channel: any, v: any, title: string): YtPrompt {
  const hook = v.steps?.gancho?.text || "";
  return {
    system: SYSTEM,
    json: false,
    maxTokens: 7000,
    user:
      head(channel) +
      `${lineOf(v)}

Escreva um roteiro de narração completo para um vídeo do YouTube com o título: ${title}

Construa em 4 fases. Não desvie e não encha nenhuma fase além do que o conteúdo precisa.
Fase 1, gancho (primeiros 60 segundos): ${hook ? "use o gancho abaixo como Fase 1 (pode ajustar uma palavra ou outra, sem mudar a promessa)." : "abra com o fato mais surpreendente, conecte com a thumbnail em até 5 segundos e faça sair parecer caro."}
Fase 2, preparação (minutos 1 a 3): estabeleça o contexto. Quem está envolvido, o que está em jogo e por que isso importa para alguém que não sabia nada antes de clicar. Construa base suficiente para que eles realmente se importem com o que acontece depois.
Fase 3, núcleo (minutos 3 a 9): aumente a tensão em etapas. Inclua pelo menos uma mudança de perspectiva ou reviravolta no meio que mude como eles entendem tudo até ali. Termine cada segmento com um mini gancho para o próximo.
Fase 4, recompensa (2 minutos finais): resolva a tensão central, depois feche com um fato inesperado ou uma mudança de perspectiva que faça o vídeo parecer completo. Sem resumo genérico, sem chamada para ação disfarçada de conclusão.

O total fica perto de 11 minutos de narração (cerca de 1.500 a 1.700 palavras). Fato que você não tem certeza: deixe a frase marcada com [CONFERIR]. Responda só com o texto da narração, com cada fase começando EXATAMENTE pela linha de título abaixo:
[Fase 1 · Gancho]
[Fase 2 · Preparação]
[Fase 3 · Núcleo]
[Fase 4 · Recompensa]${hook ? `\n\nGANCHO (Fase 1):\n${hook}` : ""}`,
  };
}

/** Prompt 6: briefing de thumbnail. */
export function thumbPrompt(channel: any, v: any, title: string): YtPrompt {
  const hook = v.steps?.gancho?.text || "";
  const first = hook.split(/\[5 a 20s\]/)[0].replace("[0 a 5s]", "").trim();
  return {
    system: SYSTEM,
    json: false,
    maxTokens: 1600,
    user:
      head(channel) +
      `${lineOf(v)}${prevTitles(v)}${first ? `\nOs primeiros 5 segundos do vídeo (a thumbnail tem que bater com eles): ${first}` : ""}

Crie um briefing completo de design de thumbnail para um vídeo do YouTube com o título: ${title}

Cubra todos os elementos que um designer precisa. Responda com estas 7 seções, cada uma começando EXATAMENTE pela linha de título:
[Fundo] o ambiente recomendado (cor sólida, cena desfocada, tratamento gráfico ou tipo de imagem) e por que ele favorece o clique.
[Primeiro plano] o elemento principal, sua posição e escala, e como ele cria tensão contra o fundo.
[Texto sobreposto] as palavras exatas (4 palavras no máximo), o peso da fonte e a posição, e por que essa frase conquista o clique.
[Emoção] a única emoção dominante (curiosidade, choque, nostalgia, desejo, medo ou descrença) e uma linha sobre como o design consegue isso.
[Paleta de cores] 2 a 3 cores com códigos hex (#RRGGBB), cada uma marcada como dominante ou destaque, com contraste suficiente para se destacar num feed cheio.
[Risco de CTR] um erro comum que mata silenciosamente a taxa de cliques nesse tipo de thumbnail, e por que ele falha.
[Variações A/B] 2 versões alternativas, cada uma testando uma hipótese sobre o que gera o clique.
Formato da imagem: 16:9, 1280x720 no mínimo (3840x2160 recomendado), JPG ou PNG.`,
  };
}

/** Seções obrigatórias das respostas em texto (o sistema confere antes de guardar). */
export const TEXT_SECTIONS: Record<"gancho" | "roteiro" | "thumbnail", string[]> = {
  gancho: ["[0 a 5s]", "[5 a 20s]", "[20 a 40s]", "[40 a 60s]"],
  roteiro: ["[Fase 1 · Gancho]", "[Fase 2 · Preparação]", "[Fase 3 · Núcleo]", "[Fase 4 · Recompensa]"],
  thumbnail: ["[Fundo]", "[Primeiro plano]", "[Texto sobreposto]", "[Emoção]", "[Paleta de cores]", "[Risco de CTR]", "[Variações A/B]"],
};
