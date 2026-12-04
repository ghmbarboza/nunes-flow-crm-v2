import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { movimentoReduzido } from "@/components/via";
import type { WhatsAppProvider } from "@/hooks/useWhatsAppConfig";
import { LogoDoProvedor, PROVEDOR_INFO } from "./LogoDoProvedor";
import s from "./Canal.module.css";

/** Quanto tempo a marca fica na tela antes de o painel aparecer (0 nos testes). */
export const APRESENTACAO_MS = import.meta.env.MODE === "test" ? 0 : 1500;
const SAIDA_MS = 360;

/** O ícone cresce com a tela: 128 px no celular, até 176 px num monitor. */
function tamanhoDaMarca(): number {
  if (typeof window === "undefined") return 128;
  const menor = Math.min(window.innerWidth, window.innerHeight);
  return Math.round(Math.min(176, Math.max(128, menor * 0.17)));
}

/**
 * O momento da escolha: a marca do provedor toma a tela inteira sobre o palco
 * navy plano, e sai; o painel do provedor já está aberto atrás. É o "entramos
 * no WhatsApp" que uma lista de opções não transmite. Com movimento reduzido,
 * fica menos tempo e sem escala.
 */
export function ApresentacaoDoProvedor({ provedor, onFim }: { provedor: WhatsAppProvider; onFim: () => void }) {
  const [saindo, setSaindo] = useState(false);
  const [tamanho] = useState(tamanhoDaMarca);
  const info = PROVEDOR_INFO[provedor];
  const onFimRef = useRef(onFim);
  onFimRef.current = onFim;

  useEffect(() => {
    const reduzido = movimentoReduzido();
    const fica = reduzido ? Math.min(APRESENTACAO_MS, 700) : APRESENTACAO_MS;
    const saida = reduzido ? 0 : SAIDA_MS;
    const t1 = setTimeout(() => setSaindo(true), fica);
    const t2 = setTimeout(() => onFimRef.current(), fica + saida);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  // Portal no body: um transform num ancestral prenderia o `position: fixed` na coluna.
  return createPortal(
    <div
      className={s.apresentacao}
      data-identidade="via"
      data-saindo={saindo || undefined}
      role="status"
      aria-live="polite"
      data-testid="setup-canal-apresentacao"
    >
      <div className={s.apresentacaoLogo}>
        <LogoDoProvedor provedor={provedor} tamanho={tamanho} />
      </div>
      <p className={s.apresentacaoNome}>{info.nome}</p>
      <p className={s.apresentacaoSub}>{info.sub}</p>
    </div>,
    document.body,
  );
}
