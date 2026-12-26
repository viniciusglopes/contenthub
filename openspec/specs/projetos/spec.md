# Projetos

## Purpose
Projetos agrupam posts e contas dentro de uma organização. Este spec cobre cadastro, edição e arquivamento em `/api/projects` (a publicação automática do YouTube, `ytAuto`, é documentada à parte). Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Listagem dos ativos
O sistema SHALL listar em `GET /api/projects` apenas os projetos ativos da organização da sessão, ordenados por nome.

#### Scenario: Projeto arquivado
- **WHEN** um projeto tem `active: false`
- **THEN** ele não aparece na lista

### Requirement: Criação de projeto
O sistema SHALL permitir a qualquer usuário logado criar projeto em `POST /api/projects`, com nome de 2 a 80 caracteres (maiores são cortados), e responder 201.

#### Scenario: Nome curto
- **WHEN** o nome tem menos de 2 caracteres
- **THEN** a resposta é 400 no campo `name`

#### Scenario: Valores padrão
- **WHEN** cor, ícone ou plataformas não são enviados
- **THEN** valem a cor `#f5c518`, o ícone "📱" e nenhuma plataforma

#### Scenario: Plataformas filtradas
- **WHEN** o corpo traz plataformas fora de instagram, tiktok, youtube, facebook e twitter
- **THEN** elas são descartadas

### Requirement: Endereço curto único por organização
O sistema MUST gerar o `slug` a partir do nome e garantir unicidade dentro da organização.

#### Scenario: Nome repetido
- **WHEN** o slug já existe na organização
- **THEN** recebe sufixo `-2`, `-3` e assim por diante

### Requirement: Edição de projeto
O sistema SHALL permitir em `PUT /api/projects/{id}` alterar nome, descrição (até 300 caracteres), cor `#rrggbb`, ícone (até 8 caracteres) e `active`; plataformas e slug não mudam por essa rota.

#### Scenario: Cor inválida
- **WHEN** a cor não é `#rrggbb`
- **THEN** ela é ignorada e a anterior permanece

### Requirement: Arquivamento sem exclusão
O sistema SHALL tirar um projeto de uso com `active: false`, sem rota de exclusão.

#### Scenario: Arquivar
- **WHEN** o usuário envia `{ active: false }`
- **THEN** o projeto some da lista e seus dados permanecem

### Requirement: Posse do projeto
O sistema MUST responder 404 quando o projeto não pertence à organização da sessão ou o id é malformado.

#### Scenario: Projeto de outro cliente
- **WHEN** alguém consulta ou edita o id de um projeto de outra organização
- **THEN** a resposta é 404 "Projeto não encontrado."
