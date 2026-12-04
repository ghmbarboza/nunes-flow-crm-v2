import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AreaTexto, Botao, Campo, Cartao, Estado } from "@/components/via";
import { useAuth } from "@/hooks/useAuth";
import { useElevenLabsVoices } from "@/hooks/useElevenLabsVoices";
import { useSaveVoiceAgent, useVoiceAction, type VoiceAgentPublico, type VoiceStatus } from "@/hooks/useVoz";
import { avisarErro, dataEHora } from "./formato";
import { ESCOLHA, s } from "./estilos";
import { CampoDeEscolha, TopoDoBloco } from "./pecas";

const SEM_VOZ = "__default__";

function doAgente(agente: VoiceAgentPublico) {
  return {
    voice_id: agente.voice_id ?? "",
    first_message: agente.first_message,
    max_duration_seconds: agente.max_duration_seconds,
    prompt_extra: agente.prompt_extra ?? "",
  };
}

function EstadoDoAgente({ agente }: { agente: VoiceAgentPublico }) {
  if (agente.last_error) return <Estado tom="erro" rotulo={`Erro: ${agente.last_error}`} />;
  if (agente.synced_at) return <Estado tom="sucesso" rotulo={`Sincronizado em ${dataEHora(agente.synced_at)}`} />;
  return <Estado tom="neutro" rotulo="Ainda não sincronizado" />;
}

/**
 * O que é só da voz: a voz, a primeira frase, a duração e instruções extras. O resto
 * (personalidade, base de conhecimento, agenda) vem de Configurações > IA.
 * Os avisos ficam: salvar e sincronizar não mudam nada à vista no formulário.
 */
export function AgenteDeVoz({ status }: { status: VoiceStatus }) {
  const { isAdmin } = useAuth();
  const salvar = useSaveVoiceAgent();
  const acao = useVoiceAction();
  const { data: vozes } = useElevenLabsVoices();
  const [form, setForm] = useState(() => doAgente(status.agent));
  useEffect(() => setForm(doAgente(status.agent)), [status.agent]);
  const listaVozes = (vozes ?? []) as { voice_id: string; name: string }[];

  const gravar = async () => {
    try {
      await salvar.mutateAsync({
        voice_id: form.voice_id || null,
        first_message: form.first_message,
        max_duration_seconds: form.max_duration_seconds,
        prompt_extra: form.prompt_extra || null,
      });
      toast.success("Agente salvo. Sincronize para valer nas ligações.");
    } catch (e) {
      avisarErro("Não foi possível salvar o agente.", e);
    }
  };

  const sincronizar = async () => {
    try {
      await acao.mutateAsync({ action: "agent_sync" });
      toast.success("Agente sincronizado no ElevenLabs.");
    } catch (e) {
      avisarErro("Não foi possível sincronizar o agente.", e);
    }
  };

  return (
    <Cartao ariaLabelledby="voz-agente-titulo" data-testid="voz-agente">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <TopoDoBloco
          id="voz-agente-titulo"
          titulo="Agente de voz"
          apoio={
            <>
              Usa a personalidade, a base de conhecimento e a agenda de{" "}
              <Link to="/settings/ia" className={s.link}>Configurações &gt; IA</Link>. Aqui fica só o que é da voz.
            </>
          }
        />
        <span data-testid="voz-agente-status">
          <EstadoDoAgente agente={status.agent} />
        </span>
      </div>

      <div className={s.grade} data-colunas="2">
        <CampoDeEscolha id="voz-agente-voz" rotulo="Voz">
          <Select
            value={form.voice_id || SEM_VOZ}
            onValueChange={(v) => setForm({ ...form, voice_id: v === SEM_VOZ ? "" : v })}
            disabled={!isAdmin}
          >
            <SelectTrigger id="voz-agente-voz" className={ESCOLHA} aria-label="Voz" data-testid="voz-agente-voz">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SEM_VOZ}>Voz padrão</SelectItem>
              {listaVozes.map((v) => <SelectItem key={v.voice_id} value={v.voice_id}>{v.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </CampoDeEscolha>
        <Campo
          id="voz-agente-duracao"
          rotulo="Duração máxima da ligação (segundos)"
          type="number"
          inputMode="numeric"
          min={60}
          max={1800}
          value={form.max_duration_seconds}
          onChange={(e) => setForm({ ...form, max_duration_seconds: Number(e.target.value) || 600 })}
          disabled={!isAdmin}
        />
      </div>

      <Campo
        id="voz-agente-abertura"
        rotulo="Primeira frase ao atender ou ao ligar"
        value={form.first_message}
        onChange={(e) => setForm({ ...form, first_message: e.target.value })}
        dica={<>Pode usar {"{{agent_name}}"}, {"{{company_name}}"}, {"{{lead_name}}"} e {"{{call_purpose}}"}.</>}
        disabled={!isAdmin}
        data-testid="voz-agente-abertura"
      />

      <AreaTexto
        id="voz-agente-extra"
        rotulo="Instruções extras só para a voz (opcional)"
        linhas={3}
        value={form.prompt_extra}
        onChange={(e) => setForm({ ...form, prompt_extra: e.target.value })}
        placeholder="Ex.: se a pessoa estiver dirigindo, ofereça ligar depois."
        disabled={!isAdmin}
      />

      {isAdmin ? (
        <div className={s.botoes}>
          <Botao onClick={gravar} carregando={salvar.isPending} data-testid="voz-agente-salvar">
            Salvar
          </Botao>
          <Botao
            variante="contorno"
            icone={<RefreshCw size={18} strokeWidth={1.75} />}
            onClick={sincronizar}
            carregando={acao.isPending}
            disabled={!status.credentials.ok}
            data-testid="voz-agente-sync"
          >
            Sincronizar no ElevenLabs
          </Botao>
        </div>
      ) : (
        <p className={s.apoio}>Só um administrador muda o agente de voz.</p>
      )}
    </Cartao>
  );
}
