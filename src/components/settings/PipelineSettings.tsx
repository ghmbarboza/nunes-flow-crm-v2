import { useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Filter, GripVertical, Pencil, Plus, Settings2, Trash2 } from "lucide-react";
import {
  Aviso, Botao, BotaoIcone, CONSULTA_DO_CELULAR, EstadoVazio, Tabela, useMidia, type ColunaDaTabela,
} from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useStages, type PipelineStage } from "@/hooks/useDeals";
import { useReorderStages } from "@/hooks/usePipelineStages";
import { useResultadoNaLista, type Salvo } from "@/hooks/useResultadoNaLista";
import { moverEtapa } from "@/lib/etapasFunil";
import { StageDeleteDialog } from "@/components/settings/pipeline/StageDeleteDialog";
import { StageFormDialog } from "@/components/settings/pipeline/StageFormDialog";
import { FunilToolbar } from "@/components/settings/pipeline/FunilToolbar";
import { ConfigurarEtapa } from "@/components/settings/funil/ConfigurarEtapa";
import { resumoDaEtapa } from "@/components/settings/funil/etapas";
import { ICONE_MENU, s } from "@/components/settings/funil/estilos";
import { useFunilAtivo, usePipelines } from "@/hooks/usePipelines";

/** O nome é único no funil: é o que acha a etapa salva (a criação não devolve o id). */
const nomeDaEtapa = (e: PipelineStage) => e.name;

/** A lista não tem filtro: a etapa salva só fica fora dela se a consulta não a trouxe. */
function avisoDaEtapa(_etapa: PipelineStage | null, salvo: Salvo) {
  return salvo.criado ? "Etapa criada." : "Etapa salva.";
}

type Seta = "subir" | "descer";

/**
 * A lista que não carregou é erro, não vazio ("Nenhum funil ainda" enganaria). O testid é
 * o que os e2e procuram para dizer que a tela quebrou.
 */
function ErroAoCarregar({ titulo, erro, aoTentar }: { titulo: string; erro: unknown; aoTentar: () => void }) {
  return (
    <div data-testid="error-state">
      <Aviso
        tom="erro"
        titulo={titulo}
        acao={<Botao variante="contorno" tamanho="compacto" onClick={aoTentar}>Tentar de novo</Botao>}
      >
        {erro instanceof Error && erro.message ? erro.message : "Tente de novo em alguns minutos."}
      </Aviso>
    </div>
  );
}

/**
 * Configurações > Funil: o funil em edição, as etapas dele e o que acontece em cada uma.
 *
 * As etapas nascem no setup e são editadas aqui: criar, renomear, trocar a cor,
 * reordenar (arrastando a linha ou pelas setas; é a ordem das colunas em Negócios) e excluir. Tocar na
 * etapa abre "Configurar": a mensagem automática, os campos obrigatórios para entrar e o
 * gatilho por resposta (`ConfigurarEtapa`).
 *
 * Sem aviso de sucesso: a etapa criada ou salva brilha na lista, a excluída sai dela e a
 * ordem nova aparece na hora. Erro avisa; a lista que não carrega mostra o erro, com
 * "Tentar de novo".
 */
export default function PipelineSettings() {
  const { funis, funil, funilId, escolher, isLoading: carregandoFunis } = useFunilAtivo();
  // A mesma consulta do useFunilAtivo (o React Query não vai ao banco de novo): daqui vêm o
  // erro e o "Tentar de novo" dos funis.
  const consultaDosFunis = usePipelines();
  const { data: stages, isLoading, dataUpdatedAt, error: erroDasEtapas, refetch: recarregarEtapas } = useStages(funilId);
  const reordenar = useReorderStages();
  const noCelular = useMidia(CONSULTA_DO_CELULAR);

  // A seta que moveu a etapa. O React move a linha, e o botão com o foco o perde no
  // caminho: depois da troca, o foco volta à mesma seta na posição nova, ou à outra seta
  // da etapa quando esta ficou desligada (a etapa chegou à ponta da lista).
  const focoNaSeta = useRef<{ id: string; seta: Seta } | null>(null);
  const setas = useRef(new Map<string, HTMLButtonElement>());
  const guardarSeta = (id: string, seta: Seta) => (botao: HTMLButtonElement | null) => {
    if (botao) setas.current.set(`${id}:${seta}`, botao);
    else setas.current.delete(`${id}:${seta}`);
  };
  useLayoutEffect(() => {
    const pedido = focoNaSeta.current;
    if (!pedido) return;
    focoNaSeta.current = null;
    const outra: Seta = pedido.seta === "subir" ? "descer" : "subir";
    const alvo = [pedido.seta, outra]
      .map((seta) => setas.current.get(`${pedido.id}:${seta}`))
      .find((botao) => botao && !botao.disabled);
    alvo?.focus();
  });

  // Etapa aberta no formulário: uma etapa, "nova" ou nada.
  const [formulario, setFormulario] = useState<PipelineStage | "nova" | null>(null);
  const [excluindo, setExcluindo] = useState<PipelineStage | null>(null);
  const [configurando, setConfigurando] = useState<PipelineStage | null>(null);
  // Ordem escolhida enquanto o banco ainda não confirmou.
  const [ordemPendente, setOrdemPendente] = useState<string[] | null>(null);

  const etapas = ordemPendente
    ? ordemPendente.flatMap((id) => (stages ?? []).filter((s) => s.id === id))
    : stages ?? [];
  const pipelineId = funilId;

  const { marcar, destaque } = useResultadoNaLista({
    todos: stages,
    versao: dataUpdatedAt,
    visiveis: etapas,
    chave: nomeDaEtapa,
    avisoSeEscondido: avisoDaEtapa,
  });
  // A Tabela acha a linha pelo id; o destaque vem pelo nome.
  const destaqueId = destaque ? etapas.find((e) => e.name === destaque)?.id ?? null : null;

  /** Muda a ordem; devolve se mudou (a ordem pode estar gravando, ou a posição ser a mesma). */
  const mover = (de: number, para: number): boolean => {
    if (!pipelineId || reordenar.isPending) return false;
    const ids = etapas.map((s) => s.id);
    const novaOrdem = moverEtapa(ids, de, para);
    if (novaOrdem.join() === ids.join()) return false;
    setOrdemPendente(novaOrdem);
    reordenar.mutate(
      { pipelineId, stageIds: novaOrdem },
      {
        onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível reordenar as etapas."),
        onSettled: () => setOrdemPendente(null),
      },
    );
    return true;
  };

  const moverPelaSeta = (etapa: PipelineStage, de: number, seta: Seta) => {
    if (mover(de, seta === "subir" ? de - 1 : de + 1)) focoNaSeta.current = { id: etapa.id, seta };
  };

  const indiceDe = (etapa: PipelineStage) => etapas.findIndex((e) => e.id === etapa.id);

  const corDa = (etapa: PipelineStage) => (
    <span aria-hidden="true" className={s.cor} style={{ background: etapa.color }} />
  );

  const colunas: ColunaDaTabela<PipelineStage>[] = [
    {
      id: "etapa",
      titulo: "Etapa",
      principal: true,
      celula: (e) => (
        <span className={s.etapa}>
          {corDa(e)}
          <span data-testid="pipeline-stage-nome">{e.name}</span>
        </span>
      ),
    },
    {
      id: "ao-entrar",
      titulo: "Quando o negócio entra",
      celula: (e) => (
        <span className={s.resumo} title={e.auto_message_template ?? undefined}>
          {resumoDaEtapa(e)}
        </span>
      ),
    },
    {
      id: "chance",
      titulo: "Chance de ganho",
      numero: true,
      celula: (e) => `${e.win_probability}%`,
    },
    {
      id: "ordem",
      titulo: "Ordem",
      tituloOculto: true,
      interativa: true,
      celula: (e) => {
        const indice = indiceDe(e);
        return (
          <span className={s.ordem}>
            {/* A alça mostra que a linha arrasta; quem usa o teclado tem as setas. */}
            <GripVertical aria-hidden="true" className={s.alca} size={18} strokeWidth={1.5} />
            <BotaoIcone
              ref={guardarSeta(e.id, "subir")}
              rotulo={`Subir a etapa ${e.name}`}
              variante="discreto"
              tamanho="compacto"
              icone={<ArrowUp size={18} strokeWidth={1.5} />}
              disabled={indice === 0}
              onClick={() => moverPelaSeta(e, indice, "subir")}
              data-testid={`pipeline-stage-subir-${indice}`}
            />
            <BotaoIcone
              ref={guardarSeta(e.id, "descer")}
              rotulo={`Descer a etapa ${e.name}`}
              variante="discreto"
              tamanho="compacto"
              icone={<ArrowDown size={18} strokeWidth={1.5} />}
              disabled={indice === etapas.length - 1}
              onClick={() => moverPelaSeta(e, indice, "descer")}
              data-testid={`pipeline-stage-descer-${indice}`}
            />
          </span>
        );
      },
    },
  ];

  const acoes = (e: PipelineStage) => {
    const indice = indiceDe(e);
    return (
      <MenuDaLinha rotulo={`Ações da etapa ${e.name}`} testId={`pipeline-stage-acoes-${indice}`}>
        <DropdownMenuItem onSelect={() => setConfigurando(e)} data-testid={`pipeline-stage-config-${indice}`}>
          <Settings2 className={ICONE_MENU} strokeWidth={1.5} />
          Configurar
        </DropdownMenuItem>
        {/* A janela edita o nome, a cor e a chance de ganho. */}
        <DropdownMenuItem onSelect={() => setFormulario(e)} data-testid={`pipeline-stage-editar-${indice}`}>
          <Pencil className={ICONE_MENU} strokeWidth={1.5} />
          Editar etapa
        </DropdownMenuItem>
        {/* No celular a coluna das setas sai: subir e descer moram aqui. */}
        {noCelular && (
          <>
            <DropdownMenuItem
              disabled={indice === 0}
              onSelect={() => mover(indice, indice - 1)}
              data-testid={`pipeline-stage-subir-${indice}`}
            >
              <ArrowUp className={ICONE_MENU} strokeWidth={1.5} />
              Subir
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={indice === etapas.length - 1}
              onSelect={() => mover(indice, indice + 1)}
              data-testid={`pipeline-stage-descer-${indice}`}
            >
              <ArrowDown className={ICONE_MENU} strokeWidth={1.5} />
              Descer
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem onSelect={() => setExcluindo(e)} data-testid={`pipeline-stage-excluir-${indice}`}>
          <Trash2 className={ICONE_MENU} strokeWidth={1.5} />
          Excluir
        </DropdownMenuItem>
      </MenuDaLinha>
    );
  };

  // Só a lista que não veio é erro: com a lista na tela, uma releitura que falha não a tira.
  const erroDosFunis = consultaDosFunis.data ? null : consultaDosFunis.error;
  const erroDaLista = stages ? null : erroDasEtapas;

  // Sem os funis, a barra não tem o que escolher, e criar um funil não teria com o que
  // comparar o nome: fica só o erro.
  if (erroDosFunis) {
    return (
      <ErroAoCarregar
        titulo="Não foi possível carregar os funis"
        erro={erroDosFunis}
        aoTentar={() => void consultaDosFunis.refetch()}
      />
    );
  }

  return (
    <>
      <FunilToolbar funis={funis} funil={funil} etapas={etapas} onEscolher={escolher} />

      {erroDaLista ? (
        // A barra fica: dá para trocar de funil. "Nova etapa" sai, porque a etapa nova entra
        // depois da última, e a lista não veio.
        <ErroAoCarregar
          titulo="Não foi possível carregar as etapas"
          erro={erroDaLista}
          aoTentar={() => void recarregarEtapas()}
        />
      ) : pipelineId || carregandoFunis ? (
        <>
          <Tabela<PipelineStage>
            rotulo={funil ? `Etapas do funil ${funil.name}` : "Etapas do funil"}
            linhas={etapas}
            chave={(e) => e.id}
            colunas={colunas}
            carregando={isLoading || carregandoFunis}
            vazio={
              <EstadoVazio
                compacto
                nivelTitulo={3}
                icone={<Filter size={20} strokeWidth={1.5} />}
                oQueFalta="Nenhuma etapa neste funil"
                porQueImporta="Cada etapa vira uma coluna em Negócios. Crie a primeira para o funil receber negócios."
                acao={null}
              />
            }
            aoAbrir={setConfigurando}
            acoes={acoes}
            celular={{
              inicio: corDa,
              titulo: (e) => <span data-testid="pipeline-stage-nome">{e.name}</span>,
              detalhe: resumoDaEtapa,
              lado: (e) => `${e.win_probability}%`,
            }}
            atributosDaLinha={() => ({ "data-testid": "pipeline-stage-row" })}
            destaque={destaqueId}
            arrastar={pipelineId ? { aoSoltar: mover } : undefined}
            testId="pipeline-stages"
          />
          {pipelineId && (
            <div className={s.rodape}>
              <Botao
                variante="contorno"
                tamanho="compacto"
                icone={<Plus size={18} strokeWidth={1.5} />}
                onClick={() => setFormulario("nova")}
                data-testid="pipeline-stage-nova"
              >
                Nova etapa
              </Botao>
            </div>
          )}
          <p className={s.nota}>
            Quando um negócio entra numa etapa com mensagem automática, ela é agendada para o contato depois do atraso
            escolhido, e mover o negócio para outra etapa cancela o que ainda não saiu. Uma etapa também pode exigir
            campos preenchidos para receber o negócio. A ordem aqui é a das colunas em Negócios.{" "}
            {noCelular
              ? "Para mudar, use Subir e Descer no menu da etapa."
              : "Para mudar, arraste a linha ou use as setas."}
          </p>
        </>
      ) : (
        <EstadoVazio
          compacto
          nivelTitulo={3}
          icone={<Filter size={20} strokeWidth={1.5} />}
          oQueFalta="Nenhum funil ainda"
          porQueImporta='Crie o primeiro em "Novo funil" ou pelo assistente de configuração inicial.'
          acao={null}
        />
      )}

      {formulario && pipelineId && (
        <StageFormDialog
          etapa={formulario === "nova" ? null : formulario}
          etapas={etapas}
          pipelineId={pipelineId}
          onClose={() => setFormulario(null)}
          aoSalvar={marcar}
        />
      )}
      {excluindo && (
        <StageDeleteDialog etapa={excluindo} unica={etapas.length === 1} onClose={() => setExcluindo(null)} />
      )}
      {configurando && (
        <ConfigurarEtapa
          etapa={configurando}
          etapas={etapas}
          onClose={() => setConfigurando(null)}
          aoSalvar={marcar}
        />
      )}
    </>
  );
}
