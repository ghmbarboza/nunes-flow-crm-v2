import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle } from "lucide-react";
import {
  BILLING_LABELS, BILLING_SUFIXO, KIND_LABELS, chaveDoNome, type ProductBilling, type ProductKind,
} from "@/lib/produtos";
import { useCreateProduct, useProdutoComMesmoNome, useUpdateProduct, type Product } from "@/hooks/useProducts";
import type { Salvo } from "@/hooks/useResultadoNaLista";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Quando presente, edita. */
  product?: Product | null;
  /** "Abrir o produto" no aviso de nome repetido: a página troca a janela para a edição dele. */
  onAbrirExistente?: (produto: Product) => void;
  /**
   * Quem abriu mostra o resultado (a lista destaca a linha, ou avisa se o filtro a esconde).
   * Com ele, a janela não dá aviso de sucesso; sem ele, avisa como sempre.
   */
  aoSalvar?: (salvo: Salvo) => void;
}

export function ProductFormDialog({ open, onOpenChange, product, onAbrirExistente, aoSalvar }: Props) {
  const isEdit = !!product;
  const createProduct = useCreateProduct();
  const updateProduct = useUpdateProduct();
  const mesmoNome = useProdutoComMesmoNome();
  // Outro produto com o mesmo nome: não grava e mostra quem é.
  const [existente, setExistente] = useState<Product | null>(null);
  // "Abrir o produto" troca a janela para a edição dele: o foco vai para o nome, onde a pessoa estava.
  const campoNome = useRef<HTMLInputElement>(null);
  const focarNome = useRef(false);
  const botaoSalvar = useRef<HTMLButtonElement>(null);

  // O aviso entra logo acima dos botões e os empurra para fora da parte visível da janela: rola
  // até o rodapé (o pai do botão de salvar), para a pessoa ver o aviso e os botões.
  useEffect(() => {
    if (existente) botaoSalvar.current?.parentElement?.scrollIntoView?.({ block: "nearest" });
  }, [existente]);

  const [form, setForm] = useState({
    name: "",
    description: "",
    price: "",
    is_active: true,
    track_stock: false,
    stock_quantity: "",
    stock_minimum_alert: "",
    kind: "product" as ProductKind,
    billing: "one_time" as ProductBilling,
    unit: "",
    duration_minutes: "",
    setup_fee: "",
  });

  useEffect(() => {
    if (!open) return;
    setExistente(null);
    setForm({
      kind: ((product?.kind as ProductKind | undefined) ?? "product"),
      billing: ((product?.billing as ProductBilling | undefined) ?? "one_time"),
      unit: product?.unit ?? "",
      duration_minutes: product?.duration_minutes !== null && product?.duration_minutes !== undefined ? String(product.duration_minutes) : "",
      setup_fee: product?.setup_fee ? String(product.setup_fee) : "",
      name: product?.name ?? "",
      description: product?.description ?? "",
      price: product ? String(product.price ?? "") : "",
      is_active: product?.is_active ?? true,
      track_stock: product?.track_stock ?? false,
      stock_quantity: product?.stock_quantity !== null && product?.stock_quantity !== undefined ? String(product.stock_quantity) : "",
      stock_minimum_alert: product?.stock_minimum_alert !== null && product?.stock_minimum_alert !== undefined ? String(product.stock_minimum_alert) : "",
    });
    if (focarNome.current) {
      focarNome.current = false;
      requestAnimationFrame(() => campoNome.current?.focus());
    }
  }, [open, product]);

  const isSaving = createProduct.isPending || updateProduct.isPending || mesmoNome.isPending;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!form.name.trim()) {
      toast.error("Informe o nome do item.");
      return;
    }

    const payload = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      price: form.price.trim() ? Number(form.price) : 0,
      is_active: form.is_active,
      kind: form.kind,
      billing: form.billing,
      unit: form.unit.trim() || null,
      duration_minutes: form.kind !== "product" && form.duration_minutes.trim() ? Math.max(0, Number(form.duration_minutes)) : null,
      setup_fee: form.setup_fee.trim() ? Math.max(0, Number(form.setup_fee)) : 0,
      track_stock: form.kind === "product" && form.track_stock,
      stock_quantity: form.track_stock && form.stock_quantity.trim() !== "" ? Math.max(0, Number(form.stock_quantity)) : null,
      stock_minimum_alert: form.track_stock && form.stock_minimum_alert.trim() !== "" ? Math.max(0, Number(form.stock_minimum_alert)) : null,
    };

    // Na edição, só confere quando o nome mudou: um duplicado antigo não trava a edição do outro.
    const conferir = !isEdit || chaveDoNome(payload.name) !== chaveDoNome(product?.name ?? "");
    if (conferir) {
      let achado: Product | null;
      try {
        achado = await mesmoNome.mutateAsync({ nome: payload.name, excluirId: product?.id });
      } catch {
        toast.error("Não deu para conferir se o produto já existe. Tente de novo.");
        return;
      }
      if (achado) {
        setExistente(achado);
        return;
      }
    }

    // Antes de gravar: a lista espera recarregar depois disto para decidir entre destacar e avisar.
    const desde = Date.now();
    try {
      if (isEdit && product) {
        await updateProduct.mutateAsync({ id: product.id, ...payload });
        if (aoSalvar) aoSalvar({ id: product.id, criado: false, desde });
        else toast.success("Item salvo.");
      } else {
        const criado = await createProduct.mutateAsync(payload);
        if (aoSalvar) aoSalvar({ id: criado.id, criado: true, desde });
        else toast.success("Item criado.");
      }
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Não foi possível salvar: ${error.message}`
          : "Não foi possível salvar o produto. Tente novamente.",
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto" data-testid="product-dialog">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            {/* "Item": a mesma janela serve para produto, serviço e assinatura, como na tela. */}
            <DialogTitle>{isEdit ? "Editar item" : "Novo item"}</DialogTitle>
            <DialogDescription>
              O preço vira o valor unitário sugerido ao adicionar o produto a um negócio.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="name">Nome</Label>
              <Input
                id="name"
                ref={campoNome}
                value={form.name}
                onChange={(e) => {
                  setExistente(null);
                  setForm({ ...form, name: e.target.value });
                }}
                aria-invalid={existente ? true : undefined}
                aria-describedby={existente ? "product-duplicate-alert" : undefined}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Descrição</Label>
              <Textarea
                id="description"
                rows={3}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Tipo</Label>
                <Select value={form.kind} onValueChange={(v) => setForm({ ...form, kind: v as ProductKind, ...(v === "subscription" && form.billing === "one_time" ? { billing: "monthly" as ProductBilling } : {}) })}>
                  <SelectTrigger aria-label="Tipo do item" data-testid="product-kind"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(KIND_LABELS) as ProductKind[]).map((k) => <SelectItem key={k} value={k}>{KIND_LABELS[k]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Cobrança</Label>
                <Select value={form.billing} onValueChange={(v) => setForm({ ...form, billing: v as ProductBilling })}>
                  <SelectTrigger aria-label="Forma de cobrança" data-testid="product-billing"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(BILLING_LABELS) as ProductBilling[]).map((b) => <SelectItem key={b} value={b}>{BILLING_LABELS[b]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="price">Preço (R$){BILLING_SUFIXO[form.billing] ? ` ${BILLING_SUFIXO[form.billing]}` : ""}</Label>
              <Input
                id="price"
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
              />
            </div>
            {/* Produto não tem duração: duas colunas, sem um terço vazio no fim da linha. */}
            <div
              className={`grid gap-4 ${form.kind === "product" ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}
              data-testid="product-unidade-taxa"
            >
              <div className="space-y-2">
                <Label htmlFor="unit">Unidade</Label>
                <Input id="unit" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder={form.kind === "product" ? "un, kg, caixa" : form.billing === "hourly" ? "hora" : "sessão, mês, pacote"} />
              </div>
              {form.kind !== "product" && (
                <div className="space-y-2">
                  <Label htmlFor="duration_minutes">Duração (min)</Label>
                  <Input id="duration_minutes" type="number" min="0" value={form.duration_minutes} onChange={(e) => setForm({ ...form, duration_minutes: e.target.value })} placeholder="60" />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="setup_fee">Taxa de adesão (R$)</Label>
                <Input id="setup_fee" type="number" min="0" step="0.01" value={form.setup_fee} onChange={(e) => setForm({ ...form, setup_fee: e.target.value })} placeholder="0" />
              </div>
            </div>
            {/* Controle de estoque (Parte 7 do Sprint 10B). Só faz sentido para produto físico. */}
            {form.kind === "product" && (
            <div className="space-y-3 rounded-lg border p-3" style={{ borderColor: "var(--via-border)" }}>
              <div className="flex items-center justify-between">
                <div>
                  <Label htmlFor="track_stock">Controlar estoque</Label>
                  <p className="text-xs" style={{ color: "var(--via-text-muted)" }}>
                    Negócio ganho baixa o estoque; reaberto ou perdido depois, devolve. Sem
                    controle, o produto é ilimitado.
                  </p>
                </div>
                <Switch
                  id="track_stock"
                  checked={form.track_stock}
                  onCheckedChange={(checked) => setForm({ ...form, track_stock: checked })}
                  data-testid="product-track-stock"
                />
              </div>
              {form.track_stock && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="stock_quantity">Quantidade em estoque</Label>
                    <Input
                      id="stock_quantity"
                      type="number"
                      min="0"
                      value={form.stock_quantity}
                      onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })}
                      data-testid="product-stock-quantity"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="stock_minimum_alert">Alertar abaixo de</Label>
                    <Input
                      id="stock_minimum_alert"
                      type="number"
                      min="0"
                      value={form.stock_minimum_alert}
                      onChange={(e) => setForm({ ...form, stock_minimum_alert: e.target.value })}
                    />
                  </div>
                </div>
              )}
            </div>
            )}

            <div className="flex items-center justify-between rounded-lg border p-3" style={{ borderColor: "var(--via-border)" }}>
              <div>
                <Label htmlFor="is_active">Item ativo</Label>
                <p className="text-xs" style={{ color: "var(--via-text-muted)" }}>
                  Só produtos ativos aparecem no seletor de negócios.
                </p>
              </div>
              <Switch
                id="is_active"
                checked={form.is_active}
                onCheckedChange={(checked) => setForm({ ...form, is_active: checked })}
              />
            </div>
          </div>

          {/* Perto do "Criar item": a janela rola, e o aviso no alto ficava fora da vista de quem clicou. */}
          {existente && (
            <div
              id="product-duplicate-alert"
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border p-3 text-sm"
              style={{ borderColor: "var(--via-border)", color: "var(--via-text-body)" }}
              data-testid="product-duplicate-alert"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-via-coral" strokeWidth={1.5} aria-hidden />
              <div className="space-y-2">
                <p>
                  Já existe um produto com este nome:{" "}
                  <span className="font-medium" style={{ color: "var(--via-text-primary)" }}>
                    {existente.name}
                  </span>
                  .
                </p>
                {onAbrirExistente && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      focarNome.current = true;
                      onAbrirExistente(existente);
                    }}
                    data-testid="product-duplicate-open"
                  >
                    Abrir o produto
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* `scroll-mb-6`: ao rolar até o rodapé, a margem de baixo da janela continua à vista. */}
          <DialogFooter className="scroll-mb-6">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button ref={botaoSalvar} type="submit" disabled={isSaving} data-testid="product-submit">
              {isSaving ? "Salvando…" : isEdit ? "Salvar" : "Criar item"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
