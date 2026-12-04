import { useSearchParams } from "react-router-dom";
import { Segmentado } from "@/components/via";
import AutomationsSettings from "@/components/settings/AutomationsSettings";
import SequencesSettings from "@/components/settings/SequencesSettings";
import FollowupSettings from "@/components/settings/FollowupSettings";
import { s } from "@/components/settings/automacoes/estilos";

const SECOES = ["regras", "cadencias"] as const;
type Secao = (typeof SECOES)[number];

// O testid é o mesmo nas duas opções: os e2e e os testes acham cada uma pelo nome.
const OPCOES = [
  { valor: "regras", rotulo: "Regras", testId: "automations-section" },
  { valor: "cadencias", rotulo: "Cadências", testId: "automations-section" },
] as const;

/**
 * Configurações > Automações: tudo que roda sozinho. "Regras" (gatilho, condições e ações)
 * e "Cadências" (sequências de e-mail e follow-up de WhatsApp), num seletor à vista.
 * A parte vai no endereço (`?secao=regras|cadencias`): os links antigos, a Biblioteca e a
 * Ajuda abrem direto nela. O `?secao=funil` antigo é levado ao Funil pela `SettingsPage`;
 * qualquer outro valor abre em Regras.
 */
export default function AutomationsTab() {
  const [params, setParams] = useSearchParams();
  const alvo = params.get("secao");
  const secao: Secao = (SECOES as readonly string[]).includes(alvo ?? "") ? (alvo as Secao) : "regras";

  const trocar = (valor: Secao) => {
    const proximos = new URLSearchParams(params);
    proximos.set("secao", valor);
    setParams(proximos, { replace: true });
  };

  return (
    <div className={s.secoes} data-testid="settings-automacoes">
      <Segmentado<Secao>
        rotulo="Parte das automações"
        opcoes={OPCOES}
        valor={secao}
        aoMudar={trocar}
        className={s.seletor}
        testId="automations-secoes"
      />
      {secao === "regras" ? (
        <AutomationsSettings />
      ) : (
        <>
          <SequencesSettings />
          <FollowupSettings />
        </>
      )}
    </div>
  );
}
