/**
 * Última fonte assistida em cada canal (chave por perfil): voltar ao canal abre
 * nela. Guarda o endereço, não o número — as fontes mudam de ordem e saem da lista.
 */
const CHAVE = 'saimo-fonte-canal';

function mapa(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) || '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function fonteDoCanal(canal: string): string | undefined {
  return mapa()[canal];
}

export function guardarFonteDoCanal(canal: string, fonte: string): void {
  const m = mapa();
  if (!canal || !fonte || m[canal] === fonte) return;
  m[canal] = fonte;
  try { localStorage.setItem(CHAVE, JSON.stringify(m)); } catch { /* cheio ou bloqueado */ }
}
