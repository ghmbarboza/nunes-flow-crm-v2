import { useCallback, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowUpDown, ListFilter, Plus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Botao, CabecalhoDaTela, EstadoVazio, Pagina, Segmentado } from "@/components/via";
import { FILTRO, ICONE_DO_FILTRO } from "@/components/listas/filtros";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { ErrorState } from "@/components/ErrorState";
import { ActivitiesTable } from "@/components/activities/ActivitiesTable";
import { ActivityFormDialog } from "@/components/activities/ActivityFormDialog";
import { estaAtrasada } from "@/components/activities/prazo";
import {
  ACTIVITY_TYPE_LABEL, useActivities, type Activity, type ActivityType,
} from "@/hooks/useActivities";
import { useResultadoNaLista, type Salvo } from "@/hooks/useResultadoNaLista";
import { diaDeBrasilia } from "@/lib/painel";

const ALL = "__all__";
const TYPES = Object.keys(ACTIVITY_TYPE_LABEL) as ActivityType[];
const ICONE = { size: 18, strokeWidth: 1.75 } as const;

/**
 * Esta página absorveu a antiga /activities (2026-08-18).
 *
 * Eram duas entradas de menu para a MESMA tabela: "Atividades" mostrava tudo e
 * "Tarefas" era o mesmo com `type = task`. Quem chegava não tinha como saber
 * onde procurar o que criou, e a ficha do contato ainda oferecia dois botões
 * que abriam o mesmo formulário.
 *
 * O filtro começa em "Tarefa" para o nome da página não mentir; anotações,
 * ligações, e-mails e reuniões continuam todos aqui, a um clique no seletor.
 * A situação começa em "Pendentes": é o que ainda pede ação (decisão de 19/11).
 */

type SortKey = "due_asc" | "due_desc" | "created_desc";
type Situacao = "pendentes" | "concluidas" | "todas";

/** Empurra tarefas sem prazo para o fim, independente da direção. */
function compareByDue(a: Activity, b: Activity, dir: 1 | -1) {
  if (!a.due_date && !b.due_date) return 0;
  if (!a.due_date) return 1;
  if (!b.due_date) return -1;
  return (new Date(a.due_date).getTime() - new Date(b.due_date).getTime()) * dir;
}

function plural(n: number, um: string, varios: string) {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;
}

/**
 * O aviso só sai quando o filtro esconde o que foi salvo (decisão 4 da spec). Sem o
 * registro (é de outro tipo, e a consulta é por tipo), o nome vem do tipo gravado.
 */
function avisoDaAtividade(registro: Activity | null, salvo: Salvo, tipoGravado: ActivityType | undefined): string {
  const tipoDele = registro?.type ?? tipoGravado;
  const nome = tipoDele && tipoDele !== "task" ? "Atividade" : "Tarefa";
  if (!registro) return salvo.criado ? `${nome} criada.` : `${nome} salva.`;
  return salvo.criado
    ? `${nome} criada. Ela não aparece com o filtro de agora.`
    : `${nome} salva. Ela saiu do filtro de agora.`;
}

export default function TasksPage() {
  const [tipo, setTipo] = useState<string>("task");
  const [situacao, setSituacao] = useState<Situacao>("pendentes");
  const [sort, setSort] = useState<SortKey>("due_asc");

  // O tipo é filtrado no servidor: sem ele, a consulta trazia todas as atividades da
  // empresa e batia antes no corte de 1.000 linhas. A situação fica na tela: pendentes e
  // concluídas vêm na consulta, para as contagens do seletor. "Todos os tipos" vai sem tipo (e sem
  // o histórico de etapa, que é do negócio).
  const { data, isLoading, error, dataUpdatedAt } = useActivities({
    type: tipo === ALL ? undefined : (tipo as ActivityType),
  });
  const hoje = diaDeBrasilia(new Date());
  const doTipo = useMemo(() => data ?? [], [data]);

  const escolherTipo = (novo: string) => {
    setTipo(novo);
    // Histórico de etapa não é pendência: "Pendentes" mostraria tudo como a fazer.
    if (novo === "stage_change") setSituacao("todas");
  };

  // O salvo de outro tipo não vem na consulta: o aviso diz "Tarefa" ou "Atividade" pelo
  // tipo que a janela gravou.
  const tiposGravados = useRef(new Map<string, ActivityType>());
  const avisoSeEscondido = useCallback(
    (registro: Activity | null, salvo: Salvo) => avisoDaAtividade(registro, salvo, tiposGravados.current.get(salvo.id)),
    [],
  );
  const pendentes = doTipo.filter((a) => !a.completed_at);
  const concluidas = doTipo.length - pendentes.length;
  const atrasadas = pendentes.filter((a) => estaAtrasada(a, hoje)).length;

  const visiveis = useMemo(() => {
    const list = doTipo.filter((a) =>
      situacao === "todas" ? true : situacao === "pendentes" ? !a.completed_at : !!a.completed_at,
    );
    if (sort === "created_desc") return list; // já vem por created_at desc
    return list.sort((a, b) => compareByDue(a, b, sort === "due_asc" ? 1 : -1));
  }, [doTipo, situacao, sort]);

  const { marcar, destaque } = useResultadoNaLista<Activity>({
    todos: data,
    versao: dataUpdatedAt,
    visiveis,
    chave: (a) => a.id,
    avisoSeEscondido,
  });

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (task: Activity) => {
    setEditing(task);
    setFormOpen(true);
  };

  const limparFiltros = () => {
    setTipo(ALL);
    setSituacao("todas");
  };

  const telaPadrao = tipo === "task" && situacao === "pendentes";

  const resumo = !data
    ? undefined
    : pendentes.length === 0
      ? "Nenhuma pendente"
      : atrasadas > 0
        ? `${plural(pendentes.length, "pendente", "pendentes")} · ${plural(atrasadas, "atrasada", "atrasadas")}`
        : plural(pendentes.length, "pendente", "pendentes");

  const vazio =
    data && data.length === 0 && (tipo === "task" || tipo === ALL) ? (
      <EstadoVazio
        forma="tabela"
        oQueFalta="Nenhuma tarefa ainda"
        porQueImporta="Uma tarefa com prazo lembra a equipe do próximo passo com cada contato e negócio."
        acao={
          <Botao icone={<Plus {...ICONE} />} onClick={openCreate}>
            Nova tarefa
          </Botao>
        }
      />
    ) : telaPadrao && pendentes.length === 0 && concluidas > 0 ? (
      // Na tela padrão, tudo feito não é filtro a limpar: é o fim da lista de afazeres.
      <EstadoVazio
        forma="tabela"
        oQueFalta="Nenhuma tarefa pendente"
        porQueImporta="Todas as tarefas estão concluídas. As feitas continuam em Concluídas."
        acao={
          <div className="flex flex-wrap justify-center gap-2">
            <Botao variante="contorno" tamanho="compacto" onClick={() => setSituacao("concluidas")}>
              Ver concluídas
            </Botao>
            <Botao tamanho="compacto" icone={<Plus {...ICONE} />} onClick={openCreate}>
              Nova tarefa
            </Botao>
          </div>
        }
      />
    ) : (
      <EstadoVazio
        forma="tabela"
        oQueFalta="Nada com estes filtros"
        porQueImporta="Limpe os filtros para ver todas as tarefas e atividades."
        acao={null}
        filtrado={{
          texto:
            situacao === "pendentes"
              ? "Nada pendente com estes filtros"
              : situacao === "concluidas"
                ? "Nada concluído com estes filtros"
                : "Nada com estes filtros",
          aoLimpar: (
            <Botao variante="contorno" tamanho="compacto" onClick={limparFiltros}>
              Limpar filtros
            </Botao>
          ),
        }}
      />
    );

  return (
    <AppShell>
      <Pagina>
        <CabecalhoDaTela
          titulo="Tarefas"
          resumo={resumo}
          acoes={
            <Botao icone={<Plus {...ICONE} />} onClick={openCreate} data-testid="task-new">
              Nova tarefa
            </Botao>
          }
        >
          <div className="flex w-full flex-wrap items-center gap-2">
            <Segmentado<Situacao>
              rotulo="Filtrar por situação"
              testId="tasks-status"
              valor={situacao}
              aoMudar={setSituacao}
              opcoes={[
                { valor: "pendentes", rotulo: "Pendentes", total: data ? pendentes.length : undefined },
                { valor: "concluidas", rotulo: "Concluídas", total: data ? concluidas : undefined },
                { valor: "todas", rotulo: "Todas", total: data ? doTipo.length : undefined },
              ]}
            />
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
              {/* aria-label porque o combobox do Radix não tira nome do valor (axe: button-name). */}
              <Select value={tipo} onValueChange={escolherTipo}>
                <SelectTrigger className={FILTRO} aria-label="Filtrar por tipo">
                  <ListFilter className={ICONE_DO_FILTRO} strokeWidth={1.75} aria-hidden="true" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Todos os tipos</SelectItem>
                  {TYPES.map((type) => (
                    <SelectItem key={type} value={type}>{ACTIVITY_TYPE_LABEL[type]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
                <SelectTrigger className={FILTRO} aria-label="Ordenar tarefas">
                  <ArrowUpDown className={ICONE_DO_FILTRO} strokeWidth={1.75} aria-hidden="true" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="due_asc">Prazo mais próximo</SelectItem>
                  <SelectItem value="due_desc">Prazo mais distante</SelectItem>
                  <SelectItem value="created_desc">Criadas recentemente</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CabecalhoDaTela>

        {error ? (
          <ErrorState title="Não foi possível carregar as tarefas" error={error} />
        ) : (
          <div data-entrada style={{ "--via-ordem": 2 } as CSSProperties}>
            <ActivitiesTable
              activities={visiveis}
              isLoading={isLoading}
              mostrarTipo={tipo === ALL}
              hoje={hoje}
              vazio={vazio}
              destaque={destaque}
              onEdit={openEdit}
            />
          </div>
        )}
      </Pagina>

      <ActivityFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        activity={editing}
        aoSalvar={(salvo, tipoGravado) => {
          tiposGravados.current.set(salvo.id, tipoGravado);
          marcar(salvo);
        }}
      />
    </AppShell>
  );
}
