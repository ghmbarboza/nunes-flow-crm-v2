import { Cartao, CartaoTopo } from "@/components/via";
import PipelineSettings from "@/components/settings/PipelineSettings";
import { HistoricoSettings } from "@/components/settings/HistoricoSettings";
import { NegocioAutomaticoSwitch } from "@/components/settings/NegocioAutomaticoSwitch";
import { s } from "./funil/estilos";

/**
 * Configurações > Funil. Era a seção "Funil" de Automações: ganhou item próprio
 * no menu de Configurações, na seção Vendas. O link antigo
 * (`/settings/automations?secao=funil`) redireciona para cá.
 *
 * O conteúdo começa nas seções (o título é da página do item). As duas primeiras são
 * cartões com interruptores; as etapas são uma lista, e a Tabela já vira cartão no
 * celular: a seção delas fica sem caixa, para não ter cartão dentro de cartão.
 */
export default function FunilSettings() {
  return (
    <div className={s.secoes} data-testid="settings-funil">
      <Cartao ariaLabelledby="funil-entrada-titulo" data-testid="funil-entrada">
        <CartaoTopo
          id="funil-entrada-titulo"
          nivel={2}
          titulo="Entrada no funil"
          apoio="O que acontece quando uma conversa nova chega pelo atendimento."
        />
        <NegocioAutomaticoSwitch />
      </Cartao>
      <Cartao ariaLabelledby="funil-historico-titulo" data-testid="funil-historico">
        <CartaoTopo
          id="funil-historico-titulo"
          nivel={2}
          titulo="Histórico automático"
          apoio="O que entra sozinho na linha do tempo do negócio e do contato, e por quem."
        />
        <HistoricoSettings />
      </Cartao>
      <section className={s.secaoDeLista} aria-labelledby="funil-etapas-titulo" data-testid="funil-etapas">
        <CartaoTopo
          id="funil-etapas-titulo"
          nivel={2}
          titulo="Etapas do funil"
          apoio="Crie, renomeie, reordene e exclua etapas, e defina o que acontece quando um negócio entra em cada uma."
        />
        <PipelineSettings />
      </section>
    </div>
  );
}
