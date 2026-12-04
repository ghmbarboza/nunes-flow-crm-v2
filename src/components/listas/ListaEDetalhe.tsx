import { useEffect, useLayoutEffect, useRef, type ReactNode, type SyntheticEvent } from "react";
import { ArrowLeft } from "lucide-react";
import { Botao, CONSULTA_DO_CELULAR, cx, useMidia, type Classes } from "@/components/via";
import estilos from "./ListaEDetalhe.module.css";

const s = estilos as Classes<"area" | "lista" | "detalhe" | "voltar" | "corpo">;

type Props = {
  /** O nome da região da lista para o leitor de tela: "Conversas". */
  rotuloLista: string;
  /** O nome da região do item aberto para o leitor de tela: "Conversa aberta". */
  rotuloDetalhe: string;
  lista: ReactNode;
  /** O item aberto, ou null. */
  detalhe: ReactNode | null;
  /** No computador, o que fica ao lado da lista sem nada aberto. */
  vazio: ReactNode;
  /** O "Voltar" do celular: o `fechar` do `useDetalheNoEndereco`. */
  aoVoltar: () => void;
  /** "Voltar para as conversas". */
  rotuloVoltar: string;
  className?: string;
  testId?: string;
};

const FOCAVEL = "a[href], button, input, select, textarea, [tabindex]";

/** A rolagem da página (no celular a página rola inteira, com a lista dentro). */
function raiz(): Element {
  return document.scrollingElement ?? document.documentElement;
}

/**
 * A lista com o detalhe ao lado (Conversas, E-mail). No computador, as duas colunas lado a
 * lado, cada uma rolando por dentro. Abaixo de 900 px não cabe: uma de cada vez, a lista ou o
 * item aberto (preso entre o topo e o dock), com o "Voltar" em cima.
 * A árvore é a mesma nos dois tamanhos: girar o celular ou mudar a janela não desmonta a
 * lista nem o item, e a busca, o filtro e o rascunho continuam onde estavam.
 */
export function ListaEDetalhe({
  rotuloLista,
  rotuloDetalhe,
  lista,
  detalhe,
  vazio,
  aoVoltar,
  rotuloVoltar,
  className,
  testId,
}: Props) {
  const celular = useMidia(CONSULTA_DO_CELULAR);
  const temDetalhe = detalhe !== null && detalhe !== undefined;
  const soODetalhe = celular && temDetalhe;
  const listaRef = useRef<HTMLElement>(null);
  const detalheRef = useRef<HTMLDivElement>(null);
  const quemAbriu = useRef<HTMLElement | null>(null);
  const rolagem = useRef(0);
  const antes = useRef(soODetalhe);

  // Onde a pessoa estava na lista do celular: ao voltar, ela reaparece no mesmo ponto (a
  // lista some enquanto o item está aberto, e a página encolhe).
  useEffect(() => {
    if (!celular) return;
    const guardar = () => {
      if (listaRef.current && !listaRef.current.hidden) rolagem.current = raiz().scrollTop;
    };
    guardar();
    window.addEventListener("scroll", guardar, { passive: true });
    return () => window.removeEventListener("scroll", guardar);
  }, [celular]);

  useLayoutEffect(() => {
    if (antes.current === soODetalhe) return;
    antes.current = soODetalhe;
    if (soODetalhe) {
      // O item tocado sumiu com a lista: o foco vai para o detalhe, e o leitor de tela
      // anuncia a região. Se o conteúdo já pegou o foco, fica com ele.
      const area = detalheRef.current;
      if (area && !area.contains(document.activeElement)) area.focus({ preventScroll: true });
      return;
    }
    // Girar para deitado só mostra a lista ao lado: o foco fica onde está.
    if (!celular) return;
    raiz().scrollTop = rolagem.current;
    const alvo = quemAbriu.current;
    if (alvo?.isConnected && listaRef.current?.contains(alvo)) alvo.focus({ preventScroll: true });
  }, [soODetalhe, celular]);

  // Quem abriu o item: o foco volta para ele (no iPhone, tocar num botão não dá foco a ele).
  const lembrar = (e: SyntheticEvent) => {
    const alvo = e.target instanceof Element ? e.target.closest<HTMLElement>(FOCAVEL) : null;
    if (alvo) quemAbriu.current = alvo;
  };

  return (
    <div className={cx(s.area, className)} data-testid={testId}>
      <section
        ref={listaRef}
        aria-label={rotuloLista}
        className={s.lista}
        hidden={soODetalhe}
        onClickCapture={lembrar}
      >
        {lista}
      </section>
      <div
        ref={detalheRef}
        role="region"
        aria-label={rotuloDetalhe}
        tabIndex={-1}
        className={s.detalhe}
        hidden={celular && !temDetalhe}
      >
        {soODetalhe ? (
          <div className={s.voltar}>
            <Botao
              variante="discreto"
              icone={<ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />}
              onClick={aoVoltar}
            >
              {rotuloVoltar}
            </Botao>
          </div>
        ) : null}
        <div className={s.corpo}>{temDetalhe ? detalhe : celular ? null : vazio}</div>
      </div>
    </div>
  );
}
