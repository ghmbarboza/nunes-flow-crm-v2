import { forwardRef, useRef } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { Variacao } from "@/lib/painel";
import { useContagem } from "@/hooks/useContagem";
import { LinhaPequena } from "./LinhaPequena";
import { textoDoPct } from "./formatos";
import s from "./Painel.module.css";

const SETA = { subiu: ArrowUpRight, caiu: ArrowDownRight, igual: Minus } as const;
/** Para leitor de tela: a seta sozinha não diz nada. */
const DIRECAO = { subiu: "subiu", caiu: "caiu", igual: "ficou igual" } as const;

export interface IndicadorProps {
  id: string;
  rotulo: string;
  /** O número já formatado (curto). */
  valor: string;
  /** O número exato, quando o curto esconde algo ("R$ 1,2 mi" → "R$ 1.234.567,89"). */
  valorExato?: string;
  /** O número cru e como escrever cada passo dele: com os dois, o valor sobe contando. */
  numero?: number;
  formatar?: (n: number) => string;
  variacao: Variacao | null;
  /** Contra o que a variação compara ("vs. 30 dias anteriores"); null sem período anterior. */
  contra: string | null;
  /** Período escolhido sem nada no anterior: o texto no lugar da variação. */
  semBase?: string | null;
  /** Uma linha pequena embaixo do número ("3 negócios ganhos"). */
  detalhe?: string | null;
  tendencia: readonly number[];
  selecionado: boolean;
  onSelecionar: () => void;
  /** O painel do gráfico que esta aba controla. */
  idDoPainel: string;
  testId?: string;
}

/**
 * Um cartão do topo do painel, que também é a aba do gráfico: clicar escolhe a
 * linha. Número, variação contra o período anterior (seta, % e cor juntas) e a
 * linha pequena de tendência.
 */
export const Indicador = forwardRef<HTMLButtonElement, IndicadorProps>(function Indicador(
  { id, rotulo, valor, valorExato, numero, formatar, variacao, contra, semBase, detalhe, tendencia, selecionado, onSelecionar, idDoPainel, testId },
  ref,
) {
  const Seta = variacao ? SETA[variacao.direcao] : null;
  return (
    <button
      ref={ref}
      type="button"
      role="tab"
      id={id}
      aria-selected={selecionado}
      aria-controls={idDoPainel}
      tabIndex={selecionado ? 0 : -1}
      className={s.aba}
      onClick={onSelecionar}
      data-testid={testId}
    >
      {/* Os espaços entre as partes não aparecem (são itens de um flex), mas separam as
          palavras no nome da aba que o leitor de tela lê. */}
      <span className={s.rotulo}>{rotulo}</span>{" "}
      <Contador
        valor={valor}
        numero={numero}
        formatar={formatar}
        title={valorExato && valorExato !== valor ? valorExato : undefined}
      />{" "}
      {detalhe && <span className={s.detalhe}>{detalhe}</span>}{" "}
      {variacao && Seta && contra ? (
        <span className={s.variacao}>
          <span className={`${s.sinal} ${s[variacao.direcao]}`}>
            <Seta className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            <span className="sr-only">{DIRECAO[variacao.direcao]} </span>
            {textoDoPct(variacao.pct)}
          </span>{" "}
          <span>{contra}</span>
        </span>
      ) : semBase ? (
        <span className={s.variacao}>{semBase}</span>
      ) : null}
      <span className={s.tendencia}>
        <LinhaPequena valores={tendencia} destaque={selecionado} />
      </span>
    </button>
  );
});

/**
 * O número do indicador. Conta sozinho (só ele re-renderiza a cada quadro, não a aba
 * inteira com a linha pequena). Enquanto conta, o número que passa fica fora do leitor
 * de tela, que lê o valor final: o nome da aba não muda no meio da contagem.
 */
function Contador({
  valor, numero, formatar, title,
}: {
  valor: string;
  numero?: number;
  formatar?: (n: number) => string;
  title?: string;
}) {
  const caixa = useRef<HTMLSpanElement>(null);
  const contado = useContagem(numero ?? 0, caixa);
  const contando = numero !== undefined && !!formatar && contado !== numero;
  return (
    <span ref={caixa} className={s.valor} title={title}>
      {contando ? (
        <>
          <span aria-hidden="true">{formatar(contado)}</span>
          <span className="sr-only">{valor}</span>
        </>
      ) : (
        valor
      )}
    </span>
  );
}
