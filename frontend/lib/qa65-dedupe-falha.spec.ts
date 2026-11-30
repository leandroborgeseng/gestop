// QA PR 65 — dedupe do aviso de versão quando o carregar() falha ou a lista fica na versão antiga.
import '@/test-utils/jsdom-global';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MapaCamada } from '@/lib/types';

const getMapaCamadas = vi.fn();
vi.mock('@/lib/api', () => ({ getMapaCamadas: () => getMapaCamadas() }));
import { useArvoreCamadasWebmap } from './use-arvore-camadas-webmap';
import { TTL_AVISO_VERSAO_MS, VersaoMudouError, type Vista, WebmapGerenciador, requisicoesDaCamada } from './webmap-mapa';

const camada = { id: 'webmap:c1', camadaId: 'c1', nomeOriginal: 'Rede QA', geometriaTipo: 'LINE', estilo: {}, totalElementos: 69419, bbox: null, versaoAtual: 'v1', ligadaPorPadrao: false, pesada: true } as MapaCamada;
const CIDADE: Vista = { bounds: [-47.5, -20.6, -47.3, -20.45], zoom: 13 };
const CIDADE2: Vista = { bounds: [-47.52, -20.6, -47.32, -20.45], zoom: 13 };
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
const imediato = { set: (fn: () => void) => { fn(); return 1; }, clear() {} };

function montar(onVersao: () => Promise<unknown> | unknown) {
  let status: Record<string, unknown> = {};
  const ger = new WebmapGerenciador({
    desenho: { mostrar() {}, remover() {} },
    agendador: imediato,
    onStatus: (s) => { status = s; },
    onVersaoMudou: onVersao,
    buscar: (c) => (c.versaoAtual === 'v1'
      ? Promise.reject(new VersaoMudouError())
      : Promise.resolve({ dados: { versao: c.versaoAtual ?? 'v2', truncado: false, total: 0, features: [] }, bytes: 10 })),
  });
  return { ger, status: () => JSON.stringify(status) };
}

describe('QA65 · dedupe com falha', () => {
  it('G1 carregar deduplicado REJEITA: sem loop, camada em erro, versão nova ainda recarrega', async () => {
    let n = 0;
    const { ger, status } = montar(() => { n += 1; return Promise.reject(new Error('503 sintético')); });
    ger.setVista(CIDADE, true);
    ger.setCamadas([camada]);
    await flush();
    const tiles = requisicoesDaCamada(camada, CIDADE).length;
    const n1 = n;
    for (let i = 0; i < 5; i++) {
      ger.setVista(i % 2 ? CIDADE : CIDADE2);
      await flush();
    }
    expect(tiles).toBeGreaterThan(1);
    expect(n1).toBe(1);
    expect(n).toBe(1);
    expect(status()).toContain('"estado":"erro"');
    ger.tentarNovamente('c1');
    await flush();
    expect(n).toBe(2);
    ger.setCamadas([{ ...camada, versaoAtual: 'v2' }]);
    await flush();
    expect(n).toBe(2);
    expect(status()).toContain('"estado":"ok"');
  });

  it('G2 carregar deduplicado RESOLVE mas a lista volta com a mesma versão: pans não pedem de novo e a camada fica em erro', async () => {
    let n = 0;
    const { ger, status } = montar(() => { n += 1; return Promise.resolve(); });
    ger.setVista(CIDADE, true);
    ger.setCamadas([camada]);
    await flush();
    ger.setCamadas([{ ...camada }]);
    await flush();
    for (let i = 0; i < 5; i++) {
      ger.setVista(i % 2 ? CIDADE : CIDADE2);
      await flush();
    }
    expect(n).toBe(1);
    expect(status()).toContain('"estado":"erro"');
    expect(status()).not.toContain('"estado":"carregando"');
  });

  it('G3 onVersaoMudou lança síncrono: sem loop e a camada fica em erro', async () => {
    let n = 0;
    const { ger, status } = montar(() => { n += 1; throw new Error('sync'); });
    ger.setVista(CIDADE, true);
    ger.setCamadas([camada]);
    await flush();
    for (let i = 0; i < 3; i++) {
      ger.setVista(i % 2 ? CIDADE : CIDADE2);
      await flush();
    }
    expect(n).toBe(1);
    expect(status()).toContain('"estado":"erro"');
  });

  it('B2 a assinatura avisada volta a disparar o reload depois de 60s (relógio falso)', async () => {
    let agora = 1_000_000;
    let n = 0;
    const ger = new WebmapGerenciador({
      desenho: { mostrar() {}, remover() {} },
      agendador: imediato,
      agora: () => agora,
      onVersaoMudou: () => { n += 1; return Promise.resolve(); },
      buscar: () => Promise.reject(new VersaoMudouError()),
    });
    ger.setVista(CIDADE, true);
    ger.setCamadas([camada]);
    await flush();
    expect(n).toBe(1);
    agora += TTL_AVISO_VERSAO_MS - 1_000;
    ger.setVista(CIDADE2);
    await flush();
    expect(n).toBe(1);
    agora += 1_000;
    ger.setVista(CIDADE);
    await flush();
    expect(n).toBe(2);
  });

  it('H1/H2 hook: chamadas sobrepostas = 1 GET; após falha, garantir não repete e Tentar novamente recupera', async () => {
    let falhar = true;
    let soltar: (v?: unknown) => void = () => {};
    getMapaCamadas.mockImplementation(() => new Promise((res, rej) => {
      soltar = () => (falhar
        ? rej(Object.assign(new Error('x'), { status: 503 }))
        : res([{ id: 'g', titulo: 'G', camadas: [] }]));
    }));
    const { result } = renderHook(() => useArvoreCamadasWebmap());
    let p1: unknown;
    let p2: unknown;
    let p3: unknown;
    act(() => {
      p1 = result.current.carregar();
      p2 = result.current.carregar();
      p3 = result.current.carregar();
    });
    const sobrepostas = getMapaCamadas.mock.calls.length;
    await act(async () => { soltar(); await flush(); });
    expect(sobrepostas).toBe(1);
    expect(p1).toBe(p2);
    expect(p2).toBe(p3);
    expect(result.current.erro).toBe(true);
    const antes = getMapaCamadas.mock.calls.length;
    act(() => { result.current.garantir(); });
    expect(getMapaCamadas.mock.calls.length - antes).toBe(0);
    falhar = false;
    act(() => { result.current.carregar(); });
    await act(async () => { soltar(); await flush(); });
    await waitFor(() => expect(result.current.arvore).toHaveLength(1));
    expect(getMapaCamadas.mock.calls.length - antes).toBe(1);
    expect(result.current.erro).toBe(false);
  });
});
