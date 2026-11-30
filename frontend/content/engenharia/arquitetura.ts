/** Visão de arquitetura lida dos módulos reais (frontend Next.js, API NestJS, Prisma, armazenamento). */

export type BlocoArquitetura = {
  id: string;
  nome: string;
  papel: string;
  onde: string;
};

export const BLOCOS_ARQUITETURA: BlocoArquitetura[] = [
  {
    id: 'frontend',
    nome: 'Frontend Next.js',
    papel: 'App Router com telas autenticadas, rotas públicas de chamado e validação de documento, e a área administrativa. O botão Coletar no chamado usa canColetarAssinatura, alinhado ao PermissionsGuard (não basta usuarios.gerenciar). A entrada em `/` (start_url do PWA) e o login sem returnTo usam primeiraTelaPermitida: percorre o menu visível (lateral e barra inferior), pula o item com atalhoCriacao e, se o item com listaDeChamados está no menu, não para no item com cedeParaListaDeChamados. Começa pelo CCO quando ele está liberado ao perfil ativo e às permissões individuais. Se só houver atalho de criação, a entrada é `/conta`. Rota específica, F5, foco, pageshow (inclusive bfcache) e a renovação do token da sessão de 30 dias (POST /auth/refresh) não trocam a tela. O refresh recusa o token da sessão que fez logout (sid, ou o hash do token legado) e não derruba outra sessão do mesmo usuário. Token legado sem sid, ao renovar, recebe sid igual ao sha256 desse token, para o logout do renovado recusar o anterior. Não emite sessão além de 30 dias do login original (auth_time; no token legado, o iat). Abertura e retomada renovam quando faltam menos de 7 dias para vencer. Token já vencido em visibilitychange, focus ou pageshow vai ao login com returnTo da URL completa (rota e query) e a mensagem de sessão expirada. Os três eventos da mesma retomada disparam uma única renovação. Em Chamados, Execução, Documentos, Cronograma e Vistorias, aba, filtros, busca, página, painel ou período e o registro aberto ficam na query, com o valor padrão omitido; a URL não troca Secretaria nem perfil. Uma nova abertura de / volta a usar primeiraTelaPermitida.',
    onde: 'frontend/app. Sessão e menu em frontend/lib/navigation.ts, frontend/lib/tela-inicial.ts, frontend/lib/permissions-matrix.ts e frontend/lib/chamado-tarefa-permissoes.ts. Administrador do Sistema: frontend/lib/administrador-sistema.ts (nome e isAdministradorSistemaAtivo; o frontend não importa src/). Coletar no chamado: frontend/lib/can-coletar-assinatura.ts (reexportado pela matriz).',
  },
  {
    id: 'api',
    nome: 'API NestJS',
    papel: 'Controllers por módulo (auth, chamados, tarefas, fiscalizações, documentos, operacional, admin, webmap-camadas, mobile, cronograma, relatórios, integrações, backup, e-mail, LGPD). A importação de camadas do Webmap lê e grava por lote, num worker com teto de heap. AuthGuard e PermissionsGuard nas rotas privadas. Os guards globais rodam nesta ordem: limite anônimo (600/min por IP, só pedido sem JWT válido em rota que não é pública), ThrottlerGuard e só então a matriz de permissões. O throttler confere o JWT com verifyJwt, sem banco: sem token válido a rota privada segue para 401 e não entra na cota de 120; com JWT válido a cota é por sub e, se estourou, responde 429 antes da consulta de sessão. O 403 da matriz conta nessa mesma cota. GET /mapa/camadas usa o mesmo sub verificado. Rotas públicas (login, health e as demais da matriz) não entram no balde anônimo e seguem o teto da própria rota. A matriz de tarefas separa visualizar, criar, alterar dados, andamento, concluir, cancelar e histórico; o PATCH da tarefa recusa no serviço. O relatório de tarefas agrega cartões e grupos com count/groupBy sobre o filtro inteiro (o mesmo where da listagem); a lista e os exports seguem no teto de 500, e o PDF formal repete os totais agregados. O e-mail transacional sai pelo Microsoft Graph quando EMAIL_PROVIDER=m365 está completo; senão segue SMTP, webhook ou log. GET /health (público, também via /api-gestop/health) inclui o SHA do commit implantado quando o ambiente informa um hex de 40 caracteres.',
    onde: 'src/app.module.ts e os controllers em src/.',
  },
  {
    id: 'prisma',
    nome: 'Prisma e PostgreSQL',
    papel: 'Persistência relacional. O schema não usa @@map: o nome do model é o nome da tabela. Enums cobrem status, origens e tipos. Nas leituras de lista de Chamado e Fiscalizacao, o PrismaService restringe a excluidoEm nulo, salvo quando a consulta já cita excluidoEm. No boot, sync-rbac só cria permissões do catálogo e perfis padrão ausentes. Não altera descrição, vínculo ou senha já gravados. Usuários de demonstração só entram com SYNC_RBAC_DEMO_USERS=true.',
    onde: 'prisma/schema.prisma, PrismaModule em src/prisma.',
  },
  {
    id: 'evidencias',
    nome: 'Armazenamento de evidências',
    papel:
      'Abertura, histórico do chamado e anexos de tarefa aceitam JPG, JPEG, PNG, WEBP, PDF, MP4, MOV, M4V, 3GP e WEBM. O binário fica no armazenamento. GET /storage exige sessão, permissão de visualizar a rotina dona do arquivo e o escopo de Secretaria desse registro. Backup S3 é outro fluxo.',
    onde: 'src/storage. Modelos Evidencia, Chamado, ChamadoTarefaAnexo, Documento e DocumentoAssinatura.',
  },
];

export const FLUXO_ARQUITETURA = [
  'O navegador fala com o Next.js.',
  'As telas chamam a API NestJS com o token da sessão.',
  'A API aplica a matriz central de permissões (rota sem entrada responde 403), o perfil ativo e o escopo de secretaria.',
  'O Prisma grava e lê o PostgreSQL.',
  'Arquivos grandes seguem para o armazenamento; o banco fica com a referência.',
] as const;

export const INDICE_DOCUMENTACAO = [
  {
    id: 'arquitetura',
    titulo: 'Visão de arquitetura',
    resumo: 'Como o frontend, a API, o banco e o armazenamento de evidências se encontram.',
  },
  {
    id: 'banco',
    titulo: 'Diagrama do banco',
    resumo: 'Tabelas do schema Prisma, campos principais e relacionamentos, agrupados por domínio.',
  },
  {
    id: 'casos',
    titulo: 'Diagrama de casos de uso',
    resumo: 'Atores encontrados no código e os casos de uso ligados a rotas e controllers existentes.',
  },
  {
    id: 'matriz',
    titulo: 'Matriz de rastreabilidade',
    resumo: 'Cada capacidade aponta o ator, a tela, a API, as tabelas e a regra de permissão.',
  },
] as const;
