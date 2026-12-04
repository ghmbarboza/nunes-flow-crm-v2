import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Simbolo, movimentoReduzido, type PontoSimbolo } from "@/components/via";
import { TRACOS_SIMBOLO } from "@/components/via/simbolo/Simbolo";
import type { WhatsAppProvider } from "@/hooks/useWhatsAppConfig";
import { LogoDoProvedor } from "@/components/setup/telas/LogoDoProvedor";
import s from "./FusaoCanal.module.css";

/**
 * A fusão do canal com a assistente (dossiê B3 "Saída" e C6): depois do "Continuar"
 * no sucesso do canal, o check dá meia volta e mostra o logo do provedor; o logo vai
 * para a esquerda e de trás dele surge o Símbolo dormindo, indo para a direita; os dois
 * voltam ao centro, o Símbolo passa à frente, o logo some dentro dele e ele acorda.
 *
 * Quem chama mede o check (`rolarAteEMedir("canal-check")`), esconde o dele enquanto a
 * cena roda e, em `onFim`, faz `voo.pousar(ponto, "acordada")` e avança ao preparo,
 * onde o símbolo pousa.
 */
export type FaseFusao = "check" | "vira" | "separa" | "junta" | "acorda" | "fim";

/** Quando cada fase começa, em ms desde a montagem. A cena inteira dura 2,44 s. */
export const INICIO_FUSAO = {
  vira: 120,
  separa: 680,
  junta: 1320,
  acorda: 1880,
  fim: 2440,
} as const;

export const DURACAO_FUSAO_MS = INICIO_FUSAO.fim;

/** Para o leitor de tela (a cena é aria-hidden): quem chama põe numa região viva. */
export const ANUNCIO_FUSAO = "Canal conectado. Preparando a sua plataforma.";

/** O check do Simbolo (viewBox 0 0 100 100): a moeda começa igual ao check do sucesso. */
const TRACO_CHECK = TRACOS_SIMBOLO.check;

/** Escala das duas peças enquanto estão separadas. */
const ESCALA_SEPARADA = 0.84;
/** Folga mínima até a borda da tela (o gutter das telas). */
const BORDA = 16;

/** Quanto cada peça anda para o lado: até 56% do disco, sem sair da tela, nunca menos de 30%. */
export function afastamento(origem: PontoSimbolo, larguraTela: number): number {
  const meia = (origem.tamanho * ESCALA_SEPARADA) / 2;
  const cabe = Math.min(origem.x - BORDA - meia, larguraTela - BORDA - meia - origem.x);
  return Math.max(origem.tamanho * 0.3, Math.min(origem.tamanho * 0.56, cabe));
}

export interface PropsFusaoCanal {
  provedor: WhatsAppProvider;
  /** Centro e lado do check do canal, na tela: a cena começa ali. */
  origem: PontoSimbolo;
  /** No fim, o ponto do símbolo já acordado (o mesmo do check). */
  onFim: (ponto: PontoSimbolo) => void;
}

export function FusaoCanal({ provedor, origem, onFim }: PropsFusaoCanal) {
  const [reduzido] = useState(movimentoReduzido);
  const [fase, setFase] = useState<FaseFusao>("check");
  const [ponto] = useState<PontoSimbolo>(() => ({ ...origem }));
  const [afasta] = useState(() =>
    afastamento(origem, typeof window !== "undefined" ? window.innerWidth : origem.x * 2),
  );
  const onFimRef = useRef(onFim);
  onFimRef.current = onFim;
  // No modo estrito o efeito roda duas vezes: onFim uma só.
  const terminou = useRef(false);

  useEffect(() => {
    const terminar = () => {
      if (terminou.current) return;
      terminou.current = true;
      onFimRef.current(ponto);
    };
    if (reduzido) {
      terminar();
      return;
    }
    const timers = [
      setTimeout(() => setFase("vira"), INICIO_FUSAO.vira),
      setTimeout(() => setFase("separa"), INICIO_FUSAO.separa),
      setTimeout(() => setFase("junta"), INICIO_FUSAO.junta),
      setTimeout(() => setFase("acorda"), INICIO_FUSAO.acorda),
      setTimeout(() => {
        setFase("fim");
        terminar();
      }, INICIO_FUSAO.fim),
    ];
    return () => timers.forEach(clearTimeout);
  }, [ponto, reduzido]);

  if (reduzido || typeof document === "undefined") return null;

  const lugar: CSSProperties = {
    left: ponto.x - ponto.tamanho / 2,
    top: ponto.y - ponto.tamanho / 2,
    width: ponto.tamanho,
    height: ponto.tamanho,
  };
  const dormindo = fase !== "acorda" && fase !== "fim";

  return createPortal(
    <div
      className={s.cena}
      data-identidade="via"
      data-testid="fusao"
      data-fase={fase}
      aria-hidden="true"
      style={{ "--afasta": `${afasta}px` } as CSSProperties}
    >
      <div className={`${s.peca} ${s.simbolo}`} style={lugar} data-peca="simbolo">
        <Simbolo decorativo tamanho={ponto.tamanho} estado={dormindo ? "dormindo" : "acordada"} />
      </div>
      <div className={`${s.peca} ${s.logo}`} style={lugar} data-peca="logo">
        <div className={s.moeda}>
          {/* A frente é o Simbolo em `check`, do mesmo desenho: o check ciano no quadrado navy. */}
          <div className={`${s.face} ${s.check}`}>
            <svg viewBox="0 0 100 100" focusable="false">
              <path d={TRACO_CHECK} />
            </svg>
          </div>
          <div className={`${s.face} ${s.verso}`}>
            <LogoDoProvedor provedor={provedor} tamanho={Math.round(ponto.tamanho * 0.46)} />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
