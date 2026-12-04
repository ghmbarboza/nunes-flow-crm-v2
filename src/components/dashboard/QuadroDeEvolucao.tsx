import { useId, useRef, useState, type KeyboardEvent } from "react";
import { METRICAS, resumir, variacao, type MetricaId, type ReportData } from "@/lib/painel";
import { Evolucao } from "./Evolucao";
import { valoresDaTendencia } from "./pontas";
import { Indicador } from "./Indicador";
import { METRICA, numeroCurto, subtituloDoGrafico, textoContra, textoSemBase, valorCompleto, valorCurto } from "./formatos";
import s from "./Painel.module.css";

/**
 * O quadro do topo do painel: os quatro indicadores (leads novos, negócios
 * criados, receita ganha, conversas) em cima, como abas, e o gráfico da métrica
 * escolhida embaixo. As setas do teclado trocam de aba.
 */
export function QuadroDeEvolucao({ data }: { data: ReportData }) {
  const [metrica, setMetrica] = useState<MetricaId>("leads");
  const base = `quadro-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  const idDaAba = (m: MetricaId) => `${base}-aba-${m}`;
  const idDoPainel = `${base}-painel`;
  const abas = useRef<Partial<Record<MetricaId, HTMLButtonElement | null>>>({});
  const dias = data.janela.dias;

  // Setas, Home e End: a aba muda junto com o foco (trocar de gráfico é instantâneo).
  const aoTeclar = (e: KeyboardEvent<HTMLDivElement>) => {
    const atual = METRICAS.indexOf(metrica);
    let proxima: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") proxima = (atual + 1) % METRICAS.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") proxima = (atual - 1 + METRICAS.length) % METRICAS.length;
    else if (e.key === "Home") proxima = 0;
    else if (e.key === "End") proxima = METRICAS.length - 1;
    if (proxima === null) return;
    e.preventDefault();
    const m = METRICAS[proxima];
    setMetrica(m);
    abas.current[m]?.focus();
  };

  const ganhos = data.deals.won;
  return (
    <section className={s.quadro} aria-label="Evolução" data-testid="quadro-evolucao">
      <div role="tablist" aria-label="Métrica do gráfico" className={s.abas} onKeyDown={aoTeclar}>
        {METRICAS.map((m) => {
          const serie = data.series[m];
          return (
            <Indicador
              key={m}
              ref={(no) => {
                abas.current[m] = no;
              }}
              id={idDaAba(m)}
              testId={`indicador-${m}`}
              rotulo={METRICA[m].rotulo}
              valor={valorCurto(m, serie.total)}
              numero={serie.total}
              formatar={(n) => valorCurto(m, n)}
              valorExato={valorCompleto(m, serie.total)}
              variacao={dias === null ? null : variacao(serie.total, serie.anterior)}
              contra={dias === null ? null : textoContra(dias)}
              semBase={dias !== null && !serie.anterior ? textoSemBase(dias) : null}
              detalhe={
                m === "receita"
                  ? ganhos === 0
                    ? "Nenhum negócio ganho"
                    : ganhos === 1
                      ? "1 negócio ganho"
                      : `${numeroCurto(ganhos)} negócios ganhos`
                  : null
              }
              tendencia={resumir(valoresDaTendencia(serie.pontos, data.intervalo, dias !== null))}
              selecionado={m === metrica}
              onSelecionar={() => setMetrica(m)}
              idDoPainel={idDoPainel}
            />
          );
        })}
      </div>
      <Evolucao
        id={idDoPainel}
        rotuladoPor={idDaAba(metrica)}
        metrica={metrica}
        subtitulo={subtituloDoGrafico(data)}
        pontos={data.series[metrica].pontos}
        intervalo={data.intervalo}
        janelaFixa={dias !== null}
      />
    </section>
  );
}
