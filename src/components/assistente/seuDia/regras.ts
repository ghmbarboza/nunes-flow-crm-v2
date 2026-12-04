/**
 * Regras puras da tela do "Seu dia" (docs/spec-assistente-seu-dia.md, seções 1,
 * 1a e 1b): o que fecha o painel, a saudação de hoje, o dia vazio e os textos
 * de cada ação aplicada. Puro, para o vitest testar sem montar a tela.
 */

import { NOTA_DO_SEU_DIA, rotaDaConversa, type SeuDia, type TipoDeLinha } from "@/lib/assistente/seuDia";

/** O título da nota: o mesmo da anotação da ficha do contato. O texto vai no corpo. */
export const TITULO_DA_NOTA = "Anotação";
export const TEXTO_ABRIR_CONVERSA = "Abrir conversa";
export const TEXTO_CARREGANDO = "Carregando o seu dia";
/** Quando a function não diz o motivo. */
export const ERRO_DO_RASCUNHO = "Não foi possível escrever o rascunho. Tente de novo.";
/** O cartão vem sob demanda: enquanto chega, e quando não chega (sem rede, ou o site mudou de versão). */
export const TEXTO_CARREGANDO_CARTAO = "Carregando…";
export const ERRO_DO_CARTAO = "Não foi possível abrir. Recarregue a página e tente de novo.";
export const TEXTO_ABRIR_NEGOCIO = "Abrir o negócio";

/** A janela do negócio em Negócios: o `?negocio=` que o useNegocioAberto lê. */
export function rotaDoNegocio(id: string): string {
  return `/deals?${new URLSearchParams({ negocio: id })}`;
}

/** A saudação de hoje do painel: a que fica com erro (spec, seção 1b, "Tela inicial"). */
export function saudacaoDeHoje(primeiroNome: string | null): string {
  const nome = (primeiroNome ?? "").trim();
  return nome ? `Oi, ${nome}. Em que posso te ajudar?` : "Oi. Em que posso te ajudar?";
}

// A rota de conversa sai do rotaDaConversa: se ela mudar, a regra acompanha.
const BASE = "https://seu-dia.invalid";
const MODELO = new URL(rotaDaConversa("x"), BASE);
const PARAMETRO = [...MODELO.searchParams.keys()][0];

/**
 * A rota abre uma conversa? Essas fecham o painel em qualquer largura (o
 * "Responder" e o rascunho, seção 1b): ele cobriria o campo de mensagem.
 */
export function ehRotaDeConversa(rota: string): boolean {
  let url: URL;
  try {
    url = new URL(rota, BASE);
  } catch {
    return false;
  }
  return url.origin === MODELO.origin && url.pathname === MODELO.pathname && !!url.searchParams.get(PARAMETRO);
}

/** As linhas do que fazer hoje. Meta e operação são informação: não enchem o dia. */
const LINHAS_DO_DIA: readonly TipoDeLinha[] = ["esperando", "reunioes", "tarefas", "parados"];

/**
 * O dia vazio da spec: nada esperando, nenhuma tarefa, nenhum parado e nenhuma
 * reunião. Lido nas linhas, para o "Nada esperando você" nunca aparecer ao lado
 * de uma linha "Esperando você".
 */
export function diaVazio(seuDia: SeuDia): boolean {
  return !seuDia.linhas.some((l) => LINHAS_DO_DIA.includes(l.tipo) && l.itens.length > 0);
}

/** Uma ação que mudou o CRM: deixa nota, avisa e recarrega. */
export type AcaoAplicada =
  | { tipo: "etapa"; etapa: string }
  | { tipo: "ganho" }
  | { tipo: "perdido" }
  | { tipo: "tarefa" };

/** O texto da nota no histórico. Começa com NOTA_DO_SEU_DIA: é o registro de que veio do assistente. */
export function notaDoSeuDia(acao: AcaoAplicada): string {
  switch (acao.tipo) {
    case "etapa":
      return `${NOTA_DO_SEU_DIA}etapa mudada para ${acao.etapa}.`;
    case "ganho":
      return `${NOTA_DO_SEU_DIA}negócio ganho.`;
    case "perdido":
      return `${NOTA_DO_SEU_DIA}negócio perdido.`;
    case "tarefa":
      return `${NOTA_DO_SEU_DIA}tarefa criada.`;
  }
}

/** O aviso curto de sucesso: o item some da lista, então a pessoa precisa saber que deu certo. */
export function avisoDoSeuDia(acao: AcaoAplicada): string {
  switch (acao.tipo) {
    case "etapa":
      return `Negócio movido para ${acao.etapa}.`;
    case "ganho":
      return "Negócio marcado como ganho.";
    case "perdido":
      return "Negócio marcado como perdido.";
    case "tarefa":
      return "Tarefa criada.";
  }
}

/** Ganho e Perdido mudam o realizado da meta (linha 5): a meta também é recarregada. */
export function mudaAMeta(acao: AcaoAplicada): boolean {
  return acao.tipo === "ganho" || acao.tipo === "perdido";
}
