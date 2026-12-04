import type { WebhookFormato } from "@/hooks/useWebhooks";

/** Os textos e o formatador do diálogo "Ver o que foi enviado" (EnvioDaEntrega.tsx), à parte para os testes. */

export const ERRO_ENVIO = "Não deu para montar o envio. Tente de novo.";
export const AVISO_RECEITA_ANTIGA = "A versão da receita usada neste envio não ficou guardada. Mostro com a receita de hoje.";
export const ROTULO_CORPO_DA_FALHA = "Corpo enviado, guardado na falha com CPF, telefone e e-mail mascarados";
export const MONTANDO = "Montando o envio…";

export const DESCRICAO_RECEITA = "Montado de novo a partir da receita, do evento e das respostas guardadas. Nada é enviado de novo.";
export const DESCRICAO_EVENTO = "Montado de novo a partir do evento guardado. Nada é enviado de novo.";

/** A descrição do diálogo: a receita usa as respostas guardadas; os outros formatos, só o evento. */
export function descricaoDoEnvio(formato: WebhookFormato | null | undefined): string {
  return formato === "receita" ? DESCRICAO_RECEITA : DESCRICAO_EVENTO;
}

/** O anúncio da região viva quando o envio fica pronto. */
export function envioMontado(passos: number): string {
  return `Envio montado, com ${passos} ${passos === 1 ? "passo" : "passos"}.`;
}

/** JSON vira JSON indentado; o resto fica como veio. */
export function formatarCorpo(corpo: string): string {
  const t = corpo.trim();
  if (!t.startsWith("{") && !t.startsWith("[")) return corpo;
  try {
    return JSON.stringify(JSON.parse(t), null, 2);
  } catch {
    return corpo;
  }
}
