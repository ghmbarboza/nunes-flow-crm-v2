import type { ImportKind, ImportSource } from "@/lib/importacao";
import type { CrmEntity, CrmProvider } from "@/hooks/useCrmConnections";

/**
 * Os tipos da importação que roda em segundo plano (Primeiros passos e
 * Configurações › Importação). O importador monta um plano, o motor
 * (`importacaoSegundoPlano.ts`) roda o plano e conta o andamento, e as telas
 * leem o estado.
 */

/** De onde os dados vêm. `nome` é o rótulo do CRM ("Pipedrive"). */
export type OrigemDaImportacao =
  | { tipo: "planilha"; arquivo: string }
  | { tipo: "crm"; provedor: CrmProvider; nome: string };

/** Uma planilha: um tipo de registro por arquivo, já com o de/para das colunas. */
export interface PlanoDaPlanilha {
  tipo: "planilha";
  kind: ImportKind;
  source: ImportSource;
  fileName: string;
  headers: string[];
  rows: string[][];
  lineNumbers: number[];
  mapping: Record<number, string>;
  /** De/para de etapas (nome na planilha → id da etapa). Vazio quando o funil vem da própria planilha. */
  stages: Record<string, string>;
  /**
   * As etapas que viram o funil, na ordem em que aparecem (só no onboarding e
   * só sem negócios na empresa). null mantém o funil como está.
   */
  funil: string[] | null;
}

/** Um CRM conectado: empresas, contatos e negócios, nessa ordem (os vínculos dependem dela). */
export interface PlanoDoCrm {
  tipo: "crm";
  connectionId: string;
  provedor: CrmProvider;
  nome: string;
  /** Na ordem de `CRM_SYNC_ORDER`. */
  kinds: CrmEntity[];
  stageMap: Record<string, string>;
  /** As etapas do primeiro funil do CRM que viram o funil (só no onboarding e só sem negócios). null mantém. */
  funil: string[] | null;
  /** Soma das contagens que o CRM informou na estrutura, quando informou. */
  totalEsperado: number | null;
}

export type PlanoDeImportacao = PlanoDaPlanilha | PlanoDoCrm;

export interface ContagemPorTipo {
  contatos: number;
  empresas: number;
  negocios: number;
  atividades: number;
}

/** O resultado de um tipo (a planilha tem um; o CRM, um por tipo sincronizado). */
export interface ResultadoPorTipo {
  kind: ImportKind;
  importId: string;
  /** Linhas ou registros processados. */
  total: number;
  criados: number;
  atualizados: number;
  erros: number;
  /** Linhas que já estavam aqui e não tinham o que completar ("skipped" do servidor). O CRM não conta: 0. */
  pulados?: number;
  /** CRM: o tipo que estava rodando quando a importação falhou (parou no meio). */
  parou?: boolean;
}

export interface ResumoDaImportacao {
  origem: OrigemDaImportacao;
  /** Na ordem em que rodaram. O que entrou é criados + atualizados. */
  porTipo: ResultadoPorTipo[];
  /** Os erros por linha da planilha (até 50), para a lista do resultado. Vazio no CRM. */
  errosPorLinha: { row_number: number; error: string }[];
}

/** O estado do motor nesta aba. Fechar ou recarregar a aba para a importação. */
export type EstadoDaImportacao =
  | { fase: "parada" }
  | { fase: "rodando"; origem: OrigemDaImportacao; feitas: number; total: number | null; importIds: string[] }
  | { fase: "concluida"; resumo: ResumoDaImportacao }
  | { fase: "falhou"; resumo: ResumoDaImportacao; mensagem: string };

/** Como uma linha de `imports` aparece para a pessoa. */
export type SituacaoDaImportacao = "andamento" | "concluida" | "falhou" | "desfeita" | "parou";
