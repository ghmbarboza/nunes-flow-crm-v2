import { BrainCircuit } from "lucide-react";
import { MODELO_DAS_RESPOSTAS } from "@/lib/chaveDaIA";
import { IntegrationCard } from "@/components/settings/IntegrationCard";
import { ApiKeyTutorialDialog } from "@/components/settings/ApiKeyTutorialDialog";
import {
  CredenciaisServico, useCredenciaisCadastradas, type CampoCredencial,
} from "@/components/settings/CredenciaisServico";
import { s } from "@/components/settings/integracoes/estilos";

// Mesma ordem de preferência do servidor (SERVICOS_DE_IA em
// supabase/functions/_shared/ai.ts): a primeira chave cadastrada é a usada.
const PROVEDORES: Array<CampoCredencial & { nome: string }> = [
  { service: "anthropic", nome: "Anthropic (Claude)", label: "Chave da Anthropic (Claude)", secreto: true, placeholder: "sk-ant-..." },
  { service: "openai", nome: "OpenAI (GPT)", label: "Chave da OpenAI (GPT)", secreto: true, placeholder: "sk-..." },
  { service: "gemini", nome: "Google (Gemini)", label: "Chave do Google (Gemini)", secreto: true, placeholder: "AIza..." },
];
const SERVICOS = PROVEDORES.map((p) => p.service);

/**
 * Configurações > Integrações > Inteligência artificial.
 *
 * Sem chave própria, a IA roda pela plataforma. Com chave própria, ela vem
 * primeiro e a plataforma fica de reserva: se o provedor falhar, a resposta
 * sai pelo próximo da fila.
 */
export function ProvedoresIACard({ abrirPorPadrao }: { abrirPorPadrao: boolean }) {
  const { data: cadastradas } = useCredenciaisCadastradas(SERVICOS);
  const emUso = PROVEDORES.filter((p) => cadastradas?.[p.service]);
  const fila = [...emUso.map((p) => p.nome), "IA da plataforma (reserva)"];

  return (
    <IntegrationCard
      icon={BrainCircuit}
      title="IA: provedor e reserva"
      purpose="Qual IA responde seus clientes. Com a sua chave da Anthropic, é o Claude; a IA da plataforma fica de reserva."
      recomendacao="opcional"
      status="ok"
      statusLabel={emUso.length > 0 ? `Chave própria: ${emUso.map((p) => p.nome).join(", ")}` : "IA da plataforma"}
      abrirPorPadrao={abrirPorPadrao}
      testId="integration-ia"
    >
      <div className={s.corpo}>
        <p className={s.texto}>
          A IA já funciona sem configurar nada. Com a chave da Anthropic, as respostas saem pelo{" "}
          {MODELO_DAS_RESPOSTAS}, e o uso é cobrado pela Anthropic, na sua conta. Quando o provedor
          falha, fica sem crédito ou atinge o limite, a resposta sai pelo próximo da lista, para o
          atendimento não parar.
        </p>
        <div className={s.fila} data-testid="integration-ia-fila">
          <p className={s.subtitulo} id="integration-ia-fila-titulo">Ordem de uso hoje</p>
          <ol className={s.lista} aria-labelledby="integration-ia-fila-titulo">
            {fila.map((nome) => <li key={nome}>{nome}</li>)}
          </ol>
        </div>
        <CredenciaisServico campos={PROVEDORES} testIdPrefix="integration-ia" mensagemSalvo="Chave de IA guardada no cofre." />
        <div className={s.acoes}>
          {PROVEDORES.map((p) => <ApiKeyTutorialDialog key={p.service} service={p.service} rotulo={`Como obter a chave: ${p.nome}`} />)}
        </div>
        <p className={s.nota}>
          A chave da Anthropic é conferida na hora de guardar.
        </p>
        <p className={s.nota}>
          O uso da chave própria é cobrado pelo provedor, na sua conta. Para remover uma chave, use a
          lista de chaves no fim desta página.
        </p>
      </div>
    </IntegrationCard>
  );
}
