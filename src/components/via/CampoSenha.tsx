import { forwardRef, useState } from "react";
import { Campo, classesCampo as s, type PropsCampo } from "./Campo";

export type PropsCampoSenha = Omit<PropsCampo, "type" | "sufixo"> & {
  /** Nome acessível do botão quando a senha está escondida (padrão "Mostrar senha";
      na chave, "Mostrar chave"). Sempre começa pelo texto visível "Mostrar". */
  rotuloMostrar?: string;
  /** Nome acessível do botão quando a senha está à vista (padrão "Ocultar senha"). */
  rotuloOcultar?: string;
};

/**
 * Senha (ou chave de API) com opção de ver o que foi digitado. Ver antes de enviar
 * evita a ida e volta do erro. O botão mostra "Mostrar" ou "Ocultar"; como o texto
 * muda com o estado, não leva `aria-pressed`.
 */
export const CampoSenha = forwardRef<HTMLInputElement, PropsCampoSenha>(function CampoSenha(
  { rotuloMostrar = "Mostrar senha", rotuloOcultar = "Ocultar senha", ...campo },
  ref,
) {
  const [visivel, setVisivel] = useState(false);

  return (
    <Campo
      {...campo}
      ref={ref}
      type={visivel ? "text" : "password"}
      sufixo={
        <button
          type="button"
          className={s.alternar}
          aria-label={visivel ? rotuloOcultar : rotuloMostrar}
          aria-controls={campo.id}
          data-visivel={visivel || undefined}
          onClick={() => setVisivel((atual) => !atual)}
        >
          {visivel ? "Ocultar" : "Mostrar"}
        </button>
      }
    />
  );
});
