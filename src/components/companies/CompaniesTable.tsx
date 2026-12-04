import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabela, type ColunaDaTabela } from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { useDeleteCompany, type Company } from "@/hooks/useCompanies";
import { useOrgMemberNames } from "@/hooks/useOrgMembers";

interface Props {
  companies: Company[];
  isLoading: boolean;
  /** O que aparece sem nenhuma linha. A página monta: o vazio filtrado tem o "Limpar filtros". */
  vazio: ReactNode;
  onSelect: (id: string) => void;
  onEdit: (company: Company) => void;
  /** A empresa que acabou de ser salva: a linha brilha e vem para a vista. */
  destaque?: string | null;
}

/** Célula sem dado: em branco na tela, dita ao leitor de tela. */
function SemDado() {
  return <span className="sr-only">Não informado</span>;
}

export function CompaniesTable({ companies, isLoading, vazio, onSelect, onEdit, destaque = null }: Props) {
  const deleteCompany = useDeleteCompany();
  const memberNames = useOrgMemberNames();
  const [pendingDelete, setPendingDelete] = useState<Company | null>(null);

  const responsavel = (c: Company) => (c.owner_id ? memberNames.get(c.owner_id) ?? null : null);

  // Sem aviso de sucesso: a linha some da lista, e isso já diz que deu certo.
  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteCompany.mutateAsync(pendingDelete.id);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível excluir: ${error.message}`
          : "Não foi possível excluir a empresa.",
      );
    } finally {
      setPendingDelete(null);
    }
  };

  const colunas: ColunaDaTabela<Company>[] = [
    {
      id: "nome",
      titulo: "Nome",
      principal: true,
      celula: (c) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{c.name}</span>
          {c.domain ? (
            <span className="truncate text-xs" style={{ color: "var(--via-tinta-3)" }}>
              {c.domain}
            </span>
          ) : null}
        </span>
      ),
    },
    { id: "setor", titulo: "Setor", celula: (c) => c.industry || <SemDado /> },
    { id: "tamanho", titulo: "Tamanho", celula: (c) => c.size || <SemDado /> },
    { id: "responsavel", titulo: "Responsável", celula: (c) => responsavel(c) ?? <SemDado /> },
  ];

  return (
    <>
      <Tabela<Company>
        rotulo="Empresas"
        linhas={companies}
        chave={(c) => c.id}
        colunas={colunas}
        carregando={isLoading}
        vazio={vazio}
        aoAbrir={(c) => onSelect(c.id)}
        destaque={destaque}
        acoes={(c) => (
          <MenuDaLinha rotulo={`Ações para ${c.name}`} testId="company-row-actions">
            <DropdownMenuItem onSelect={() => onEdit(c)}>
              <Pencil className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Editar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPendingDelete(c)}>
              <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Excluir
            </DropdownMenuItem>
          </MenuDaLinha>
        )}
        celular={{
          titulo: (c) => c.name,
          detalhe: (c) => [c.domain, c.industry].filter(Boolean).join(" · ") || null,
          lado: (c) => responsavel(c),
        }}
        atributosDaLinha={() => ({ "data-testid": "company-row" })}
        data-via-mask
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir a empresa "{pendingDelete?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Os contatos e negócios da empresa não são apagados. Eles só ficam sem empresa, e
              você pode ligá-los a outra depois.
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
