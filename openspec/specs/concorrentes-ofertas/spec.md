# Concorrentes e ofertas

## Purpose
Acompanhamento de concorrentes por projeto (Instagram, YouTube, anúncios e produtos) e de ofertas pela contagem diária de anúncios ativos, com lista da organização e lista da casa. Documentado em 26/12/2026 a partir do código da main (e1e9704).

## Requirements

### Requirement: Cadastro de concorrentes e produtos
O sistema SHALL manter até 30 concorrentes por projeto, exigindo ao menos Instagram, YouTube ou página do Facebook, e até 300 produtos por projeto cadastrados à mão.

#### Scenario: Sem nenhuma fonte
- **WHEN** um concorrente é criado sem @, canal ou página
- **THEN** a resposta é 400

#### Scenario: Apagar concorrente
- **WHEN** um concorrente é apagado
- **THEN** o histórico é removido e os produtos ficam sem o vínculo

### Requirement: Atualização pública do concorrente
O sistema SHALL atualizar em `POST /api/concorrentes/atualizar` (login ou `CRON_TOKEN`) o Instagram por Business Discovery, com o token de uma conta de anúncio com Instagram ligado, e o YouTube pela chave da organização ou da casa, guardando uma foto diária de seguidores, inscritos e vídeos.

#### Scenario: Sem token ou chave
- **WHEN** falta o token da Meta ou a chave do YouTube
- **THEN** o resultado vem como `sem_token` ou `sem_chave` com a explicação

#### Scenario: Cron
- **WHEN** a chamada vem com `CRON_TOKEN`
- **THEN** são percorridos os concorrentes das organizações ativas (até 200 por organização)

### Requirement: Anúncios do concorrente
O sistema SHALL tentar a API da Biblioteca de Anúncios em `POST /api/concorrentes/[id]/anuncios` e sempre devolver o link da busca pública filtrada no Brasil, avisando que a API só traz anúncio comercial que alcançou a União Europeia. O sistema não lê as páginas públicas da Biblioteca.

#### Scenario: Sem conta de anúncio
- **WHEN** a organização não tem token da Meta
- **THEN** o resultado traz o erro explicativo e o link público

### Requirement: Ofertas da organização
O sistema SHALL permitir até 500 ofertas por organização, com etiquetas e contagem `api` (exige id numérico da página) ou `manual`, sem repetir a página na criação.

#### Scenario: Contagem por API sem página
- **WHEN** a oferta usa `api` sem `pageId`
- **THEN** a resposta é 400

#### Scenario: Página repetida
- **WHEN** se cria uma oferta com página já cadastrada
- **THEN** a resposta é 409

### Requirement: Contagem diária pela API
O sistema MUST contar anúncios ativos em `POST /api/ofertas/atualizar` paginando a API oficial (países de `OFFERS_AD_COUNTRIES`, da configuração do administrador ou os 27 da União Europeia), com o token da conta de anúncio da organização ou, com o módulo ligado, o da casa. No cron conta as organizações ativas e a lista da casa.

#### Scenario: Contagem manual no dia
- **WHEN** já existe contagem manual de hoje
- **THEN** a API não a sobrescreve

#### Scenario: Teto de páginas
- **WHEN** a paginação para no limite (`OFFERS_MAX_PAGES`, padrão 40, de `OFFERS_PAGE_SIZE`, padrão 250)
- **THEN** a contagem é marcada como incompleta

### Requirement: Contagem manual
O sistema SHALL aceitar contagem manual de hoje ou de até 7 dias atrás, inteira entre 0 e 1.000.000, com observação de origem, registrando quem informou.

#### Scenario: Sem observação
- **WHEN** a observação tem menos de 3 caracteres
- **THEN** a resposta é 400

### Requirement: Variação e selo
O sistema SHALL calcular variação de 1 e 7 dias, gráfico de 30 dias e um selo pelas regras em ordem (padrão: Escalando, Crescendo, Caindo, Estável, além de "Parou" e "Sem histórico"), e oferecer histórico de 90 dias.

#### Scenario: Sem comparação de 7 dias
- **WHEN** não há contagem entre 7 e 10 dias antes
- **THEN** nenhuma regra baseada em variação se aplica

### Requirement: Favoritos
O sistema SHALL guardar favoritos por usuário, para ofertas da organização e da casa.

#### Scenario: Favoritar oferta da casa sem módulo
- **WHEN** o usuário não tem acesso ao módulo
- **THEN** a resposta é 404

### Requirement: Lista da casa
O sistema MUST permitir que só o administrador da plataforma crie, edite, arquive e conte ofertas da casa; clientes a consultam, com relatório do mês, somente com `Organization.offersEnabled`.

#### Scenario: Módulo desligado
- **WHEN** um cliente sem o módulo chama `GET /api/ofertas/casa`
- **THEN** a resposta é 403

#### Scenario: Apagar da casa
- **WHEN** o administrador apaga uma oferta da casa
- **THEN** ela é arquivada e o histórico é mantido

### Requirement: Configuração do módulo
O sistema SHALL deixar o administrador definir regras do selo (1 a 10), países e o token da casa em `/api/admin/ofertas/config`; o token é guardado cifrado e nunca devolvido.

#### Scenario: Testar token
- **WHEN** o administrador pede o teste
- **THEN** é feita uma chamada à API e o resultado fica registrado
