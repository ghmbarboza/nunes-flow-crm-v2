// Normalização usada pela sincronização das conexões (módulo puro).
//
// Sem Deno e sem Supabase: roda na function `conexao` e no vitest.

/** `\u0000` (o banco não guarda) e os outros caracteres de controle. */
// deno-lint-ignore no-control-regex
// eslint-disable-next-line no-control-regex
const CONTROLES = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/**
 * Texto sem `\u0000` e sem caracteres de controle (o `\u0000` derruba o
 * insert e não cabe em jsonb). Tab e quebra de linha ficam.
 */
export function semControles(t: string): string {
  return t.replace(CONTROLES, "");
}

/** Cópia do valor com toda string passada por `semControles` (o cursor da leitura vai para jsonb). */
export function limparControles<T>(v: T): T {
  if (typeof v === "string") return semControles(v) as T;
  if (Array.isArray(v)) return v.map(limparControles) as T;
  if (ehObjeto(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[semControles(k)] = limparControles(x);
    return out as T;
  }
  return v;
}

/** Texto sem pontas e sem caracteres de controle, ou null quando vazio ou não é texto/número. */
export function texto(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return null;
  const t = semControles(v).trim();
  return t ? t : null;
}

/** E-mail em minúsculas e sem pontas; null quando não parece e-mail. */
export function normalizarEmail(v: unknown): string | null {
  const t = texto(v)?.toLowerCase() ?? null;
  if (!t) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? t : null;
}

/** Só os dígitos. */
export function digitos(v: unknown): string {
  return typeof v === "string" || typeof v === "number" ? String(v).replace(/\D+/g, "") : "";
}

/**
 * Telefone nacional (sem o 55 do Brasil): DDD + número, 10 ou 11 dígitos.
 * Aceita com ou sem 55, com ou sem formatação. Null quando não tem pelo menos
 * 10 dígitos.
 */
export function telefoneNacional(v: unknown): string | null {
  let d = digitos(v);
  // Zero de discagem ("011 99999-8888") sai.
  if (d.length >= 11 && d.startsWith("0")) d = d.replace(/^0+/, "");
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length < 10) return null;
  // Mais longo que um número brasileiro: fica com os últimos 11.
  return d.length > 11 ? d.slice(-11) : d;
}

/** Telefone para gravar no CRM: 55 + DDD + número (mesmo formato do whatsapp_phone). */
export function telefoneParaGravar(v: unknown): string | null {
  const n = telefoneNacional(v);
  return n ? `55${n}` : null;
}

/** Celular brasileiro (11 dígitos nacionais com 9 depois do DDD): o que pode ir em whatsapp_phone. */
export function ehCelular(nacional: string | null): boolean {
  return !!nacional && nacional.length === 11 && nacional[2] === "9";
}

/**
 * Os dois telefones são o mesmo? Compara os últimos 10 dígitos e, quando os
 * dois têm 11 (celular com o 9), os últimos 11.
 */
export function mesmoTelefone(a: unknown, b: unknown): boolean {
  const na = telefoneNacional(a);
  const nb = telefoneNacional(b);
  if (!na || !nb) return false;
  if (na.slice(-10) !== nb.slice(-10)) return false;
  if (na.length >= 11 && nb.length >= 11) return na.slice(-11) === nb.slice(-11);
  return true;
}

/** Os últimos 10 dígitos, usados na busca por "termina com" no banco. */
export function finalDoTelefone(v: unknown): string | null {
  const n = telefoneNacional(v);
  return n ? n.slice(-10) : null;
}

/** Nome comparado como o `ilike` do banco: só sem pontas, espaços juntados e sem diferença de maiúsculas (acento conta). */
export function chaveDeNome(v: unknown): string | null {
  const t = texto(v);
  return t ? t.replace(/\s+/g, " ").toLocaleLowerCase("pt-BR") : null;
}

/**
 * Valor para um `ilike` exato: `\`, `%` e `_` escapados, para o nome do
 * produto não virar padrão ("50%_off" só casa com "50%_off"). O `*` vira `_`
 * (um caractere qualquer): o PostgREST troca `*` por `%` em like/ilike, mesmo
 * entre aspas, e um produto chamado "*" traria a org inteira. O núcleo confere
 * o valor exato depois.
 */
export function escaparIlike(v: string): string {
  return v.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\*/g, "_");
}

/**
 * Padrão do `ilike` por nome: o valor escapado, cada sequência de espaços
 * vira `%` e há um `%` no fim ("Pão  de açúcar " no CRM casa com "Pão de
 * açúcar"). O núcleo filtra pelo `chaveDeNome` depois.
 */
export function padraoDeNome(v: string): string {
  return `${escaparIlike(v.trim()).replace(/\s+/g, "%")}%`;
}

/** Primeiro nome e o resto. */
export function separarNome(nome: string): { first_name: string; last_name: string | null } {
  const partes = nome.trim().split(/\s+/);
  const first = partes.shift() ?? "";
  return { first_name: first, last_name: partes.length ? partes.join(" ") : null };
}

/**
 * O nome do contato está "vazio" para o CRM? Vazio, ou só o telefone que o
 * WhatsApp pôs no lugar do nome ("+55 11 99999-8888").
 */
export function nomeVazio(first: unknown, last: unknown): boolean {
  const junto = `${texto(first) ?? ""} ${texto(last) ?? ""}`.trim();
  if (!junto) return true;
  return /^[\d\s()+\-.]+$/.test(junto);
}

/** Tamanho em bytes do JSON, como as functions medem (TextEncoder). */
export function bytesDoJson(v: unknown): number {
  return new TextEncoder().encode(JSON.stringify(v)).length;
}

/** Corta em `max` caracteres sem quebrar um caractere no meio. */
export function cortar(t: string, max: number): string {
  const cps = Array.from(t);
  return cps.length <= max ? t : cps.slice(0, max).join("");
}

/** Divide em blocos de `tamanho`. */
export function emBlocos<T>(lista: readonly T[], tamanho: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < lista.length; i += tamanho) out.push(lista.slice(i, i + tamanho));
  return out;
}

/** Objeto simples (não lista, não null). */
export function ehObjeto(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
