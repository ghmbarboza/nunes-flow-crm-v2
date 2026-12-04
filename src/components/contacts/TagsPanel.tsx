import { useState } from "react";
import { toast } from "sonner";
import { Plus, Tag as TagIcon, Trash2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Botao, BotaoIcone, Campo, Cartao, Esqueleto, EstadoVazio } from "@/components/via";
import { VIA_STAGE_COLORS } from "@/lib/via-colors";
import { useCreateTag, useDeleteTag, useTags, useUpdateTag, type Tag } from "@/hooks/useTags";
import { cn } from "@/lib/utils";
import s from "./Paineis.module.css";

/** Seletor de cor restrito à paleta VIA, nunca um input[type=color] livre. */
export function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {VIA_STAGE_COLORS.map((option) => (
        <button
          key={option.value}
          type="button"
          title={option.label}
          aria-label={option.label}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-6 w-6 rounded-full ring-offset-2 ring-offset-background transition-shadow",
            value === option.value && "ring-2 ring-via-navy",
          )}
          style={{ background: option.value }}
        />
      ))}
    </div>
  );
}

/**
 * As tags da empresa: criar, dar cor, renomear e excluir. Abre pelo "Mais ações" de
 * Contatos. Sem aviso de sucesso: a tag nova entra na lista e a excluída sai dela.
 */
export function TagsPanel() {
  const { data: tags, isLoading } = useTags();
  const createTag = useCreateTag();
  const updateTag = useUpdateTag();
  const deleteTag = useDeleteTag();

  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(VIA_STAGE_COLORS[0].value);
  const [pendingDelete, setPendingDelete] = useState<Tag | null>(null);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      toast.error("Dê um nome para a tag.");
      return;
    }
    try {
      await createTag.mutateAsync({ name: name.trim(), color });
      setName("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar a tag.");
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteTag.mutateAsync(pendingDelete.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível excluir a tag.");
    } finally {
      setPendingDelete(null);
    }
  };

  return (
    <div className="grid max-w-2xl gap-5">
      <Cartao as="div" recheio="compacto">
        <form onSubmit={handleCreate} className="grid gap-3" data-testid="tag-form">
          <div className="flex flex-wrap items-end gap-2">
            <Campo
              id="tag-name"
              rotulo="Nova tag"
              className="min-w-0 flex-1 basis-56"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Cliente ativo, VIP, Retomar contato"
              autoComplete="off"
            />
            <Botao
              type="submit"
              icone={<Plus size={18} strokeWidth={1.75} />}
              carregando={createTag.isPending}
            >
              Criar tag
            </Botao>
          </div>
          <div className="grid gap-1.5">
            <span className="text-sm" style={{ color: "var(--via-tinta-2)" }}>
              Cor
            </span>
            <ColorPicker value={color} onChange={setColor} />
          </div>
        </form>
      </Cartao>

      {isLoading ? (
        <div className="grid gap-2" role="status">
          <span className="sr-only">Carregando as tags</span>
          <Esqueleto forma="bloco" altura={56} raio="item" />
          <Esqueleto forma="bloco" altura={56} raio="item" />
        </div>
      ) : (tags ?? []).length === 0 ? (
        <EstadoVazio
          oQueFalta="Nenhuma tag ainda"
          porQueImporta="Tags separam os contatos para campanhas, grupos dinâmicos e relatórios. Crie a primeira acima."
          icone={<TagIcon size={20} strokeWidth={1.5} />}
          acao={null}
          compacto
        />
      ) : (
        <ul className={s.lista} aria-label="Tags" data-testid="tags-lista">
          {(tags ?? []).map((tag) => (
            <li key={tag.id} className={s.item} data-testid="tag-row">
              <span className={s.ponto} style={{ background: tag.color }} aria-hidden="true" />
              <Campo
                id={`tag-${tag.id}`}
                rotulo={`Nome da tag ${tag.name}`}
                rotuloOculto
                className="min-w-0 flex-1 basis-40"
                defaultValue={tag.name}
                autoComplete="off"
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (!next || next === tag.name) {
                    e.target.value = tag.name;
                    return;
                  }
                  updateTag.mutate(
                    { id: tag.id, name: next },
                    {
                      onError: (error) => {
                        e.target.value = tag.name;
                        toast.error(error instanceof Error ? error.message : "Não foi possível renomear.");
                      },
                    },
                  );
                }}
              />
              <div className={s.cores}>
                <ColorPicker
                  value={tag.color}
                  onChange={(nextColor) =>
                    updateTag.mutate(
                      { id: tag.id, color: nextColor },
                      {
                        onError: (error) =>
                          toast.error(error instanceof Error ? error.message : "Não foi possível mudar a cor."),
                      },
                    )
                  }
                />
              </div>
              <BotaoIcone
                rotulo={`Excluir a tag ${tag.name}`}
                variante="discreto"
                icone={<Trash2 size={18} strokeWidth={1.5} />}
                onClick={() => setPendingDelete(tag)}
              />
            </li>
          ))}
        </ul>
      )}

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir a tag "{pendingDelete?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              A tag sai de todos os contatos que a usam. Os contatos ficam como estão. Grupos dinâmicos
              que filtram por ela deixam de encontrar contatos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} data-testid="tag-confirm-delete">Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
