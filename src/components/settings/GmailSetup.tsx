import { useState } from "react";
import { toast } from "sonner";
import { Botao, Campo, CampoSenha, Estado } from "@/components/via";
import { ApiKeyTutorialDialog } from "@/components/settings/ApiKeyTutorialDialog";
import { useOrgApiKey, useSaveOrgApiKey } from "@/hooks/useOrgApiKey";
import {
  useConnectGmail, useDisconnectGmail, useEmailConnection,
} from "@/hooks/useEmailConnection";
import { DesconectarIntegracao } from "@/components/settings/DesconectarIntegracao";
import { EnderecoParaCopiar } from "@/components/settings/integracoes/EnderecoParaCopiar";
import { s } from "@/components/settings/integracoes/estilos";

/**
 * Configuração do Gmail dentro de Integrações.
 *
 * Antes, este card só empurrava para o Inbox, e lá o botão "Conectar Gmail"
 * respondia "GOOGLE_CLIENT_ID não configurado": um ciclo sem saída, porque a
 * credencial só existia como secret do Supabase e não havia onde informá-la.
 *
 * Segue o mesmo desenho das outras integrações: campo, tutorial passo a passo e
 * a confirmação de que está configurado.
 */
export function GmailSetup({ conectado }: { conectado: boolean }) {
  const { data: temClientId } = useOrgApiKey("google_client_id");
  const { data: temSecret } = useOrgApiKey("google_client_secret");
  const salvarClientId = useSaveOrgApiKey("google_client_id");
  const salvarSecret = useSaveOrgApiKey("google_client_secret");
  const conectar = useConnectGmail();
  const desconectar = useDisconnectGmail();
  const { data: conexao } = useEmailConnection();

  // A conta sai da tela na hora (o estado e o botão mudam): só o erro avisa, e relança
  // para a confirmação ficar aberta.
  const desconectarConta = async () => {
    if (!conexao?.id) return;
    try {
      await desconectar.mutateAsync(conexao.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível desconectar.");
      throw e;
    }
  };

  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");

  const pronto = !!temClientId && !!temSecret;
  const redirectUri = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/gmail-oauth-callback`;
  const salvando = salvarClientId.isPending || salvarSecret.isPending;

  const salvar = async () => {
    try {
      if (clientId.trim()) await salvarClientId.mutateAsync(clientId);
      if (secret.trim()) await salvarSecret.mutateAsync(secret);
      setClientId("");
      setSecret("");
      toast.success("Credenciais salvas. Agora conecte a conta do Gmail.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  return (
    <div className={s.corpo}>
      {conectado ? (
        <div className={s.parte}>
          <Estado tom="sucesso" rotulo="Conta de e-mail conectada" />
          <p className={s.texto}>As conversas aparecem em E-mail.</p>
        </div>
      ) : (
        <p className={s.texto}>
          São dois passos: cadastrar as credenciais do Google (uma vez, por
          empresa) e depois autorizar a conta de e-mail.
        </p>
      )}

      <div className={s.grade} data-colunas="2">
        <Campo
          id="google-client-id"
          rotulo="Client ID"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          placeholder={temClientId ? "•••••" : "000000-xxxx.apps.googleusercontent.com"}
          dica={temClientId ? "Salvo. Deixe vazio para manter." : undefined}
          autoComplete="off"
          data-testid="gmail-client-id"
        />
        <CampoSenha
          id="google-client-secret"
          rotulo="Client Secret"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder={temSecret ? "•••••" : "GOCSPX-…"}
          dica={temSecret ? "Salvo. Deixe vazio para manter." : undefined}
          autoComplete="off"
          rotuloMostrar="Mostrar o Client Secret"
          rotuloOcultar="Ocultar o Client Secret"
          data-testid="gmail-client-secret"
        />
      </div>

      {/* O endereço precisa bater letra a letra com o cadastrado no Google, e
          digitá-lo à mão é a fonte mais comum de erro na autorização. */}
      <EnderecoParaCopiar
        id="gmail-redirect"
        rotulo="Endereço de retorno"
        valor={redirectUri}
        dica="Cole este endereço no Google Cloud Console, em URIs de redirecionamento autorizados."
        copiado="Endereço copiado. Cole no Google Cloud Console."
        testId="gmail-redirect"
      />

      <div className={s.acoes}>
        <ApiKeyTutorialDialog service="google_client_id" />
        <Botao
          variante="contorno"
          tamanho="compacto"
          onClick={salvar}
          disabled={!clientId.trim() && !secret.trim()}
          carregando={salvando}
          data-testid="gmail-salvar-credenciais"
        >
          Salvar credenciais
        </Botao>
        <Botao
          tamanho="compacto"
          onClick={() =>
            conectar.mutate(undefined, {
              onError: (e) =>
                toast.error(e instanceof Error ? e.message : "Não foi possível conectar."),
            })
          }
          disabled={!pronto}
          carregando={conectar.isPending}
          data-testid="gmail-conectar"
        >
          {conectar.isPending ? "Abrindo o Google…" : conectado ? "Reconectar conta" : "Conectar conta do Gmail"}
        </Botao>
      </div>

      {!pronto && (
        <p className={s.nota}>
          Cadastre as duas credenciais para liberar a conexão da conta.
        </p>
      )}

      {conectado && (
        <div className={s.acoes}>
          <DesconectarIntegracao
            titulo="Desconectar a conta do Gmail?"
            consequencia="Os e-mails param de ser sincronizados e você deixa de responder pelo CRM. As mensagens já sincronizadas continuam no histórico do contato, e as credenciais ficam salvas. Reconectar é um clique."
            rotulo="Desconectar conta"
            onConfirmar={desconectarConta}
            disabled={desconectar.isPending}
            testId="desconectar-gmail"
          />
        </div>
      )}
    </div>
  );
}
