import { ListaComIniciais } from "./Lista";
import type { PropsMiniatura } from "./tipos";

export function MiniaturaEmpresas({ exemplos }: PropsMiniatura) {
  return <ListaComIniciais itens={exemplos.empresas} rotulo="Empresas de exemplo" />;
}
