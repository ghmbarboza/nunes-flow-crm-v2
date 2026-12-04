/**
 * A situação do domínio e dos registros, como o Resend devolve, em português. O
 * Resend responde em inglês ("pending", "verified"); a tela não mostra inglês.
 * Situação desconhecida aparece como veio, para não esconder nada.
 */
const SITUACOES: Record<string, string> = {
  verified: "verificado",
  pending: "aguardando",
  not_started: "não começou",
  failed: "falhou",
  temporary_failure: "falha temporária",
};

export function situacaoNoResend(status: string | null | undefined): string {
  if (!status) return "";
  return SITUACOES[status] ?? status;
}
