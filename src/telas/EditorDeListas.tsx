import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { canaisDeListaEditada, guardarListaEditada, listasEditadas, removerListaEditada } from '../utils/personalizado';
import { canaisDosAddons } from '../utils/addonCanais';
import { getEnabledAddons } from '../services/addons';
import { buscarTexto } from '../services/minhasListas';
import { estadoConta } from '../conta/conta';

interface Linha { nome: string; url: string; logo: string; grupo: string }
const POR_PAGINA = 60;

const aM3u = (linhas: Linha[]) =>
  '#EXTM3U\n' + linhas.filter((l) => l.nome.trim() && l.url.trim()).map((l) =>
    `#EXTINF:-1 tvg-logo="${l.logo.replace(/"/g, '')}" group-title="${l.grupo.replace(/"/g, '')}",${l.nome.replace(/[\r\n]/g, ' ')}\n${l.url.trim()}`).join('\n') + '\n';

const deTexto = (t: string): Linha[] =>
  canaisDeListaEditada(t).map((c) => ({ nome: c.nome, url: c.url, logo: c.logo ?? '', grupo: c.grupo }));

/**
 * Editor de listas: a pessoa traz uma .m3u (link, arquivo ou texto) ou os canais dos addons de TV,
 * edita categorias, ícones e links, tira ou põe canais, e guarda na conta. Só existe no site;
 * os apps recebem a lista pronta pela conta (SaimoPlayer/docs/personalizado-na-conta.md).
 */
export default function EditorDeListas() {
  const nav = useNavigate();
  const [id, setId] = useState<string | undefined>();
  const [nome, setNome] = useState('Minha lista');
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [filtro, setFiltro] = useState('');
  const [pagina, setPagina] = useState(0);
  const [link, setLink] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [salvas, setSalvas] = useState(listasEditadas());
  const [de, setDe] = useState('');
  const [para, setPara] = useState('');

  const visiveis = useMemo(() => {
    const f = filtro.trim().toLowerCase();
    return linhas.map((l, i) => ({ l, i })).filter(({ l }) => !f || l.nome.toLowerCase().includes(f) || l.grupo.toLowerCase().includes(f));
  }, [linhas, filtro]);
  const paginas = Math.max(1, Math.ceil(visiveis.length / POR_PAGINA));
  const atual = Math.min(pagina, paginas - 1);
  const categorias = useMemo(() => [...new Set(linhas.map((l) => l.grupo).filter(Boolean))].sort(), [linhas]);

  const trocar = (i: number, p: Partial<Linha>) => setLinhas((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));

  async function doLink() {
    setOcupado(true); setAviso('');
    try {
      const t = await buscarTexto(link.trim(), 30_000);
      const novas = deTexto(t);
      if (!novas.length) throw new Error('Nenhum canal encontrado nesse link.');
      setLinhas((ls) => [...ls, ...novas]);
      setAviso(`${novas.length} canais trazidos.`);
    } catch (e) { setAviso(e instanceof Error ? e.message : 'Não consegui abrir o link.'); }
    setOcupado(false);
  }
  async function doArquivo(f: File | undefined) {
    if (!f) return;
    const novas = deTexto(await f.text());
    setLinhas((ls) => [...ls, ...novas]);
    setAviso(`${novas.length} canais trazidos do arquivo.`);
  }
  async function doAddon() {
    setOcupado(true); setAviso('');
    try {
      const l = await canaisDosAddons(getEnabledAddons());
      setLinhas((ls) => [...ls, ...l.map((c) => ({ nome: c.nome, url: c.url, logo: c.logo, grupo: c.grupo }))]);
      setAviso(l.length ? `${l.length} canais dos addons de TV.` : 'Nenhum addon de TV ativo.');
    } catch { setAviso('Não consegui ler os addons.'); }
    setOcupado(false);
  }
  function abrir(idLista: string) {
    const l = salvas.find((x) => x.id === idLista);
    if (!l) return;
    setId(l.id); setNome(l.nome); setLinhas(deTexto(l.texto)); setPagina(0); setFiltro('');
  }
  function salvar() {
    const r = guardarListaEditada({ id, nome, texto: aM3u(linhas) });
    if (!r.ok) { setAviso(r.motivo); return; }
    setId(r.id); setSalvas(listasEditadas());
    setAviso(estadoConta().token ? 'Salva na sua conta. Os apps recebem na próxima sincronia.' : 'Salva neste navegador. Entre na sua conta (Ajustes) para levar aos outros aparelhos.');
  }
  function baixar() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([aM3u(linhas)], { type: 'audio/x-mpegurl' }));
    a.download = `${nome || 'lista'}.m3u`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const estiloEntrada = { padding: '6px 8px', borderRadius: 8, border: '1px solid #3a3d4d', background: '#14151c', color: '#fff', minWidth: 0 } as const;

  return (
    <div style={{ padding: 24, maxWidth: 1100, margin: '0 auto', color: '#fff' }}>
      <button onClick={() => nav(-1)} style={{ marginBottom: 12 }}>← Voltar</button>
      <h1>Editor de listas</h1>
      <p>Traga uma lista .m3u ou os canais dos seus addons de TV, edite categorias, ícones e links, tire ou ponha canais e guarde na sua conta. Os apps recebem a lista pronta.</p>

      {salvas.length > 0 && (
        <section><h2>Minhas listas editadas</h2>
          {salvas.map((s) => (
            <div key={s.id} style={{ display: 'flex', gap: 8, margin: '4px 0' }}>
              <span style={{ flex: 1 }}>{s.nome} · {canaisDeListaEditada(s.texto).length} canais</span>
              <button onClick={() => abrir(s.id)}>Editar</button>
              <button onClick={() => { removerListaEditada(s.id); setSalvas(listasEditadas()); if (id === s.id) { setId(undefined); setLinhas([]); } }}>Apagar</button>
            </div>
          ))}
        </section>
      )}

      <section><h2>Trazer canais</h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input style={{ ...estiloEntrada, flex: 1, minWidth: 240 }} placeholder="Link de uma lista .m3u" value={link} onChange={(e) => setLink(e.target.value)} />
          <button disabled={ocupado || !/^https?:\/\//i.test(link.trim())} onClick={doLink}>Trazer do link</button>
          <label style={{ cursor: 'pointer' }}>Arquivo .m3u <input type="file" accept=".m3u,.m3u8,.txt" hidden onChange={(e) => void doArquivo(e.target.files?.[0])} /></label>
          <button disabled={ocupado} onClick={doAddon}>Canais dos addons de TV</button>
          <button onClick={() => setLinhas((ls) => [{ nome: '', url: '', logo: '', grupo: '' }, ...ls])}>+ Canal novo</button>
        </div>
      </section>

      {linhas.length > 0 && (
        <section style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input style={estiloEntrada} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome da lista" />
            <input style={estiloEntrada} value={filtro} onChange={(e) => { setFiltro(e.target.value); setPagina(0); }} placeholder="Buscar canal ou categoria" />
            <span>{visiveis.length} de {linhas.length}</span>
            <button onClick={salvar}>Salvar na minha conta</button>
            <button onClick={baixar}>Baixar .m3u</button>
          </div>
          <div style={{ display: 'flex', gap: 8, margin: '10px 0', flexWrap: 'wrap' }}>
            <input list="cats" style={estiloEntrada} value={de} onChange={(e) => setDe(e.target.value)} placeholder="Categoria atual" />
            <input style={estiloEntrada} value={para} onChange={(e) => setPara(e.target.value)} placeholder="Passar para..." />
            <button disabled={!de} onClick={() => { setLinhas((ls) => ls.map((l) => (l.grupo === de ? { ...l, grupo: para } : l))); setDe(''); setPara(''); }}>Trocar categoria em todos</button>
            <datalist id="cats">{categorias.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1.6fr 1.6fr auto', gap: 6, alignItems: 'center' }}>
            <b>Canal</b><b>Categoria</b><b>Ícone (link)</b><b>Link do vídeo</b><span />
            {visiveis.slice(atual * POR_PAGINA, (atual + 1) * POR_PAGINA).map(({ l, i }) => (
              <div key={i} style={{ display: 'contents' }}>
                <input style={estiloEntrada} value={l.nome} onChange={(e) => trocar(i, { nome: e.target.value })} />
                <input list="cats" style={estiloEntrada} value={l.grupo} onChange={(e) => trocar(i, { grupo: e.target.value })} />
                <input style={estiloEntrada} value={l.logo} onChange={(e) => trocar(i, { logo: e.target.value })} />
                <input style={estiloEntrada} value={l.url} onChange={(e) => trocar(i, { url: e.target.value })} />
                <button aria-label="Tirar canal" onClick={() => setLinhas((ls) => ls.filter((_, k) => k !== i))}>Tirar</button>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
            <button disabled={atual === 0} onClick={() => setPagina(atual - 1)}>Anterior</button>
            <span>{atual + 1} / {paginas}</span>
            <button disabled={atual >= paginas - 1} onClick={() => setPagina(atual + 1)}>Próxima</button>
          </div>
        </section>
      )}
      {aviso && <p role="status" style={{ marginTop: 12 }}>{aviso}</p>}
    </div>
  );
}
