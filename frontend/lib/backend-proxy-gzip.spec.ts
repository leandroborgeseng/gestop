import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { gunzipSync, gzipSync } from 'node:zlib';
import { proxyToBackend } from './backend-proxy';

/**
 * 04/12 — regressão do gzip duplo em /mapa/camadas.
 * O proxy do Next NÃO pode comprimir o corpo nem devolver Content-Encoding: o Next descarta esse cabeçalho
 * de Route Handlers e o `compression` do Next comprime a resposta depois (uma vez, com o cabeçalho certo).
 */
const lista = JSON.stringify(
  Array.from({ length: 32 }, (_, g) => ({
    id: `g${g}`,
    titulo: `Grupo ${g}`,
    camadas: Array.from({ length: 18 }, (_, c) => ({ id: `webmap:c${g}-${c}`, nomeOriginal: `Camada ${g}-${c}`, totalElementos: c })),
  })),
);

function pedido(path: string, acceptEncoding = 'gzip, deflate, br') {
  return new NextRequest(`http://front.local/api-gestop/${path}`, { headers: { 'accept-encoding': acceptEncoding } });
}

afterEach(() => vi.unstubAllGlobals());

describe('proxy do Next não comprime /mapa/camadas por conta própria', () => {
  it.each([
    ['mapa/camadas'],
    ['mapa/camadas/abc/geojson'],
    ['mapa/camadas/status'],
  ])('%s 200 grande com Accept-Encoding gzip: corpo em texto puro, sem Content-Encoding', async (path) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(lista, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } })));
    const res = await proxyToBackend(pedido(path), path.split('/'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBeNull();
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([bytes[0], bytes[1]]).not.toEqual([0x1f, 0x8b]);
    expect(new TextDecoder().decode(bytes)).toBe(lista);
  });

  it('não repassa Content-Encoding do backend (o fetch já descomprimiu o corpo)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(lista, { status: 200, headers: { 'content-type': 'application/json' } })),
    );
    const res = await proxyToBackend(pedido('mapa/camadas'), ['mapa', 'camadas']);
    expect(res.headers.get('content-encoding')).toBeNull();
  });

  it('o módulo do proxy não tem mais a compressão manual da 298', async () => {
    const mod = (await import('./backend-proxy')) as Record<string, unknown>;
    expect(mod.deveComprimirCamadas).toBeUndefined();
  });

  it('sanidade: gzip duplo com um Content-Encoding deixa gzip após uma descompressão (o erro visto em produção)', () => {
    const duplo = gzipSync(gzipSync(lista));
    const uma = gunzipSync(duplo);
    expect([uma[0], uma[1]]).toEqual([0x1f, 0x8b]);
    expect(() => JSON.parse(uma.toString('utf8'))).toThrow(/is not valid JSON/);
  });
});
