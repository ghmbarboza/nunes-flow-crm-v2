import type { ReactNode } from "react";
import { Campo } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { copiarTexto } from "./copiar";
import { s } from "./estilos";

/**
 * Um endereço (ou segredo) que a pessoa cola em outro sistema: o campo só de leitura,
 * com o "Copiar" dentro da caixa. Colar à mão é a fonte mais comum de erro: o
 * endereço precisa bater letra a letra com o que o outro lado tem.
 */
export function EnderecoParaCopiar({
  id,
  rotulo,
  valor,
  dica,
  copiado,
  testId,
}: {
  id: string;
  rotulo: string;
  valor: string;
  dica?: ReactNode;
  /** O aviso depois de copiar: "Endereço copiado. Cole no Google Cloud Console." */
  copiado: string;
  testId?: string;
}) {
  return (
    <Campo
      id={id}
      rotulo={rotulo}
      dica={dica}
      value={valor}
      readOnly
      className={s.endereco}
      onFocus={(e) => e.currentTarget.select()}
      data-testid={testId}
      sufixo={
        <button
          type="button"
          className={classesCampo.alternar}
          aria-label={`Copiar ${rotulo.toLowerCase()}`}
          onClick={() => void copiarTexto(valor, copiado)}
          disabled={!valor}
          data-testid={testId ? `${testId}-copiar` : undefined}
        >
          Copiar
        </button>
      }
    />
  );
}
