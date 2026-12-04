import { useId, useMemo, type CSSProperties } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Intervalo, MetricaId, Ponto } from "@/lib/painel";
import { comecoCortado } from "./pontas";
import { METRICA, unidadeDe, valorCompleto, valorCurto, valorDoEixo } from "./formatos";
import s from "./Painel.module.css";

const COR = "var(--via-ciano-forte)";
const EIXO = { fontSize: 12, fill: "var(--via-text-muted)" };

function prefereMenosMovimento(): boolean {
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  } catch {
    return false;
  }
}

/** O último ponto inclui hoje, que ainda não acabou. */
const ATE_AGORA = " · até agora";

/** A dica do gráfico: o valor primeiro, o período embaixo. */
export function Dica({
  active, payload, metrica, ultimo,
}: { active?: boolean; payload?: { payload?: Ponto }[]; metrica: MetricaId; ultimo: string | undefined }) {
  const ponto = active ? payload?.[0]?.payload : undefined;
  if (!ponto) return null;
  const unidade = unidadeDe(metrica, ponto.valor);
  return (
    <div className={s.dica}>
      <div className={s.dicaValor}>
        <span className={s.chave} aria-hidden="true" />
        {valorCurto(metrica, ponto.valor)}
        {unidade && <span className={s.dicaUnidade}>{unidade}</span>}
      </div>
      <div className={s.dicaPeriodo}>{ponto.periodo}{ponto.inicio === ultimo ? ATE_AGORA : ""}</div>
    </div>
  );
}

export interface EvolucaoProps {
  /** O id do painel (as abas apontam para ele). */
  id: string;
  /** O id da aba escolhida, que dá nome ao painel. */
  rotuladoPor: string;
  metrica: MetricaId;
  subtitulo: string;
  pontos: Ponto[];
  intervalo: Intervalo;
  /** Período escolhido (7, 30, 90 dias, ano): o começo pode vir cortado pela janela. */
  janelaFixa: boolean;
}

/**
 * O gráfico grande do painel: uma métrica por vez, linha de 2 px com a área clara
 * embaixo, um eixo só. Passar o mouse (ou focar e usar as setas) mostra o valor e
 * o período de cada ponto. Os mesmos valores vão numa tabela escondida, para leitor
 * de tela.
 *
 * - Tudo zero (ou sem ponto): o texto de "sem dados", sem linha chapada no zero.
 * - Um ponto só: o número e um aviso; com um ponto não há linha.
 * - Pontas que somam menos dias (o período em andamento, que inclui hoje, e o
 *   começo cortado pela janela) ficam tracejadas: a queda ali não é real. O último
 *   ponto tem a bolinha vazada e a dica diz "até agora". A legenda diz "parcial"
 *   quando as duas pontas estão tracejadas (o começo não está em andamento) e "em
 *   andamento" quando só a última está.
 */
export function Evolucao({ id, rotuladoPor, metrica, subtitulo, pontos, intervalo, janelaFixa }: EvolucaoProps) {
  const gradiente = `evolucao-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  const como = METRICA[metrica];
  const semNada = pontos.every((p) => p.valor === 0);
  // Com poucos pontos, as bolinhas mostram onde cada um está; com muitos, só poluem.
  const comBolinhas = pontos.length <= 14;
  const rotuloDoInicio = useMemo(() => new Map(pontos.map((p) => [p.inicio, p.rotulo])), [pontos]);
  const larguraDoEixo = como.unidade ? 44 : 72;
  const animar = !prefereMenosMovimento();
  const n = pontos.length;
  const ultimo = n > 0 ? pontos[n - 1].inicio : undefined;
  const cortado = comecoCortado(pontos, intervalo, janelaFixa);
  // Quanto da largura da linha é a ponta tracejada (um intervalo entre dois pontos).
  const fatia = n > 1 ? `${100 / (n - 1)}%` : "0%";
  const cortes = { "--corte-fim": fatia, "--corte-inicio": cortado ? fatia : "-4px" } as CSSProperties;
  const animacao = { isAnimationActive: animar, animationDuration: 500, animationEasing: "ease-out" as const };
  // O subtítulo de "Todo o período" termina em abreviação ("de out."): sem ponto duplo.
  const frase = `${como.titulo}. ${subtitulo}${subtitulo.endsWith(".") ? "" : "."}`;
  const temGrafico = !semNada && n > 1;

  const bolinha = (props: { cx?: number; cy?: number; index?: number; key?: string }) => {
    const { cx, cy, index = 0 } = props;
    const chave = props.key ?? `bolinha-${index}`;
    const ehUltimo = index === n - 1;
    if (cx == null || cy == null || (!ehUltimo && !comBolinhas)) return <g key={chave} />;
    return ehUltimo ? (
      <circle key={chave} cx={cx} cy={cy} r={3.5} fill="var(--via-white)" stroke={COR} strokeWidth={2} />
    ) : (
      <circle key={chave} cx={cx} cy={cy} r={3} fill={COR} stroke="var(--via-white)" strokeWidth={1.5} />
    );
  };

  let conteudo;
  if (semNada) {
    conteudo = <div className={s.semGrafico}>{como.vazio}</div>;
  } else if (pontos.length < 2) {
    conteudo = (
      <div className={s.semGrafico}>
        <span className={s.semGraficoValor}>{valorCurto(metrica, pontos[0].valor)}</span>
        Os dados começam hoje. A linha aparece a partir de amanhã.
      </div>
    );
  } else {
    conteudo = (
      <div className={s.grafico} style={cortes}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={pontos}
            margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
            accessibilityLayer
            role="img"
            aria-label={`${frase} Os valores estão na tabela a seguir.`}
          >
            <defs>
              <linearGradient id={gradiente} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={COR} stopOpacity={0.16} />
                <stop offset="100%" stopColor={COR} stopOpacity={0.01} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--via-linha)" />
            <XAxis
              dataKey="inicio"
              tickFormatter={(inicio: string) => rotuloDoInicio.get(inicio) ?? ""}
              tick={EIXO}
              tickLine={false}
              axisLine={{ stroke: "var(--via-linha-forte)" }}
              tickMargin={8}
              minTickGap={20}
              interval="preserveStartEnd"
            />
            <YAxis
              tickFormatter={(v: number) => valorDoEixo(metrica, v)}
              tick={EIXO}
              tickLine={false}
              axisLine={false}
              width={larguraDoEixo}
              allowDecimals={false}
              domain={[0, "auto"]}
              tickCount={4}
            />
            <Tooltip
              content={<Dica metrica={metrica} ultimo={ultimo} />}
              cursor={{ stroke: "var(--via-linha-forte)", strokeWidth: 1 }}
              isAnimationActive={false}
            />
            {/* A mesma curva três vezes: a cheia (com a área) recortada no miolo, e as
                pontas tracejadas recortadas nas bordas. Recorte em CSS (Painel.module.css). */}
            <Area
              className={s.serieCheia}
              type="monotone"
              dataKey="valor"
              stroke={COR}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              fill={`url(#${gradiente})`}
              dot={bolinha}
              activeDot={{ r: 4, fill: COR, stroke: "var(--via-white)", strokeWidth: 2 }}
              {...animacao}
            />
            <Area
              className={s.serieFim}
              type="monotone"
              dataKey="valor"
              stroke={COR}
              strokeWidth={2}
              strokeDasharray="4 4"
              strokeLinejoin="round"
              fill="none"
              dot={false}
              activeDot={false}
              {...animacao}
            />
            {cortado && (
              <Area
                className={s.serieComeco}
                type="monotone"
                dataKey="valor"
                stroke={COR}
                strokeWidth={2}
                strokeDasharray="4 4"
                strokeLinejoin="round"
                fill="none"
                dot={false}
                activeDot={false}
                {...animacao}
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    );
  }

  return (
    // Sem gráfico, o painel não tem nada focável: ele mesmo recebe o foco (padrão de abas).
    <div
      role="tabpanel"
      id={id}
      aria-labelledby={rotuladoPor}
      tabIndex={temGrafico ? undefined : 0}
      className={s.painel}
      data-testid="painel-evolucao"
    >
      <div className={s.cabecalho}>
        <h2 className={s.titulo}>{como.titulo}</h2>
        <p className={s.subtitulo}>
          {subtitulo}
          {temGrafico && (
            <span className={s.legendaTracejado} data-testid="legenda-tracejado">
              <svg width="16" height="2" aria-hidden="true" focusable="false">
                <line x1="0" y1="1" x2="16" y2="1" stroke={COR} strokeWidth="2" strokeDasharray="4 3" />
              </svg>
              {cortado ? "parcial" : "em andamento"}
            </span>
          )}
        </p>
      </div>
      {conteudo}
      {/* A tabela fica dentro de um bloco escondido: uma tabela não encolhe para 1 px e alargaria a página. */}
      {!semNada && (
        <div className="sr-only">
        <table data-testid="evolucao-tabela">
          <caption>{frase}</caption>
          <thead>
            <tr>
              <th scope="col">Período</th>
              <th scope="col">{como.rotulo}</th>
            </tr>
          </thead>
          <tbody>
            {pontos.map((p) => (
              <tr key={p.inicio}>
                <th scope="row">{p.periodo}{p.inicio === ultimo ? ATE_AGORA : ""}</th>
                <td>{valorCompleto(metrica, p.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}
