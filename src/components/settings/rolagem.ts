/**
 * A rolagem e o foco entre a entrada das Configurações e a página de um item. A casca não
 * volta ao topo ao trocar de tela: sem isto, o item abriria rolado até onde a pessoa estava
 * na entrada, com o título e o "Configurações" fora da vista. E o link tocado sai da tela
 * junto com a página: o foco cairia no `body`.
 *
 * No computador quem rola é o `<main id="conteudo">` da casca; no celular, a página. Os
 * dois são tratados juntos: o que não rola fica em 0 e não muda nada.
 */

type Rolagem = { main: number; pagina: number };

const principal = () => (typeof document === "undefined" ? null : document.getElementById("conteudo"));
const pagina = () => (typeof document === "undefined" ? null : document.scrollingElement ?? document.documentElement);

function agora(): Rolagem {
  return { main: principal()?.scrollTop ?? 0, pagina: pagina()?.scrollTop ?? 0 };
}

function rolarPara({ main, pagina: naPagina }: Rolagem) {
  const m = principal();
  if (m) m.scrollTop = main;
  const p = pagina();
  if (p) p.scrollTop = naPagina;
}

/** Onde a entrada estava quando a pessoa abriu um item, e qual; a volta usa uma vez só. */
let daEntrada: { rolagem: Rolagem; item: string } | null = null;

/** Ao tocar num item da entrada: guarda onde a entrada estava e o item aberto. */
export function guardarRolagemDaEntrada(item: string) {
  daEntrada = { rolagem: agora(), item };
}

/**
 * Ao abrir a entrada: volta aonde ela estava, se a pessoa saiu dela por um item, e devolve
 * esse item (o foco volta ao cartão dele). Sem volta guardada, null.
 */
export function voltarARolagemDaEntrada(): string | null {
  if (!daEntrada) return null;
  const { rolagem, item } = daEntrada;
  rolarPara(rolagem);
  daEntrada = null;
  return item;
}

/**
 * Põe o foco no elemento só se o foco saiu de cena (caiu no `body` porque o link tocado
 * sumiu) ou está no conteúdo da página. Foco em outro lugar, como a conversa com a
 * assistente, que abre telas enquanto a pessoa escreve, fica onde está.
 */
export function focarSeOFocoSaiu(el: HTMLElement | null) {
  if (!el) return;
  const ativo = document.activeElement;
  const saiu = !ativo || ativo === document.body || !ativo.isConnected;
  if (!saiu && !principal()?.contains(ativo)) return;
  el.focus({ preventScroll: true });
}

/** O id da âncora (`#seguranca` vira `seguranca`); mal escrita, fica como veio. */
function idDaAncora(hash: string) {
  const id = hash.replace(/^#/, "");
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

/** Traz a seção à vista, se ela já está na página. */
function rolarAteASecao(id: string) {
  const secao = document.getElementById(id);
  if (!secao || typeof secao.scrollIntoView !== "function") return false;
  secao.scrollIntoView({ block: "start" });
  return true;
}

/** Por quanto tempo a âncora segue o conteúdo que chega (a lista que carrega acima, o esqueleto). */
export const TETO_DA_ANCORA = 2000;

/** O que a pessoa faz que encerra a espera: ela já escolheu para onde olhar. */
const GESTOS_DA_PESSOA = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * Segue a seção da âncora enquanto o conteúdo chega: a seção pode ainda não existir (a IA
 * mostra o esqueleto antes) ou descer quando o que está acima carrega (a equipe, acima de
 * "Segurança e acesso"). A cada mudança no conteúdo, rola de novo até ela. Para no teto ou
 * quando a pessoa rola, toca ou usa o teclado. Devolve a função que para.
 */
export function seguirAAncora(hash: string, teto = TETO_DA_ANCORA): () => void {
  const id = idDaAncora(hash);
  if (!id || typeof document === "undefined") return () => {};
  rolarAteASecao(id);
  const raiz = principal() ?? document.body;
  const observador = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => rolarAteASecao(id));
  observador?.observe(raiz, { childList: true, subtree: true });
  let parou = false;
  const parar = () => {
    if (parou) return;
    parou = true;
    observador?.disconnect();
    clearTimeout(relogio);
    for (const g of GESTOS_DA_PESSOA) window.removeEventListener(g, parar, true);
  };
  const relogio = setTimeout(parar, teto);
  for (const g of GESTOS_DA_PESSOA) window.addEventListener(g, parar, { capture: true, passive: true });
  return parar;
}

/**
 * Ao abrir um item: a seção da âncora (`#seguranca`, `#demonstracao`), quando ela existe
 * na página; senão, o topo. Com âncora, segue a seção enquanto o conteúdo chega
 * (`seguirAAncora`); devolve a função que para.
 */
export function abrirNoTopoOuNaAncora(hash: string, teto = TETO_DA_ANCORA): () => void {
  const id = idDaAncora(hash);
  if (!id || !document.getElementById(id)) rolarPara({ main: 0, pagina: 0 });
  return seguirAAncora(hash, teto);
}

/** A entrada aberta sem volta guardada (de outra tela, ou pelo "Configurações" de um item aberto direto): o topo. */
export function abrirNoTopo() {
  rolarPara({ main: 0, pagina: 0 });
}

/** Esquece a rolagem guardada: a pessoa saiu das Configurações (e os testes). */
export function esquecerRolagemDaEntrada() {
  daEntrada = null;
}
