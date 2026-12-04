import type { CrmStructure } from "@/hooks/useCrmConnections";

/**
 * As etapas que vêm com os dados viram o funil no onboarding.
 */

/** Acima disso a coluna não parece de etapas: o funil fica como está. */
export const MAX_ETAPAS_DO_FUNIL = 12;

/**
 * Chave de comparação, a mesma do `normalizar` do servidor
 * (supabase/functions/_shared/importar.ts): sem caixa, acento, pontuação e
 * espaços a mais. "Pós-venda" e "pos venda" são a mesma etapa; se o funil
 * tivesse as duas, o servidor poria os negócios só na primeira.
 */
function chaveDaEtapa(nome: string): string {
  return nome.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Nomes sem vazios e sem repetir, na ordem dada. null quando não sobra nenhum ou passa do máximo. */
function etapasUnicas(nomes: Iterable<string>): string[] | null {
  const vistas = new Set<string>();
  const etapas: string[] = [];
  for (const bruto of nomes) {
    // A grafia que fica é a primeira, sem espaços duplos.
    const nome = bruto.replace(/\s+/g, " ").trim();
    const chave = chaveDaEtapa(nome);
    // Só pontuação ("-", "...") não é etapa.
    if (!chave || vistas.has(chave)) continue;
    vistas.add(chave);
    etapas.push(nome);
    // Já passou do máximo: não precisa ler o resto do arquivo.
    if (etapas.length > MAX_ETAPAS_DO_FUNIL) return null;
  }
  return etapas.length ? etapas : null;
}

/**
 * As etapas de uma coluna da planilha, na ordem em que aparecem pela primeira
 * vez: sem vazios e sem repetir (maiúsculas, acentos, pontuação e espaços
 * não contam).
 * null quando não há nenhuma ou passa de MAX_ETAPAS_DO_FUNIL.
 */
export function funilDaPlanilha(rows: string[][], coluna: number): string[] | null {
  if (coluna < 0) return null;
  return etapasUnicas(rows.map((r) => r[coluna] ?? ""));
}

/**
 * As etapas do primeiro funil do CRM, na ordem dele, sem as de ganho e de
 * perda (no Flow CRM ganho e perda são o status do negócio). null quando não
 * sobra nenhuma ou passa de MAX_ETAPAS_DO_FUNIL.
 */
export function funilDoCrm(estrutura: Pick<CrmStructure, "pipelines">): string[] | null {
  const primeiro = estrutura.pipelines?.[0];
  if (!primeiro) return null;
  // A ordem que o CRM informa vale mais que a da lista; empate fica como veio.
  const etapas = (primeiro.stages ?? [])
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (a.s.order ?? a.i) - (b.s.order ?? b.i) || a.i - b.i)
    .filter(({ s }) => !s.won && !s.lost)
    .map(({ s }) => s.name ?? "");
  return etapasUnicas(etapas);
}
