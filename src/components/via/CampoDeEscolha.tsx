import type { ReactNode } from "react";
import { classesCampo, MensagemCampo } from "./Campo";
import { cx, type Classes } from "./cx";
import estilos from "./CampoDeEscolha.module.css";

const s = estilos as Classes<"escolha" | "topo">;

/**
 * O rótulo e a mensagem de um Select de formulário, no desenho do `Campo`. O `<label
 * htmlFor={id}>` dá o nome ao `SelectTrigger`, que leva o mesmo `id` e
 * `classesCampo.gatilho`: sem `aria-label` no gatilho, quem usa comando de voz acha o
 * campo pelo que lê. O rótulo leva o id `${id}-rotulo`; a dica e o erro, `${id}-dica`
 * e `${id}-erro`. Com `erro`, quem chama põe no gatilho `aria-invalid` e
 * `aria-describedby={`${id}-erro`}` (com dica, `${id}-dica`): o leitor de tela ouve a
 * mensagem, e a borda fica a do erro (`.gatilho[aria-invalid='true']`).
 */
export function CampoDeEscolha({
  id,
  rotulo,
  dica,
  erro,
  largura,
  className,
  children,
}: {
  id: string;
  rotulo: string;
  dica?: ReactNode;
  erro?: string;
  /** Escolha curta (até 240 px); sem ela, a largura toda. */
  largura?: "media";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cx(s.escolha, className)}
      data-campo
      data-invalido={erro ? "" : undefined}
      data-largura={largura}
    >
      <div className={s.topo}>
        <label id={`${id}-rotulo`} htmlFor={id} className={classesCampo.rotulo}>
          {rotulo}
        </label>
      </div>
      {children}
      <MensagemCampo id={id} erro={erro} dica={dica} />
    </div>
  );
}
