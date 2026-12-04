// Manual de conexão: ler a página que o dono colou e procurar o manual de um
// sistema na web (jornada "conectar o sistema da empresa", integration-studio
// `procurar_manual`).
//
// Módulo puro: `fetch` e a chave da Anthropic entram por parâmetro, então o
// mesmo código roda no vitest (src/lib/studio.manual.test.ts) com um fetch
// falso e na function com o de verdade.
//
// Regras de rede (`_shared/rede.ts`, as mesmas do executor de receitas): só
// https, nunca endereço interno, nem pelo nome (DNS, quando a function passa o
// resolvedor) nem depois de um redirecionamento; até 2 MB; 15 s por página.
// HTML vira texto. Nunca inventa documento: só volta o que foi lido de verdade.
//
// Busca na web (E-5): só são lidas as páginas cujo domínio tem o nome do
// sistema (o site do próprio fabricante); blog, fórum e site de terceiros
// ficam de fora, porque a receita só pode usar o endereço do manual lido.

import { limiteComFolga } from "./modelosDeIA.ts";
import { conferirDns, conferirEndereco, enderecoBloqueado, type ResolverDns } from "./rede.ts";
import { hostDoSistema, textoDaResposta } from "./studio.ts";

export { conferirEndereco, enderecoBloqueado };
export type { ResolverDns };

export interface DocumentoDoManual {
  nome: string;
  texto: string;
  url?: string;
}

export type ResultadoDaProcura = {
  ok: true;
  encontrado: boolean;
  documentos: DocumentoDoManual[];
  /** Por que não achou (para o log; a conversa não mostra). */
  erro?: string;
};

export interface DepsDoManual {
  fetch: typeof fetch;
  /** A chave Anthropic da fila da org (a da org ou a do projeto); null: sem busca na web. */
  chaveAnthropic: string | null;
  /** O modelo da Anthropic que faz a busca. */
  modelo: string;
  /** DNS (A e AAAA) para recusar nome que aponta para rede interna; a function liga a `Deno.resolveDns`. Sem ele: passa e registra. */
  resolverDns?: ResolverDns | null;
}

export const MAX_PAGINA_BYTES = 2 * 1024 * 1024;
export const TIMEOUT_PAGINA_MS = 15_000;
export const TIMEOUT_BUSCA_MS = 90_000;
export const MAX_REDIRECIONAMENTOS = 5;
/** Páginas lidas depois da busca na web (ao mesmo tempo). */
export const MAX_PAGINAS_DA_BUSCA = 4;
/** Prazo total da leitura das páginas da busca (elas são lidas ao mesmo tempo, 15 s cada no máximo). */
export const PRAZO_PAGINAS_DA_BUSCA_MS = 30_000;
/** Texto total que a busca devolve (o `analisar` aceita até 600 mil caracteres). */
export const MAX_TEXTO_DA_BUSCA = 400_000;
/** Página com menos texto que isto não serve (provavelmente carregada por script). */
export const MIN_TEXTO_PAGINA = 200;
export const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

/** Sinal de tempo limite (o jsdom dos testes não tem AbortSignal.timeout; o Deno tem). */
function prazo(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined;
}

// ---------------------------------------------------------------------------
// Ler uma página
// ---------------------------------------------------------------------------

/** Lê o corpo até `max` bytes; passou disso, null. */
async function corpoLimitado(resp: Response, max: number): Promise<string | null> {
  const tamanho = Number(resp.headers.get("content-length") ?? 0);
  if (tamanho > max) return null;
  if (!resp.body) {
    const t = await resp.text();
    return new TextEncoder().encode(t).length > max ? null : t;
  }
  const leitor = resp.body.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await leitor.cancel().catch(() => {});
      return null;
    }
    pedacos.push(value);
  }
  const tudo = new Uint8Array(total);
  let i = 0;
  for (const p of pedacos) { tudo.set(p, i); i += p.byteLength; }
  return new TextDecoder("utf-8").decode(tudo);
}

function nomeDaPagina(u: URL, texto: string): string {
  const titulo = texto.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const ultimo = u.pathname.split("/").filter(Boolean).pop();
  return (titulo || (ultimo ? `${u.hostname}/${ultimo}` : u.hostname)).slice(0, 80);
}

/**
 * Lê uma página do manual. Segue até 5 redirecionamentos, conferindo cada
 * endereço (um link público não pode levar a um endereço interno).
 */
export async function lerPaginaDoManual(
  url: string,
  deps: Pick<DepsDoManual, "fetch" | "resolverDns">,
): Promise<{ ok: true; doc: DocumentoDoManual } | { ok: false; erro: string }> {
  let alvo = conferirEndereco(url);
  if (!alvo.ok) return { ok: false, erro: (alvo as { erro: string }).erro };
  for (let saltos = 0; ; saltos++) {
    const u = alvo.url;
    const dns = await conferirDns(u.hostname, deps.resolverDns);
    if (!dns.ok) return { ok: false, erro: (dns as { erro: string }).erro };
    let resp: Response;
    try {
      resp = await deps.fetch(u.toString(), {
        headers: { "Accept": "text/html, text/markdown, text/plain, application/json, application/yaml, */*;q=0.5", "User-Agent": "FlowCRM-Studio/1.0" },
        redirect: "manual",
        signal: prazo(TIMEOUT_PAGINA_MS),
      });
    } catch (err) {
      const expirou = err instanceof Error && err.name === "TimeoutError";
      return { ok: false, erro: expirou ? `${u.hostname} demorou mais de 15 s.` : `Não deu para ler ${u.hostname}.` };
    }
    if (resp.status >= 300 && resp.status < 400) {
      const destino = resp.headers.get("location");
      if (!destino || saltos >= MAX_REDIRECIONAMENTOS) return { ok: false, erro: `${u.hostname} redirecionou demais.` };
      let proximo: string;
      try { proximo = new URL(destino, u).toString(); } catch { return { ok: false, erro: `${u.hostname} redirecionou para um endereço inválido.` }; }
      alvo = conferirEndereco(proximo);
      if (!alvo.ok) return { ok: false, erro: (alvo as { erro: string }).erro };
      continue;
    }
    if (!resp.ok) return { ok: false, erro: `${u.hostname} respondeu ${resp.status}.` };
    let corpo: string | null;
    try { corpo = await corpoLimitado(resp, MAX_PAGINA_BYTES); } catch { return { ok: false, erro: `Não deu para ler ${u.hostname}.` }; }
    if (corpo === null) return { ok: false, erro: `${u.hostname}: página maior que 2 MB.` };
    const texto = textoDaResposta(corpo, resp.headers.get("content-type"));
    if (texto.length < MIN_TEXTO_PAGINA) return { ok: false, erro: `${u.hostname}: a página veio quase vazia.` };
    return { ok: true, doc: { nome: nomeDaPagina(u, texto), texto, url: u.toString() } };
  }
}

// ---------------------------------------------------------------------------
// Busca na web (ferramenta de busca do servidor da Anthropic)
// ---------------------------------------------------------------------------

export function promptDaBusca(sistemaNome: string): string {
  return `Procure na web o manual oficial da API (documentação para desenvolvedores) do sistema de gestão "${sistemaNome}".
Prefira a documentação oficial publicada pelo próprio fabricante do sistema (o site dele, o portal de desenvolvedores dele). Evite blogs, fóruns, vídeos e sites de terceiros.
Interessam as páginas que explicam: como autenticar (chave de acesso, token), como listar clientes e produtos (com estoque e preço) e como criar um pedido de venda e um cliente.
Não invente endereços: use só os que a busca mostrou.
Responda SOMENTE com um JSON: { "urls": ["<até 4 endereços https, do mais útil para o menos útil>"] }. Se não achou a documentação oficial: { "urls": [] }.`;
}

export function pedidoDeBusca(sistemaNome: string, modelo: string): Record<string, unknown> {
  return {
    model: modelo,
    // A resposta cabe em 2 mil tokens; a folga é do raciocínio, que conta no
    // mesmo limite (sem ela, o modelo podia parar antes de escolher as páginas).
    max_tokens: limiteComFolga(2_000),
    tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }],
    messages: [{ role: "user", content: promptDaBusca(sistemaNome) }],
  };
}

function ehObjeto(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function jsonDoTexto(texto: string): Record<string, unknown> | null {
  const limpo = texto.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const i = limpo.indexOf("{");
  const f = limpo.lastIndexOf("}");
  if (i === -1 || f <= i) return null;
  try {
    const v = JSON.parse(limpo.slice(i, f + 1));
    return ehObjeto(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Os endereços da resposta da Anthropic: os que o modelo escolheu (no texto
 * final) só valem se apareceram nos resultados da busca; depois, os outros
 * resultados. Nada que a busca não mostrou entra.
 */
export function urlsDaBusca(resposta: unknown): { escolhidas: string[]; resultados: string[] } {
  const blocos = ehObjeto(resposta) && Array.isArray(resposta.content) ? resposta.content : [];
  const resultados: string[] = [];
  const escolhidasNoTexto: string[] = [];
  for (const b of blocos) {
    if (!ehObjeto(b)) continue;
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content) if (ehObjeto(r) && typeof r.url === "string") resultados.push(r.url);
    }
    if (b.type === "text" && typeof b.text === "string") {
      const j = jsonDoTexto(b.text);
      if (j && Array.isArray(j.urls)) escolhidasNoTexto.push(...j.urls.filter((x): x is string => typeof x === "string"));
      if (Array.isArray(b.citations)) {
        for (const c of b.citations) if (ehObjeto(c) && typeof c.url === "string") resultados.push(c.url);
      }
    }
  }
  const vistos = new Set(resultados.map(chaveDaUrl));
  const escolhidas = unicas(escolhidasNoTexto.filter((u) => vistos.has(chaveDaUrl(u))));
  return { escolhidas, resultados: unicas(resultados) };
}

function chaveDaUrl(u: string): string {
  try {
    const x = new URL(u.trim());
    x.hash = "";
    return x.toString().replace(/\/$/, "");
  } catch {
    return u.trim();
  }
}

function unicas(urls: string[]): string[] {
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const u of urls) {
    const k = chaveDaUrl(u);
    if (vistos.has(k)) continue;
    vistos.add(k);
    saida.push(u.trim());
  }
  return saida;
}

/**
 * As páginas que podem ser lidas, em ordem: só as do site do próprio sistema
 * (o domínio registrável tem o nome do sistema, `hostDoSistema`), as
 * escolhidas pelo modelo antes dos outros resultados. As de terceiros ficam
 * de fora (E-5). Só https e endereço público.
 */
export function ordenarUrls(escolhidas: string[], resultados: string[], sistemaNome: string): string[] {
  return unicas([...escolhidas, ...resultados])
    .filter((u) => conferirEndereco(u).ok)
    .filter((u) => hostDoSistema(new URL(u.trim()).hostname, sistemaNome));
}

/**
 * `procurar_manual`. Com `url`: só lê essa página. Sem `url`: busca na web
 * pela Anthropic (só com chave Anthropic na fila da org) e lê as páginas
 * achadas. Nunca lança por falha de rede da busca: devolve `encontrado: false`.
 */
export async function procurarManual(
  p: { sistema_nome: string; url?: string | null },
  deps: DepsDoManual,
): Promise<ResultadoDaProcura> {
  if (p.url) {
    const r = await lerPaginaDoManual(p.url, deps);
    return r.ok ? { ok: true, encontrado: true, documentos: [r.doc] } : { ok: true, encontrado: false, documentos: [], erro: (r as { erro: string }).erro };
  }
  const nome = p.sistema_nome.trim();
  if (!nome) return { ok: true, encontrado: false, documentos: [], erro: "Sem o nome do sistema." };
  if (!deps.chaveAnthropic) return { ok: true, encontrado: false, documentos: [], erro: "Sem chave Anthropic para buscar na web." };

  let resposta: unknown;
  try {
    const resp = await deps.fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: { "x-api-key": deps.chaveAnthropic, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(pedidoDeBusca(nome, deps.modelo)),
      signal: prazo(TIMEOUT_BUSCA_MS),
    });
    if (!resp.ok) return { ok: true, encontrado: false, documentos: [], erro: `A busca respondeu ${resp.status}.` };
    resposta = await resp.json();
  } catch (err) {
    return { ok: true, encontrado: false, documentos: [], erro: `A busca falhou: ${err instanceof Error ? err.message.slice(0, 120) : "erro"}` };
  }

  const { escolhidas, resultados } = urlsDaBusca(resposta);
  const candidatas = ordenarUrls(escolhidas, resultados, nome).slice(0, MAX_PAGINAS_DA_BUSCA);
  // D-3: as páginas são lidas ao mesmo tempo, com um prazo total; a que não
  // chegou no prazo fica de fora. A ordem dos documentos é a das candidatas.
  const lidas = await Promise.all(candidatas.map((url) => comPrazo(lerPaginaDoManual(url, deps), PRAZO_PAGINAS_DA_BUSCA_MS)));
  const documentos: DocumentoDoManual[] = [];
  let total = 0;
  for (const r of lidas) {
    if (!r || !r.ok || total >= MAX_TEXTO_DA_BUSCA) continue;
    const texto = r.doc.texto.slice(0, MAX_TEXTO_DA_BUSCA - total);
    total += texto.length;
    documentos.push({ ...r.doc, texto });
  }
  return documentos.length
    ? { ok: true, encontrado: true, documentos }
    : { ok: true, encontrado: false, documentos: [], erro: candidatas.length ? "Nenhuma página achada deu para ler." : "A busca não achou a documentação do próprio sistema." };
}

/** A promessa, ou null se ela não terminar no prazo. */
async function comPrazo<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<null>((r) => { timer = setTimeout(() => r(null), ms); })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
