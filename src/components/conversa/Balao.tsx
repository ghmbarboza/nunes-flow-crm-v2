import type { ReactNode } from "react";
import { s } from "./estilos";

/** Quem fala: a assistente (à esquerda, balão branco) ou a pessoa (à direita, navy). */
export type Autor = "plataforma" | "voce";

/**
 * O mínimo que uma mensagem precisa para ser mostrada. Cada conversa tem a sua
 * (com o seu tipo de conteúdo rico); a lista só lê estes campos.
 */
export interface MensagemDaConversa {
  id: string;
  de: Autor;
  texto?: string;
  /** Conteúdo além de texto. O `tipo` vira o test id do balão (`conversa-conteudo-<tipo>`). */
  conteudo?: { tipo: string };
  /** O que a pessoa vê junto: as falas desde a última resposta, mais a resposta. */
  grupo: string;
}

/**
 * Um balão. `turno` = o primeiro do turno (quem fala mudou): ganha a pontinha e
 * 14 px acima. Sem `children`, mostra o texto; com `children`, o conteúdo rico
 * vem de quem chama (o onboarding e a conexão têm conteúdos diferentes).
 */
export function Balao({ de, turno, texto, testid, children }: {
  de: Autor;
  turno: boolean;
  texto?: string;
  /** Test id da caixa do balão (o do conteúdo rico). */
  testid?: string;
  children?: ReactNode;
}) {
  const quem = de === "voce" ? "Você: " : "Assistente: ";
  return (
    <div className={s.msg} data-de={de} data-turno={turno || undefined} data-testid={testid}>
      <span className={s.sr}>{quem}</span>
      {children === undefined ? <BolhaDeTexto de={de}>{texto}</BolhaDeTexto> : children}
    </div>
  );
}

/** O balão de texto puro, no formato do WhatsApp. */
export function BolhaDeTexto({ de, children, testid }: { de: Autor; children: ReactNode; testid?: string }) {
  return (
    <p className={`${s.bolha} ${s.texto}`} data-testid={testid ?? (de === "voce" ? "conversa-resposta" : "conversa-fala")}>
      {children}
    </p>
  );
}
