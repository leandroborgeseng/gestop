import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable, type Type } from '@nestjs/common';
import { PERMISSOES_MATRIZ } from '../auth/matriz/permissoes-matriz';
import { chaveRotaPorHandler } from '../auth/matriz/rotas-descoberta';
import { authorizationDoPedido, ipDoPedido, subDoAuthorization } from './throttler-tracker-mapa';

/**
 * Teto de pedidos sem sessão válida em rota não pública, por IP, janela fixa de 60s.
 *
 * A cota de usuário (120/min por sub verificado) roda em seguida, ainda antes
 * da consulta de sessão. Sem este balde, um flood anônimo receberia 401
 * ilimitado. 600 é cinco vezes
 * o teto do usuário: uma rede compartilhada com sessão vencida ainda entra de
 * novo, e o balde não é o mesmo da cota autenticada nem o das rotas públicas
 * (login, health e as demais marcadas como público na matriz), que seguem o
 * @Throttle da própria rota.
 *
 * A chave é o IP que o Express já expõe (req.ips / req.ip), a mesma do tracker
 * do mapa. O header X-Forwarded-For não é lido aqui: sem trust proxy ele não
 * abre um balde novo por valor forjado. Token forjado, expirado ou com sub
 * que não é uuid cai neste balde (verifyJwt + resolveJwtSecret), nunca em
 * `sub:<uuid>`.
 */
export const LIMITE_ANONIMO_POR_MINUTO = 600;
const JANELA_MS = 60_000;

type Balde = { inicio: number; total: number };

@Injectable()
export class LimiteAnonimoGuard implements CanActivate {
  private limite = LIMITE_ANONIMO_POR_MINUTO;
  private baldes = new Map<string, Balde>();

  /** Teto vigente. O teste de flood encurta a janela sem mexer na constante de produção. */
  limiteAtual() {
    return this.limite;
  }

  usarLimite(limite: number) {
    this.limite = limite;
    this.baldes.clear();
    return this;
  }

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const chave = chaveRotaPorHandler(context.getClass() as Type<unknown>, context.getHandler() as (...args: unknown[]) => unknown);
    const entrada = chave ? PERMISSOES_MATRIZ[chave] : undefined;
    // Pública: o ThrottlerGuard aplica o teto de hoje. Sem entrada na matriz: 403, fora deste balde.
    if (!entrada || entrada.tipo === 'publico') return true;

    const req = context.switchToHttp().getRequest<Record<string, unknown>>();
    // JWT válido (assinatura e validade): a cota é a do usuário, mais adiante.
    if (subDoAuthorization(authorizationDoPedido(req))) return true;

    if (this.estourou(ipDoPedido(req))) {
      throw new HttpException(
        'Muitas tentativas sem sessão a partir deste endereço. Aguarde um minuto e entre de novo.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }

  private estourou(ip: string) {
    const agora = Date.now();
    if (this.baldes.size > 1024) {
      for (const [chave, balde] of this.baldes) {
        if (agora - balde.inicio >= JANELA_MS) this.baldes.delete(chave);
      }
    }
    const balde = this.baldes.get(ip);
    if (!balde || agora - balde.inicio >= JANELA_MS) {
      this.baldes.set(ip, { inicio: agora, total: 1 });
      return false;
    }
    balde.total += 1;
    return balde.total > this.limite;
  }
}
