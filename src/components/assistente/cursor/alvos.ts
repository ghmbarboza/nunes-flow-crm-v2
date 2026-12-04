/**
 * Os alvos do cursor na tela (docs/spec-assistente-cursor.md, decisão 2): o
 * cursor só clica em elemento marcado com `data-assistente-alvo`, com um nome
 * conhecido (ALVOS ou ALVOS_POR_PREFIXO, em src/lib/assistente/roteiro.ts).
 * Qualquer outro é recusado.
 *
 * Dono: construtor (b), com os testes.
 */
import type { Papel } from "@/components/casca/tour/paradas";
import { visivel } from "@/components/casca/tour/paradas";
import type { Alvos, Roteiro } from "@/lib/assistente/roteiro";
import { ALVOS, ALVOS_POR_PREFIXO, ALVOS_QUE_GRAVAM, ROTA_DAS_CONFIGURACOES, seletorDoAlvo } from "@/lib/assistente/roteiro";
import { TELAS_DO_APP, telaPorId } from "../../../../supabase/functions/_shared/assistente/telas.ts";

/** O atributo que marca o que o cursor pode tocar. */
export const ATRIBUTO_DO_ALVO = "data-assistente-alvo";

/**
 * O atributo da camada da assistente (o painel, a barra e o próprio cursor):
 * clique ou tecla dentro dela não pausa o show, e o executor não tira o foco
 * de lá. Sem isso, digitar "pode" no painel pausaria o show que a pessoa quer
 * que siga. O AplicarNoCampo não leva este atributo: fica na página.
 */
export const ATRIBUTO_DA_CAMADA = "data-assistente-camada";

/**
 * O elemento pode ser tocado pelo cursor.
 *
 * Contrato: true só quando o elemento tem ATRIBUTO_DO_ALVO e o valor é um dos
 * nomes de ALVOS, ou um prefixo de ALVOS_POR_PREFIXO seguido de um id válido:
 * na conversa e na mensagem, um id não vazio (letras, números, "-" e "_"); no
 * menu e no dock, um id de área de TELAS_DO_APP; na aba de Configurações, uma
 * aba de TELAS_DO_APP. null, elemento sem o atributo, valor vazio ou
 * desconhecido dão false. Não olha os pais: o atributo tem que estar no
 * próprio elemento.
 */
export function ehAlvoPermitido(el: Element | null): el is HTMLElement {
  if (!el || el.nodeType !== 1) return false;
  const janela = el.ownerDocument?.defaultView;
  // Só elemento de HTML: um SVG solto não é botão nem campo.
  if (janela && !(el instanceof janela.HTMLElement)) return false;
  return nomeConhecido(el.getAttribute(ATRIBUTO_DO_ALVO));
}

const NOMES = new Set<string>(Object.values(ALVOS));
/** O id depois do prefixo: sem aspas, colchetes nem espaço, para não escapar do seletor. */
const ID_DO_ALVO = /^[A-Za-z0-9_-]+$/;
const SELETOR = /^\[data-assistente-alvo="([^"]*)"\]$/;

// Menu, dock e abas aceitam só o que está no catálogo: um alvo futuro como "menu-sair" não passa.
const AREAS_DO_CATALOGO: ReadonlySet<string> = new Set(TELAS_DO_APP.filter((t) => !t.aba).map((t) => t.id));
const ABAS_DO_CATALOGO: ReadonlySet<string> = new Set(TELAS_DO_APP.flatMap((t) => (t.aba ? [t.aba] : [])));
type RegraDoPrefixo = readonly [prefixo: string, sufixoValido: (sufixo: string) => boolean];
/** Os prefixos do irParaTela: menu, dock e aba, com o sufixo do catálogo. */
const PREFIXOS_DO_CATALOGO: readonly RegraDoPrefixo[] = [
  [ALVOS_POR_PREFIXO.menu, (id) => AREAS_DO_CATALOGO.has(id)],
  [ALVOS_POR_PREFIXO.dock, (id) => AREAS_DO_CATALOGO.has(id)],
  [ALVOS_POR_PREFIXO.abaDasConfiguracoes, (id) => ABAS_DO_CATALOGO.has(id)],
];
const PREFIXOS: readonly RegraDoPrefixo[] = [
  [ALVOS_POR_PREFIXO.conversa, (id) => ID_DO_ALVO.test(id)],
  [ALVOS_POR_PREFIXO.mensagem, (id) => ID_DO_ALVO.test(id)],
  ...PREFIXOS_DO_CATALOGO,
];

const bate = (regras: readonly RegraDoPrefixo[], nome: string) =>
  regras.some(([p, valido]) => nome.startsWith(p) && valido(nome.slice(p.length)));

/** O nome é de menu, dock ou aba, com o sufixo do catálogo (os únicos alvos do irParaTela do membro). */
function alvoDoCatalogo(nome: string | null): boolean {
  return !!nome && bate(PREFIXOS_DO_CATALOGO, nome);
}

/** O nome está em ALVOS, ou é um prefixo conhecido com um sufixo válido para ele. */
function nomeConhecido(nome: string | null): boolean {
  if (!nome) return false;
  if (NOMES.has(nome)) return true;
  return bate(PREFIXOS, nome);
}

/** O nome do alvo de um seletor de seletorDoAlvo, ou null se o seletor é outro. */
function nomeDoSeletor(seletor: string): string | null {
  const achado = SELETOR.exec(seletor);
  if (!achado || seletorDoAlvo(achado[1]) !== seletor) return null;
  return achado[1];
}

/**
 * Os alvos de um passo são todos conhecidos, antes de olhar a tela.
 *
 * Contrato: true só quando a lista não é vazia e cada item é exatamente
 * seletorDoAlvo(nome), com o nome aceito pela mesma regra de ehAlvoPermitido.
 * Id solto ("dock-mais") ou outro seletor dão false.
 */
export function alvosConhecidos(alvos: Alvos): boolean {
  if (!Array.isArray(alvos) || alvos.length === 0) return false;
  return alvos.every((a) => typeof a === "string" && nomeConhecido(nomeDoSeletor(a)));
}

/**
 * O irParaTela do membro: só andar pelo menu e pelas abas até a tela pedida.
 *
 * Contrato: caminho "irParaTela" com uma tela do catálogo que não é soAdmin
 * (senão passo 0, alvos []); todo passo é `ir`, com alvos só de menu-, dock- e
 * config-aba- com o sufixo do catálogo, e a rota é a da tela, ou /settings
 * quando a tela é uma aba (senão o primeiro passo fora, com os alvos dele).
 */
function conferirDoMembro(roteiro: Roteiro): { ok: true } | { ok: false; passo: number; alvos: readonly string[] } {
  if (roteiro?.caminho !== "irParaTela") return { ok: false, passo: 0, alvos: [] };
  const tela = telaPorId(roteiro.tela);
  // A rota /settings/* é só de administrador: a recusa vale mesmo que o roteiro chegue montado por fora.
  if (!tela || tela.soAdmin) return { ok: false, passo: 0, alvos: [] };
  const passos: readonly unknown[] = Array.isArray(roteiro.passos) ? roteiro.passos : [];
  for (let i = 0; i < passos.length; i++) {
    const passo = passos[i] as { tipo?: unknown; rota?: unknown; alvos?: unknown };
    const alvos = Array.isArray(passo?.alvos) ? (passo.alvos as readonly string[]) : [];
    if (passo?.tipo !== "ir") return { ok: false, passo: i, alvos };
    // /settings só é caminho para uma aba de Configurações: numa área, a rota é a dela.
    const rotaValida = passo.rota === tela.caminho || (!!tela.aba && passo.rota === ROTA_DAS_CONFIGURACOES);
    if (!rotaValida) return { ok: false, passo: i, alvos };
    if (!alvosConhecidos(alvos) || !alvos.every((a) => alvoDoCatalogo(nomeDoSeletor(a)))) return { ok: false, passo: i, alvos };
  }
  return { ok: true };
}

/**
 * Confere o roteiro inteiro antes do primeiro passo. O executor roda só com
 * `ok`; senão devolve "alvoRecusado" com o passo e os alvos, sem mexer na tela.
 *
 * Contrato: o membro só roda o irParaTela que passa em conferirDoMembro. Para
 * os dois papéis, recusa o primeiro passo com alvos que não passam em
 * alvosConhecidos e o primeiro passo ir, clicar ou passar com um alvo de
 * ALVOS_QUE_GRAVAM (eles só valem em pararNoAplicar).
 */
export function conferirRoteiro(
  roteiro: Roteiro, papel: Papel,
): { ok: true } | { ok: false; passo: number; alvos: readonly string[] } {
  // O membro só pode ser levado a uma tela; os shows que mexem na IA são de administrador.
  if (papel !== "admin") {
    const doMembro = conferirDoMembro(roteiro);
    if (!doMembro.ok) return doMembro;
  }
  const passos = roteiro?.passos ?? [];
  for (let i = 0; i < passos.length; i++) {
    const passo = passos[i];
    if (passo.tipo === "legenda" || passo.tipo === "esperarProposta") continue;
    const alvos = passo.alvos;
    if (!alvosConhecidos(alvos)) return { ok: false, passo: i, alvos: alvos ?? [] };
    // O que grava só vale no pararNoAplicar, onde o cursor aponta e a pessoa decide.
    // Mais estrito que "ir, clicar ou passar": selecionar, digitar ou marcar num botão que grava também não faz sentido.
    if (passo.tipo !== "pararNoAplicar" && alvos.some((a) => ALVOS_QUE_GRAVAM.has(nomeDoSeletor(a) ?? ""))) {
      return { ok: false, passo: i, alvos };
    }
  }
  return { ok: true };
}

/**
 * O alvo do passo na tela.
 *
 * Contrato: em ordem de preferência, o primeiro elemento visível (a regra
 * `visivel` do tour) e permitido (ehAlvoPermitido) entre todos os que batem
 * com cada alvo (seletor quando começa com "[", id nos outros); achado sem o
 * atributo (ou com nome desconhecido) dá null, como se não existisse. Lista
 * vazia dá null.
 *
 * Olha todos os que batem, não só o primeiro: no celular, a caixa de entrada
 * monta duas cópias de cada bolha, e a do computador fica escondida antes.
 */
export function acharAlvoDoPasso(alvos: Alvos, doc: Document = document): HTMLElement | null {
  if (!alvos || alvos.length === 0) return null;
  for (const alvo of alvos) {
    const achados: Element[] = alvo.startsWith("[")
      ? Array.from(doc.querySelectorAll(alvo))
      : [doc.getElementById(alvo)].filter((el): el is HTMLElement => el !== null);
    const el = achados.find((a) => ehAlvoPermitido(a) && visivel(a));
    if (el) return el as HTMLElement;
  }
  return null;
}

/**
 * O evento veio da pessoa (teclado ou mouse de verdade), e não de um script:
 * só ele pausa o show. Fica aqui, separado, para os testes do executor
 * poderem simular a pessoa (no jsdom, isTrusted é sempre false).
 */
export function eventoDaPessoa(e: Event): boolean {
  return e.isTrusted === true;
}
