import type { CSSProperties } from "react";
import { Aviso, BotaoLink } from "@/components/via";
import { ondeParou, type OndeParou } from "@/components/setup/fase";
import { useAuth } from "@/hooks/useAuth";
import { useOrganization, useSetupProgress } from "@/hooks/useSetup";

/**
 * O aviso do onboarding que não terminou, no topo do Dashboard
 * (docs/spec-onboarding-aviso-e-passos.md): só para o administrador, com o
 * passo onde ele parou e o caminho de volta. Some sozinho quando o onboarding
 * termina; não tem botão de fechar.
 */
export const TEXTOS_DO_AVISO_DO_ONBOARDING = {
  titulo: "Falta terminar a configuração inicial",
  acao: "Continuar configuração",
  parou: (o: OndeParou) => `Você parou no passo ${o.numero} de ${o.total}: ${o.rotulo}.`,
} as const;

/** Progresso que ainda não existe (`null`) vale como o do começo. */
const PROGRESSO_VAZIO = { completed_steps: [] as string[], current_step: null as string | null };

/**
 * Três camadas, de fora para dentro, porque o `useSetupProgress` cria a linha
 * do progresso quando ela não existe: só o administrador chega a ler a
 * organização, e só com o onboarding aberto chega a ler o progresso.
 */
export interface PropsAvisoDoOnboarding {
  /** A ordem na coreografia de entrada da tela (`--via-ordem`). */
  style?: CSSProperties;
}

export function AvisoDoOnboarding({ style }: PropsAvisoDoOnboarding = {}): JSX.Element | null {
  const { isAdmin } = useAuth();
  // O membro não consegue terminar o onboarding: nem consulta nada.
  if (!isAdmin) return null;
  return <AvisoSeAberto style={style} />;
}

function AvisoSeAberto({ style }: PropsAvisoDoOnboarding) {
  const { data: org } = useOrganization();
  // Carregando (ou sem organização), nada aparece, para não piscar.
  if (!org || org.setup_completed === true) return null;
  return <AvisoComOPasso style={style} />;
}

function AvisoComOPasso({ style }: PropsAvisoDoOnboarding) {
  const { data: progresso, error } = useSetupProgress();
  // Sem resposta ainda: nada. No react-query v5 o `isLoading` não serve aqui.
  if (progresso === undefined && !error) return null;
  // Só erro sem dado tira a frase (o passo seria um palpite). No v5, a releitura
  // que falha guarda o dado de antes e preenche o erro: aí a frase continua.
  const frase =
    progresso === undefined ? null : TEXTOS_DO_AVISO_DO_ONBOARDING.parou(ondeParou(progresso ?? PROGRESSO_VAZIO));
  return (
    // Fora da impressão: o PDF do painel não leva o aviso. A entrada fica aqui, no
    // elemento que monta: o aviso chega depois da tela, quando as leituras voltam.
    <div data-testid="aviso-onboarding" data-sem-impressao="" data-entrada="" style={style}>
      <Aviso
        tom="info"
        titulo={TEXTOS_DO_AVISO_DO_ONBOARDING.titulo}
        acao={
          <BotaoLink to="/setup" variante="contorno" tamanho="compacto" data-testid="aviso-onboarding-continuar">
            {TEXTOS_DO_AVISO_DO_ONBOARDING.acao}
          </BotaoLink>
        }
      >
        {frase}
      </Aviso>
    </div>
  );
}
