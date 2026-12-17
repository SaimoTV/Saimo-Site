import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { canaisDeListaEditada, guardarListaEditada, listasEditadas, removerListaEditada } from '../utils/personalizado';
import { canaisDosAddons } from '../utils/addonCanais';
import { getEnabledAddons } from '../services/addons';
import { buscarTexto } from '../services/minhasListas';
import { estadoConta } from '../conta/conta';
import './EditorDeListas.css';

interface Linha { k: number; nome: string; url: string; logo: string; grupo: string }
type Bruta = Omit<Linha, 'k'>;
const POR_PAGINA = 40;
const SEM_CATEGORIA = 'Sem categoria';

const aM3u = (linhas: Linha[]) =>
  '#EXTM3U\n' + linhas.filter((l) => l.nome.trim() && l.url.trim()).map((l) =>
    `#EXTINF:-1 tvg-logo="${l.logo.replace(/"/g, '')}" group-title="${l.grupo.replace(/"/g, '')}",${l.nome.replace(/[\r\n]/g, ' ')}\n${l.url.trim()}`).join('\n') + '\n';

const deTexto = (t: string): Bruta[] =>
  canaisDeListaEditada(t).map((c) => ({ nome: c.nome, url: c.url, logo: c.logo ?? '', grupo: c.grupo }));

/**
 * Editor de listas, em três passos: trazer os canais, arrumar (categorias, ícones, links, tirar o que
 * não quer) e guardar na conta. Só existe no site; os apps recebem a lista pronta pela conta
 * (SaimoPlayer/docs/personalizado-na-conta.md).
 */
export default function EditorDeListas() {
  const nav = useNavigate();
  const proximo = useRef(1);
  const novas = (l: Bruta[]): Linha[] => l.map((x) => ({ ...x, k: proximo.current++ }));

  const [id, setId] = useState<string | undefined>();
  const [nome, setNome] = useState('Minha lista');
  const [linhas, setLinhasBruto] = useState<Linha[]>([]);
  const [antes, setAntes] = useState<Linha[][]>([]);
  const [sujo, setSujo] = useState(false);
  const [filtro, setFiltro] = useState('');
  const [categoria, setCategoria] = useState<string | null>(null);
  const [pagina, setPagina] = useState(0);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [abertos, setAbertos] = useState<Set<number>>(new Set());
  const [link, setLink] = useState('');
  const [aviso, setAviso] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [soltando, setSoltando] = useState(false);
  const [salvas, setSalvas] = useState(listasEditadas());
  const [paraCategoria, setParaCategoria] = useState('');
  const [novoNomeCat, setNovoNomeCat] = useState('');

  /** Toda mudança na lista passa por aqui: guarda o estado anterior para o "Desfazer". */
  const mudar = (f: (ls: Linha[]) => Linha[]) => {
    setAntes((a) => [...a.slice(-19), linhas]);
    setLinhasBruto(f(linhas));
    setSujo(true);
  };
  const desfazer = () => {
    const ultimo = antes[antes.length - 1];
    if (!ultimo) return;
    setLinhasBruto(ultimo);
    setAntes(antes.slice(0, -1));
    setSujo(true);
  };
  const trocar = (k: number, p: Partial<Bruta>) => mudar((ls) => ls.map((l) => (l.k === k ? { ...l, ...p } : l)));
  const catDe = (l: Linha) => l.grupo.trim() || SEM_CATEGORIA;

  const categorias = useMemo(() => {
    const n = new Map<string, number>();
    for (const l of linhas) n.set(catDe(l), (n.get(catDe(l)) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  }, [linhas]);

  const visiveis = useMemo(() => {
    const f = filtro.trim().toLowerCase();
    return linhas.filter((l) => (!categoria || catDe(l) === categoria) && (!f || l.nome.toLowerCase().includes(f) || l.grupo.toLowerCase().includes(f)));
  }, [linhas, filtro, categoria]);
  const paginas = Math.max(1, Math.ceil(visiveis.length / POR_PAGINA));
  const atual = Math.min(pagina, paginas - 1);
  const daPagina = visiveis.slice(atual * POR_PAGINA, (atual + 1) * POR_PAGINA);
  const semLink = linhas.filter((l) => !l.url.trim() || !l.nome.trim()).length;

  const juntar = (trazidos: Bruta[], de: string) => {
    if (!trazidos.length) { setAviso({ texto: 'Não achei nenhum canal aí. Confira se é uma lista .m3u.', erro: true }); return false; }
    mudar((ls) => [...ls, ...novas(trazidos)]);
    setAviso({ texto: `${trazidos.length} canais trazidos ${de}. Agora é só arrumar do jeito que quiser.` });
    return true;
  };

  async function doLink() {
    setOcupado(true); setAviso(null);
    try { if (juntar(deTexto(await buscarTexto(link.trim(), 30_000)), 'do link')) setLink(''); }
    catch { setAviso({ texto: 'Não consegui abrir esse link. Confira se ele está certo e tente de novo.', erro: true }); }
    setOcupado(false);
  }
  async function doArquivo(f: File | undefined) {
    if (!f) return;
    juntar(deTexto(await f.text()), 'do arquivo');
  }
  async function doAddon() {
    setOcupado(true); setAviso(null);
    try {
      const l = await canaisDosAddons(getEnabledAddons());
      if (!l.length) setAviso({ texto: 'Você não tem addon de TV ativo. Ative um nos Ajustes do site.', erro: true });
      else juntar(l.map((c) => ({ nome: c.nome, url: c.url, logo: c.logo, grupo: c.grupo })), 'dos seus addons');
    } catch { setAviso({ texto: 'Não consegui ler os addons agora.', erro: true }); }
    setOcupado(false);
  }
  function canalNovo() {
    mudar((ls) => [...novas([{ nome: '', url: '', logo: '', grupo: categoria ?? '' }]), ...ls]);
    setCategoria(null); setFiltro(''); setPagina(0);
  }
  function abrir(idLista: string) {
    const l = salvas.find((x) => x.id === idLista);
    if (!l) return;
    setId(l.id); setNome(l.nome); setLinhasBruto(novas(deTexto(l.texto))); setAntes([]); setSujo(false);
    setPagina(0); setFiltro(''); setCategoria(null); setMarcados(new Set());
    setAviso({ texto: `“${l.nome}” aberta. Mude o que quiser e salve de novo.` });
  }
  function salvar() {
    const r = guardarListaEditada({ id, nome: nome.trim() || 'Minha lista', texto: aM3u(linhas) });
    if (!r.ok) { setAviso({ texto: r.motivo, erro: true }); return; }
    setId(r.id); setSalvas(listasEditadas()); setSujo(false);
    setAviso({ texto: estadoConta().token
      ? 'Salva na sua conta! Os apps recebem na próxima sincronia (abrir o app já basta).'
      : 'Salva neste navegador. Entre na sua conta (nos Ajustes) para levar a lista aos outros aparelhos.' });
  }
  function baixar() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([aM3u(linhas)], { type: 'audio/x-mpegurl' }));
    a.download = `${nome || 'lista'}.m3u`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const alternar = (conj: Set<number>, k: number) => { const n = new Set(conj); if (n.has(k)) n.delete(k); else n.add(k); return n; };
  const todosDaPaginaMarcados = daPagina.length > 0 && daPagina.every((l) => marcados.has(l.k));
  const tirar = (ks: Set<number>) => { mudar((ls) => ls.filter((l) => !ks.has(l.k))); setMarcados(new Set()); };
  const moverMarcados = () => {
    const alvo = paraCategoria.trim();
    mudar((ls) => ls.map((l) => (marcados.has(l.k) ? { ...l, grupo: alvo } : l)));
    setAviso({ texto: `${marcados.size} canais movidos para “${alvo || SEM_CATEGORIA}”.` });
    setMarcados(new Set()); setParaCategoria('');
  };
  const renomearCategoria = () => {
    if (!categoria) return;
    const alvo = novoNomeCat.trim();
    mudar((ls) => ls.map((l) => (catDe(l) === categoria ? { ...l, grupo: alvo } : l)));
    setCategoria(alvo || null); setNovoNomeCat('');
  };

  return (
    <div className="ed"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setSoltando(true); } }}
      onDragLeave={() => setSoltando(false)}
      onDrop={(e) => { e.preventDefault(); setSoltando(false); void doArquivo(e.dataTransfer.files?.[0]); }}>
      <button className="voltar" onClick={() => nav(-1)}>← Voltar</button>
      <h1>Editor de listas</h1>
      <p className="sub">Monte a sua lista de canais do seu jeito: traga canais de onde você já tem, tire os que não quer, mude categorias e ícones, e guarde na sua conta. Os apps recebem a lista pronta.</p>

      {salvas.length > 0 && (
        <>
          <div className="passo"><h2>Continuar uma lista que já fiz</h2></div>
          <div className="minhas">
            {salvas.map((s) => (
              <div key={s.id} className="minha">
                <span>{s.nome} <small>· {canaisDeListaEditada(s.texto).length} canais</small></span>
                <button onClick={() => abrir(s.id)}>Editar</button>
                <button className="perigo" onClick={() => {
                  if (!window.confirm(`Apagar a lista “${s.nome}”?`)) return;
                  removerListaEditada(s.id); setSalvas(listasEditadas());
                  if (id === s.id) { setId(undefined); setLinhasBruto([]); setSujo(false); }
                }}>Apagar</button>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="passo"><b>1</b><h2>{linhas.length ? 'Trazer mais canais (opcional)' : 'De onde vêm os canais?'}</h2></div>
      <div className="origens">
        <div className="origem">
          <span className="ico">🔗</span><strong>Tenho um link</strong>
          <p>Cole o endereço de uma lista .m3u.</p>
          <div className="linha-link">
            <input placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && /^https?:\/\//i.test(link.trim())) void doLink(); }} />
            <button className="primario" disabled={ocupado || !/^https?:\/\//i.test(link.trim())} onClick={() => void doLink()}>Trazer</button>
          </div>
        </div>
        <div className={`origem ${soltando ? 'solta' : ''}`}>
          <span className="ico">📄</span><strong>Tenho um arquivo</strong>
          <p>Escolha o arquivo .m3u do seu computador, ou solte ele aqui na página.</p>
          <label className="btn" style={{ textAlign: 'center' }}>Escolher arquivo
            <input type="file" accept=".m3u,.m3u8,.txt" hidden onChange={(e) => { void doArquivo(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
        <div className="origem">
          <span className="ico">🧩</span><strong>Meus addons de TV</strong>
          <p>Traz os canais dos addons de TV que você já ativou no Saimo.</p>
          <button disabled={ocupado} onClick={() => void doAddon()}>Trazer dos addons</button>
        </div>
        <div className="origem">
          <span className="ico">✏️</span><strong>Começar do zero</strong>
          <p>Crie a lista canal por canal.</p>
          <button onClick={canalNovo}>Adicionar um canal</button>
        </div>
      </div>

      {aviso && <div role="status" className={`aviso-geral ${aviso.erro ? 'erro' : ''}`}>{aviso.texto}</div>}

      {linhas.length > 0 && (
        <>
          <div className="passo"><b>2</b><h2>Arrume a lista</h2></div>
          <div className="barra">
            <input className="grande" value={filtro} onChange={(e) => { setFiltro(e.target.value); setPagina(0); }} placeholder="🔍 Buscar canal pelo nome" />
            <button onClick={canalNovo}>+ Canal novo</button>
            <button disabled={!antes.length} onClick={desfazer}>↶ Desfazer</button>
          </div>
          <div className="chips">
            <button className={`chip ${!categoria ? 'on' : ''}`} onClick={() => { setCategoria(null); setPagina(0); }}>Todas <small>{linhas.length}</small></button>
            {categorias.map(([c, n]) => (
              <button key={c} className={`chip ${categoria === c ? 'on' : ''}`} onClick={() => { setCategoria(categoria === c ? null : c); setPagina(0); }}>{c} <small>{n}</small></button>
            ))}
          </div>
          {categoria && categoria !== SEM_CATEGORIA && (
            <div className="barra">
              <input className="grande" value={novoNomeCat} onChange={(e) => setNovoNomeCat(e.target.value)} placeholder={`Novo nome para a categoria “${categoria}”`} />
              <button disabled={!novoNomeCat.trim()} onClick={renomearCategoria}>Renomear categoria</button>
            </div>
          )}

          <div className="acoes">
            <label className="quanto" style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" style={{ width: 20, height: 20 }} checked={todosDaPaginaMarcados}
                onChange={() => setMarcados(todosDaPaginaMarcados ? new Set() : new Set(daPagina.map((l) => l.k)))} />
              {marcados.size ? `${marcados.size} marcados` : 'Marcar todos desta página'}
            </label>
            {marcados.size > 0 && (
              <>
                <input list="cats" style={{ width: 200 }} value={paraCategoria} onChange={(e) => setParaCategoria(e.target.value)} placeholder="Mover para a categoria…" />
                <button onClick={moverMarcados}>Mover</button>
                <button className="perigo" onClick={() => tirar(marcados)}>Tirar da lista</button>
                <button onClick={() => setMarcados(new Set())}>Limpar</button>
              </>
            )}
            {marcados.size === 0 && <span style={{ color: '#b4b8c6' }}>{visiveis.length} canais{categoria ? ` em “${categoria}”` : ''}. Marque vários para mover ou tirar de uma vez.</span>}
          </div>
          <datalist id="cats">{categorias.filter(([c]) => c !== SEM_CATEGORIA).map(([c]) => <option key={c} value={c} />)}</datalist>

          <div className="lista">
            {daPagina.map((l) => {
              const aberto = abertos.has(l.k);
              const avisoLinha = !l.nome.trim() ? 'Dê um nome a este canal.' : !l.url.trim() ? 'Falta o link do vídeo: sem ele o canal não entra na lista.' : '';
              return (
                <div key={l.k} className={`canal ${marcados.has(l.k) ? 'marcado' : ''}`}>
                  <div className="topo">
                    <input type="checkbox" aria-label="Marcar canal" checked={marcados.has(l.k)} onChange={() => setMarcados(alternar(marcados, l.k))} />
                    <div className="logo">{l.logo ? <img src={l.logo} alt="" referrerPolicy="no-referrer" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : (l.nome.charAt(0) || '?')}</div>
                    <input value={l.nome} onChange={(e) => trocar(l.k, { nome: e.target.value })} placeholder="Nome do canal" aria-label="Nome do canal" />
                    <input className="cat" list="cats" value={l.grupo} onChange={(e) => trocar(l.k, { grupo: e.target.value })} placeholder="Categoria" aria-label="Categoria" />
                    <span style={{ display: 'flex', gap: 6 }}>
                      <button className="abrir" onClick={() => setAbertos(alternar(abertos, l.k))}>{aberto ? 'Fechar' : 'Ícone e link'}</button>
                      <button className="abrir perigo" aria-label="Tirar canal" onClick={() => tirar(new Set([l.k]))}>Tirar</button>
                    </span>
                  </div>
                  {(aberto || avisoLinha) && (
                    <div className="mais">
                      <label>Ícone (endereço da imagem)<input value={l.logo} onChange={(e) => trocar(l.k, { logo: e.target.value })} placeholder="https://… (deixe vazio para usar o ícone do Saimo)" /></label>
                      <label>Link do vídeo<input value={l.url} onChange={(e) => trocar(l.k, { url: e.target.value })} placeholder="https://…" /></label>
                      {avisoLinha && <div className="aviso">⚠ {avisoLinha}</div>}
                    </div>
                  )}
                </div>
              );
            })}
            {visiveis.length === 0 && <div className="vazio">Nenhum canal encontrado{filtro ? ` com “${filtro}”` : ''}.</div>}
          </div>

          {paginas > 1 && (
            <div className="paginas">
              <button disabled={atual === 0} onClick={() => setPagina(atual - 1)}>← Anteriores</button>
              <span>Página {atual + 1} de {paginas}</span>
              <button disabled={atual >= paginas - 1} onClick={() => setPagina(atual + 1)}>Próximos →</button>
            </div>
          )}
        </>
      )}

      {linhas.length > 0 && (
        <div className="rodape">
          <div>
            <b style={{ whiteSpace: 'nowrap' }}>3</b>
            <input className="nome" value={nome} onChange={(e) => { setNome(e.target.value); setSujo(true); }} placeholder="Nome da lista" aria-label="Nome da lista" />
            <span style={{ whiteSpace: 'nowrap' }}><i className={`pontinho ${sujo ? '' : 'ok'}`} />{sujo ? 'Mudanças não salvas' : id ? 'Tudo salvo' : 'Ainda não salva'}</span>
            <button onClick={baixar}>Baixar .m3u</button>
            <button className="primario" onClick={salvar}>Salvar na minha conta{semLink ? ` (${semLink} sem link ficam de fora)` : ''}</button>
          </div>
        </div>
      )}
    </div>
  );
}
