import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Cartao, CartaoTopo } from "@/components/via";
import DemonstrationSettings from "./DemonstrationSettings";
import KitInicialSettings from "./KitInicialSettings";
import OnboardingSettings from "./OnboardingSettings";
import SeuCRMSettings from "./SeuCRMSettings";
import { s } from "./primeiros-passos/estilos";

// Link de verdade (abre na mesma aba; mostra o endereço e dá para abrir em outra), navy e sublinhado; o hover
// engrossa a linha, porque o `a:hover` global só sublinha o que já está sublinhado.
const CLASSE_DO_LINK =
  "font-medium text-[color:var(--via-tinta)] underline underline-offset-2 hover:decoration-2";

/**
 * Uma seção da página: um cartão do kit com o título em h2 (o h1 é o da moldura). O `id`
 * é a âncora (`#kit`, `#demonstracao`) e vai no `data-testid` (`settings-secao-<id>`).
 * O miolo não abre outro cartão: bloco interno é `tom="canvas"`.
 */
function Secao({
  id,
  titulo,
  descricao,
  className,
  children,
}: {
  id: string;
  titulo: string;
  descricao: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Cartao id={id} ariaLabelledby={`${id}-titulo`} className={className} data-testid={`settings-secao-${id}`}>
      <CartaoTopo id={`${id}-titulo`} nivel={2} titulo={titulo} apoio={descricao} />
      {children}
    </Cartao>
  );
}

/**
 * Primeiros passos (/settings/inicio): o CRM planejado (objetivo, menu e tela inicial),
 * refazer a conversa, o kit inicial, os extras que a conversa deixa para cá (voz, Gmail)
 * e os dados de demonstração (`#demonstracao`). Item só de administrador.
 */
export default function PrimeirosPassosSettings() {
  return (
    <div className={s.secoes}>
      {/* Com o planejador aberto, esta seção deixa de ser caixa (secaoDoCrm, no CSS). */}
      <Secao
        id="seu-crm"
        titulo="O seu CRM"
        descricao="Para que a empresa usa o CRM, as áreas do menu e a tela que abre primeiro."
        className={s.secaoDoCrm}
      >
        <SeuCRMSettings />
      </Secao>
      <Secao id="onboarding" titulo="Refazer os primeiros passos" descricao="Reabre do começo, já sabendo o que você contou.">
        <OnboardingSettings />
      </Secao>
      <Secao id="kit" titulo="Kit inicial" descricao="Automações, follow-up, sequências e modelos montados pela IA com a cara da sua empresa.">
        <KitInicialSettings />
      </Secao>
      <Secao id="extras" titulo="Extras da atendente" descricao="O que a conversa de configuração deixa para cá.">
        <ul className={s.lista} data-testid="settings-extras">
          <li>
            <Link to="/settings/ia#voz-da-agente" className={CLASSE_DO_LINK}>Voz da atendente</Link>
            <span className={s.apoio}>: responder em áudio pelo ElevenLabs, em Configurações › IA.</span>
          </li>
          <li>
            <Link to="/settings/integrations" className={CLASSE_DO_LINK}>E-mails do Gmail</Link>
            <span className={s.apoio}>: trazer os e-mails para o histórico dos contatos, em Configurações › Integrações.</span>
          </li>
        </ul>
      </Secao>
      <Secao
        id="demonstracao"
        titulo="Dados de demonstração"
        descricao="Dados fictícios para ver a plataforma funcionando antes de usar com dados reais. Podem ser removidos a qualquer momento."
      >
        <DemonstrationSettings />
      </Secao>
    </div>
  );
}
