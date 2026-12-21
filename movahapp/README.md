# Movah

Rede social de **fitness, saúde e bem-estar** construída com Next.js, TypeScript e Supabase.

O app real da Movah não usa dados simulados: as telas leem e gravam dados reais no Supabase Auth, Postgres, Storage e Realtime. A única exceção é a rota opcional `/local` (modo local de teste, claramente rotulada), feita só para o dono ver as telas no próprio computador antes de conectar o Supabase — ver seção própria abaixo. As vendas começam com **Pix manual por WhatsApp**: a Movah cria a solicitação/pedido pendente com código, abre a conversa e só libera acesso/confirma pedido depois que o admin conferir o Pix na conta e confirmar no painel. Provedor automático/webhook fica para depois.

Identidade visual oficial: base preta com degradê roxo → magenta → laranja. A logo aprovada está em `public/movah-logo.webp`; o ícone derivado do símbolo está em `public/movah-icon.png` e `app/icon.png`.

## O que já está implementado

### Rede social

- Cadastro, login, confirmação por e-mail, recuperação e redefinição de senha.
- Perfis públicos ou privados, foto, bio, site e meta fitness.
- Feed de quem você segue mais publicações oficiais ativas para todos, explorar, busca de pessoas/legendas e hashtags.
- Sugestões de pessoas para seguir.
- Publicações com foto, vídeo e carrossel de várias mídias.
- Vídeos curtos em tela cheia, com vídeos oficiais ativos priorizados.
- Stories de 24 horas, com registro de visualização.
- Curtidas, comentários, compartilhamento por link e publicações salvas.
- Seguidores, solicitações para perfis privados, bloqueios e denúncias.
- Notificações de curtidas, comentários, seguidores e mensagens, com atualização em tempo real.
- Mensagens privadas e grupos, com envio de foto, vídeo ou PDF, também em tempo real.
- Configurações de perfil, privacidade, notificações, senha e exportação dos próprios dados.

### Evolução fitness

- Linha do tempo de evolução com data, foto, peso, gordura corporal e medidas.
- **Privada por padrão**: cada registro nasce privado.
- Compartilhamento opcional por registro: privado, seguidores aceitos ou público para usuários da Movah.
- Sequência de fotos da evolução com play/pausa e controle manual.
- As fotos ficam em bucket privado e só são entregues por URL assinada para quem pode ver aquele registro específico.

### Área Saúde (Minha jornada)

- Água do dia (registro rápido, meta editável, histórico de 7 dias, desfazer), IMC ligado ao peso mais recente da evolução, vácuo com cronômetro/séries/histórico e calculadora de calorias/macros (Mifflin-St Jeor).
- Só com **consentimento específico de dado de saúde** (versão e data registrados, revogável em Configurações/Saúde; revogar para a coleta no banco). Tabelas privadas próprias (`health_*`) com RLS só do dono: a administração não lê dado de saúde individual. Exportação inclui a Saúde; apagar dados de saúde sem excluir a conta é possível; excluir a conta apaga a Saúde junto.
- Estimativas declaradas, sem diagnóstico, prescrição ou promessa de resultado. Sem anamnese e sem botão de compartilhar dado de saúde.

### Programas de treinamento

- Marketplace de programas oficiais.
- **Somente o admin da plataforma cria, edita e publica programas.** Usuários comuns não publicam projetos pagos.
- Módulos, aulas em vídeo/texto/treino, material complementar, prévia gratuita e progresso por aula.
- Matrícula gratuita funcional para programas com preço zero.
- Programa pago: botão **Comprar pelo WhatsApp** cria/reaproveita solicitação
  pendente com código `MOV-P-...`, valor congelado e prazo de 48 horas, e abre
  o WhatsApp da Movah com mensagem pronta. Acesso só libera após o admin
  conferir o Pix na conta e confirmar no painel.
- Conteúdo pago separado dos metadados e protegido por RLS + Storage privado.

### Loja fitness

- Categorias, produtos, fotos, estoque e variações como tamanho, cor ou peso.
- **Somente o admin da plataforma vende.** Usuários comuns não anunciam produtos.
- Carrinho persistente por usuário, com quantidades e subtotal reais.
- Finalização pelo WhatsApp: coleta dados mínimos de entrega, cria pedido
  pendente com código `MOV-L-...`, itens/variações e valores congelados, limpa
  o carrinho e abre a conversa com o resumo.
- Estoque não baixa na solicitação; pedidos pendentes dentro do prazo contam
  como reserva lógica e a baixa acontece só na confirmação do Pix pelo admin.
- **Minhas compras**: usuário vê código, status, prazo e retoma a conversa no
  WhatsApp; confirmação/cancelamento/expiração geram notificação interna.

### Administração profissional separada (`/admin`) e moderação

- Página separada e profissional em **`/admin`**, pensada principalmente para
  computador e responsiva no celular: sidebar fixa agrupada em Visão do negócio,
  Comercial e Comunidade, com Dashboard, Clientes/Usuários, Auditoria, CRM/Funil,
  Oficiais, Programas, Loja, Pedidos e Pix, Conteúdo e Denúncias; topo fixo com
  ações rápidas, busca global administrativa, perfil do admin, voltar para a
  Movah e sair. No celular, a navegação vira faixa horizontal, o dashboard fica
  compacto e os Kanbans rolam por colunas. O item **Admin/Moderação** no menu do
  app leva para essa página.
- Guard de acesso: sem login, redireciona para `/login?next=/admin`; usuário comum
  vê acesso negado; conta suspensa não entra; Supabase não configurado mostra a
  tela honesta de configuração, sem dados simulados.
- **Dashboard completo somente do admin**, com dados reais via RPC protegida:
  usuários totais/novos hoje/7/30 dias, suspensos, posts, vídeos curtos, stories
  ativos, comentários, programas, matrículas, produtos, solicitações aguardando
  Pix, receita Pix manual confirmada no período, ticket médio real, funil de
  conversão solicitação → Pix confirmado por coorte, denúncias abertas, gráficos
  SVG de 7/30/90 dias (cadastros, publicações/vídeos, pedidos e receita),
  rankings de conteúdo/programas/produtos/usuários ativos e alertas de Pix
  aguardando, estoque baixo, denúncias e oficiais agendados/expirando.
- **CRM / Funil comercial somente do admin**: Kanban desktop das solicitações
  Pix manual do WhatsApp Business em Aguardando Pix, Pix confirmado, Preparando,
  Enviado, Entregue, Acesso liberado e Cancelado/expirado, com código, cliente,
  item/programa, valor, tempo aguardando, prazo de 48 horas, alertas de atraso,
  filtros/busca persistentes na sessão e totais por coluna. Arrastar ou usar
  “Mover para” nunca confirma Pix sozinho: mover para confirmado/acesso liberado
  abre a mesma confirmação explícita de conferência na conta e usa a RPC
  idempotente existente, com auditoria, liberação de matrícula ou baixa de
  estoque. Transições inválidas são recusadas com erro claro e o card permanece
  na coluna real. No celular, as colunas rolam horizontalmente e os botões/select
  permitem confirmar e mover sem arrastar.
- **CRM de clientes/usuários somente do admin**: tabela desktop densa, ordenável
  e filtrável, com cadastro, última atividade conhecida, conteúdo, matrículas
  ativas/total, pedidos, total Pix confirmado, Pix aguardando e status;
  segmentos rápidos Novos, Compradores, Alunos ativos, Aguardando Pix, Inativos
  e Suspensos calculados no banco. O detalhe abre em painel lateral/drawer com
  resumo comercial, timeline, perfil, seguidores/seguindo,
  posts/vídeos/stories/comentários, matrículas, pedidos, pagamentos, denúncias e
  ações administrativas. A evolução aparece somente em contagens — fotos, peso,
  medidas e notas privadas não são expostos ao admin; mensagens privadas também
  ficam fora.
- **Rastreio/auditoria**: linha do tempo de cadastros, publicações, vídeos,
  comentários, stories, denúncias, solicitações/pedidos, confirmações e
  cancelamentos Pix, matrículas e ações de admin/moderação, com filtros por
  categoria, busca, usuário e período, paginação e exportação CSV pelo admin.
  Mensagens privadas e evolução privada não entram no rastreio.
- Exportação CSV real de usuários filtrados, pedidos/Pix carregados e auditoria
  filtrada, somente para admin.
- **Publicações oficiais/promocionais do admin**: criar, editar, fixar, priorizar,
  agendar início/fim, encerrar, reativar e excluir posts e vídeos curtos.
  Durante o período ativo, aparecem no feed de todos, mesmo de quem não segue o admin;
  são priorizadas em explorar e vídeos curtos e exibem selo “Oficial Movah” ou
  “Patrocinado pela Movah”.
- CTA oficial opcional para programa publicado ou produto ativo, abrindo diretamente
  a tela daquele programa/produto.
- Seção **Conteúdo** com busca/filtros para publicações, vídeos curtos, stories e
  comentários, incluindo autor, edição de texto e exclusão com confirmação.
- **Kanban de moderação/denúncias**: Aberta, Em análise, Resolvida e Descartada,
  com arrastar no computador ou “Mover para” no celular, reaproveitando as ações
  reais e a auditoria existentes; a lista anterior continua disponível. Moderador
  acessa esse Kanban, mas não o CRM comercial. Exclusão de conteúdo denunciado
  continua com confirmação.
- Gestão de usuários pelo admin: busca, perfil, edição administrativa, papel
  (`user`, `moderator`, `admin`), suspensão/reativação e exclusão definitiva.
- Exclusão de usuário por rota server-side do Next.js, com validação do JWT,
  confirmação do papel admin no banco, confirmação forte pelo nome de usuário,
  proteção contra autoexclusão/último admin e `service_role` somente no servidor.
- CRUD de programas/treinos, módulos, aulas, categorias, produtos, imagens e
  variações pelo admin, incluindo edição, status, preço, estoque e reordenação
  de módulos/aulas.
- Seção **Pedidos e Pix**: configurar número de WhatsApp de vendas (DDI/DDD),
  nome exibido e instruções Pix; filtrar solicitações aguardando, confirmadas
  e canceladas/expiradas; confirmar somente após conferir o Pix na conta;
  cancelar com motivo opcional. Confirmação registra pagamento
  `manual_whatsapp`, admin, data, valor e código, libera programa ou marca
  pedido como pago com baixa de estoque, notifica o usuário e audita.
- Pedidos com detalhes, itens, endereço e pagamentos ligados. Depois da
  confirmação, o admin atualiza a operação logística (preparação, envio,
  entrega, rastreio e notas).
- Ações administrativas e de moderação registradas em `moderation_actions`.
- Moderador acessa somente Conteúdo, Denúncias e Auditoria limitada a conteúdo,
  denúncias e moderação. Não acessa dashboard comercial, usuários, programas,
  loja, oficiais, pedidos/Pix, CSV nem exclusão de usuários. As RPCs novas também
  validam o papel no banco, não apenas na interface.

## Stack e arquitetura

- **Next.js 16 + React 19 + TypeScript**
- **Supabase Auth** para contas e sessões
- **Supabase Postgres** com Row Level Security (RLS) em todas as tabelas da aplicação
- **Supabase Storage privado** com URLs assinadas para avatares, posts, stories, mensagens, evolução, programas e produtos
- **Supabase Realtime** para mensagens e notificações
- Interface responsiva em pt-BR, com navegação móvel

Estrutura principal:

```text
app/                         Rotas: home, login, cadastro, recuperação de senha e /admin
app/admin/page.tsx           Shell profissional do Admin: guard, sidebar, busca global e navegação
components/SocialApp.tsx     Aplicação principal (feed, perfil, programas, loja e mensagens)
components/AdminPanel.tsx    CRUD administrativo reaproveitado pela página /admin
components/AdminInsights.tsx Dashboard/funil, CRM de clientes, auditoria e CSV
components/AdminCrm.tsx      Kanban comercial CRM e Kanban de denúncias
components/ReelsFeed.tsx     Vídeos curtos em tela cheia, selo oficial e CTA
app/api/admin/users/[id]/    Exclusão server-side de usuário com service_role
components/PostCard.tsx      Publicações, mídia, curtidas, comentários, salvos e compartilhamento
lib/supabase.ts              Cliente Supabase, URLs assinadas e utilitários
lib/data.ts                  Consultas reais ao Supabase
lib/commerce.ts              Pix manual por WhatsApp e Minhas compras
lib/types.ts                 Tipos da aplicação
supabase/migrations/         Schema SQL completo, triggers, RLS, buckets e Realtime
public/movah-logo.webp       Logo oficial aprovada
public/movah-icon.png        Ícone derivado do símbolo da logo
```

## Modo local de teste (sem Supabase)

Para abrir a Movah no seu computador e ver as telas **antes** de conectar o
Supabase, existe um modo local de teste na rota **`/local`**. Ele não precisa
de nenhuma variável do Supabase.

> **Atenção:** o modo local usa **dados de exemplo** que ficam só no navegador
> deste aparelho (localStorage). Nada ali é usuário, venda ou pagamento real, e
> nenhum WhatsApp de verdade é aberto. A tela mostra um aviso fixo no topo:
> “Modo local de teste — sem Supabase”.

### Como abrir no seu computador

Pré-requisito: [Node.js](https://nodejs.org) instalado (versão LTS).

```bash
# 1. Descompacte o código-fonte e entre na pasta do projeto
cd rede-social

# 2. Instale as dependências (só na primeira vez)
npm install

# 3. Suba o servidor local
npm run dev
```

Depois abra no navegador: **http://localhost:3000/local**

Se abrir só **http://localhost:3000** sem Supabase configurado, a tela inicial
mostra o botão **“Abrir modo local de teste (sem Supabase)”**.

Para parar o servidor, volte ao terminal e aperte `Ctrl+C`.

### O que dá para testar no modo local

- Feed com stories, curtir, comentar, salvar, compartilhar, denunciar e seguir.
- Explorar com busca de pessoas, legendas e hashtags.
- Publicar texto e foto do seu aparelho (a foto fica só neste navegador),
  inclusive publicação oficial de exemplo.
- Vídeos curtos em tela cheia (fundos de exemplo, sem internet) com curtidas,
  comentários e salvos.
- Perfil, evolução privada com fotos e medidas locais, configurações.
- Programas com módulos, aulas, prévia gratuita e matrícula gratuita.
- Loja, carrinho e pedido de teste com código `MOV-…-LOCAL…` em Minhas compras.
- Mensagens e grupos locais, notificações.
- Admin local estilo CRM: dashboard, tabela de clientes, Kanban de vendas
  arrastável, Kanban de denúncias e auditoria das suas ações locais.

Suas alterações ficam salvas neste navegador. Para voltar aos dados de exemplo,
clique em **“Reiniciar dados locais”** no aviso do topo (ou em Configurações).

### O que continua dependendo do Supabase

Contas reais de outras pessoas, posts/stories/vídeos de verdade, mensagens em
tempo real, fotos e vídeos no Storage, Pix/WhatsApp de verdade e o Admin real
com dados da plataforma. Ou seja: **para a Movah valer de verdade, com outras
pessoas usando, o passo continua sendo conectar o Supabase** — passo a passo
na seção seguinte.

O modo local é isolado (`app/local/` + `components/LocalMode.tsx`) e pode ser
removido depois sem tocar no app real.

## Como colocar para funcionar

Você já tem conta no Supabase. O passo seguinte é criar **um projeto novo e dedicado à Movah** nessa conta.

### 1. Criar o projeto no Supabase

1. Entre no Supabase com a sua conta.
2. Clique em **New project**.
3. Nome sugerido: `movah`.
4. Defina uma senha forte para o banco e guarde-a em local seguro. Não envie essa senha no chat.
5. Escolha a região mais próxima dos usuários, por exemplo São Paulo, se estiver disponível no seu plano.
6. Aguarde o projeto ficar ativo.

### 2. Aplicar as cinco migrations

Opção simples, pelo painel:

1. No projeto `movah`, abra **SQL Editor**.
2. Crie uma nova query.
3. Cole e execute, nesta ordem:
   - `supabase/migrations/20261218000000_movah_schema.sql`
   - `supabase/migrations/20261218010000_movah_admin_commercial.sql`
   - `supabase/migrations/20261219000000_movah_manual_pix_whatsapp.sql`
   - `supabase/migrations/20261220000000_movah_admin_dashboard_audit.sql`
   - `supabase/migrations/20261221000000_movah_admin_crm_desktop.sql`
4. A segunda migration adiciona publicações oficiais, métricas, operação de
   pedidos, auditoria reforçada e proteções de exclusão de usuário. A terceira
   adiciona configurações de vendas, Pix manual por WhatsApp, códigos de
   solicitação, expiração/reserva lógica e confirmação administrativa. A quarta
   adiciona índices e RPCs protegidas por papel para dashboard, diretório/detalhe
   de usuários, rastreio/auditoria e busca global da página `/admin`. A quinta
   adiciona índices e amplia dashboard/diretório com funil Pix, ticket médio,
   agregados comerciais de clientes, segmentos e ordenação CRM, sem criar tabela
   nem dado novo.

As migrations criam tabelas, índices, funções, triggers, políticas RLS, buckets privados de Storage e tabelas do Realtime. Ela foi escrita para ser reexecutável na maior parte das operações, mas trate o banco de produção com cuidado e faça backup antes de reaplicar alterações futuras.

Alternativa com Supabase CLI, depois de instalar e autenticar a CLI na sua máquina:

```bash
supabase link --project-ref SEU_PROJECT_REF
supabase db push
```

### 3. Configurar autenticação

No painel do Supabase, em **Authentication → URL Configuration**:

- **Site URL** local: `http://localhost:3000`
- **Redirect URLs** locais:
  - `http://localhost:3000/auth/callback`
  - `http://localhost:3000/redefinir-senha`

Quando publicar, adicione também as URLs do domínio final, por exemplo:

- `https://SEU-DOMINIO/auth/callback`
- `https://SEU-DOMINIO/redefinir-senha`

Em **Authentication → Providers → Email**, deixe e-mail/senha ativado. Se a confirmação de e-mail estiver ativada, novos usuários precisam confirmar antes do primeiro login.

Para o botão **Continuar com Google** funcionar:

1. No Google Cloud Console, crie um cliente OAuth do tipo **Aplicativo da Web**.
2. Em **URIs de redirecionamento autorizados**, cadastre `https://SEU-PROJETO.supabase.co/auth/v1/callback` (o endereço exato aparece na tela do provedor Google no Supabase).
3. No Supabase, em **Authentication → Providers → Google**, ative o provedor e cole o **Client ID** e o **Client Secret** do Google. O segredo fica só no Supabase: nunca no GitHub, na Vercel como variável pública ou no chat.
4. Garanta que as Redirect URLs acima incluam `http://localhost:3000/auth/callback` e, depois de publicar, `https://SEU-DOMINIO/auth/callback`.

### 4. Variáveis de ambiente

Copie `.env.example` para `.env.local`:

```bash
cp .env.example .env.local
```

Preencha os dados públicos do projeto, em **Project Settings → API**, e a chave
server-only usada pela rota administrativa:

```env
NEXT_PUBLIC_APP_NAME=Movah
NEXT_PUBLIC_SUPABASE_URL=https://SEU-PROJETO.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=SUA_CHAVE_ANON_PUBLICA
SUPABASE_SERVICE_ROLE_KEY=SUA_SERVICE_ROLE_SOMENTE_NO_SERVIDOR
```

Regras de segurança:

- A `anon key` pode ir para o frontend porque o acesso é controlado por RLS.
- **Nunca** coloque a `service_role key` no frontend, em variável `NEXT_PUBLIC_*`, no Git ou no chat.
- A `service_role` fica somente em `.env.local`/variáveis do servidor e é usada pela
  rota `app/api/admin/users/[id]` para excluir usuários do Supabase Auth e, no
  futuro, pelo backend/webhook de provedor automático de Pix. O Pix manual por
  WhatsApp não precisa dessa chave: ele usa RPCs seguras com o admin logado.
- Sem `SUPABASE_SERVICE_ROLE_KEY`, o Admin informa o erro e **não simula** a exclusão.

### 5. Rodar localmente

```bash
npm install
npm run dev
```

Abra `http://localhost:3000`, crie sua conta e confirme o e-mail se o Supabase pedir.

### 6. Promover sua conta a admin

Depois do primeiro cadastro, no **SQL Editor** do Supabase, execute trocando pelo seu nome de usuário:

```sql
update public.profiles
set role = 'admin'
where username = 'seu_usuario';
```

Saia e entre novamente na Movah. O item **Admin** deve aparecer no menu e abrir
a página separada **`/admin`** (também acessível direto pela URL). Só o admin
consegue publicar programas e produtos.

### 7. Ativar as vendas pelo WhatsApp

Entre como admin em **`/admin` → Pedidos e Pix** e cadastre:

- número de WhatsApp de vendas com DDI e DDD (ex.: `55 11 99999-9999`);
- nome exibido nas mensagens;
- instruções Pix opcionais para o comprador;
- marque **Ativar vendas pelo WhatsApp** e salve.

Sem essa ativação, programas e loja avisam que as vendas ainda não foram
ativadas. Nenhum número fica hardcoded no código.

## Publicar na Vercel

1. Suba o projeto para um repositório Git privado.
2. Na Vercel, importe o repositório.
3. Configure as variáveis:
   - `NEXT_PUBLIC_APP_NAME=Movah`
   - `NEXT_PUBLIC_SUPABASE_URL=...`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY=...`
   - `SUPABASE_SERVICE_ROLE_KEY=...` (somente servidor; nunca com prefixo `NEXT_PUBLIC_`)
4. Faça o deploy.
5. Volte ao Supabase e adicione o domínio publicado nas URLs de autenticação.
6. Teste cadastro, login, upload de foto, publicação, mensagens e a página `/admin` no domínio final.

## Pagamentos: Pix manual por WhatsApp (início) e provedor futuro

Decisão atual do dono (2026-12-19): **somente Pix**, começando com Pix manual
por conversa no WhatsApp. Provedor automático/webhook fica para depois.

Fluxo implementado:

1. Admin cadastra/ativa o WhatsApp de vendas em **`/admin` → Pedidos e Pix**.
2. Em programa pago, **Comprar pelo WhatsApp** chama RPC que lê o preço do
   banco, cria ou reaproveita solicitação pendente `MOV-P-...` com valor
   congelado e prazo de 48 horas, e abre `wa.me` com código, @usuário,
   programa e valor. Acesso continua bloqueado.
3. Na loja, o carrinho coleta entrega mínima e chama RPC que valida produtos,
   variações, preços e estoque disponível (descontando reservas pendentes),
   cria pedido `MOV-L-...` com itens/valores congelados, limpa o carrinho e
   abre o WhatsApp com o resumo. Frete é combinado na conversa; o total
   congelado é o dos produtos.
4. Usuário acompanha em **Minhas compras** e pode retomar a conversa.
5. Admin confere o Pix na conta e confirma em **`/admin` → Pedidos e Pix**.
   A confirmação é transacional e idempotente: grava pagamento
   `provider = 'manual_whatsapp'` aprovado com admin/data/valor/código,
   libera matrícula ou marca pedido como pago baixando estoque uma única vez,
   notifica o usuário e registra auditoria. Moderador não confirma.
6. Admin pode cancelar com motivo opcional. Solicitação não confirmada em
   48 horas expira, libera a reserva lógica e notifica o usuário.

Segurança do fluxo:

- RPCs `security definer` leem preços/totais do banco; o cliente nunca envia
  valor nem altera status/valor de pedido ou pagamento diretamente.
- `platform_settings` tem leitura pública somente dos campos comerciais de
  venda; escrita só pela RPC do admin.
- Arquitetura preservada para provedor futuro: `payments` continua aceitando
  provedor automático, QR Code/copia e cola, expiração e webhook server-side.

## Segurança e privacidade

- RLS ativado em todas as tabelas públicas da aplicação.
- RPCs de dashboard, usuários, auditoria e busca global são `security definer`
  com validação de papel no banco; dashboard/usuários/CSV são somente do admin e
  o moderador recebe apenas rastreio de conteúdo, denúncias e moderação.
- Rastreio administrativo não exibe mensagens privadas nem conteúdo da evolução
  privada; no detalhe do usuário, evolução é somente contagem total/pública.
- Perfis privados só expõem conteúdo para seguidores aceitos.
- Bloqueio impede visualização e conversa direta entre as partes.
- Evolução privada por padrão, com compartilhamento por registro.
- Buckets de Storage privados; mídia é entregue por URL assinada de curta duração.
- Conteúdo de aulas pagas fica em tabela separada e exige matrícula ativa ou prévia gratuita.
- Programas e produtos só podem ser escritos pelo admin.
- Somente admin cria/altera campos oficiais/promocionais; trigger no banco impede
  usuário comum ou moderador de se promover e exige autor admin ativo.
- Publicação oficial agendada fica oculta até o início; ativa, aparece para todos;
  encerrada, volta às regras normais de visibilidade.
- Pedidos, pagamentos e matrículas pagas não podem ser criados ou alterados
  diretamente pelo cliente; solicitação pendente e confirmação passam por RPCs.
- Somente admin confirma/cancela Pix manual, depois de conferir na conta;
  confirmação repetida não libera acesso nem baixa estoque em duplicidade.
- Operação logística de pedido exige pedido já confirmado como pago.
- Usuário não consegue se autopromover a admin nem remover a própria suspensão.
- A Movah mantém pelo menos um admin ativo; admin não exclui a própria conta pelo Admin.
- Ao excluir uma conta, dados sociais são removidos em cascata e arquivos conhecidos
  do Storage são limpos; pedidos/pagamentos/programas/produtos/auditoria comerciais
  são preservados anonimizados quando existirem.

### Privacidade, direitos e lei (Lote 1 — 2026-12-20)

Migration `20261226000000_movah_privacidade_direitos.sql` (também em
`~/workspace/movah-privacidade-direitos.sql` para projeto já existente):

- Evolução privada sem bypass: admin/moderador não lê registro privado de
  outra pessoa, nem a foto no Storage; denúncia não abre evolução privada.
- `orders.admin_notes` e `payments.raw_event` bloqueados para o cliente por
  privilégio de coluna no banco; admin lê por RPCs `admin_list_orders` /
  `admin_list_payments` e edita notas como antes.
- Páginas `/termos`, `/privacidade` e `/regras`, linkadas no cadastro, login
  e Configurações. Identidade do vendedor (nome/razão, documento, contato,
  endereço) e contato do encarregado/DPO são campos do Admin em
  **Pedidos e Pix**, exibidos nas páginas e na loja quando preenchidos, com
  alerta no dashboard enquanto faltarem. Nenhum CNPJ/endereço é inventado.
- Aceite registrado em `user_legal_consents` (versão + data/hora): cadastro
  por e-mail grava junto com o perfil; Google e usuários antigos confirmam
  na tela de primeiro acesso. Idade mínima de 18 anos com data de nascimento
  privada (nunca no perfil público); menor não conclui o cadastro.
- Exclusão da própria conta em Configurações (digitar username + senha para
  quem tem senha), via rota server-side com `service_role`; sem a chave, erro
  claro sem fingir exclusão. Admin excluir quem comprou anonimiza
  pedidos/pagamentos em vez de falhar.
- Exportação de dados completa em Configurações (perfil, conteúdo, curtidas,
  salvos, seguidores, bloqueios, evolução, matrículas, pedidos, pagamentos,
  notificações e mensagens das próprias conversas), declarando no arquivo o
  que ficou de fora e registrando erros por seção.

### Confiança na compra (Lote 2 — 2026-12-20)

Migration `20261227000000_movah_confianca_compra.sql` (também em
`~/workspace/movah-confianca-compra.sql` para projeto já existente):

- Antes de pagar, o comprador vê o número oficial de vendas formatado e o
  nome esperado do recebedor do Pix (campo novo em **Pedidos e Pix**, com
  alerta no dashboard enquanto não configurado), aviso anti-golpe, prazo de
  48 horas e o que acontece depois de pagar.
- Botão **“Já paguei”** em Minhas compras e na página do programa: avisa a
  Movah (notificação de admin no perfil normal), sem liberar nada; o dono
  confirma só depois de conferir o Pix na conta. Destaque no Admin, no
  Kanban e na lista do celular. Idempotente; comprador não confirma o
  próprio Pix.
- Comprador cancela a própria solicitação pendente (programa e loja),
  liberando a reserva de estoque, com aviso ao dono. Limite de solicitações
  aguardando Pix por pessoa (padrão 3, configurável) imposto no banco.
  Expiração automática por `pg_cron` a cada 10 minutos quando disponível,
  mais exibição de expirado pelo relógio em Minhas compras/Admin/Kanban.
- Frete configurável (a combinar antes do Pix / valor fixo / grátis) e
  prazos de preparação/entrega configuráveis, congelados no pedido;
  arrependimento de 7 dias e troca/devolução escritos na loja, no programa,
  no carrinho e em Minhas compras, coerentes com `/termos`; identidade do
  vendedor exibida quando configurada; acesso ao programa explicitado como
  sem prazo definido (vitalício).
- Carrinho não aceita esgotado nem quantidade acima do estoque disponível
  (descontadas as reservas), imposto por trigger no banco; produto
  arquivado no carrinho aparece como indisponível e removível, fora do total.
- Endereço validado (CEP 8 dígitos, UF válida, obrigatórios) com máscaras,
  reuso do último endereço, exibição em Minhas compras e correção enquanto
  pendente com histórico visível no Admin; rastreio do Admin visível ao
  comprador; botão “Abrir programa” na compra confirmada; preço
  unitário/frete/total detalhados; detalhe do produto com todas as fotos,
  preço anterior e variação com preço/estoque.

### Chegada e descoberta (Lote 3 — 2026-12-20)

Migration `20261228000000_movah_chegada_descoberta.sql` (também em
`~/workspace/movah-chegada-descoberta.sql` para projeto já existente):

- Quem chega e segue ninguém não cai no vazio: bloco **Sugestões para
  seguir** também no feed do celular (antes só no computador), com
  motivo real de cada sugestão — mesma meta fitness, seguido por quem
  você segue, conta oficial — botão **Ver outras** para renovar e
  reposição automática ao seguir alguém. Feed vazio aponta para
  Explorar e para publicar. Explorar mostra hashtags em destaque
  contadas das publicações visíveis e pessoas para seguir.
- Onboarding curto depois do aceite legal: foto (aproveita a do
  Google), meta fitness, seguir pessoas sugeridas e convite ao
  primeiro registro de evolução privada. Tudo pulável; marca
  `user_settings.onboarding_completed_at` e nunca repete — quem já
  usava a Movah ou já completou o perfil não vê.
- Google sem loop: username derivado do nome com sufixo automático
  (`_2`, `_3`...) se já existir, nome de exibição de `full_name`/`name`
  (nunca o prefixo do e-mail quando o Google mandou nome) e foto do
  Google guardada em `profiles.avatar_external_url` (só
  `googleusercontent.com` via https, validado no banco); foto enviada
  pela pessoa tem prioridade e substitui a externa.
- Erros de autenticação em pt-BR (login, cadastro, recuperar,
  redefinir, callback), callback com **Tentar de novo/Voltar**,
  cancelamento no Google tratado, reenvio de confirmação de e-mail
  com aviso de spam, disponibilidade de username ao digitar
  (RPC `username_available`) e regra de senha visível.
- Link compartilhado preservado: `/?post=`, `/?profile=`,
  `/?programa=` e `/?produto=` sem sessão vão ao login/cadastro
  (e-mail ou Google) e depois caem no destino; publicação antiga é
  buscada direto pelo id, respeitando privacidade e bloqueio.
- Falha parcial não derruba o app: stories, sugestões, feed, badges
  e partes do perfil degradam por seção com **Tentar de novo**.
- Busca robusta (vírgula, parêntese, `%`, `_` não quebram nem viram
  curinga), estado vazio próprio, resultado velho não sobrescreve,
  botão Seguir/Seguindo no resultado e hashtag clicável na legenda.
  Perfil próprio vazio orientado (completar foto/bio/meta, publicar),
  listas de seguidores/seguindo clicáveis respeitando perfil privado
  e bloqueio, e **Quem viu** o story visível para o autor.

### Uso diário e sensação de app (Lote 4 — 2026-12-20)

Migration `20261229000000_movah_uso_diario.sql` (também em
`~/workspace/movah-uso-diario.sql` para projeto já existente):

- Conversa longa correta: abre nas mensagens mais recentes e carrega as
  antigas ao rolar para cima; lista de conversas com última mensagem e
  não lidas calculadas no banco, sem teto global. Rascunho de texto e
  anexo por conversa. Envio otimista idempotente (`messages.client_id`):
  sem rede, a mensagem fica marcada para reenviar e sai sozinha quando a
  conexão volta, sem duplicar.
- Badge de mensagens não lidas no topo, no menu e na barra inferior.
  Notificação leva ao destino (publicação/comentário, conversa, perfil,
  story, programa, produto ou compras) e avisa que, depois de lida, some
  em 30 minutos. Compartilhar cancelado não conta nem gera erro.
- Feed/explorar/vídeos/perfil/salvos/busca paginados por cursor com
  “carregar mais”, sem teto silencioso; interação atualiza só o post;
  contagens agregadas no banco (`post_engagement_counts`,
  `trending_hashtags`, `conversation_summaries`).
- Carrossel rápido: foto anterior/seguinte pré-carregadas, já vistas em
  cache, versão menor para a tela com volta automática para a original,
  gesto/setas/pontinhos e espaço reservado para não pular. Mídia renova a
  URL assinada ao voltar para o app ou se falhar; imagens preguiçosas com
  dimensões.
- Erros comuns em pt-BR com tentar de novo, aviso offline preservando
  texto/rascunho. Botão voltar do Android navega entre telas internas
  (e fecha a conversa aberta); atualizar mantém a tela.
- Senha com confirmação em cadastro/troca/redefinição; troca pede a senha
  atual, redefinição não nasce travada e ambas encerram as outras
  sessões. Quem entra com Google só cria senha com aviso e confirmação
  conscientes.
- PWA: service worker (`public/sw.js`) cacheia só a casca pública e
  arquivos estáticos — nunca dado privado, API ou URL assinada —, convite
  de instalação depois do login com instrução do iPhone e aviso de versão
  nova sem prender na antiga.
- Push de verdade: notificação interna nova dispara (trigger + pg_net) a
  Edge Function `movah-push` no Supabase, que envia Web Push assinado com
  VAPID pros aparelhos ativados em Configurações — toca mesmo com o app
  fechado/tela bloqueada, agrupa por conversa e não duplica quando a
  conversa já está aberta na frente. A chave pública VAPID fica no código
  (é pública); a privada e o segredo de disparo vivem só nos secrets da
  função e numa tabela fechada no banco, nunca no repositório nem no chat.
  No iPhone só funciona com a Movah na tela de início; o som/volume final
  é o do sistema do aparelho.
- Admin carrega por seção, badge de Pix aguardando/denúncias abertas
  (`admin_pending_counts`), aviso de lista parcial com “carregar mais” e
  textos em pt-BR sem jargão técnico.

## Testes executados nesta entrega

Sem credenciais do Supabase, foram executados:

```bash
npm run typecheck
npm run lint
npm run build
```

Resultado: os três passaram, incluindo a rota `/admin` no build. A sintaxe das
cinco migrations foi validada com parser PostgreSQL (`pglast`): 279 + 58 + 41 +
28 + 13 comandos parseados. O build sem `.env.local` mostra a tela de configuração,
sem dados simulados.

O teste ponta a ponta com contas reais depende do projeto Supabase da Movah estar
criado, das cinco migrations aplicadas na ordem e das variáveis configuradas.
Sem esse Supabase real, dashboard, usuários, auditoria, busca global e CRUD do
Admin/CRM foram validados por código/tipos/build/SQL, mas ainda não contra dados reais.

## Pendências conhecidas

- Conectar o projeto Supabase real, aplicar as cinco migrations e testar ponta a ponta com usuários reais, incluindo `/admin` no computador e no celular, CRM/Kanban, dashboard, rastreio e permissões.
- Depois do início manual: escolher e integrar provedor automático de Pix, incluindo webhook e liberação automática.
- Cálculo automático de frete por CEP/transportadora, cupons, avaliações de produtos e logística avançada da loja (regra de frete configurável já existe).
- Transmissões ao vivo, algoritmo de recomendação, anúncios, loja integrada a parceiros e aplicativos nativos nas lojas.
- Moderação automatizada e limites anti-spam.
- Otimização e transcodificação de vídeos em larga escala, conforme o volume de usuários.
