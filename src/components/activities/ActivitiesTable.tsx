import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Estado, Tabela, type ColunaDaTabela } from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import {
  ACTIVITY_TYPE_LABEL, useDeleteActivity, useToggleActivityComplete, type Activity,
} from "@/hooks/useActivities";
import { dataCurta } from "@/lib/format";
import { diaDoPrazo, situacaoDoPrazo } from "./prazo";

function vinculo(activity: Activity): { text: string; to: string } | null {
  if (activity.deal) return { text: activity.deal.title, to: `/deals/${activity.deal.id}` };
  if (activity.contact) {
    const name = [activity.contact.first_name, activity.contact.last_name].filter(Boolean).join(" ").trim();
    // Leva à ficha do contato, como na Agenda: a lista obrigaria a procurar de novo.
    return { text: name || "(contato)", to: `/contacts/${activity.contact.id}` };
  }
  if (activity.company) return { text: activity.company.name, to: "/companies" };
  return null;
}

const MUDO = { color: "var(--via-tinta-3)" } as const;

interface Props {
  activities: Activity[];
  isLoading: boolean;
  /** O tipo embaixo do título: só quando o filtro mostra todos os tipos. */
  mostrarTipo?: boolean;
  /** O dia de hoje em Brasília ("2026-11-19"), para "Hoje" e "Atrasada". */
  hoje: string;
  /** O `EstadoVazio` da tela (com ou sem filtro). */
  vazio: ReactNode;
  /** A linha que acabou de ser salva (`useResultadoNaLista`). */
  destaque?: string | null;
  onEdit: (activity: Activity) => void;
}

export function ActivitiesTable({ activities, isLoading, mostrarTipo, hoje, vazio, destaque, onEdit }: Props) {
  const toggleComplete = useToggleActivityComplete();
  const deleteActivity = useDeleteActivity();
  const [pendingDelete, setPendingDelete] = useState<Activity | null>(null);

  const handleToggle = async (activity: Activity) => {
    try {
      await toggleComplete.mutateAsync({
        id: activity.id,
        completed: !activity.completed_at,
        deal_id: activity.deal_id,
        contact_id: activity.contact_id,
      });
    } catch (error) {
      toast.error(
        error instanceof Error ? `Não foi possível atualizar: ${error.message}` : "Não foi possível atualizar.",
      );
    }
  };

  // Sem aviso de sucesso: a linha some da lista na hora.
  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteActivity.mutateAsync({
        id: pendingDelete.id,
        deal_id: pendingDelete.deal_id,
        contact_id: pendingDelete.contact_id,
      });
    } catch (error) {
      toast.error(
        error instanceof Error ? `Não foi possível excluir: ${error.message}` : "Não foi possível excluir.",
      );
    } finally {
      setPendingDelete(null);
    }
  };

  const caixa = (activity: Activity) => {
    const done = !!activity.completed_at;
    // O nome diz de qual tarefa é a caixa; o ::after aumenta a área de toque para 28 px
    // sem mudar o desenho de 20 px.
    return (
      <Checkbox
        className="relative h-5 w-5 rounded-[5px] after:absolute after:-inset-1 after:content-['']"
        checked={done}
        onCheckedChange={() => handleToggle(activity)}
        aria-label={done ? `Reabrir: ${activity.title}` : `Concluir: ${activity.title}`}
        data-testid="task-toggle"
      />
    );
  };

  // Concluída fica riscada; a Tabela já clareia o texto da linha apagada.
  const titulo = (activity: Activity) => (
    <span className="font-medium" style={activity.completed_at ? { textDecoration: "line-through" } : undefined}>
      {activity.title}
    </span>
  );

  const prazo = (activity: Activity) => {
    const dia = diaDoPrazo(activity.due_date);
    if (!dia) return <span style={MUDO}>Sem prazo</span>;
    const situacao = situacaoDoPrazo(activity, hoje);
    if (situacao === "hoje") return <span>Hoje</span>;
    if (situacao === "atrasada") {
      return (
        <span className="inline-flex flex-wrap items-center gap-x-2">
          <Estado tom="atencao" rotulo="Atrasada" />
          <span style={MUDO}>{dataCurta(dia, hoje)}</span>
        </span>
      );
    }
    return <span>{dataCurta(dia, hoje)}</span>;
  };

  // No celular, o lado é curto: só "Atrasada", e a data vai para o detalhe. Junto, as
  // duas cortavam o título.
  const prazoNoCelular = (activity: Activity) =>
    situacaoDoPrazo(activity, hoje) === "atrasada" ? <Estado tom="atencao" rotulo="Atrasada" tamanho="meta" /> : prazo(activity);

  const colunas: ColunaDaTabela<Activity>[] = [
    { id: "concluir", titulo: "Concluída", tituloOculto: true, interativa: true, celula: caixa },
    {
      id: "titulo",
      titulo: "Título",
      principal: true,
      celula: (a) => (
        <span className="flex min-w-0 flex-col">
          {titulo(a)}
          {mostrarTipo ? <span className="text-xs" style={MUDO}>{ACTIVITY_TYPE_LABEL[a.type]}</span> : null}
        </span>
      ),
    },
    {
      id: "vinculo",
      titulo: "Vínculo",
      interativa: true,
      celula: (a) => {
        const link = vinculo(a);
        if (!link) return <span style={MUDO}>Sem vínculo</span>;
        return (
          <Link to={link.to} className="truncate underline-offset-2 hover:underline" style={{ color: "var(--via-tinta)" }}>
            {link.text}
          </Link>
        );
      },
    },
    { id: "prazo", titulo: "Prazo", celula: prazo },
  ];

  return (
    <>
      <Tabela<Activity>
        data-via-mask
        rotulo="Tarefas"
        linhas={activities}
        chave={(a) => a.id}
        colunas={colunas}
        carregando={isLoading}
        vazio={vazio}
        aoAbrir={onEdit}
        apagada={(a) => !!a.completed_at}
        destaque={destaque}
        atributosDaLinha={() => ({ "data-testid": "task-row" })}
        acoes={(a) => (
          <MenuDaLinha rotulo={`Ações para ${a.title}`}>
            <DropdownMenuItem onSelect={() => onEdit(a)}>
              <Pencil className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Editar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPendingDelete(a)}>
              <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Excluir
            </DropdownMenuItem>
          </MenuDaLinha>
        )}
        celular={{
          inicio: caixa,
          titulo,
          // Vai dentro do botão do item: o vínculo entra como texto, sem link.
          detalhe: (a) => {
            const dia = diaDoPrazo(a.due_date);
            const atrasada = dia && situacaoDoPrazo(a, hoje) === "atrasada" ? dataCurta(dia, hoje) : null;
            const partes = [atrasada, mostrarTipo ? ACTIVITY_TYPE_LABEL[a.type] : null, vinculo(a)?.text ?? null].filter(Boolean);
            return partes.length ? partes.join(" · ") : null;
          },
          lado: prazoNoCelular,
        }}
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este registro?</AlertDialogTitle>
            <AlertDialogDescription>
              A ação é permanente. O vínculo com contato e negócio é desfeito, mas eles não são apagados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
