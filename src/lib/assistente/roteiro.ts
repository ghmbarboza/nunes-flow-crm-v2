/**
 * O roteiro do cursor da assistente (docs/spec-assistente-cursor.md): a lista
 * de passos que o cursor faz na tela. Puro, sem DOM e sem React: o roteiro é
 * montado aqui e quem anda, clica e digita é o executor
 * (src/components/assistente/cursor/useRoteiro.ts).
 *
 * O modelo nunca escolhe onde clicar: cada caminho tem um roteiro fixo no
 * código, e os alvos são só os nomes de ALVOS, marcados na tela com
 * `data-assistente-alvo`.
 *
 * Dono: as funções deste arquivo são do construtor (a), com os testes delas.
 */
import { naTela, type TelaDoApp } from "../../../supabase/functions/_shared/assistente/telas.ts";
import {
  PROPOSTA_VENCE_EM_MS, temMudancaParaAplicar, type FatoSugerido, type PropostaAssistente,
} from "@/lib/assistente/propostas";
import type { LinhaDoDiff } from "@/lib/diffDeLinhas";

// --- Os alvos ---------------------------------------------------------------------------------

/**
 * O valor de `data-assistente-alvo` de cada elemento que o cursor pode tocar.
 * Um nome fora daqui (ou fora de ALVOS_POR_PREFIXO) é recusado pelo executor.
 */
export const ALVOS = {
  /** O "Configurações" do menu lateral (computador). */
  menuConfiguracoes: "menu-configuracoes",
  /** O "Configurações" do dock (celular), quando está no dock. */
  dockConfiguracoes: "dock-configuracoes",
  /** O "WhatsApp" do menu lateral e do dock. */
  menuWhatsapp: "menu-whatsapp",
  dockWhatsapp: "dock-whatsapp",
  /** O "Mais" do dock. O `ir` não clica nele: sem o item à vista, navega pela rota. */
  dockMais: "dock-mais",
  /** O cartão "IA" da entrada das Configurações (src/components/settings/EntradaDasConfiguracoes.tsx). */
  abaIa: "config-aba-ia",
  /** As abas da tela de IA (src/components/settings/AISettings.tsx). */
  abaPersonalidade: "ia-aba-personalidade",
  abaConhecimento: "ia-aba-conhecimento",
  abaVersoes: "ia-aba-versoes",
  /** A sub-aba Fatos do Conhecimento. */
  subAbaFatos: "conhecimento-aba-fatos",
  /** O campo do prompt, na aba Personalidade. */
  campoPrompt: "ia-campo-prompt",
  /** O "Aplicar" logo abaixo do campo do prompt (AplicarNoCampo, novo). */
  aplicarNoCampo: "ia-aplicar-no-campo",
  /** O "Salvar fato" do formulário de Fatos (ConhecimentoPanel). */
  salvarFato: "fato-salvar",
  /** Os campos do formulário de Fatos, para o cursor passar por eles. */
  campoTituloDoFato: "fato-campo-titulo",
  campoTextoDoFato: "fato-campo-texto",
} as const;

export type NomeDoAlvo = (typeof ALVOS)[keyof typeof ALVOS];

/**
 * Os alvos que gravam. Só valem num pararNoAplicar (o cursor para e aponta;
 * quem clica é a pessoa, ou o cursor depois do "pode"). Num clicar, ir ou
 * passar, o roteiro inteiro é recusado (alvoRecusado), antes do primeiro passo.
 */
export const ALVOS_QUE_GRAVAM: ReadonlySet<string> = new Set<string>([ALVOS.aplicarNoCampo, ALVOS.salvarFato]);

/**
 * Os alvos que levam um id no fim (`<prefixo><id>`): a conversa da lista do
 * WhatsApp e a mensagem dentro dela.
 */
export const ALVOS_POR_PREFIXO = {
  conversa: "whatsapp-conversa-",
  mensagem: "whatsapp-mensagem-",
  /** Cada item do menu lateral (`menu-<id da área>`), do dock (`dock-<id>`) e cada item da entrada das Configurações. */
  menu: "menu-",
  dock: "dock-",
  abaDasConfiguracoes: "config-aba-",
} as const;

/** O alvo do item da área no menu lateral (MenuLateral): `menu-<id>`. */
export const alvoDoMenu = (areaId: string) => `${ALVOS_POR_PREFIXO.menu}${areaId}`;
/** O alvo do item da área no dock do celular (Dock): `dock-<id>`. */
export const alvoDoDock = (areaId: string) => `${ALVOS_POR_PREFIXO.dock}${areaId}`;
/** O alvo do item na entrada das Configurações (EntradaDasConfiguracoes): `config-aba-<item>`. */
export const alvoDaAba = (aba: string) => `${ALVOS_POR_PREFIXO.abaDasConfiguracoes}${aba}`;

/** O nome do alvo da conversa do WhatsApp (o botão da lista, ConversationList). */
export const alvoDaConversa = (conversaId: string) => `${ALVOS_POR_PREFIXO.conversa}${conversaId}`;
/** O nome do alvo da mensagem (a bolha, MessagePanel). */
export const alvoDaMensagem = (mensagemId: string) => `${ALVOS_POR_PREFIXO.mensagem}${mensagemId}`;

/**
 * O seletor de um nome de alvo, no formato do tour (começa com `[`, ver
 * acharAlvo em src/components/casca/tour/paradas.ts). Os passos sempre levam
 * alvos neste formato: assim o tour acha o elemento pelo próprio atributo.
 */
export const seletorDoAlvo = (nome: string) => `[data-assistente-alvo="${nome}"]`;

// --- As rotas ---------------------------------------------------------------------------------

/** A entrada das Configurações (o item do menu leva aqui; o cartão da IA é um clique depois). */
export const ROTA_DAS_CONFIGURACOES = "/settings";
/** A página da IA de atendimento, em Configurações (o cartão "IA" da entrada leva aqui). */
export const ROTA_DA_IA = `${ROTA_DAS_CONFIGURACOES}/ia`;
/** A caixa de entrada do WhatsApp. */
export const ROTA_DO_WHATSAPP = "/whatsapp";

// --- O ritmo ----------------------------------------------------------------------------------

/** Até quantos trechos entram digitando (no ajuste e na revisão); os outros entram de uma vez. */
export const MAX_TRECHOS_DIGITADOS = 3;
/** Cada trecho leva no máximo isto para entrar: texto longo vai em pedaços maiores. */
export const TETO_POR_TRECHO_MS = 2500;
/** A digitação troca o texto 30 vezes por segundo, nunca mais (decisão 5 da spec). */
export const HZ_DA_DIGITACAO = 30;
/** O ritmo da digitação de texto curto, o do protótipo v2 (digitarNoTrecho, 600 por segundo). */
export const CARACTERES_POR_SEGUNDO = 600;
/**
 * Quanto o executor espera um alvo aparecer na tela, ou o campo mostrar o
 * texto esperado, antes de desistir (tempo esgotado).
 */
export const TETO_DO_ALVO_MS = 8000;
// A espera da proposta usa PROPOSTA_VENCE_EM_MS (propostas.ts): a revisão geral leva até 140 s.

// --- Os passos --------------------------------------------------------------------------------

/**
 * Os alvos de um passo: em ordem de preferência, vale o primeiro visível (a
 * regra do tour, primeiroAlvoVisivel). Cada um é um seletor de seletorDoAlvo.
 */
export type Alvos = readonly string[];

/**
 * O que todo passo pode trazer. `legenda`: o texto ao lado do cursor durante o
 * passo; ausente mantém a legenda que está; null a esconde.
 */
interface PassoBase {
  legenda?: string | null;
}

/**
 * Abre uma tela. `rota` é um caminho do app, começando com "/", que pode ter
 * busca (rotaDoCaso). Se já está nela (estaNaRota), não faz nada. Senão, o
 * cursor anda até o primeiro alvo visível e clica; depois, se a localização
 * ainda não está na rota, o executor faz navigate(rota, { replace: true }).
 * Sem alvo visível (no celular, Configurações fica no "Mais"), navega pela
 * rota, sem clique.
 */
export interface PassoIr extends PassoBase {
  tipo: "ir";
  rota: string;
  alvos: Alvos;
  /**
   * Espera o alvo aparecer (até TETO_DO_OPCIONAL_MS) antes de ir pela rota: o cartão do
   * item chega com a entrada das Configurações, que carrega em seguida ao clique no menu.
   * Contrato (T4): sem o alvo no fim da espera, vai pela rota, como hoje.
   */
  esperarAlvo?: boolean;
  /**
   * Já estar na rota exige o caminho exato (naTela do servidor), não "dentro dela":
   * em /deals/<id>, abrir Negócios leva à lista. Sem `exato`, vale o estaNaRota.
   */
  exato?: boolean;
}

/**
 * Anda até o alvo e clica de verdade (com a onda do clique). `opcional`: o
 * clique só enfeita (a tela já chegou lá por outro caminho); se o alvo não
 * aparece logo, o executor pula o passo em vez de esperar o teto inteiro.
 */
export interface PassoClicar extends PassoBase {
  tipo: "clicar";
  alvos: Alvos;
  opcional?: boolean;
}

/** Anda até o alvo e fica um pouco ali, sem clicar: mostra onde a coisa fica. */
export interface PassoPassar extends PassoBase {
  tipo: "passar";
  alvos: Alvos;
  /** Quanto o cursor fica parado no alvo. */
  pausaMs: number;
}

/**
 * Rola o campo até o trecho e o seleciona, para a pessoa ver o que vai mudar.
 * O cursor vai até a linha do trecho (topoDoTrecho do protótipo, medido uma
 * vez), não ao centro do campo.
 *
 * `inicio` é a posição no valor do campo naquele momento (já com as trocas dos
 * passos anteriores), em unidades UTF-16 (a mesma conta do setSelectionRange),
 * no texto com quebras "\n" (o `value` do textarea nunca tem "\r"). Se o
 * trecho não está ali, o show para com "campoDiferente". Trecho vazio só põe
 * o cursor de texto em `inicio` (uma linha nova que entra).
 */
export interface PassoSelecionar extends PassoBase {
  tipo: "selecionar";
  alvos: Alvos;
  inicio: number;
  trecho: string;
}

/**
 * Troca `velho` (em `inicio`, como em PassoSelecionar) por `novo`, e só ele: o
 * resto do campo fica como estava. `deUmaVez`: o texto entra num passo só.
 */
export interface PassoDigitarNoTrecho extends PassoBase {
  tipo: "digitarNoTrecho";
  alvos: Alvos;
  inicio: number;
  velho: string;
  novo: string;
  deUmaVez: boolean;
}

/**
 * Marca a resposta errada da IA na conversa (o realce do tour e o cursor
 * apontando), com a legenda "Foi isto?". Não clica. O show fica na fase
 * "naMensagem" até o próximo enviar do painel ou o "Parar".
 */
export interface PassoMarcarMensagem extends PassoBase {
  tipo: "marcarMensagem";
  alvos: Alvos;
}

/**
 * Espera a proposta sair de "gerando". Pronta (pendente), o roteiro segue (e o
 * resultado "terminou" leva a linha completa); falhou ou venceu (`tetoMs`,
 * sempre PROPOSTA_VENCE_EM_MS), o show para com "propostaFora".
 */
export interface PassoEsperarProposta extends PassoBase {
  tipo: "esperarProposta";
  propostaId: string;
  tetoMs: number;
}

/**
 * O cursor para no botão que grava, apontando, com "É só clicar para
 * aplicar". Quem clica é a pessoa, ou o cursor depois do "pode"
 * (ControleDoShow.clicarNoAplicar). Com `propostaId`, o show espera a decisão
 * (ControleDoShow.registrarDecisao): aplicada, segue para os passos seguintes
 * (a aba Versões); recusada, fica aqui com o aviso; descartada, para. Sem
 * `propostaId` (o "Salvar fato"), o show termina quando o botão é clicado ou
 * some da tela (o formulário fechou).
 */
export interface PassoPararNoAplicar extends PassoBase {
  tipo: "pararNoAplicar";
  alvos: Alvos;
  propostaId: string | null;
}

/** Só troca a legenda e espera um pouco (a pessoa lê). */
export interface PassoLegenda {
  tipo: "legenda";
  texto: string | null;
  pausaMs: number;
}

export type Passo =
  | PassoIr
  | PassoClicar
  | PassoPassar
  | PassoSelecionar
  | PassoDigitarNoTrecho
  | PassoMarcarMensagem
  | PassoEsperarProposta
  | PassoPararNoAplicar
  | PassoLegenda;

export type TipoDoPasso = Passo["tipo"];


// --- Os roteiros ------------------------------------------------------------------------------

/** O caminho que o servidor escolheu para a proposta (a resposta da function). */
export type CaminhoDoServidor = "inteiro" | "ajuste";

export type CaminhoDoShow = "diagnostico" | "espera" | "ajuste" | "revisao" | "fato" | "irParaTela";

/**
 * O caso do diagnóstico: a conversa e a resposta da IA que a pessoa vai
 * confirmar. Vem do campo `caso` da resposta da function (casoValido, em
 * show.ts), nunca do texto: um texto de cliente não aponta o cursor.
 */
export interface CasoDoDiagnostico {
  conversaId: string;
  mensagemId: string;
}

/** WhatsApp, a conversa do caso e a resposta errada marcada com "Foi isto?". */
export interface RoteiroDoDiagnostico {
  caminho: "diagnostico";
  caso: CasoDoDiagnostico;
  passos: Passo[];
}

/**
 * Enquanto a proposta gera: o cursor já vai a Configurações › IA ›
 * Personalidade e espera nela (termina em esperarProposta). Pronta, o
 * contexto monta o roteiro do ajuste ou da revisão (roteiroDaPropostaPronta,
 * em show.ts) e o inicia como continuação (ControleDoShow.iniciar).
 */
export interface RoteiroDaEspera {
  caminho: "espera";
  propostaId: string;
  /** O caminho que veio na resposta; null quando não veio (proposta que já estava em andamento). */
  caminhoDoServidor: CaminhoDoServidor | null;
  passos: Passo[];
}

/** O que o ajuste e a revisão têm em comum: a proposta e o texto antes e depois. */
interface RoteiroDoPrompt {
  propostaId: string;
  /** O prompt_base da proposta, com "\n" (o que o campo tem que mostrar antes do primeiro passo no campo). */
  antes: string;
  /** O conteudo da proposta, com "\n" (o que o campo mostra no Aplicar, se a pessoa não mexer). */
  depois: string;
  /**
   * O índice do primeiro passo que mexe no campo (o primeiro selecionar). Na
   * continuação de uma espera da mesma proposta, o executor começa daqui.
   */
  primeiroPassoNoCampo: number;
  /** Quantas trocas entram digitando (até MAX_TRECHOS_DIGITADOS). */
  digitados: number;
  /** Quantas trocas entram juntas, de uma vez, no fim (0 quando são até 3). */
  deUmaVez: number;
  passos: Passo[];
}

/** Ajuste de linha (o caminho "ajuste" do servidor): só a linha da causa. */
export interface RoteiroDoAjuste extends RoteiroDoPrompt {
  caminho: "ajuste";
}

/** Revisão geral (o caminho "inteiro" do servidor): os trechos que mudam, na ordem do prompt. */
export interface RoteiroDaRevisao extends RoteiroDoPrompt {
  caminho: "revisao";
}

/**
 * O fato: Conhecimento › Fatos e o cursor em "Salvar fato". O clique do
 * cursor não leva o state da navegação: com este show em curso, o AISettings
 * chama o receptor da Fase 1, receberFato({ fato: roteiro.fato, chave: show.id })
 * (AISettings.tsx e SugestaoDeFato em FatosDaAssistente.tsx), e o formulário
 * abre preenchido.
 */
export interface RoteiroDoFato {
  caminho: "fato";
  fato: FatoSugerido;
  passos: Passo[];
}

/**
 * Abrir a tela que a pessoa pediu (a resposta com `navegar`). O único roteiro
 * que roda também para o membro: só anda e clica em menu e no cartão do item, nada grava.
 */
export interface RoteiroDeIrParaTela {
  caminho: "irParaTela";
  /** O id da tela (TELAS_DO_APP). */
  tela: string;
  passos: PassoIr[];
}

export type Roteiro =
  | RoteiroDoDiagnostico
  | RoteiroDaEspera
  | RoteiroDoAjuste
  | RoteiroDaRevisao
  | RoteiroDoFato
  | RoteiroDeIrParaTela;


/**
 * Um bloco do diff que vira troca no campo: as linhas que saem (`velho`) e as
 * que entram (`novo`), já com as quebras, e onde começa no texto do campo
 * naquele momento (as trocas anteriores já feitas), em unidades UTF-16.
 */
export interface TrocaNoCampo {
  inicio: number;
  velho: string;
  novo: string;
}

/** A localização do app (o useLocation do React Router). */
export interface Localizacao {
  pathname: string;
  search: string;
}


// --- As legendas ------------------------------------------------------------------------------

/**
 * O texto ao lado do cursor em cada passo. Frases curtas, sem travessão. As
 * três paradas (foiIsto, cliqueParaAplicar e cliqueParaSalvar) são as mesmas de
 * TEXTOS_DO_SHOW (show.ts); ficam repetidas aqui porque show.ts já importa
 * este arquivo, e o teste confere que são iguais.
 */
export const LEGENDAS = {
  configuracoes: "Vou abrir as Configurações",
  ia: "Aqui fica a sua IA",
  personalidade: "O prompt fica em Personalidade",
  campo: "Este é o prompt da sua IA",
  esperando: "Preparando a proposta. Leva cerca de 1 minuto.",
  /** A espera da revisão geral, que leva até 140 s: a pessoa sabe que demora. */
  esperandoMelhora: "Preparando a melhora. Leva cerca de 1 minuto.",
  esperandoAjuste: "Preparando o ajuste.",
  linhaDoAjuste: "Esta é a linha que muda",
  /** No ajuste, quando a troca só põe linha (o velho é vazio) ou só tira (o novo é vazio). */
  linhaNova: "Aqui entra uma linha nova",
  linhaQueSai: "Esta linha sai",
  trechoDaRevisao: "Este trecho muda",
  digitando: "Escrevendo o texto novo",
  versoes: "Pronto. A versão nova fica aqui",
  whatsapp: "Vou abrir a conversa",
  conversa: "Esta é a conversa",
  foiIsto: "Foi isto?",
  conhecimento: "Os fatos ficam em Conhecimento",
  fatos: "Aqui ficam os fatos",
  tituloDoFato: "Já preenchi o título",
  textoDoFato: "E o texto do fato",
  cliqueParaAplicar: "É só clicar para aplicar",
  cliqueParaSalvar: "É só clicar para salvar",
} as const;

/** Quanto o cursor fica num alvo do passar, e numa legenda sozinha. */
const PAUSA_NO_CAMPO_MS = 900;
const PAUSA_DA_LEGENDA_MS = 1200;

const alvos = (...nomes: string[]): Alvos => nomes.map(seletorDoAlvo);

/** A área de Configurações no menu (o id de AREAS e de TELAS_DO_APP) e o nome que se vê. */
const AREA_DAS_CONFIGURACOES = "configuracoes";
const ROTULO_DAS_CONFIGURACOES = "Configurações";
/** A legenda do irParaTela: "Abrindo <rótulo>". */
export const legendaDeAbrir = (rotulo: string) => `Abrindo ${rotulo}`;

/** O \r\n (e o \r solto) vira \n, como o value do textarea e o diffDeLinhas fazem. */
const comQuebraN = (t: string) => t.replace(/\r\n?/g, "\n");

// --- As funções -------------------------------------------------------------------------------

/** "/whatsapp?conversa=<conversaId>&mensagem=<mensagemId>", com os ids codificados. */
export function rotaDoCaso(caso: CasoDoDiagnostico): string {
  return `${ROTA_DO_WHATSAPP}?conversa=${encodeURIComponent(caso.conversaId)}&mensagem=${encodeURIComponent(caso.mensagemId)}`;
}

/** O caminho sem a barra do fim ("/settings/" vira "/settings"; "/" fica). */
const semBarraNoFim = (caminho: string) => (caminho.length > 1 ? caminho.replace(/\/+$/, "") || "/" : caminho);

/**
 * A localização já está na rota do passo `ir`.
 *
 * Contrato: o pathname é o da rota, ou fica abaixo dela ("/settings/ia" está
 * em "/settings"; "/settingsx" não está), e cada parâmetro da busca da rota
 * está na busca da localização com o mesmo valor (outros parâmetros não
 * importam). Rota sem busca: só o pathname conta.
 */
export function estaNaRota(local: Localizacao, rota: string): boolean {
  const semHash = rota.split("#")[0];
  const q = semHash.indexOf("?");
  const caminhoDaRota = semBarraNoFim(q < 0 ? semHash : semHash.slice(0, q));
  const buscaDaRota = q < 0 ? "" : semHash.slice(q + 1);
  const caminho = semBarraNoFim(local.pathname || "/");
  const dentro = caminhoDaRota === "/" || caminho === caminhoDaRota || caminho.startsWith(`${caminhoDaRota}/`);
  return dentro && temABuscaDaRota(local, buscaDaRota);
}

/** Cada parâmetro da busca da rota está na busca da localização, com o mesmo valor. */
function temABuscaDaRota(local: Localizacao, buscaDaRota: string): boolean {
  const pedidos = new URLSearchParams(buscaDaRota);
  const tem = new URLSearchParams(local.search || "");
  for (const [chave, valor] of pedidos) {
    if (!tem.getAll(chave).includes(valor)) return false;
  }
  return true;
}

/**
 * A localização já está na rota do passo `ir`, e o executor pula o passo.
 *
 * Contrato: com `exato`, o caminho segue o naTela do servidor (telas.ts), para os
 * dois concordarem: o mesmo caminho, sem busca, âncora e barra do fim ("/settings" é
 * só a entrada das Configurações, não a página de um item). A busca da rota é
 * conferida como no estaNaRota. Sem `exato`, é o estaNaRota.
 */
export function naRotaDoPasso(local: Localizacao, passo: Pick<PassoIr, "rota" | "exato">): boolean {
  if (!passo.exato) return estaNaRota(local, passo.rota);
  // O caminho fica com o naTela do servidor; a busca, com a mesma conferência do estaNaRota.
  const semHash = passo.rota.split("#")[0];
  const q = semHash.indexOf("?");
  return naTela(local.pathname || "/", { caminho: passo.rota }) && temABuscaDaRota(local, q < 0 ? "" : semHash.slice(q + 1));
}

/**
 * Contrato: [ir rotaDoCaso(caso) (alvos menu-whatsapp e dock-whatsapp), clicar
 * na conversa (alvoDaConversa, opcional), marcarMensagem (alvoDaMensagem) com
 * a legenda "Foi isto?"]. Nada escreve.
 *
 * O clique na conversa é opcional: a rota já abre a conversa, e ela pode não
 * estar na lista (modo foco, busca preenchida, mais de 1.000 conversas).
 */
export function roteiroDoDiagnostico(caso: CasoDoDiagnostico): RoteiroDoDiagnostico {
  return {
    caminho: "diagnostico",
    caso: { conversaId: caso.conversaId, mensagemId: caso.mensagemId },
    passos: [
      { tipo: "ir", rota: rotaDoCaso(caso), alvos: alvos(ALVOS.menuWhatsapp, ALVOS.dockWhatsapp), legenda: LEGENDAS.whatsapp },
      { tipo: "clicar", alvos: alvos(alvoDaConversa(caso.conversaId)), legenda: LEGENDAS.conversa, opcional: true },
      { tipo: "marcarMensagem", alvos: alvos(alvoDaMensagem(caso.mensagemId)), legenda: LEGENDAS.foiIsto },
    ],
  };
}

/**
 * Os dois `ir` até a página da IA: a entrada das Configurações (exato: o cartão da IA só
 * existe nela, então o cursor passa por ela vindo da página de outro item) e o cartão da
 * IA, que espera a entrada carregar. Com a IA já aberta, o executor pula os dois (o `ir`
 * seguido de outro já feito não anda): nada sai da tela, e o continuar acha o `ir` da IA.
 */
function passosAteAIa(): Passo[] {
  return [
    {
      tipo: "ir", rota: ROTA_DAS_CONFIGURACOES,
      alvos: alvos(ALVOS.menuConfiguracoes, ALVOS.dockConfiguracoes), legenda: LEGENDAS.configuracoes, exato: true,
    },
    { tipo: "ir", rota: ROTA_DA_IA, alvos: alvos(ALVOS.abaIa), legenda: LEGENDAS.ia, esperarAlvo: true, exato: true },
  ];
}

/** De casa até o campo do prompt, em Configurações › IA › Personalidade (a espera, o ajuste e a revisão). */
function passosAteOCampo(): Passo[] {
  return [
    ...passosAteAIa(),
    { tipo: "clicar", alvos: alvos(ALVOS.abaPersonalidade), legenda: LEGENDAS.personalidade },
    { tipo: "passar", alvos: alvos(ALVOS.campoPrompt), pausaMs: PAUSA_NO_CAMPO_MS, legenda: LEGENDAS.campo },
  ];
}

/**
 * Contrato: [ir ROTA_DAS_CONFIGURACOES, exato (menu-configuracoes e
 * dock-configuracoes), ir ROTA_DA_IA pelo cartão IA (esperarAlvo, exato), clicar em
 * Personalidade, passar pelo campo do prompt, esperarProposta(propostaId, PROPOSTA_VENCE_EM_MS)].
 *
 * A legenda da espera diz o que vem: "inteiro" (a revisão, que demora) avisa
 * o tempo; "ajuste" diz que é o ajuste; sem caminho, a frase geral.
 */
export function roteiroDaEspera(propostaId: string, caminhoDoServidor: CaminhoDoServidor | null = null): RoteiroDaEspera {
  const legenda = caminhoDoServidor === "inteiro"
    ? LEGENDAS.esperandoMelhora
    : caminhoDoServidor === "ajuste" ? LEGENDAS.esperandoAjuste : LEGENDAS.esperando;
  return {
    caminho: "espera",
    propostaId,
    caminhoDoServidor,
    passos: [
      ...passosAteOCampo(),
      { tipo: "esperarProposta", propostaId, tetoMs: PROPOSTA_VENCE_EM_MS, legenda },
    ],
  };
}

/** A legenda de cada troca do ajuste: a linha que muda, a que entra ou a que sai. */
function legendaDoAjuste(t: TrocaNoCampo): string {
  if (t.velho === "") return LEGENDAS.linhaNova;
  if (t.novo === "") return LEGENDAS.linhaQueSai;
  return LEGENDAS.linhaDoAjuste;
}

/**
 * As trocas do diff, na ordem do prompt: cada bloco seguido de linhas
 * removidas e novas vira uma TrocaNoCampo, com `inicio` contado no texto já
 * com as trocas anteriores. Bloco só de linhas novas: `velho` vazio e `inicio`
 * no começo da linha seguinte (ou no fim do texto). `linhas` é a saída de
 * diffDeLinhas(prompt_base, conteudo).
 *
 * Contrato: aplicar as trocas em ordem sobre o antes (com "\n") dá o depois,
 * byte a byte; diff sem mudança dá [].
 *
 * Bloco só de linhas removidas: a linha sai com a quebra que vem depois dela
 * (ou, no fim do texto, com a quebra de antes), para não sobrar linha vazia.
 */
export function trocasDoDiff(linhas: LinhaDoDiff[]): TrocaNoCampo[] {
  const trocas: TrocaNoCampo[] = [];
  // Onde começa a próxima linha no texto de agora (as trocas anteriores já feitas).
  let pos = 0;
  let i = 0;
  while (i < linhas.length) {
    if (linhas[i].tipo === "igual") {
      pos += linhas[i].texto.length + 1;
      i++;
      continue;
    }
    const saem: string[] = [];
    const entram: string[] = [];
    // Dentro do bloco, removidas e novas podem vir intercaladas (a volta da LCS).
    while (i < linhas.length && linhas[i].tipo !== "igual") {
      (linhas[i].tipo === "removido" ? saem : entram).push(linhas[i].texto);
      i++;
    }
    const temDepois = i < linhas.length;
    // Sem linha depois, o texto acaba na linha anterior, sem quebra: o fim é pos - 1.
    const fimDoTexto = Math.max(0, pos - 1);
    let troca: TrocaNoCampo;
    if (saem.length > 0 && entram.length > 0) {
      troca = { inicio: pos, velho: saem.join("\n"), novo: entram.join("\n") };
    } else if (entram.length > 0) {
      troca = temDepois || pos === 0
        ? { inicio: pos, velho: "", novo: `${entram.join("\n")}\n` }
        : { inicio: fimDoTexto, velho: "", novo: `\n${entram.join("\n")}` };
    } else {
      troca = temDepois || pos === 0
        ? { inicio: pos, velho: `${saem.join("\n")}\n`, novo: "" }
        : { inicio: fimDoTexto, velho: `\n${saem.join("\n")}`, novo: "" };
    }
    trocas.push(troca);
    // A próxima linha (igual) começa depois das linhas novas e da quebra delas.
    pos += entram.reduce((soma, t) => soma + t.length + 1, 0);
  }
  return trocas;
}

/** Aplica as trocas, em ordem, sobre o texto. */
function aplicarTrocas(texto: string, trocas: readonly TrocaNoCampo[]): string {
  let atual = texto;
  for (const t of trocas) atual = atual.slice(0, t.inicio) + t.novo + atual.slice(t.inicio + t.velho.length);
  return atual;
}

/** O roteiro do ajuste e o da revisão: só a legenda do trecho muda. */
function roteiroDoPrompt(proposta: PropostaAssistente, linhas: LinhaDoDiff[], caminho: "ajuste" | "revisao") {
  if (proposta.status !== "pendente") throw new Error("Cursor: a proposta não está pendente");
  if (proposta.conteudo == null) throw new Error("Cursor: a proposta não tem conteúdo");
  const antes = comQuebraN(proposta.prompt_base);
  const depois = comQuebraN(proposta.conteudo);
  const trocas = trocasDoDiff(linhas);
  if (trocas.length === 0 || !temMudancaParaAplicar(proposta)) throw new Error("Cursor: a proposta não muda o prompt");
  // Um diff de outro texto digitaria no lugar errado: melhor não começar.
  if (aplicarTrocas(antes, trocas) !== depois) throw new Error("Cursor: o diff não é desta proposta");

  const passos: Passo[] = passosAteOCampo();
  const primeiroPassoNoCampo = passos.length;
  const campo = alvos(ALVOS.campoPrompt);
  const digitadas = trocas.slice(0, MAX_TRECHOS_DIGITADOS);
  const outras = trocas.slice(MAX_TRECHOS_DIGITADOS);

  digitadas.forEach((t, n) => {
    const legenda = caminho === "ajuste"
      ? legendaDoAjuste(t)
      : trocas.length > 1 ? `Trecho ${n + 1} de ${trocas.length}` : LEGENDAS.trechoDaRevisao;
    passos.push(
      { tipo: "selecionar", alvos: campo, inicio: t.inicio, trecho: t.velho, legenda },
      { tipo: "digitarNoTrecho", alvos: campo, inicio: t.inicio, velho: t.velho, novo: t.novo, deUmaVez: false, legenda: LEGENDAS.digitando },
    );
  });

  if (outras.length > 0) {
    // Um bloco só, do início da 4ª troca ao fim da última: o que fica depois dela não muda.
    const texto = aplicarTrocas(antes, digitadas);
    const ultima = outras[outras.length - 1];
    const resto = depois.length - (ultima.inicio + ultima.novo.length);
    const inicio = outras[0].inicio;
    const velho = texto.slice(inicio, texto.length - resto);
    const novo = depois.slice(inicio, depois.length - resto);
    passos.push(
      { tipo: "legenda", texto: legendaDosOutrosTrechos(outras.length), pausaMs: PAUSA_DA_LEGENDA_MS },
      { tipo: "selecionar", alvos: campo, inicio, trecho: velho },
      { tipo: "digitarNoTrecho", alvos: campo, inicio, velho, novo, deUmaVez: true },
    );
  }

  passos.push(
    { tipo: "pararNoAplicar", alvos: alvos(ALVOS.aplicarNoCampo), propostaId: proposta.id, legenda: LEGENDAS.cliqueParaAplicar },
    { tipo: "clicar", alvos: alvos(ALVOS.abaVersoes), legenda: LEGENDAS.versoes },
  );

  return {
    propostaId: proposta.id,
    antes,
    depois,
    primeiroPassoNoCampo,
    digitados: digitadas.length,
    deUmaVez: outras.length,
    passos,
  };
}

/**
 * Ajuste de linha. O mesmo contrato de roteiroDaRevisao, com caminho "ajuste".
 */
export function roteiroDoAjuste(proposta: PropostaAssistente, linhas: LinhaDoDiff[]): RoteiroDoAjuste {
  return { caminho: "ajuste", ...roteiroDoPrompt(proposta, linhas, "ajuste") };
}

/**
 * Revisão geral.
 *
 * Contrato (igual ao do ajuste):
 * - os passos de roteiroDaEspera até o campo, sem o esperarProposta;
 *   primeiroPassoNoCampo aponta o primeiro selecionar;
 * - as primeiras MAX_TRECHOS_DIGITADOS trocas de trocasDoDiff(linhas): cada
 *   uma, selecionar e digitarNoTrecho com deUmaVez false;
 * - da 4ª troca em diante, um único bloco: a legenda "e mais N trechos"
 *   (legendaDosOutrosTrechos), um selecionar e um digitarNoTrecho com
 *   deUmaVez true, do início da 4ª troca ao fim da última (velho e novo com o
 *   texto igual do meio);
 * - por fim pararNoAplicar(aplicarNoCampo, proposta.id) com "É só clicar para
 *   aplicar" e, depois dele, clicar na aba Versões;
 * - `antes` e `depois` são prompt_base e conteudo com "\r\n" trocado por "\n";
 *   digitados + deUmaVez = número de trocas;
 * - proposta que não está pendente, sem conteudo ou sem mudança lança.
 *
 * Também lança quando as trocas de `linhas` não levam o antes ao depois (o
 * diff é de outro texto): digitar seria trocar o lugar errado.
 */
export function roteiroDaRevisao(proposta: PropostaAssistente, linhas: LinhaDoDiff[]): RoteiroDaRevisao {
  return { caminho: "revisao", ...roteiroDoPrompt(proposta, linhas, "revisao") };
}

/**
 * O fato. O formulário abre preenchido pelo receptor da Fase 1 (ver
 * RoteiroDoFato): o cursor mostra o caminho, passa pelos campos e para em
 * "Salvar fato". Não digita.
 *
 * Contrato: [ir ROTA_DAS_CONFIGURACOES, exato, ir ROTA_DA_IA pelo cartão IA (esperarAlvo,
 * exato), clicar em Conhecimento, clicar na sub-aba Fatos, passar pelo título e pelo texto do
 * fato, pararNoAplicar(salvarFato, null) com "É só clicar para salvar"].
 */
export function roteiroDoFato(fato: FatoSugerido): RoteiroDoFato {
  return {
    caminho: "fato",
    fato,
    passos: [
      ...passosAteAIa(),
      { tipo: "clicar", alvos: alvos(ALVOS.abaConhecimento), legenda: LEGENDAS.conhecimento },
      { tipo: "clicar", alvos: alvos(ALVOS.subAbaFatos), legenda: LEGENDAS.fatos },
      { tipo: "passar", alvos: alvos(ALVOS.campoTituloDoFato), pausaMs: PAUSA_NO_CAMPO_MS, legenda: LEGENDAS.tituloDoFato },
      { tipo: "passar", alvos: alvos(ALVOS.campoTextoDoFato), pausaMs: PAUSA_NO_CAMPO_MS, legenda: LEGENDAS.textoDoFato },
      { tipo: "pararNoAplicar", alvos: alvos(ALVOS.salvarFato), propostaId: null, legenda: LEGENDAS.cliqueParaSalvar },
    ],
  };
}

/**
 * O roteiro de abrir a tela (docs/spec-assistente-abrir-tela.md).
 *
 * Contrato: área: [ir { rota: tela.caminho, alvos: alvoDoMenu(id) e alvoDoDock(id),
 * legenda "Abrindo <rótulo>", exato }]. Item de Configurações: [ir { rota: "/settings",
 * alvos: alvoDoMenu("configuracoes") e alvoDoDock("configuracoes"), legenda
 * "Abrindo Configurações", exato }, ir { rota: tela.caminho, alvos: alvoDaAba(aba),
 * legenda "Abrindo <rótulo>", esperarAlvo, exato }]. Nenhum alvo grava.
 */
export function roteiroDeIrParaTela(tela: TelaDoApp): RoteiroDeIrParaTela {
  if (!tela.aba) {
    return {
      caminho: "irParaTela", tela: tela.id,
      // Exato: na tela de detalhe (/deals/<id>), abrir a área leva à lista.
      passos: [{
        tipo: "ir", rota: tela.caminho, alvos: alvos(alvoDoMenu(tela.id), alvoDoDock(tela.id)),
        legenda: legendaDeAbrir(tela.rotulo), exato: true,
      }],
    };
  }
  return {
    caminho: "irParaTela", tela: tela.id,
    passos: [
      // Exato: o cartão do item só existe na entrada. Na página de outro item, o cursor
      // volta à entrada (o "Configurações" do menu) e abre o cartão de lá.
      {
        tipo: "ir", rota: ROTA_DAS_CONFIGURACOES,
        alvos: alvos(alvoDoMenu(AREA_DAS_CONFIGURACOES), alvoDoDock(AREA_DAS_CONFIGURACOES)),
        legenda: legendaDeAbrir(ROTULO_DAS_CONFIGURACOES), exato: true,
      },
      // O cartão chega depois que a entrada carrega: o ir espera por ele.
      {
        tipo: "ir", rota: tela.caminho, alvos: alvos(alvoDaAba(tela.aba)), legenda: legendaDeAbrir(tela.rotulo),
        esperarAlvo: true, exato: true,
      },
    ],
  };
}

/** "e mais 1 trecho" ou "e mais N trechos" (N > 1). */
export function legendaDosOutrosTrechos(n: number): string {
  return n === 1 ? "e mais 1 trecho" : `e mais ${n} trechos`;
}

/**
 * Os pedaços em que o texto entra, um por quadro de 1/hz s.
 *
 * Contrato: juntos dão o texto, na ordem; texto vazio dá []; cada pedaço tem
 * pelo menos ceil(CARACTERES_POR_SEGUNDO / hz) caracteres (menos só o último),
 * e são no máximo floor(tetoMs * hz / 1000) pedaços (no mínimo 1): texto longo
 * entra em pedaços maiores, sempre no mesmo ritmo. "Caractere" aqui é o que a
 * pessoa vê como um (grafema): o corte nunca parte um emoji com ZWJ, com tom
 * de pele, uma bandeira ou uma letra com acento em NFD. As posições continuam
 * em UTF-16.
 */
export function pedacosDaDigitacao(texto: string, tetoMs: number = TETO_POR_TRECHO_MS, hz: number = HZ_DA_DIGITACAO): string[] {
  if (!texto) return [];
  // Ritmo inválido: entra tudo de uma vez.
  if (!(hz > 0) || !(tetoMs > 0)) return [texto];
  const grafemas = grafemasDe(texto);
  const minimo = Math.ceil(CARACTERES_POR_SEGUNDO / hz);
  const maxPedacos = Math.max(1, Math.floor((tetoMs * hz) / 1000));
  const tamanho = Math.max(minimo, Math.ceil(grafemas.length / maxPedacos));
  const pedacos: string[] = [];
  for (let i = 0; i < grafemas.length; i += tamanho) pedacos.push(grafemas.slice(i, i + tamanho).join(""));
  return pedacos;
}

/** Junta ao anterior: marca de acento, ZWJ, seletor de variação, tom de pele e o que vem depois de um ZWJ. */
const GRUDA = /^(?:\p{M}|‍|[︀-️]|[\u{1F3FB}-\u{1F3FF}]|[\u{E0020}-\u{E007F}])$/u;
const INDICADOR_REGIONAL = /^[\u{1F1E6}-\u{1F1FF}]$/u;

/**
 * Os grafemas do texto. Usa o Intl.Segmenter; sem ele (navegador antigo),
 * uma reserva que cobre acento, ZWJ, tom de pele e bandeira.
 */
export function grafemasDe(texto: string): string[] {
  const Segmentador = typeof Intl !== "undefined"
    ? (Intl as { Segmenter?: new (l?: string, o?: { granularity: "grapheme" }) => { segment: (t: string) => Iterable<{ segment: string }> } }).Segmenter
    : undefined;
  if (typeof Segmentador === "function") {
    return Array.from(new Segmentador(undefined, { granularity: "grapheme" }).segment(texto), (s) => s.segment);
  }
  return grafemasDeReserva(texto);
}

/** A reserva do grafemasDe, por ponto de código. Exportada só para o teste. */
export function grafemasDeReserva(texto: string): string[] {
  const grafemas: string[] = [];
  let depoisDoZwj = false;
  let bandeiraAberta = false;
  for (const p of Array.from(texto)) {
    const ultimo = grafemas.length - 1;
    const regional = INDICADOR_REGIONAL.test(p);
    if (ultimo >= 0 && (GRUDA.test(p) || depoisDoZwj || (regional && bandeiraAberta))) {
      grafemas[ultimo] += p;
      bandeiraAberta = false;
    } else {
      grafemas.push(p);
      bandeiraAberta = regional;
    }
    depoisDoZwj = p === "‍";
  }
  return grafemas;
}
