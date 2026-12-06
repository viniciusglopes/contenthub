---
id: vozes
titulo: Vozes (Azure e Google)
resumo: Ouvir as vozes do Azure e do Google, escolher a voz do canal e acompanhar a cota grátis.
ordem: 12
tags: voz, vozes, narração, azure, google, prévia, cota, masculina, feminina
---
# Vozes

Em **Estúdio › Vozes** ficam as vozes de narração da **Microsoft Azure** e do **Google Cloud**, em português do Brasil e em espanhol (México, EUA e Espanha).

## Ouvir e escolher
1. Escolha o **idioma**. Se quiser, filtre por **provedor** (Azure ou Google) e por **tipo** (Padrão, HD ou Nova).
2. As vozes aparecem separadas em **Masculinas** e **Femininas**. Toque no **play** para ouvir a prévia.
3. Gostou? Toque em **Usar no canal**, escolha o projeto, o padrão de vídeo, a velocidade, o tom e, quando a voz tiver, o estilo (por exemplo "voz suave").
4. Toque em **Gravar no padrão**. Os próximos vídeos desse padrão saem com essa voz.

> Ouvir a prévia **não gasta** a cota: ela foi gravada uma vez e fica guardada.

## Tipos de voz
- **Padrão**: voz neural comum.
- **HD**: mais natural (Azure Dragon HD, Google Chirp 3 HD e Studio).
- **Nova**: geração nova da Microsoft (MAI-Voice), ainda em prévia por lá.

Vozes do Google e as **Nova** do Azure não informam o tempo de cada palavra: a legenda do vídeo é sincronizada por estimativa. As vozes Chirp HD do Google e as **Nova** não aceitam ajuste de tom.

## Chave e cota grátis
- Cada provedor precisa de uma chave em **Hub de IA › Chaves de IA** (Azure: chave e região do recurso Speech; Google: chave da API Text-to-Speech). Sem chave da conta, vale a chave da plataforma, quando liberada.
- O uso é contado **por provedor**, em caracteres. O padrão é 500 mil caracteres por mês no Azure (plano grátis F0) e 1 milhão no Google; dá para mudar no campo **Cota mensal** da chave.
- Em **80%** a tela Vozes avisa. Em **100%** os vídeos passam sozinhos para a voz gratuita (edge-tts) até o mês virar.
- Se o provedor não responder na hora do vídeo, o vídeo inteiro é narrado na voz gratuita mais parecida (mesmo idioma e gênero) e a nota do rascunho explica o motivo. O vídeo nunca mistura vozes.
