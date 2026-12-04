import { useCallback, useMemo, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";
import { CircleDot, Columns3, Plus, UserRound, Workflow } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Botao, CabecalhoDaTela, Pagina, Segmentado } from "@/components/via";
import { FILTRO, ICONE_DO_FILTRO } from "@/components/listas/filtros";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { ErrorState } from "@/components/ErrorState";
import { DealsKanban } from "@/components/deals/DealsKanban";
import { DealsList } from "@/components/deals/DealsList";
import { DealFormDialog } from "@/components/deals/DealFormDialog";
import { JanelaDoNegocio } from "@/components/deals/JanelaDoNegocio";
import {
  PADROES_DOS_FILTROS, VALIDOS_DOS_FILTROS, avisoDoNegocio, filtrarNegocios, noQuadro, opcoesDeResponsavel,
  responsavelDoFiltro, resumoDosNegocios, resumoDosTotais, type ChaveDoFiltro, type Vista,
} from "@/components/deals/negocios";
import { useTotaisDoFunil } from "@/components/deals/funil/useFunil";
import { useAuth } from "@/hooks/useAuth";
import { useDeal, useDeals, useStages, type Deal } from "@/hooks/useDeals";
import { useFiltrosNaUrl } from "@/hooks/useFiltrosNaUrl";
import { useOrgMembers } from "@/hooks/useOrgMembers";
import { useFunilAtivo } from "@/hooks/usePipelines";
import { useNegocioAberto } from "@/hooks/useNegocioAberto";
import { useResultadoNaLista, type Salvo } from "@/hooks/useResultadoNaLista";
import { negociosDoFunil } from "@/lib/funis";

const VISTAS: { valor: Vista; rotulo: string }[] = [
  { valor: "kanban", rotulo: "Kanban" },
  { valor: "lista", rotulo: "Lista" },
];

const STATUS: { valor: string; rotulo: string }[] = [
  { valor: PADROES_DOS_FILTROS.status, rotulo: "Todos os status" },
  { valor: "open", rotulo: "Em aberto" },
  { valor: "won", rotulo: "Ganho" },
  { valor: "lost", rotulo: "Perdido" },
];

const chaveDoNegocio = (deal: Deal) => deal.id;
const SEM_ETAPAS: readonly string[] = [];
const NENHUM: readonly Deal[] = [];

export default function DealsPage() {
  const [params] = useSearchParams();
  const { funis, funilId, padraoId, escolher } = useFunilAtivo(params.get("funil"));
  const { data: stages } = useStages(funilId);
  const { data: members } = useOrgMembers();
  const { user } = useAuth();

  // Vista e filtros moram no endereço: recarregar e mandar o link mantêm a escolha,
  // e trocar não cria passo no "voltar" (fica para o negócio aberto na janela).
  const [filtros, mudarFiltros] = useFiltrosNaUrl<ChaveDoFiltro>(PADROES_DOS_FILTROS, {
    validos: VALIDOS_DOS_FILTROS,
  });
  const vista = filtros.vista as Vista;
  // No Kanban cada coluna lê os seus: a página não lê a lista inteira.
  const { data: todos, isLoading, error, dataUpdatedAt } = useDeals({ ativo: vista === "lista" });
  // Responsável que saiu da equipe e etapa de outro funil valem como "todos", sem
  // mexer no endereço. Enquanto a lista ainda carrega, o do endereço vale.
  const responsavel =
    members && !members.some((m) => m.id === filtros.responsavel) ? PADROES_DOS_FILTROS.responsavel : filtros.responsavel;
  const etapa = stages && !stages.some((s) => s.id === filtros.etapa) ? PADROES_DOS_FILTROS.etapa : filtros.etapa;
  const status = filtros.status;
  const dono = responsavelDoFiltro(responsavel);

  // Os totais do quadro, para o resumo: as mesmas etapas, na mesma ordem e com o mesmo
  // responsável do quadro dão a mesma chave, e a leitura é uma só. Na Lista, nenhuma.
  const etapaIds = useMemo(() => (stages ?? []).map((s) => s.id), [stages]);
  const totais = useTotaisDoFunil(vista === "kanban" ? etapaIds : SEM_ETAPAS, dono);

  const opcoesDoResponsavel = useMemo(() => opcoesDeResponsavel(members ?? [], user?.id), [members, user?.id]);

  // A Lista mostra um funil por vez.
  const doFunil = useMemo(() => negociosDoFunil(todos ?? [], funilId, padraoId), [todos, funilId, padraoId]);
  const naLista = useMemo(
    () => filtrarNegocios(doFunil, { responsavel, etapa, status }, "lista"),
    [doFunil, responsavel, etapa, status],
  );

  // No Kanban (a janela de formulário só cria), o salvo é lido pelo id: a página não
  // tem a lista inteira para procurá-lo. Ele aparece no quadro se está em aberto, numa
  // etapa deste funil e no filtro de responsável.
  const [ultimoSalvo, setUltimoSalvo] = useState<string | null>(null);
  const salvoLido = useDeal(vista === "kanban" ? ultimoSalvo : null);
  const negocioSalvo = salvoLido.data ?? null;
  const salvoNoKanban = useMemo(() => (negocioSalvo ? [negocioSalvo] : undefined), [negocioSalvo]);
  const salvoNoQuadro = useMemo(
    () => (negocioSalvo && noQuadro(negocioSalvo, { etapaIds, responsavel: dono }) ? [negocioSalvo] : NENHUM),
    [negocioSalvo, etapaIds, dono],
  );

  const filtrado =
    responsavel !== PADROES_DOS_FILTROS.responsavel ||
    etapa !== PADROES_DOS_FILTROS.etapa ||
    status !== PADROES_DOS_FILTROS.status;
  const limparFiltros = () =>
    mudarFiltros({
      responsavel: PADROES_DOS_FILTROS.responsavel,
      etapa: PADROES_DOS_FILTROS.etapa,
      status: PADROES_DOS_FILTROS.status,
    });

  const avisoSeEscondido = useCallback(
    (registro: Deal | null, salvo: Salvo) => avisoDoNegocio(registro, salvo, { funilId, padraoId, funis }),
    [funilId, padraoId, funis],
  );
  const naListaAgora = vista === "lista";
  const { marcar, destaque } = useResultadoNaLista<Deal>({
    todos: naListaAgora ? todos : salvoNoKanban,
    versao: naListaAgora ? dataUpdatedAt : salvoLido.dataUpdatedAt,
    visiveis: naListaAgora ? naLista : salvoNoQuadro,
    chave: chaveDoNegocio,
    avisoSeEscondido,
  });
  const aoSalvar = useCallback(
    (salvo: Salvo) => {
      setUltimoSalvo(salvo.id);
      marcar(salvo);
    },
    [marcar],
  );

  // O negócio aberto mora na URL (?negocio=<id>): recarregar reabre e o "voltar" fecha.
  const negocioAberto = useNegocioAberto();
  const abrirNegocio = (deal: Deal) => negocioAberto.abrir(deal.id);
  const [editing, setEditing] = useState<Deal | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [createStageId, setCreateStageId] = useState<string | null>(null);

  const openCreate = (stageId?: string) => {
    setEditing(null);
    setCreateStageId(stageId ?? null);
    setFormOpen(true);
  };

  const openEdit = (deal: Deal) => {
    setEditing(deal);
    setCreateStageId(null);
    setFormOpen(true);
  };

  return (
    <AppShell>
      <Pagina largura="ampla">
        <CabecalhoDaTela
          titulo="Negócios"
          // O resumo descreve a tela: na Lista, as linhas; no Kanban, o funil inteiro (os
          // totais, e não só os cartões já lidos).
          resumo={
            vista === "lista"
              ? todos ? resumoDosNegocios(naLista, status) : undefined
              : totais.data ? resumoDosTotais(totais.data.quantos, totais.data.total) : undefined
          }
          acoes={
            <Botao icone={<Plus size={18} strokeWidth={1.75} />} onClick={() => openCreate()} data-testid="deal-new">
              Novo negócio
            </Botao>
          }
        >
          <div className="flex w-full flex-wrap items-center gap-2" data-testid="deals-filtros">
            <Segmentado
              rotulo="Vista"
              opcoes={VISTAS}
              valor={vista}
              aoMudar={(v) => mudarFiltros({ vista: v })}
              testId="deals-vista"
            />
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
              {funis.length > 1 && (
                <Select
                  value={funilId ?? ""}
                  onValueChange={(id) => {
                    escolher(id);
                    // As etapas são de cada funil: a escolhida não vale no outro.
                    mudarFiltros({ etapa: PADROES_DOS_FILTROS.etapa });
                  }}
                >
                  <SelectTrigger className={FILTRO} aria-label="Funil" data-testid="deals-funil">
                    <Workflow className={ICONE_DO_FILTRO} strokeWidth={1.75} aria-hidden="true" />
                    <SelectValue placeholder="Funil" />
                  </SelectTrigger>
                  <SelectContent>
                    {funis.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
              <Select value={responsavel} onValueChange={(v) => mudarFiltros({ responsavel: v })}>
                <SelectTrigger className={FILTRO} aria-label="Filtrar por responsável" data-testid="deals-responsavel">
                  <UserRound className={ICONE_DO_FILTRO} strokeWidth={1.75} aria-hidden="true" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PADROES_DOS_FILTROS.responsavel}>Toda a equipe</SelectItem>
                  {opcoesDoResponsavel.map((o) => <SelectItem key={o.id} value={o.id}>{o.rotulo}</SelectItem>)}
                </SelectContent>
              </Select>
              {vista === "lista" && (
                <>
                  <Select value={etapa} onValueChange={(v) => mudarFiltros({ etapa: v })}>
                    <SelectTrigger className={FILTRO} aria-label="Filtrar por etapa" data-testid="deals-etapa">
                      <Columns3 className={ICONE_DO_FILTRO} strokeWidth={1.75} aria-hidden="true" />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={PADROES_DOS_FILTROS.etapa}>Todas as etapas</SelectItem>
                      {(stages ?? []).map((stage) => <SelectItem key={stage.id} value={stage.id}>{stage.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={status} onValueChange={(v) => mudarFiltros({ status: v })}>
                    <SelectTrigger className={FILTRO} aria-label="Filtrar por status" data-testid="deals-status">
                      <CircleDot className={ICONE_DO_FILTRO} strokeWidth={1.75} aria-hidden="true" />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STATUS.map((o) => <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </>
              )}
            </div>
          </div>
        </CabecalhoDaTela>

        {vista === "lista" && error && (
          <ErrorState
            title="Não foi possível carregar os negócios"
            message={
              <>
                {error instanceof Error ? error.message : "Erro desconhecido."} Recarregue a página. Se
                continuar, avise um administrador.
              </>
            }
          />
        )}

        <div data-entrada style={{ "--via-ordem": 2 } as CSSProperties}>
          {vista === "kanban" ? (
            <DealsKanban
              pipelineId={funilId}
              responsavel={dono}
              onSelect={abrirNegocio}
              onCreate={openCreate}
              destaque={destaque}
              filtrado={dono !== null}
              onLimparFiltros={limparFiltros}
            />
          ) : (
            <DealsList
              deals={naLista}
              isLoading={isLoading}
              isFiltered={filtrado}
              onSelect={abrirNegocio}
              onEdit={openEdit}
              onCreate={() => openCreate()}
              onLimparFiltros={limparFiltros}
              destaque={destaque}
            />
          )}
        </div>
      </Pagina>

      <JanelaDoNegocio id={negocioAberto.id} aoFechar={negocioAberto.fechar} />
      <DealFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        deal={editing}
        defaultStageId={createStageId}
        defaultPipelineId={funilId}
        // Com o filtro numa pessoa, o negócio novo nasce dela e não some do filtro.
        defaultOwnerId={responsavel !== PADROES_DOS_FILTROS.responsavel ? responsavel : null}
        aoSalvar={aoSalvar}
      />
    </AppShell>
  );
}
