/** Casos de uso derivados das rotas do frontend e dos controllers NestJS existentes. */

export type AtorSistema = {
  id: string;
  nome: string;
  descricao: string;
};

export type CasoDeUso = {
  id: string;
  nome: string;
  atores: string[];
  descricao: string;
  rotas: string[];
};

export type GrupoCasosDeUso = {
  id: string;
  titulo: string;
  casos: CasoDeUso[];
};

export const ATORES: AtorSistema[] = [
  {
    id: 'administrador',
    nome: 'Administrador do Sistema',
    descricao:
      'No backend a exceção é o flag administradorSistema do perfil ativo, não o nome. O seed liga o flag ao criar este perfil. No boot, o sync-rbac liga o flag somente se o perfil Administrador do Sistema acabou de ser criado, ou se nenhum perfil da base tem o flag. Desligar o flag à mão, com outro perfil ainda marcado, permanece. O frontend continua reconhecendo o nome.',
  },
  {
    id: 'gestor',
    nome: 'Gestor da secretaria',
    descricao:
      'Usuário interno com permissões de gestão (chamados, CCO, documentos, relatórios). O que ele vê fica limitado à secretaria ativa, salvo acesso a todas.',
  },
  {
    id: 'equipe',
    nome: 'Equipe de execução',
    descricao:
      'Agente de campo ou membro de equipe com execução de chamado e vistoria. Trata o que foi atribuído à sua equipe ou a ele.',
  },
  {
    id: 'solicitante',
    nome: 'Solicitante interno',
    descricao: 'Usuário autenticado que abre chamado e acompanha os próprios registros e os que observa.',
  },
  {
    id: 'externo',
    nome: 'Perfil externo',
    descricao:
      'Usuário autenticado cujo perfil ativo tem natureza EXTERNO. Na abertura, só encaminha o chamado para secretarias vinculadas ao tipo.',
  },
  {
    id: 'cidadao',
    nome: 'Cidadão',
    descricao:
      'Acesso sem login às rotas públicas: abertura pelo código da unidade, consulta de protocolo e validação de documento.',
  },
];

export const GRUPOS_CASOS: GrupoCasosDeUso[] = [
  {
    id: 'acesso',
    titulo: 'Acesso',
    casos: [
      {
        id: 'autenticar',
        nome: 'Autenticar',
        atores: ['administrador', 'gestor', 'equipe', 'solicitante', 'externo'],
        descricao:
          'Entrar com e-mail e senha. Sem returnTo, a sessão percorre o menu visível, na mesma ordem do lateral e da barra inferior, pula formulários de criação e, se o item listaDeChamados está no menu, não para no item cedeParaListaDeChamados. Começa pelo CCO quando o perfil ativo e as permissões individuais liberam. Se só houver atalho de criação, abre `/conta`. A raiz `/` é o start_url do PWA e usa a mesma escolha, sem trocar Secretaria nem perfil. Rota específica, F5 e volta do segundo plano permanecem na tela atual. Retomada da aba ou do PWA (visibilitychange, focus, pageshow com bfcache) e POST /auth/refresh não trocam a rota, o perfil ativo nem a secretaria. O refresh recusa só a sessão desconectada (LogAuditoria LOGOUT com entidadeTipo sessao e entidadeId igual ao sid, ou ao sha256 do token legado sem sid) e nunca emite token além de 30 dias do instante do login (claim auth_time). Outra sessão do mesmo usuário continua. Token legado sem sid, ao renovar, recebe sid igual ao sha256 desse token, de modo que o logout do token renovado recusa o anterior, e conta o teto a partir do iat. A abertura do app e a retomada renovam a sessão quando faltam menos de 7 dias, sem passar desse teto. No fim do prazo, visibilitychange, focus ou pageshow levam ao login com returnTo da URL completa e a mensagem de sessão expirada acima do formulário. Encerrar a sessão sai do sistema.',
        rotas: ['/', '/login', 'POST /auth/login', 'GET /auth/me', 'POST /auth/refresh', 'POST /auth/logout'],
      },
      {
        id: 'trocar-contexto',
        nome: 'Trocar perfil e secretaria',
        atores: ['administrador', 'gestor', 'equipe', 'solicitante', 'externo'],
        descricao: 'Escolher o perfil ativo e a secretaria ativa da sessão.',
        rotas: ['/conta', 'POST /auth/perfil-ativo', 'POST /auth/secretaria-ativa'],
      },
      {
        id: 'recuperar-senha',
        nome: 'Recuperar senha',
        atores: ['administrador', 'gestor', 'equipe', 'solicitante', 'externo'],
        descricao: 'Pedir redefinição sem sessão ou trocar a senha já autenticado.',
        rotas: ['/recuperar-senha', '/redefinir-senha', 'POST /auth/forgot-password', 'POST /auth/reset-password', 'POST /auth/change-password'],
      },
    ],
  },
  {
    id: 'chamados',
    titulo: 'Chamados',
    casos: [
      {
        id: 'abrir-chamado',
        nome: 'Abrir chamado',
        atores: ['gestor', 'solicitante', 'externo', 'equipe'],
        descricao:
          'Registrar demanda interna. O perfil externo só escolhe secretaria vinculada ao tipo. A vistoria também pode abrir chamado.',
        rotas: ['/chamados/novo', 'POST /chamados', 'GET /chamados/tipos/opcoes'],
      },
      {
        id: 'abrir-publico',
        nome: 'Abrir chamado público',
        atores: ['cidadao'],
        descricao: 'Abrir demanda a partir do código patrimonial da unidade, sem autenticação.',
        rotas: ['/chamado/[codigo]', 'GET /public/unidades/:codigo', 'POST /public/unidades/:codigo/chamados'],
      },
      {
        id: 'consultar-protocolo',
        nome: 'Consultar protocolo',
        atores: ['cidadao'],
        descricao: 'Acompanhar o andamento pelo código do protocolo, sem autenticação.',
        rotas: ['/chamado/protocolo', '/chamado/protocolo/[codigo]', 'GET /public/chamados/protocolo/:codigo'],
      },
      {
        id: 'triar',
        nome: 'Triar e atribuir',
        atores: ['administrador', 'gestor'],
        descricao: 'Mudar status, triagem, atribuição, planejamento, abertura, observadores e aviso à equipe. A lista e o detalhe rolam por dentro, na mesma altura. A busca por código, descrição ou unidade só dispara no botão Pesquisar ou no Enter. Aba, filtros, busca, página, período da programação e o chamado aberto ficam na URL; F5, voltar e um link copiado reabrem o mesmo estado. Valor de filtro fora do vocabulário some da query. Id do chamado fora do UUID permanece na URL, mostra o aviso e não chama a API. Id inexistente ou sem acesso mostra a lista com o aviso e não troca Secretaria nem perfil. No celular, abrir o chamado entra no histórico para o Voltar fechar o detalhe. Documentos relacionados do chamado mostram signatários pendentes e as ações de assinatura, cada uma com a permissão correspondente.',
        rotas: ['/chamados', 'GET /chamados', 'PUT /chamados/:id/triagem', 'PUT /chamados/:id/atribuicao', 'PUT /chamados/:id/planejamento', 'GET /documentos/por-chamado/:chamadoId'],
      },
      {
        id: 'meus-chamados',
        nome: 'Acompanhar meus chamados',
        atores: ['solicitante', 'gestor'],
        descricao: 'Ver chamados abertos pelo usuário ou em que ele é observador, e gerir observadores do próprio chamado. Documentos relacionados esconde o atalho Abrir cadastro quando não há permissão do módulo.',
        rotas: ['/meus-chamados', 'GET /meus-chamados', 'PUT /meus-chamados/:id/observadores', 'GET /documentos/por-chamado/:chamadoId'],
      },
      {
        id: 'executar',
        nome: 'Executar chamado',
        atores: ['equipe', 'gestor'],
        descricao: 'Check-in, evidências e conclusão da ordem em execução. O PDF do relatório de execução gerado na conclusão mostra a conformidade da resposta, quando existe, como Conforme, Não conforme ou Não se aplica; qualquer outro valor vira Outro. O status do chamado nesse PDF sai pelo rótulo legível. Aba, busca, filtros, painel do celular, chamado selecionado e tarefa aberta ficam na URL. Tarefa fora do UUID permanece na URL, mostra o aviso e não chama a API. No celular a tarefa entra no histórico para o Voltar fechar o detalhe.',
        rotas: ['/execucao', '/execucao/[id]', 'POST /chamados/:id/execucao/checkin', 'POST /chamados/:id/execucao/evidencias', 'POST /chamados/:id/execucao/concluir'],
      },
      {
        id: 'execucao-manual',
        nome: 'Lançar execução manual',
        atores: ['equipe', 'gestor'],
        descricao: 'Registrar a execução sem o fluxo de campo, quando a permissão de execução manual existe.',
        rotas: ['/execucao/[id]', 'POST /chamados/:id/execucao/manual'],
      },
      {
        id: 'excluir-chamado',
        nome: 'Excluir ou restaurar chamado',
        atores: ['administrador', 'gestor'],
        descricao: 'Exclusão lógica e restauração. O administrador de sistema sempre pode; os demais dependem da matriz.',
        rotas: ['/chamados', 'POST /chamados/:id/exclusao-logica', 'POST /chamados/:id/restaurar-exclusao'],
      },
      {
        id: 'atribuir-tarefa',
        nome: 'Atribuir tarefa',
        atores: ['administrador', 'gestor'],
        descricao: 'Criar tarefa do chamado (status Nova), com anexos opcionais no POST de criação (mesmo armazenamento das demais mídias). O painel lista abertas primeiro e recolhe Encerradas (N). O cabeçalho do chamado mostra Tarefas pendentes. Alterar título, descrição, secretaria, equipe, responsável, prazo e prioridade exige permissão específica de alterar dados.',
        rotas: ['/chamados', 'GET /chamado-tarefas/por-chamado/:chamadoId', 'POST /chamado-tarefas', 'POST /chamado-tarefas/:id/anexos'],
      },
      {
        id: 'tratar-tarefa',
        nome: 'Tratar tarefa atribuída',
        atores: ['equipe', 'gestor'],
        descricao: 'Abrir a tarefa registra visualização (Nova vira Visualizada na primeira abertura autorizada). Andamento, conclusão e cancelamento gravam texto obrigatório e anexos no histórico. Cancelar exige a permissão Cancelar tarefa (ou a chave antiga tarefas.excluir); alterar título, descrição, secretaria, equipe, responsável, prazo e prioridade exige Alterar dados da tarefa. O histórico da tarefa só sai com tarefas_historico.visualizar. Os anexos da tarefa saem para o designado (responsável ou membro da equipe) mesmo sem essa chave. Impedida não é mais atribuída; registros antigos continuam consultáveis. Troca de responsável e de equipe geram eventos distintos na trilha, com valor anterior e novo. Tab percorre cada tarefa da lista; Enter abre a tarefa anunciada, com código do chamado e título no nome acessível e foco visível de 2px. A lista da aba Tarefas e a grade do Dashboard usam o cabeçalho Resumo do chamado e o mesmo texto (resumoDoChamado). O texto completo aparece no mouse ou no foco. Abaixo de 600px ficam só código, tarefa, Status e Prazo. O pin do mapa mostra Tarefa, o resumo do chamado e o responsável (ou Sem responsável). Fechar a sanfona Filtros de tarefas não limpa os filtros; o resumo padrão é Status: não finalizados (o mesmo recorte do backend) e, sem filtro nenhum no helper, Nenhum filtro ativo. Os campos de prazo se chamam Prazo de e Prazo até; o dia final é inclusivo em America/Sao_Paulo e a sanfona fechada mostra Prazo: dd/mm a dd/mm (ou a partir de / até).',
        rotas: ['/execucao', 'GET /chamado-tarefas/execucao', 'PATCH /chamado-tarefas/:id'],
      },
      {
        id: 'consultar-chamado-via-tarefa',
        nome: 'Consultar anexos e histórico do chamado pela tarefa',
        atores: ['equipe', 'gestor'],
        descricao:
          'Quem vê a tarefa (responsável, membro da equipe ou permissão atual de ChamadoTarefasService) e não tem acesso direto ao chamado consulta anexos e histórico do chamado só em leitura, pelo vínculo tarefa↔chamado. O metadata do histórico usa a mesma projeção da ficha (não o JSON bruto). Sem editar, mudar status, anexar, excluir anexo, comentar no histórico ou encerrar o chamado — a gestão permanece nas rotas reais de ChamadosService. Quem já acessa o chamado segue no fluxo atual da ficha.',
        rotas: ['/execucao', 'GET /chamado-tarefas/:id/chamado/:chamadoId'],
      },
      {
        id: 'relatorio-tarefas',
        nome: 'Relatório de tarefas',
        atores: ['administrador', 'gestor'],
        descricao: 'A grade filtrável fica no dashboard, com exportação simples dos dados exibidos (os mesmos filtros da grade). O período do box usa a data de abertura (createdAt), o mesmo campo do modal formal. Cartões e agrupamentos são agregados no banco (count/groupBy) sobre o filtro inteiro, com o mesmo where e o mesmo escopo da listagem. A soma de pendentes por secretaria é a do banco, e os grupos somam o total do filtro. O PDF formal mostra esses mesmos totais. Secretaria e equipe aparecem na ordem atrasadas, pendentes e nome, com singular e plural e a legenda de que atrasadas estão incluídas nas pendentes. Atrasadas acima de zero saem em vermelho. Grupos sem pendência nem atraso ficam esmaecidos. Acima de seis grupos o rodapé mostra +N outras e Ver todas. Tarefas não entram na contagem de chamados. O relatório formal (PDF, CSV ou XLSX) sai do card Tarefas de chamados, no padrão dos demais relatórios. A lista, o modal e os arquivos trazem no máximo 500 linhas. Grade e modal formal avisam "Mostrando 500 de N tarefas" quando o filtro passa de 500; PDF, CSV e XLSX repetem o aviso. Com 500 linhas não há aviso.',
        rotas: ['/dashboard', '/relatorios', 'GET /chamado-tarefas/relatorio', 'GET /chamado-tarefas/relatorio.csv', 'GET /chamado-tarefas/relatorio.pdf', 'GET /chamado-tarefas/relatorio.xlsx'],
      },
    ],
  },
  {
    id: 'vistorias',
    titulo: 'Vistorias',
    casos: [
      {
        id: 'vistoria-campo',
        nome: 'Vistoria de campo',
        atores: ['equipe'],
        descricao: 'Baixar o pacote de campo, ver vistorias programadas e preencher o checklist na unidade.',
        rotas: ['/mobile', 'GET /mobile/field-package', 'GET /mobile/vistorias-programadas'],
      },
      {
        id: 'sync-offline',
        nome: 'Sincronizar offline',
        atores: ['equipe'],
        descricao: 'Enviar fiscalizações gravadas no dispositivo.',
        rotas: ['/mobile', 'POST /mobile/sync/fiscalizacoes'],
      },
      {
        id: 'consultar-vistorias',
        nome: 'Consultar vistorias',
        atores: ['gestor', 'equipe', 'administrador'],
        descricao: 'Listar fiscalizações realizadas e abrir o PDF. Busca, status, tipo, período, avulsa e o id (UUID) ficam na URL; o padrão concluídas fica de fora. Id fora do UUID permanece na URL, mostra o aviso e não chama a API. Id inexistente ou sem acesso mostra a lista com o aviso. No celular, abrir a vistoria entra no histórico. As respostas de múltipla escolha saem formatadas; o código técnico da pergunta não aparece; seções agrupam perguntas consecutivas. O PDF da vistoria realizada não imprime o tipo do item; a categoria continua quando existe. A linha da resposta não traz o código de conformidade entre parênteses. O status do chamado da não conformidade sai pelo rótulo legível.',
        rotas: ['/vistorias', 'GET /fiscalizacoes', 'GET /fiscalizacoes/:id', 'GET /fiscalizacoes/:id/pdf'],
      },
      {
        id: 'excluir-vistoria',
        nome: 'Excluir vistoria realizada',
        atores: ['gestor', 'administrador'],
        descricao: 'Excluir logicamente uma vistoria concluída, com motivo em português. A ação é a Excluir já existente da tela Vistorias realizadas. A vistoria vai para EXCLUIDA e sai da lista, dos indicadores, das notas, do CCO (inclusive a NC no detalhe do próprio), do Dashboard e dos relatórios. Nada é apagado. Quem tem a subfunção Visualizar excluídas pode mostrar as excluídas, inclusive a que estava concluída quando o filtro é Concluídas, abrir o detalhe em somente leitura e o PDF com a marca Excluída. Sem a subfunção, a programada continua sinalizada, sem o id da vistoria. Fora da Secretaria, a resposta é 404. A programação baixada por essa vistoria não reabre. Não há restauração neste fluxo.',
        rotas: ['/vistorias', 'POST /fiscalizacoes/:id/exclusao', 'GET /fiscalizacoes?incluirExcluidas=true'],
      },
      {
        id: 'vistoria-manual',
        nome: 'Lançar vistoria manual',
        atores: ['equipe'],
        descricao: 'Lançar ou imprimir vistoria manual a partir da vistoria ou do mobile.',
        rotas: ['/vistorias', '/mobile', 'POST /fiscalizacoes/lancamento-manual', 'POST /fiscalizacoes/imprimir-manual'],
      },
      {
        id: 'cronograma',
        nome: 'Programar cronograma',
        atores: ['administrador', 'gestor'],
        descricao: 'Agendar a recorrência de checagem por unidade e checklist. Mês, Secretaria, próprio e dia ficam na URL; o mês corrente e o dia vazio ficam de fora. A query não abre checagem por id. O id da checagem no caminho é UUID. Secretaria fora do contexto ativo é ignorada e a URL não troca o perfil.',
        rotas: ['/cronograma', 'GET /cronograma', 'POST /cronograma', 'PUT /cronograma/:id', 'DELETE /cronograma/:id', 'POST /cronograma/:id/reativar'],
      },
      {
        id: 'nao-conformidade',
        nome: 'Tratar não conformidade',
        atores: ['administrador', 'gestor'],
        descricao: 'Vincular a não conformidade a um chamado ou registrar a baixa no CCO.',
        rotas: ['/cco', 'POST /operacional/nao-conformidades/:id/vincular-chamado', 'POST /operacional/nao-conformidades/:id/baixa'],
      },
    ],
  },
  {
    id: 'documentos',
    titulo: 'Documentos',
    casos: [
      {
        id: 'consultar-documentos',
        nome: 'Consultar documentos',
        atores: ['administrador', 'gestor', 'equipe', 'solicitante'],
        descricao: 'Listar peças, gerar PDF e ajustar vínculos com chamado ou vistoria. Busca, tipo, situação, assinatura, histórico e o documento aberto ficam na URL; F5, voltar e um link copiado reabrem o mesmo estado. Id fora do UUID permanece na URL, mostra o aviso e não chama a API. Id inexistente ou sem acesso mostra a lista com o aviso. No celular, abrir o documento entra no histórico. GET /documentos/por-chamado/:id devolve signatários pendentes e assinaturas vigentes no mesmo serialize da tela Documentos. No PDF do documento e no PDF do relatório de execução, a conformidade da resposta, quando existe, sai como Conforme, Não conforme ou Não se aplica. Qualquer outro valor vira Outro. O status do chamado no relatório de execução sai pelo rótulo legível.',
        rotas: ['/documentos', '/chamados', '/meus-chamados', 'GET /documentos', 'GET /documentos/por-chamado/:chamadoId', 'GET /documentos/:id/pdf/original', 'PATCH /documentos/:id/vinculos'],
      },
      {
        id: 'documento-avulso',
        nome: 'Criar documento avulso',
        atores: ['administrador', 'gestor'],
        descricao: 'Montar documento fora da vistoria, com checklist de finalidade avulsa, e vincular zero ou mais chamados enquanto estiver em rascunho. Preencher e ver respostas abre modal, também na tela do chamado.',
        rotas: ['/documentos', 'POST /documentos/avulso', 'GET /documentos/checklists-avulso', 'GET /documentos/chamados-busca', 'PATCH /documentos/:id/vinculos'],
      },
      {
        id: 'assinatura-externa',
        nome: 'Coletar assinatura externa',
        atores: ['administrador', 'gestor', 'equipe'],
        descricao: 'Registrar a assinatura de quem não é usuário, ou marcar pendência e cancelar a assinada. Erros de validação, inclusive a justificativa de CPF ou e-mail ausente, aparecem dentro do modal e acima do overlay. No chamado, o botão Coletar nova assinatura só aparece quando o PermissionsGuard deixaria passar: documentos.coletar_assinatura (ou matriz executar), documentos.administrar, ou Administrador do Sistema. usuarios.gerenciar sozinho não basta.',
        rotas: [
          '/documentos',
          '/chamados',
          'POST /documentos/:id/assinatura',
          'POST /documentos/:id/assinatura-pendente',
          'POST /documentos/:id/cancelar-assinado',
        ],
      },
      {
        id: 'cancelar-documento',
        nome: 'Cancelar documento',
        atores: ['administrador', 'gestor'],
        descricao:
          'Cancelamento lógico do documento. Exige Executar de documentos.cancelar (matriz.documentos.cancelar.executar). Não apaga o registro.',
        rotas: ['/documentos', 'POST /documentos/:id/cancelar'],
      },
      {
        id: 'disponibilizar-assinatura',
        nome: 'Disponibilizar assinatura interna',
        atores: ['administrador', 'gestor'],
        descricao: 'Enviar o documento a um signatário interno marca Assinatura pendente enquanto houver pedido. Cada disponibilização pode ser cancelada sem afetar as outras. O card de documentos relacionados no chamado lista os signatários internos pendentes (DocumentoAssinaturaPedido; destinatário é usuário do SIGMA).',
        rotas: ['/documentos', '/chamados', 'POST /documentos/:id/disponibilizar-assinatura', 'POST /documentos/pedidos-assinatura/:pedidoId/retirar', 'GET /documentos/por-chamado/:chamadoId'],
      },
      {
        id: 'assinar-interno',
        nome: 'Assinar internamente',
        atores: ['administrador', 'gestor', 'equipe'],
        descricao:
          'O destinatário assina o pedido pendente. O modal de pendências abre no login e no botão do topo, com atalho por grupo e Abrir em cada item. POST /documentos/pendencias-abertura-diaria marca o dia do próprio usuário e não exige permissão de tela.',
        rotas: [
          '/documentos',
          '/login',
          'GET /documentos/pendencias-resumo',
          'POST /documentos/pendencias-abertura-diaria',
          'POST /documentos/:id/assinatura-interna',
        ],
      },
      {
        id: 'validar-documento',
        nome: 'Validar documento',
        atores: ['cidadao'],
        descricao: 'Conferir autenticidade pelo código de validação ou pelo código do documento, sem login.',
        rotas: ['/documento/validar', '/documento/validar/[codigo]', 'GET /public/documentos/validar/:codigo'],
      },
    ],
  },
  {
    id: 'gestao',
    titulo: 'Gestão e administração',
    casos: [
      {
        id: 'cco',
        nome: 'Acompanhar o CCO',
        atores: ['administrador', 'gestor', 'equipe'],
        descricao: 'Mapa operacional, próprios, filtros e chamados georreferenciados. Zoom ou arraste manual permanece ao abrir a barra, cruzar o corte da grade ou girar a tela. Aplicar filtros continua sem mover a vista. A barra e a grade empilham no mesmo corte de 80rem, então 125% e 150% de fonte mudam as duas juntas. Uma mudança de versão das camadas do Webmap recarrega a lista uma vez; pan e tiles extras durante essa carga, ou com a árvore já na versão nova, não repetem o GET /mapa/camadas. Se esse reload falha ou a lista volta na versão antiga, a camada sai de "carregando" e fica em erro; repetir a camada pede a lista de novo. O aviso da mesma versão expira em cerca de 60 s e um novo pan pode pedir a lista outra vez.',
        rotas: ['/cco', '/cco/unidades/[id]', 'GET /operacional/resumo', 'GET /operacional/unidades', 'GET /operacional/chamados-mapa'],
      },
      {
        id: 'dashboard',
        nome: 'Consultar dashboard',
        atores: ['administrador', 'gestor'],
        descricao: 'Indicadores e alertas de monitoramento.',
        rotas: ['/dashboard', 'GET /monitoramento/dashboard', 'GET /monitoramento/alertas'],
      },
      {
        id: 'relatorios',
        nome: 'Exportar relatórios',
        atores: ['administrador', 'gestor'],
        descricao: 'Exportar unidades, chamados, ordens, fiscalizações e cobertura do cronograma.',
        rotas: ['/relatorios', 'GET /relatorios/export/chamados.csv', 'GET /relatorios/export/fiscalizacoes.pdf'],
      },
      {
        id: 'cadastros',
        nome: 'Gerir cadastros',
        atores: ['administrador', 'gestor'],
        descricao: 'Secretarias, próprios, usuários, equipes, cargos, tipos de chamado, tipos de próprio e categorias de vistoria.',
        rotas: ['/admin', 'GET /admin/secretarias', 'GET /admin/unidades', 'GET /admin/usuarios', 'GET /admin/equipes'],
      },
      {
        id: 'permissoes',
        nome: 'Configurar permissões',
        atores: ['administrador'],
        descricao: 'Criar perfis e gravar a matriz de permissões do perfil ou do usuário. Na rotina de tarefas, as células rotulam Visualizar tarefas, Criar tarefa, Alterar dados da tarefa, Registrar andamento, Concluir tarefa, Cancelar tarefa e Visualizar histórico e anexos. Cancelar não usa a coluna Excluir: a função tarefas_cancelar fica em Executar; quem ainda tem a chave antiga tarefas.excluir continua podendo cancelar.',
        rotas: ['/admin', 'GET /admin/perfis/configuraveis', 'PUT /admin/perfis/:id/matriz', 'PUT /admin/usuarios/:id/matriz'],
      },
      {
        id: 'checklists',
        nome: 'Modelar checklists',
        atores: ['administrador', 'gestor'],
        descricao:
          'Criar o formulário, ordenar as perguntas pelas setas, agrupar por seção e publicar. Múltipla escolha pode aceitar uma ou várias opções. Inativar e reativar exigem a ação Excluir de Checklists.',
        rotas: [
          '/checklists',
          '/checklists/[id]',
          'POST /checklists',
          'POST /checklists/:id/versions',
          'POST /checklists/versions/:versionId/publish',
          'POST /checklists/:id/inativar',
          'POST /checklists/:id/reativar',
        ],
      },
      {
        id: 'webmap',
        nome: 'Importar webmap',
        atores: ['administrador'],
        descricao: 'Pré-visualizar e aplicar a sincronização das unidades a partir do webmap.',
        rotas: ['/admin', 'GET /admin/importacao/webmap/status', 'POST /admin/importacao/webmap/apply'],
      },
      {
        id: 'webmap-camadas',
        nome: 'Importar camadas do Webmap',
        atores: ['administrador'],
        descricao: 'Simular e aplicar grupos, camadas e feições. A fonte é lida e gravada por camada, em lotes, sem montar todas as feições. Reaplicar a mesma versão faz upsert pela chave estável da feição e não apaga o lote já gravado; a versão ativa anterior só é trocada no fim.',
        rotas: ['/admin', 'POST /admin/importacao/webmap-camadas/simular', 'POST /admin/importacao/webmap-camadas/aplicar', 'GET /admin/importacao/webmap-camadas/status'],
      },
      {
        id: 'auditoria',
        nome: 'Consultar auditoria',
        atores: ['administrador'],
        descricao: 'Ler logs e a configuração do que deve ser auditado.',
        rotas: ['/admin', 'GET /admin/auditoria/logs', 'PUT /admin/auditoria/config'],
      },
      {
        id: 'backup-email',
        nome: 'Configurar backup e e-mail',
        atores: ['administrador'],
        descricao:
          'Backup compatível com S3. A tela grava SMTP. O envio usa Microsoft Graph quando EMAIL_PROVIDER=m365 está completo no ambiente; se o provedor não for m365 ou faltar variável, permanece o fluxo SMTP, webhook ou log. Segredos e o token não retornam nas respostas. O diagnóstico só obtém o token.',
        rotas: ['/admin', 'GET /admin/backup', 'POST /admin/backup/run', 'PUT /admin/email', 'POST /admin/email/teste', 'POST /admin/email/diagnostico'],
      },
      {
        id: 'lgpd',
        nome: 'Aplicar LGPD',
        atores: ['administrador'],
        descricao: 'Anonimizar usuário e aplicar a retenção da auditoria a partir da administração.',
        rotas: ['/admin', 'POST /lgpd/usuarios/:id/anonymize', 'POST /lgpd/auditoria/purge'],
      },
      {
        id: 'integracoes',
        nome: 'Monitorar integrações',
        atores: ['administrador'],
        descricao: 'Ver eventos de sincronização offline e reprocessar ou ignorar falhas.',
        rotas: ['/integracoes', 'GET /integracoes/eventos', 'POST /integracoes/sync/:id/retry', 'POST /integracoes/sync/:id/ignorar'],
      },
      {
        id: 'push',
        nome: 'Receber alertas',
        atores: ['administrador', 'gestor'],
        descricao: 'Inscrever o navegador para push a partir do dashboard.',
        rotas: ['/dashboard', 'POST /notificacoes/push/subscribe', 'POST /notificacoes/alertas/disparar'],
      },
      {
        id: 'sondar-saude',
        nome: 'Sondar saúde da API',
        atores: ['administrador'],
        descricao:
          'Sonda pública sem tela. GET /health devolve status ok, service, version, uptime, observabilidade, timestamp e o SHA do deploy (commit de 40 hex e commitShort de 7) quando alguma variável válida estiver presente; senão os dois campos vêm null.',
        rotas: ['GET /', 'GET /health', 'GET /health/db', 'GET /health/storage'],
      },
    ],
  },
];

export const CASOS_DE_USO: CasoDeUso[] = GRUPOS_CASOS.flatMap((grupo) => grupo.casos);

export function atoresDoGrupo(grupo: GrupoCasosDeUso): AtorSistema[] {
  const ids = new Set(grupo.casos.flatMap((caso) => caso.atores));
  return ATORES.filter((ator) => ids.has(ator.id));
}
