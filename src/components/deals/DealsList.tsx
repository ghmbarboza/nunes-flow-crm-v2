import { useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, TrendingUp } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Botao, Estado, EstadoVazio, Tabela, type ColunaDaTabela } from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { ESTADO_DO_NEGOCIO } from "@/components/deals/negocios";
import { useDeleteDeal, contactName, type Deal } from "@/hooks/useDeals";
import { useOrgMemberNames } from "@/hooks/useOrgMembers";
import { dataCurta, formatCurrency } from "@/lib/format";

interface Props {
  deals: Deal[];
  isLoading: boolean;
  /** Há filtro de responsável, etapa ou status: o vazio oferece limpar, não criar. */
  isFiltered: boolean;
  onSelect: (deal: Deal) => void;
  onEdit: (deal: Deal) => void;
  onCreate: () => void;
  onLimparFiltros: () => void;
  /** O negócio salvo agora há pouco: a linha brilha e vem para a vista. */
  destaque?: string | null;
}

function Etapa({ deal }: { deal: Deal }) {
  if (!deal.stage) return <span style={{ color: "var(--via-tinta-3)" }}>Sem etapa</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: deal.stage.color }} aria-hidden="true" />
      {deal.stage.name}
    </span>
  );
}

export function DealsList({
  deals, isLoading, isFiltered, onSelect, onEdit, onCreate, onLimparFiltros, destaque = null,
}: Props) {
  const deleteDeal = useDeleteDeal();
  const ownerNames = useOrgMemberNames();
  const [pendingDelete, setPendingDelete] = useState<Deal | null>(null);

  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      // Sem aviso de sucesso: a linha some da lista, e isso já diz que deu certo.
      await deleteDeal.mutateAsync(pendingDelete.id);
    } catch (error) {
      toast.error(
        error instanceof Error ? `Não foi possível excluir: ${error.message}` : "Não foi possível excluir o negócio.",
      );
    } finally {
      setPendingDelete(null);
    }
  };

  const colunas: ColunaDaTabela<Deal>[] = [
    {
      id: "titulo",
      titulo: "Negócio",
      principal: true,
      celula: (deal) => {
        const contato = contactName(deal.contact);
        return (
          <span className="grid min-w-0 leading-tight">
            <span className="truncate font-medium">{deal.title}</span>
            {contato ? (
              <span className="truncate text-xs" style={{ color: "var(--via-tinta-3)" }}>
                {contato}
              </span>
            ) : null}
          </span>
        );
      },
    },
    { id: "etapa", titulo: "Etapa", celula: (deal) => <Etapa deal={deal} /> },
    { id: "valor", titulo: "Valor", numero: true, celula: (deal) => formatCurrency(deal.value, deal.currency) },
    { id: "empresa", titulo: "Empresa", esconderAbaixoDe: 1440, celula: (deal) => deal.company?.name ?? "" },
    {
      id: "responsavel",
      titulo: "Responsável",
      esconderAbaixoDe: 1280,
      celula: (deal) => (deal.owner_id ? ownerNames.get(deal.owner_id) ?? "" : ""),
    },
    {
      id: "status",
      titulo: "Status",
      celula: (deal) => {
        const estado = ESTADO_DO_NEGOCIO[deal.status] ?? ESTADO_DO_NEGOCIO.open;
        return <Estado tom={estado.tom} rotulo={estado.rotulo} />;
      },
    },
    { id: "fechamento", titulo: "Fechamento", esconderAbaixoDe: 1440, celula: (deal) => (deal.close_date ? dataCurta(deal.close_date) : "") },
  ];

  return (
    <>
      <Tabela<Deal>
        rotulo="Negócios"
        linhas={deals}
        chave={(deal) => deal.id}
        colunas={colunas}
        carregando={isLoading}
        aoAbrir={onSelect}
        destaque={destaque}
        atributosDaLinha={(deal) => ({ "data-testid": "deal-row", "data-deal-id": deal.id })}
        data-via-mask
        testId="deals-lista"
        celular={{
          titulo: (deal) => deal.title,
          // No celular o status aparece só quando o negócio já fechou: "em aberto" é o comum.
          detalhe: (deal) =>
            [
              deal.status !== "open" ? ESTADO_DO_NEGOCIO[deal.status]?.rotulo : null,
              deal.stage?.name,
              contactName(deal.contact),
            ]
              .filter(Boolean)
              .join(" · "),
          lado: (deal) => formatCurrency(deal.value, deal.currency),
        }}
        acoes={(deal) => (
          <MenuDaLinha rotulo={`Ações para ${deal.title}`} testId="deal-row-actions">
            {/* Abre a janela, como o clique na linha: a lista e os filtros ficam atrás. */}
            <DropdownMenuItem onSelect={() => onSelect(deal)}>
              <TrendingUp className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Abrir
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onEdit(deal)}>
              <Pencil className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Editar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPendingDelete(deal)}>
              <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Excluir
            </DropdownMenuItem>
          </MenuDaLinha>
        )}
        vazio={
          <EstadoVazio
            oQueFalta="Nenhum negócio ainda"
            porQueImporta={
              isFiltered
                ? "Troque ou limpe os filtros para ver os outros negócios do funil."
                : "Cada negócio acompanha uma venda, da primeira conversa ao fechamento."
            }
            forma="tabela"
            acao={
              <Botao icone={<Plus size={18} strokeWidth={1.75} />} onClick={onCreate}>
                Criar o primeiro negócio
              </Botao>
            }
            filtrado={
              isFiltered
                ? {
                    texto: "Nenhum negócio com estes filtros",
                    aoLimpar: (
                      <Botao variante="contorno" tamanho="compacto" onClick={onLimparFiltros}>
                        Limpar filtros
                      </Botao>
                    ),
                  }
                : undefined
            }
          />
        }
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este negócio?</AlertDialogTitle>
            <AlertDialogDescription>
              O negócio sai da lista para sempre, junto com os produtos ligados a ele. As atividades
              e os e-mails dele continuam, só deixam de apontar para o negócio.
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
