import { useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Building2, ChevronDown, Download, MessagesSquare, Printer, Sheet, UserRound } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Botao, CabecalhoDaTela, Pagina, Segmentado } from "@/components/via";
import { FILTRO, ICONE_DO_FILTRO } from "@/components/listas/filtros";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { ErrorState } from "@/components/ErrorState";
import { ChartCard, InfoDica, SemDados, StatRow } from "@/components/dashboard/PainelCards";
import { AvisoDoOnboarding } from "@/components/dashboard/AvisoDoOnboarding";
import { NpsCard } from "@/components/dashboard/NpsCard";
import { SlaCard } from "@/components/dashboard/SlaCard";
import { QuadroDeEvolucao } from "@/components/dashboard/QuadroDeEvolucao";
import { ListaComBarras } from "@/components/dashboard/ListaComBarras";
import { ehResto, moedaCurta, numeroCurto, rotuloDaOrigem, textoDaPrevisaoDaIA, textoDoPct } from "@/components/dashboard/formatos";
import s from "@/components/dashboard/Painel.module.css";
import { ChannelBadge, channelMeta } from "@/components/whatsapp/ChannelBadge";
import { useAuth } from "@/hooks/useAuth";
import { useReports } from "@/hooks/useReports";
import { useAiForecast } from "@/hooks/useDealPrediction";
import { useNpsReport } from "@/hooks/useNps";
import { useSlaReport } from "@/hooks/useSlaReport";
import { useOrgMemberNames, useOrgMembers } from "@/hooks/useOrgMembers";
import { useActiveChannels } from "@/hooks/useActiveChannels";
import { useImports } from "@/hooks/useImportacao";
import { useImportacaoEmSegundoPlano } from "@/hooks/useImportacaoEmSegundoPlano";
import { temDadosImportados } from "@/lib/importacaoResumo";
import { diaDeBrasilia, fimDoDia, inicioDoDia, janelaDoPeriodo, type ReportData } from "@/lib/painel";
import { downloadCsv, toCsv } from "@/lib/csv";
import { formatCurrency } from "@/lib/format";

const ALL = "__all__";
const TODO_PERIODO = "tudo";
/** O período fica à vista (são poucos): um toque troca, sem abrir lista. */
const PERIODS: { valor: string; rotulo: string }[] = [
  { valor: TODO_PERIODO, rotulo: "Tudo" },
  { valor: "7", rotulo: "7 dias" },
  { valor: "30", rotulo: "30 dias" },
  { valor: "90", rotulo: "90 dias" },
  { valor: "365", rotulo: "12 meses" },
];
/** A ordem de entrada de cada bloco (a coreografia da Pagina). */
const ordem = (n: number) => ({ "--via-ordem": n }) as CSSProperties;

/**
 * Painel único do CRM. Dashboard e Relatórios eram duas telas com os mesmos
 * números (contatos/leads, forecast, receita, atendimento); juntaram em uma, com
 * os filtros de Relatórios e cada métrica aparecendo uma vez só. /reports
 * redireciona para cá.
 *
 * No topo, o quadro da evolução: quatro indicadores que são as abas de um gráfico
 * de linha (src/components/dashboard/QuadroDeEvolucao.tsx). Embaixo, as listas e
 * os números de atendimento. Os dias são os do calendário de Brasília.
 */
export default function DashboardPage() {
  const { role } = useAuth();
  const { data: members } = useOrgMembers();
  // Só os canais conectados aparecem no filtro: canal sem conexão não dá resultado.
  const { channels: canaisConectados } = useActiveChannels();
  const [period, setPeriod] = useState(TODO_PERIODO);
  const [owner, setOwner] = useState(ALL);
  const [channel, setChannel] = useState(ALL);

  // Hoje (Brasília) a cada render: virou o dia com a tela aberta, SLA e NPS passam
  // para a janela nova junto com o painel, que já tem o dia na chave (useReports).
  const hoje = diaDeBrasilia(new Date());
  const filters = useMemo(() => {
    // A mesma janela do painel (dias do calendário de Brasília, hoje inteiro) vale
    // para SLA e NPS: os números da tela contam o mesmo período.
    const dias = period === TODO_PERIODO ? null : Number(period);
    const janela = janelaDoPeriodo(dias, new Date(inicioDoDia(hoje)));
    return {
      from: janela.de ? inicioDoDia(janela.de) : new Date(0).toISOString(),
      to: fimDoDia(janela.ate),
      dias,
      ownerId: owner === ALL ? null : owner,
      channel: channel === ALL ? null : channel,
    };
  }, [period, owner, channel, hoje]);

  const { data, error, isPlaceholderData } = useReports(filters);
  const { data: sla } = useSlaReport(filters);
  const { data: aiForecast } = useAiForecast();
  const { data: nps } = useNpsReport(filters);
  const nomes = useOrgMemberNames();

  const filtrado = period !== TODO_PERIODO || owner !== ALL || channel !== ALL;
  // O placeholder é o dado do filtro anterior (pode ser um período zerado): não diz
  // que a empresa está vazia. Enquanto ele aparece, fica o quadro esmaecido.
  const semNadaCadastrado =
    !!data &&
    !isPlaceholderData &&
    !filtrado &&
    data.leads.total === 0 &&
    data.deals.byStage.length === 0 &&
    data.conversations.total === 0;

  const exportCsv = () => {
    if (!data) return;
    downloadCsv(
      "relatorio-deals-por-etapa.csv",
      toCsv(["Etapa", "Quantidade", "Valor"], data.deals.byStage.map((s) => [s.stage, s.count, s.value])),
    );
  };

  return (
    <AppShell>
      <Pagina>
        <CabecalhoDaTela
          titulo="Dashboard"
          acoes={
            semNadaCadastrado ? undefined : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Botao
                    variante="contorno"
                    icone={<Download size={18} strokeWidth={1.5} />}
                    iconeDepois={<ChevronDown size={16} strokeWidth={1.5} />}
                    data-sem-impressao=""
                  >
                    Exportar
                  </Botao>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  {/* Com o dado do filtro anterior na tela (ou sem dado), a planilha sairia errada. */}
                  <DropdownMenuItem onSelect={exportCsv} disabled={!data || isPlaceholderData} data-testid="exportar-csv">
                    <Sheet className="mr-2 h-4 w-4" strokeWidth={1.5} />
                    Negócios por etapa (CSV)
                  </DropdownMenuItem>
                  {/* O menu fecha antes: senão a impressão sai com ele aberto por cima. */}
                  <DropdownMenuItem onSelect={() => window.setTimeout(() => window.print(), 200)} data-testid="exportar-imprimir">
                    <Printer className="mr-2 h-4 w-4" strokeWidth={1.5} />
                    Imprimir ou salvar em PDF
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          }
        >
          {/* Os filtros numa linha só, acima de tudo o que eles mudam. Empresa vazia não
              tem o que filtrar nem exportar: fica só o painel vazio. */}
          {!semNadaCadastrado && (
            <div className="flex w-full flex-wrap items-center gap-2" data-testid="painel-filtros" data-sem-impressao="">
              <Segmentado rotulo="Período" opcoes={PERIODS} valor={period} aoMudar={setPeriod} testId="reports-period" />
              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
                <Select value={owner} onValueChange={setOwner}>
                  <SelectTrigger className={FILTRO} aria-label="Filtrar por responsável">
                    <UserRound className={ICONE_DO_FILTRO} strokeWidth={1.75} aria-hidden="true" />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Toda a equipe</SelectItem>
                    {(members ?? []).map((m) => <SelectItem key={m.id} value={m.id}>{m.full_name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={channel} onValueChange={setChannel}>
                  <SelectTrigger className={FILTRO} data-testid="reports-channel" aria-label="Filtrar por canal">
                    <MessagesSquare className={ICONE_DO_FILTRO} strokeWidth={1.75} aria-hidden="true" />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Todos os canais</SelectItem>
                    {canaisConectados.map((ch) => <SelectItem key={ch} value={ch}>{channelMeta(ch).label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {/* No celular o aviso fica só para o leitor de tela: visível, ele empurraria o painel a cada troca. */}
              <span role="status" className="sr-only text-xs sm:not-sr-only sm:ml-auto" style={{ color: "var(--via-tinta-3)" }}>
                {isPlaceholderData ? "Atualizando…" : ""}
              </span>
            </div>
          )}
        </CabecalhoDaTela>

        {/* Antes do erro e do painel: aparece também com o painel vazio ou fora do ar. */}
        {/* Ordem 1: entra junto com as ferramentas do cabeçalho, sem surgir seco depois dele. */}
        <AvisoDoOnboarding style={ordem(1)} />

        {error && <ErrorState title="Não foi possível carregar o painel" error={error} />}

        {!data ? (
          error ? null : <EsqueletoDoPainel />
        ) : semNadaCadastrado ? (
          <PainelVazio ehAdmin={role === "admin"} />
        ) : (
          // Trocar o filtro mantém o quadro anterior, mais claro, até o novo chegar (sem esqueleto nem pulo).
          <div
            className="space-y-5 transition-opacity duration-200 motion-reduce:transition-none"
            style={{ opacity: isPlaceholderData ? 0.55 : 1 }}
            aria-busy={isPlaceholderData}
            data-testid="painel-conteudo"
          >
            <div data-entrada style={ordem(2)}>
              <QuadroDeEvolucao data={data} />
            </div>

            <div className="grid gap-5 lg:grid-cols-3" data-entrada style={ordem(3)}>
              <div className="lg:col-span-2">
                <ChartCard title="Negócios por etapa">
                  {data.deals.byStage.length === 0 ? (
                    <SemDados>Sem negócios no período.</SemDados>
                  ) : (
                    <NegociosPorEtapa deals={data.deals} comPeriodo={data.janela.dias !== null} previsaoIA={aiForecast} />
                  )}
                </ChartCard>
              </div>

              <ChartCard
                title="Atendimento"
                acao={
                  <Link to="/whatsapp" className="inline-flex items-center gap-1 text-sm font-medium" style={{ color: "var(--via-tinta)" }}>
                    Abrir conversas <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                  </Link>
                }
              >
                <div className="flex-1 divide-y" style={{ borderColor: "var(--via-linha)" }} data-testid="painel-atendimento">
                  <StatRow label="Em aberto" value={data.conversations.open} />
                  <StatRow label="Com a IA" value={data.conversations.ai} />
                  <StatRow label="Com a equipe" value={data.conversations.human} />
                  <StatRow label="Encerradas" value={data.conversations.closed} />
                </div>
              </ChartCard>
            </div>

            <div className="grid gap-5 lg:grid-cols-2" data-entrada style={ordem(3)}>
              <ChartCard title="Leads por origem">
                {data.leads.bySource.length === 0 ? (
                  <SemDados>Sem leads no período.</SemDados>
                ) : (
                  <ListaComBarras
                    rotulo="Leads por origem"
                    itens={data.leads.bySource.map((o) => {
                      const nome = rotuloDaOrigem(o.source);
                      return {
                        chave: o.source,
                        nome,
                        valor: o.count,
                        principal: numeroCurto(o.count),
                        parte: textoDoPct(o.pct),
                        descricao: `${nome}: ${o.count === 1 ? "1 lead" : `${numeroCurto(o.count)} leads`}, ${textoDoPct(o.pct)} do total`,
                        apagado: ehResto(o.source),
                      };
                    })}
                  />
                )}
              </ChartCard>

              <ChartCard
                title="Conversão por canal"
                info="Conta os negócios do período cujo contato conversou pelo canal. Quem falou por dois canais conta nos dois. O destaque pede ao menos 5 conversas."
              >
                <ConversaoPorCanal conversao={data.conversion} />
              </ChartCard>
            </div>

            {nps && nps.surveysSent > 0 && <NpsCard nps={nps} nomes={nomes} />}
            {sla && <SlaCard sla={sla} nomes={nomes} />}
          </div>
        )}
      </Pagina>
    </AppShell>
  );
}

/** Enquanto o painel carrega pela primeira vez: a forma do quadro e de um cartão. */
function EsqueletoDoPainel() {
  return (
    <div className="space-y-4" data-testid="painel-carregando">
      <div className={s.quadro}>
        <div className="grid grid-cols-2 gap-px md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-2 p-5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-7 w-20" />
              <Skeleton className="h-6 w-full" />
            </div>
          ))}
        </div>
        <div className="p-5">
          <Skeleton className="h-56 w-full" />
        </div>
      </div>
      <Skeleton className="h-48 w-full rounded-[var(--via-radius-lg)]" />
    </div>
  );
}

/**
 * Os negócios criados no período, etapa por etapa (na ordem do funil). Em cima,
 * os abertos e o valor em aberto: dos negócios criados no período, os que estão
 * abertos agora (não todos os abertos da empresa), sem variação. Com período
 * escolhido, uma linha diz esse recorte.
 */
function NegociosPorEtapa({
  deals, comPeriodo, previsaoIA,
}: {
  deals: ReportData["deals"];
  comPeriodo: boolean;
  previsaoIA?: { weighted: number; covered: number; open: number };
}) {
  return (
    <>
      <div className={s.figuras} data-tres={previsaoIA && previsaoIA.covered > 0 ? "" : undefined}>
        <div>
          <p className={s.figuraRotulo}>Negócios abertos</p>
          <p className={s.figuraValor}>{numeroCurto(deals.open)}</p>
        </div>
        <div>
          <p className={s.figuraRotulo}>
            Previsão pelo funil
            <InfoDica
              texto="Valor de cada negócio aberto vezes a chance de ganho da etapa em que ele está."
              sobre="Previsão pelo funil"
            />
          </p>
          <p className={s.figuraValor} title={formatCurrency(deals.forecast)}>{moedaCurta(deals.forecast)}</p>
        </div>
        {previsaoIA && previsaoIA.covered > 0 ? (
          <div data-testid="ai-forecast">
            <p className={s.figuraRotulo}>
              Previsão da IA
              <InfoDica
                texto={textoDaPrevisaoDaIA(previsaoIA.covered, previsaoIA.open)}
                sobre="Previsão da IA"
              />
            </p>
            <p className={s.figuraValor} title={formatCurrency(previsaoIA.weighted)}>{moedaCurta(previsaoIA.weighted)}</p>
          </div>
        ) : null}
        {comPeriodo && (
          <p className={s.figuraRotulo} style={{ gridColumn: "1 / -1" }}>Dos negócios criados no período.</p>
        )}
      </div>
      <ListaComBarras
        rotulo="Negócios por etapa"
        itens={deals.byStage.map((e) => ({
          chave: e.stage,
          nome: e.stage,
          valor: e.count,
          principal: numeroCurto(e.count),
          secundario: moedaCurta(e.value),
          parte: textoDoPct(e.pct),
          descricao: `${e.stage}: ${e.count === 1 ? "1 negócio" : `${numeroCurto(e.count)} negócios`}, ${moedaCurta(e.value)}, ${textoDoPct(e.pct)} do total`,
          apagado: ehResto(e.stage),
        }))}
      />
    </>
  );
}

function PainelVazio({ ehAdmin }: { ehAdmin: boolean }) {
  // O membro não importa nem carrega exemplo: nem consulta as importações.
  if (ehAdmin) return <PainelVazioDoAdmin />;
  return (
    <CaixaDoPainelVazio
      texto={
        <>
          Cadastre seus primeiros contatos e negócios, ou carregue dados de exemplo em
          Configurações → Demonstração para ver o painel completo.
        </>
      }
    />
  );
}

/**
 * Admin: sem importação, oferece trazer os dados ou o exemplo; com importação,
 * aponta para o Histórico e não oferece exemplo (os dois não se misturam).
 * Enquanto as importações carregam, nenhum dos dois botões aparece; com erro
 * ao ler as importações, o exemplo não aparece.
 */
function PainelVazioDoAdmin() {
  const { data: imports, isLoading, error } = useImports();
  const { estado } = useImportacaoEmSegundoPlano();
  const comImportacao = estado.fase === "rodando" || temDadosImportados(imports ?? []);
  const carregando = isLoading && estado.fase !== "rodando";
  // Sem saber se houve importação, o exemplo não é oferecido (poderia se misturar com dados reais).
  const semSaber = !!error;

  if (comImportacao) {
    return <CaixaDoPainelVazio texto="Ainda não há dados por aqui. Veja o que entrou em Configurações › Importação." />;
  }
  return (
    <CaixaDoPainelVazio
      texto="Cadastre seus primeiros contatos e negócios, traga os que você já tem ou carregue dados de exemplo para ver o painel completo."
      extras={
        carregando ? null : (
          <>
            <Button asChild variant="outline" data-testid="painel-trazer-dados">
              <Link to="/settings/importacao">Trazer meus dados</Link>
            </Button>
            {!semSaber && (
              <Button asChild variant="ghost">
                <Link to="/settings/inicio#demonstracao">Carregar dados de exemplo</Link>
              </Button>
            )}
          </>
        )
      }
    />
  );
}

function CaixaDoPainelVazio({ texto, extras }: { texto: React.ReactNode; extras?: React.ReactNode }) {
  return (
    <div className="via-card flex flex-col items-center gap-4 p-10 text-center">
      <span
        className="flex h-14 w-14 items-center justify-center rounded-full"
        style={{ background: "var(--via-surface)", color: "var(--via-text-muted)" }}
      >
        <Building2 className="h-7 w-7" strokeWidth={1.5} />
      </span>
      <div className="space-y-1">
        <h2 className="text-lg font-medium" style={{ color: "var(--via-text-primary)" }}>Ainda não há dados por aqui</h2>
        <p className="mx-auto max-w-md text-sm" style={{ color: "var(--via-text-muted)" }}>{texto}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link to="/contacts">Adicionar contato</Link>
        </Button>
        <Button asChild variant="outline" className="gap-1.5">
          <Link to="/deals">Criar negócio <ArrowRight className="h-4 w-4" strokeWidth={1.5} /></Link>
        </Button>
        {extras}
      </div>
    </div>
  );
}

/**
 * Conversas, negócios e taxa por canal numa tabela só (antes o número de
 * conversas por canal aparecia também num gráfico à parte).
 */
function ConversaoPorCanal({ conversao }: { conversao: NonNullable<ReturnType<typeof useReports>["data"]>["conversion"] }) {
  if (conversao.byChannel.length === 0) return <SemDados>Sem conversas no período.</SemDados>;
  const borda = { borderColor: "var(--via-border)" };
  return (
    <div className="space-y-2">
      {conversao.bestChannel && (
        <p className="text-xs" style={{ color: "var(--via-text-body)" }}>
          Melhor conversão: <strong>{channelMeta(conversao.bestChannel).label}</strong>
        </p>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b" style={borda}>
            <th className="py-1.5 text-left font-medium">Canal</th>
            <th className="py-1.5 text-right font-medium">Conversas</th>
            <th className="py-1.5 text-right font-medium">Negócios</th>
            <th className="py-1.5 text-right font-medium">Taxa</th>
          </tr>
        </thead>
        <tbody>
          {conversao.byChannel.map((c) => (
            <tr key={c.channel} className="border-b" style={borda}>
              <td className="py-1.5">
                <span className="flex items-center gap-1.5">
                  <ChannelBadge channel={c.channel} />
                  {channelMeta(c.channel).label}
                </span>
              </td>
              <td className="py-1.5 text-right tabular-nums">{c.conversations.toLocaleString("pt-BR")}</td>
              <td className="py-1.5 text-right tabular-nums">{c.deals.toLocaleString("pt-BR")}</td>
              {/* O melhor canal só em peso: verde e vermelho ficam para a variação, com seta. */}
              <td
                className={`py-1.5 text-right tabular-nums ${c.channel === conversao.bestChannel ? "font-semibold" : "font-medium"}`}
                style={{ color: "var(--via-text-primary)" }}
              >
                {textoDoPct(Math.round(c.rate * 10) / 10)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
