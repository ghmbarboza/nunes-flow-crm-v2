import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Aviso, Botao, Esqueleto, EstadoVazio, type Classes } from "@/components/via";
import { RequiredFieldsDialog } from "@/components/deals/RequiredFieldsDialog";
import { ColunaDoFunil } from "@/components/deals/funil/ColunaDoFunil";
import {
  conferirFixados, fixar, moverNosTotais, mudancaAoVivo, soltar, type Fixado, type MudancaAoVivo, type TotaisDoFunil,
} from "@/components/deals/funil/quadro";
import {
  chaveDosTotais, useAlturaDoQuadro, useFunilAoVivo, useTotaisDoFunil,
} from "@/components/deals/funil/useFunil";
import { useMoveDealStage, useStages, type Deal, type PipelineStage } from "@/hooks/useDeals";
import { useOrgId } from "@/hooks/useOrgId";
import { missingRequiredFields, parseRequiredFields } from "@/lib/required-fields";
import estilos from "./DealsKanban.module.css";

const s = estilos as Classes<"quadro" | "coluna" | "topo" | "nome" | "total" | "rolagem" | "cartoes">;

/**
 * Quanto o negócio continua pendente depois que o servidor responde. Arrastar duas vezes
 * seguidas: o aviso ao vivo do primeiro passo pode chegar depois da resposta do segundo,
 * com a etapa velha; pendente, ele não solta o fixado.
 */
export const ESPERA_DOS_PENDENTES = 2500;

/** A etapa sem nenhum negócio em aberto (a leitura dos totais não a traz). */
const NENHUM = { quantos: 0, total: 0 } as const;

interface Props {
  /** Funil desenhado: uma coluna por etapa dele. */
  pipelineId: string | null;
  /** O filtro de responsável (null: a equipe toda). Cada coluna lê só os dele. */
  responsavel: string | null;
  onSelect: (deal: Deal) => void;
  onCreate: (stageId: string) => void;
  /** O negócio salvo agora há pouco: o cartão brilha e vem para a vista. */
  destaque?: string | null;
  /** Há filtro de responsável: sem nenhum negócio, o vazio diz que é o filtro. */
  filtrado?: boolean;
  onLimparFiltros?: () => void;
}

/**
 * O quadro do funil: uma coluna por etapa, cada uma com os próprios negócios em aberto
 * (20 por vez) e os números da etapa inteira. O cartão arrastado fica no topo da coluna
 * de destino ("fixado") até a tela ser aberta de novo. Spec: docs/spec-funil-colunas.md.
 */
export function DealsKanban({
  pipelineId, responsavel, onSelect, onCreate, destaque = null, filtrado = false, onLimparFiltros,
}: Props) {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const { data: stages, isLoading: carregandoEtapas } = useStages(pipelineId);
  // Na ordem do funil: a mesma ordem dá a mesma chave dos totais que a página lê.
  const etapaIds = useMemo(() => (stages ?? []).map((etapa) => etapa.id), [stages]);
  const totais = useTotaisDoFunil(etapaIds, responsavel);
  const mover = useMoveDealStage();
  const quadro = useRef<HTMLDivElement>(null);

  const [fixados, setFixados] = useState<readonly Fixado[]>([]);
  // Trocar o funil ou o responsável solta os fixados: eles eram do quadro de antes.
  const [contexto, setContexto] = useState({ pipelineId, responsavel });
  if (contexto.pipelineId !== pipelineId || contexto.responsavel !== responsavel) {
    setContexto({ pipelineId, responsavel });
    setFixados([]);
  }

  // Os negócios que esta tela está movendo, com quantos movimentos de cada um faltam
  // responder: arrastar duas vezes seguidas conta duas.
  const movendo = useRef(new Map<string, number>());
  const pendentes = useCallback(
    () => new Set([...movendo.current].filter(([, n]) => n > 0).map(([id]) => id)),
    [],
  );
  const relogios = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const ativos = relogios.current;
    return () => {
      ativos.forEach(clearTimeout);
      ativos.clear();
    };
  }, []);

  const aoMudar = useCallback(
    (mudanca: MudancaAoVivo) => {
      const contextoAoVivo = { responsavel, pendentes: pendentes() };
      setFixados((atuais) => mudancaAoVivo(atuais, mudanca, contextoAoVivo));
    },
    [responsavel, pendentes],
  );
  // Com o filtro: os totais do quadro são os dele, e o tempo real compara com eles.
  useFunilAoVivo(etapaIds, aoMudar, responsavel);

  // A cada leitura dos totais, os fixados são conferidos com eles: o negócio apagado por
  // outra pessoa não chega ao vivo, e o que mudou com a conexão caída também não.
  const dadosDosTotais = totais.data;
  useEffect(() => {
    setFixados((atuais) => conferirFixados(atuais, dadosDosTotais, pendentes()));
  }, [dadosDosTotais, pendentes]);

  // O cartão que acabou de ser solto: a coluna de destino rola até ele (o topo dela).
  const [solto, setSolto] = useState<{ id: string; etapaId: string } | null>(null);

  const [arrastando, setArrastando] = useState<Deal | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [bloqueado, setBloqueado] = useState<{ stageName: string; missing: string[] } | null>(null);

  const aoArrastar = useCallback((deal: Deal) => setArrastando(deal), []);
  const aoSoltarOCartao = useCallback(() => {
    setArrastando(null);
    setSobre(null);
  }, []);
  const aoPassarPor = useCallback((etapaId: string) => setSobre((atual) => (atual === etapaId ? atual : etapaId)), []);
  const aoSairDe = useCallback(() => setSobre(null), []);

  const soltarEm = async (etapa: PipelineStage) => {
    const deal = arrastando;
    setArrastando(null);
    setSobre(null);
    if (!deal || deal.stage_id === etapa.id) return;

    // Campos obrigatórios da etapa de destino: bloqueia o drop e explica o que falta.
    const missing = missingRequiredFields(parseRequiredFields(etapa.required_fields), deal);
    if (missing.length > 0) {
      setBloqueado({ stageName: etapa.name, missing });
      return;
    }

    // A etapa do cartão arrastado (se ele já era um fixado, a etapa para onde foi).
    const de = deal.stage_id;
    setFixados((atuais) => fixar(atuais, deal, etapa));
    // Um objeto novo a cada vez: soltar o mesmo cartão na mesma coluna de novo rola de novo.
    setSolto({ id: deal.id, etapaId: etapa.id });
    movendo.current.set(deal.id, (movendo.current.get(deal.id) ?? 0) + 1);
    try {
      // Os números mudam na hora. Cancela antes a leitura dos totais em andamento, que
      // chegaria com a conta de antes por cima desta.
      const chave = chaveDosTotais(orgId, etapaIds, responsavel);
      await queryClient.cancelQueries({ queryKey: chave, exact: true });
      if (de) {
        queryClient.setQueryData<TotaisDoFunil>(chave, (t) =>
          // Com o id, o aviso ao vivo do próprio movimento chega igual e não lê os totais de novo.
          t ? moverNosTotais(t, de, etapa.id, Number(deal.value ?? 0) || 0, deal.id) : t,
        );
      }
      // `mutateAsync` e não `mutate` com callbacks: com dois movimentos seguidos, só o
      // último avisaria do erro. Os totais certos voltam pela leitura do fim do movimento.
      await mover.mutateAsync({ id: deal.id, stageId: etapa.id, probability: etapa.win_probability, deEtapa: de });
    } catch (error) {
      // Só solta se o fixado ainda é deste movimento: um arrasto depois já o levou a outra coluna.
      setFixados((atuais) =>
        atuais.some((f) => f.deal.id === deal.id && f.etapaId === etapa.id) ? soltar(atuais, deal.id) : atuais,
      );
      toast.error(
        error instanceof Error ? `Não foi possível mover: ${error.message}` : "Não foi possível mover o negócio.",
      );
    } finally {
      // Ainda pendente por um tempo: o aviso ao vivo de um passo anterior pode chegar agora.
      const relogio = setTimeout(() => {
        relogios.current.delete(relogio);
        const faltam = (movendo.current.get(deal.id) ?? 1) - 1;
        if (faltam > 0) movendo.current.set(deal.id, faltam);
        else movendo.current.delete(deal.id);
      }, ESPERA_DOS_PENDENTES);
      relogios.current.add(relogio);
    }
  };

  const semEtapas = !carregandoEtapas && (!stages || stages.length === 0);
  const vazioPeloFiltro = filtrado && totais.data?.quantos === 0 && fixados.length === 0;

  // Mede de novo quando muda o que fica acima do quadro (o vazio pelo filtro, o aviso dos totais).
  useAlturaDoQuadro(quadro, `${semEtapas}|${vazioPeloFiltro}|${totais.isError}`);

  if (semEtapas) {
    return (
      <EstadoVazio
        oQueFalta="Este funil ainda não tem etapas"
        porQueImporta="Cada etapa vira uma coluna do Kanban. Crie as etapas em Configurações, no Funil."
        acao={null}
        forma="quadro"
      />
    );
  }

  return (
    <>
      {totais.isError && (
        <Aviso
          tom="erro"
          compacto
          className="mb-4"
          acao={
            <Botao variante="contorno" tamanho="compacto" onClick={() => void totais.refetch()}>
              Tentar de novo
            </Botao>
          }
        >
          Não deu para calcular os totais do funil.
        </Aviso>
      )}
      {/* Sem nenhum negócio por causa do filtro, as colunas só diriam "Arraste um negócio
          para cá": o vazio acima do quadro diz que é o filtro e oferece limpar. O quadro
          fica, com o "+". */}
      {vazioPeloFiltro && (
        <EstadoVazio
          oQueFalta="Nenhum negócio ainda"
          porQueImporta="Troque ou limpe o filtro de responsável para ver os outros negócios do funil."
          acao={null}
          compacto
          className="mb-4"
          filtrado={{
            texto: "Nenhum negócio com estes filtros",
            aoLimpar: (
              <Botao variante="contorno" tamanho="compacto" onClick={onLimparFiltros}>
                Limpar filtros
              </Botao>
            ),
          }}
        />
      )}
      {/* O mesmo elemento enquanto carrega e depois: a altura medida fica nele. */}
      {/* Sem aria-busy: com ele, o "Carregando o funil" de dentro não seria anunciado. */}
      <div ref={quadro} className={s.quadro} data-via-mask>
        {carregandoEtapas || !stages ? (
          <>
            <span className="sr-only" role="status">Carregando o funil</span>
            {/* A mesma forma da coluna (topo, total, cartões): o quadro não pula quando chega. */}
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={s.coluna} data-testid="kanban-column-esqueleto">
                <div className={s.topo}>
                  <span className={s.nome}>
                    <Esqueleto largura={96} />
                  </span>
                  <Esqueleto forma="bloco" raio="pilula" largura={36} altura={36} />
                </div>
                <p className={s.total}>
                  <Esqueleto largura={72} />
                </p>
                <div className={s.rolagem}>
                  <div className={s.cartoes}>
                    <Esqueleto forma="bloco" raio="card" altura={96} />
                    <Esqueleto forma="bloco" raio="card" altura={96} />
                    <Esqueleto forma="bloco" raio="card" altura={96} />
                  </div>
                </div>
              </div>
            ))}
          </>
        ) : (
          <>
            <RequiredFieldsDialog
              open={!!bloqueado}
              onOpenChange={(open) => !open && setBloqueado(null)}
              stageName={bloqueado?.stageName ?? ""}
              missing={bloqueado?.missing ?? []}
            />
            {stages.map((etapa) => (
              <ColunaDoFunil
                key={etapa.id}
                etapa={etapa}
                responsavel={responsavel}
                fixados={fixados}
                totais={totais.data ? (totais.data.porEtapa.get(etapa.id) ?? NENHUM) : undefined}
                destaque={destaque}
                solto={solto?.etapaId === etapa.id ? solto : null}
                arrastando={arrastando?.id ?? null}
                sobre={sobre === etapa.id}
                onSelect={onSelect}
                onCreate={onCreate}
                onDragStart={aoArrastar}
                onDragEnd={aoSoltarOCartao}
                onDragOver={aoPassarPor}
                onDragLeave={aoSairDe}
                onDrop={soltarEm}
              />
            ))}
          </>
        )}
      </div>
    </>
  );
}
