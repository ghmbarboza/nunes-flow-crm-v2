// A ferramenta sugerir_fato do assistente (docs/spec-assistente-diagnostico.md):
// quando o erro da IA foi uma informação (preço, prazo, horário, política), o
// assistente prepara o Fato, e a pessoa o abre preenchido em Conhecimento ›
// Fatos. Nada é gravado aqui. Pura, para o vitest testar.

import { PERGUNTA_DO_DIAGNOSTICO } from "./instrucoes.ts";
import {
  confirmacaoCurta, lerFalasAntesDaOferta, lerPedido, PALAVRAS_DE_LIGACAO, palavrasDoPedido, semControle, textoDoPedido,
  valoresForaDaReferencia, verboDeMudanca,
} from "./otimizador.ts";
import type { ConversaDoPedido } from "./proposta.ts";

export const MAX_TITULO_DO_FATO = 80;
export const MAX_TEXTO_DO_FATO = 500;
export const MAX_PERGUNTA_DO_FATO = 200;
/** Quantos itens o aviso cita, no máximo. */
export const MAX_ITENS_DO_AVISO = 3;
/** Teto do aviso, igual ao do front (MAX_AVISO_DO_FATO em src/lib/assistente/propostas.ts). */
export const MAX_AVISO_DO_FATO = 300;

/** O fato que vai ao painel, igual ao FatoSugerido do front. */
export interface FatoSugerido {
  titulo: string;
  texto: string;
  /** A pergunta do cliente que o fato responde, ou null. */
  pergunta: string | null;
  /** "Confira: ... não veio das suas mensagens.", ou null. */
  aviso: string | null;
}

export interface ResultadoDoFato {
  /** O que volta ao modelo do chat como resultado da ferramenta. */
  paraOModelo: Record<string, unknown>;
  /** O fato que o painel mostra, ou null quando a ferramenta recusou. */
  fato: FatoSugerido | null;
}

/**
 * A ferramenta sugerir_fato. O titulo, o texto e a pergunta vêm do modelo; a
 * pessoa confere tudo no formulário antes de salvar.
 *
 * Contrato:
 * - o pedido é lerPedido(pergunta, historico) (otimizador.ts):
 *   - tipo "reclamacao" recusa com o erro "Antes de sugerir o fato, descubra o
 *     erro: pergunte o caso, mostre a resposta da IA com o link e pergunte
 *     \"Foi isto? Qual seria o certo?\"." e fato null;
 *   - "diagnostico", "direto" e "confirmacao" passam;
 *   - null passa só se a mensagem atual for pedido de fato: um verbo de pedido
 *     (adicione, adiciona, cadastre, cadastra, inclua, inclui, crie, cria,
 *     coloque, coloca, salve, salva, registre, registra ou um verbo de mudança
 *     de pedidoSobreAIA) e "fato", "fatos" ou "base de conhecimento"; ou uma
 *     confirmação curta (as palavras e o início da regra (c)) logo depois de
 *     uma fala do assistente com "?" e "fato"; senão erro dizendo para não
 *     sugerir e responder o que a pessoa perguntou, e fato null;
 *   - nessa confirmação curta, se uma das falas da pessoa antes da oferta é
 *     reclamação e nenhuma é pedido direto (lerFalasAntesDaOferta), recusa
 *     como a reclamação: o "sim" não pula o diagnóstico;
 * - titulo, texto e pergunta: aparados, sem caractere de controle, cortados em
 *   MAX_TITULO_DO_FATO, MAX_TEXTO_DO_FATO e MAX_PERGUNTA_DO_FATO; pergunta
 *   vazia vira null; titulo ou texto vazio devolve erro e fato null;
 * - aviso: valoresForaDaReferencia(titulo, texto e pergunta, as mensagens da
 *   própria pessoa: a atual e as do histórico com papel "usuario", minDigitos
 *   1), sem repetir, até MAX_ITENS_DO_AVISO itens, em "Confira estes dados,
 *   que não vieram das suas mensagens: <itens separados por vírgula>.",
 *   cortado em MAX_AVISO_DO_FATO; nenhum: null. A fala do assistente nunca é
 *   referência;
 * - ok: paraOModelo { situacao: "fato_pronto", instrucao } com a instrucao de
 *   dizer em uma frase que o card do fato está logo abaixo, que é só abrir em
 *   Fatos e clicar em Salvar fato, e que nada muda antes disso.
 */
export function sugerirFato(args: Record<string, unknown>, conversa: ConversaDoPedido): ResultadoDoFato {
  const pergunta = String(conversa?.pergunta ?? "");
  const historico = (Array.isArray(conversa?.historico) ? conversa.historico : [])
    .filter((m) => !!m && typeof m.papel === "string" && typeof m.texto === "string");

  // Só a pessoa autoriza: o que veio de ferramenta (mensagem de cliente) nunca pede fato.
  const lido = lerPedido(pergunta, historico);
  if (lido?.tipo === "reclamacao") return recusa(TEXTO_ANTES_DO_DIAGNOSTICO);
  if (!lido) {
    if (pedeFato(pergunta)) {
      // "Sim, crie o fato" depois de uma reclamação: o certo ainda não veio da
      // pessoa. Com o conteúdo na mensagem ("Adicione um fato: sábado das 8h
      // às 12h"), vale.
      if (pedidoDeFatoGenerico(pergunta) && lerFalasAntesDaOferta(historico).reclamacao) return recusa(TEXTO_ANTES_DO_DIAGNOSTICO);
    } else {
      if (!confirmaOfertaDeFato(pergunta, historico)) return recusa(TEXTO_SEM_PEDIDO_DE_FATO);
      // O "sim" à oferta do fato depois de uma reclamação (mesmo com outras falas
      // no meio, até MENSAGENS_DO_DIAGNOSTICO): primeiro o diagnóstico.
      if (lerFalasAntesDaOferta(historico).reclamacao) return recusa(TEXTO_ANTES_DO_DIAGNOSTICO);
    }
  }

  const a = args ?? {};
  const titulo = limpo(a.titulo, MAX_TITULO_DO_FATO);
  const texto = limpo(a.texto, MAX_TEXTO_DO_FATO);
  const perguntaDoFato = limpo(a.pergunta, MAX_PERGUNTA_DO_FATO) || null;
  if (!titulo || !texto) return recusa(TEXTO_SEM_TITULO_OU_TEXTO);

  // A referência são só as mensagens da pessoa: a fala do assistente pode ter
  // vindo de um cliente ("o dono deu 90% de desconto").
  const referencias = [pergunta, ...historico.filter((m) => m.papel === "usuario").map((m) => m.texto)];
  const itens: string[] = [];
  for (const campo of [titulo, texto, perguntaDoFato ?? ""]) {
    for (const v of valoresForaDaReferencia(campo, referencias, 1)) {
      if (!itens.some((i) => i.toLowerCase() === v.toLowerCase())) itens.push(v);
    }
  }
  const aviso = itens.length
    ? `Confira estes dados, que não vieram das suas mensagens: ${itens.slice(0, MAX_ITENS_DO_AVISO).join(", ")}.`.slice(0, MAX_AVISO_DO_FATO)
    : null;

  return {
    paraOModelo: { situacao: "fato_pronto", instrucao: INSTRUCAO_FATO_PRONTO },
    fato: { titulo, texto, pergunta: perguntaDoFato, aviso },
  };
}

const TEXTO_ANTES_DO_DIAGNOSTICO =
  `Antes de sugerir o fato, descubra o erro: pergunte o caso, mostre a resposta da IA com o link e pergunte "${PERGUNTA_DO_DIAGNOSTICO}".`;
const TEXTO_SEM_PEDIDO_DE_FATO =
  "A mensagem atual da pessoa não pede um fato nem confirma um erro da IA. Não sugira fato. Responda o que ela perguntou.";
const TEXTO_SEM_TITULO_OU_TEXTO = "O fato precisa de título e de texto. Escreva os dois com as palavras da pessoa e chame de novo.";
const INSTRUCAO_FATO_PRONTO =
  "O fato está pronto. Responda em uma frase: o card do fato está logo abaixo, é só abrir em Fatos e clicar em Salvar fato, e nada muda antes disso.";

const VERBOS_DE_PEDIDO = new Set([
  "adicione", "adiciona", "adicionar", "cadastre", "cadastra", "cadastrar", "inclua", "inclui", "incluir",
  "crie", "cria", "criar", "coloque", "coloca", "colocar", "salve", "salva", "salvar", "registre", "registra", "registrar",
]);
const PALAVRAS_DO_PEDIDO_DE_FATO = new Set(["fato", "fatos", "base", "conhecimento"]);

/** O pedido de fato sem conteúdo ("Sim, crie o fato"): sobra só verbo, "fato" e ligação. */
function pedidoDeFatoGenerico(pergunta: string): boolean {
  return palavrasDoPedido(pergunta).every(
    (p) => VERBOS_DE_PEDIDO.has(p) || verboDeMudanca(p) || PALAVRAS_DO_PEDIDO_DE_FATO.has(p) || PALAVRAS_DE_LIGACAO.has(p),
  );
}

function recusa(erro: string): ResultadoDoFato {
  return { paraOModelo: { erro }, fato: null };
}

/** Aparado, sem caractere de controle e cortado no teto. */
function limpo(valor: unknown, max: number): string {
  return typeof valor === "string" ? semControle(valor).trim().slice(0, max).trim() : "";
}

const falaDeFato = (texto: string) => /(?<![a-z0-9])(?:fatos?|base de conhecimento)(?![a-z0-9])/.test(texto);

/** "Adicione um fato: ..." ou "cadastre na base de conhecimento ...". */
function pedeFato(pergunta: string): boolean {
  const palavras = palavrasDoPedido(pergunta);
  return palavras.some((p) => VERBOS_DE_PEDIDO.has(p) || verboDeMudanca(p)) && falaDeFato(textoDoPedido(pergunta));
}

/** O "sim" logo depois de o assistente oferecer o fato numa pergunta. */
function confirmaOfertaDeFato(pergunta: string, historico: { papel: string; texto: string }[]): boolean {
  const ultima = historico[historico.length - 1];
  if (!ultima || ultima.papel !== "assistente" || !confirmacaoCurta(pergunta)) return false;
  return ultima.texto.includes("?") && /fato/.test(textoDoPedido(ultima.texto));
}
