import type { ReactNode } from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import type { Classes } from "@/components/via";
import type { AbaDoNegocio } from "./resumo";
import estilos from "./AbasDoNegocio.module.css";

const s = estilos as Classes<"abas" | "lista" | "aba" | "contagem" | "painel">;

const ABAS: readonly { valor: AbaDoNegocio; rotulo: string }[] = [
  { valor: "visao", rotulo: "Visão geral" },
  { valor: "conversa", rotulo: "Conversa" },
  { valor: "atividades", rotulo: "Atividades" },
  { valor: "historico", rotulo: "Histórico" },
];

export interface PropsAbasDoNegocio {
  aba: AbaDoNegocio;
  aoMudar: (aba: AbaDoNegocio) => void;
  /** As atividades pendentes: o número ao lado de "Atividades" (some no zero). */
  pendentes: number;
  visao: ReactNode;
  conversa: ReactNode;
  atividades: ReactNode;
  historico: ReactNode;
}

/**
 * A área de trabalho do negócio, em abas. Só a aba aberta monta: a conversa (e o
 * "marcar como lida" dela) só acontece quando a pessoa abre a aba Conversa. A ativação
 * é manual: a seta só move o foco, e a aba abre no Enter ou no Espaço (com a automática,
 * passar pela Conversa com a seta já marcava a conversa como lida).
 */
export function AbasDoNegocio({ aba, aoMudar, pendentes, ...paineis }: PropsAbasDoNegocio) {
  return (
    <TabsPrimitive.Root
      value={aba}
      activationMode="manual"
      onValueChange={(valor) => aoMudar(valor as AbaDoNegocio)}
      className={s.abas}
      data-testid="negocio-abas"
    >
      <TabsPrimitive.List aria-label="O que ver no negócio" className={s.lista}>
        {ABAS.map(({ valor, rotulo }) => (
          <TabsPrimitive.Trigger key={valor} value={valor} className={s.aba} data-testid={`negocio-aba-${valor}`}>
            {rotulo}
            {valor === "atividades" && pendentes > 0 ? (
              <span className={s.contagem}>
                {pendentes}
                <span className="sr-only">{pendentes === 1 ? " pendente" : " pendentes"}</span>
              </span>
            ) : null}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      {ABAS.map(({ valor }) => (
        <TabsPrimitive.Content key={valor} value={valor} className={s.painel}>
          {paineis[valor]}
        </TabsPrimitive.Content>
      ))}
    </TabsPrimitive.Root>
  );
}
