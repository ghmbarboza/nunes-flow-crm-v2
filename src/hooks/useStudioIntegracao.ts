import { useMutation } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction, MSG_SESSAO_EXPIRADA } from "@/integrations/supabase/functionError";
import type { PreviaReceita, TracePassoReceita } from "@/hooks/useWebhooks";

/**
 * O Studio de integração fala com a function integration-studio: lê a
 * documentação por URL, pede ao agente a receita (com análise em português)
 * e, depois de um Testar que falhou, pede a correção. Nada é gravado por
 * aqui; o destino só nasce quando a pessoa segue para o teste (useWebhooks).
 */

export interface DocumentoStudio {
  nome: string;
  texto: string;
  /** De onde veio, para a lista da tela. */
  origem: "url" | "arquivo" | "texto";
}

export interface SegredoStudio {
  servico: string;
  tipo: string;
  o_que_colar: string;
}

export interface PassoResumoStudio {
  id: string;
  titulo: string;
  faz: string;
}

export interface AnaliseStudio {
  resumo: Record<string, PassoResumoStudio[]>;
  segredos: SegredoStudio[];
  teste_cria: string;
  suposicoes: string[];
  perguntas: string[];
}

export interface PedidoStudio {
  ferramenta: string;
  objetivo: string;
  eventos: string[];
  documentos: { nome: string; texto: string }[];
}

export interface ResultadoGeracao {
  ok: true;
  cabe: boolean;
  motivo: string | null;
  receita: Record<string, unknown> | null;
  analise: AnaliseStudio;
  previa: PreviaReceita | null;
  revisao: { problemas: string[]; aplicada: boolean } | null;
}

export interface ResultadoCorrecao {
  ok: true;
  diagnostico: string;
  mudancas: string[];
  receita: Record<string, unknown> | null;
  previa: PreviaReceita | null;
}

async function chamarStudio<T>(body: object, padrao: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke("integration-studio", { body });
  if (error) throw await erroDeFunction(error, padrao);
  if (data?.error) throw new Error(data.error);
  return data as T;
}

/** Baixa e limpa as páginas de documentação (só https, endereço público, 2 MB). */
export function useLerDocumentacao() {
  return useMutation({
    mutationFn: (urls: string[]) =>
      chamarStudio<{ ok: true; documentos: { nome: string; texto: string }[]; erros: { url: string; erro: string }[] }>(
        { action: "ler_documentacao", urls },
        "Não foi possível ler a documentação.",
      ),
  });
}

/** O agente escreve, repara e revisa a receita; devolve também a prévia das requisições. */
export function useGerarReceita() {
  return useMutation({
    mutationFn: (pedido: PedidoStudio) =>
      chamarStudio<ResultadoGeracao>({ action: "gerar", ...pedido }, "O agente não conseguiu escrever a receita."),
  });
}

/** Depois de um Testar que falhou: diagnóstico e receita corrigida (ou só o diagnóstico). */
export function useCorrigirReceita() {
  return useMutation({
    mutationFn: (entrada: PedidoStudio & { receita: Record<string, unknown>; trace: TracePassoReceita[]; erro: string | null }) =>
      chamarStudio<ResultadoCorrecao>({ action: "corrigir", ...entrada }, "O agente não conseguiu corrigir a receita."),
  });
}

/** Eventos do FlowCRM que o Studio oferece, com o nome que a pessoa entende. */
export const EVENTOS_STUDIO: { id: string; titulo: string; descricao: string }[] = [
  { id: "deal.won", titulo: "Negócio ganho", descricao: "Quando uma venda fecha. O caso mais comum: virar cliente e pedido na ferramenta." },
  { id: "deal.created", titulo: "Negócio criado", descricao: "Quando uma oportunidade entra no funil." },
  { id: "deal.stage_changed", titulo: "Negócio mudou de etapa", descricao: "A cada avanço no funil." },
  { id: "deal.lost", titulo: "Negócio perdido", descricao: "Quando uma oportunidade é marcada como perdida." },
  { id: "contact.created", titulo: "Contato criado", descricao: "Quando um contato novo aparece no CRM." },
  { id: "contact.updated", titulo: "Contato atualizado", descricao: "Quando nome, e-mail, telefone ou campos extras mudam." },
  { id: "activity.created", titulo: "Atividade registrada", descricao: "Tarefa, reunião, ligação, nota ou e-mail." },
  { id: "nps.submitted", titulo: "NPS respondido", descricao: "Quando um cliente responde a pesquisa." },
];

export function tituloDoEvento(id: string): string {
  return EVENTOS_STUDIO.find((e) => e.id === id)?.titulo ?? id;
}

export interface ResultadoTesteStudio {
  ok: boolean;
  status_code: number | null;
  resposta: string | null;
  trace: TracePassoReceita[];
  erro: string | null;
}

/**
 * O Testar do webhook-dispatcher, lendo o corpo também quando falha: numa
 * receita o que importa na falha é o trace (qual passo, status e resposta),
 * que o invoke esconde atrás do erro genérico de non-2xx.
 */
export function useTestarReceita() {
  return useMutation({
    mutationFn: async (endpointId: string): Promise<ResultadoTesteStudio> => {
      const { data, error } = await supabase.functions.invoke("webhook-dispatcher", { body: { action: "test", endpoint_id: endpointId } });
      if (error) {
        if (error instanceof FunctionsHttpError) {
          const resp = error.context as Response | undefined;
          const corpo = typeof resp?.json === "function" ? await resp.json().catch(() => null) : null;
          if (resp?.status === 401) throw new Error(MSG_SESSAO_EXPIRADA);
          if (corpo && Array.isArray(corpo.trace)) {
            return {
              ok: false,
              status_code: typeof corpo.status_code === "number" ? corpo.status_code : null,
              resposta: typeof corpo.resposta === "string" ? corpo.resposta : null,
              trace: corpo.trace as TracePassoReceita[],
              erro: typeof corpo.error === "string" ? corpo.error : "O teste falhou.",
            };
          }
          throw new Error(typeof corpo?.error === "string" ? corpo.error : "O teste falhou.");
        }
        throw await erroDeFunction(error, "O teste falhou.");
      }
      if (data?.error) throw new Error(String(data.error));
      return {
        ok: true,
        status_code: typeof data?.status_code === "number" ? data.status_code : null,
        resposta: typeof data?.resposta === "string" ? data.resposta : null,
        trace: Array.isArray(data?.trace) ? (data.trace as TracePassoReceita[]) : [],
        erro: null,
      };
    },
  });
}
