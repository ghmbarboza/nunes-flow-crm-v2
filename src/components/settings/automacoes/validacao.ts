import { ACTIONS, type ActionType, type AutomationAction } from "@/hooks/useAutomations";

/**
 * O que falta em cada ação para ela rodar (INT-24): sem isso, cada execução falha no
 * dispatcher ("template_id ausente"). A abordagem da IA não tem: a instrução é opcional.
 */
export const FALTA_NA_ACAO: Record<ActionType, string | null> = {
  send_email: "Escolha o modelo de e-mail.",
  create_activity: "Escreva o título da tarefa.",
  move_deal: "Escolha a etapa.",
  add_tag: "Escolha a tag.",
  notify_agent: "Escreva a mensagem do aviso.",
  start_sequence: "Escolha a sequência.",
  ai_outreach: null,
  send_whatsapp: "Escreva a mensagem.",
};

/** O erro de cada campo do construtor; `porAcao[i]` é o do parâmetro da ação i. */
export type ErrosDaAutomacao = { nome?: string; acoes?: string; porAcao: (string | undefined)[] };

/** As mensagens de erro de cada campo; nenhuma quando dá para salvar. */
export function errosDaAutomacao(nome: string, acoes: readonly AutomationAction[]): ErrosDaAutomacao {
  const porAcao = acoes.map((a) => {
    const meta = ACTIONS.find((m) => m.value === a.type);
    const falta = FALTA_NA_ACAO[a.type];
    if (!meta || !falta) return undefined;
    return (a.params[meta.param] ?? "").trim() ? undefined : falta;
  });
  return {
    nome: nome.trim() ? undefined : "Informe o nome da automação.",
    acoes: acoes.length === 0 ? "Adicione ao menos uma ação." : undefined,
    porAcao,
  };
}

export const temErro = (e: ErrosDaAutomacao) => !!e.nome || !!e.acoes || e.porAcao.some(Boolean);
