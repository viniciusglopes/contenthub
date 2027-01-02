# Projetos

## Purpose
Define o cadastro de projetos, a unidade dentro de uma organização à qual se ligam contas sociais, posts e demais dados de conteúdo. Cobre `src/models/Project.ts`, `assertProject` de `src/lib/orgs.ts` e as rotas `/api/projects` e `/api/projects/[id]`. A política de publicação automática do YouTube (`ytAuto`) guardada no projeto é tratada na spec do YouTube. Criado em 01/01/2027 a partir do código da main.

## Requirements

### Requirement: Projeto pertence a uma organização
Todo projeto SHALL pertencer a uma organização (plugin de tenant) e o slug MUST ser único apenas dentro da organização.

#### Scenario: Mesmo nome em clientes diferentes
- **WHEN** dois clientes criam projetos com o mesmo nome
- **THEN** ambos recebem o mesmo slug sem conflito

### Requirement: Listar projetos
`GET /api/projects` SHALL devolver, para qualquer usuário logado, apenas os projetos ativos da organização efetiva, ordenados por nome.

#### Scenario: Projeto desativado some da lista
- **WHEN** um projeto está com `active: false`
- **THEN** ele não aparece na listagem

### Requirement: Criar projeto
`POST /api/projects` SHALL criar o projeto na organização da sessão com nome de 2 a 80 caracteres, slug derivado do nome (com sufixo `-2`, `-3`... se já existir na organização), descrição até 300 caracteres, cor `#rrggbb` (senão o padrão), ícone até 8 caracteres (padrão 📱) e plataformas filtradas para `instagram`, `tiktok`, `youtube`, `facebook` e `twitter`.

#### Scenario: Nome curto
- **WHEN** o nome tem menos de 2 caracteres
- **THEN** o sistema responde 400 no campo `name` com "Dê um nome ao projeto."

#### Scenario: Plataforma desconhecida
- **WHEN** a lista de plataformas inclui um valor fora das cinco aceitas
- **THEN** esse valor é descartado

### Requirement: Ler e editar projeto
`GET` e `PUT /api/projects/[id]` SHALL operar só em projeto da organização da sessão; o `PUT` MUST aceitar nome (2 a 80), descrição (até 300), cor válida, ícone (até 8) e `active`, ignorando cor inválida.

#### Scenario: Projeto de outro cliente
- **WHEN** alguém pede o id de um projeto de outra organização
- **THEN** recebe 404 "Projeto não encontrado."

### Requirement: Desativar sem apagar
O sistema SHALL retirar um projeto de cena por `{ active: false }`, e MUST NOT expor rota que apague projeto.

#### Scenario: Tirar projeto de cena
- **WHEN** o usuário desativa um projeto
- **THEN** o registro continua no banco e sai da listagem

### Requirement: Projeto vindo do navegador é conferido
Toda rota que recebe id de projeto SHALL conferir pelo `assertProject` que o projeto é da organização da sessão antes de usá-lo, respondendo 404 caso contrário.

#### Scenario: Conta social ligada a projeto alheio
- **WHEN** um usuário cadastra conta social apontando para projeto de outro cliente
- **THEN** recebe 404 e nada é gravado
