/**
 * Reconhecer um segredo colado (chave de acesso, token, Client ID e Secret)
 * no meio do que a pessoa escreveu, para ele nunca aparecer em claro na
 * conversa nem virar o nome de um sistema. Puro: serve ao campo da conversa
 * (`components/conversa/Compositor`) e ao roteiro da conexão.
 */

/** O que aparece no lugar de um segredo. */
export const MASCARA_DO_SEGREDO = "••••••••";

/** Um link (https://…, http://…, www.…). */
const LINKS = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;

/** Os pedaços que podem ser segredo: letras, números e `_ . + / = -`, juntos (com o `$` do começo, como na chave do Asaas). */
const PEDACOS = /\$?[A-Za-z0-9_.+/=-]+/g;

/** Cara de endereço sem `https://` ("api.bling.com.br/Api/v3"): não é segredo. */
const DOMINIO = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/|$)/i;

/** Pontuação de frase no fim de um pedaço ("…123." no fim da frase). Nunca `= - _ + /`, que fazem parte de chave. */
const FIM_DE_FRASE = /[.]+$/;

/** Uma data ou uma hora ("12/10/2026", "12.10", "2026-10-12", "2026-10-12T13:43", "13:43"): nunca é a chave, nem depois de "chave:". */
export const DATA_OU_HORA = /^(?:\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?|\d{4}[/.-]\d{1,2}[/.-]\d{1,2}(?:T\d{1,2}:\d{2}(?::\d{2})?)?|\d{1,2}:\d{2}(?::\d{2})?)$/i;

/**
 * O pedaço (sem espaço) parece um segredo? Duas formas, as duas compridas:
 * 10 ou mais dígitos seguidos (a "App Key" do Omie), ou 16 ou mais caracteres
 * de chave (letras, números, `-`, `_`, `.`, `+`, `/`, `=`) com letra e número
 * misturados. Nome de sistema ("Bling", "ERP 2024", "Sankhya") e endereço
 * ("api.bling.com.br/Api/v3") nunca chegam lá. Na dúvida, esconde: um nome
 * escondido sem querer só faz a conversa perguntar de novo, e uma chave à
 * vista não tem volta.
 */
export function pareceSegredo(pedaco: string): boolean {
  const cru = pedaco.trim();
  if (!cru || /\s/.test(cru) || /^(?:https?:\/\/|www\.)/i.test(cru) || DOMINIO.test(cru)) return false;
  // O "$" do começo é da chave (Asaas), mas não conta para o tamanho nem para a forma.
  const t = cru.startsWith("$") ? cru.slice(1) : cru;
  if (/^\d{10,}$/.test(t)) return true;
  if (!/^[A-Za-z0-9_.+/=-]+$/.test(t)) return false;
  if (t.length >= 16 && /[A-Za-z]/.test(t) && /\d/.test(t)) return true;
  // Só letras, mas com cara de sorteio: 20 ou mais, maiúsculas e minúsculas misturadas (palavra não chega lá).
  if (!/^[A-Za-z]{20,}$/.test(t)) return false;
  const maiusculas = (t.match(/[A-Z]/g)?.length ?? 0) / t.length;
  return maiusculas >= 0.25 && maiusculas <= 0.75;
}

/** Um endereço sem `https://` ("erp.tiny.com.br") ou um e-mail: nunca é a chave, nem colado sozinho. */
export function pareceEnderecoOuEmail(pedaco: string): boolean {
  const t = pedaco.trim();
  return DOMINIO.test(t) || /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(t);
}

/**
 * Um número que tem cara de telefone, CPF ou CNPJ: só dígitos, com 10, 11 ou
 * 14 dígitos, ou 12 e 13 começando com 55 (o telefone com o código do Brasil).
 * Ele é escondido na conversa (na dúvida, esconde), mas nunca vira a chave
 * sozinho: só no campo da chave, quando ele mesmo cola.
 */
export function pareceDocumentoOuTelefone(pedaco: string): boolean {
  const t = pedaco.trim();
  if (!/^\d+$/.test(t)) return false;
  return t.length === 10 || t.length === 11 || t.length === 14 || ((t.length === 12 || t.length === 13) && t.startsWith("55"));
}

/**
 * O segredo de um pedaço, ou null. `nome=valor` ("token=…", "OMIE_APP_KEY=…")
 * vale pelo valor; o ponto de fim de frase sai. O resto do pedaço fica como
 * veio (`==` do fim, `-` e `_` nas pontas são da chave).
 */
function segredoDoPedaco(cru: string): string | null {
  const atribuicao = /^[A-Za-z_][\w-]*=(.+)$/.exec(cru);
  if (atribuicao && pareceSegredo(atribuicao[1].replace(FIM_DE_FRASE, ""))) return atribuicao[1].replace(FIM_DE_FRASE, "");
  const t = cru.replace(FIM_DE_FRASE, "");
  return pareceSegredo(t) ? t : null;
}

/** Os segredos de um texto sem link, na ordem, sem repetir. */
function segredosSemLink(texto: string, achados: string[]): void {
  for (const m of texto.matchAll(PEDACOS)) {
    const s = segredoDoPedaco(m[0]);
    if (s) {
      if (!achados.includes(s)) achados.push(s);
      continue;
    }
    // Um endereço sem https ("api.x.com/v1/<chave>/clientes"): o segredo pode estar num trecho do caminho.
    if (m[0].includes("/")) {
      for (const trecho of m[0].split("/")) {
        const t = segredoDoPedaco(trecho);
        if (t && !ehNomeDeTrecho(t) && !achados.includes(t)) achados.push(t);
      }
    }
  }
}

/**
 * Os pedaços de um link colado: o link vai até a primeira vírgula, `|` ou `;`
 * (uma chave grudada depois dele não entra no link).
 */
export function cortarLink(cru: string): { link: string; resto: string } {
  const i = cru.search(/[,|;]/);
  return i < 0 ? { link: cru, resto: "" } : { link: cru.slice(0, i), resto: cru.slice(i + 1) };
}

/**
 * Um trecho do caminho com cara de nome ("get-api-v2-clients-id", um UUID):
 * palavras curtas ligadas por `-`, `_` ou `.`. Nos manuais isso é comum, e um
 * trecho assim nunca é tomado por chave.
 */
const ehNomeDeTrecho = (t: string) => /[-_.]/.test(t) && t.split(/[-_.]/).every((p) => p.length <= 12);

/** Os trechos do caminho de um link que parecem segredo ("/v1/<chave>/clientes"), como vieram no link. */
export function segredosNoCaminho(link: string): string[] {
  const semEsquema = link.replace(/^https?:\/\//i, "");
  const fim = semEsquema.search(/[?#]/);
  const trechos = (fim < 0 ? semEsquema : semEsquema.slice(0, fim)).split("/").slice(1);
  const achados: string[] = [];
  for (const trecho of trechos) {
    let lido = trecho;
    try { lido = decodeURIComponent(trecho); } catch { /* fica como veio */ }
    if (pareceSegredo(lido) && !ehNomeDeTrecho(lido) && !achados.includes(trecho)) achados.push(trecho);
  }
  return achados;
}

/**
 * Os segredos de um link, como vieram nele: os trechos do caminho, a senha do
 * usuário (`https://usuario:<chave>@site`), e os valores (ou os nomes, quando
 * não há `=`) da consulta (`?token=…`) e do fragmento (`#access_token=…`).
 */
export function segredosNoLink(link: string): string[] {
  const achados = segredosNoCaminho(link);
  const usuario = /^(?:https?:\/\/)?([^/?#@\s]+)@/i.exec(link);
  if (usuario) {
    for (const parte of usuario[1].split(":")) if (pareceSegredo(parte) && !achados.includes(parte)) achados.push(parte);
  }
  const i = link.search(/[?#]/);
  if (i < 0) return achados;
  for (const par of link.slice(i + 1).split(/[?&#]/)) {
    const valor = par.includes("=") ? par.slice(par.indexOf("=") + 1) : par.replace(/^\/+/, "");
    let lido = valor;
    try { lido = decodeURIComponent(valor); } catch { /* fica como veio */ }
    if (pareceSegredo(lido) && !achados.includes(valor)) achados.push(valor);
  }
  return achados;
}

/**
 * Os segredos que ele mandou, na ordem em que aparecem, sem repetir: é o que a
 * conversa guarda como chave. Acha o segredo também dentro de aspas e chaves
 * (`{"token":"…"}`), grudado depois de um link e na consulta de um link.
 */
export function segredosDoTexto(texto: string): string[] {
  const achados: string[] = [];
  let semLinks = texto;
  for (const m of texto.matchAll(LINKS)) {
    const { link, resto } = cortarLink(m[0]);
    for (const s of segredosNoLink(link)) {
      let lido = s;
      try { lido = decodeURIComponent(s); } catch { /* fica como veio */ }
      if (!achados.includes(lido)) achados.push(lido);
    }
    semLinks = semLinks.split(m[0]).join(` ${resto} `);
  }
  segredosSemLink(semLinks, achados);
  // "a chave é ab12cd34ef": logo depois de "chave", "token", "key" ou "senha", a chave curta também vale.
  for (const m of semLinks.matchAll(DEPOIS_DE_CHAVE)) {
    const t = m[1].replace(FIM_DE_FRASE, "");
    const nucleo = t.startsWith("$") ? t.slice(1) : t;
    // "validade da chave: 12/10/2026" fala da chave, mas a data não é ela.
    if (nucleo.length < 8 || /^\p{L}+$/u.test(nucleo) || DATA_OU_HORA.test(nucleo) || pareceEnderecoOuEmail(t) || !/^[A-Za-z0-9_.+/=-]+$/.test(nucleo)) continue;
    if (!achados.includes(t)) achados.push(t);
  }
  // Na ordem em que aparecem (a primeira parte da chave vem primeiro).
  const onde = (c: string) => { const i = texto.indexOf(c); return i < 0 ? -1 : i; };
  return achados.sort((a, b) => onde(a) - onde(b));
}

/** O bloco logo depois de "chave", "token", "key", "senha" ou "secret" (com ":", "=" ou "é"). */
const DEPOIS_DE_CHAVE = /(?:^|[^\p{L}])(?:chave|token|key|senha|secret)(?:\s+de\s+acesso)?\s*(?:[:=]|(?:é|eh|era)(?=\s))?\s*(\$?[^\s,;|"'<>]+)/giu;

/**
 * O texto com cada segredo trocado pela máscara: é o que a conversa mostra do
 * que ele mandou. `chaves`: as que a conversa já guardou na memória, mascaradas
 * também (mesmo curtas). Os mais compridos primeiro: um segredo nunca é
 * cortado por outro que cabe dentro dele.
 */
export function mascararSegredos(texto: string, chaves: readonly string[] = []): string {
  const todos = new Set<string>([...chaves.filter((c) => c.length >= 4), ...segredosDoTexto(texto)]);
  for (const m of texto.matchAll(LINKS)) for (const s of segredosNoLink(cortarLink(m[0]).link)) todos.add(s);
  let saida = texto;
  for (const s of [...todos].sort((a, b) => b.length - a.length)) saida = saida.split(s).join(MASCARA_DO_SEGREDO);
  return saida;
}

/**
 * O campo deve esconder o que está escrito? Sempre que há um segredo no meio
 * (`mascararSegredos` muda o texto). No campo da chave (`campoDaChave`), também
 * quando é um bloco só, sem espaço, com 8 ou mais caracteres que não são só
 * letras: a chave curta e a senha com símbolo ("P@ssw0rd!"). Palavras e
 * frases ("o que é isso?", "não achei") ficam à vista.
 */
export function deveEsconder(valor: string, { campoDaChave = false }: { campoDaChave?: boolean } = {}): boolean {
  if (!valor.trim()) return false;
  if (mascararSegredos(valor) !== valor) return true;
  const t = valor.trim();
  return campoDaChave && !/\s/.test(t) && t.length >= 8 && !/^\p{L}+$/u.test(t);
}
