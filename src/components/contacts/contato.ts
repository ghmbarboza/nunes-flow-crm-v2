import type { TomEstado } from "@/components/via";
import type { Contact, ContactStatus } from "@/hooks/useContacts";

/** O status do contato no `Estado` do kit: a cor reforça, quem informa é o texto. */
export const TOM_DO_STATUS: Record<ContactStatus, TomEstado> = {
  lead: "neutro",
  prospect: "andamento",
  customer: "sucesso",
  churned: "erro",
};

/** Nome e sobrenome; sem nenhum dos dois, "Sem nome" (o contato que chegou só pelo WhatsApp). */
export function nomeDoContato(contato: Pick<Contact, "first_name" | "last_name">): string {
  return [contato.first_name, contato.last_name].filter(Boolean).join(" ").trim() || "Sem nome";
}

/** "1 contato", "1.234 contatos". */
export function contagemDeContatos(n: number): string {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? "contato" : "contatos"}`;
}

const NOMES = new Intl.Collator("pt-BR");

/**
 * "Maior pontuação" em Contatos: a pontuação maior primeiro e, no empate, o nome em
 * ordem alfabética. Devolve uma lista nova: a do banco fica como veio.
 */
export function ordenarPorPontuacao<T extends Pick<Contact, "first_name" | "last_name" | "lead_score">>(
  contatos: readonly T[],
): T[] {
  return [...contatos].sort(
    (a, b) => b.lead_score - a.lead_score || NOMES.compare(nomeDoContato(a), nomeDoContato(b)),
  );
}
