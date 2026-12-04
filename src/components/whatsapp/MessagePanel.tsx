import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  ArrowRightLeft, Bot, CalendarClock, CheckCheck, Flag, LayoutTemplate, Link2, MessageCircle, Send, StickyNote,
  UserCheck, X,
} from "lucide-react";
import { Botao, BotaoIcone, CONSULTA_DO_CELULAR, useMidia, type Classes } from "@/components/via";
import { MaisAcoes } from "@/components/listas/MaisAcoes";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { WhatsAppStatusBadge } from "@/components/whatsapp/WhatsAppStatusBadge";
import { ChannelBadge } from "@/components/whatsapp/ChannelBadge";
import { LinkContactDialog } from "@/components/whatsapp/LinkContactDialog";
import { ReportAIResponseDialog } from "@/components/whatsapp/ReportAIResponseDialog";
import { TransferDialog } from "@/components/whatsapp/TransferDialog";
import { SendTemplateDialog } from "@/components/whatsapp/SendTemplateDialog";
import { QuickReplyPicker, type QuickReplyPickerHandle } from "@/components/whatsapp/QuickReplyPicker";
import { AudioMessage } from "@/components/whatsapp/AudioMessage";
import { MediaMessage } from "@/components/whatsapp/MediaMessage";
import { ScheduleMessageDialog } from "@/components/contacts/ScheduleMessageDialog";
import { aplicarVariaveis, type QuickReply } from "@/hooks/useQuickReplies";
import {
  conversationName, useMarkRead, useMessages, useSendMessage,
  useUpdateConversation, type Conversation, type Message,
} from "@/hooks/useConversations";
import type { WhatsAppProvider } from "@/hooks/useWhatsAppConfig";
import { useAuth } from "@/hooks/useAuth";
import { formatDateTime, quandoComHora } from "@/lib/format";
import { conversaUsaTemplate, janelaFechada } from "@/lib/templateWhatsapp";
import {
  useCancelScheduledMessage, useScheduledMessages,
} from "@/hooks/useScheduledMessages";
import { alvoDaMensagem } from "@/lib/assistente/roteiro";
import type { DestinoDoRascunho } from "@/lib/assistente/rascunho";
import estilos from "./Conversas.module.css";

const s = estilos as Classes<"link">;

/**
 * Um botão da barra do campo de escrever. No celular só o ícone (a dica diz o nome):
 * com o texto, os três não cabem numa linha de 390 px e o campo perderia altura.
 */
function AcaoDoCampo({
  celular,
  rotulo,
  icone,
  pressionado,
  onClick,
  testId,
}: {
  celular: boolean;
  rotulo: string;
  icone: ReactNode;
  /** Só no botão que liga e desliga (a nota interna). */
  pressionado?: boolean;
  onClick: () => void;
  testId?: string;
}) {
  const variante = pressionado ? "suave" : "contorno";
  if (celular) {
    return (
      <BotaoIcone
        rotulo={rotulo}
        variante={variante}
        pressionado={pressionado}
        icone={icone}
        onClick={onClick}
        data-testid={testId}
      />
    );
  }
  return (
    <Botao variante={variante} icone={icone} aria-pressed={pressionado} onClick={onClick} data-testid={testId}>
      {rotulo}
    </Botao>
  );
}

function MessageBubble({
  message,
  onReport,
}: {
  message: Message;
  /** Ausente quando o usuário não pode reportar (não é admin nem gestor). */
  onReport?: (messageId: string) => void;
}) {
  const outbound = message.direction === "outbound";
  const audio = message.type === "audio";
  // Imagem, vídeo e documento chegam pelo mesmo caminho do áudio: caminho no
  // bucket privado, URL assinada na hora de exibir.
  const midia = ["image", "video", "document"].includes(message.type)
    ? (message.type as "image" | "video" | "document")
    : null;

  if (message.is_internal_note) {
    return (
      <div className="flex justify-center">
        <div
          className="max-w-[80%] rounded-lg px-3 py-2 text-sm"
          style={{ background: "var(--via-surface)", color: "var(--via-text-body)" }}
        >
          <p className="mb-0.5 flex items-center gap-1 text-xs font-medium" style={{ color: "var(--via-text-muted)" }}>
            <StickyNote className="h-3 w-3" strokeWidth={1.5} />
            Nota interna
          </p>
          {message.content}
        </div>
      </div>
    );
  }

  // Mensagem que saiu de um agendamento leva um rótulo acima da bolha: sem ele
  // ela fica idêntica a algo digitado agora, e o histórico não conta que o
  // envio foi programado.
  // Mesmo formato da nota interna, porque cumpre o mesmo papel: não é a troca
  // de mensagens em si, é um registro do que a plataforma fez. Sem isso a
  // mensagem programada fica idêntica a algo digitado na hora.
  if (message.scheduled_message_id) {
    return (
      <div className="flex justify-center">
        <div
          className="max-w-[80%] rounded-lg px-3 py-2 text-sm"
          style={{ background: "var(--via-surface)", color: "var(--via-text-body)" }}
          data-testid="msg-agendada-enviada"
        >
          <p className="mb-0.5 flex flex-wrap items-center gap-1 text-xs font-medium" style={{ color: "var(--via-text-muted)" }}>
            <CalendarClock className="h-3 w-3" strokeWidth={1.5} />
            Mensagem agendada · {formatDateTime(message.sent_at)}
          </p>
          <p className="whitespace-pre-wrap">{message.content}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`group flex items-center gap-1.5 ${outbound ? "justify-end" : "justify-start"}`}>
      {/* Reportar fica antes da bolha em mensagem outbound, para não empurrar o
          texto. Aparece no hover: presente o tempo todo viraria ruído visual. */}
      {message.is_from_ai && onReport && (
        <button
          type="button"
          data-testid="report-ai-message"
          onClick={() => onReport(message.id)}
          title="Reportar esta resposta"
          aria-label="Reportar esta resposta da IA"
          className="shrink-0 rounded-md p-1 opacity-0 transition-opacity hover:bg-[var(--via-ciano-nevoa)] focus:opacity-100 focus-visible:outline-none focus-visible:[box-shadow:var(--via-anel)] group-hover:opacity-100"
          style={{ color: "var(--via-text-muted)" }}
        >
          <Flag className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>
      )}
      <div
        className="max-w-[75%] space-y-1 rounded-2xl px-3 py-2"
        // A bolha é um alvo do cursor da assistente (a resposta errada marcada com "Foi isto?").
        data-assistente-alvo={alvoDaMensagem(message.id)}
        style={
          outbound
            ? { background: "var(--via-navy)", color: "var(--via-white)" }
            : { background: "var(--via-surface)", color: "var(--via-text-primary)" }
        }
      >
        {message.is_from_ai && (
          <p
            className="flex items-center gap-1 text-xs font-medium"
            style={{ color: outbound ? "rgba(255,255,255,0.75)" : "var(--via-text-muted)" }}
          >
            <Bot className="h-3 w-3" strokeWidth={1.5} />
            IA
          </p>
        )}
        {midia && (message.media_url
          ? <MediaMessage path={message.media_url} tipo={midia} escuro={outbound} />
          : (
            // Download falho no webhook: a mensagem fica, o arquivo não veio.
            // Melhor dizer isso do que sumir com o registro do que o cliente enviou.
            <p
              className="text-xs"
              style={{ color: outbound ? "rgba(255,255,255,0.75)" : "var(--via-text-muted)" }}
            >
              Arquivo não pôde ser baixado do WhatsApp
            </p>
          ))}
        {audio && (message.media_url
          ? <AudioMessage path={message.media_url} escuro={outbound} />
          : (
            // Áudio sem arquivo: acontece na conversa de demonstração quando não
            // há chave do ElevenLabs para gerar o exemplo, e em falha de download
            // do provedor. A transcrição abaixo é o que a IA de fato leu.
            <p
              className="text-xs"
              style={{ color: outbound ? "rgba(255,255,255,0.75)" : "var(--via-text-muted)" }}
            >
              Áudio indisponível
            </p>
          ))}
        {message.content && (
          <div>
            {/* Em áudio, o texto é a transcrição (recebido) ou o roteiro falado
                (enviado pela IA): rotulado para não passar por mensagem escrita. */}
            {audio && (
              <p
                className="text-[10px] font-medium uppercase tracking-wide"
                style={{ color: outbound ? "rgba(255,255,255,0.7)" : "var(--via-text-muted)" }}
              >
                Transcrição
              </p>
            )}
            <p
              className="whitespace-pre-wrap text-sm"
              style={audio ? { opacity: 0.8, fontSize: "0.8125rem" } : undefined}
            >
              {message.content}
            </p>
          </div>
        )}
        {audio && !message.content && (
          <p
            className="text-xs italic"
            style={{ color: outbound ? "rgba(255,255,255,0.75)" : "var(--via-text-muted)" }}
          >
            Sem transcrição
          </p>
        )}
        <p
          className="flex items-center justify-end gap-1 text-[10px]"
          style={{ color: outbound ? "rgba(255,255,255,0.7)" : "var(--via-text-muted)" }}
        >
          {quandoComHora(message.sent_at)}
          {outbound && message.status === "read" && <CheckCheck className="h-3 w-3" strokeWidth={1.5} />}
        </p>
      </div>
    </div>
  );
}

/**
 * Rola só o histórico até a última mensagem. O scrollIntoView rolaria também quem está
 * em volta: na aba Conversa do negócio, a janela pularia para baixo e o topo sumiria.
 */
function rolarAteOFim(historico: HTMLElement | null) {
  if (!historico) return;
  if (typeof historico.scrollTo === "function") {
    historico.scrollTo({ top: historico.scrollHeight, behavior: "smooth" });
  } else {
    historico.scrollTop = historico.scrollHeight;
  }
}

interface Props {
  conversation: Conversation;
  provider: WhatsAppProvider;
  /** A mensagem do link (`&mensagem=`): fica à vista, e o painel não rola para o fim. */
  mensagemEmFoco?: string | null;
  /**
   * O rascunho do Seu dia (src/lib/assistente/rascunho.ts): vai para o campo uma
   * vez por `id`, com o foco. Nada é enviado: quem envia é a pessoa.
   */
  rascunho?: { id: string; texto: string } | null;
  /**
   * Diz o que o campo fez com o rascunho: entrou, não havia campo, ou a pessoa
   * já tinha escrito (o texto dela fica). O aviso fica com quem deu o rascunho.
   */
  aoUsarRascunho?: (id: string, destino: DestinoDoRascunho) => void;
}

export function MessagePanel({ conversation, provider, mensagemEmFoco = null, rascunho = null, aoUsarRascunho }: Props) {
  const { data: messages, isLoading, isFetching: buscandoMensagens } = useMessages(conversation.id);

  // Só as pendentes: enviada já aparece como mensagem normal no fio, e repetir
  // aqui mostraria a mesma coisa duas vezes.
  const { data: agendadas } = useScheduledMessages(conversation.contact?.id ?? null);
  const agendadasPendentes = (agendadas ?? []).filter((a) => a.status === "pending");
  const cancelarAgendamento = useCancelScheduledMessage();

  const cancelarAgendada = async (id: string) => {
    const contactId = conversation.contact?.id;
    if (!contactId) return;
    try {
      // Sem aviso de sucesso: a mensagem agendada some do fio na hora.
      await cancelarAgendamento.mutateAsync({ id, contactId });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível cancelar.");
    }
  };
  const sendMessage = useSendMessage();
  const updateConversation = useUpdateConversation();
  const markRead = useMarkRead();

  const [text, setText] = useState("");
  const [isNote, setIsNote] = useState(false);
  // Respostas rápidas: "/..." no início do composer abre a lista; o handler de
  // teclado vem do picker via ref para as setas/Enter não enviarem a mensagem.
  const [pickerFechado, setPickerFechado] = useState(false);
  const pickerRef = useRef<QuickReplyPickerHandle | null>(null);
  const pickerAberto = !isNote && !pickerFechado && text.startsWith("/") && !text.includes("\n");
  const [transferOpen, setTransferOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [agendarOpen, setAgendarOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [reportando, setReportando] = useState<string | null>(null);

  // Reportar é ação de quem cuida da qualidade do atendimento, não do agente
  // que está na conversa.
  const { isAdmin, profile } = useAuth();
  const celular = useMidia(CONSULTA_DO_CELULAR);
  const dicaId = useId();
  const podeReportar = isAdmin || profile?.crm_role === "gerente" || profile?.crm_role === "diretor";

  // Ao abrir/atualizar, zera não lidas e rola para o fim.
  useEffect(() => {
    if (conversation.unread_count > 0) markRead.mutate(conversation.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id]);

  const historicoRef = useRef<HTMLDivElement>(null);
  // A mensagem do link já mostrada, e a última mensagem da conversa naquela hora.
  // O fim espera só até chegar a primeira mensagem nova: o `mensagem=` fica na URL
  // depois do show, e a conversa não pode parar de acompanhar quem escreve.
  const foco = useRef<{ id: string; ultima: string | null; solto: boolean } | null>(null);
  useEffect(() => {
    const ultima = messages && messages.length ? messages[messages.length - 1].id : null;
    if (mensagemEmFoco) {
      const f = foco.current;
      if (f?.id !== mensagemEmFoco) {
        // Sem montar seletor com o id da URL: um id torto não quebra a busca.
        const alvo = alvoDaMensagem(mensagemEmFoco);
        const bolha = Array.from(historicoRef.current?.querySelectorAll<HTMLElement>("[data-assistente-alvo]") ?? [])
          .find((el) => el.getAttribute("data-assistente-alvo") === alvo);
        if (!bolha) return;
        foco.current = { id: mensagemEmFoco, ultima, solto: false };
        bolha.scrollIntoView({ behavior: "auto", block: "center" });
        return;
      }
      if (!f.solto) {
        // Nada novo (só uma releitura): a mensagem do link segue à vista.
        if (f.ultima === ultima) return;
        f.solto = true;
      }
    } else {
      foco.current = null;
    }
    rolarAteOFim(historicoRef.current);
  }, [messages, mensagemEmFoco]);

  const usarResposta = (r: QuickReply) => {
    // O texto substitui o campo inteiro, com as variáveis do contato resolvidas.
    // O agente ainda revisa antes de enviar: nada vai automático.
    setText(aplicarVariaveis(r.message, {
      "contact.first_name": conversation.contact?.first_name,
      "contact.last_name": conversation.contact?.last_name,
      "contact.name": conversation.contact
        ? [conversation.contact.first_name, conversation.contact.last_name].filter(Boolean).join(" ")
        : conversation.channel_contact_name,
    }));
    setPickerFechado(true);
  };

  const handleSend = async () => {
    const content = text.trim();
    // O Enter também chega aqui: com um envio a caminho, não manda duas vezes.
    if (!content || sendMessage.isPending) return;
    try {
      await sendMessage.mutateAsync({
        conversationId: conversation.id,
        content,
        provider,
        internalNote: isNote,
      });
      setText("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar a mensagem.");
    }
  };

  const changeStatus = async (status: Conversation["status"]) => {
    try {
      // Sem aviso de sucesso: o selo e a ação do topo mudam na hora.
      await updateConversation.mutateAsync({ id: conversation.id, status });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar a conversa.");
    }
  };

  const name = conversationName(conversation);

  // WhatsApp oficial: passadas 24h da última mensagem do cliente, texto livre
  // não é entregue. O campo de texto dá lugar ao envio de template (a nota
  // interna continua, porque não sai para o cliente). Demonstração fica de
  // fora: lá o envio é simulado e não há janela para respeitar.
  const usaTemplate = conversaUsaTemplate(conversation) && !conversation.is_demo;
  // Sem as mensagens carregadas (ainda buscando ou a leitura falhou) não dá
  // para afirmar que a janela fechou: o campo de texto fica.
  const soTemplate = usaTemplate && !!messages && !isNote && janelaFechada(messages);
  const tags = Array.isArray(conversation.tags) ? (conversation.tags as string[]) : [];

  // O rascunho do Seu dia entra no campo uma vez. Sem campo (encerrada ou janela
  // fechada), é descartado: escondido no estado, voltaria como nota interna.
  const campoRef = useRef<HTMLTextAreaElement>(null);
  const rascunhoVisto = useRef<string | null>(null);
  // O último rascunho posto no campo: intocado, ele não é texto da pessoa e um rascunho novo pode trocá-lo.
  const ultimoRascunho = useRef<string | null>(null);
  useEffect(() => {
    if (!rascunho || rascunhoVisto.current === rascunho.id) return;
    const encerrada = conversation.status === "closed";
    // No WhatsApp oficial, o campo depende da janela: espera a leitura das mensagens.
    if (!encerrada && usaTemplate && buscandoMensagens) return;
    rascunhoVisto.current = rascunho.id;
    if (encerrada || (usaTemplate && !!messages && janelaFechada(messages))) {
      aoUsarRascunho?.(rascunho.id, "sem_campo");
      return;
    }
    // O que a pessoa escreveu fica: o rascunho não passa por cima.
    if (text.trim() && text !== ultimoRascunho.current) {
      aoUsarRascunho?.(rascunho.id, "campo_com_texto");
      return;
    }
    // É resposta ao cliente: sai da nota interna. E um "/" no começo é texto, não busca.
    setIsNote(false);
    setPickerFechado(true);
    setText(rascunho.texto);
    ultimoRascunho.current = rascunho.texto;
    campoRef.current?.focus();
    aoUsarRascunho?.(rascunho.id, "entrou");
  }, [rascunho, conversation.status, usaTemplate, buscandoMensagens, messages, aoUsarRascunho, text]);

  return (
    <div className="flex h-full flex-col">
      {/* Topo: quem é, o estado e só a ação do momento à vista; o resto fica no "...". */}
      <div className="shrink-0 border-b p-3" style={{ borderColor: "var(--via-linha)" }}>
        {/* Linha 1: o nome, com a ação do momento e o "..." ao lado. Linha 2: o canal, o status e o
            telefone, na largura toda (ou ao lado do "Vincular contato", quando ele aparece). Assim
            os selos nunca ficam por baixo dos botões, nem no celular nem na coluna estreita.
            Nome, selos e telefone ficam na máscara da telemetria; os botões, fora dela (o
            `contents` deixa a máscara sem caixa própria, e tudo na mesma grade). */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1">
          <div className="contents" data-via-mask>
            <p className="col-start-1 row-start-1 min-w-0 truncate font-medium" style={{ color: "var(--via-tinta)" }}>
              {name}
            </p>
            <div
              className={`${conversation.contact ? "col-span-2" : "col-start-1"} row-start-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs`}
            >
              <span className="hidden shrink-0 sm:inline-flex">
                <ChannelBadge channel={conversation.channel} showLabel />
              </span>
              <span className="inline-flex shrink-0 sm:hidden">
                <ChannelBadge channel={conversation.channel} />
              </span>
              <WhatsAppStatusBadge status={conversation.status} />
              <span className="min-w-0 truncate" style={{ color: "var(--via-tinta-3)" }}>
                {conversation.phone_number}
              </span>
            </div>
          </div>
          {!conversation.contact && (
            <button
              type="button"
              onClick={() => setLinkOpen(true)}
              className={`${s.link} col-start-2 row-start-2 min-w-0 justify-self-end text-xs`}
            >
              <Link2 className="h-3 w-3 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span className="truncate">Vincular contato</span>
            </button>
          )}

          <div className="col-start-2 row-start-1 flex shrink-0 items-center gap-1">
            {conversation.status === "ai_active" && (
              <Botao
                variante="contorno"
                icone={<UserCheck size={18} strokeWidth={1.75} />}
                className="[&_[data-rotulo]]:whitespace-nowrap"
                onClick={() => changeStatus("human_takeover")}
                disabled={updateConversation.isPending}
                data-via-event="assumir_conversa"
              >
                Assumir
              </Botao>
            )}
            {conversation.status === "human_takeover" && (
              <Botao
                variante="contorno"
                icone={<Bot size={18} strokeWidth={1.75} />}
                className="[&_[data-rotulo]]:whitespace-nowrap"
                onClick={() => changeStatus("ai_active")}
                disabled={updateConversation.isPending}
                aria-label="Devolver para IA"
                data-via-event="devolver_para_ia"
              >
                {/* No celular o texto encurta para o nome caber; o leitor de tela ouve o nome inteiro. */}
                <span className="sm:hidden">Devolver</span>
                <span className="hidden sm:inline">Devolver para IA</span>
              </Botao>
            )}
            {conversation.status !== "closed" && (
              <MaisAcoes rotulo="Mais ações da conversa" testId="conversa-mais-acoes">
                <DropdownMenuItem onSelect={() => setTransferOpen(true)} data-testid="conversa-transferir">
                  <ArrowRightLeft className="mr-2 h-4 w-4" strokeWidth={1.5} />
                  Transferir
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => changeStatus("closed")} data-testid="conversa-encerrar">
                  <X className="mr-2 h-4 w-4" strokeWidth={1.5} />
                  Encerrar
                </DropdownMenuItem>
              </MaisAcoes>
            )}
          </div>
        </div>

        {tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center rounded-full px-2 py-0.5 text-xs"
                style={{ background: "var(--via-surface)", color: "var(--via-text-body)" }}
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Histórico: única parte que rola. Cabeçalho e composer ficam fixos. */}
      <div ref={historicoRef} className="via-scroll min-h-0 flex-1 space-y-2 p-4" data-via-mask>
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-12 w-1/2" />
            <Skeleton className="ml-auto h-12 w-1/2" />
          </div>
        ) : (messages ?? []).length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <MessageCircle className="mb-2 h-6 w-6" strokeWidth={1.5} style={{ color: "var(--via-text-muted)" }} />
            <p className="text-sm" style={{ color: "var(--via-text-muted)" }}>
              Nenhuma mensagem nesta conversa ainda.
            </p>
          </div>
        ) : (
          (messages ?? []).map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              onReport={podeReportar ? setReportando : undefined}
            />
          ))
        )}

        {/* Mensagens programadas ainda por enviar.
            Depois de agendar, o único sinal era um toast que sumia em segundos:
            a pessoa não tinha como saber se já havia algo na fila para aquele
            contato, e reagendava. Ficam no fim do fio, no mesmo formato da nota
            interna, porque também não são mensagem trocada: são combinado
            interno, e ainda dá para desfazer. */}
        {agendadasPendentes.map((agendada) => (
          <div key={agendada.id} className="flex justify-center" data-testid="mensagem-agendada">
            <div
              className="max-w-[80%] rounded-lg border border-dashed px-3 py-2 text-sm"
              style={{ borderColor: "var(--via-border)", color: "var(--via-text-body)" }}
            >
              <p className="mb-0.5 flex flex-wrap items-center gap-1 text-xs font-medium" style={{ color: "var(--via-text-muted)" }}>
                <CalendarClock className="h-3 w-3" strokeWidth={1.5} />
                Agendada para {formatDateTime(agendada.scheduled_at)}
              </p>
              <p className="whitespace-pre-wrap">{agendada.message}</p>
              <button
                type="button"
                className={`${s.link} mt-1 text-xs`}
                onClick={() => cancelarAgendada(agendada.id)}
                disabled={cancelarAgendamento.isPending}
              >
                Cancelar envio
              </button>
            </div>
          </div>
        ))}

      </div>

      {/* Aviso de demonstração: o composer parece igual ao real, então sem este
          aviso a pessoa acredita que mandou mensagem para o cliente. */}
      {conversation.is_demo && (
        <div
          className="shrink-0 border-t px-4 py-2 text-center text-xs"
          data-testid="inbox-aviso-demo"
          style={{
            borderColor: "var(--via-border)",
            background: "var(--via-surface)",
            color: "var(--via-text-muted)",
          }}
        >
          Conversa de demonstração. Os envios são simulados e nada sai para o cliente.
        </div>
      )}

      {/* Composer */}
      {conversation.status === "closed" ? (
        <div className="shrink-0 border-t p-4 text-center" style={{ borderColor: "var(--via-border)" }}>
          <p className="text-sm" style={{ color: "var(--via-text-muted)" }}>
            Conversa encerrada.{" "}
            <button
              type="button"
              className={s.link}
              onClick={() => changeStatus("human_takeover")}
              disabled={updateConversation.isPending}
            >
              Reabrir para responder
            </button>
          </p>
        </div>
      ) : (
        <div className="shrink-0 border-t p-3" style={{ borderColor: "var(--via-border)" }}>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <AcaoDoCampo
              celular={celular}
              rotulo="Nota interna"
              icone={<StickyNote size={celular ? 20 : 18} strokeWidth={1.75} />}
              pressionado={isNote}
              onClick={() => setIsNote((v) => !v)}
            />
            {/* Agendar exige contato do CRM: a mensagem programada pertence ao
                contato, e conversa sem vínculo não tem onde pendurá-la. */}
            {conversation.contact && (
              <AcaoDoCampo
                celular={celular}
                rotulo="Agendar"
                icone={<CalendarClock size={celular ? 20 : 18} strokeWidth={1.75} />}
                onClick={() => setAgendarOpen(true)}
                testId="inbox-agendar-mensagem"
              />
            )}
            {usaTemplate && (
              <AcaoDoCampo
                celular={celular}
                rotulo="Template"
                icone={<LayoutTemplate size={celular ? 20 : 18} strokeWidth={1.75} />}
                onClick={() => setTemplateOpen(true)}
                testId="inbox-template"
              />
            )}
            {isNote ? (
              <span className="text-xs" style={{ color: "var(--via-tinta-3)" }}>
                Visível só para a equipe. Não vai ao cliente.
              </span>
            ) : !soTemplate ? (
              // A dica fica fora do campo: o placeholder some ao digitar. No celular ela só vai
              // para o leitor de tela (aria-describedby): ao lado dos ícones, quebraria a linha.
              <span id={dicaId} className="ml-auto hidden text-xs sm:inline" style={{ color: "var(--via-tinta-3)" }}>
                Digite / para as respostas rápidas
              </span>
            ) : null}
          </div>
          {soTemplate ? (
            <div
              // No celular, a mesma folga da caixa de mensagem: o botão da assistente fica à direita.
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-3 py-2 max-[899px]:pr-5"
              style={{ background: "var(--via-surface)" }}
              data-testid="inbox-janela-fechada"
            >
              <p className="min-w-0 flex-1 text-sm" style={{ color: "var(--via-text-body)" }}>
                Passaram 24h desde a última mensagem de {name}. Até a pessoa responder, o WhatsApp
                só entrega template aprovado.
              </p>
              <Botao
                icone={<Send size={18} strokeWidth={1.75} />}
                onClick={() => setTemplateOpen(true)}
                data-testid="inbox-enviar-template"
              >
                Enviar template
              </Botao>
            </div>
          ) : (
          // No celular, o botão da assistente fica embaixo à direita, acima do dock: a folga à
          // direita deixa o Enviar fora dele quando a caixa passa por ali.
          <div className="relative flex items-end gap-2 max-[899px]:pr-5" data-testid="inbox-caixa">
            {pickerAberto && (
              <QuickReplyPicker
                busca={text.slice(1)}
                onSelect={usarResposta}
                onRegister={(h) => { pickerRef.current = h; }}
              />
            )}
            <Textarea
              ref={campoRef}
              rows={2}
              aria-label={isNote ? "Nota interna" : "Mensagem"}
              aria-describedby={isNote ? undefined : dicaId}
              placeholder={isNote ? "Escreva uma nota interna" : "Escreva uma mensagem"}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                // Reabrir a lista ao digitar de novo depois de um Esc.
                if (!e.target.value.startsWith("/")) setPickerFechado(false);
              }}
              onKeyDown={(e) => {
                if (pickerAberto) {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setPickerFechado(true);
                    return;
                  }
                  if (pickerRef.current?.handleKey(e)) {
                    e.preventDefault();
                    return;
                  }
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              className="flex-1 resize-none"
            />
            <Botao
              onClick={handleSend}
              disabled={!text.trim()}
              carregando={sendMessage.isPending}
              icone={<Send size={18} strokeWidth={1.75} />}
              data-via-event={isNote ? "anotar" : "enviar_mensagem"}
            >
              {isNote ? "Anotar" : "Enviar"}
            </Botao>
          </div>
          )}
        </div>
      )}

      <TransferDialog
        conversationId={transferOpen ? conversation.id : null}
        onOpenChange={setTransferOpen}
      />
      <LinkContactDialog
        conversation={linkOpen ? conversation : null}
        onOpenChange={setLinkOpen}
      />
      {templateOpen && (
        <SendTemplateDialog conversation={conversation} onOpenChange={setTemplateOpen} />
      )}
      {conversation.contact && (
        <ScheduleMessageDialog
          open={agendarOpen}
          onOpenChange={setAgendarOpen}
          contactId={conversation.contact.id}
          conversationId={conversation.id}
        />
      )}
    </div>
  );
}
