import { useState } from "react";
import { toast } from "sonner";
import { Radio, TriangleAlert } from "lucide-react";
import { Aviso, CartaoTopo, Esqueleto, Estado, EstadoVazio, Tabela, type ColunaDaTabela } from "@/components/via";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { ChannelBadge, channelMeta } from "@/components/whatsapp/ChannelBadge";
import {
  useAgentConversations, useAgentLoad, useAgentLoadRealtime, useReassignConversation, type AgentLoadRow,
} from "@/hooks/useAgentLoad";
import { formatDateTime } from "@/lib/format";

const QUEUE = "__queue__";

const conversas = (n: number) => (n === 1 ? "1 conversa" : `${n} conversas`);
const naoLidas = (n: number) => (n === 1 ? "1 não lida" : `${n} não lidas`);

/** Detalhe de uma pessoa: as conversas abertas e para quem passar cada uma. */
function AgentDetailDialog({
  agentId, agentName, agents, onClose,
}: {
  agentId: string | null;
  agentName: string;
  agents: { agentId: string; agentName: string }[];
  onClose: () => void;
}) {
  const { data: conversations, isLoading } = useAgentConversations(agentId);
  const reassign = useReassignConversation();

  // Sem aviso de sucesso: a conversa sai da lista desta pessoa na hora (a lista é relida).
  const handleReassign = async (conversationId: string, target: string) => {
    try {
      await reassign.mutateAsync({
        conversationId,
        agentId: target === QUEUE ? null : target,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível passar a conversa.");
    }
  };

  return (
    <Dialog open={!!agentId} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Conversas de {agentName}</DialogTitle>
          <DialogDescription>
            Passe uma conversa para outra pessoa ou devolva à fila.
          </DialogDescription>
        </DialogHeader>

        <div className="via-scroll max-h-[60vh]">
          {isLoading ? (
            <Esqueleto forma="bloco" altura={128} />
          ) : (conversations ?? []).length === 0 ? (
            <p className="py-6 text-center text-sm" style={{ color: "var(--via-tinta-2)" }}>
              Nenhuma conversa aberta com esta pessoa.
            </p>
          ) : (
            <ul className="divide-y divide-[color:var(--via-linha)]" data-via-mask>
              {(conversations ?? []).map((c) => {
                const contact = c.contact as { first_name?: string; last_name?: string } | null;
                const name = [contact?.first_name, contact?.last_name]
                  .filter(Boolean).join(" ").trim() || c.phone_number;
                return (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <ChannelBadge channel={c.channel} />
                        <p className="truncate text-sm font-medium" style={{ color: "var(--via-tinta)" }}>
                          {name}
                        </p>
                        {c.unread_count > 0 && (
                          <span
                            className="inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-medium"
                            style={{ background: "var(--via-success)", color: "var(--via-white)" }}
                            aria-label={naoLidas(c.unread_count)}
                          >
                            {c.unread_count}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs" style={{ color: "var(--via-tinta-3)" }}>
                        {[c.last_message_preview, formatDateTime(c.last_message_at)].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <Select onValueChange={(v) => handleReassign(c.id, v)}>
                      <SelectTrigger className="w-44 shrink-0" aria-label={`Passar a conversa com ${name}`}>
                        <SelectValue placeholder="Passar para…" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={QUEUE}>Devolver à fila</SelectItem>
                        {agents
                          .filter((a) => a.agentId !== agentId)
                          .map((a) => (
                            <SelectItem key={a.agentId} value={a.agentId}>{a.agentName}</SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Configurações › Usuários › Atendimento agora: quantas conversas abertas cada
 * pessoa tem, por canal. Escolher uma pessoa abre as conversas dela, para passar
 * adiante ou devolver à fila. A lista é de pessoas: a telemetria não lê os cliques
 * nela (`data-via-mask`).
 *
 * Atualiza sozinho: useAgentLoadRealtime assina `conversations` e reconsulta a
 * agregação a cada mudança (Realtime não publica VIEW, só tabela).
 */
export function AgentLoadPanel() {
  const { data, isLoading, error } = useAgentLoad();
  useAgentLoadRealtime();
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null);

  const rows = data?.rows ?? [];
  const channels = data?.channels ?? [];

  const lotado = (row: AgentLoadRow) =>
    row.atCapacity.length > 0 ? (
      <span title={`Lotado em: ${row.atCapacity.map((c) => channelMeta(c).label).join(", ")}`}>
        <Estado tom="atencao" rotulo="Lotado" icone={<TriangleAlert size={16} strokeWidth={2} />} tamanho="meta" />
      </span>
    ) : null;

  const colunas: ColunaDaTabela<AgentLoadRow>[] = [
    {
      id: "pessoa",
      titulo: "Pessoa",
      principal: true,
      celula: (row) => (
        <span className="flex items-center gap-2">
          <span>{row.agentName}</span>
          {lotado(row)}
        </span>
      ),
    },
    ...channels.map<ColunaDaTabela<AgentLoadRow>>((ch) => ({
      id: `canal-${ch}`,
      titulo: channelMeta(ch).label,
      numero: true,
      celula: (row) => row.byChannel[ch] ?? 0,
    })),
    { id: "total", titulo: "Total", numero: true, celula: (row) => row.total },
    { id: "nao-lidas", titulo: "Não lidas", numero: true, celula: (row) => row.unread },
  ];

  return (
    <section className="grid gap-4" aria-labelledby="usuarios-atendimento-titulo" data-testid="usuarios-atendimento">
      <CartaoTopo
        nivel={2}
        id="usuarios-atendimento-titulo"
        titulo="Atendimento agora"
        apoio="Conversas abertas de cada pessoa. Escolha uma pessoa para ver as conversas e passar adiante."
        acao={<Estado tom="sucesso" rotulo="Ao vivo" icone={<Radio size={16} strokeWidth={2} />} tamanho="meta" />}
      />

      {error ? (
        <Aviso tom="erro" titulo="Não foi possível carregar o atendimento">
          {error instanceof Error ? error.message : "Tente de novo em instantes."}
        </Aviso>
      ) : (
        <Tabela<AgentLoadRow>
          rotulo="Atendimento agora"
          linhas={rows}
          chave={(row) => row.agentId}
          colunas={colunas}
          carregando={isLoading}
          aoAbrir={(row) => setSelected({ id: row.agentId, name: row.agentName })}
          celular={{
            titulo: (row) => row.agentName,
            detalhe: (row) =>
              [
                ...channels.filter((ch) => row.byChannel[ch]).map((ch) => `${channelMeta(ch).label} ${row.byChannel[ch]}`),
                row.unread > 0 ? naoLidas(row.unread) : null,
              ].filter(Boolean).join(" · ") || "Sem conversas abertas",
            lado: (row) => (
              <span className="flex flex-col items-end gap-0.5">
                <span>{conversas(row.total)}</span>
                {lotado(row)}
              </span>
            ),
          }}
          atributosDaLinha={() => ({ "data-testid": "atendimento-linha" })}
          data-via-mask
          vazio={
            <EstadoVazio
              forma="tabela"
              oQueFalta="Ninguém ativo na equipe"
              porQueImporta="Quando houver pessoas ativas, as conversas de cada uma aparecem aqui."
              acao={null}
              nivelTitulo={3}
            />
          }
        />
      )}

      <AgentDetailDialog
        agentId={selected?.id ?? null}
        agentName={selected?.name ?? ""}
        agents={rows.map((r) => ({ agentId: r.agentId, agentName: r.agentName }))}
        onClose={() => setSelected(null)}
      />
    </section>
  );
}
