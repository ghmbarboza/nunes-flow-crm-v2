import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, ChevronDown } from "lucide-react";
import { Botao } from "@/components/via/Botao";
import { c } from "./estilos";
import { ROTULO_VER_DETALHES } from "./util";

/**
 * Algo deu errado: a mensagem em português ("Não deu para… " + o remédio), o
 * botão principal ("Tentar de novo", por padrão), um caminho a mais opcional
 * (`rotuloExtra` + `onExtra`, ex.: "Trazer por planilha") e "Pedir ajuda". Sem
 * `onAjuda`, o "Pedir ajuda" não aparece. `focar`: ao montar, o foco vai para o botão principal
 * (ou para o "Pedir ajuda", se ele for o único). `detalhe`: o lado técnico, recolhido
 * em "Ver detalhes" (um botão de texto depois das ações); abrir não mexe na conversa,
 * por isso ele vale também com o cartão travado.
 */
export function CartaoErro({
  mensagem,
  rotuloAcao = "Tentar de novo",
  onAcao,
  rotuloExtra,
  onExtra,
  onAjuda,
  rotuloAjuda = "Pedir ajuda",
  ocupado = false,
  travado = false,
  focar = false,
  detalhe,
}: {
  mensagem: string;
  rotuloAcao?: string;
  onAcao?: () => void;
  /** O segundo caminho; só aparece com `rotuloExtra` e `onExtra`. */
  rotuloExtra?: string;
  onExtra?: () => void;
  onAjuda?: () => void;
  rotuloAjuda?: string;
  /** Tentando de novo: o botão principal gira. */
  ocupado?: boolean;
  travado?: boolean;
  focar?: boolean;
  /** O lado técnico, recolhido em "Ver detalhes" (o que o sistema respondeu, o endereço, a hora). */
  detalhe?: string;
}) {
  const acao = useRef<HTMLButtonElement>(null);
  const ajuda = useRef<HTMLButtonElement>(null);
  const idDetalhe = useId();
  const [vendo, setVendo] = useState(false);
  useEffect(() => {
    if (focar && !travado) (acao.current ?? ajuda.current)?.focus({ preventScroll: true });
    // Só ao montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <section className={c.cartao} data-tom="erro" aria-label="Algo deu errado" data-testid="cartao-erro">
      <div className={c.erroTopo}>
        <span className={c.erroIcone} aria-hidden="true"><AlertCircle size={20} strokeWidth={2} /></span>
        <p className={c.principal} data-testid="cartao-erro-mensagem">{mensagem}</p>
      </div>
      {(onAcao || onAjuda || (onExtra && rotuloExtra)) && (
        <div className={c.acoes}>
          {onAcao && (
            <Botao ref={acao} className={c.acao} tamanho="grande" carregando={ocupado} disabled={travado} onClick={onAcao} data-testid="cartao-erro-acao">
              {rotuloAcao}
            </Botao>
          )}
          {onExtra && rotuloExtra && (
            <Botao className={c.acao} variante="contorno" tamanho="grande" disabled={travado} onClick={onExtra} data-testid="cartao-erro-extra">
              {rotuloExtra}
            </Botao>
          )}
          {onAjuda && (
            <Botao ref={ajuda} className={c.acao} variante="contorno" tamanho="grande" disabled={travado} onClick={onAjuda} data-testid="cartao-erro-ajuda">
              {rotuloAjuda}
            </Botao>
          )}
        </div>
      )}
      {detalhe && (
        <>
          <Botao
            className={`${c.discreto} ${c.detalhes}`}
            variante="discreto"
            iconeDepois={<ChevronDown size={18} strokeWidth={2} />}
            aria-expanded={vendo}
            aria-controls={idDetalhe}
            onClick={() => setVendo((v) => !v)}
            data-testid="cartao-erro-detalhes"
          >
            {ROTULO_VER_DETALHES}
          </Botao>
          <p id={idDetalhe} className={c.detalhe} hidden={!vendo} data-testid="cartao-erro-detalhe">
            {detalhe}
          </p>
        </>
      )}
    </section>
  );
}
