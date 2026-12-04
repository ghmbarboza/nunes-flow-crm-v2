// Textos em português do que a function `conexao` grava em ultimo_erro e
// devolve ao app (módulo puro). Frases curtas, sem termo técnico, no padrão
// "Não deu para…" + o que fazer.

import type { AreaSync, Motivo } from "./tipos.ts";

const NOME_DA_AREA: Record<AreaSync, string> = {
  clientes: "os clientes",
  produtos: "os produtos",
  estoque: "o estoque",
};

/** "no Bling" ou, sem nome, "no seu sistema". */
export function noSistema(nome: string | null | undefined): string {
  const n = (nome ?? "").trim();
  return n ? `no ${n}` : "no seu sistema";
}

/** "o Bling" ou "o seu sistema". */
export function oSistema(nome: string | null | undefined): string {
  const n = (nome ?? "").trim();
  return n ? `o ${n}` : "o seu sistema";
}

export function mensagemDoMotivo(motivo: Motivo, area: AreaSync | null, nome: string | null): string {
  const oQue = area ? NOME_DA_AREA[area] : "os dados";
  const no = noSistema(nome);
  const o = oSistema(nome);
  const O = o.charAt(0).toUpperCase() + o.slice(1);
  switch (motivo) {
    case "chave_recusada":
      return `Não deu para entrar ${no}: a chave de acesso foi recusada. Gere uma chave nova ${no} e conecte de novo.`;
    case "sem_permissao":
      return `Não deu para ler ${oQue} ${no}: a chave de acesso não tem permissão para isso. Libere essa permissão ${no} e tente de novo.`;
    case "nao_encontrado":
      return `Não deu para achar ${oQue} ${no}. O endereço pode ter mudado. Peça ajuda para ajustar a conexão.`;
    case "demorou":
      return `${O} demorou demais para responder. Vou tentar de novo daqui a pouco.`;
    case "pediu_espera":
      return `${O} pediu para esperar um pouco. Vou continuar daqui a pouco.`;
    case "recusou_dados":
      return `${O} recusou o pedido para ler ${oQue}. Peça ajuda para ajustar a conexão.`;
    case "rede":
      return `Não deu para falar com ${o} agora. Vou tentar de novo daqui a pouco.`;
    case "receita_invalida":
      return `Não deu para ler ${oQue} ${no}: a conexão precisa de um ajuste. Peça ajuda para ajustar a conexão.`;
    default:
      return `Não deu para ler ${oQue} ${no}. Vou tentar de novo daqui a pouco.`;
  }
}

/** Erro inesperado (banco, exceção) durante a sincronização. */
export function mensagemDeFalhaInterna(nome: string | null): string {
  return `Não deu para terminar de trazer os dados ${noSistema(nome)}. Vou tentar de novo daqui a pouco.`;
}
