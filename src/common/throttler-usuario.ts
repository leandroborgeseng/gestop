import { ExecutionContext, type Type } from '@nestjs/common';
import { PERMISSOES_MATRIZ } from '../auth/matriz/permissoes-matriz';
import { chaveRotaPorHandler } from '../auth/matriz/rotas-descoberta';
import { authorizationDoPedido, subDoAuthorization, trackerThrottlerMapaCamadas } from './throttler-tracker-mapa';

/**
 * Rota que exige sessão e chegou sem JWT válido (assinatura e validade).
 * O ThrottlerGuard não conta esses pedidos: a resposta é 401, e o teto
 * anônimo é o LimiteAnonimoGuard. Token forjado ou expirado cai aqui.
 */
export function pularCotaDeAnonimo(context: ExecutionContext): boolean {
  if (context.getType() !== 'http') return false;
  const chave = chaveRotaPorHandler(context.getClass() as Type<unknown>, context.getHandler() as (...args: unknown[]) => unknown);
  const entrada = chave ? PERMISSOES_MATRIZ[chave] : undefined;
  if (!entrada || entrada.tipo === 'publico') return false;
  const req = context.switchToHttp().getRequest<Record<string, unknown>>();
  return !subDoAuthorization(authorizationDoPedido(req));
}

/**
 * Cota do ThrottlerGuard. Roda antes da matriz: o JWT é só verifyJwt
 * (sem consulta de sessão). Com sub verificado a chave é `sub:<uuid>`,
 * igual ao tracker do mapa; sem token válido a rota privada não entra
 * nesta cota.
 */
export function opcoesThrottlerPadrao(limit: number) {
  return {
    name: 'default' as const,
    ttl: 60_000,
    limit,
    getTracker: trackerThrottlerMapaCamadas,
    skipIf: pularCotaDeAnonimo,
  };
}
