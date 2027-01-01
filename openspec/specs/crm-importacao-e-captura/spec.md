# CRM: importação de planilha e formulários de captura

## Purpose
Descreve duas portas de entrada de leads no CRM: a importação de planilha CSV com prévia antes de gravar (`POST /api/crm/importar`, `src/lib/crm/importer.ts`) e os formulários de captura com endereço público `/api/captura/<org>/<código>` para páginas próprias do cliente ou links de post (`src/lib/crm/capture.ts`, cadastro em `/api/crm/capturas`). Ambas passam pela entrada única de leads e só guardam e-mail/telefone com consentimento. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Prévia da planilha antes de gravar
A importação SHALL analisar o CSV (vírgula, ponto e vírgula ou tabulação; aspas no padrão RFC 4180) e, sem `commit: true`, MUST apenas devolver cabeçalho, mapa de colunas, contagens e até 300 linhas de prévia, sem gravar nada.

#### Scenario: Prévia sem commit
- **WHEN** um membro envia `{ csv }` sem `commit`
- **THEN** a resposta traz `committed: false` e a situação de cada linha (`new`, `update`, `dup_file` ou `invalid`) com uma mensagem

### Requirement: Limites e validação da planilha
A importação MUST recusar arquivo vazio, acima de 2 MB, sem ao menos uma linha além do cabeçalho ou com mais de 5000 linhas, e MUST validar o mapa de colunas: destinos permitidos, sem duas colunas para o mesmo campo fixo e com ao menos uma coluna de nome, e-mail, telefone ou @.

#### Scenario: Arquivo grande demais
- **WHEN** o CSV tem mais de 2 MB
- **THEN** a resposta é 400 "Arquivo grande demais (máximo 2 MB). Divida em partes."

#### Scenario: Mapa sem identificação
- **WHEN** nenhuma coluna aponta para nome, e-mail, telefone ou @
- **THEN** a resposta é 400 pedindo para dizer qual coluna identifica a pessoa

### Requirement: Mapa de colunas sugerido pelo cabeçalho
Quando o mapa não é enviado, o sistema SHALL sugerir o destino de cada coluna pelo nome do cabeçalho (nome, e-mail, telefone, @, etiquetas, valor, etapa, `utm_*`) e tratar as demais como campo personalizado `field:<chave>`.

#### Scenario: Cabeçalho "Celular"
- **WHEN** a planilha tem a coluna "Celular" e nenhum mapa é enviado
- **THEN** essa coluna é mapeada para `phone`

### Requirement: Classificação das linhas e repetidos
Cada linha SHALL ser marcada como inválida (e-mail, telefone ou valor inválido, ou sem identificação), repetida no arquivo (mesmo e-mail ou telefone de linha anterior: só a primeira entra), atualização (já existe contato com o mesmo e-mail, telefone ou @ na organização) ou nova; etapa desconhecida cai na etapa padrão escolhida.

#### Scenario: Linha repetida
- **WHEN** duas linhas têm o mesmo e-mail
- **THEN** a segunda fica como `dup_file` com a mensagem "repetida no arquivo: só a primeira entra"

### Requirement: Consentimento declarado na importação
E-mail e telefone da planilha MUST ser guardados somente quando quem importa marca `consent: true` e informa `consentBasis` com pelo menos 3 caracteres; sem isso, as linhas entram sem e-mail/telefone e a contagem `droppedContact` mostra quantas foram afetadas.

#### Scenario: Consentimento sem base
- **WHEN** a importação tem `consent: true` e `consentBasis` vazio
- **THEN** a resposta é 400 pedindo de onde vieram os contatos e como autorizaram

#### Scenario: Gravação confirmada
- **WHEN** a importação é enviada com `commit: true`
- **THEN** cada linha válida passa pela entrada única de leads com origem `import`, etiqueta extra, funil, etapa e responsável escolhidos, e a resposta traz `result` com criados, atualizados e falhos

### Requirement: Cadastro de formulários de captura
O sistema SHALL permitir a membros criar e editar formulários de captura (no máximo 50 por organização) com nome, funil/etapa, responsável, etiquetas, campos pedidos (`email`, `phone` ou `both`), texto de consentimento de até 600 caracteres, endereço de obrigado `https` válido e post do Instagram opcional; apagar MUST exigir o dono. Cada formulário recebe um código sorteado de 64 bits e a tela recebe a URL pública e o HTML pronto para colar.

#### Scenario: Endereço de obrigado inválido
- **WHEN** o formulário é salvo com um `redirectUrl` que não é um endereço http(s) válido
- **THEN** a resposta é 400 "Endereço de obrigado inválido: use https://..."

### Requirement: Ficha anti-robô no endereço público
`GET /api/captura/<org>/<código>` SHALL devolver, apenas para formulário ativo de organização ativa, uma ficha assinada com carimbo de tempo, os campos pedidos e o texto de consentimento (o padrão quando o formulário não tem um); o envio MUST ser recusado se a ficha faltar, tiver menos de 2 segundos ou mais de 2 horas.

#### Scenario: Envio rápido demais
- **WHEN** o formulário é enviado menos de 2 segundos depois da emissão da ficha
- **THEN** a resposta é 400 "Envio rápido demais. Confira os dados e envie de novo."

#### Scenario: Formulário inativo
- **WHEN** alguém chama o endereço de um formulário desativado
- **THEN** a resposta é 404 "Formulário não encontrado."

### Requirement: Defesas do envio público
O envio (`POST`) MUST aceitar corpo de até 16 KB em JSON ou formulário HTML, descartar silenciosamente envios com o campo-isca `website` preenchido (respondendo como sucesso), limitar a 5 envios a cada 10 minutos por IP e formulário (guardando só o hash do IP) e a 300 por hora por organização, e exigir a caixa de consentimento marcada.

#### Scenario: Campo-isca preenchido
- **WHEN** o corpo chega com `website` preenchido
- **THEN** a resposta é de sucesso e nenhum lead é gravado

#### Scenario: Teto por IP
- **WHEN** o mesmo IP envia o sexto formulário em 10 minutos
- **THEN** a resposta é 429 "Muitos envios seguidos. Tente de novo daqui a alguns minutos."

### Requirement: Lead criado pela captura sem expor dados
Um envio válido SHALL criar ou atualizar o lead com origem `landing`, toque `landing` (ou `link` quando o formulário tem post), UTMs do corpo ou da URL da página, consentimento do canal `landing` com versão do texto, e somar o contador do formulário; a resposta MUST conter apenas ok/erro e o endereço de obrigado, com CORS aberto e `X-Robots-Tag: noindex`. No formulário HTML comum, sucesso com endereço de obrigado redireciona com 303.

#### Scenario: Formulário HTML com obrigado
- **WHEN** um envio `application/x-www-form-urlencoded` válido chega para um formulário com `redirectUrl`
- **THEN** a resposta é um redirecionamento 303 para a página de obrigado
