import { afterEach, describe, expect, it, vi } from 'vitest';
import { gzipSync } from 'node:zlib';
import { ehGzip, lerJsonDaResposta, lerTextoDaResposta } from './resposta-json';
import { getMapaCamadaGeojson, getMapaCamadas } from './api';

const arvore = [
  { id: 'g1', titulo: 'Drenagem', camadas: [{ id: 'webmap:c1', camadaId: 'c1', nomeOriginal: 'Bocas de lobo', totalElementos: 12 }] },
];
const json = JSON.stringify(arvore);
const gz = (s: string | Buffer) => gzipSync(typeof s === 'string' ? Buffer.from(s) : s);

afterEach(() => vi.unstubAllGlobals());

describe('lerJsonDaResposta tolera corpo gzip', () => {
  it('JSON normal', async () => {
    await expect(lerJsonDaResposta(new Response(json))).resolves.toEqual(arvore);
  });

  it('corpo gzip sem Content-Encoding (caso de produção)', async () => {
    const corpo = gz(json);
    expect(ehGzip(new Uint8Array(corpo))).toBe(true);
    await expect(lerJsonDaResposta(new Response(new Uint8Array(corpo)))).resolves.toEqual(arvore);
  });

  it('gzip duplo', async () => {
    await expect(lerJsonDaResposta(new Response(new Uint8Array(gz(gz(json)))))).resolves.toEqual(arvore);
  });

  it('corpo vazio e corpo inválido continuam lançando SyntaxError', async () => {
    await expect(lerJsonDaResposta(new Response(''))).rejects.toBeInstanceOf(SyntaxError);
    await expect(lerTextoDaResposta(new Response('não é json'))).resolves.toBe('não é json');
  });
});

describe('getMapaCamadas / GeoJSON com corpo gzip', () => {
  it('getMapaCamadas devolve a árvore quando o corpo vem gzip', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(gz(json)), { status: 200, headers: { 'content-type': 'application/json' } })));
    await expect(getMapaCamadas()).resolves.toEqual(arvore);
  });

  it('getMapaCamadaGeojson devolve o GeoJSON quando o corpo vem gzip', async () => {
    const geo = JSON.stringify({ type: 'FeatureCollection', versao: 'v1', truncado: false, total: 0, features: [] });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(gz(geo)), { status: 200, headers: { 'content-type': 'application/json' } })));
    const r = await getMapaCamadaGeojson('c1', {});
    expect(r.dados.versao).toBe('v1');
    expect(r.bytes).toBe(geo.length);
  });

  it('erro 500 com corpo gzip ainda mostra a mensagem do backend', async () => {
    const erro = JSON.stringify({ statusCode: 500, message: 'Falha ao ler camadas' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(gz(erro)), { status: 500 })));
    await expect(getMapaCamadas()).rejects.toThrow('Falha ao ler camadas');
  });
});
