import { useEffect, useMemo, useState } from 'react';
import {
  cachedChannels, cachedRestritos, fetchChannels, fetchRestritos,
} from '../services/catalogService';
import {
  atualizar as atualizarFontesDesativadas, VALIDADE_MS as FONTES_MS,
} from '../services/fontesDesativadas';
import { fetchRealEPG, registerChannels } from '../services/epgService';
import { aoMudar, locais } from '../services/canaisPersonalizados';
import { useListas } from '../services/listas';
import { aoMudar as aoMudarMinhasListas, atualizarVencidas, canaisDasListas, chaveDoNome } from '../services/minhasListas';
import { useAdultMode } from '../contexts/adultoContexto';
import type { Channel } from '../types/channel';
import { aoMudarAddons, getEnabledAddons } from '../services/addons';
import { canaisDosAddons } from '../utils/addonCanais';
import { aoMudarPersonalizado, canaisDeListaEditada, listasEditadas } from '../utils/personalizado';
import { aoMudarRegionais, aplicarRegionais, assinaturaRegionais, lembrarTodos } from '../utils/canaisRegionais';

const VAZIO: Channel[] = [];

/**
 * A grade de canais para as telas: a guardada na hora, a publicada por trás,
 * os canais personalizados importados e o guia de programação já registrado.
 *
 * Sem endereço de canais a lista é vazia e nada é pedido à rede; trocar o
 * endereço em Ajustes refaz tudo daqui.
 */
export function useCanais(): Channel[] {
  const { isAdultUnlocked } = useAdultMode();
  const { canais: link } = useListas();
  const [remotos, setRemotos] = useState<{ link: string; lista: Channel[] | null }>(
    () => ({ link, lista: cachedChannels() }),
  );
  const [restritos, setRestritos] = useState<{ link: string; lista: Channel[] }>(
    () => ({ link, lista: isAdultUnlocked ? cachedRestritos() : VAZIO }),
  );
  const [personalizados, setPersonalizados] = useState<Channel[]>(locais);
  // Minhas listas (.m3u do usuário): lidas do aparelho; restritos só depois do desbloqueio.
  const [minhas, setMinhas] = useState<Channel[]>(VAZIO);
  /** Canais dos addons de TV (catálogos que não são filme nem série), como o Fenix TV. */
  const [doAddon, setDoAddon] = useState<Channel[]>(VAZIO);

  // O que está em estado só vale para o endereço com que foi lido.
  const doLink = remotos.link === link ? remotos.lista : null;
  const restritosDoLink = restritos.link === link ? restritos.lista : VAZIO;

  useEffect(() => {
    if (!link) return;
    let vivo = true;
    // O que veio da visita anterior já está na tela e fica nela; a lista
    // publicada é rebuscada sempre, por trás, e só troca a tela se chegar.
    // A lista de servidores desligados vem antes do catálogo: chegando depois,
    // a tela mostraria por um instante canais que já não abrem.
    const cache = cachedChannels();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mostra o cache antes da rede
    if (cache) setRemotos({ link, lista: cache });
    const recarregar = () => {
      atualizarFontesDesativadas()
        .catch(() => false)
        .then(() => fetchChannels())
        .then((lista) => { if (vivo && lista) setRemotos({ link, lista }); })
        .catch((err) => console.error('Erro ao carregar catálogo remoto:', err));
    };
    recarregar();
    const aoFocar = () => { if (document.visibilityState === 'visible') recarregar(); };
    window.addEventListener('focus', recarregar);
    document.addEventListener('visibilitychange', aoFocar);
    // Um servidor desligado no painel ou catálogo novo aparece em minutos, sem
    // recarregar a página.
    const relogio = window.setInterval(() => {
      recarregar();
    }, FONTES_MS);
    return () => {
      vivo = false;
      window.clearInterval(relogio);
      window.removeEventListener('focus', recarregar);
      document.removeEventListener('visibilitychange', aoFocar);
    };
  }, [link]);

  // `restritos.txt` só é pedido depois do código do controle parental.
  useEffect(() => {
    if (!link || !isAdultUnlocked) return;
    let vivo = true;
    const cache = cachedRestritos();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mostra o cache antes da rede
    if (cache.length) setRestritos({ link, lista: cache });
    void fetchRestritos().then((lista) => { if (vivo && lista) setRestritos({ link, lista }); });
    return () => { vivo = false; };
  }, [link, isAdultUnlocked]);

  useEffect(() => aoMudar(() => setPersonalizados(locais())), []);

  const categoriasSaimo = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const c of doLink ?? VAZIO) {
      if (c.category && c.category !== 'Outros') {
        mapa.set(chaveDoNome(c.name), c.category);
      }
    }
    return mapa;
  }, [doLink]);

  useEffect(() => {
    let vivo = true;
    const ler = () => {
      void canaisDasListas(isAdultUnlocked, categoriasSaimo).then((l) => {
        if (vivo) setMinhas(l.length ? l : VAZIO);
      });
    };
    ler();
    const sair = aoMudarMinhasListas(ler);
    void atualizarVencidas();
    return () => { vivo = false; sair(); };
  }, [isAdultUnlocked, categoriasSaimo]);

  useEffect(() => {
    let vivo = true;
    const ler = () => {
      void canaisDosAddons(getEnabledAddons()).then((l) => {
        if (!vivo) return;
        setDoAddon(l.length ? l.map((c) => ({
          id: c.id,
          name: c.nome,
          url: c.url,
          logo: c.logo || undefined,
          category: c.grupo,
          sources: [{ url: c.url, name: c.detalhe || undefined }],
        })) : VAZIO);
      });
    };
    ler();
    const sair = aoMudarAddons(ler);
    return () => { vivo = false; sair(); };
  }, []);

  // Listas editadas no site (e vindas da conta): a seção de cada canal é o group-title.
  const [editadas, setEditadas] = useState(() => listasEditadas());
  useEffect(() => aoMudarPersonalizado(() => setEditadas(listasEditadas())), []);
  const doEditor = useMemo((): Channel[] => {
    const porNome = new Map<string, Channel>();
    for (const l of editadas) {
      for (const c of canaisDeListaEditada(l.texto)) {
        const antes = porNome.get(c.nome.toLowerCase());
        if (antes) { antes.sources = [...(antes.sources ?? []), { url: c.url }]; continue; }
        porNome.set(c.nome.toLowerCase(), {
          id: `ed-${l.id}-${porNome.size}`, name: c.nome, url: c.url, logo: c.logo,
          category: c.grupo || 'Minhas listas', sources: [{ url: c.url }],
        });
      }
    }
    return [...porNome.values()];
  }, [editadas]);

  // Ajuste dos canais regionais (agrupar, escolher, todos): refaz a lista na hora.
  const [regionais, setRegionais] = useState(assinaturaRegionais);
  useEffect(() => aoMudarRegionais(() => setRegionais(assinaturaRegionais())), []);

  const canais = useMemo(() => {
    const todos = montar();
    lembrarTodos(todos);
    return aplicarRegionais(todos, (rede, membros) => {
      const fontes = membros.flatMap(({ canal, praca }) =>
        (canal.sources?.length ? canal.sources : [{ url: canal.url }]).map((f, i, todas) => ({
          ...f,
          name: `${praca || 'Nacional'}${todas.length > 1 ? ` · ${i + 1}` : ''}`,
        })));
      const logo = membros.find((m) => m.canal.logo)?.canal.logo;
      const category = membros.find((m) => m.canal.category)?.canal.category;
      return { ...membros[0].canal, name: rede, url: fontes[0].url, sources: fontes, logo, category };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `montar` lê só o que está na lista abaixo
  }, [doLink, restritosDoLink, isAdultUnlocked, personalizados, minhas, doAddon, doEditor, regionais]);

  function montar(): Channel[] {
    const base = doLink ?? VAZIO;
    const comRestritos = isAdultUnlocked && restritosDoLink.length ? [...base, ...restritosDoLink] : base;
    const comPersonalizados = personalizados.length ? [...comRestritos, ...personalizados] : comRestritos;
    const comEditor = doEditor.length ? [...comPersonalizados, ...doEditor] : comPersonalizados;
    const comMinhas = minhas.length ? [...comEditor, ...minhas] : comEditor;
    if (!doAddon.length) return comMinhas;
    // Nome repetido ganha o nome do addon, para o canal certo tocar.
    const usados = new Set(comMinhas.map((c) => c.name));
    const extras = doAddon.map((c) => {
      let nome = c.name;
      if (usados.has(nome)) nome = `${c.name} (${c.category})`;
      usados.add(nome);
      return nome === c.name ? c : { ...c, name: nome };
    });
    return [...comMinhas, ...extras];
  }

  /*
   * O guia procura a programação pelo nome do canal, então só pode começar
   * depois de a grade existir.
   */
  useEffect(() => {
    if (!canais.length) return;
    registerChannels(canais);
    if (doLink) void fetchRealEPG();
  }, [canais, doLink]);

  return canais;
}
