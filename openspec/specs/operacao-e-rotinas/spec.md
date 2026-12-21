# Operação e rotinas do servidor

## Purpose
Descreve o que mantém o ContentHub funcionando fora das telas: os laços internos que rodam no próprio servidor, as rotas que aceitam o token de rotina, a migração para white label, o container de produção, a demonstração local e a página pública de privacidade. As regras de cada fila e de cada publicação ficam nas specs das capacidades.
Documentado em 20/12/2026 a partir do código da main (commit 2182b0c).

## Requirements

### Requirement: Laços internos do servidor
O sistema SHALL ligar, uma vez na subida do servidor (`src/instrumentation.ts`), os laços da fila do Estúdio (a cada 10 s), das automações do direct (5 s), dos avisos do Lead Ads (15 s), do YouTube (envios a cada 15 s e manutenção de hora em hora) e, desde 21/12/2026 (commit db1f39e), do Radar de Virais (a cada 10 min, só trabalha com `RADAR_DIARIO=true`; ver a spec `radar-de-virais`). Os laços MUST NOT ligar sem `MONGODB_URI` nem com `STUDIO_LOOP` igual a `0`. A publicação de posts no Instagram não tem laço interno: depende da rota `/api/instagram/publish-due`.

#### Scenario: Laços desligados
- **WHEN** o servidor sobe com `STUDIO_LOOP` igual a `0`
- **THEN** nenhum dos cinco laços é ligado
- **AND** Estúdio, automações e Lead Ads só andam pelas rotas de rotina, e os envios e a manutenção do YouTube e a varredura diária do Radar não têm rota de rotina equivalente

#### Scenario: Automações e Lead Ads com a chave geral desligada
- **WHEN** o laço roda e `AUTOMACOES_ENABLED` ou `CRM_LEAD_ADS_ENABLED` não é `true`
- **THEN** o laço correspondente não processa nada naquela volta

#### Scenario: Volta anterior ainda em andamento
- **WHEN** o laço das automações ou do Lead Ads dispara enquanto a volta anterior não terminou
- **THEN** a nova volta é pulada

### Requirement: Rotas liberadas para o token de rotina
O proxy MUST deixar passar sem cookie de sessão, com `Authorization: Bearer` e `CRON_TOKEN` (16 ou mais caracteres), somente as rotas de `CRON_PATHS`: `/api/instagram/sync`, `/api/instagram/report`, `/api/instagram/publish-due`, `/api/estudio/worker`, `/api/automacoes/worker` e `/api/crm/lead-ads/processar`.

#### Scenario: Rota da lista
- **WHEN** uma rotina externa chama `/api/instagram/publish-due` com o token certo
- **THEN** o pedido chega à rota, que confere o token de novo

#### Scenario: Rotas com acesso de rotina fora da lista
- **WHEN** uma rotina externa chama `/api/trafego/sync`, `/api/concorrentes/atualizar` ou `/api/ofertas/atualizar` com o token certo e sem cookie
- **THEN** o proxy responde 401 e a rotina não roda, embora essas rotas declarem o acesso `org+cron`
- **AND** pela tela, com sessão, as três funcionam

#### Scenario: Token ausente ou curto no servidor
- **WHEN** `CRON_TOKEN` não existe ou tem menos de 16 caracteres
- **THEN** nenhum token de rotina é aceito

### Requirement: Migração para white label
O sistema SHALL oferecer `scripts/migrate-white-label.ts`, que cria a organização padrão, põe nela os registros sem organização, troca os índices únicos globais antigos pelos novos e garante o administrador inicial. Sem `--apply` MUST só contar, sem escrever; em banco que não é local, `--apply` MUST exigir também `--confirmo-producao`. Rodar de novo MUST NOT duplicar nada.

#### Scenario: Ensaio
- **WHEN** o script roda sem `--apply`
- **THEN** mostra quantos registros seriam movidos por coleção e nada é gravado

#### Scenario: Banco remoto sem confirmação
- **WHEN** o script roda com `--apply` num banco que não é local e sem `--confirmo-producao`
- **THEN** termina com erro antes de conectar

#### Scenario: Sobra de registros
- **WHEN** a aplicação termina e ainda há registro sem organização
- **THEN** o script termina com erro informando a quantidade

### Requirement: Container de produção
O sistema SHALL ser empacotado pelo `Dockerfile` em Node 20 com a saída `standalone` do Next.js, ffmpeg, Python com Pillow e numpy e o edge-tts em versão fixa, rodando como usuário sem privilégio na porta 3000, e MUST guardar a mídia em `MEDIA_DIR` (`/data/media`, declarado como volume).

#### Scenario: Build da imagem
- **WHEN** a imagem é construída
- **THEN** o build confere que o edge-tts e o numpy importam e falha se não importarem

### Requirement: Demonstração local
O sistema SHALL oferecer `npm run demo:db` (MongoDB em memória, porta 27117 ou `DEMO_DB_PORT`) e `npm run demo:seed` (clientes de exemplo), usando a Meta simulada de `IG_MOCK=1`.

#### Scenario: Encerrar o banco de demonstração
- **WHEN** o processo do `demo:db` é encerrado
- **THEN** os dados de exemplo somem

### Requirement: Página pública de privacidade
O sistema SHALL servir `/privacidade` sem login, indexável por buscadores, explicando os dados da conta, os dados do Google e do YouTube (incluindo o compromisso de Uso Limitado), prazos de guarda, como desconectar e apagar, cookies e direitos da LGPD.

#### Scenario: Visitante sem login
- **WHEN** alguém sem cookie abre `/privacidade`
- **THEN** a página é exibida, sem redirecionar para `/login`

#### Scenario: Contato de privacidade
- **WHEN** o e-mail de contato está vazio no código, como hoje
- **THEN** a página orienta falar com a Vínculo Digital pelo canal de atendimento da conta
