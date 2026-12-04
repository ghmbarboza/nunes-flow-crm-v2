// Guarda da sincronização: o contato que a sincronização trouxe do sistema do
// dono (ele tem custom_fields.external_id) nunca volta para lá como cadastro
// novo. Fonte única (D-10) para o Studio (`_shared/studio.ts`) e para a
// function `conexao` (`_shared/conexao/acoes.ts`).
//
// Regra (E-7): todo passo de `contact.created` tem um `quando` cuja raiz é
// `G and (...)`, com G a guarda abaixo. Embrulha sempre, menos quando o texto
// é exatamente `= G` (ou já tem a raiz certa). Antes de embrulhar, o resto
// precisa compilar sozinho: `true) or (true` não compila e é recusado, em vez
// de virar `G and (true) or (true)`. Depois, confere pela árvore da expressão
// (`jsonata(q).ast()`) que a raiz é `and` com G do lado esquerdo.
//
// Módulo puro: o compilador do JSONata entra por parâmetro (o mesmo `jsonata`
// do vitest e o do esm.sh na function). Sem compilador, vale uma conferência
// pelo texto, mais estrita: os parênteses, colchetes e chaves do resto fecham
// sozinhos (fora de textos entre aspas e de nomes entre crases), e o resto não
// pode ter "/" (expressão regular e comentário ficam de fora).

export const GUARDA_DA_SINCRONIZACAO = "$not($exists(evento.data.contact.custom_fields.external_id))";

/** O `quando` que só tem a guarda. */
export const QUANDO_DA_GUARDA = `= ${GUARDA_DA_SINCRONIZACAO}`;

/** Compila uma expressão JSONata (sem o "="); lança se não compila. */
export type CompilarExpressao = (texto: string) => { ast(): unknown };

export type ResultadoDaGuarda = { ok: true; quando: string } | { ok: false; erro: string };

function ehObjeto(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** A árvore sem as posições no texto (o mesmo trecho em lugares diferentes compara igual). */
function semPosicao(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(semPosicao);
  if (!ehObjeto(v)) return v;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v).sort()) if (k !== "position") out[k] = semPosicao(v[k]);
  return out;
}

const iguais = (a: unknown, b: unknown) => JSON.stringify(semPosicao(a)) === JSON.stringify(semPosicao(b));

function arvore(texto: string, compilar: CompilarExpressao): unknown | null {
  try { return compilar(texto).ast(); } catch { return null; }
}

/** A raiz da árvore é `G and (...)`. */
function raizGuardada(ast: unknown, compilar: CompilarExpressao): boolean {
  if (!ehObjeto(ast) || ast.type !== "binary" || ast.value !== "and") return false;
  const g = arvore(GUARDA_DA_SINCRONIZACAO, compilar);
  return g !== null && iguais(ast.lhs, g);
}

/**
 * Sem compilador: o texto fecha sozinho. Parênteses, colchetes e chaves
 * casam e nunca fecham o que não abriram; textos entre aspas (com "\") e
 * nomes entre crases terminam; nenhum "/" fora deles.
 */
export function fechaSozinho(texto: string): boolean {
  const pilha: string[] = [];
  const par: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      for (; j < texto.length; j++) {
        if (texto[j] === "\\") { j++; continue; }
        if (texto[j] === c) break;
      }
      if (j >= texto.length) return false;
      i = j;
      continue;
    }
    if (c === "`") {
      const j = texto.indexOf("`", i + 1);
      if (j === -1) return false;
      i = j;
      continue;
    }
    if (c === "/") return false;
    if (c === "(" || c === "[" || c === "{") pilha.push(c);
    else if (c === ")" || c === "]" || c === "}") {
      if (pilha.pop() !== par[c]) return false;
    }
  }
  return pilha.length === 0;
}

/** O resto já tem a raiz `G and (...)`. */
function jaGuardado(resto: string, compilar?: CompilarExpressao | null): boolean {
  if (compilar) {
    const ast = arvore(resto, compilar);
    return ast !== null && raizGuardada(ast, compilar);
  }
  const abre = `${GUARDA_DA_SINCRONIZACAO} and (`;
  return resto.startsWith(abre) && resto.endsWith(")") && fechaSozinho(resto.slice(abre.length, -1));
}

/**
 * O `quando` de um passo de `contact.created` com a guarda. Recusa (ok: false)
 * o que não dá para guardar com segurança: texto que não é expressão, resto
 * que não compila sozinho, ou embrulho cuja raiz não ficou `G and (...)`.
 */
export function guardarQuando(quando: unknown, compilar?: CompilarExpressao | null): ResultadoDaGuarda {
  if (quando === undefined || quando === null) return { ok: true, quando: QUANDO_DA_GUARDA };
  if (typeof quando !== "string") return { ok: false, erro: "o \"quando\" precisa ser uma expressão em texto." };
  const q = quando.trim();
  if (!q) return { ok: true, quando: QUANDO_DA_GUARDA };
  if (!q.startsWith("=")) return { ok: false, erro: "o \"quando\" precisa ser uma expressão começando com \"=\"." };
  const resto = q.slice(1).trim();
  if (!resto || resto === GUARDA_DA_SINCRONIZACAO) return { ok: true, quando: QUANDO_DA_GUARDA };
  if (jaGuardado(resto, compilar)) return { ok: true, quando: `= ${resto}` };

  if (compilar) {
    if (arvore(resto, compilar) === null) return { ok: false, erro: "o \"quando\" não compila sozinho; a guarda da sincronização não pode ser posta." };
  } else if (!fechaSozinho(resto)) {
    return { ok: false, erro: "o \"quando\" não fecha sozinho (parênteses, aspas ou \"/\"); a guarda da sincronização não pode ser posta." };
  }
  const novo = `${GUARDA_DA_SINCRONIZACAO} and (${resto})`;
  if (compilar) {
    const ast = arvore(novo, compilar);
    if (ast === null || !raizGuardada(ast, compilar)) return { ok: false, erro: "o \"quando\" com a guarda da sincronização não ficou com a guarda na raiz." };
  }
  return { ok: true, quando: `= ${novo}` };
}

export type ResultadoDaReceitaGuardada<T> = { ok: true; receita: T } | { ok: false; receita: T; erros: string[] };

/**
 * Cópia da receita com a guarda em TODO passo de `contact.created` (o 1º e os
 * seguintes: o executor só pula o passo cujo `quando` é falso e segue para o
 * próximo). O passo recusado fica como veio, e o erro diz qual é.
 */
export function aplicarGuarda<T>(receita: T, compilar?: CompilarExpressao | null): ResultadoDaReceitaGuardada<T> {
  if (!ehObjeto(receita) || !ehObjeto(receita.eventos)) return { ok: true, receita };
  const passos = receita.eventos["contact.created"];
  if (!Array.isArray(passos)) return { ok: true, receita };
  const erros: string[] = [];
  const guardados = passos.map((p, i) => {
    if (!ehObjeto(p)) return p;
    const r = guardarQuando(p.quando, compilar);
    if (!r.ok) {
      erros.push(`eventos.contact.created[${i}].quando: ${(r as { erro: string }).erro}`);
      return p;
    }
    return p.quando === r.quando ? p : { ...p, quando: r.quando };
  });
  const copia = { ...receita, eventos: { ...receita.eventos, "contact.created": guardados } } as T;
  return erros.length ? { ok: false, receita: copia, erros } : { ok: true, receita: copia };
}
