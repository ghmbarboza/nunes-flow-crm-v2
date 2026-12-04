import { toast } from "sonner";
import type { Classes } from "@/components/via";
import type { EndpointInput, WebhookFormato } from "@/hooks/useWebhooks";
import estilos from "./pecas.module.css";

/** As classes dos cartões do ERP e dos Webhooks: os dois usam o mesmo desenho. */
export const s = estilos as Classes<
  | "secoes" | "secao" | "pilha" | "parte" | "recolhivelNaSecao" | "grade" | "campoComBotao" | "botoes" | "acoes" | "rotulo"
  | "texto" | "erro" | "grupo" | "opcoes" | "opcao" | "codigo" | "bloco" | "mono" | "exemplo" | "lista" | "mapa" | "mapaLinha"
  | "seta" | "celulaDupla" | "celulaTitulo" | "celulaApoio" | "celulaErro" | "meta" | "selos"
  | "detalheTopo" | "detalheTitulo" | "segredo" | "valorSegredo" | "trace" | "traceErro" | "link" | "erros" | "pilhaJunta"
  | "tabelaNoCartao" | "tabelaNoDetalhe" | "destinos" | "formulario"
>;

/** O ícone dos itens do menu da linha. */
export const ICONE_MENU = "mr-2 h-4 w-4";

/**
 * Copia e avisa ("Chave copiada."). O navegador pode negar (permissão, iframe, navegador antigo): sem o
 * catch, o botão "não faz nada" e a promessa estoura sem aviso.
 */
export async function copiar(texto: string, aviso: string) {
  try {
    await navigator.clipboard.writeText(texto);
    // Copiar não muda nada na tela: o aviso é a única prova de que deu certo.
    toast.success(aviso);
  } catch {
    toast.error("Não foi possível copiar automaticamente. Selecione o texto e copie à mão.");
  }
}

/** Plural simples da contagem: "1 evento", "3 eventos". */
export function contagem(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** O destino novo começa assim: padrão do FlowCRM, ativo, sem eventos. */
export const DESTINO_VAZIO: EndpointInput = { name: "", url: "", events: [], format: "flowcrm", is_active: true, recipe: "" };

/** O formato gravado, com o padrão quando é outro valor (como a tela sempre tratou). */
export function formatoDe(format: string): WebhookFormato {
  return (["painel_preditivo", "receita"].includes(format) ? format : "flowcrm") as WebhookFormato;
}
