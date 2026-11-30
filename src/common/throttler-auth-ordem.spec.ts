/**
 * Cota por JWT verificado antes da sessão, e 401 para anônimo.
 * O módulo HTTP usa as classes APP_GUARD na ordem do AppModule e as opções
 * de opcoesThrottlerPadrao. Sem token, N+5 pedidos são 401. Se o skip do
 * anônimo sair, aparece 429. Se o Throttler voltar para depois da matriz,
 * o 403 deixa de ser limitado e a sessão passa de N.
 */
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule, LIMITE_REQUISICOES_POR_MINUTO } from '../app.module';
import { AuthGuard } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { PermissionsGuard } from '../auth/permissions.guard';
import { signJwt } from '../auth/jwt';
import { RootController } from '../health.controller';
import { WebmapCamadasAdminController, WebmapCamadasMapaController } from '../webmap-camadas/webmap-camadas.controller';
import { WebmapCamadasService } from '../webmap-camadas/webmap-camadas.service';
import { LIMITE_ANONIMO_POR_MINUTO, LimiteAnonimoGuard } from './limite-anonimo.guard';
import { definirSecretJwtDoTracker } from './throttler-tracker-mapa';
import { opcoesThrottlerPadrao } from './throttler-usuario';

const SECRET = 'qa-b2-segredo-sintetico-de-teste-com-32+chars';
/** Teto do ThrottlerGuard neste processo. Menor que o balde anônimo de produção. */
const LIMITE = 5;

const sessao = {
  perfis: ['QA'],
  permissoes: ['dashboard.visualizar'],
  secretariaId: null,
  perfilAtivoId: null,
  perfilNatureza: 'INTERNO' as const,
  acessoTodasSecretarias: true,
  secretariasIds: [] as string[],
  administradorSistema: false,
};
const sessoes = { n: 0 };

function guardsDoAppModule() {
  const providers = (Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AppModule) ?? []) as Array<{
    provide?: unknown;
    useClass?: new (...args: never[]) => unknown;
  }>;
  return providers.filter((p) => p.provide === APP_GUARD && p.useClass).map((p) => p.useClass!);
}

const guardsGlobais = guardsDoAppModule();

class ModuloOrdem {}
Module({
  imports: [ThrottlerModule.forRoot([opcoesThrottlerPadrao(LIMITE)])],
  controllers: [WebmapCamadasMapaController, WebmapCamadasAdminController, RootController],
  providers: [
    { provide: ConfigService, useValue: new ConfigService({ JWT_SECRET: SECRET }) },
    { provide: AuthService, useValue: { resolveActiveSession: async () => { sessoes.n += 1; return sessao; } } },
    { provide: WebmapCamadasService, useValue: { arvore: async () => [], statusPublico: async () => ({}), geojson: async () => ({}), status: async () => ({}) } },
    AuthGuard,
    PermissionsGuard,
    // A mesma instância do APP_GUARD, para o teste encurtar o teto anônimo sem criar outro balde.
    LimiteAnonimoGuard,
    ...guardsGlobais.map((useClass) =>
      useClass === LimiteAnonimoGuard ? { provide: APP_GUARD, useExisting: LimiteAnonimoGuard } : { provide: APP_GUARD, useClass },
    ),
  ],
})(ModuloOrdem);

function bearer(sub: string, expiraEm?: number) {
  return `Bearer ${signJwt({ sub, email: 'qa@aion.local', nome: 'QA', perfis: ['QA'], permissoes: [] }, SECRET, expiraEm)}`;
}

function bearerForjado() {
  const payload = Buffer.from(JSON.stringify({ sub: randomUUID(), exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  return `Bearer x.${payload}.assinatura-falsa`;
}

describe('B2 · throttler depois da auth', () => {
  let base: string;
  let fechar: () => Promise<void>;
  let anonimo: LimiteAnonimoGuard;

  const get = async (ip: string, caminho: string, auth?: string) =>
    (
      await fetch(`${base}${caminho}`, {
        headers: { 'x-forwarded-for': ip, ...(auth ? { authorization: auth } : {}) },
      })
    ).status;

  const serie = async (n: number, f: () => Promise<number>) => {
    const s: number[] = [];
    for (let i = 0; i < n; i++) s.push(await f());
    return s;
  };

  beforeAll(async () => {
    const app = await NestFactory.create(ModuloOrdem, { logger: false, abortOnError: false });
    app.getHttpAdapter().getInstance().set('trust proxy', true);
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
    fechar = () => app.close();
    anonimo = app.get(LimiteAnonimoGuard);
  });

  afterAll(async () => {
    definirSecretJwtDoTracker(null);
    await fechar?.();
  });

  it('produção: 120/min no usuário e balde anônimo mais folgado, registrado no AppModule', () => {
    expect(LIMITE_REQUISICOES_POR_MINUTO).toBe(120);
    expect(LIMITE_ANONIMO_POR_MINUTO).toBe(600);
    expect(LIMITE_ANONIMO_POR_MINUTO).toBeGreaterThan(LIMITE_REQUISICOES_POR_MINUTO + 5);
    expect(anonimo.limiteAtual()).toBe(LIMITE_ANONIMO_POR_MINUTO);
    const ordem = guardsDoAppModule().map((g) => g.name);
    expect(ordem.indexOf('LimiteAnonimoGuard')).toBeLessThan(ordem.indexOf('ThrottlerGuard'));
    expect(ordem.indexOf('ThrottlerGuard')).toBeLessThan(ordem.indexOf('MatrizPermissoesGuard'));
  });

  it('N+5 sem token em /mapa/camadas são todos 401 (reverter a ordem faz aparecer 429)', async () => {
    const ip = '10.2.0.1';
    const statuses = await serie(LIMITE + 5, () => get(ip, '/mapa/camadas'));
    expect(statuses).toEqual(Array(LIMITE + 5).fill(401));
  });

  it('usuário autenticado continua no teto, com cota por sub e não por IP', async () => {
    const ip = '10.2.0.2';
    const a = randomUUID();
    const b = randomUUID();
    const doA = await serie(LIMITE + 1, () => get(ip, '/mapa/camadas', bearer(a)));
    expect(doA.slice(0, LIMITE)).toEqual(Array(LIMITE).fill(200));
    expect(doA[LIMITE]).toBe(429);
    expect(await serie(3, () => get(ip, '/mapa/camadas', bearer(b)))).toEqual([200, 200, 200]);
    expect(await get('10.2.0.22', '/mapa/camadas', bearer(a))).toBe(429);
  });

  it('token forjado ou expirado não abre balde por sub: divide o teto anônimo do IP e responde 401', async () => {
    anonimo.usarLimite(3);
    try {
      const ipForjado = '10.2.0.4';
      const forjados = await serie(5, () => get(ipForjado, '/mapa/camadas', bearerForjado()));
      expect(forjados.slice(0, 3)).toEqual([401, 401, 401]);
      expect(forjados.slice(3)).toEqual([429, 429]);
      expect(await get(ipForjado, '/mapa/camadas', bearer(randomUUID()))).toBe(200);

      const ipExpirado = '10.2.0.6';
      const expirados = await serie(4, () => get(ipExpirado, '/mapa/camadas', bearer(randomUUID(), -60)));
      expect(expirados).toEqual([401, 401, 401, 429]);
      expect(await get(ipExpirado, '/mapa/camadas', bearer('nao-uuid'))).toBe(429);
    } finally {
      anonimo.usarLimite(LIMITE_ANONIMO_POR_MINUTO);
    }
  });

  it('cota estourada não consulta a sessão de novo (S8)', async () => {
    const antes = sessoes.n;
    const user = randomUUID();
    const statuses = await serie(LIMITE + 7, () => get('10.2.1.8', '/mapa/camadas', bearer(user)));
    expect(statuses.slice(0, LIMITE)).toEqual(Array(LIMITE).fill(200));
    expect(statuses.slice(LIMITE)).toEqual(Array(7).fill(429));
    expect(sessoes.n - antes).toBe(LIMITE);
  });

  it('usuário sem permissão recebe 429 depois de N e a sessão não passa de N (S9)', async () => {
    const ip = '10.2.1.9';
    const antes = sessoes.n;
    const user = randomUUID();
    const statuses = await serie(LIMITE + 7, () => get(ip, '/admin/importacao/webmap-camadas/status', bearer(user)));
    expect(statuses.slice(0, LIMITE)).toEqual(Array(LIMITE).fill(403));
    expect(statuses.slice(LIMITE)).toEqual(Array(7).fill(429));
    expect(sessoes.n - antes).toBe(LIMITE);
    const antesOutro = sessoes.n;
    const outro = await serie(2, () => get(ip, '/admin/importacao/webmap-camadas/status', bearer(randomUUID())));
    expect(outro).toEqual([403, 403]);
    expect(sessoes.n - antesOutro).toBe(2);
  });

  it('rota pública segue o throttler da rota e não gasta o balde anônimo', async () => {
    anonimo.usarLimite(2);
    try {
      const ip = '10.2.0.9';
      const raiz = await serie(LIMITE + 1, () => get(ip, '/'));
      expect(raiz.slice(0, LIMITE)).toEqual(Array(LIMITE).fill(200));
      expect(raiz[LIMITE]).toBe(429);
      expect(await get(ip, '/mapa/camadas')).toBe(401);
    } finally {
      anonimo.usarLimite(LIMITE_ANONIMO_POR_MINUTO);
    }
  });
});
