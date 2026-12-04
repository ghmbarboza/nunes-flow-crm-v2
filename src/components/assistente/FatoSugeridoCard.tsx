import { useNavigate } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { Aviso } from "@/components/via/Aviso";
import { Botao } from "@/components/via/Botao";
import type { Classes } from "@/components/via/cx";
import { ROTA_DOS_FATOS, type EstadoDoFatoSugerido, type FatoSugerido } from "@/lib/assistente/propostas";
import estilos from "./FatoSugeridoCard.module.css";

const s = estilos as Classes<"card" | "rotulo" | "titulo" | "citacao" | "pergunta" | "nota" | "acoes">;

export interface PropsFatoSugeridoCard {
  fato: FatoSugerido;
  /** Chamado depois de navegar (o painel fecha em qualquer largura, para não cobrir o formulário). */
  onNavegar?: () => void;
}

/**
 * O card do fato pronto, embaixo da resposta do assistente
 * (docs/spec-assistente-diagnostico.md).
 *
 * Contrato:
 * - mostra "Fato para a base de conhecimento", o título em destaque, o texto,
 *   a pergunta ("Responde: <pergunta>") quando houver e o aviso quando houver,
 *   tudo como texto puro (sem markdown e sem link: quem escreveu foi o modelo);
 * - "Abrir em Fatos" navega para ROTA_DOS_FATOS com o state
 *   { fatoSugerido: fato } (EstadoDoFatoSugerido, os dois em
 *   src/lib/assistente/propostas.ts), nunca por parâmetro de URL, e depois
 *   chama onNavegar;
 * - a nota "Nada é salvo até você clicar em Salvar fato.";
 * - data-testid: "fato-sugerido" no card, "fato-abrir" no botão, "fato-aviso"
 *   no aviso;
 * - identidade: texto e botão navy; o ciano só como detalhe; CSS Module próprio.
 */
export function FatoSugeridoCard({ fato, onNavegar }: PropsFatoSugeridoCard) {
  const navegar = useNavigate();
  const abrir = () => {
    // O fato vai no state, nunca na URL: um link de fora não preenche nada.
    const state: EstadoDoFatoSugerido = { fatoSugerido: fato };
    navegar(ROTA_DOS_FATOS, { state });
    onNavegar?.();
  };
  return (
    <section className={s.card} aria-label="Fato para a base de conhecimento" data-testid="fato-sugerido">
      <p className={s.rotulo}>
        <BookOpen size={16} strokeWidth={1.75} aria-hidden="true" />
        Fato para a base de conhecimento
      </p>
      <h3 className={s.titulo}>{fato.titulo}</h3>
      <blockquote className={s.citacao}>{fato.texto}</blockquote>
      {fato.pergunta ? <p className={s.pergunta}>Responde: {fato.pergunta}</p> : null}
      {fato.aviso ? (
        <div data-testid="fato-aviso"><Aviso tom="atencao" compacto>{fato.aviso}</Aviso></div>
      ) : null}
      <div className={s.acoes}>
        <Botao tamanho="compacto" onClick={abrir} data-testid="fato-abrir">Abrir em Fatos</Botao>
      </div>
      <p className={s.nota}>Nada é salvo até você clicar em Salvar fato.</p>
    </section>
  );
}
