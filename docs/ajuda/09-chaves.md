---
id: chaves-e-integracoes
titulo: Chaves de IA, integrações e teto de gasto
resumo: Onde cadastrar as chaves de IA, quem pode usar cada uma, os limites do mês e onde ver o gasto.
ordem: 9
tags: hub de ia, consumo, pedidos, tokens, cota, nvidia, groq, openrouter, limite, reais, quem pode usar, grátis, ia, chave, anthropic, openai, google, custo, teto, integrações
---
# Chaves de IA e teto de gasto

As chaves ficam no **Hub de IA**, no menu principal, e valem para **todos os projetos** da conta. Em cada chave você escolhe quais redes podem usar:

- **Texto**: temas e roteiros do Estúdio; etapas do YouTube, da nota do nicho ao briefing da thumbnail.
- **Voz**: narração do Reel e do Reel com cenas.
- **Imagem**: fundo das cenas do Reel.
- **Vídeo**: cenas do Reel com vídeo de IA.

Sem chave nenhuma o Estúdio já funciona: você escreve o roteiro e o sistema faz a arte e o vídeo. A IA entra para **escrever roteiros**, **narrar** (Reel comum) e **gerar imagem ou vídeo**.

## Cadastrar uma chave

1. No menu, clique em **Hub de IA** e fique na aba **Chaves de IA**.
2. Escolha o serviço, cole a chave e marque para que ela serve (texto, voz, imagem, vídeo).
3. Clique em **Testar**.

**O que você deve ver:** "Chave funcionando". A chave fica guardada criptografada e não volta para a tela.

Se tiver mais de uma chave para a mesma finalidade, a ordem define quem tenta primeiro; se uma falhar, a próxima liberada para a mesma rede tenta.

## Quem pode usar cada chave

1. Na chave, clique em **Editar**.
2. Em **Quem pode usar**, deixe **Todas as áreas** ou marque **Só estas** e escolha: YouTube, Instagram, TikTok, Facebook, X ou Sem rede definida.
3. Clique em **Salvar**.

- Vale a **rede para onde o conteúdo vai**, não a tela aberta. No Estúdio você escolhe em **Para quais redes**; o módulo YouTube conta sempre como YouTube.
- Post para duas redes só usa chave liberada para **as duas**.
- Se a chave falhar ou bater o limite, o sistema nunca usa uma chave de outra rede: ele avisa.

## Limites em reais

- **Por IA**: campo **Limite por mês (R$)** dentro da chave.
- **Por rede**: quadro **Limite por rede**, na mesma aba.
- Vazio quer dizer sem limite. O valor é **estimado** pela tabela de preços, e o sistema confere antes de gerar.
- Post para duas redes conta inteiro no limite das duas.
- Em **80%** e em **100%** aparece um aviso no Hub e no menu.

## Grátis primeiro

Dá para marcar **plano grátis** na voz (Azure Speech e Google Text-to-Speech) e no texto (Google, Groq, OpenRouter e NVIDIA). No texto, o custo fica **R$ 0**, não conta nos limites e não pede confirmação; o uso continua aparecendo.

> Se o projeto tiver **cobrança ativada** no site do provedor, ele cobra mesmo assim, e o ContentHub não vê. Na chave do Google, só o texto é grátis: imagem, voz e vídeo continuam pagos.

Passo a passo de cada um: [Google Gemini](artigo:chave-google-gemini), [Groq](artigo:chave-groq), [OpenRouter](artigo:chave-openrouter) e [NVIDIA, só para teste](artigo:chave-nvidia).

Em **Ordem das IAs**, **Grátis primeiro** tenta antes as chaves que você marcou como **plano grátis**. Chave sem marcar conta como paga. Em **Manual** vale só a ordem das setas. A voz escolhida num padrão de vídeo não muda.

## Teto do mês

- Cada conta tem um **teto mensal** de gasto com IA (padrão de US$ 5). Só o administrador da plataforma muda.
- Antes de uma geração paga aparece o custo estimado; acima de um valor pequeno, você confirma.
- Bateu o teto, as gerações com IA param até o mês virar.

## Consumo de cada API

Em cada chave da lista aparecem os pedidos e o consumo de **hoje** e do **mês**, as falhas e o custo em reais.

- A **barra** só aparece quando existe um limite conhecido: lido no Groq, OpenRouter ou ElevenLabs (com a hora da leitura), ou a cota de voz cadastrada na chave. Em 80% e 100% o Hub e o menu avisam.
- Google (texto) e NVIDIA não informam a cota: aparece só o que o ContentHub contou, com link para o painel oficial.
- Uso da mesma chave **fora do ContentHub** não entra na nossa contagem.
- "Hoje" segue a virada da cota do provedor quando ela é conhecida; a tela mostra quando começou.

## Onde ver o gasto

**Hub de IA**, aba **Uso e custos**: consumo por API, por rede e por dia, e cada chamada com serviço, modelo e custo (cotação do dia).

> O **Reel com cenas** usa por padrão uma voz neural gratuita. Com chave do **Azure Speech** ou do **Google Cloud Text-to-Speech**, as vozes deles aparecem em **Estúdio › Vozes**; o uso fica na cota grátis de cada um (o sistema avisa em 80% e volta para a voz gratuita em 100%). Só o roteiro escrito pela IA é cobrado, se você usar.

## Outras integrações

- [YouTube](artigo:youtube) e [Pexels](artigo:pexels).
- Instagram: [Token do Instagram](artigo:token-instagram). Anúncios: [Token da Meta para Tráfego](artigo:token-meta-ads).
