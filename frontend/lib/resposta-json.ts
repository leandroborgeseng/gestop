/**
 * 04/12 — leitura tolerante de JSON da API.
 *
 * Em produção o navegador recebia a lista de camadas do Webmap como gzip sem descomprimir (gzip duplo no
 * proxy do Next, ver backend-proxy.ts) e `response.json()` falhava com
 * "Unexpected token '\u001f', ... is not valid JSON". O proxy foi corrigido; esta leitura é a defesa no
 * cliente: se o corpo ainda vier gzip (1f 8b), descomprime antes do JSON.parse. Corpo normal segue igual.
 */

const GZIP_MAGIA_0 = 0x1f;
const GZIP_MAGIA_1 = 0x8b;
/** Proteção contra corpo patológico (gzip dentro de gzip...). */
const MAX_CAMADAS_GZIP = 3;

export function ehGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === GZIP_MAGIA_0 && bytes[1] === GZIP_MAGIA_1;
}

async function descomprimirGzip(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  // DecompressionStream: navegadores atuais (Chrome 80+, Firefox 113+, Safari 16.4+) e Node 18+.
  const fluxo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

/** Texto do corpo, descomprimindo gzip quando o corpo começa com 1f 8b. */
export async function lerTextoDaResposta(response: Response): Promise<string> {
  let bytes = new Uint8Array(await response.arrayBuffer());
  for (let i = 0; i < MAX_CAMADAS_GZIP && ehGzip(bytes); i++) {
    bytes = await descomprimirGzip(bytes);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/** JSON do corpo, tolerando corpo gzip. Lança SyntaxError como `response.json()` se não for JSON. */
export async function lerJsonDaResposta<T = unknown>(response: Response): Promise<T> {
  const texto = await lerTextoDaResposta(response);
  return JSON.parse(texto) as T;
}
