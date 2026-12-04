/**
 * Propostas do assistente no painel (docs/spec-assistente-propostas.md): o
 * formato da linha de assistente_propostas, a situação que o card mostra e os
 * textos de cada recusa do banco. Sem React e sem Supabase, para testar fácil.
 */

export type StatusProposta = "gerando" | "pendente" | "aplicada" | "descartada" | "falhou";

export interface MudancaProposta {
  o_que: string;
  por_que: string;
  evidencia: string;
}

/** Uma linha de assistente_propostas, já normalizada (lerProposta). */
export interface PropostaAssistente {
  id: string;
  status: StatusProposta;
  resumo: string | null;
  mudancas: MudancaProposta[];
  /** alertas: linhas novas do prompt com número, link ou contato que não estava no prompt nem na base. */
  sugestoes: { mover_para_conhecimento: string[]; para_perfil_origem: string[]; alertas: string[] };
  perguntas: string[];
  o_que_testar: string[];
  conteudo: string | null;
  prompt_base: string;
  versao_base: number;
  versao_aplicada: number | null;
  editada: boolean;
  erro: string | null;
  criada_em: string;
  pronta_em: string | null;
}

/** As colunas que o card lê quando a proposta não está mais gerando. */
export const COLUNAS_DA_PROPOSTA =
  "id, status, resumo, mudancas, sugestoes, perguntas, o_que_testar, conteudo, prompt_base, versao_base, versao_aplicada, editada, erro, criada_em, pronta_em";
/**
 * As colunas da consulta de acompanhamento, a cada INTERVALO_DE_CONSULTA_MS
 * enquanto gera: leves, sem os prompts (que chegam a 60 mil caracteres). A
 * versão aplicada vem junto: a proposta já decidida não precisa dos prompts.
 */
export const COLUNAS_DO_ACOMPANHAMENTO = "id, status, resumo, erro, criada_em, versao_aplicada";

/**
 * Gerando há mais que isto: a function caiu e a proposta não vem mais (o
 * pedido inteiro desiste em 140 s; o banco usa os mesmos 3 minutos).
 */
export const PROPOSTA_VENCE_EM_MS = 3 * 60_000;
/** De quanto em quanto tempo o painel consulta a proposta que está gerando. */
export const INTERVALO_DE_CONSULTA_MS = 2_500;
/** O brilho fica pelo menos isto na tela, para não piscar em ação rápida. */
export const BRILHO_MINIMO_MS = 800;
/** Começo da nota da versão aplicada pelo assistente (aba Versões). */
export const NOTA_ASSISTENTE = "Assistente: ";

/** Por que o banco recusou aplicar ou descartar (aplicar_proposta_assistente). */
export type MotivoDaDecisao =
  | "nao_encontrada" | "sem_permissao" | "ja_aplicada" | "descartada" | "gerando" | "falhou"
  | "vazia" | "grande" | "sem_config" | "prompt_mudou" | "sem_mudanca";

export type ResultadoDaDecisao =
  | { ok: true; versao?: number }
  | { ok: false; motivo: MotivoDaDecisao; versao?: number };

/** O que o card diz em cada recusa. Frases curtas, sem travessão. */
export const TEXTO_DO_MOTIVO: Record<MotivoDaDecisao, string> = {
  nao_encontrada: "Não encontrei esta proposta. Peça uma nova à assistente.",
  sem_permissao: "Só um administrador pode aplicar mudanças na IA.",
  ja_aplicada: "Esta proposta já foi aplicada.",
  descartada: "Esta proposta foi descartada.",
  gerando: "A proposta ainda está sendo preparada.",
  falhou: "Esta proposta não ficou pronta. Peça uma nova à assistente.",
  vazia: "O prompt ficou vazio. Escreva o texto antes de aplicar.",
  grande: "O prompt passou do tamanho máximo. Encurte o texto antes de aplicar.",
  sem_config: "A IA de atendimento ainda não está configurada.",
  prompt_mudou: "O prompt da IA mudou depois desta proposta. Nada foi alterado. Peça uma nova proposta.",
  sem_mudanca: "O texto é igual ao prompt atual. Não há o que aplicar.",
};

/**
 * De quando conta a idade da proposta, no relógio deste navegador: `vistaEm`
 * (quando a resposta com ela chegou) se houver; senão o criada_em do banco.
 * O relógio do computador pode estar adiantado ou atrasado em relação ao do
 * banco: com vistaEm, o contador e o vencimento não dependem disso.
 */
export function inicioDaProposta(p: Pick<PropostaAssistente, "criada_em">, vistaEm?: number): number {
  return typeof vistaEm === "number" && Number.isFinite(vistaEm) ? vistaEm : Date.parse(p.criada_em);
}

/**
 * A situação que o card mostra: o status do banco, menos "gerando" há mais de
 * PROPOSTA_VENCE_EM_MS (contados de inicioDaProposta), que vira "falhou".
 */
export function situacaoDaProposta(
  p: Pick<PropostaAssistente, "status" | "criada_em">, agora: number = Date.now(), vistaEm?: number,
): StatusProposta {
  if (p.status !== "gerando") return p.status;
  const inicio = inicioDaProposta(p, vistaEm);
  // Data ilegível: sem como saber se venceu, segue gerando (o banco vence pela dele).
  return Number.isFinite(inicio) && agora - inicio > PROPOSTA_VENCE_EM_MS ? "falhou" : "gerando";
}

const STATUS: readonly StatusProposta[] = ["gerando", "pendente", "aplicada", "descartada", "falhou"];
const ehTexto = (v: unknown): v is string => typeof v === "string";
const textoOuNulo = (v: unknown): string | null => (ehTexto(v) ? v : null);
const listaDeTextos = (v: unknown): string[] => (Array.isArray(v) ? v.filter(ehTexto) : []);
const inteiroOuNulo = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function lerMudancas(v: unknown): MudancaProposta[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((m): m is Record<string, unknown> => !!m && typeof m === "object" && ehTexto((m as Record<string, unknown>).o_que))
    .map((m) => ({
      o_que: m.o_que as string,
      por_que: ehTexto(m.por_que) ? m.por_que : "",
      evidencia: ehTexto(m.evidencia) ? m.evidencia : "",
    }));
}

/**
 * Normaliza o que veio do banco: listas que não são lista viram [], textos de
 * lista que não são texto saem, `sugestoes` sempre com as três listas. Linha
 * sem id ou com status desconhecido devolve null.
 */
export function lerProposta(bruto: unknown): PropostaAssistente | null {
  if (!bruto || typeof bruto !== "object") return null;
  const l = bruto as Record<string, unknown>;
  if (!ehTexto(l.id) || !l.id || !STATUS.includes(l.status as StatusProposta)) return null;
  const sugestoes = l.sugestoes && typeof l.sugestoes === "object" ? (l.sugestoes as Record<string, unknown>) : {};
  return {
    id: l.id,
    status: l.status as StatusProposta,
    resumo: textoOuNulo(l.resumo),
    mudancas: lerMudancas(l.mudancas),
    sugestoes: {
      mover_para_conhecimento: listaDeTextos(sugestoes.mover_para_conhecimento),
      para_perfil_origem: listaDeTextos(sugestoes.para_perfil_origem),
      alertas: listaDeTextos(sugestoes.alertas),
    },
    perguntas: listaDeTextos(l.perguntas),
    o_que_testar: listaDeTextos(l.o_que_testar),
    conteudo: textoOuNulo(l.conteudo),
    prompt_base: ehTexto(l.prompt_base) ? l.prompt_base : "",
    versao_base: inteiroOuNulo(l.versao_base) ?? 0,
    versao_aplicada: inteiroOuNulo(l.versao_aplicada),
    editada: l.editada === true,
    erro: textoOuNulo(l.erro),
    criada_em: ehTexto(l.criada_em) ? l.criada_em : "",
    pronta_em: textoOuNulo(l.pronta_em),
  };
}

/** O mesmo corte do banco (btrim com espaço, tab, \r e \n): o trim do JS tira mais. */
const semPontas = (t: string) => t.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");

/**
 * Se o prompt proposto é diferente do de base, sem contar espaço e quebra de
 * linha nas pontas (a mesma regra do banco): só então há o que aplicar.
 */
export function temMudancaParaAplicar(p: Pick<PropostaAssistente, "conteudo" | "prompt_base">): boolean {
  if (p.conteudo == null) return false;
  return semPontas(p.conteudo) !== semPontas(p.prompt_base);
}

/** Lê a nota da versão: se veio do assistente e o resto do texto (o resumo). */
export function notaDoAssistente(notes: string | null | undefined): { doAssistente: boolean; resto: string } {
  const nota = notes ?? "";
  if (!nota.startsWith(NOTA_ASSISTENTE)) return { doAssistente: false, resto: nota };
  return { doAssistente: true, resto: nota.slice(NOTA_ASSISTENTE.length).trim() };
}

/** A proposta como fica guardada na mensagem do assistente (nunca o prompt). */
export interface ReferenciaDaProposta {
  id: string;
  resumo?: string | null;
  situacao?: StatusProposta;
}

/**
 * A linha que vai no contexto enviado ao assistente no lugar do card:
 * `[Proposta de prompt <id> (<situação>): <resumo>]`. Sem resumo, "em
 * preparação"; sem situação, sem os parênteses.
 */
export function linhaDeReferencia(p: ReferenciaDaProposta): string {
  // Uma linha só: quebra no resumo viraria uma "mensagem" falsa no contexto.
  const resumo = (p.resumo ?? "").replace(/\s+/g, " ").trim() || "em preparação";
  const situacao = p.situacao ? ` (${p.situacao})` : "";
  return `[Proposta de prompt ${p.id}${situacao}: ${resumo}]`;
}

/** A linha do prompt sem o marcador de lista ("- ", "* ", "1. "): o aviso do card já mostra o seu. */
export function semMarcadorDeLista(linha: string): string {
  return linha.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "");
}

// --- Diagnóstico e ajuste pontual (docs/spec-assistente-diagnostico.md) ------------------------

/**
 * Até este número de linhas mudadas (linhasMudadas de diffDeLinhas.ts), o card
 * da proposta abre o trecho que muda. O mesmo teto do ajuste no servidor.
 */
export const LINHAS_DO_AJUSTE = 10;

/** Tetos do fato, os mesmos de fato.ts no servidor, mais a folga do aviso. */
export const MAX_TITULO_DO_FATO = 80;
export const MAX_TEXTO_DO_FATO = 500;
export const MAX_PERGUNTA_DO_FATO = 200;
export const MAX_AVISO_DO_FATO = 300;

/**
 * O fato pronto que veio na resposta do assistente (sugerir_fato). Nada foi
 * salvo: a pessoa abre o formulário preenchido em Conhecimento › Fatos.
 */
export interface FatoSugerido {
  titulo: string;
  texto: string;
  /** A pergunta do cliente que o fato responde, ou null. */
  pergunta: string | null;
  /** "Confira: ... não veio das suas mensagens.", ou null. */
  aviso: string | null;
}

/** Para onde o card do fato leva: Conhecimento › Fatos (a sub-aba Fatos abre por padrão). */
export const ROTA_DOS_FATOS = "/settings/ia?aba=knowledge";

/**
 * O state da navegação que leva o fato ao formulário de Fatos. Só o próprio
 * app põe state: um link de fora não preenche nada.
 */
export interface EstadoDoFatoSugerido {
  fatoSugerido: FatoSugerido;
}

/**
 * O fato da resposta, do banco (assistente_conversas) ou do state da
 * navegação, conferido.
 *
 * Contrato: null quando não é objeto, quando titulo ou texto não são texto ou
 * ficam vazios depois de aparados; titulo, texto, pergunta e aviso aparados e
 * cortados nos tetos acima; pergunta e aviso que não são texto ou ficam
 * vazios viram null; campos a mais saem.
 */
export function fatoValido(bruto: unknown): FatoSugerido | null {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  const f = bruto as Record<string, unknown>;
  // Aparado, cortado no teto e aparado de novo (o corte pode deixar espaço no fim).
  const limpo = (v: unknown, teto: number): string | null => {
    if (!ehTexto(v)) return null;
    const t = v.trim().slice(0, teto).trim();
    return t || null;
  };
  const titulo = limpo(f.titulo, MAX_TITULO_DO_FATO);
  const texto = limpo(f.texto, MAX_TEXTO_DO_FATO);
  if (!titulo || !texto) return null;
  return {
    titulo,
    texto,
    pergunta: limpo(f.pergunta, MAX_PERGUNTA_DO_FATO),
    aviso: limpo(f.aviso, MAX_AVISO_DO_FATO),
  };
}
