/**
 * A planilha modelo do importador: as colunas ideais de cada tipo, com um
 * exemplo, e o CSV para baixar. Os nomes das colunas são os que o importador
 * já reconhece sozinho (`identificarPlanilha`), então o modelo preenchido sobe
 * sem acertar nada no passo das colunas.
 */
import { toCsv } from "@/lib/csv";
import type { ImportKind } from "@/lib/importacao";

export interface ColunaDoModelo {
  /** O nome da coluna na planilha. */
  nome: string;
  /** O campo do importador em que ela cai. */
  campo: string;
  /** Um valor de exemplo, só para a tela: o arquivo sai sem linha de exemplo. */
  exemplo: string;
}

export interface ModeloDaPlanilha {
  tipo: ImportKind;
  colunas: ColunaDoModelo[];
  /** O mínimo que cada linha precisa ter (as mesmas regras do motor da importação). */
  nota: string;
  /** O nome do arquivo baixado. */
  arquivo: string;
}

const RESPONSAVEL: ColunaDoModelo = { nome: "Responsável", campo: "owner_email", exemplo: "ana@exemplo.com.br" };

export const MODELOS_DA_PLANILHA: Record<ImportKind, ModeloDaPlanilha> = {
  deals: {
    tipo: "deals",
    colunas: [
      { nome: "Título", campo: "title", exemplo: "Site novo da Padaria Sol" },
      { nome: "Valor", campo: "value", exemplo: "4.500,00" },
      { nome: "Etapa", campo: "stage", exemplo: "Proposta" },
      { nome: "Status", campo: "status", exemplo: "Aberto" },
      { nome: "Contato", campo: "contact_name", exemplo: "Marina Costa" },
      { nome: "E-mail do contato", campo: "contact_email", exemplo: "marina@exemplo.com.br" },
      { nome: "Telefone do contato", campo: "contact_phone", exemplo: "(11) 98765-4321" },
      { nome: "Empresa", campo: "company", exemplo: "Padaria Sol" },
      RESPONSAVEL,
      { nome: "Data de fechamento", campo: "close_date", exemplo: "15/12/2026" },
    ],
    nota: "Só o Título é obrigatório. Com Contato e Empresa preenchidos, os dois entram juntos.",
    arquivo: "modelo-negocios.csv",
  },
  contacts: {
    tipo: "contacts",
    colunas: [
      { nome: "Nome", campo: "name", exemplo: "Marina Costa" },
      { nome: "E-mail", campo: "email", exemplo: "marina@exemplo.com.br" },
      { nome: "Telefone", campo: "phone", exemplo: "(11) 3456-7890" },
      { nome: "WhatsApp", campo: "whatsapp_phone", exemplo: "(11) 98765-4321" },
      { nome: "Cargo", campo: "title", exemplo: "Sócia" },
      { nome: "Empresa", campo: "company", exemplo: "Padaria Sol" },
      { nome: "Origem", campo: "source", exemplo: "Instagram" },
      RESPONSAVEL,
      { nome: "Tags", campo: "tags", exemplo: "padaria, indicação" },
    ],
    nota: "Cada linha precisa de Nome, E-mail ou Telefone.",
    arquivo: "modelo-contatos.csv",
  },
  companies: {
    tipo: "companies",
    colunas: [
      { nome: "Nome", campo: "name", exemplo: "Padaria Sol" },
      { nome: "Domínio", campo: "domain", exemplo: "exemplo.com.br" },
      { nome: "Site", campo: "website", exemplo: "https://exemplo.com.br" },
      { nome: "Segmento", campo: "industry", exemplo: "Alimentação" },
      { nome: "Porte", campo: "size", exemplo: "Pequena" },
      RESPONSAVEL,
    ],
    nota: "Cada linha precisa de Nome ou Domínio.",
    arquivo: "modelo-empresas.csv",
  },
  activities: {
    tipo: "activities",
    colunas: [
      { nome: "Tipo", campo: "type", exemplo: "Ligação" },
      { nome: "Título", campo: "title", exemplo: "Retornar sobre a proposta" },
      { nome: "Descrição", campo: "body", exemplo: "Confirmar o prazo de entrega" },
      { nome: "Data", campo: "due_date", exemplo: "15/12/2026" },
      { nome: "Concluída", campo: "completed", exemplo: "Não" },
      { nome: "E-mail do contato", campo: "contact_email", exemplo: "marina@exemplo.com.br" },
      { nome: "Telefone do contato", campo: "contact_phone", exemplo: "(11) 98765-4321" },
      { nome: "Negócio", campo: "deal_title", exemplo: "Site novo da Padaria Sol" },
      RESPONSAVEL,
    ],
    nota: "Só o Título é obrigatório. A atividade acha o contato pelo e-mail ou pelo telefone com DDD.",
    arquivo: "modelo-atividades.csv",
  },
};

/** Negócios primeiro: a planilha de negócios também traz os contatos, as empresas e o funil. */
const ORDEM: readonly ImportKind[] = ["deals", "contacts", "companies", "activities"];

/** As abas do modelo, na ordem, só com os tipos que o importador oferece. */
export function ordemDosModelos(tipos: readonly ImportKind[]): ImportKind[] {
  return ORDEM.filter((t) => tipos.includes(t));
}

/** O arquivo do modelo: só o cabeçalho, com `;` para o Excel em português abrir em colunas. */
export function csvDoModelo(tipo: ImportKind): string {
  return toCsv(MODELOS_DA_PLANILHA[tipo].colunas.map((c) => c.nome), [], ";");
}
