/**
 * Se a organização já tem follow-up montado, para o Kit inicial (CFG-1): "sim" com a
 * configuração ou algum passo; "nao" só quando as duas leituras voltaram vazias; "nao-sei"
 * enquanto lê ou quando falhou. Na dúvida o kit age como "sim" (vem desmarcado e avisa):
 * aplicar por cima apaga os passos de hoje e desliga a cadência.
 */
export type SituacaoDoFollowup = "sim" | "nao" | "nao-sei";

type Leitura<T> = { data?: T; isSuccess?: boolean };

export function situacaoDoFollowup(config: Leitura<unknown | null>, passos: Leitura<readonly unknown[]>): SituacaoDoFollowup {
  if (config.data || (passos.data?.length ?? 0) > 0) return "sim";
  if (config.isSuccess && passos.isSuccess) return "nao";
  return "nao-sei";
}
