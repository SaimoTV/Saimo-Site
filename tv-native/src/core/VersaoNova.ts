/**
 * Aviso de versão nova nas TVs Samsung e LG.
 *
 * O app instalado por fora da loja não consegue se trocar sozinho (Tizen e
 * webOS não deixam), então ele confere a última versão publicada e avisa onde
 * baixar. A consulta é à API do GitHub (que libera CORS; o versao.json do
 * release não libera), na abertura e a cada 12 h. "Não avisar desta versão"
 * vale só para aquele número: a seguinte avisa de novo.
 */

import { Escolha } from '../components/Escolha';
import { Platform } from './Platform';

declare const __VERSAO_APP__: string;

const API = 'https://api.github.com/repos/SaimoTV/saimo-downloads/releases/latest';
const DISPENSADA = 'saimo_versao_dispensada';

/** 3.10.0 > 3.9.4, comparando parte por parte. */
export function maisNova(candidata: string, atual: string): boolean {
  const a = candidata.split('.').map((p) => parseInt(p, 10) || 0);
  const b = atual.split('.').map((p) => parseInt(p, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

function ultimaVersao(): Promise<string | null> {
  return new Promise((ok) => {
    try {
      const x = new XMLHttpRequest();
      x.open('GET', API, true);
      x.timeout = 15000;
      x.setRequestHeader('Accept', 'application/vnd.github+json');
      x.onload = () => {
        try {
          const tag = String(JSON.parse(x.responseText).tag_name || '').replace(/^v/i, '');
          ok(/^\d+\.\d+(\.\d+)?$/.test(tag) ? tag : null);
        } catch { ok(null); }
      };
      x.onerror = () => ok(null);
      x.ontimeout = () => ok(null);
      x.send();
    } catch { ok(null); }
  });
}

let escolha: Escolha | null = null;

async function conferir() {
  const nova = await ultimaVersao();
  if (!nova || !maisNova(nova, __VERSAO_APP__)) return;
  try { if (localStorage.getItem(DISPENSADA) === nova) return; } catch { /* sem armazenamento */ }
  if (!escolha) {
    escolha = new Escolha();
    document.body.appendChild(escolha.getElement());
  }
  const onde = Platform.isTizen ? 'saimo-tv.com.br/samsung' : 'saimo-tv.com.br/lg';
  escolha.abrir(
    `Saimo TV ${nova} disponível (você tem a ${__VERSAO_APP__}). Para atualizar, baixe em ${onde} e instale por cima, como da primeira vez: favoritos, listas e perfis continuam.`,
    [
      { rotulo: 'Entendi', marcada: true, aoEscolher: () => {} },
      {
        rotulo: 'Não avisar desta versão', marcada: false, aoEscolher: () => {
          try { localStorage.setItem(DISPENSADA, nova); } catch { /* sem armazenamento */ }
        },
      },
    ],
  );
}

export function vigiarVersaoNova() {
  setTimeout(() => { conferir().catch(() => {}); }, 15000);
  setInterval(() => { conferir().catch(() => {}); }, 12 * 3600 * 1000);
}
