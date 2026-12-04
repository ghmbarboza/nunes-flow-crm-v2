/**
 * As boas-vindas do painel sem conversa: o que o assistente faz, em ações, no lugar das
 * perguntas genéricas (docs/spec-assistente-convite.md).
 */
import { PEDIDO_DO_CONVITE } from "@/lib/assistente/convite";
import s from "./Assistente.module.css";

export interface AcaoDasBoasVindas {
  rotulo: string;
  /** O que vai para o assistente, como se a pessoa tivesse escrito. */
  pergunta: string;
}

export const TITULO_DAS_BOAS_VINDAS = "Oi, eu sou sua assistente. Posso fazer isto por você:";

/** A IA de atendimento é só de administrador: a proposta e a tela de IA são dele. */
export const ACOES_DE_ADMIN: readonly AcaoDasBoasVindas[] = [
  { rotulo: "Melhorar minha IA", pergunta: PEDIDO_DO_CONVITE },
  { rotulo: "Uma resposta da IA saiu errada", pergunta: "A IA respondeu errado um cliente" },
];

export const ACOES_DE_MEMBRO: readonly AcaoDasBoasVindas[] = [
  { rotulo: "Quem está esperando resposta?", pergunta: "Quem está esperando resposta?" },
  { rotulo: "Minhas tarefas de hoje", pergunta: "Quais são minhas tarefas de hoje?" },
  { rotulo: "Negócios parados há mais de 7 dias", pergunta: "Quais negócios estão parados há mais de 7 dias?" },
];

export interface PropsDasBoasVindas {
  admin: boolean;
  /** O assistente está respondendo: uma ação agora mandaria duas perguntas juntas. */
  desabilitado: boolean;
  /** Manda a pergunta da ação escolhida, como se a pessoa tivesse escrito. */
  aoEscolher: (pergunta: string) => void;
}

export function BoasVindas({ admin, desabilitado, aoEscolher }: PropsDasBoasVindas): JSX.Element {
  const acoes = admin ? ACOES_DE_ADMIN : ACOES_DE_MEMBRO;
  return (
    <div className={s.boas} data-testid="assistente-boas-vindas">
      <h3 className={s.saudacao}>{TITULO_DAS_BOAS_VINDAS}</h3>
      <div className={s.sugestoes} role="group" aria-label="O que a assistente faz">
        {acoes.map((acao) => (
          <button
            key={acao.rotulo}
            type="button"
            className={s.sugestao}
            disabled={desabilitado}
            onClick={() => aoEscolher(acao.pergunta)}
            data-testid="assistente-boas-vindas-acao"
          >
            {acao.rotulo}
          </button>
        ))}
      </div>
    </div>
  );
}
