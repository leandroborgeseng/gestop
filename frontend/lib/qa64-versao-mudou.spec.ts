// QA PR 64 / B3 — uma mudança de versão pede a lista uma vez, não uma vez por tile.
import { describe, expect, it } from 'vitest';
import type { MapaCamada } from '@/lib/types';
import { VersaoMudouError, type Vista, WebmapGerenciador, requisicoesDaCamada } from './webmap-mapa';

const camada: MapaCamada = {
  id: 'webmap:c1',
  camadaId: 'c1',
  nomeOriginal: 'Rede QA',
  geometriaTipo: 'LINE',
  estilo: {},
  totalElementos: 69419,
  bbox: null,
  versaoAtual: 'v1',
  ligadaPorPadrao: false,
  pesada: true,
} as MapaCamada;
const CIDADE: Vista = { bounds: [-47.5, -20.6, -47.3, -20.45], zoom: 13 };
const CIDADE2: Vista = { bounds: [-47.52, -20.6, -47.32, -20.45], zoom: 13 };
const flush = () => new Promise((r) => setTimeout(r, 0));
const imediato = { set: (fn: () => void) => { fn(); return 1; }, clear() {} };

describe('QA64 · VersaoMudou', () => {
  it('uma mudança de versão chama onVersaoMudou uma vez, mesmo com vários tiles e pans', async () => {
    let n = 0;
    let buscas = 0;
    const ger = new WebmapGerenciador({
      desenho: { mostrar() {}, remover() {} },
      agendador: imediato,
      onVersaoMudou: () => { n += 1; },
      buscar: () => {
        buscas += 1;
        return Promise.reject(new VersaoMudouError());
      },
    });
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
    expect(buscas).toBeGreaterThan(tiles);
    // Sem o dedupe, n1 volta a ser o número de tiles e cada pan soma mais chamadas.
    expect(n1).toBe(1);
    expect(n).toBe(1);
  });

  it('pan durante a carga em voo não repete; versão nova avisa de novo, e só uma vez', async () => {
    let n = 0;
    let soltar: () => void = () => {};
    const pendente = () => new Promise<void>((r) => { soltar = r; });
    let emVoo = pendente();
    const ger = new WebmapGerenciador({
      desenho: { mostrar() {}, remover() {} },
      agendador: imediato,
      onVersaoMudou: () => {
        n += 1;
        return emVoo;
      },
      buscar: () => Promise.reject(new VersaoMudouError()),
    });
    ger.setVista(CIDADE, true);
    ger.setCamadas([camada]);
    await flush();
    expect(n).toBe(1);
    ger.setVista(CIDADE2);
    await flush();
    expect(n).toBe(1);

    emVoo = pendente();
    ger.setCamadas([{ ...camada, versaoAtual: 'v2' }]);
    await flush();
    expect(n).toBe(2);
    ger.setVista(CIDADE);
    await flush();
    expect(n).toBe(2);

    soltar();
    await flush();
    ger.setVista(CIDADE2);
    await flush();
    expect(n).toBe(2);
  });

  it('com a árvore já na versão nova, pan não chama onVersaoMudou', async () => {
    let n = 0;
    const ger = new WebmapGerenciador({
      desenho: { mostrar() {}, remover() {} },
      agendador: imediato,
      onVersaoMudou: () => { n += 1; },
      buscar: (_c, _r, _signal) => {
        if (_c.versaoAtual === 'v1') return Promise.reject(new VersaoMudouError());
        return Promise.resolve({
          dados: { versao: _c.versaoAtual, truncado: false, total: 0, features: [] },
          bytes: 10,
        });
      },
    });
    ger.setVista(CIDADE, true);
    ger.setCamadas([camada]);
    await flush();
    expect(n).toBe(1);
    ger.setCamadas([{ ...camada, versaoAtual: 'v2' }]);
    await flush();
    for (let i = 0; i < 3; i++) {
      ger.setVista(i % 2 ? CIDADE : CIDADE2);
      await flush();
    }
    expect(n).toBe(1);
  });
});
