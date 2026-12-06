---
id: admin-youtube-google
titulo: "Admin: ligar canais do YouTube"
resumo: Criar o cliente OAuth no Google uma vez, cadastrar no ContentHub e liberar por conta.
ordem: 92
admin: true
tags: admin, youtube, google, oauth, json, integrações, verificação
---
# Ligar canais do YouTube (administrador)

Você faz isto **uma vez**, no projeto que já existe: **contenthub-voz** (o mesmo da voz). Não crie outro projeto. O cliente final nunca vê o Google Cloud.

Em **Branding**, preencha:

- Nome do app: **ContentHub**.
- Página inicial: https://contenthub.vinculodigital.com.br
- Política de privacidade: https://contenthub.vinculodigital.com.br/privacidade
- **Não envie logotipo por enquanto.**

:::fora Console do Google Cloud
link: https://console.cloud.google.com/apis/library
caminho: Em **Biblioteca**, ative a **YouTube Data API v3** e a **YouTube Analytics API** > Em **Público-alvo**, deixe **Externo** e clique em **Publicar app** > Em **Clientes**, clique em **Criar cliente** > Tipo **Aplicativo da Web** > Cole a URI de redirecionamento, que está em Clientes › Integrações > Crie e baixe o **JSON**
copie: Todo o conteúdo do arquivo JSON
cole: **Clientes** › **Integrações** › **Google: ligar canais do YouTube**
desenho: google-cloud-oauth
:::

## Cadastrar e liberar

1. Em **Clientes**, abra a aba **Integrações**, cole o JSON e clique em **Salvar**. O segredo fica criptografado e não volta para a tela.
2. **O que você deve ver:** "O Google reconheceu o cliente, o segredo e a URI de retorno".
3. Na aba **Clientes**, abra a conta, marque **Ligar o canal do YouTube com o Google** e salve. Desligado é o padrão.

## Limites

- App em modo **Teste**: a conexão cai a cada 7 dias. Use **Publicar app**.
- App sem verificação: aviso na tela do Google e no máximo **100 contas Google** no total.
- Cota do projeto, somando todos os clientes: 100 envios de vídeo por dia e 10.000 unidades de leitura.
- Trocar ou apagar o cliente OAuth só com todos os canais desconectados.
