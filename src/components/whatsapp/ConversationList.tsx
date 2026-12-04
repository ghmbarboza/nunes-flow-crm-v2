import { useMemo, useState } from "react";
import { ListFilter, MessageCircle } from "lucide-react";
import { Botao, EstadoVazio, type Classes } from "@/components/via";
import { BuscaDaLista } from "@/components/listas/BuscaDaLista";
import { FILTRO, ICONE_DO_FILTRO } from "@/components/listas/filtros";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { WhatsAppStatusBadge } from "@/components/whatsapp/WhatsAppStatusBadge";
import { ChannelBadge, channelMeta } from "@/components/whatsapp/ChannelBadge";
import { SlaBadge } from "@/components/whatsapp/SlaBadge";
import { conversationName, type Conversation } from "@/hooks/useConversations";
import { rotuloDaConta, type ContaDeCanal } from "@/hooks/useChannelAccounts";
import { useSlaConfig } from "@/hooks/useSla";
import { quandoNaLista } from "@/lib/format";
import { diaDeBrasilia } from "@/lib/painel";
import { avatarAindaValido } from "@/lib/avatar";
import { alvoDaConversa } from "@/lib/assistente/roteiro";
import estilos from "./Conversas.module.css";

const s = estilos as Classes<"item">;

const TODOS = "__all__";
/** Conversas anteriores às contas de canal (sem número gravado). */
const SEM_NUMERO = "__none__";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? "" : "";
  return (first + last).toUpperCase();
}

interface Opcao {
  valor: string;
  label: string;
}

interface Props {
  conversations: Conversation[];
  /** Contas de canal da org: com mais de uma, o filtro é por número. */
  contas?: ContaDeCanal[];
  isLoading: boolean;
  selectedId: string | null;
  onSelect: (conversation: Conversation) => void;
  /** Modo foco ligado: a lista vazia diz que faltam as suas, não as da equipe. */
  modoFoco?: boolean;
}

export function ConversationList({ conversations, contas = [], isLoading, selectedId, onSelect, modoFoco = false }: Props) {
  const [search, setSearch] = useState("");
  const [filtro, setFiltro] = useState<string>(TODOS);
  const { data: slaConfig } = useSlaConfig();

  /**
   * O filtro: com mais de uma conta, por NÚMERO (é o que separa "comercial" de "suporte"
   * quando os dois são WhatsApp); senão, por canal. Só aparece com mais de uma opção.
   */
  const porConta = contas.length > 1;
  const opcoes = useMemo<Opcao[]>(() => {
    if (porConta) {
      const usadas = new Set(conversations.map((c) => c.channel_account_id));
      const lista: Opcao[] = contas
        .filter((conta) => usadas.has(conta.id))
        .map((conta) => ({ valor: conta.id, label: rotuloDaConta(conta) }));
      if (usadas.has(null)) lista.push({ valor: SEM_NUMERO, label: "Sem número" });
      return lista;
    }
    const canais = new Set<string>();
    conversations.forEach((c) => canais.add(c.channel ?? "whatsapp"));
    return [...canais].map((ch) => ({ valor: ch, label: channelMeta(ch).label }));
  }, [conversations, contas, porConta]);

  // A escolha que sumiu da lista (o Modo foco tirou as conversas daquele número) volta a "todos".
  const filtroValido = filtro === TODOS || opcoes.some((o) => o.valor === filtro) ? filtro : TODOS;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filtroValido !== TODOS) {
        if (porConta) {
          const alvo = filtroValido === SEM_NUMERO ? null : filtroValido;
          if (c.channel_account_id !== alvo) return false;
        } else if ((c.channel ?? "whatsapp") !== filtroValido) {
          return false;
        }
      }
      if (!term) return true;
      const haystack = [conversationName(c), c.phone_number, c.last_message_preview]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [conversations, search, filtroValido, porConta]);

  const limparFiltros = () => {
    setSearch("");
    setFiltro(TODOS);
  };

  const hoje = diaDeBrasilia(new Date());
  const icone = <MessageCircle size={20} strokeWidth={1.5} aria-hidden="true" />;

  const vazio =
    conversations.length === 0 && modoFoco ? (
      <EstadoVazio
        compacto
        nivelTitulo={3}
        icone={icone}
        oQueFalta="Nenhuma conversa sua"
        porQueImporta="O Modo foco mostra só as conversas atribuídas a você. Desligue para ver as da equipe."
        acao={null}
      />
    ) : conversations.length === 0 ? (
      <EstadoVazio
        compacto
        nivelTitulo={3}
        icone={icone}
        oQueFalta="Nenhuma conversa ainda"
        porQueImporta="As conversas aparecem aqui quando alguém manda mensagem para um dos seus números."
        acao={null}
      />
    ) : (
      <EstadoVazio
        compacto
        nivelTitulo={3}
        oQueFalta="Nenhuma conversa encontrada"
        porQueImporta="Limpe os filtros para ver todas as conversas."
        acao={null}
        filtrado={{
          texto: search.trim() ? "Nenhuma conversa com esta busca" : "Nenhuma conversa com este filtro",
          aoLimpar: (
            <Botao variante="contorno" tamanho="compacto" onClick={limparFiltros}>
              Limpar filtros
            </Botao>
          ),
        }}
      />
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* No computador a busca do kit tem 22rem, mais que a coluna: aqui ela ocupa a coluna. */}
      <div
        className="shrink-0 space-y-2 border-b p-3 [&>div:first-child]:w-full"
        style={{ borderColor: "var(--via-linha)" }}
      >
        <BuscaDaLista
          id="conversas-busca"
          rotulo="Buscar conversas"
          placeholder="Nome, telefone ou mensagem"
          valor={search}
          aoMudar={setSearch}
          testId="conversas-busca"
        />

        {opcoes.length > 1 && (
          <Select value={filtroValido} onValueChange={setFiltro}>
            {/* aria-label porque o combobox do Radix não tira nome do valor (axe: button-name). */}
            <SelectTrigger
              // Na largura toda da coluna, o valor fica à esquerda, junto do ícone (não no meio).
              className={`${FILTRO} sm:w-full [&>span]:flex-1 [&>span]:text-left`}
              aria-label={porConta ? "Filtrar por número" : "Filtrar por canal"}
              data-testid="conversas-filtro"
            >
              <ListFilter className={ICONE_DO_FILTRO} strokeWidth={1.75} aria-hidden="true" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODOS}>{porConta ? "Todos os números" : "Todos os canais"}</SelectItem>
              {opcoes.map((opcao) => (
                <SelectItem key={opcao.valor} value={opcao.valor}>{opcao.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="via-scroll min-h-0 flex-1">
        {isLoading ? (
          <div className="space-y-2 p-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-3" data-testid="conversas-vazio">{vazio}</div>
        ) : (
          <ul data-via-mask>
            {filtered.map((conversation) => {
              const name = conversationName(conversation);
              const active = conversation.id === selectedId;
              return (
                <li key={conversation.id}>
                  <button
                    type="button"
                    // Alvo do cursor da assistente: ele abre a conversa do caso.
                    data-assistente-alvo={alvoDaConversa(conversation.id)}
                    aria-current={active ? "true" : undefined}
                    onClick={() => onSelect(conversation)}
                    className={s.item}
                  >
                    <span className="relative shrink-0">
                      {/* A foto vem do perfil do WhatsApp e pode faltar (contato
                          sem foto, ou URL do CDN já vencida). As iniciais são o
                          estado normal do avatar, não um fallback de erro: por
                          isso ficam por baixo, e a imagem só cobre quando carrega. */}
                      <span
                        className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-full text-xs font-medium"
                        style={{ background: "var(--via-navy)", color: "var(--via-white)" }}
                      >
                        {initials(name)}
                        {avatarAindaValido(conversation.contact?.avatar_url) && (
                          <img
                            src={conversation.contact!.avatar_url!}
                            alt=""
                            aria-hidden
                            loading="lazy"
                            className="absolute inset-0 h-full w-full object-cover"
                            onError={(e) => {
                              // URL vencida: some com a imagem e deixa as iniciais.
                              e.currentTarget.style.display = "none";
                            }}
                          />
                        )}
                      </span>
                    </span>
                    {/* Só span dentro do botão: div e p ali não são HTML válido. */}
                    <span className="block min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-medium" style={{ color: "var(--via-tinta)" }}>
                          {name}
                        </span>
                        {conversation.last_message_at && (
                          <time
                            className="shrink-0 text-xs tabular-nums"
                            style={{ color: "var(--via-tinta-3)" }}
                            dateTime={conversation.last_message_at}
                          >
                            {quandoNaLista(conversation.last_message_at, hoje)}
                          </time>
                        )}
                      </span>
                      <span className="block truncate text-sm" style={{ color: "var(--via-tinta-2)" }}>
                        {conversation.last_message_preview ?? "Sem mensagens"}
                      </span>
                      {/* O canal fica na linha do status: no canto do avatar ele cobria as iniciais. */}
                      <span className="mt-1 flex min-w-0 items-center gap-2">
                        <ChannelBadge channel={conversation.channel} className="shrink-0" />
                        <WhatsAppStatusBadge status={conversation.status} />
                        <SlaBadge conversation={conversation} config={slaConfig} />
                        {conversation.unread_count > 0 && (
                          <span
                            className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-medium"
                            style={{ background: "var(--via-success)", color: "var(--via-white)" }}
                          >
                            {conversation.unread_count}
                            <span className="sr-only">
                              {conversation.unread_count === 1 ? " não lida" : " não lidas"}
                            </span>
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
