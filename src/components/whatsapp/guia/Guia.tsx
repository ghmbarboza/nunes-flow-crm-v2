import type { ReactNode } from "react";
import { AlertTriangle, Check, CheckCircle2 } from "lucide-react";
import { Simbolo, type Classes } from "@/components/via";
import { AvatarAssistente } from "@/components/conversa/AvatarAssistente";
import estilos from "./Guia.module.css";

const s = estilos as Classes<
  | "fala" | "falaBalao" | "antes" | "antesItem" | "antesIcone" | "antesTitulo" | "antesTexto" | "saida"
  | "onde" | "dicaOnde" | "espera" | "esperaTitulo" | "esperaTexto" | "passos" | "passo" | "bola" | "traco"
>;

/**
 * As peças do guia de conexão do canal. A mesma assistente do tour e do canto
 * acompanha cada passo da conexão (Meta, Zernio e Evolution) e diz o que fazer
 * agora, para ninguém ficar parado sem saber o próximo passo.
 */

/** A fala da assistente no passo atual: o rosto dela e o balão. Lida pelo leitor de tela quando muda. */
export function FalaDaAssistente({ children, testId = "guia-fala" }: { children: ReactNode; testId?: string }) {
  return (
    <div className={s.fala} data-testid={testId}>
      <AvatarAssistente tamanho={36} testId={`${testId}-rosto`} />
      <p className={s.falaBalao} role="status" aria-live="polite">
        {children}
      </p>
    </div>
  );
}

export interface ItemAntesDeComecar {
  titulo: string;
  texto: string;
  /** Um risco a saber (ícone de atenção), não um requisito. */
  risco?: boolean;
}

/** O que a pessoa precisa ter antes de começar, para não travar no meio. `children`: a saída para outro jeito. */
export function AntesDeComecar({ itens, children }: { itens: ItemAntesDeComecar[]; children?: ReactNode }) {
  return (
    <>
      <ul className={s.antes} aria-label="Antes de começar" data-testid="guia-antes">
        {itens.map((item) => (
          <li key={item.titulo} className={s.antesItem}>
            {item.risco ? (
              <AlertTriangle className={s.antesIcone} data-risco="" size={20} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <CheckCircle2 className={s.antesIcone} size={20} strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>
              <span className={s.antesTitulo}>{item.titulo}</span>
              <span className={s.antesTexto}>{item.texto}</span>
            </span>
          </li>
        ))}
      </ul>
      {children ? <div className={s.saida}>{children}</div> : null}
    </>
  );
}

/** O botão "Onde acho?" ao lado do rótulo de um campo (fora do `<label>`). Abre a dica ligada a ele (`controla`). */
export function OndeAcho({ aberta, onAlternar, controla }: { aberta: boolean; onAlternar: () => void; controla: string }) {
  return (
    <button
      type="button"
      className={s.onde}
      aria-expanded={aberta}
      // A dica só existe aberta: apontar para ela fechada seria apontar para nada.
      aria-controls={aberta ? controla : undefined}
      onClick={onAlternar}
      data-testid={`onde-acho-${controla}`}
    >
      Onde acho?
    </button>
  );
}

/** A dica que o "Onde acho?" abre. */
export function DicaOndeAcho({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className={s.dicaOnde}>
      {children}
    </p>
  );
}

/**
 * Espera ao vivo: a tela está esperando algo que acontece fora dela (a Meta, o
 * celular, a aba de login) e muda sozinha quando acontece. O símbolo girando diz
 * que o app está trabalhando; o texto diz o que falta e que não precisa recarregar.
 * Sem `aria-busy` aqui: numa região ao vivo ele faria o leitor de tela guardar os
 * avisos (como o "Ainda esperando a Meta") até a espera acabar.
 */
export function EsperaAoVivo({ titulo, children, testId = "guia-espera" }: { titulo: string; children?: ReactNode; testId?: string }) {
  return (
    <div className={s.espera} role="status" aria-live="polite" data-espera="" data-testid={testId}>
      <Simbolo estado="carregando" tamanho={40} decorativo />
      <div>
        <p className={s.esperaTitulo}>{titulo}</p>
        {children ? <p className={s.esperaTexto}>{children}</p> : null}
      </div>
    </div>
  );
}

/** Os passos do guia de um jeito de conectar (ex.: Antes de começar › Dados da conta › Webhook na Meta › Teste). */
export function PassosDoGuia({ passos, atual }: { passos: readonly string[]; atual: number }) {
  return (
    <ol className={s.passos} aria-label="Etapas da conexão" data-testid="guia-passos">
      {passos.map((rotulo, i) => {
        const estado = i < atual ? "feito" : i === atual ? "atual" : "proximo";
        return (
          <li key={rotulo} className={s.passo} data-estado={estado} aria-current={estado === "atual" ? "step" : undefined}>
            {i > 0 && <span className={s.traco} aria-hidden="true" />}
            <span className={s.bola} aria-hidden="true">
              {estado === "feito" ? <Check size={12} strokeWidth={2.5} /> : i + 1}
            </span>
            {rotulo}
            {estado === "feito" && <span className="sr-only"> (feito)</span>}
          </li>
        );
      })}
    </ol>
  );
}
