import { ListaComIniciais } from "./Lista";
import type { PropsMiniatura } from "./tipos";

export function MiniaturaContatos({ exemplos }: PropsMiniatura) {
  return <ListaComIniciais itens={exemplos.contatos} rotulo="Contatos de exemplo" />;
}
