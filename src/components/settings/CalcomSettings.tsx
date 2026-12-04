import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ExternalLink } from "lucide-react";
import { Botao, Campo, Esqueleto } from "@/components/via";
import { Checkbox } from "@/components/ui/checkbox";
import { ApiKeyTutorialDialog } from "@/components/settings/ApiKeyTutorialDialog";
import { DesconectarIntegracao } from "@/components/settings/DesconectarIntegracao";
import { EnderecoParaCopiar } from "@/components/settings/integracoes/EnderecoParaCopiar";
import { ErroDeLeitura } from "@/components/settings/integracoes/ErroDeLeitura";
import { s } from "@/components/settings/integracoes/estilos";
import { useOrgId } from "@/hooks/useOrgId";
import { CALCOM_DEFAULTS, useCalcomConfig, useSaveCalcomConfig, type CalcomConfig } from "@/hooks/useCalcom";

/** As escolhas de "quando um agendamento for confirmado", com o valor gravado de sempre. */
const AO_CONFIRMAR: { campo: "create_activity" | "link_deal" | "notify_agent"; rotulo: string; testId?: string }[] = [
  { campo: "create_activity", rotulo: "Criar atividade no CRM (tipo: Reunião)", testId: "calcom-create-activity" },
  { campo: "link_deal", rotulo: "Vincular ao negócio ativo do contato" },
  { campo: "notify_agent", rotulo: "Notificar o atendente responsável" },
];

/**
 * Configurações > Integrações > Agendamento (Cal.com), da Parte 11 do Sprint 10A.
 *
 * O link é oferecido pela IA nas conversas; o aviso de agendamento (o webhook,
 * colado no Cal.com) transforma cada agendamento confirmado em atividade no CRM.
 */
export default function CalcomSettings() {
  const orgId = useOrgId();
  const { data, isLoading, isError, isFetching, refetch } = useCalcomConfig();
  const salvar = useSaveCalcomConfig();

  const [form, setForm] = useState<CalcomConfig>(CALCOM_DEFAULTS);

  useEffect(() => {
    if (data) setForm(data.config);
  }, [data]);

  // O ?org= identifica a organização: a URL da function é uma só para todas.
  const webhookUrl = orgId
    ? `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/calcom-webhook?org=${orgId}`
    : "";
  // "Remover integração" olha o link salvo, não o que está sendo digitado: um link
  // ainda não salvo não tem o que remover.
  const linkSalvo = !!data?.config.scheduling_link?.trim();

  const testarLink = () => {
    const link = form.scheduling_link.trim();
    if (!link) {
      toast.error("Informe o link de agendamento primeiro.");
      return;
    }
    window.open(link.startsWith("http") ? link : `https://${link}`, "_blank", "noopener");
  };

  // Um formulário que só salva: o aviso de sucesso fica.
  const submeter = async () => {
    try {
      await salvar.mutateAsync(form);
      toast.success("Integração de agendamento salva.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  };

  // O link some do campo e o estado do cartão muda na hora: só o erro avisa, e relança
  // para a confirmação ficar aberta.
  const removerCalcom = async () => {
    try {
      // Só o link some: as preferências de "o que fazer ao confirmar" ficam
      // como estavam, para reconectar não exigir reconfigurar tudo.
      await salvar.mutateAsync({ ...form, scheduling_link: "" });
      setForm((f) => ({ ...f, scheduling_link: "" }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível remover.");
      throw e;
    }
  };

  if (isLoading) {
    return (
      <div role="status" aria-label="Carregando o agendamento">
        <Esqueleto forma="bloco" altura={160} raio="item" />
      </div>
    );
  }

  // Sem ler o que está salvo, o formulário viria com o padrão, e "Salvar" apagaria o link e
  // trocaria a chave secreta. `null` é "nada salvo ainda" (pode configurar); `undefined` com
  // erro é a leitura que falhou.
  if (isError && data === undefined) {
    return (
      <ErroDeLeitura titulo="Não foi possível carregar o agendamento" tentando={isFetching} aoTentarDeNovo={() => void refetch()}>
        Tente de novo para ver e mudar o que está salvo.
      </ErroDeLeitura>
    );
  }

  return (
    <div className={s.corpo}>
      {/* Mesma ajuda das outras integrações: o link sozinho não basta, é o aviso
          de agendamento que faz a reunião virar atividade no CRM. */}
      <div className={s.acoes}>
        <ApiKeyTutorialDialog service="calcom" />
      </div>

      <div className={s.campoComAcao}>
        <Campo
          id="calcom-link"
          rotulo="Link de agendamento"
          placeholder="https://cal.com/seu-usuario/reuniao-30min"
          value={form.scheduling_link}
          onChange={(e) => setForm({ ...form, scheduling_link: e.target.value })}
          data-testid="calcom-link"
        />
        <Botao variante="contorno" icone={<ExternalLink size={18} strokeWidth={1.5} />} onClick={testarLink}>
          Testar link
        </Botao>
      </div>

      <EnderecoParaCopiar
        id="calcom-webhook"
        rotulo="Endereço do aviso de agendamento"
        valor={webhookUrl}
        dica={'No Cal.com, abra Configurações › Desenvolvedor › Webhooks, crie um novo com este endereço e marque o evento de reserva criada ("Booking created").'}
        copiado="Endereço copiado. Cole no Cal.com."
      />

      {data?.config.webhook_secret ? (
        <EnderecoParaCopiar
          id="calcom-secret"
          rotulo="Chave secreta do aviso"
          valor={data.config.webhook_secret}
          dica="Cole no campo da chave secreta, no mesmo aviso do Cal.com. Sem ela, o CRM recusa os agendamentos: é assim que ele confere que o aviso veio mesmo do Cal.com."
          copiado="Chave secreta copiada. Cole no Cal.com."
          testId="calcom-secret"
        />
      ) : (
        <p className={s.nota}>
          A chave secreta do aviso nasce quando você salva o agendamento. Sem ela no Cal.com, o CRM
          recusa os agendamentos.
        </p>
      )}

      <fieldset className={s.grupo}>
        <legend>Quando um agendamento for confirmado</legend>
        {AO_CONFIRMAR.map(({ campo, rotulo, testId }) => (
          <label key={campo} className={s.marcar} htmlFor={`calcom-${campo}`}>
            <Checkbox
              id={`calcom-${campo}`}
              checked={form[campo]}
              onCheckedChange={(v) => setForm({ ...form, [campo]: v === true })}
              data-testid={testId}
            />
            {rotulo}
          </label>
        ))}
      </fieldset>

      <div className={s.fim}>
        {linkSalvo && (
          <DesconectarIntegracao
            titulo="Remover o agendamento pelo Cal.com?"
            consequencia="A IA deixa de oferecer o link de reunião nas conversas e novos agendamentos não viram atividade no CRM. As reuniões já registradas continuam no histórico, e o aviso segue cadastrado no Cal.com. Para voltar, basta salvar o link de novo."
            rotulo="Remover integração"
            onConfirmar={removerCalcom}
            disabled={salvar.isPending}
            // A mesma altura do "Salvar agendamento", ao lado.
            tamanho="padrao"
            testId="desconectar-calcom"
          />
        )}
        <Botao onClick={submeter} carregando={salvar.isPending} data-testid="calcom-salvar">
          Salvar agendamento
        </Botao>
      </div>
    </div>
  );
}
