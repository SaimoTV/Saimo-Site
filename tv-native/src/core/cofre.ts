/** Listas cifradas na Samsung e na LG: o `fetch` de `Api.ts` passa por aqui. */
import { CHAVES_LISTAS } from './chavesListas';
import { chaveDoApp, criarCofre } from './cofreCifra';
import { Platform } from './Platform';

const lerCifrado = criarCofre(() => {
  const app = Platform.isTizen ? CHAVES_LISTAS.tizen : CHAVES_LISTAS.webos;
  return { id: app.id, chave: chaveDoApp(app) };
});

/** Pedido de fora das listas, ou de endereço sem `c/k`, segue pelo `fetch` comum. */
export async function fetchDasListas(url: string, bases: string[], init?: RequestInit): Promise<any> {
  return (await lerCifrado(url, bases)) || window.fetch(url, init);
}
