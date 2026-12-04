import { ListaComIniciais } from "./Lista";
import type { PropsMiniatura } from "./tipos";

// Durações inventadas: a ligação de exemplo não tem medição de verdade.
const DURACOES = ["4 min", "2 min", "7 min", "1 min"];
const SENTIDOS = ["Recebida", "Feita"];

export function MiniaturaVoz({ exemplos }: PropsMiniatura) {
  const ligacoes = exemplos.contatos.map((c, i) => ({ nome: c.nome, detalhe: SENTIDOS[i % SENTIDOS.length] }));
  return (
    <ListaComIniciais itens={ligacoes} rotulo="Ligações de exemplo" lateral={(i) => DURACOES[i % DURACOES.length]} />
  );
}
