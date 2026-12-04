import { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { PageSkeleton } from "@/components/PageSkeleton";
import { ErrorState } from "@/components/ErrorState";
import { CabecalhoDaTela, Pagina } from "@/components/via";
import { ProviderWizard } from "@/components/whatsapp/ProviderWizard";
import { Inbox } from "@/components/whatsapp/Inbox";
import { ModoFocoToggle } from "@/components/whatsapp/ModoFocoToggle";
import { useAuth } from "@/hooks/useAuth";
import { useConversations, type Conversation } from "@/hooks/useConversations";
import { filtrarModoFoco, useModoFoco } from "@/hooks/useModoFoco";
import { useWhatsAppSetup } from "@/hooks/useWhatsAppConfig";

function contagem(n: number, um: string, varios: string) {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;
}

/**
 * O resumo do cabeçalho: as conversas abertas (não encerradas). No Modo foco, as suas
 * (o mesmo recorte da lista). Sem os dados ainda, nada.
 */
function resumoDasConversas(
  conversas: Conversation[] | undefined,
  modoFoco: boolean,
  userId: string | undefined,
): string | undefined {
  if (!conversas) return undefined;
  if (modoFoco) {
    const suas = filtrarModoFoco(conversas, userId).length;
    return suas === 0 ? "Nenhuma conversa sua" : contagem(suas, "conversa sua", "conversas suas");
  }
  const abertas = conversas.filter((c) => c.status !== "closed").length;
  return abertas === 0 ? "Nenhuma conversa aberta" : contagem(abertas, "conversa aberta", "conversas abertas");
}

export default function WhatsAppPage() {
  const { data: setup, isLoading, error, refetch } = useWhatsAppSetup();
  const [modoFoco, setModoFoco] = useModoFoco();
  const { user } = useAuth();
  // A mesma consulta da lista (o React Query não busca duas vezes).
  const { data: conversas } = useConversations();
  // Aberto o assistente, ele fica até a pessoa terminar ou sair: verificar a conta da
  // Meta já cria a conta de canal (e `configured` vira verdadeiro), e antes disso o
  // assistente sumia no meio, antes do passo do webhook.
  const [assistenteAberto, setAssistenteAberto] = useState(false);
  if (setup && !setup.configured && !assistenteAberto) setAssistenteAberto(true);

  if (isLoading) {
    return (
      <AppShell>
        <PageSkeleton />
      </AppShell>
    );
  }

  if (error) {
    return (
      <AppShell>
        <Pagina>
          <CabecalhoDaTela titulo="Conversas" />
          <ErrorState
            title="Não foi possível carregar a configuração do WhatsApp"
            message={`${error instanceof Error ? error.message : "Erro desconhecido."} Recarregue a página.`}
          />
        </Pagina>
      </AppShell>
    );
  }

  // Sem nenhuma conta de canal ativa: o assistente de conexão, que tem o próprio título.
  // Com conta, as conversas. Cada conversa sabe por qual número e provedor entrou, então
  // a lista não precisa de um provedor "da org".
  if (!setup?.configured || assistenteAberto) {
    return (
      <AppShell>
        <div className="py-6">
          <ProviderWizard
            onDone={async () => {
              // Fecha só com o estado novo lido: com o cache antigo ("sem canal"),
              // o assistente se reabria no render seguinte.
              await refetch();
              setAssistenteAberto(false);
            }}
          />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      {/* Ampla: a conversa aberta aproveita a largura toda da tela. */}
      <Pagina largura="ampla">
        <CabecalhoDaTela
          titulo="Conversas"
          resumo={resumoDasConversas(conversas, modoFoco, user?.id)}
          acoes={<ModoFocoToggle ativo={modoFoco} onChange={setModoFoco} />}
        />
        {/* A ListaEDetalhe entra sozinha, sem `data-entrada`: um transform no caminho
            prenderia a conversa aberta do celular nesta caixa. */}
        <Inbox contas={setup.contas} modoFoco={modoFoco} />
      </Pagina>
    </AppShell>
  );
}
