import { API_SCOPES } from "@/hooks/useApiKeys";

/** O nome que a pessoa lê para um escopo ("Ler contatos", não `contacts:read`). */
export function nomeDoEscopo(valor: string): string {
  return API_SCOPES.find((s) => s.value === valor)?.label ?? valor;
}

/** "Criar e atualizar contatos" no meio da frase: "criar e atualizar contatos". */
const noMeioDaFrase = (nome: string) => nome.charAt(0).toLocaleLowerCase("pt-BR") + nome.slice(1);

/**
 * Os escopos de uma chave em uma frase, na ordem da lista da janela (a mesma em toda
 * linha, para dar para comparar duas chaves). Só o primeiro nome começa com maiúscula, e
 * o ponto e vírgula separa um do outro, porque alguns nomes têm vírgula por dentro ("Ler
 * contatos; criar, mover e atualizar negócios"). Escopo que a tela não conhece vai no fim,
 * com o nome técnico como veio: melhor mostrar do que esconder o que a chave pode fazer.
 */
export function nomesDosEscopos(valores: readonly string[] | null | undefined): string {
  const lista = valores ?? [];
  const conhecidos = API_SCOPES.filter((s) => lista.includes(s.value)).map((s, i) => (i === 0 ? s.label : noMeioDaFrase(s.label)));
  const outros = lista.filter((v) => !API_SCOPES.some((s) => s.value === v));
  const nomes = [...conhecidos, ...outros];
  if (nomes.length === 0) return "Nenhuma permissão";
  return nomes.join("; ");
}
