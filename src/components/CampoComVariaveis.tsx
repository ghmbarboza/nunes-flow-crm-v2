import { useRef } from "react";
import { AreaTexto, Botao, type Classes } from "@/components/via";
import { renderVariaveis, type ValoresVariaveis, type VariavelMensagem } from "@/lib/messageVars";
import estilos from "./CampoComVariaveis.module.css";

const s = estilos as Classes<"campo" | "variaveis" | "rotuloDasVariaveis" | "previa" | "previaRotulo" | "previaTexto">;

/**
 * Campo de mensagem com as variáveis disponíveis e a prévia do resultado.
 *
 * Existe para que toda tela com `{{variável}}` se comporte igual: o usuário não
 * deve precisar decorar o vocabulário de cada lugar, nem descobrir que escreveu
 * errado quando o cliente recebe "Olá !" (variável desconhecida vira texto vazio
 * no envio, em silêncio).
 *
 * O campo é o `AreaTexto` do kit, que repassa o `ref` ao textarea: é por ele que a
 * variável entra onde está o cursor.
 */
export function CampoComVariaveis({
  id,
  label,
  descricao,
  value,
  onChange,
  variaveis,
  valores,
  placeholder,
  rows = 4,
  testId,
}: {
  id: string;
  label: string;
  descricao?: string;
  value: string;
  onChange: (valor: string) => void;
  variaveis: readonly VariavelMensagem[];
  /** Valores de exemplo (ou reais) para a prévia. */
  valores: ValoresVariaveis;
  placeholder?: string;
  rows?: number;
  testId?: string;
}) {
  const campoRef = useRef<HTMLTextAreaElement>(null);

  /**
   * Insere na posição do cursor, não no fim.
   *
   * Quem escreveu "Olá , tudo bem?" e voltou o cursor para depois do "Olá"
   * espera a variável ali; jogar no fim obrigaria a recortar e colar.
   */
  const inserir = (chave: string) => {
    const campo = campoRef.current;
    const token = `{{${chave}}}`;
    if (!campo) {
      onChange(value + token);
      return;
    }
    const inicio = campo.selectionStart ?? value.length;
    const fim = campo.selectionEnd ?? inicio;
    onChange(value.slice(0, inicio) + token + value.slice(fim));
    requestAnimationFrame(() => {
      campo.focus();
      const pos = inicio + token.length;
      campo.setSelectionRange(pos, pos);
    });
  };

  const previa = renderVariaveis(value, valores);
  const idDasVariaveis = `${id}-variaveis`;

  return (
    <div className={s.campo}>
      <AreaTexto
        ref={campoRef}
        id={id}
        rotulo={label}
        dica={descricao}
        linhas={rows}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
      />

      <div className={s.variaveis} role="group" aria-labelledby={idDasVariaveis}>
        <span id={idDasVariaveis} className={s.rotuloDasVariaveis}>
          Inserir:
        </span>
        {variaveis.map((v) => (
          <Botao
            key={v.chave}
            variante="contorno"
            tamanho="compacto"
            onClick={() => inserir(v.chave)}
            data-testid={`var-${v.chave}`}
          >
            {v.rotulo}
          </Botao>
        ))}
      </div>

      {value.trim() ? (
        <div className={s.previa}>
          <p className={s.previaRotulo}>Prévia: como o cliente vai receber</p>
          <p className={s.previaTexto} data-testid={testId ? `${testId}-previa` : "campo-previa"}>
            {previa}
          </p>
        </div>
      ) : null}
    </div>
  );
}
