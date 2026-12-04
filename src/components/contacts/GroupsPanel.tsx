import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Filter, Plus, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Botao, BotaoIcone, Esqueleto, EstadoVazio } from "@/components/via";
import { contagemDeContatos } from "./contato";
import s from "./Paineis.module.css";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CONTACT_STATUS_LABEL, useContacts, type ContactStatus } from "@/hooks/useContacts";
import { useTags } from "@/hooks/useTags";
import {
  matchesCriteria, useContactGroups, useCreateGroup, useDeleteGroup,
  type ContactGroup, type GroupCriteria,
} from "@/hooks/useContactGroups";

const STATUSES = Object.keys(CONTACT_STATUS_LABEL) as ContactStatus[];
const ANY_STATUS = "__any__";

/** A janela do grupo novo. Quem a abre é o "Novo grupo" do cabeçalho da tela de contatos. */
function NewGroupDialog({ open, setOpen }: { open: boolean; setOpen: (aberto: boolean) => void }) {
  const { data: tags } = useTags();
  const createGroup = useCreateGroup();
  const [name, setName] = useState("");
  const [type, setType] = useState<"fixed" | "dynamic">("dynamic");
  const [status, setStatus] = useState<string>(ANY_STATUS);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [minScore, setMinScore] = useState("");
  const [inactiveDays, setInactiveDays] = useState("");

  const handleCreate = async () => {
    if (!name.trim()) {
      toast.error("Dê um nome ao grupo.");
      return;
    }

    const criteria: GroupCriteria = {};
    if (type === "dynamic") {
      if (status !== ANY_STATUS) criteria.status = [status as ContactStatus];
      if (tagIds.length > 0) criteria.tagIds = tagIds;
      if (minScore.trim()) criteria.minScore = Number(minScore);
      if (inactiveDays.trim()) criteria.inactiveDays = Number(inactiveDays);

      if (Object.keys(criteria).length === 0) {
        toast.error("Um grupo dinâmico precisa de ao menos um critério.");
        return;
      }
    }

    try {
      // Sem aviso de sucesso: o grupo novo aparece na lista assim que a janela fecha.
      await createGroup.mutateAsync({ name: name.trim(), type, criteria });
      setOpen(false);
      setName("");
      setTagIds([]);
      setMinScore("");
      setInactiveDays("");
      setStatus(ANY_STATUS);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar o grupo.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* No celular a janela rola por dentro: o "Criar grupo" fica alcançável. */}
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Novo grupo</DialogTitle>
          <DialogDescription>
            Grupo fixo tem membros escolhidos a dedo. Grupo dinâmico é uma regra: todo contato
            que atender aos critérios entra e sai sozinho.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="group-name">Nome</Label>
            <Input
              id="group-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Clientes ativos, Leads frios…"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="group-type">Tipo</Label>
            <Select value={type} onValueChange={(value) => setType(value as "fixed" | "dynamic")}>
              <SelectTrigger id="group-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="dynamic">Dinâmico (por critérios)</SelectItem>
                <SelectItem value="fixed">Fixo (seleção manual)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {type === "dynamic" && (
            <div className="space-y-4 rounded-md p-3" style={{ background: "var(--via-surface)" }}>
              <div className="space-y-2">
                <Label htmlFor="group-status">Status</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger id="group-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ANY_STATUS}>Qualquer status</SelectItem>
                    {STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>{CONTACT_STATUS_LABEL[s]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {(tags ?? []).length > 0 && (
                <div className="space-y-2">
                  <Label>Tags (o contato precisa ter todas)</Label>
                  <div className="flex flex-wrap gap-2">
                    {(tags ?? []).map((tag) => (
                      <label key={tag.id} className="flex cursor-pointer items-center gap-1.5">
                        <Checkbox
                          checked={tagIds.includes(tag.id)}
                          onCheckedChange={(checked) =>
                            setTagIds(
                              checked === true
                                ? [...tagIds, tag.id]
                                : tagIds.filter((id) => id !== tag.id),
                            )
                          }
                        />
                        <span className="text-sm">{tag.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="group-score">Pontuação mínima</Label>
                  <Input
                    id="group-score"
                    type="number"
                    min={0}
                    value={minScore}
                    onChange={(e) => setMinScore(e.target.value)}
                    placeholder="0"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="group-inactive">Sem interação há (dias)</Label>
                  <Input
                    id="group-inactive"
                    type="number"
                    min={0}
                    value={inactiveDays}
                    onChange={(e) => setInactiveDays(e.target.value)}
                    placeholder="30"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
          <Button onClick={handleCreate} disabled={createGroup.isPending}>
            {createGroup.isPending ? "Criando…" : "Criar grupo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function describeCriteria(criteria: GroupCriteria, tagNames: Map<string, string>): string {
  const parts: string[] = [];
  if (criteria.status?.length) {
    parts.push(`status ${criteria.status.map((s) => CONTACT_STATUS_LABEL[s]).join(" ou ")}`);
  }
  if (criteria.tagIds?.length) {
    parts.push(`tags ${criteria.tagIds.map((id) => tagNames.get(id) ?? "?").join(" + ")}`);
  }
  if (typeof criteria.minScore === "number") parts.push(`pontuação a partir de ${criteria.minScore}`);
  if (typeof criteria.inactiveDays === "number") parts.push(`sem interação há ${criteria.inactiveDays} dias`);
  return parts.length > 0 ? parts.join(" · ") : "sem critérios";
}

type Props = {
  /** A janela do grupo novo, aberta pelo botão do cabeçalho da tela. */
  novoAberto: boolean;
  aoMudarNovo: (aberto: boolean) => void;
};

export function GroupsPanel({ novoAberto, aoMudarNovo }: Props) {
  const { data: groups, isLoading } = useContactGroups();
  const { data: contacts } = useContacts();
  const { data: tags } = useTags();
  const deleteGroup = useDeleteGroup();
  const [pendingDelete, setPendingDelete] = useState<ContactGroup | null>(null);

  const tagNames = useMemo(
    () => new Map((tags ?? []).map((t) => [t.id, t.name])),
    [tags],
  );

  /** Grupo dinâmico não tem membros gravados: o tamanho é calculado agora, sobre os contatos. */
  const countFor = (group: ContactGroup) => {
    if (group.type !== "dynamic") return null;
    return (contacts ?? []).filter((c) => matchesCriteria(c, group.criteria)).length;
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    // Sem aviso de sucesso: o grupo sai da lista. Que os contatos ficam, a confirmação já disse.
    try {
      await deleteGroup.mutateAsync(pendingDelete.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível excluir o grupo.");
    } finally {
      setPendingDelete(null);
    }
  };

  const vazio = !isLoading && (groups ?? []).length === 0;

  return (
    <div className="grid max-w-3xl gap-4">
      <NewGroupDialog open={novoAberto} setOpen={aoMudarNovo} />

      {isLoading ? (
        <div className="grid gap-2" role="status">
          <span className="sr-only">Carregando os grupos</span>
          <Esqueleto forma="bloco" altura={64} raio="item" />
          <Esqueleto forma="bloco" altura={64} raio="item" />
        </div>
      ) : vazio ? (
        <EstadoVazio
          oQueFalta="Nenhum grupo ainda"
          porQueImporta="Grupos alimentam campanhas, a distribuição de conversas e os relatórios. Um grupo dinâmico se mantém sozinho conforme os contatos mudam."
          icone={<Users size={20} strokeWidth={1.5} />}
          acao={
            // Além do botão do cabeçalho: na tela vazia, a ação fica também onde o olho está.
            <Botao icone={<Plus size={18} strokeWidth={1.75} />} onClick={() => aoMudarNovo(true)}>
              Criar o primeiro grupo
            </Botao>
          }
        />
      ) : (
        <ul className={s.lista} aria-label="Grupos" data-testid="groups-lista">
          {(groups ?? []).map((group) => {
            const count = countFor(group);
            return (
              <li key={group.id} className={s.item} data-testid="group-row">
                <span className={s.icone} aria-hidden="true">
                  {group.type === "dynamic" ? (
                    <Filter size={18} strokeWidth={1.5} />
                  ) : (
                    <Users size={18} strokeWidth={1.5} />
                  )}
                </span>
                <span className={s.textos}>
                  <span className={s.nome}>{group.name}</span>
                  <span className={s.detalhe}>
                    {group.type === "dynamic"
                      ? describeCriteria(group.criteria, tagNames)
                      : "Seleção manual"}
                  </span>
                </span>
                {count !== null && <span className={s.contagem}>{contagemDeContatos(count)}</span>}
                <BotaoIcone
                  rotulo={`Excluir o grupo ${group.name}`}
                  variante="discreto"
                  icone={<Trash2 size={18} strokeWidth={1.5} />}
                  onClick={() => setPendingDelete(group)}
                />
              </li>
            );
          })}
        </ul>
      )}

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir o grupo "{pendingDelete?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              O grupo deixa de existir. Os contatos que fazem parte dele ficam como estão.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} data-testid="group-confirm-delete">Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
