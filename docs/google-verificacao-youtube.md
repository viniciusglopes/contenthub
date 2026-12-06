# Verificação do app no Google e auditoria do YouTube

Conferido na documentação oficial do Google em 06/12/2026. Nada foi enviado.

## O que cada processo resolve

| Processo | Quando precisa | Resultado |
|---|---|---|
| Verificação do app OAuth (escopos sensíveis) | Para tirar o aviso de app não verificado e o teto de 100 contas Google | Qualquer cliente conecta sem aviso |
| Auditoria da API do YouTube | Só para pedir mais cota, ou se o Google chamar | Mais de 100 envios por dia |

Desde 02/11/2026 o YouTube não prende mais como privado o vídeo enviado por app sem auditoria
(histórico de revisões da YouTube Data API). O envio sempre privado é regra do ContentHub
(`privacyStatus` fixo no servidor), não do Google.

## Verificação do app OAuth

| Item | Situação |
|---|---|
| App Externo e publicado (Em produção) | Vinicius, no console |
| Domínio `vinculodigital.com.br` verificado no Search Console por dono ou editor do projeto | pendente |
| Página inicial pública, no mesmo domínio, explicando o app e com link para a privacidade (tela de login não serve) | **pendente, não existe** |
| Política de privacidade pública | pronta em `/privacidade`, no ar depois do deploy; falta razão social, CNPJ, endereço, e-mail de privacidade e encarregado (LGPD) |
| Mesmo link de privacidade na tela de consentimento e na página inicial | pendente |
| Nome igual no app, no console e no vídeo (ContentHub). Sem logotipo por enquanto | pendente |
| E-mails de suporte e de contato do desenvolvedor atualizados | pendente |
| Justificativa de cada escopo | pronta abaixo |
| Vídeo demonstrativo | roteiro pronto abaixo; gravar com conta real |
| Avaliação de segurança externa (CASA) | não se aplica: os três escopos são sensíveis, não restritos |

### Textos prontos (enviar em inglês)

**youtube.readonly**

> ContentHub is a content planning tool for businesses and creators. After the channel owner
> connects, we read the channel's name, picture, handle, statistics and list of uploaded videos.
> We show the channel and ask the owner to confirm it before saving the connection, and then show
> subscriber, view and video counts inside the owner's workspace. A narrower scope does not allow
> reading the authenticated user's channel and private uploads.

**yt-analytics.readonly**

> We show the channel owner watch time, average percentage viewed and subscribers gained, for the
> channel and per video, so they can see which planned videos hold attention. These metrics are not
> available in the YouTube Data API. We do not request monetary reports.

**youtube.upload**

> When a video is finished, the channel owner picks the file, reviews title, description, tags,
> audience and altered content settings, confirms the destination channel and clicks to upload.
> ContentHub uploads that single video as private. It never uploads without this explicit action.
> This is the narrowest scope that allows uploads.

### Roteiro do vídeo (YouTube, não listado, sem cortes no fluxo)

1. Página inicial pública e política de privacidade, com o endereço visível.
2. Login no ContentHub, YouTube, aba Canal conectado. Mostrar o aceite e os links.
3. Conectar com Google. Na tela de consentimento, trocar o idioma para **English**, mostrar o nome do app, o endereço com o client ID e os três escopos.
4. Confirmar o canal no ContentHub (uso de youtube.readonly).
5. Mostrar números, retenção e tempo assistido (uso de yt-analytics.readonly).
6. Abrir um cartão Pronto, enviar um vídeo e mostrar que ele chegou privado no YouTube Studio (uso de youtube.upload).
7. Desconectar e mostrar que o ContentHub saiu da página de permissões da conta Google.

## Projeto Google usado

`contenthub-voz`, que já existe, tem cobrança e atende a voz. A tela de consentimento, o teto de 100
contas e a verificação valem para o projeto inteiro. A cota do YouTube é dividida com qualquer chave
do YouTube criada nele. Se o Google suspender o projeto por regra do YouTube, a voz pode cair junto.

## Auditoria da API do YouTube (se um dia for preciso)

| Exigência | Situação |
|---|---|
| Aceite dos Termos do YouTube e links de privacidade e de revogação | pronto |
| Dados da API atualizados ou apagados em 30 dias; exclusão em 7 dias a pedido | pronto no sistema; **deixar `ytconnections`, `ytpendings` e `ytuploads` fora dos backups manuais do banco** |
| Título e descrição enviados sem alteração do app | pronto |
| Deixar a pessoa escolher público, privado ou não listado (Required Minimum Functionality) | **não atende**: hoje é sempre privado, por decisão da casa |
| Não derivar métricas nem análises de dados da API sem permissão (III.E.4.h) | **risco**: a análise de concorrentes manda dados públicos do YouTube para IA |
| Acesso de demonstração para o auditor, documentos e prints | pendente |
| Formulário de auditoria e extensão de cota | não enviado |

## Fora desta versão

CTR da thumbnail: não existe na YouTube Analytics API. Só nos relatórios em lote da YouTube
Reporting API (`channel_reach_basic_a1`), que é uma terceira API e exige rotina diária própria.
