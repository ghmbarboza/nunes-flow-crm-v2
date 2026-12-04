import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowRight, AudioLines, CalendarCheck2, CalendarDays, Database, Mail, PhoneCall, Plug, Webhook,
} from "lucide-react";
import { toast } from "sonner";
import { BotaoLink } from "@/components/via";
import { Switch } from "@/components/ui/switch";
import { useAIConfig } from "@/hooks/useAIConfig";
import { useOrgApiKey } from "@/hooks/useOrgApiKey";
import { useCalcomConfig } from "@/hooks/useCalcom";
import { useEmailConnection } from "@/hooks/useEmailConnection";
import { useErpConfig, useSaveErpConfig } from "@/hooks/useErpIntegration";
import { useSistemasDaEmpresa } from "@/lib/ferramentaExterna";
import { IntegrationCard, type StatusIntegracao } from "@/components/settings/IntegrationCard";
import { ApiKeysList } from "@/components/settings/ApiKeysList";
import { ApiKeyTutorialDialog } from "@/components/settings/ApiKeyTutorialDialog";
import { DesconectarIntegracao } from "@/components/settings/DesconectarIntegracao";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import CalcomSettings from "@/components/settings/CalcomSettings";
import ErpSettings from "@/components/settings/ErpSettings";
import WebhooksSettings from "@/components/settings/WebhooksSettings";
import { useWebhookEndpoints, useWebhookInboundKeys } from "@/hooks/useWebhooks";
import { CredenciaisServico, useCredenciaisProntas } from "@/components/settings/CredenciaisServico";
import { GmailSetup } from "@/components/settings/GmailSetup";
import { ProvedoresIACard } from "@/components/settings/ProvedoresIACard";
import { EnderecoParaCopiar } from "@/components/settings/integracoes/EnderecoParaCopiar";
import { SistemasDaEmpresa } from "@/components/settings/sistemas/SistemasDaEmpresa";
import { nomesDasConexoes } from "@/components/settings/sistemas/linhas";
import { s } from "@/components/settings/integracoes/estilos";

const CALLBACK_NYLAS = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/calendar-oauth-callback`;
const CALLBACK_SALESFORCE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/crm-oauth-callback`;

/**
 * Configurações > Integrações.
 *
 * Tudo colapsado por padrão e ordenado por importância para quem está começando
 * (Voz, E-mail, Agendamento, ERP). Status vem sempre de hooks que leem o
 * estado real; nenhum card diz "conectado" por ter sido visitado.
 * `?integration=<id>` abre um card específico (navegação direcionada).
 *
 * Os canais de atendimento saíram daqui: têm item próprio (Configurações >
 * Canais, `CanaisSettings`), e o `?integration=channels` antigo redireciona
 * para lá, na `SettingsPage`.
 *
 * "Chaves cadastradas" é a última seção, sempre à vista, com o "Nova chave" no
 * topo dela. A chave de cada sistema da empresa leva o nome dele: a lista de
 * "Sistemas da sua empresa" já está carregada na página.
 *
 * Regra da casa: TODA credencial de serviço externo (ElevenLabs, Twilio, Nylas,
 * Salesforce…) é cadastrada aqui. As telas de uso (Voz, Agenda, Importação)
 * mostram só o estado e apontam para o card correspondente.
 */
export default function IntegrationsTab() {
  const [params] = useSearchParams();
  const alvo = params.get("integration");

  const { data: email } = useEmailConnection();
  const { data: aiConfig } = useAIConfig();
  const { data: temChaveVoz } = useOrgApiKey("elevenlabs");
  const { data: temChaveResend } = useOrgApiKey("resend");
  const twilioPronto = useCredenciaisProntas(["twilio_account_sid", "twilio_auth_token"]);
  const nylasPronto = useCredenciaisProntas(["nylas_client_id", "nylas_api_key"]);
  const salesforcePronto = useCredenciaisProntas(["salesforce_client_id", "salesforce_client_secret"]);
  const { data: calcom } = useCalcomConfig();
  const { data: erp } = useErpConfig();
  const salvarErp = useSaveErpConfig();
  const { data: destinosWebhook } = useWebhookEndpoints();
  const { data: chavesWebhook } = useWebhookInboundKeys();
  const totalWebhooks =
    (destinosWebhook ?? []).filter((d) => d.is_active).length + (chavesWebhook ?? []).filter((k) => k.is_active).length;
  // A mesma leitura do cartão "Sistemas da sua empresa" (uma só para a página).
  const { linhas: sistemas } = useSistemasDaEmpresa();
  const nomesDosSistemas = useMemo(() => nomesDasConexoes(sistemas), [sistemas]);

  const queryClient = useQueryClient();

  /**
   * Mesma remoção da lista de chaves: a do cofre, por organização. O estado do cartão
   * muda na hora (e a confirmação já disse o que deixa de funcionar): só o erro avisa,
   * e relança para a confirmação ficar aberta.
   */
  const removerChaveVoz = async () => {
    const { error } = await supabase.functions.invoke("delete-api-key", {
      body: { service_name: "elevenlabs" },
    });
    if (error) {
      const mensagem = (await erroDeFunction(error, "Falha ao remover a chave.")).message;
      toast.error(mensagem);
      throw new Error(mensagem);
    }
    await queryClient.invalidateQueries({ queryKey: ["org-api-key"] });
  };

  // Voz: a chave sozinha não faz a agente falar; o estado intermediário precisa
  // aparecer, senão o usuário acha que terminou.
  const voz: { status: StatusIntegracao; label: string } = temChaveVoz
    ? aiConfig?.voice_enabled
      ? { status: "ok", label: "Configurada" }
      : { status: "pendente", label: "Chave salva, voz desativada" }
    : { status: "ausente", label: "Não configurada" };

  const temLinkCalcom = !!calcom?.config.scheduling_link?.trim();
  const emailLabel = [email && "Gmail conectado", temChaveResend && "Resend com chave"].filter(Boolean).join(" · ") || "Não configurado";

  // O interruptor e o "Ativo" do cartão mudam na hora: só o erro avisa.
  const alternarErp = async (ativo: boolean) => {
    try {
      await salvarErp.mutateAsync({ is_active: ativo });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  return (
    // Duas colunas em telas largas: em lista única a página ficava longa demais
    // (pedido de 24/09/2026). Cada card abre e fecha sozinho dentro da coluna.
    // Uma coluna (minmax(0,1fr)) no celular: sem ela a coluna cresce até o
    // texto truncado dos cards e a página rola de lado.
    <div className={s.pagina}>
      {/* No alto: o caminho do dono para conectar o sistema da empresa. O estúdio
          técnico fica em Webhooks, para a equipe. */}
      <SistemasDaEmpresa />

      <ProvedoresIACard abrirPorPadrao={alvo === "ia"} />

      <IntegrationCard
        icon={AudioLines}
        title="ElevenLabs: voz da agente e ligações"
        purpose="Sua agente ouve áudios, responde com voz natural no WhatsApp e, com um número Twilio, atende e faz ligações."
        recomendacao="recomendado"
        status={voz.status}
        statusLabel={voz.label}
        abrirPorPadrao={alvo === "elevenlabs"}
        testId="integration-elevenlabs"
      >
        <div className={s.corpo}>
          <p className={s.texto}>
            Áudios recebidos são transcritos sempre que houver chave. Para a agente também
            responder falando, salve a chave, escolha a voz em Configurações › IA e ative a
            resposta em áudio. Para ligações por telefone, a mesma chave precisa do agente de voz
            (Conversational AI) liberado no ElevenLabs.
          </p>
          <CredenciaisServico campos={[{ service: "elevenlabs", label: "Chave de API do ElevenLabs", secreto: true, placeholder: "sk_..." }]} testIdPrefix="integration-elevenlabs" mensagemSalvo="Chave do ElevenLabs guardada no cofre." />
          <div className={s.acoes}>
            {/* O passo a passo existia só dentro de Configurações > IA. Quem
                chegava por Integrações via o card sem nenhuma instrução. */}
            <ApiKeyTutorialDialog service="elevenlabs" />
            <BotaoLink
              to="/settings/ia#voz-da-agente"
              variante="contorno"
              tamanho="compacto"
              iconeDepois={<ArrowRight size={16} strokeWidth={1.5} />}
              data-testid="integrations-goto-voice"
            >
              Abrir Voz da agente
            </BotaoLink>
            <BotaoLink
              to="/voz"
              variante="contorno"
              tamanho="compacto"
              iconeDepois={<ArrowRight size={16} strokeWidth={1.5} />}
              data-testid="integrations-goto-calls"
            >
              Abrir Ligações
            </BotaoLink>
            {voz.status === "ok" && (
              <DesconectarIntegracao
                titulo="Remover a chave do ElevenLabs?"
                consequencia="A agente deixa de transcrever os áudios recebidos e de responder falando. As conversas e as vozes já escolhidas continuam salvas; é só cadastrar a chave de novo para voltar."
                rotulo="Remover chave"
                onConfirmar={removerChaveVoz}
                testId="desconectar-elevenlabs"
              />
            )}
          </div>
        </div>
      </IntegrationCard>

      <IntegrationCard
        icon={PhoneCall}
        title="Ligações por telefone: Twilio"
        purpose="Números de telefone da empresa. A IA atende e liga por eles, com transcrição e resumo na ficha do contato."
        recomendacao="opcional"
        status={twilioPronto ? "ok" : "ausente"}
        statusLabel={twilioPronto ? "Credenciais cadastradas" : "Não configurado"}
        abrirPorPadrao={alvo === "twilio"}
        testId="integration-twilio"
      >
        <div className={s.corpo}>
          <p className={s.texto}>
            No painel do Twilio, copie o Account SID e o Auth Token. Depois, em Voz › Números, importe um número
            que você já tem ou compre um novo. Número brasileiro exige o cadastro regulatório no Twilio; conta de
            teste só liga para números verificados.
          </p>
          <CredenciaisServico
            campos={[
              { service: "twilio_account_sid", label: "Account SID", placeholder: "AC..." },
              { service: "twilio_auth_token", label: "Auth Token", secreto: true },
            ]}
            testIdPrefix="integration-twilio"
            mensagemSalvo="Credenciais do Twilio salvas."
          />
          <div className={s.acoes}>
            <BotaoLink
              to="/voz?secao=numeros"
              variante="contorno"
              tamanho="compacto"
              iconeDepois={<ArrowRight size={16} strokeWidth={1.5} />}
              data-testid="integrations-goto-numbers"
            >
              Abrir Voz › Números
            </BotaoLink>
          </div>
        </div>
      </IntegrationCard>

      <IntegrationCard
        icon={Mail}
        title="E-mail (Resend e Gmail)"
        purpose="Por onde os e-mails da empresa saem: notificações, automações, sequências e respostas do inbox."
        recomendacao="recomendado"
        status={email || temChaveResend ? "ok" : "ausente"}
        statusLabel={emailLabel}
        abrirPorPadrao={alvo === "gmail" || alvo === "resend"}
        testId="integration-gmail"
      >
        <div className={s.corpo}>
          <div className={s.parte} data-testid="integration-resend">
            <p className={s.subtitulo}>Resend: e-mail em nome da empresa</p>
            <p className={s.texto}>
              Notificações, automações e sequências saem de um domínio seu. Crie a chave em resend.com e verifique o domínio lá.
            </p>
            <CredenciaisServico campos={[{ service: "resend", label: "Chave de API do Resend", secreto: true, placeholder: "re_..." }]} testIdPrefix="integration-resend" mensagemSalvo="Chave do Resend salva." />
            <div className={s.acoes}>
              <ApiKeyTutorialDialog service="resend" />
            </div>
          </div>
          <div className={s.subsecao} data-testid="integration-gmail-setup">
            <p className={s.subtitulo}>Gmail: conta conectada</p>
            <GmailSetup conectado={!!email} />
          </div>
          <div className={s.subsecao}>
            <div className={s.acoes}>
              <BotaoLink
                to="/settings/email"
                variante="contorno"
                tamanho="compacto"
                iconeDepois={<ArrowRight size={16} strokeWidth={1.5} />}
                data-testid="integration-gmail-open"
              >
                Remetente, domínio e teste de envio em E-mail
              </BotaoLink>
            </div>
          </div>
        </div>
      </IntegrationCard>

      <IntegrationCard
        icon={CalendarCheck2}
        title="Agendamento: Cal.com"
        purpose="A IA oferece seu link de reunião e cada agendamento confirmado vira atividade no CRM."
        recomendacao="recomendado"
        status={temLinkCalcom ? "ok" : "ausente"}
        statusLabel={temLinkCalcom ? "Configurado" : "Não configurado"}
        abrirPorPadrao={alvo === "calcom"}
        testId="integration-calcom"
      >
        <CalcomSettings />
      </IntegrationCard>

      <IntegrationCard
        icon={CalendarDays}
        title="Calendário: Nylas (Google Calendar e Outlook)"
        purpose="Cada pessoa conecta o próprio calendário; as reuniões da IA entram nele e horários ocupados ficam indisponíveis."
        recomendacao="recomendado"
        status={nylasPronto ? "ok" : "ausente"}
        statusLabel={nylasPronto ? "Credenciais cadastradas" : "Não configurado"}
        abrirPorPadrao={alvo === "nylas"}
        testId="integration-nylas"
      >
        <div className={s.corpo}>
          <p className={s.texto}>
            No painel do Nylas, crie um aplicativo, cadastre o endereço de retorno abaixo (o campo Callback URI) e copie
            o Client ID e a API Key.
          </p>
          <EnderecoParaCopiar
            id="nylas-callback"
            rotulo="Endereço de retorno"
            valor={CALLBACK_NYLAS}
            copiado="Endereço copiado. Cole no painel do Nylas."
            testId="integration-nylas-callback"
          />
          <CredenciaisServico
            campos={[
              { service: "nylas_client_id", label: "Client ID" },
              { service: "nylas_api_key", label: "API Key", secreto: true },
            ]}
            testIdPrefix="integration-nylas"
            mensagemSalvo="Credenciais do Nylas salvas."
          />
          <div className={s.acoes}>
            <BotaoLink
              to="/settings/agenda"
              variante="contorno"
              tamanho="compacto"
              iconeDepois={<ArrowRight size={16} strokeWidth={1.5} />}
              data-testid="integrations-goto-agenda"
            >
              Conectar meu calendário em Agenda
            </BotaoLink>
          </div>
        </div>
      </IntegrationCard>

      <IntegrationCard
        icon={Plug}
        title="Conectividade ERP"
        purpose="Mantém contatos, negócios e pedidos em sincronia com seu sistema de gestão, nos dois sentidos."
        recomendacao="opcional"
        status={erp?.is_active ? "ok" : "ausente"}
        statusLabel={erp?.is_active ? "Ativo" : "Desativado"}
        abrirPorPadrao={alvo === "erp"}
        inteira
        testId="integration-erp"
        headerAction={
          <Switch
            aria-label="Ativar a integração ERP"
            checked={!!erp?.is_active}
            onCheckedChange={alternarErp}
            data-testid="erp-ativo-header"
          />
        }
      >
        <ErpSettings />
      </IntegrationCard>

      <IntegrationCard
        icon={Database}
        title="Salesforce: app conectado"
        purpose="Credenciais do Connected App para trazer contas, contatos e oportunidades do Salesforce na migração."
        recomendacao="opcional"
        status={salesforcePronto ? "ok" : "ausente"}
        statusLabel={salesforcePronto ? "Credenciais cadastradas" : "Não configurado"}
        abrirPorPadrao={alvo === "salesforce"}
        // Inteiro como o ERP e os Webhooks, entre os dois: os três técnicos e opcionais
        // ficam seguidos, e a grade não fica com o buraco de meia coluna ao lado dele.
        inteira
        testId="integration-salesforce"
      >
        <div className={s.corpo}>
          <p className={s.texto}>
            No Connected App do Salesforce, cadastre o endereço de retorno abaixo (o campo Callback URL) e copie o
            Consumer Key e o Consumer Secret. HubSpot, Pipedrive, RD Station, Agendor e Kommo usam o token direto na
            tela de importação.
          </p>
          <EnderecoParaCopiar
            id="salesforce-callback"
            rotulo="Endereço de retorno"
            valor={CALLBACK_SALESFORCE}
            copiado="Endereço copiado. Cole no Connected App do Salesforce."
            testId="integration-salesforce-callback"
          />
          <CredenciaisServico
            campos={[
              { service: "salesforce_client_id", label: "Consumer Key" },
              { service: "salesforce_client_secret", label: "Consumer Secret", secreto: true },
            ]}
            testIdPrefix="integration-salesforce"
            mensagemSalvo="Credenciais do Salesforce salvas. Agora autorize a conta na importação."
          />
          <div className={s.acoes}>
            <BotaoLink
              to="/settings/importacao?secao=crm"
              variante="contorno"
              tamanho="compacto"
              iconeDepois={<ArrowRight size={16} strokeWidth={1.5} />}
              data-testid="integrations-goto-crm"
            >
              Autorizar em Importação › Outro CRM
            </BotaoLink>
          </div>
        </div>
      </IntegrationCard>

      <IntegrationCard
        icon={Webhook}
        title="Webhooks: outras soluções, n8n e Make"
        purpose="Conecta o CRM a qualquer sistema: envia os eventos do CRM e recebe leads, contratos, pagamentos e agendamentos."
        recomendacao="opcional"
        status={totalWebhooks > 0 ? "ok" : "ausente"}
        statusLabel={totalWebhooks === 0 ? "Nenhuma conexão" : totalWebhooks === 1 ? "1 conexão ativa" : `${totalWebhooks} conexões ativas`}
        abrirPorPadrao={alvo === "webhooks"}
        inteira
        testId="integration-webhooks"
      >
        <WebhooksSettings />
      </IntegrationCard>

      <div className={s.inteira}>
        <ApiKeysList nomesDosSistemas={nomesDosSistemas} />
      </div>
    </div>
  );
}
