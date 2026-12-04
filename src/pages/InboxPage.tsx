import { useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { ArrowRight, Mail, Plug, Plus, RefreshCw, Unplug } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { PageSkeleton } from "@/components/PageSkeleton";
import {
  Botao, BotaoIcone, BotaoLink, CabecalhoDaTela, Esqueleto, EstadoVazio, Pagina, Selo, type Classes,
} from "@/components/via";
import { ListaEDetalhe } from "@/components/listas/ListaEDetalhe";
import { MaisAcoes } from "@/components/listas/MaisAcoes";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ComposeEmailDialog } from "@/components/email/ComposeEmailDialog";
import { EmailHtmlFrame } from "@/components/email/EmailHtmlFrame";
import {
  avisoDaSincronizacao, destinatarios, nomeDaConversa, quandoFoi,
} from "@/components/email/caixaDeEmail";
import estilos from "@/components/email/CaixaDeEmail.module.css";
import {
  useConnectGmail, useDisconnectGmail, useEmailConnection, useSyncGmail,
} from "@/hooks/useEmailConnection";
import { useEmailThreads, useThreadEmails } from "@/hooks/useEmails";
import { useDetalheNoEndereco } from "@/hooks/useDetalheNoEndereco";
import { useOrgApiKey } from "@/hooks/useOrgApiKey";
import { quandoNaLista } from "@/lib/format";

const s = estilos as Classes<
  | "topoDaLista" | "contagem" | "lista" | "item" | "linha" | "nome" | "data" | "assunto" | "quantos"
  | "vazioDaLista" | "vazioDoDetalhe" | "conversa" | "assuntoDaConversa" | "email" | "cabecalhoDoEmail"
  | "quem" | "de" | "para" | "quando" | "semConteudo" | "carregando"
>;

const ENTRADA = { "--via-ordem": 2 } as CSSProperties;

/** "1 conversa", "12 conversas". */
function contagemDeConversas(n: number) {
  return n === 1 ? "1 conversa" : `${n.toLocaleString("pt-BR")} conversas`;
}

/** A conversa aberta: cada e-mail com quem mandou, para quem, quando e o corpo. */
function ThreadView({ threadId }: { threadId: string }) {
  const { data: emails, isLoading } = useThreadEmails(threadId);
  if (isLoading) {
    return (
      <div className={s.carregando} aria-busy="true">
        <Esqueleto forma="texto" largura="60%" />
        <Esqueleto forma="bloco" altura={160} />
      </div>
    );
  }
  const lista = emails ?? [];
  // Link antigo ou e-mail apagado: diz o que houve em vez de uma conversa em branco.
  if (lista.length === 0) {
    return (
      <div className={s.conversa}>
        <p className={s.semConteudo}>Este e-mail não está mais no CRM.</p>
      </div>
    );
  }
  const assunto = lista.find((e) => e.subject?.trim())?.subject?.trim() || "Sem assunto";
  return (
    <div className={s.conversa} data-via-mask>
      <h2 className={s.assuntoDaConversa}>{assunto}</h2>
      {lista.map((email) => {
        const para = destinatarios(email.to_emails);
        const quando = email.sent_at ?? email.created_at;
        return (
          <article key={email.id} className={s.email} data-testid="email-da-conversa">
            <div className={s.cabecalhoDoEmail}>
              <p className={s.quem}>
                <span className={s.de}>{email.from_email?.trim() || "Sem remetente"}</span>
                {para ? <span className={s.para}>Para: {para}</span> : null}
              </p>
              <span className={s.quando}>
                <Selo compacto>{email.direction === "inbound" ? "Recebido" : "Enviado"}</Selo>
                <time dateTime={quando}>{quandoFoi(quando)}</time>
              </span>
            </div>
            {/* E-mail recebido vem de qualquer pessoa: o HTML só aparece no quadro isolado, sem script. */}
            {email.body_html?.trim() ? (
              <EmailHtmlFrame html={email.body_html} titulo={email.subject?.trim() || "Conteúdo do e-mail"} />
            ) : (
              <p className={s.semConteudo}>Este e-mail não tem conteúdo para mostrar.</p>
            )}
          </article>
        );
      })}
    </div>
  );
}

export default function InboxPage() {
  const { data: connection, isLoading: loadingConn } = useEmailConnection();
  const connectGmail = useConnectGmail();
  const disconnect = useDisconnectGmail();
  const syncGmail = useSyncGmail();
  const { data: threads, isLoading } = useEmailThreads();
  // O e-mail aberto fica no endereço (?email=): o link abre direto e recarregar mantém.
  const { aberto, abrir, fechar } = useDetalheNoEndereco("email");

  const [composeOpen, setComposeOpen] = useState(false);
  const [confirmandoSaida, setConfirmandoSaida] = useState(false);
  const { data: temClientId } = useOrgApiKey("google_client_id");
  const { data: temSecret } = useOrgApiKey("google_client_secret");

  const handleConnect = async () => {
    try {
      await connectGmail.mutateAsync(undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível conectar o Gmail.");
    }
  };

  // O aviso fica: o que chegou pode não estar à vista, e "nada novo" não muda a lista.
  const handleSync = async () => {
    try {
      const { synced } = await syncGmail.mutateAsync();
      toast.success(avisoDaSincronizacao(synced));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível sincronizar com o Gmail.");
    }
  };

  // Sem aviso de sucesso: a tela troca para o "Conecte seu Gmail", e isso já diz que deu certo.
  const desconectar = async () => {
    if (!connection) return;
    try {
      await disconnect.mutateAsync(connection.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível desconectar a conta.");
    } finally {
      setConfirmandoSaida(false);
    }
  };

  // Enviado com a conversa conhecida: ela abre ao lado e mostra o e-mail. Sem ela, avisa.
  const aoEnviar = (conversa: string | null) => {
    if (conversa) abrir(conversa);
    else toast.success("E-mail enviado.");
  };

  if (loadingConn) {
    return <AppShell><PageSkeleton /></AppShell>;
  }

  // Sem conexão: o texto muda conforme o passo em que a pessoa parou. Quem já cadastrou as
  // credenciais lia o mesmo "Conecte seu Gmail" e entendia que o cadastro não tinha valido.
  if (!connection) {
    const credenciaisProntas = !!temClientId && !!temSecret;
    return (
      <AppShell>
        <Pagina>
          <CabecalhoDaTela titulo="E-mail" resumo="Nenhuma conta conectada" />
          <div data-entrada style={ENTRADA}>
            <EstadoVazio
              icone={<Plug size={20} strokeWidth={1.5} />}
              oQueFalta={credenciaisProntas ? "Falta autorizar a conta do Gmail" : "Conecte seu Gmail"}
              porQueImporta={
                credenciaisProntas
                  ? "As credenciais do Google já estão cadastradas. Agora clique em Conectar Gmail para autorizar a conta de e-mail. É o último passo."
                  : "Sincronize suas conversas de e-mail e envie mensagens direto do CRM, com histórico por contato."
              }
              acao={
                <>
                  <Botao
                    icone={<Plug size={18} strokeWidth={1.75} />}
                    onClick={handleConnect}
                    carregando={connectGmail.isPending}
                  >
                    Conectar Gmail
                  </Botao>
                  {/* Saída para quem ainda não cadastrou as credenciais do Google: sem ela, o
                      botão acima só respondia com erro. Com tudo cadastrado, vira atalho de revisão. */}
                  <BotaoLink
                    to="/settings/integrations?integration=gmail"
                    variante="contorno"
                    iconeDepois={<ArrowRight size={18} strokeWidth={1.75} />}
                  >
                    {credenciaisProntas ? "Rever credenciais" : "Configurar credenciais"}
                  </BotaoLink>
                </>
              }
            />
          </div>
        </Pagina>
      </AppShell>
    );
  }

  const conversas = threads ?? [];

  const sincronizar = (
    <BotaoIcone
      rotulo="Sincronizar com o Gmail"
      variante="discreto"
      tamanho="compacto"
      alinharDica="fim"
      icone={<RefreshCw size={18} strokeWidth={1.75} />}
      carregando={syncGmail.isPending}
      onClick={handleSync}
      data-testid="email-sincronizar"
    />
  );

  const lista = isLoading ? (
    <>
      <div className={s.topoDaLista}>
        <span />
        {sincronizar}
      </div>
      <div className={s.carregando} aria-busy="true">
        {[0, 1, 2].map((i) => (
          <Esqueleto key={i} forma="bloco" altura={56} />
        ))}
      </div>
    </>
  ) : conversas.length === 0 ? (
    <div className={s.vazioDaLista}>
      <EstadoVazio
        icone={<Mail size={20} strokeWidth={1.5} />}
        oQueFalta="Nenhum e-mail ainda"
        porQueImporta="Os e-mails aparecem aqui quando você sincroniza o Gmail ou envia o primeiro."
        acao={
          <>
            <Botao
              variante="contorno"
              tamanho="compacto"
              icone={<RefreshCw size={16} strokeWidth={1.75} />}
              onClick={handleSync}
              carregando={syncGmail.isPending}
            >
              Sincronizar
            </Botao>
            <Botao tamanho="compacto" icone={<Plus size={16} strokeWidth={1.75} />} onClick={() => setComposeOpen(true)}>
              Novo e-mail
            </Botao>
          </>
        }
      />
    </div>
  ) : (
    <>
      <div className={s.topoDaLista}>
        <p className={s.contagem}>{contagemDeConversas(conversas.length)}</p>
        {sincronizar}
      </div>
      <ul className={s.lista} data-via-mask>
        {conversas.map((thread) => (
          <li key={thread.threadId}>
            <button
              type="button"
              className={s.item}
              aria-current={aberto === thread.threadId ? "true" : undefined}
              onClick={() => abrir(thread.threadId)}
              data-testid="email-item"
            >
              <span className={s.linha}>
                <span className={s.nome}>{nomeDaConversa(thread)}</span>
                <time className={s.data} dateTime={thread.latest.created_at}>
                  {quandoNaLista(thread.latest.created_at)}
                </time>
              </span>
              <span className={s.assunto}>{thread.latest.subject?.trim() || "Sem assunto"}</span>
              {thread.count > 1 ? <span className={s.quantos}>{thread.count} e-mails</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </>
  );

  return (
    <AppShell>
      <Pagina>
        <CabecalhoDaTela
          titulo="E-mail"
          resumo={connection.email}
          acoes={
            <>
              <MaisAcoes testId="email-mais">
                <DropdownMenuItem onSelect={() => setConfirmandoSaida(true)}>
                  <Unplug className="mr-2 h-4 w-4" strokeWidth={1.5} />
                  Desconectar a conta
                </DropdownMenuItem>
              </MaisAcoes>
              <Botao
                icone={<Plus size={18} strokeWidth={1.75} />}
                onClick={() => setComposeOpen(true)}
                data-testid="email-novo"
              >
                Novo e-mail
              </Botao>
            </>
          }
        />

        {/* Sem data-entrada em volta: a ListaEDetalhe entra sozinha (um transform no caminho
            prenderia o e-mail aberto do celular dentro da caixa). */}
        <ListaEDetalhe
          rotuloLista="E-mails"
          rotuloDetalhe="E-mail aberto"
          rotuloVoltar="Voltar para os e-mails"
          aoVoltar={fechar}
          lista={lista}
          detalhe={aberto ? <ThreadView threadId={aberto} /> : null}
          vazio={
            <div className={s.vazioDoDetalhe} data-testid="email-vazio">
              <EstadoVazio
                icone={<Mail size={20} strokeWidth={1.5} />}
                oQueFalta="Selecione um e-mail"
                porQueImporta="A conversa aparece aqui, com cada e-mail enviado e recebido."
                acao={null}
              />
            </div>
          }
          testId="email-area"
        />
      </Pagina>

      <ComposeEmailDialog open={composeOpen} onOpenChange={setComposeOpen} aoEnviar={aoEnviar} />

      <AlertDialog open={confirmandoSaida} onOpenChange={setConfirmandoSaida}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar o Gmail?</AlertDialogTitle>
            <AlertDialogDescription>
              Os e-mails já sincronizados continuam no CRM. Para receber e enviar de novo, conecte a conta outra vez.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={desconectar} data-testid="email-desconectar-confirmar">
              Desconectar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}
