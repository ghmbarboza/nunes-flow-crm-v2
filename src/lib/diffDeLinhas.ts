/**
 * Diff de texto por linha, pela maior subsequência comum (LCS): mostra o que
 * saiu e o que entrou na ordem em que aparecem. Usado no "Ver prompt completo"
 * da proposta do assistente.
 */
export type TipoDaLinha = "igual" | "novo" | "removido";
export interface LinhaDoDiff {
  tipo: TipoDaLinha;
  texto: string;
}

/**
 * Acima disto (linhas do miolo diferente, uma vezes a outra), a tabela da LCS
 * pesaria demais no navegador: o miolo sai inteiro como removido e novo.
 * Um prompt de 60 mil caracteres tem por volta de 1.500 linhas.
 */
export const MAX_CELULAS = 4_000_000;

const linhas = (t: string) => t.replace(/\r\n?/g, "\n").split("\n");

export function diffDeLinhas(antes: string, depois: string): LinhaDoDiff[] {
  const a = linhas(antes);
  const b = linhas(depois);

  // O começo e o fim iguais ficam fora da tabela: quase sempre é a maior parte.
  let ini = 0;
  while (ini < a.length && ini < b.length && a[ini] === b[ini]) ini++;
  let fimA = a.length;
  let fimB = b.length;
  while (fimA > ini && fimB > ini && a[fimA - 1] === b[fimB - 1]) {
    fimA--;
    fimB--;
  }

  const saida: LinhaDoDiff[] = a.slice(0, ini).map((texto) => ({ tipo: "igual", texto }));
  const ma = a.slice(ini, fimA);
  const mb = b.slice(ini, fimB);
  const n = ma.length;
  const m = mb.length;

  if (n * m > MAX_CELULAS) {
    for (const texto of ma) saida.push({ tipo: "removido", texto });
    for (const texto of mb) saida.push({ tipo: "novo", texto });
  } else if (n > 0 || m > 0) {
    // tabela[i][j] = tamanho da LCS de ma[i..] e mb[j..], num vetor só (mais leve que matriz)
    const larg = m + 1;
    const tabela = new Uint32Array((n + 1) * larg);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        tabela[i * larg + j] =
          ma[i] === mb[j] ? tabela[(i + 1) * larg + j + 1] + 1 : Math.max(tabela[(i + 1) * larg + j], tabela[i * larg + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (ma[i] === mb[j]) {
        saida.push({ tipo: "igual", texto: ma[i] });
        i++;
        j++;
      } else if (tabela[(i + 1) * larg + j] >= tabela[i * larg + j + 1]) {
        saida.push({ tipo: "removido", texto: ma[i++] });
      } else {
        saida.push({ tipo: "novo", texto: mb[j++] });
      }
    }
    while (i < n) saida.push({ tipo: "removido", texto: ma[i++] });
    while (j < m) saida.push({ tipo: "novo", texto: mb[j++] });
  }

  for (const texto of a.slice(fimA)) saida.push({ tipo: "igual", texto });
  return saida;
}

// --- O trecho que muda (docs/spec-assistente-diagnostico.md) ----------------------------------

/** Um item do trecho: uma linha do diff, ou o pulo no lugar de linhas iguais. */
export type ItemDoTrecho = LinhaDoDiff | { tipo: "pulo"; quantas: number };

/**
 * O diff só em volta das mudanças: ficam até `contexto` linhas iguais antes e
 * depois de cada bloco de mudanças, e cada sequência de 2 ou mais linhas
 * iguais que sobra vira um pulo com quantas linhas ela tem (no começo, no meio
 * e no fim). Uma sequência de 1 linha igual que sobraria aparece como a
 * própria linha (um pulo de 1 linha esconde menos do que ocupa). Sem mudança,
 * devolve [].
 */
export function trechosDoDiff(linhas: LinhaDoDiff[], contexto = 1): ItemDoTrecho[] {
  const ctx = Math.max(0, Math.floor(contexto));
  // Cada linha fica à vista se for mudança ou estiver a até `ctx` de uma mudança.
  const n = linhas.length;
  const mudanca = linhas.map((l) => l.tipo !== "igual");
  if (!mudanca.some(Boolean)) return [];
  const visivel = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++) {
    if (!mudanca[i]) continue;
    for (let k = Math.max(0, i - ctx); k <= Math.min(n - 1, i + ctx); k++) visivel[k] = true;
  }
  const saida: ItemDoTrecho[] = [];
  let i = 0;
  while (i < n) {
    if (visivel[i]) {
      saida.push(linhas[i++]);
      continue;
    }
    let fim = i;
    while (fim < n && !visivel[fim]) fim++;
    const quantas = fim - i;
    // Um pulo de 1 linha esconde menos do que ocupa: a linha aparece.
    if (quantas >= 2) saida.push({ tipo: "pulo", quantas });
    else saida.push(linhas[i]);
    i = fim;
  }
  return saida;
}

/**
 * Quantas linhas mudaram: em cada bloco seguido de linhas novas e removidas,
 * o maior entre as que saem e as que entram, somado nos blocos. Trocar uma
 * linha conta 1; acrescentar 3 conta 3.
 */
export function linhasMudadas(linhas: LinhaDoDiff[]): number {
  let total = 0;
  let novas = 0;
  let removidas = 0;
  for (const l of linhas) {
    if (l.tipo === "novo") novas++;
    else if (l.tipo === "removido") removidas++;
    else {
      total += Math.max(novas, removidas);
      novas = 0;
      removidas = 0;
    }
  }
  return total + Math.max(novas, removidas);
}
