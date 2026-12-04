import type { ChamadoTarefaChamadoLeitura, ChamadoTarefaDetalhe, ChamadoTarefaResumo, RelatorioTarefasResponse, TarefasExecucaoResponse } from '@/lib/chamado-tarefa';
import {
  AuthUser,
  ResponsavelCronogramaOpcao,
  AdminPerfil,
  AdminSecretaria,
  AdminUnidade,
  AdminUsuario,
  AdminEquipe,
  AdminTipoChamado,
  AdminTipoProprio,
  AdminCategoriaVistoria,
  AdminCargo,
  TipoProprioOpcao,
  EquipeOpcao,
  TipoChamadoOpcao,
  ChamadosEmExecucaoResponse,
  ChecklistModel,
  ChecklistVersao,
  CronogramaChecagem,
  CalendarioChecagemResponse,
  AuditoriaEvento,
  DashboardData,
  AlertasOperacionais,
  IntegracoesEventos,
  LoginResponse,
  MobileFieldPackage,
  MobileQueuedInspection,
  OperacionalResumo,
  ChamadoResumo,
  ChamadoDetalhe,
  ChamadosListResponse,
  ChamadoEvidencia,
  ChamadoExecucaoDetalhe,
  ChamadoProgramacaoResponse,
  ChamadoProtocoloPublico,
  ChamadoMapaItem,
  ChamadosMapaResposta,
  ChamadosMapaFilters,
  FiscalizacaoDetalhe,
  FiscalizacaoOpcoesManuais,
  FiscalizacoesListResponse,
  LancamentoManualPayload,
  EquipeOpcaoResumo,
  PublicUnidadeChamado,
  SecretariaOption,
  UnidadeDetalhe,
  UsuarioExecucaoOpcao,
  UnidadeFilters,
  UnidadeFiltroOpcoes,
  UnidadeOperacional,
  WebmapImportResult,
  WebmapImportSelection,
  WebmapSyncAllResult,
  WebmapImportStatus,
  EmailConfigPayload,
  EmailConfigPublica,
  BackupS3ConfigPayload,
  BackupS3ObjectItem,
  BackupS3StatusResponse,
  DocumentoDetalhe,
  DocumentoResumo,
  DocumentosListResponse,
  DocumentoValidacaoPublica,
} from './types';
import { aberturaParaQuery } from '@/lib/filtro-data-abertura';
import { toGeoCheckin } from '@/lib/geolocation';
import { notifyAuthExpired } from './security';
import { extractApiErrorMessage, readForbiddenMessage } from './api-errors';
import { caminhoRegistro, recusarIdForaDoPrisma } from './id-prisma';
import { lerJsonDaResposta, lerTextoDaResposta } from './resposta-json';

// Sempre usa proxy interno do Next.js no browser.
// NEXT_PUBLIC_API_URL apontando para URL externa quebra login no Railway.
// Proxy Next.js — /api-gestop mantido como alias em producao ate redeploy completo.
export const API_PROXY_PREFIX = '/api-gestop';
const API_BASE_URL = API_PROXY_PREFIX;
const AUTH_STORAGE_KEY = 'sigma.auth';
/** 1 quando o login marcou "manter conectado" (sessão de 30 dias). */
export const AUTH_REMEMBER_STORAGE_KEY = 'gestop.auth.remember';
/** Chave do localStorage da sessão (para o evento `storage` entre abas). */
export const AUTH_STORAGE_KEY_PUBLICA = AUTH_STORAGE_KEY;
const LEGACY_AUTH_STORAGE_KEY = 'gestop.auth';

async function readApiError(response: Response, fallback: string) {
  try {
    return extractApiErrorMessage(await lerJsonDaResposta(response), fallback);
  } catch {
    return fallback;
  }
}

export type StoredAuth = {
  accessToken: string;
  user: AuthUser;
  expiresAt: number;
};

export function getStoredAuth(): StoredAuth | null {
  if (typeof window === 'undefined') {
    return null;
  }

  let raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
  if (!raw) {
    raw = window.localStorage.getItem(LEGACY_AUTH_STORAGE_KEY);
    if (raw) {
      window.localStorage.setItem(AUTH_STORAGE_KEY, raw);
      window.localStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
    }
  }

  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as StoredAuth;

    if (parsed.expiresAt <= Date.now()) {
      clearStoredAuth();
      return null;
    }

    return parsed;
  } catch {
    clearStoredAuth();
    return null;
  }
}

export function setStoredAuth(auth: StoredAuth) {
  window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(auth));
}

export function clearStoredAuth() {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  }
}

function handleUnauthorized() {
  clearStoredAuth();
  notifyAuthExpired();
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredAuth()?.accessToken;
  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        ...(init?.headers ?? {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      cache: 'no-store',
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro de rede';
    // 304: `rede: true` para a fila distinguir "sem conexão" de erro do servidor.
    throw Object.assign(new Error(`Falha de conexao com a API (${API_BASE_URL}). ${detail}`), { rede: true });
  }

  if (response.status === 401) {
    handleUnauthorized();
    throw new Error('Sessão expirada. Faça login novamente.');
  }

  if (response.status === 403) {
    // 300: status no erro para a tela distinguir "sem acesso" de falha temporária.
    throw Object.assign(new Error(await readForbiddenMessage(response)), { status: 403 });
  }

  if (!response.ok) {
    // 304: status e `codigo` (ex.: conflito da programação) junto da mensagem, sem mudar o texto do erro.
    const fallback = `Falha ao consultar API (${response.status})`;
    let body: unknown = null;
    try {
      body = await lerJsonDaResposta(response);
    } catch {
      body = null;
    }
    const codigo = body && typeof body === 'object' && typeof (body as { codigo?: unknown }).codigo === 'string' ? (body as { codigo: string }).codigo : undefined;
    throw Object.assign(new Error(body ? extractApiErrorMessage(body, fallback) : fallback), { status: response.status, codigo });
  }

  return lerJsonDaResposta<T>(response);
}

export async function login(email: string, password: string, remember = false) {
  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password, remember }),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro de rede';
    throw new Error(`Falha de conexao com a API (${API_BASE_URL}). ${detail}`);
  }

  if (response.status === 401) {
    throw new Error('Credenciais inválidas.');
  }

  if (!response.ok) {
    throw new Error(await readApiError(response, `Falha ao autenticar (${response.status})`));
  }

  const data = (await response.json()) as LoginResponse;
  setStoredAuth({
    accessToken: data.accessToken,
    user: data.user,
    expiresAt: Date.now() + data.expiresInSeconds * 1000,
  });
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(AUTH_REMEMBER_STORAGE_KEY, remember ? '1' : '0');
  }

  return data;
}

export function logout() {
  const auth = getStoredAuth();
  if (auth?.accessToken) {
    void fetch(`${API_BASE_URL}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.accessToken}` },
    }).catch(() => undefined);
  }
  clearStoredAuth();
}

export function getMe() {
  return request<AuthUser>('/auth/me');
}

function persistUpdatedUser(user: AuthUser) {
  const auth = getStoredAuth();
  if (!auth) return user;
  setStoredAuth({ ...auth, user });
  return user;
}

/** Troca o perfil ativo da sessão e atualiza o usuário em storage. */
export async function switchPerfilAtivo(perfilId: string) {
  const next = await request<AuthUser>('/auth/perfil-ativo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ perfilId }),
  });
  return persistUpdatedUser(next);
}

/** Troca a secretaria ativa (`null` = Todas as Secretarias) e atualiza o usuário em storage. */
export async function switchSecretariaAtiva(secretariaId: string | null) {
  const next = await request<AuthUser>('/auth/secretaria-ativa', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secretariaId }),
  });
  return persistUpdatedUser(next);
}

export function getResumoOperacional() {
  return request<OperacionalResumo>('/operacional/resumo');
}

export function getSecretarias() {
  return request<SecretariaOption[]>('/operacional/secretarias');
}

/** 310: todas as Secretarias ativas como destino da execução (independe da Secretaria ativa). */
export function getSecretariasDestinoExecucao() {
  return request<SecretariaOption[]>('/chamados/secretarias/destino-execucao');
}

/** 310: retorno da troca de Secretaria de execução. */
export type TransferenciaExecucao = {
  origem: SecretariaOption | null;
  destino: SecretariaOption;
  revisar: { equipe?: { id: string; nome: string; secretaria: SecretariaOption | null }; responsavel?: { id: string; nome: string } };
  saiuDoEscopo: boolean;
  /** Ainda vê/executa (próprio ou equipe), mas perdeu a gestão da abertura. */
  somenteExecucao?: boolean;
};

export function getSecretariasExecucao() {
  return request<SecretariaOption[]>('/chamados/secretarias/execucao');
}

export function getBairros() {
  return request<string[]>('/operacional/bairros');
}

export function getOpcoesFiltroUnidades() {
  return request<UnidadeFiltroOpcoes>('/operacional/opcoes-filtro');
}

export function getUnidades(filters: UnidadeFilters) {
  const params = new URLSearchParams();

  Object.entries(filters).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      value.forEach((item) => {
        if (item) params.append(key, String(item));
      });
      return;
    }
    if (value) {
      params.set(key, String(value));
    }
  });

  const query = params.toString();
  return request<UnidadeOperacional[]>(`/operacional/unidades${query ? `?${query}` : ''}`);
}

/** 319: categorias com nota válida nos próprios filtrados (todos os filtros da lista de próprios). */
export function listCategoriasNotaDisponiveis(filters: UnidadeFilters, init?: { signal?: AbortSignal }) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      value.forEach((item) => {
        if (item) params.append(key, String(item));
      });
      return;
    }
    if (value) params.set(key, String(value));
  });
  const query = params.toString();
  return request<import('./cco-categorias-nota').CategoriaNotaDisponivel[]>(
    `/operacional/categorias-nota-disponiveis${query ? `?${query}` : ''}`,
    init,
  );
}

/** 312: tipos de próprio com próprios ativos acessíveis nos filtros atuais (exceto tipo). */
export function listTiposProprioDisponiveis(filters: UnidadeFilters, init?: { signal?: AbortSignal }) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (key === 'tipo' || key === 'tipos') return;
    if (Array.isArray(value)) {
      value.forEach((item) => {
        if (item) params.append(key, String(item));
      });
      return;
    }
    if (value) params.set(key, String(value));
  });
  const query = params.toString();
  return request<import('./cco-tipos-proprio').TipoProprioDisponivel[]>(
    `/operacional/tipos-proprio-disponiveis${query ? `?${query}` : ''}`,
    init,
  );
}

function paramsDe(filters: object, ignorar: string[] = []) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (ignorar.includes(key)) return;
    if (Array.isArray(value)) {
      value.forEach((item) => {
        if (item) params.append(key, String(item));
      });
      return;
    }
    if (value && value !== 'TODOS') params.set(key, String(value));
  });
  return params;
}

/** 316: tipos de chamado dos chamados abertos dos próprios filtrados (todos os filtros, exceto o tipo de chamado). */
export function listTiposChamadoDisponiveisProprios(filters: UnidadeFilters, init?: { signal?: AbortSignal }) {
  const query = paramsDe(filters, ['tiposChamadoId']).toString();
  return request<import('./cco-tipos-chamado').TipoChamadoDisponivel[]>(
    `/operacional/tipos-chamado-disponiveis${query ? `?${query}` : ''}`,
    init,
  );
}

/** 316: tipos de chamado dos chamados do mapa (todos os filtros, rápidos e datas inclusive, exceto o tipo). */
export function listTiposChamadoDisponiveisMapa(filters: ChamadosMapaFilters, init?: { signal?: AbortSignal }) {
  const { abertura, ...resto } = filters;
  const params = paramsDe(resto, ['tipoChamadoId']);
  Object.entries(aberturaParaQuery(abertura)).forEach(([key, value]) => params.set(key, value));
  const query = params.toString();
  return request<import('./cco-tipos-chamado').TipoChamadoDisponivel[]>(
    `/operacional/chamados-mapa/tipos-chamado-disponiveis${query ? `?${query}` : ''}`,
    init,
  );
}

export function listChamadosMapa(filters: ChamadosMapaFilters = {}) {
  const params = new URLSearchParams();
  // 295: o período vira abertoDe/abertoAte ou diasMinimos (mesma regra da Triagem).
  const { abertura, ...resto } = filters;
  Object.entries(aberturaParaQuery(abertura)).forEach(([key, value]) => params.set(key, value));

  Object.entries(resto).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      value.forEach((item) => {
        if (item) params.append(key, String(item));
      });
      return;
    }
    if (value && value !== 'TODOS') {
      params.set(key, String(value));
    }
  });

  const query = params.toString();
  return request<ChamadosMapaResposta>(`/operacional/chamados-mapa${query ? `?${query}` : ''}`);
}

export function getUnidadeDetalhe(id: string) {
  return request<UnidadeDetalhe>(`/operacional/unidades/${id}`);
}

export function listChamadosParaVincularNc(
  unidadeId: string,
  params?: { search?: string; status?: string; tipoChamadoId?: string },
) {
  const search = new URLSearchParams();
  if (params?.search) search.set('search', params.search);
  if (params?.status) search.set('status', params.status);
  if (params?.tipoChamadoId) search.set('tipoChamadoId', params.tipoChamadoId);
  const qs = search.toString();
  return request<{
    items: Array<{
      id: string;
      codigo: string;
      titulo: string | null;
      descricao: string;
      status: string;
      prioridade: string;
      createdAt: string;
      tipoChamado?: { id: string; nome: string } | null;
    }>;
  }>(`/operacional/unidades/${unidadeId}/chamados-para-vincular${qs ? `?${qs}` : ''}`);
}

export function vincularChamadoNc(naoConformidadeId: string, chamadoId: string) {
  return request(`/operacional/nao-conformidades/${naoConformidadeId}/vincular-chamado`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chamadoId }),
  });
}

export function baixarNaoConformidade(naoConformidadeId: string, motivo: string) {
  return request(`/operacional/nao-conformidades/${naoConformidadeId}/baixa`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ motivo }),
  });
}

export function listAdminSecretarias() {
  return request<AdminSecretaria[]>('/admin/secretarias');
}

export function saveAdminSecretaria(payload: Partial<AdminSecretaria>, id?: string) {
  return request<AdminSecretaria>(`/admin/secretarias${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteAdminSecretaria(id: string) {
  return request<AdminSecretaria>(`/admin/secretarias/${id}`, { method: 'DELETE' });
}

export function listAdminUnidades() {
  return request<AdminUnidade[]>('/admin/unidades');
}

export function saveAdminUnidade(payload: Record<string, unknown>, id?: string) {
  return request<AdminUnidade>(`/admin/unidades${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteAdminUnidade(id: string) {
  return request<AdminUnidade>(`/admin/unidades/${id}`, { method: 'DELETE' });
}

export function listAdminUsuarios() {
  return request<AdminUsuario[]>('/admin/usuarios');
}

export function saveAdminUsuario(payload: Record<string, unknown>, id?: string) {
  return request<AdminUsuario>(`/admin/usuarios${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteAdminUsuario(id: string) {
  return request<AdminUsuario>(`/admin/usuarios/${id}`, { method: 'DELETE' });
}

export function listAdminPerfis() {
  return request<AdminPerfil[]>('/admin/perfis');
}

export function listAdminAuditoriaLogs(params: {
  from?: string;
  to?: string;
  usuarioId?: string;
  acao?: string;
  tela?: string;
  secretariaId?: string;
  perfil?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value != null && value !== '') search.set(key, String(value));
  });
  const query = search.toString();
  return request<{
    items: Array<{
      id: string;
      acao: string;
      entidadeTipo: string;
      entidadeId?: string | null;
      createdAt: string;
      descricao?: string | null;
      tela?: string | null;
      funcao?: string | null;
      ip?: string | null;
      userAgent?: string | null;
      perfilAtivoNome?: string | null;
      secretariaAtivaSigla?: string | null;
      usuario?: { id: string; nome: string; email: string } | null;
    }>;
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  }>(`/admin/auditoria/logs${query ? `?${query}` : ''}`);
}

export function getAdminAuditoriaConfig() {
  return request<{
    eventos: Array<{ id: string; label: string }>;
    usuarios: Array<{ id: string; nome: string; email: string }>;
    telas: Array<{
      id: string;
      label: string;
      functions: Array<{
        id: string;
        label: string;
        eventos: Array<{ acao: string; label: string; chave: string; ativo: boolean }>;
      }>;
    }>;
  }>('/admin/auditoria/config');
}

export function saveAdminAuditoriaConfig(payload: {
  chave?: string;
  telaId: string;
  funcaoId: string;
  acao: string;
  ativo: boolean;
}) {
  return request('/admin/auditoria/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export type AdminPerfilConfiguravel = {
  id: string;
  nome: string;
  descricao?: string | null;
  sistema: boolean;
  ativo: boolean;
  natureza?: 'INTERNO' | 'EXTERNO';
  usuariosVinculados?: number;
};

export type AdminPerfilMatrizResponse = {
  perfil: AdminPerfilConfiguravel;
  catalogo: import('@/lib/permissions-matrix').PermissionCatalogScreen[];
  chaves: string[];
};

export type AdminUsuarioMatrizResponse = {
  usuario: { id: string; nome: string; email: string };
  perfisVinculados: Array<{ id: string; nome: string }>;
  catalogo: import('@/lib/permissions-matrix').PermissionCatalogScreen[];
  chaves: string[];
};

export function listAdminPerfisConfiguraveis() {
  return request<AdminPerfilConfiguravel[]>('/admin/perfis/configuraveis');
}

export function getAdminPerfilMatriz(id: string) {
  return request<AdminPerfilMatrizResponse>(`/admin/perfis/${id}/matriz`);
}

export function saveAdminPerfilMatriz(id: string, chaves: string[]) {
  return request<AdminPerfilMatrizResponse>(`/admin/perfis/${id}/matriz`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chaves }),
  });
}

export function getAdminUsuarioMatriz(id: string) {
  return request<AdminUsuarioMatrizResponse>(`/admin/usuarios/${id}/matriz`);
}

export function saveAdminUsuarioMatriz(id: string, chaves: string[]) {
  return request<AdminUsuarioMatrizResponse>(`/admin/usuarios/${id}/matriz`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chaves }),
  });
}

export function createAdminPerfil(payload: {
  nome: string;
  descricao?: string;
  ativo?: boolean;
  natureza?: 'INTERNO' | 'EXTERNO';
}) {
  return request<AdminPerfilConfiguravel>('/admin/perfis', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateAdminPerfil(
  id: string,
  payload: { nome?: string; descricao?: string | null; natureza?: 'INTERNO' | 'EXTERNO' },
) {
  return request<AdminPerfilConfiguravel>(`/admin/perfis/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function setAdminPerfilAtivo(id: string, ativo: boolean) {
  return request<AdminPerfilConfiguravel>(`/admin/perfis/${id}/ativo`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ativo }),
  });
}

export function listAdminEquipes() {
  return request<AdminEquipe[]>('/admin/equipes');
}

export function saveAdminEquipe(payload: Record<string, unknown>, id?: string) {
  return request<AdminEquipe>(`/admin/equipes${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteAdminEquipe(id: string) {
  return request<AdminEquipe>(`/admin/equipes/${id}`, { method: 'DELETE' });
}

export function listAdminTiposChamado() {
  return request<AdminTipoChamado[]>('/admin/tipos-chamado');
}

export function saveAdminTipoChamado(payload: Record<string, unknown>, id?: string) {
  return request<AdminTipoChamado>(`/admin/tipos-chamado${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteAdminTipoChamado(id: string) {
  return request<{ ok: boolean }>(`/admin/tipos-chamado/${id}`, { method: 'DELETE' });
}

export function listAdminTiposProprio() {
  return request<AdminTipoProprio[]>('/admin/tipos-proprio');
}

export function saveAdminTipoProprio(payload: Record<string, unknown>, id?: string) {
  return request<AdminTipoProprio>(`/admin/tipos-proprio${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteAdminTipoProprio(id: string) {
  return request<{ ok: boolean; inactivated?: boolean }>(`/admin/tipos-proprio/${id}`, { method: 'DELETE' });
}

export function listTiposProprioOpcoes() {
  return request<TipoProprioOpcao[]>('/checklists/tipos-proprio/opcoes');
}

export function listAdminCategoriasVistoria() {
  return request<AdminCategoriaVistoria[]>('/admin/categorias-vistoria');
}

export function saveAdminCategoriaVistoria(payload: Record<string, unknown>, id?: string) {
  return request<AdminCategoriaVistoria>(`/admin/categorias-vistoria${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteAdminCategoriaVistoria(id: string) {
  return request<{ ok: boolean }>(`/admin/categorias-vistoria/${id}`, { method: 'DELETE' });
}

export function listAdminCargos() {
  return request<AdminCargo[]>('/admin/cargos');
}

export function saveAdminCargo(payload: Record<string, unknown>, id?: string) {
  return request<AdminCargo>(`/admin/cargos${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteAdminCargo(id: string) {
  return request<{ ok: boolean }>(`/admin/cargos/${id}`, { method: 'DELETE' });
}

export function getWebmapImportStatus() {
  return request<WebmapImportStatus>('/admin/importacao/webmap/status');
}

export function syncWebmapImport(dryRun = false) {
  return request<WebmapImportResult>('/admin/importacao/webmap/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dryRun }),
  });
}

export function previewWebmapImport() {
  return request<WebmapImportResult>('/admin/importacao/webmap/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

export function applyWebmapImport(payload: {
  selections?: WebmapImportSelection[];
  applyDeactivations?: boolean;
}) {
  return request<WebmapImportResult>('/admin/importacao/webmap/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function syncWebmapImportAll(dryRun = false) {
  return request<WebmapSyncAllResult>('/admin/importacao/webmap/sync-all', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dryRun }),
  });
}

export function syncSecretariasImport(dryRun = false) {
  return request<{ created: number; updated: number; total: number; dryRun: boolean }>(
    '/admin/importacao/secretarias/sync',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun }),
    },
  );
}

export function listChecklists() {
  return request<ChecklistModel[]>('/checklists');
}

export function getChecklist(id: string) {
  return request<ChecklistModel>(`/checklists/${id}`);
}

export function listChecklistSecretarias() {
  return request<AdminSecretaria[]>('/checklists/secretarias');
}

/** Checklists ativos para o formulário de Cronograma (não exige checklists.gerenciar). */
export function listCronogramaChecklists() {
  return request<ChecklistModel[]>('/cronograma/checklists');
}

export function saveChecklist(payload: Record<string, unknown>, id?: string) {
  return request<ChecklistModel>(`/checklists${id ? `/${id}` : ''}`, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deactivateChecklist(id: string) {
  return inativarChecklist(id);
}

/** 309: inativar/reativar com permissão e auditoria no backend. */
export function inativarChecklist(id: string) {
  return request<ChecklistModel>(`/checklists/${id}/inativar`, { method: 'POST' });
}

export function reativarChecklist(id: string) {
  return request<ChecklistModel>(`/checklists/${id}/reativar`, { method: 'POST' });
}

export function getChecklistsResumo() {
  return request<{ ativos: number; inativos: number; total: number }>('/checklists/resumo');
}

export function listCronogramas(filters?: { secretariaId?: string; unidadeId?: string }) {
  const params = new URLSearchParams();
  if (filters?.secretariaId) params.set('secretariaId', filters.secretariaId);
  if (filters?.unidadeId) params.set('unidadeId', filters.unidadeId);
  const query = params.toString();
  return request<CronogramaChecagem[]>(`/cronograma${query ? `?${query}` : ''}`);
}

export function getCalendarioChecagens(filters: {
  from: string;
  to: string;
  secretariaId?: string;
  unidadeId?: string;
}) {
  const params = new URLSearchParams({ from: filters.from, to: filters.to });
  if (filters.secretariaId) params.set('secretariaId', filters.secretariaId);
  if (filters.unidadeId) params.set('unidadeId', filters.unidadeId);
  return request<CalendarioChecagemResponse>(`/cronograma/calendario?${params.toString()}`);
}

/** 307/R3: responsáveis no escopo da sessão (Secretaria ativa / vínculos / "Todas" autorizadas). */
export function listResponsaveisCronograma(search?: string) {
  const query = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
  return request<ResponsavelCronogramaOpcao[]>(`/cronograma/responsaveis/opcoes${query}`);
}

/** 307/R4/R5: situação dos responsáveis escolhidos no escopo ATUAL. */
export function getSituacaoResponsaveisCronograma(ids: string[]) {
  if (!ids.length) return Promise.resolve([] as ResponsavelCronogramaOpcao[]);
  return request<ResponsavelCronogramaOpcao[]>(`/cronograma/responsaveis/situacao?ids=${encodeURIComponent(ids.join(','))}`);
}

export function saveCronograma(payload: Record<string, unknown>, id?: string) {
  if (id) {
    const recusa = recusarIdForaDoPrisma<CronogramaChecagem>(id);
    if (recusa) return recusa;
  }
  return request<CronogramaChecagem>(id ? caminhoRegistro('/cronograma', id) : '/cronograma', {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deactivateCronograma(id: string) {
  const recusa = recusarIdForaDoPrisma<CronogramaChecagem>(id);
  if (recusa) return recusa;
  return request<CronogramaChecagem>(caminhoRegistro('/cronograma', id), { method: 'DELETE' });
}

/** 308 */
export function reactivateCronograma(id: string) {
  const recusa = recusarIdForaDoPrisma<CronogramaChecagem>(id);
  if (recusa) return recusa;
  return request<CronogramaChecagem>(`${caminhoRegistro('/cronograma', id)}/reativar`, { method: 'POST' });
}

export function createChecklistVersion(id: string) {
  return request<ChecklistVersao>(`/checklists/${id}/versions`, { method: 'POST' });
}

export function updateChecklistVersion(versionId: string, payload: Record<string, unknown>) {
  return request<ChecklistVersao>(`/checklists/versions/${versionId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function publishChecklistVersion(versionId: string) {
  return request<ChecklistVersao>(`/checklists/versions/${versionId}/publish`, { method: 'POST' });
}

export function getMobileFieldPackage() {
  return request<MobileFieldPackage>('/mobile/field-package');
}

export function listVistoriasProgramadas(filters?: {
  from?: string;
  to?: string;
  atribuidoAMim?: boolean;
  tipo?: string;
  unidadeId?: string;
}) {
  const params = new URLSearchParams();
  if (filters?.from) params.set('from', filters.from);
  if (filters?.to) params.set('to', filters.to);
  if (filters?.atribuidoAMim) params.set('atribuidoAMim', 'true');
  if (filters?.tipo) params.set('tipo', filters.tipo);
  if (filters?.unidadeId) params.set('unidadeId', filters.unidadeId);
  const query = params.toString();
  return request<{ items: import('@/lib/types').VistoriaProgramadaItem[] }>(
    `/mobile/vistorias-programadas${query ? `?${query}` : ''}`,
  );
}

export function listMobileChamadosPendentes(unidadeId: string) {
  return request<{
    unidade: { id: string; nome: string };
    items: Array<{
      id: string;
      codigo: string;
      titulo: string | null;
      descricao: string;
      status: string;
      prioridade: string;
      createdAt: string;
      previstaExecucaoEm: string | null;
      prazoEm: string | null;
      fotoUrl: string | null;
      tipoChamado: { id: string; nome: string } | null;
      equipe: { id: string; nome: string } | null;
      responsavel: { id: string; nome: string } | null;
      evidencias: Array<{
        id: string;
        tipo: string;
        url: string;
        mimeType: string | null;
        capturadaEm: string;
      }>;
    }>;
  }>(`/mobile/unidades/${unidadeId}/chamados-pendentes`);
}

export function syncMobileInspection(item: MobileQueuedInspection) {
  // 304: `sync` (estado/erro do item na fila) é só local; não vai para a API (forbidNonWhitelisted).
  const { sync: _estadoLocal, ...payload } = item;
  void _estadoLocal;
  const sanitized: Omit<MobileQueuedInspection, 'sync'> = {
    ...payload,
    checkin: toGeoCheckin(payload.checkin),
    respostas: payload.respostas.map((resposta) => ({
      ...resposta,
      evidencias: resposta.evidencias.map((evidencia) => ({
        ...evidencia,
        localizacao: toGeoCheckin(evidencia.localizacao),
      })),
    })),
  };

  return request<{
    status: string;
    reenvio?: boolean;
    fiscalizacaoId?: string;
    syncEventId: string | null;
    programacao?: { cronogramaId: string; baixada: boolean; proximaChecagemEm: string } | null;
  }>('/mobile/sync/fiscalizacoes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sanitized),
  });
}

export function changePassword(currentPassword: string, newPassword: string) {
  return request<{ ok: boolean }>('/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export function getDashboard(params: Record<string, string> = {}) {
  const query = new URLSearchParams(params);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return request<DashboardData>(`/monitoramento/dashboard${suffix}`);
}

export function listAuditoria() {
  return request<AuditoriaEvento[]>('/monitoramento/auditoria');
}

export function listIntegracoesEventos(params?: {
  falhasStatus?: string;
  falhasSearch?: string;
  falhasLimit?: number;
  falhasOffset?: number;
  notificacoesSearch?: string;
  notificacoesLimit?: number;
  notificacoesOffset?: number;
}) {
  const search = new URLSearchParams();
  if (params?.falhasStatus) search.set('falhasStatus', params.falhasStatus);
  if (params?.falhasSearch) search.set('falhasSearch', params.falhasSearch);
  if (params?.falhasLimit != null) search.set('falhasLimit', String(params.falhasLimit));
  if (params?.falhasOffset != null) search.set('falhasOffset', String(params.falhasOffset));
  if (params?.notificacoesSearch) search.set('notificacoesSearch', params.notificacoesSearch);
  if (params?.notificacoesLimit != null) search.set('notificacoesLimit', String(params.notificacoesLimit));
  if (params?.notificacoesOffset != null) search.set('notificacoesOffset', String(params.notificacoesOffset));
  const query = search.toString();
  return request<IntegracoesEventos>(`/integracoes/eventos${query ? `?${query}` : ''}`);
}

export function retrySyncFalhas() {
  return request<{ reenfileirados: number }>('/integracoes/sync/retry', { method: 'POST' });
}

export function retrySyncFalha(id: string) {
  return request<{ id: string; ok?: boolean }>(`/integracoes/sync/${id}/retry`, { method: 'POST' });
}

export function ignoreSyncFalha(id: string, justificativa?: string) {
  return request(`/integracoes/sync/${id}/ignorar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ justificativa }),
  });
}

export function sendIntegrationNotification(evento: string, payload: unknown) {
  return request<{ adapter: string; delivered: boolean; evento: string }>('/integracoes/notificar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ evento, payload }),
  });
}

/** @deprecated */
export const sendMockNotification = sendIntegrationNotification;

export function requestPasswordReset(email: string) {
  return request<{ ok: boolean; message: string; devResetUrl?: string }>('/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
}

export function resetPasswordWithToken(token: string, newPassword: string) {
  return request<{ ok: boolean }>('/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, newPassword }),
  });
}

export function anonymizeUsuarioLgpd(usuarioId: string) {
  return request<{ ok: boolean }>(`/lgpd/usuarios/${usuarioId}/anonymize`, { method: 'POST' });
}

export function purgeAuditoriaLgpd() {
  return request<{ removidos: number; retentionDays: number }>('/lgpd/auditoria/purge', { method: 'POST' });
}

async function publicRequest<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, init);
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro de rede';
    throw new Error(`Falha de conexao com a API (${API_BASE_URL}). ${detail}`);
  }

  if (!response.ok) {
    throw new Error(await readApiError(response, 'Falha na requisicao publica.'));
  }
  return lerJsonDaResposta<T>(response);
}

export function getPublicUnidade(codigoPatrimonial: string) {
  return publicRequest<PublicUnidadeChamado>(`/public/unidades/${encodeURIComponent(codigoPatrimonial)}`);
}

export function getPublicChamadoProtocolo(codigo: string) {
  return publicRequest<ChamadoProtocoloPublico>(
    `/public/chamados/protocolo/${encodeURIComponent(codigo.trim().toUpperCase())}`,
  );
}

export function createPublicChamado(
  codigoPatrimonial: string,
  payload: {
    descricao: string;
    tipoChamadoId: string;
    solicitanteNome?: string;
    solicitanteEmail?: string;
    solicitanteTelefone?: string;
    fotoDataUrl?: string;
    anexos?: Array<{ dataUrl: string; mimeType?: string; nome?: string }>;
  },
) {
  return publicRequest<ChamadoResumo>(`/public/unidades/${encodeURIComponent(codigoPatrimonial)}/chamados`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function listPublicTiposChamado() {
  return publicRequest<TipoChamadoOpcao[]>('/public/tipos-chamado');
}

export function listChamados(params?: {
  limit?: number;
  offset?: number;
  all?: boolean;
  search?: string;
  statuses?: string;
  prioridade?: string;
  sla?: string;
  atribuicao?: string;
  equipeId?: string;
  secretariaProprioId?: string;
  secretariaExecucaoId?: string;
  tipoChamadoId?: string;
  incluirExcluidos?: boolean;
  /** 295 */
  abertoDe?: string;
  abertoAte?: string;
  diasMinimos?: string;
}) {
  const search = new URLSearchParams();
  if (params?.abertoDe) search.set('abertoDe', params.abertoDe);
  if (params?.abertoAte) search.set('abertoAte', params.abertoAte);
  if (params?.diasMinimos) search.set('diasMinimos', params.diasMinimos);
  if (params?.limit != null) search.set('limit', String(params.limit));
  if (params?.offset != null) search.set('offset', String(params.offset));
  if (params?.all) search.set('all', 'true');
  if (params?.search) search.set('search', params.search);
  if (params?.statuses) search.set('statuses', params.statuses);
  if (params?.prioridade) search.set('prioridade', params.prioridade);
  if (params?.sla) search.set('sla', params.sla);
  if (params?.atribuicao) search.set('atribuicao', params.atribuicao);
  if (params?.equipeId) search.set('equipeId', params.equipeId);
  if (params?.secretariaProprioId) search.set('secretariaProprioId', params.secretariaProprioId);
  if (params?.secretariaExecucaoId) search.set('secretariaExecucaoId', params.secretariaExecucaoId);
  if (params?.tipoChamadoId) search.set('tipoChamadoId', params.tipoChamadoId);
  if (params?.incluirExcluidos) search.set('incluirExcluidos', 'true');
  const query = search.toString();
  return request<ChamadosListResponse>(`/chamados${query ? `?${query}` : ''}`);
}

export function excluirChamadoLogicamente(id: string, justificativa: string) {
  return request<ChamadoDetalhe>(`/chamados/${id}/exclusao-logica`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ justificativa }),
  });
}

export function restaurarChamadoExcluido(id: string, justificativa: string) {
  return request<ChamadoDetalhe>(`/chamados/${id}/restaurar-exclusao`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ justificativa }),
  });
}

export function listChamadosEmExecucao(params?: { programacaoFrom?: string; programacaoTo?: string; hoje?: boolean }) {
  const query = new URLSearchParams();
  if (params?.programacaoFrom) query.set('programacaoFrom', params.programacaoFrom);
  if (params?.programacaoTo) query.set('programacaoTo', params.programacaoTo);
  if (params?.hoje) query.set('hoje', 'true');
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return request<ChamadosEmExecucaoResponse>(`/chamados/em-execucao${suffix}`);
}

export function createChamado(payload: {
  modoLocalizacao: string;
  unidadeId?: string;
  secretariaId?: string;
  latitude?: number;
  longitude?: number;
  enderecoTexto?: string;
  enderecoBairro?: string;
  tipoChamadoId: string;
  descricao: string;
  prioridade?: string;
  origem?: string;
  solicitanteNome?: string;
  solicitanteEmail?: string;
  solicitanteTelefone?: string;
  fotoDataUrl?: string;
  anexos?: Array<{ dataUrl: string; mimeType?: string; nome?: string }>;
  observadorIds?: string[];
}) {
  return request<ChamadoResumo>('/chamados', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function getChamado(id: string) {
  const recusa = recusarIdForaDoPrisma<ChamadoDetalhe>(id);
  if (recusa) return recusa;
  return request<ChamadoDetalhe>(caminhoRegistro('/chamados', id));
}

export function listMeusChamados(params?: {
  limit?: number;
  offset?: number;
  search?: string;
  status?: string;
}) {
  const search = new URLSearchParams();
  if (params?.limit != null) search.set('limit', String(params.limit));
  if (params?.offset != null) search.set('offset', String(params.offset));
  if (params?.search?.trim()) search.set('search', params.search.trim());
  if (params?.status?.trim()) search.set('status', params.status.trim());
  const query = search.toString();
  return request<ChamadosListResponse>(`/meus-chamados${query ? `?${query}` : ''}`);
}

export function getMeuChamado(id: string) {
  return request<ChamadoDetalhe>(`/meus-chamados/${id}`);
}

export function listUsuariosObservador(search?: string) {
  const query = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
  return request<
    Array<{
      id: string;
      nome: string;
      email: string;
      cargo?: string | null;
      secretaria?: { id: string; nome: string; sigla: string } | null;
    }>
  >(`/meus-chamados/usuarios/opcoes${query}`);
}

export function updateMeuChamadoObservadores(id: string, observadorIds: string[]) {
  return request<ChamadoResumo>(`/meus-chamados/${id}/observadores`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ observadorIds }),
  });
}

export function addMeuChamadoObservador(id: string, usuarioId: string) {
  return request<ChamadoResumo>(`/meus-chamados/${id}/observadores`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuarioId }),
  });
}

export function removeMeuChamadoObservador(id: string, usuarioId: string) {
  return request<ChamadoResumo>(`/meus-chamados/${id}/observadores/${usuarioId}`, {
    method: 'DELETE',
  });
}

export function updateChamadoObservadores(id: string, observadorIds: string[]) {
  return request<ChamadoResumo>(`/chamados/${id}/observadores`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ observadorIds }),
  });
}

export function updateChamadoStatus(
  id: string,
  payload: { status: string; motivo?: string; impedimentoMotivo?: string; equipeId?: string },
) {
  return request<ChamadoResumo>(`/chamados/${id}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function listChamadoEquipes() {
  return request<EquipeOpcao[]>('/chamados/equipes/opcoes');
}

export function listEquipesExecucao() {
  return request<EquipeOpcaoResumo[]>('/chamados/equipes/execucao');
}

export function listUsuariosAtivosExecucao(search?: string) {
  const query = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
  return request<UsuarioExecucaoOpcao[]>(`/chamados/usuarios/ativos${query}`);
}

export function updateChamadoAtribuicao(
  id: string,
  payload: { equipeId?: string; responsavelId?: string | null; motivo?: string },
) {
  return request<ChamadoResumo>(`/chamados/${id}/atribuicao`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function listChamadosProgramacao(params: { from: string; to: string; equipeId?: string }) {
  const query = new URLSearchParams({ from: params.from, to: params.to });
  if (params.equipeId) query.set('equipeId', params.equipeId);
  return request<ChamadoProgramacaoResponse>(`/chamados/programacao?${query.toString()}`);
}

export function updateChamadoPlanejamento(
  id: string,
  payload: { previstaExecucaoEm?: string | null; equipeId?: string | null; prioridade?: string },
) {
  return request<ChamadoResumo>(`/chamados/${id}/planejamento`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateChamadoTriagem(
  id: string,
  payload: { tipoChamadoId?: string | null; prioridade?: string; motivoAlteracao?: string },
) {
  return request<ChamadoResumo>(`/chamados/${id}/triagem`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateChamadoAbertura(
  id: string,
  payload: {
    enderecoBairro?: string | null;
    solicitanteNome?: string | null;
    solicitanteTelefone?: string | null;
    enderecoTexto?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    secretariaId?: string | null;
    observadorIds?: string[];
  },
) {
  return request<ChamadoResumo & { transferenciaExecucao?: TransferenciaExecucao }>(`/chamados/${id}/abertura`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function listFiscalizacoes(params?: {
  secretariaId?: string;
  unidadeId?: string;
  agenteId?: string;
  tipo?: string;
  status?: string;
  from?: string;
  to?: string;
  q?: string;
  avulsaPorConflito?: 'true' | 'false';
  /** 305/E4: exige a subfunção Visualizar excluídas. */
  incluirExcluidas?: boolean;
  limit?: number;
  offset?: number;
}) {
  const query = new URLSearchParams();
  if (params?.secretariaId) query.set('secretariaId', params.secretariaId);
  if (params?.incluirExcluidas) query.set('incluirExcluidas', 'true');
  if (params?.avulsaPorConflito) query.set('avulsaPorConflito', params.avulsaPorConflito);
  if (params?.unidadeId) query.set('unidadeId', params.unidadeId);
  if (params?.agenteId) query.set('agenteId', params.agenteId);
  if (params?.tipo) query.set('tipo', params.tipo);
  if (params?.status) query.set('status', params.status);
  if (params?.from) query.set('from', params.from);
  if (params?.to) query.set('to', params.to);
  if (params?.q) query.set('q', params.q);
  if (params?.limit != null) query.set('limit', String(params.limit));
  if (params?.offset != null) query.set('offset', String(params.offset));
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return request<FiscalizacoesListResponse>(`/fiscalizacoes${suffix}`);
}

/** 305/E1: exclusão lógica da vistoria realizada, com motivo obrigatório. */
export function excluirFiscalizacao(id: string, motivo: string) {
  return request<{ id: string; status: 'EXCLUIDA'; excluida: true; excluidoEm: string; exclusaoMotivo: string }>(
    `/fiscalizacoes/${id}/exclusao`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ motivo }),
    },
  );
}

export function getFiscalizacao(id: string) {
  const recusa = recusarIdForaDoPrisma<FiscalizacaoDetalhe>(id);
  if (recusa) return recusa;
  return request<FiscalizacaoDetalhe>(caminhoRegistro('/fiscalizacoes', id));
}

export function getFiscalizacaoOpcoesManuais() {
  return request<FiscalizacaoOpcoesManuais>('/fiscalizacoes/opcoes-manuais');
}

export async function downloadFiscalizacaoPdf(id: string) {
  const token = getStoredAuth()?.accessToken;
  const response = await fetch(`${API_BASE_URL}/fiscalizacoes/${id}/pdf`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    throw new Error('Falha ao gerar PDF da vistoria.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `vistoria-${id.slice(0, 8)}.pdf`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function downloadVistoriaManualPdf(payload: {
  checklistVersaoId: string;
  unidadeIds: string[];
  ondeEncaminharFotos: string;
}) {
  const token = getStoredAuth()?.accessToken;
  const response = await fetch(`${API_BASE_URL}/fiscalizacoes/imprimir-manual`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    let message = 'Falha ao gerar PDF da vistoria manual.';
    try {
      const data = (await response.json()) as { message?: string | string[] };
      if (typeof data.message === 'string') message = data.message;
      else if (Array.isArray(data.message)) message = data.message.join('; ');
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'vistoria-manual.pdf';
  anchor.click();
  URL.revokeObjectURL(url);
}

export function lancarVistoriaManual(payload: LancamentoManualPayload) {
  return request<FiscalizacaoDetalhe>('/fiscalizacoes/lancamento-manual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function registrarChamadoHistorico(
  id: string,
  payload: {
    descricao: string;
    anexos?: Array<{ dataUrl: string; mimeType?: string; nome?: string }>;
  },
) {
  return request<ChamadoDetalhe>(`/chamados/${id}/historico`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function notificarChamadoEquipe(id: string) {
  return request<{ delivered: boolean; driver: string; detail?: string }>(`/chamados/${id}/notificar-equipe`, {
    method: 'POST',
  });
}

export function listTiposChamadoOpcoes() {
  return request<TipoChamadoOpcao[]>('/chamados/tipos/opcoes');
}

export async function downloadOrdensServicoLote(payload: {
  ids?: string[];
  programacaoFrom?: string;
  programacaoTo?: string;
  equipeId?: string;
  hoje?: boolean;
}) {
  const token = getStoredAuth()?.accessToken;
  const response = await fetch(`${API_BASE_URL}/chamados/ordens-servico/lote.pdf`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error('Falha ao gerar PDF de ordens de serviço.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'ordens-servico-lote.pdf';
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function downloadChamadoPdf(id: string, codigo: string) {
  const token = getStoredAuth()?.accessToken;
  const response = await fetch(`${API_BASE_URL}/chamados/${id}/pdf`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    throw new Error('Falha ao gerar PDF do chamado.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `chamado-${codigo.replace(/[^a-zA-Z0-9-]/g, '')}.pdf`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function getChamadoExecucao(id: string) {
  return request<ChamadoExecucaoDetalhe>(`/chamados/${id}/execucao`);
}

export function checkinChamadoExecucao(
  id: string,
  payload: { checkin: { latitude: number; longitude: number; precisaoMetros: number } },
) {
  return request<ChamadoExecucaoDetalhe>(`/chamados/${id}/execucao/checkin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function addChamadoExecucaoEvidencia(
  id: string,
  payload: {
    url: string;
    mimeType?: string;
    descricao?: string;
    capturadaEm: string;
    localizacao: { latitude: number; longitude: number; precisaoMetros: number };
  },
) {
  return request<ChamadoEvidencia>(`/chamados/${id}/execucao/evidencias`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteChamadoExecucaoEvidencia(id: string, evidenciaId: string) {
  return request<{ ok: true }>(`/chamados/${id}/execucao/evidencias/${evidenciaId}`, {
    method: 'DELETE',
  });
}

export function concluirChamadoExecucao(
  id: string,
  payload: {
    relatorio: string;
    checkin: { latitude: number; longitude: number; precisaoMetros: number };
    equipeExecutoraId: string;
    membroIds: string[];
    membroExternoIds?: string[];
    impedimento?: boolean;
    impedimentoMotivo?: string;
    checklistRespostas?: Array<{
      itemId: string;
      naoSeAplica?: boolean;
      valorBooleano?: boolean | null;
      valorTexto?: string;
      valorNumero?: number;
      comentario?: string;
      evidenciaUrls?: string[];
    }>;
  },
) {
  return request<ChamadoResumo>(`/chamados/${id}/execucao/concluir`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function registrarChamadoExecucaoManual(
  id: string,
  payload: {
    dataExecucao: string;
    relatorio: string;
    equipeExecutoraId: string;
    membroIds: string[];
    membroExternoIds?: string[];
    anexos?: Array<{ dataUrl: string; mimeType?: string; nome?: string }>;
    impedimento?: boolean;
    impedimentoMotivo?: string;
  },
) {
  return request<ChamadoResumo>(`/chamados/${id}/execucao/manual`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function getAlertasOperacionais() {
  return request<AlertasOperacionais>('/monitoramento/alertas');
}

async function downloadArquivo(
  formato: 'csv' | 'pdf' | 'xlsx',
  urlPath: string,
  fallbackName: string,
) {
  const token = getStoredAuth()?.accessToken;

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${urlPath}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'erro de rede';
    throw new Error(`Falha de conexao ao exportar relatorio. ${detail}`);
  }

  if (response.status === 401) {
    handleUnauthorized();
    throw new Error('Sessão expirada. Faça login novamente.');
  }

  if (response.status === 403) {
    throw new Error('Acesso negado para exportar este relatorio.');
  }

  if (!response.ok) {
    throw new Error(await readApiError(response, 'Falha ao exportar relatorio.'));
  }

  const arrayBuffer = await response.arrayBuffer();
  if (formato === 'xlsx') {
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      const text = new TextDecoder().decode(arrayBuffer.slice(0, 500)).trim();
      let message = 'Arquivo Excel inválido ou corrompido. Verifique se o backend foi atualizado.';
      if (text.startsWith('{')) {
        try {
          const parsed = JSON.parse(text) as { message?: string };
          if (parsed.message) message = parsed.message;
        } catch {
          // mantém mensagem padrão
        }
      }
      throw new Error(message);
    }
  }

  const mimeTypes: Record<'csv' | 'pdf' | 'xlsx', string> = {
    csv: 'text/csv;charset=utf-8',
    pdf: 'application/pdf',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };

  const blob = new Blob([arrayBuffer], {
    type: response.headers.get('content-type') ?? mimeTypes[formato],
  });
  const filename =
    response.headers.get('content-disposition')?.match(/filename="(.+)"/)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

async function downloadRelatorio(
  formato: 'csv' | 'pdf' | 'xlsx',
  tipo: 'unidades' | 'chamados' | 'fiscalizacoes' | 'chamados-produtividade' | 'cronograma-cobertura',
  params: Record<string, string> = {},
) {
  const query = new URLSearchParams(params);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return downloadArquivo(formato, `/relatorios/export/${tipo}.${formato}${suffix}`, `sigma-${tipo}.${formato}`);
}

export function downloadRelatorioTarefas(
  formato: 'csv' | 'pdf' | 'xlsx',
  params: Record<string, string | undefined>,
) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return downloadArquivo(formato, `/chamado-tarefas/relatorio.${formato}${suffix}`, `sigma-tarefas-chamados.${formato}`);
}

export function downloadRelatorioCsv(
  tipo: 'unidades' | 'chamados' | 'fiscalizacoes' | 'chamados-produtividade' | 'cronograma-cobertura',
  params: Record<string, string> = {},
) {
  return downloadRelatorio('csv', tipo, params);
}

export function downloadRelatorioPdf(
  tipo: 'unidades' | 'chamados' | 'fiscalizacoes' | 'chamados-produtividade' | 'cronograma-cobertura',
  params: Record<string, string> = {},
) {
  return downloadRelatorio('pdf', tipo, params);
}

export function downloadRelatorioXlsx(
  tipo: 'unidades' | 'chamados' | 'fiscalizacoes' | 'chamados-produtividade' | 'cronograma-cobertura',
  params: Record<string, string> = {},
) {
  return downloadRelatorio('xlsx', tipo, params);
}

export function getVapidPublicKey() {
  return request<{ publicKey: string | null; enabled: boolean }>('/notificacoes/push/vapid-public-key');
}

export function subscribeWebPush(subscription: PushSubscriptionJSON) {
  return request<{ id: string }>('/notificacoes/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: subscription.endpoint,
      keys: subscription.keys,
    }),
  });
}

export function unsubscribeWebPush(endpoint: string) {
  return request<{ ok: boolean }>('/notificacoes/push/unsubscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  });
}

export function dispararAlertasOperacionais() {
  return request<{ enviados: number; webhook: boolean; push: number }>('/notificacoes/alertas/disparar', {
    method: 'POST',
  });
}

export function getEmailConfig() {
  return request<EmailConfigPublica>('/admin/email');
}

export function saveEmailConfig(payload: EmailConfigPayload) {
  return request<EmailConfigPublica>('/admin/email', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function testarEmailConfig(destino: string) {
  return request<{ ok: boolean; mensagem: string }>('/admin/email/teste', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ destino }),
  });
}

export function getBackupStatus() {
  return request<BackupS3StatusResponse>('/admin/backup');
}

export function saveBackupConfig(payload: BackupS3ConfigPayload) {
  return request<BackupS3StatusResponse>('/admin/backup', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function runBackupNow() {
  return request<{ objectKeys: string[]; bytes: number; status: BackupS3StatusResponse }>('/admin/backup/run', {
    method: 'POST',
  });
}

export function listBackupObjects() {
  return request<{ items: BackupS3ObjectItem[] }>('/admin/backup/objects');
}

export function restoreBackup(payload: { objectKey: string; confirmacao: string }) {
  return request<{ ok: boolean; message?: string }>('/admin/backup/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function listDocumentos(params?: {
  search?: string;
  tipo?: string;
  situacao?: string;
  origem?: string;
  secretariaId?: string;
  unidadeId?: string;
  chamadoId?: string;
  fiscalizacaoId?: string;
  responsavelId?: string;
  from?: string;
  to?: string;
  assinatura?: string;
  pendentesAssinatura?: string;
  avulso?: string;
  /** 287: `1` inclui documentos cancelados. */
  historico?: string;
  limit?: number;
  offset?: number;
}) {
  const query = new URLSearchParams();
  if (params?.search) query.set('search', params.search);
  if (params?.tipo) query.set('tipo', params.tipo);
  if (params?.historico) query.set('historico', params.historico);
  if (params?.situacao) query.set('situacao', params.situacao);
  if (params?.origem) query.set('origem', params.origem);
  if (params?.secretariaId) query.set('secretariaId', params.secretariaId);
  if (params?.unidadeId) query.set('unidadeId', params.unidadeId);
  if (params?.chamadoId) query.set('chamadoId', params.chamadoId);
  if (params?.fiscalizacaoId) query.set('fiscalizacaoId', params.fiscalizacaoId);
  if (params?.responsavelId) query.set('responsavelId', params.responsavelId);
  if (params?.from) query.set('from', params.from);
  if (params?.to) query.set('to', params.to);
  if (params?.assinatura) query.set('assinatura', params.assinatura);
  if (params?.pendentesAssinatura) query.set('pendentesAssinatura', params.pendentesAssinatura);
  if (params?.avulso) query.set('avulso', params.avulso);
  if (params?.limit != null) query.set('limit', String(params.limit));
  if (params?.offset != null) query.set('offset', String(params.offset));
  const qs = query.toString();
  return request<DocumentosListResponse>(`/documentos${qs ? `?${qs}` : ''}`);
}

export type PendenciaAcessoItem = {
  id: string;
  codigo: string;
  titulo: string;
  prazo: string | null;
  status: string;
  secretaria: string | null;
  equipe: string | null;
  atrasado: boolean;
  href: string;
};

export type PendenciasResumo = {
  total: number;
  grupos: Array<{
    id: string;
    titulo: string;
    total: number;
    itens: PendenciaAcessoItem[];
    verMaisHref?: string;
  }>;
};

/** 289: o servidor calcula, marca o dia (America/Sao_Paulo) de forma atômica e decide `abrir`. */
export function verificarAberturaDiariaPendencias() {
  return request<{ abrir: boolean; pendencias: PendenciasResumo }>('/documentos/pendencias-abertura-diaria', {
    method: 'POST',
  });
}

export function getPendenciasResumo() {
  return request<PendenciasResumo>('/documentos/pendencias-resumo');
}

export function listMinhasPendenciasAssinatura() {
  return request<DocumentosListResponse>('/documentos/minhas-pendencias-assinatura');
}

export function listSignatariosInternos(search?: string) {
  const query = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
  return request<
    Array<{
      id: string;
      nome: string;
      email: string;
      cargo?: string | null;
      secretaria?: { id: string; nome: string; sigla: string } | null;
      perfil?: string | null;
    }>
  >(`/documentos/signatarios-internos${query}`);
}

export function assinarDocumentoInterno(id: string, payload: { senha: string; confirmacao: boolean }) {
  return request<DocumentoDetalhe>(`/documentos/${id}/assinatura-interna`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function disponibilizarAssinaturaInterna(id: string, destinatarioIds: string[]) {
  return request<DocumentoDetalhe>(`/documentos/${id}/disponibilizar-assinatura`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ destinatarioIds }),
  });
}

export function retirarPedidoAssinatura(pedidoId: string, motivo?: string) {
  return request<DocumentoDetalhe>(`/documentos/pedidos-assinatura/${pedidoId}/retirar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ motivo }),
  });
}

export function recusarPedidoAssinatura(pedidoId: string, motivo?: string) {
  return request<{ ok: boolean }>(`/documentos/pedidos-assinatura/${pedidoId}/recusar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ motivo }),
  });
}

export function getDocumento(id: string) {
  const recusa = recusarIdForaDoPrisma<DocumentoDetalhe>(id);
  if (recusa) return recusa;
  return request<DocumentoDetalhe>(caminhoRegistro('/documentos', id));
}

export function listDocumentosPorChamado(chamadoId: string) {
  return request<DocumentosListResponse>(`/documentos/por-chamado/${chamadoId}`);
}

export function listDocumentosPorFiscalizacao(fiscalizacaoId: string) {
  return request<DocumentosListResponse>(`/documentos/por-fiscalizacao/${fiscalizacaoId}`);
}

export function listDocumentosChecklistsAvulso() {
  return request<
    Array<{
      id: string;
      nome: string;
      descricao?: string | null;
      finalidade?: string;
      finalidades?: string[];
      secretaria?: { id: string; nome: string; sigla: string } | null;
      versaoPublicada: {
        id: string;
        versao: number;
        itens: Array<{
          id: string;
          codigo: string;
          titulo: string;
          tipo: string;
          obrigatorio: boolean;
          exigeEvidencia: boolean;
          opcoes?: unknown;
          ordem: number;
        }>;
      };
    }>
  >('/documentos/checklists-avulso');
}

export function buscarChamadosParaDocumento(q: string) {
  const query = new URLSearchParams();
  if (q.trim()) query.set('q', q.trim());
  return request<{
    items: Array<{
      id: string;
      codigo: string;
      titulo?: string | null;
      descricao?: string | null;
      tipo?: string | null;
      endereco?: string | null;
      unidade?: string | null;
    }>;
  }>(`/documentos/chamados-busca?${query.toString()}`);
}

export function createDocumentoAvulso(payload: {
  tipo: string;
  titulo?: string;
  descricao?: string;
  secretariaId: string;
  checklistVersaoId: string;
  unidadeId?: string;
  chamadoId?: string;
  chamadoIds?: string[];
  fiscalizacaoId?: string;
  enderecoTexto?: string;
  latitude?: number;
  longitude?: number;
  concluir?: boolean;
  respostas?: Array<{
    itemId: string;
    conformidade?: string;
    valorBooleano?: boolean | null;
    valorTexto?: string | null;
    valorNumero?: number | null;
    comentario?: string | null;
    evidenciaDataUrls?: string[];
  }>;
}) {
  return request<DocumentoResumo>('/documentos/avulso', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function salvarDocumentoRespostas(
  id: string,
  payload: {
    respostas: Array<{
      itemId: string;
      conformidade?: string;
      valorBooleano?: boolean | null;
      valorTexto?: string | null;
      valorNumero?: number | null;
      comentario?: string | null;
      evidenciaDataUrls?: string[];
    }>;
    concluir?: boolean;
  },
) {
  return request<DocumentoResumo>(`/documentos/${id}/respostas`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function concluirDocumento(id: string) {
  return request<DocumentoResumo>(`/documentos/${id}/concluir`, { method: 'POST' });
}

export function gerarDocumentoPdfOriginal(id: string) {
  return request<DocumentoResumo>(`/documentos/${id}/gerar-pdf`, { method: 'POST' });
}

export function coletarAssinaturaDocumento(
  id: string,
  payload: {
    assinanteNome: string;
    assinanteDocumento?: string;
    assinanteEmail?: string;
    cpfNaoInformado?: boolean;
    emailNaoInformado?: boolean;
    justificativaIdentificacao?: string;
    qualificacao: string;
    qualificacaoOutro?: string;
    assinaturaDataUrl: string;
    mimeType?: string;
    timezone?: string;
    dispositivo?: string;
    sessaoId?: string;
    latitude?: number;
    longitude?: number;
    precisaoMetros?: number;
    localizacaoEm?: string;
  },
) {
  return request<DocumentoResumo>(`/documentos/${id}/assinatura`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function toggleAssinaturaPendenteDocumento(id: string) {
  return request<DocumentoResumo>(`/documentos/${id}/assinatura-pendente`, { method: 'POST' });
}

/** @deprecated use toggleAssinaturaPendenteDocumento */
export function marcarAssinaturaPendenteDocumento(id: string) {
  return toggleAssinaturaPendenteDocumento(id);
}

/** 287: cancelamento lógico (nunca DELETE). Motivo opcional. */
export function cancelarDocumento(id: string, motivo?: string) {
  return request<DocumentoResumo>(`/documentos/${id}/cancelar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(motivo?.trim() ? { motivo: motivo.trim() } : {}),
  });
}

export function cancelarDocumentoAssinado(id: string, motivo: string) {
  return request<DocumentoResumo>(`/documentos/${id}/cancelar-assinado`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ motivo }),
  });
}

export function updateDocumentoVinculos(
  id: string,
  payload: {
    unidadeId?: string | null;
    chamadoId?: string | null;
    chamadoIds?: string[];
    fiscalizacaoId?: string | null;
    enderecoTexto?: string | null;
    justificativa?: string;
  },
) {
  return request<DocumentoResumo>(`/documentos/${id}/vinculos`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function fetchDocumentoPdfBlobUrl(id: string, variante: 'original' | 'assinado') {
  const token = getStoredAuth()?.accessToken;
  const response = await fetch(`${API_BASE_URL}/documentos/${id}/pdf/${variante}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    throw new Error(
      variante === 'original'
        ? 'PDF original não disponível para este documento.'
        : 'PDF assinado não disponível para este documento.',
    );
  }
  const raw = await response.blob();
  // Garante MIME application/pdf — essencial para visualizadores móveis/PWA com blob URL.
  const blob =
    raw.type === 'application/pdf' ? raw : new Blob([raw], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

async function downloadDocumentoPdfVariante(id: string, variante: 'original' | 'assinado', codigo: string) {
  const url = await fetchDocumentoPdfBlobUrl(id, variante);
  const opened = window.open(url, '_blank', 'noopener,noreferrer');
  if (!opened) {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${codigo.replace(/[^a-zA-Z0-9-]/g, '')}-${variante}.pdf`;
    anchor.click();
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function downloadDocumentoPdfOriginal(id: string, codigo: string) {
  return downloadDocumentoPdfVariante(id, 'original', codigo);
}

export function downloadDocumentoPdfAssinado(id: string, codigo: string) {
  return downloadDocumentoPdfVariante(id, 'assinado', codigo);
}

export function getPublicDocumentoValidacao(codigo: string, verificador?: string) {
  const query = new URLSearchParams();
  if (verificador?.trim()) query.set('v', verificador.trim().toUpperCase());
  const qs = query.toString();
  return publicRequest<DocumentoValidacaoPublica>(
    `/public/documentos/validar/${encodeURIComponent(codigo.trim().toUpperCase())}${qs ? `?${qs}` : ''}`,
  );
}

export function listTarefasDoChamado(chamadoId: string) {
  return request<{ total: number; pendentes: number; items: ChamadoTarefaResumo[] }>(
    `/chamado-tarefas/por-chamado/${chamadoId}`,
  );
}

export function getChamadoTarefa(id: string) {
  const recusa = recusarIdForaDoPrisma<ChamadoTarefaDetalhe>(id);
  if (recusa) return recusa;
  return request<ChamadoTarefaDetalhe>(caminhoRegistro('/chamado-tarefas', id));
}

export function getChamadoLeituraViaTarefa(tarefaId: string, chamadoId: string) {
  const recusaTarefa = recusarIdForaDoPrisma<ChamadoTarefaChamadoLeitura>(tarefaId);
  if (recusaTarefa) return recusaTarefa;
  const recusaChamado = recusarIdForaDoPrisma<ChamadoTarefaChamadoLeitura>(chamadoId);
  if (recusaChamado) return recusaChamado;
  return request<ChamadoTarefaChamadoLeitura>(
    `/chamado-tarefas/${encodeURIComponent(tarefaId)}/chamado/${encodeURIComponent(chamadoId)}`,
  );
}

export function getOpcoesTarefa(secretariaId?: string) {
  const query = secretariaId ? `?secretariaId=${encodeURIComponent(secretariaId)}` : '';
  return request<{
    secretarias: Array<{ id: string; nome: string; sigla: string }>;
    equipes: Array<{
      id: string;
      nome: string;
      codigo: string;
      membros: Array<{ usuario: { id: string; nome: string; email: string } }>;
    }>;
  }>(`/chamado-tarefas/opcoes${query}`);
}

export function createChamadoTarefa(payload: {
  chamadoId: string;
  titulo: string;
  descricao?: string;
  prazo?: string;
  secretariaId: string;
  equipeId?: string;
  responsavelId?: string;
  prioridade?: string;
  anexos?: Array<{ dataUrl: string; nome?: string }>;
}) {
  return request<ChamadoTarefaResumo>('/chamado-tarefas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateChamadoTarefa(
  id: string,
  payload: {
    titulo?: string;
    descricao?: string;
    prazo?: string | null;
    secretariaId?: string;
    equipeId?: string | null;
    responsavelId?: string | null;
    prioridade?: string;
    status?: string;
    justificativa?: string;
    conclusaoTexto?: string;
    observacao?: string;
    anexos?: Array<{ dataUrl: string; nome?: string }>;
  },
) {
  return request<ChamadoTarefaDetalhe>(`/chamado-tarefas/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function anexarChamadoTarefa(id: string, payload: { dataUrl: string; nome?: string }) {
  return request<ChamadoTarefaDetalhe>(`/chamado-tarefas/${id}/anexos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function listTarefasExecucao(params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  const qs = query.toString();
  return request<TarefasExecucaoResponse>(`/chamado-tarefas/execucao${qs ? `?${qs}` : ''}`);
}

export function getRelatorioTarefas(params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  const qs = query.toString();
  return request<RelatorioTarefasResponse>(`/chamado-tarefas/relatorio${qs ? `?${qs}` : ''}`);
}

export function getPublicDocumentoValidacaoPorDocumento(codigoDocumento: string, verificador: string) {
  const query = new URLSearchParams({
    codigo: codigoDocumento.trim().toUpperCase(),
    v: verificador.trim().toUpperCase(),
  });
  return publicRequest<DocumentoValidacaoPublica>(
    `/public/documentos/validar-por-documento?${query.toString()}`,
  );
}

// 296 — Importar apenas camadas Webmap (somente aditivo)
export function getWebmapCamadasStatus() {
  return request<import('./types').WebmapCamadasStatus>('/admin/importacao/webmap-camadas/status');
}

/** 299 — árvore das camadas do Webmap para o mapa (usuários do CCO). */
export function getMapaCamadas() {
  return request<import('./types').MapaCamadaGrupo[]>('/mapa/camadas');
}

/**
 * 298 — GeoJSON de UMA camada ligada (versão ativa), por bbox+zoom quando pesada. Cancelável (AbortSignal).
 * 409 versao_mudou => VersaoMudouError (o mapa recarrega a lista; o cache da versão antiga não é usado).
 */
export async function getMapaCamadaGeojson(
  camadaId: string,
  opts: { bbox?: [number, number, number, number]; zoom?: number; versao?: string | number | null; signal?: AbortSignal },
): Promise<{ dados: import('./webmap-mapa').RespostaGeojson; bytes: number }> {
  const q = new URLSearchParams();
  if (opts.bbox) q.set('bbox', opts.bbox.join(','));
  if (opts.zoom !== undefined) q.set('zoom', String(opts.zoom));
  if (opts.versao !== undefined && opts.versao !== null) q.set('v', String(opts.versao));
  const token = getStoredAuth()?.accessToken;
  const response = await fetch(`${API_BASE_URL}/mapa/camadas/${encodeURIComponent(camadaId)}/geojson${q.size ? `?${q}` : ''}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: opts.signal,
  });
  if (response.status === 401) {
    handleUnauthorized();
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  if (response.status === 409) {
    const { VersaoMudouError } = await import('./webmap-mapa');
    throw new VersaoMudouError();
  }
  if (!response.ok) throw new Error(`Falha ao carregar camada (${response.status})`);
  // 04/12: tolera corpo gzip (ver resposta-json.ts).
  const texto = await lerTextoDaResposta(response);
  return { dados: JSON.parse(texto), bytes: texto.length };
}

export function getWebmapCamadasHistorico(limit = 10) {
  return request<import('./types').WebmapCamadasHistoricoItem[]>(`/admin/importacao/webmap-camadas/historico?limit=${limit}`);
}

export function simularWebmapCamadas() {
  return request<import('./types').WebmapCamadasSimulacao>('/admin/importacao/webmap-camadas/simular', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

export function aplicarWebmapCamadas(simulacaoId: string) {
  return request<import('./types').WebmapCamadasAplicacaoIniciada>('/admin/importacao/webmap-camadas/aplicar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ simulacaoId }),
  });
}

export async function downloadWebmapCamadasErrosCsv(simulacaoId?: string) {
  const token = getStoredAuth()?.accessToken;
  const query = simulacaoId ? `?simulacaoId=${encodeURIComponent(simulacaoId)}` : '';
  const response = await fetch(`${API_BASE_URL}/admin/importacao/webmap-camadas/erros.csv${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    throw new Error('Não foi possível baixar o CSV de erros.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `erros-camadas-webmap-${(simulacaoId ?? 'ultima').slice(0, 8)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}
