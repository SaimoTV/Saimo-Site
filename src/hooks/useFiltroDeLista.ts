import { useEffect, useMemo, useState } from 'react';
import { listas } from '../services/minhasListas';
import { getEnabledAddons } from '../services/addons';
import { aoMudarFiltro, separarPorLista } from '../utils/filtroDeLista';
import type { Channel } from '../types/channel';

/** Os canais da lista escolhida no Ao vivo, mais as opções do seletor. */
export function useFiltroDeLista(todos: Channel[]) {
  const [versao, setVersao] = useState(0);
  useEffect(() => aoMudarFiltro(() => setVersao((v) => v + 1)), []);
  return useMemo(() => separarPorLista(
    todos,
    listas().map((l) => ({ id: l.id, nome: l.nome })),
    getEnabledAddons().map((a) => ({ id: a.id, nome: a.manifest.name })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [todos, versao]);
}
