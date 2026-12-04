import { mensagemDoErro } from "@/lib/importacaoSegundoPlano";
import type { OrigemDaImportacao, ResumoDaImportacao } from "@/lib/importacaoTipos";

/** Textos fixos dos importadores (os da spec, exatos). */
export const TEXTO_AVISO_DEMO = "Os dados de exemplo saem antes de os seus entrarem.";
export const TEXTO_ETAPAS_DEMAIS = "Essa coluna tem etapas demais para virar funil. Os negócios entram no funil atual.";
export const TEXTO_OUTROS_FUNIS = "Negócios de outros funis entram na etapa de mesmo nome, ou na primeira.";
export const TEXTO_SALESFORCE_DEPOIS = "O Salesforce se conecta em Configurações › Importação, depois dos primeiros passos.";
export const TEXTO_VAMOS_TRAZER_TUDO = "Vamos trazer as empresas, os contatos e os negócios.";
export const TEXTO_CRM_VAZIO = "Não encontrei empresas, contatos nem negócios nessa conta.";
/** Onboarding: a ajuda curta da planilha (entra um arquivo só; o resto fica para Configurações). */
export const TEXTO_AJUDA_PLANILHA_ONBOARDING =
  "Suba a planilha em CSV. As colunas são reconhecidas sozinhas, e você marca o que quer trazer. Aqui entra um arquivo; o resto você traz depois em Configurações › Importação.";
export const TEXTO_FUNIL_COM_NEGOCIOS = "Para o funil vir junto, suba a planilha de negócios.";
/** Configurações: a ajuda da planilha, com a ordem entre os tipos e a regra de não duplicar. */
export const TEXTO_AJUDA_PLANILHA_CONFIGURACOES =
  "Exporte em CSV no sistema de origem (HubSpot, Pipedrive, RD Station, Agendor, Kommo, Salesforce, Ploomes, Bitrix24 ou qualquer planilha). O tipo e as colunas são reconhecidos sozinhos. "
  + "Importe empresas antes de contatos e contatos antes de negócios para os vínculos baterem. Linhas com e-mail, telefone ou ID de origem já cadastrados são atualizadas, não duplicadas.";
/** O formato ideal, no passo do arquivo: as colunas de cada tipo, com um exemplo, e o modelo para baixar. */
export const TITULO_MODELO = "Formato ideal da planilha";
export const TEXTO_BAIXAR_MODELO = "Baixar planilha modelo";
export const TEXTO_RESPONSAVEL_NO_MODELO = "Em Responsável, use o e-mail da pessoa no CRM.";
/** A tela das colunas. */
export const TEXTO_TROCAR_TIPO = "Não é? Escolha:";
export const TEXTO_MARQUE_AS_COLUNAS = "Marque as colunas que você quer trazer.";
export const TEXTO_NAO_RECONHECIDA = "não reconhecida";
export const TEXTO_TITULO_DO_CONTATO = "O título de cada negócio será o nome do contato.";
export const TEXTO_SEM_CAMPO_EXTRA = "Atividades não têm campo extra.";
/** O de/para das etapas: cada etapa de lá (o rótulo do campo) vai para uma etapa do funil daqui. */
export const TEXTO_DEPARA_PLANILHA = "Em qual etapa do funil entra cada etapa da planilha";
export function textoDoDeParaDoCrm(funis: number): string {
  return `Em qual etapa do funil entra cada etapa do CRM (${funis} ${funis === 1 ? "funil" : "funis"} lá)`;
}
/** O cartão "Outros" de Outro CRM: leva à conversa "Conectar meu sistema" (manual + chave). */
export const TITULO_OUTROS = "Outros";
export const TEXTO_OUTROS =
  "Seu CRM não está na lista? A assistente lê o manual dele e conecta com a sua chave de acesso. Vêm os clientes e os produtos. Negócios e funil entram por planilha.";
export const TEXTO_MOTOR_OCUPADO = "Já tem uma importação rodando. Espere ela terminar para começar outra.";

/** O link de cada CRM para a pessoa pegar a chave (`CrmProviderInfo.chave`), aberto em outra aba. */
export const TEXTO_LINK_CHAVE = "Abrir a página da chave";
export const TEXTO_LINK_AJUDA = "Abrir a ajuda oficial";
export const TEXTO_EM_INGLES = " (em inglês)";

/**
 * O texto do link e o nome dele para o leitor de tela: o texto visível primeiro, depois o
 * sistema e a aba nova ("Abrir a página da chave, Pipedrive, em outra aba"). O sistema
 * vai sem artigo: "a Kommo" e "o Pipedrive" pedem artigos diferentes.
 */
export function textoDoLinkDaChave(sistema: string, chave: { direto: boolean; ingles?: boolean }): { texto: string; rotulo: string } {
  const texto = `${chave.direto ? TEXTO_LINK_CHAVE : TEXTO_LINK_AJUDA}${chave.ingles ? TEXTO_EM_INGLES : ""}`;
  return { texto, rotulo: `${texto}, ${sistema}, em outra aba` };
}

/** Erro cuja mensagem vale sozinha na tela, sem o prefixo "Não deu para começar a importação". */
export class ErroComTextoProprio extends Error {
  constructor(texto: string) {
    super(texto);
    this.name = "ErroComTextoProprio";
  }
}

/** O motor desta aba já roda outro plano: o texto vale sozinho, sem o "Não deu para começar". */
export class MotorOcupado extends ErroComTextoProprio {
  constructor() {
    super(TEXTO_MOTOR_OCUPADO);
    this.name = "MotorOcupado";
  }
}

/** "Parece uma planilha de Contatos." (`rotulo` = o nome do tipo na tela). */
export function textoDoTipo(rotulo: string): string {
  return `Parece uma planilha de ${rotulo}.`;
}

/** "vai para E-mail" (campo reconhecido) ou `campo extra "Observações"` (coluna marcada sem campo). */
export function textoDoDestino(rotuloDoCampo: string | null, cabecalho: string): string {
  return rotuloDoCampo ? `vai para ${rotuloDoCampo}` : `campo extra "${cabecalho}"`;
}

/** "Seu funil vai ficar assim: A → B → C". */
export function textoDoFunil(etapas: string[]): string {
  return `Seu funil vai ficar assim: ${etapas.join(" → ")}`;
}

/**
 * O motivo vai no meio de uma frase: sem o ponto final dele, para não sair "..".
 * O erro do supabase é um objeto simples com `message`: `mensagemDoErro` lê.
 */
export function textoDoErroAoComecar(e: unknown): string {
  // MotorOcupado herda daqui: as duas valem sozinhas.
  if (e instanceof ErroComTextoProprio) return e.message;
  const motivo = mensagemDoErro(e ?? "").trim().replace(/[.!\s]+$/, "") || "erro inesperado";
  return `Não deu para começar a importação: ${motivo}. Tente de novo.`;
}

/** O botão desligado porque o motor roda outra importação, com o andamento dela. */
export function textoDeEspera(barra: string | null): string {
  return `${barra ?? "Importando"}. Espere terminar para começar outra.`;
}

/** Plural simples dos contadores do resultado ("1 criado", "2 criados"). */
export function plural(n: number, singular: string): string {
  // "3.870", com o ponto do milhar, como no resto da tela.
  return `${n.toLocaleString("pt-BR")} ${singular}${n === 1 ? "" : "s"}`;
}

/** A origem como chave: a planilha pelo arquivo, o CRM pelo provedor (uma conexão por provedor). */
export function chaveDaOrigem(o: OrigemDaImportacao): string {
  return o.tipo === "planilha" ? `planilha:${o.arquivo}` : `crm:${o.provedor}`;
}

/** Soma dos contadores de todos os tipos do resumo. */
export function totaisDoResumo(r: ResumoDaImportacao): { criados: number; atualizados: number; erros: number; pulados: number } {
  return r.porTipo.reduce(
    (acc, t) => ({
      criados: acc.criados + t.criados, atualizados: acc.atualizados + t.atualizados, erros: acc.erros + t.erros, pulados: acc.pulados + (t.pulados ?? 0),
    }),
    { criados: 0, atualizados: 0, erros: 0, pulados: 0 },
  );
}

/** "1 mensagem", "3 mensagens" (o `plural` só põe o "s"). */
export function mensagens(n: number): string {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? "mensagem" : "mensagens"}`;
}
