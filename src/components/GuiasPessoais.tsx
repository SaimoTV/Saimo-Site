import { useEffect, useState } from 'react';
import { adicionarEpg, aoMudarPersonalizado, epgsPessoais, removerEpg } from '../utils/personalizado';

/** Em Ajustes: guias de programação (XMLTV) próprios; viajam na conta e valem na frente dos do Saimo. */
export function GuiasPessoais() {
  const [itens, setItens] = useState(epgsPessoais());
  const [url, setUrl] = useState('');
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState('');
  useEffect(() => aoMudarPersonalizado(() => setItens(epgsPessoais())), []);
  return (
    <div style={{ marginTop: 16 }}>
      <h3>Guias de programação próprios (EPG)</h3>
      {itens.map((e) => (
        <div key={e.url} style={{ display: 'flex', gap: 8, margin: '4px 0' }}>
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.nome || 'Guia próprio'} · {e.url}</span>
          <button onClick={() => removerEpg(e.url)}>Remover</button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input style={{ flex: 1, minWidth: 240 }} placeholder="Endereço do guia (XMLTV .xml)" value={url} onChange={(e) => setUrl(e.target.value)} />
        <input placeholder="Nome (opcional)" value={nome} onChange={(e) => setNome(e.target.value)} />
        <button disabled={!url.trim()} onClick={() => {
          if (adicionarEpg(url, nome)) { setUrl(''); setNome(''); setErro(''); } else setErro('Endereço inválido ou limite de 20 guias.');
        }}>Adicionar guia</button>
      </div>
      {erro && <p role="alert">{erro}</p>}
    </div>
  );
}
