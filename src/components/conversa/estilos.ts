import type { Classes } from "@/components/via/cx";
import estilos from "./Conversa.module.css";

/**
 * As classes da folha da conversa, tipadas. As peças daqui e as telas que montam
 * uma conversa (o onboarding, a de conectar o sistema) usam esta mesma folha:
 * a moldura (`pagina`, `grade`, `painel`) fica com a tela; balão, lista,
 * compositor, cabeçalho e painel "O que eu já sei" ficam nas peças.
 */
export const s = estilos as Classes<
  | "pagina" | "sr" | "grade" | "painel" | "cab" | "cabExtra" | "avatar" | "id" | "estado" | "contador" | "corpo" | "rolo" | "lista"
  | "carregando" | "grupo" | "msg" | "bolha" | "texto" | "rico" | "ricoRotulo" | "valor" | "qr" | "qrTitulo" | "link"
  | "pontos" | "base" | "compositor" | "entrada" | "enviar" | "ditar" | "limite" | "saber" | "saberTopo" | "saberConta" | "barra"
  | "saberUltimo" | "saberLista" | "saberLinha" | "passo" | "saberRotulo" | "saberEstado" | "saberAcao"
  | "ajuda" | "ajudaBotao" | "ajudaDetalhe"
>;

export { ID_AVATAR_CHAT, ID_ENTRADA_CHAT, ID_PAINEL_CHAT } from "./ids";
