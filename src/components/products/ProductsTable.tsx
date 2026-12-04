import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Pencil, Trash2, TriangleAlert } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Estado, Tabela, type ColunaDaTabela } from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { useDeleteProduct, useProductMetrics, type Product } from "@/hooks/useProducts";
import { formatCurrency } from "@/lib/format";
import { BILLING_SUFIXO, KIND_LABELS, type ProductBilling, type ProductKind } from "@/lib/produtos";

const tipo = (p: Product) => KIND_LABELS[(p.kind as ProductKind) ?? "product"];
const preco = (p: Product) =>
  `${formatCurrency(p.price, p.currency)}${BILLING_SUFIXO[(p.billing as ProductBilling) ?? "one_time"]}`;

/** Produto com estoque controlado e abaixo do mínimo. */
function estoqueBaixo(p: Product): boolean {
  return (
    (p.kind ?? "product") === "product" &&
    !!p.track_stock &&
    p.stock_quantity !== null &&
    p.stock_minimum_alert !== null &&
    p.stock_quantity < p.stock_minimum_alert
  );
}

const ICONE_DE_ALERTA = <TriangleAlert className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />;

/** Célula de estoque: ilimitado, a quantidade, ou o alerta quando fica abaixo do mínimo. */
function Estoque({ product }: { product: Product }) {
  // Serviço e assinatura não têm estoque.
  if ((product.kind ?? "product") !== "product") {
    return <span className="sr-only" data-testid="product-stock">Não se aplica</span>;
  }
  if (!product.track_stock || product.stock_quantity === null) {
    return (
      <span data-testid="product-stock" style={{ color: "var(--via-tinta-3)" }}>
        Ilimitado
      </span>
    );
  }
  if (!estoqueBaixo(product)) return <span data-testid="product-stock">{product.stock_quantity}</span>;
  // Flex de bloco, não inline-flex: a linha de base do inline-flex seria o pé do ícone,
  // e o número subia uns 3 px em relação às outras colunas.
  return (
    <span
      className="flex items-center justify-end gap-1 font-semibold"
      style={{ color: "var(--via-coral)" }}
      title={`Abaixo do mínimo (${product.stock_minimum_alert})`}
      data-testid="product-stock"
      data-baixo=""
    >
      {ICONE_DE_ALERTA}
      {product.stock_quantity}
      <span className="sr-only">, abaixo do mínimo de {product.stock_minimum_alert}</span>
    </span>
  );
}

interface Props {
  products: Product[];
  isLoading: boolean;
  /** O que aparece sem nenhuma linha. A página monta: o vazio filtrado tem o "Limpar filtros". */
  vazio: ReactNode;
  onEdit: (product: Product) => void;
  /** O item que acabou de ser salvo: a linha brilha e vem para a vista. */
  destaque?: string | null;
}

export function ProductsTable({ products, isLoading, vazio, onEdit, destaque = null }: Props) {
  const deleteProduct = useDeleteProduct();
  const { data: metrics } = useProductMetrics();
  const [pendingDelete, setPendingDelete] = useState<Product | null>(null);

  // Sem aviso de sucesso: a linha some da lista, e isso já diz que deu certo.
  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteProduct.mutateAsync(pendingDelete.id);
    } catch (error) {
      toast.error(
        error instanceof Error ? `Não foi possível excluir: ${error.message}` : "Não foi possível excluir o produto.",
      );
    } finally {
      setPendingDelete(null);
    }
  };

  const status = (p: Product) =>
    p.is_active ? <Estado tom="sucesso" rotulo="Ativo" /> : <Estado tom="neutro" rotulo="Inativo" />;
  // Na célula, o Estado vai num flex de bloco: solto na linha de texto, ele se alinha pela
  // base do ícone (o pé do svg) e fica uns 3 px acima do texto das outras colunas.
  const statusNaCelula = (p: Product) => (
    <span className="flex items-center" data-testid="product-status">
      {status(p)}
    </span>
  );

  // No celular o estoque baixo vem no detalhe: a coluna de estoque não aparece lá.
  const detalheNoCelular = (p: Product) => (
    <>
      {tipo(p)} · {preco(p)}
      {estoqueBaixo(p) ? (
        <span data-testid="product-stock-celular">
          {" · "}
          <span className="inline-flex items-center gap-1 align-middle" style={{ color: "var(--via-tinta)" }}>
            <span style={{ color: "var(--via-coral)" }}>{ICONE_DE_ALERTA}</span>
            Estoque baixo: {p.stock_quantity}
          </span>
        </span>
      ) : null}
    </>
  );

  const colunas: ColunaDaTabela<Product>[] = [
    {
      id: "nome",
      titulo: "Nome",
      principal: true,
      celula: (p) => (
        <span className="flex min-w-0 max-w-md flex-col">
          <span className="truncate font-medium">{p.name}</span>
          {p.description ? (
            <span className="truncate text-xs" style={{ color: "var(--via-tinta-3)" }}>
              {p.description}
            </span>
          ) : null}
        </span>
      ),
    },
    // O tipo está na janela do item: num notebook, ele sai antes das contas de negócio.
    {
      id: "tipo",
      titulo: "Tipo",
      esconderAbaixoDe: 1280,
      celula: (p) => <span data-testid="product-kind-cell">{tipo(p)}</span>,
    },
    { id: "preco", titulo: "Preço", numero: true, celula: preco },
    { id: "estoque", titulo: "Estoque", numero: true, celula: (p) => <Estoque product={p} /> },
    {
      id: "negociacao",
      titulo: "Em negociação",
      numero: true,
      celula: (p) => metrics?.get(p.id)?.deals_in_progress ?? 0,
    },
    {
      id: "vendidos",
      titulo: "Vendidos",
      numero: true,
      celula: (p) => metrics?.get(p.id)?.deals_won ?? 0,
    },
    { id: "status", titulo: "Status", celula: statusNaCelula },
  ];

  return (
    <>
      <Tabela<Product>
        rotulo="Produtos e serviços"
        linhas={products}
        chave={(p) => p.id}
        colunas={colunas}
        carregando={isLoading}
        vazio={vazio}
        aoAbrir={onEdit}
        destaque={destaque}
        acoes={(p) => (
          <MenuDaLinha rotulo={`Ações para ${p.name}`} testId="product-row-actions">
            <DropdownMenuItem onSelect={() => onEdit(p)}>
              <Pencil className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Editar
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPendingDelete(p)}>
              <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Excluir
            </DropdownMenuItem>
          </MenuDaLinha>
        )}
        celular={{
          titulo: (p) => p.name,
          detalhe: detalheNoCelular,
          lado: status,
        }}
        atributosDaLinha={() => ({ "data-testid": "product-row" })}
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este item?</AlertDialogTitle>
            <AlertDialogDescription>
              O item sai do catálogo de vez. Se ele já está em algum negócio, não dá para excluir.
              Nesse caso, desative o item: ele sai do seletor e o histórico fica.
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
