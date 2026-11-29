/**
 * Brilho do app em degraus, para os painéis do player e do ao vivo. O ajuste fino (e o
 * mesmo valor) fica em Ajustes; aqui é o atalho de quem está assistindo.
 */
import { brilho, definirBrilho } from '../../../src/plataforma/brilho';
import type { OpcaoEscolha } from './Escolha';

const NIVEIS = [100, 85, 70, 55, 40, 25];

export function opcoesDeBrilho(): OpcaoEscolha[] {
  const atual = brilho();
  // Marca o degrau mais próximo do valor guardado em Ajustes.
  const perto = NIVEIS.reduce((a, b) => (Math.abs(b - atual) < Math.abs(a - atual) ? b : a));
  return NIVEIS.map((n) => ({ rotulo: `${n}%`, marcada: n === perto, aoEscolher: () => definirBrilho(n) }));
}

export function rotuloDeBrilho(): string {
  return `Brilho  ·  ${brilho()}%`;
}
