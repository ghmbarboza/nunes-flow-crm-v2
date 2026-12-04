import { startTransition, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { cx, type Classes } from "./cx";
import estilos from "./Segmentado.module.css";

const s = estilos as Classes<"grupo" | "opcao" | "trilho" | "total">;

type Opcao<V extends string> = {
  valor: V;
  rotulo: string;
  /** Quantos itens a opção mostra. */
  total?: number;
  /** O `data-testid` da opção: os e2e e os testes acham cada uma pelo nome dela. */
  testId?: string;
  /** O `data-assistente-alvo` da opção: o cursor da assistente clica nela (as abas da IA). */
  alvo?: string;
};

type Props<V extends string> = {
  /** O nome do grupo para o leitor de tela ("Período"). */
  rotulo: string;
  opcoes: readonly Opcao<V>[];
  valor: V;
  aoMudar: (valor: V) => void;
  className?: string;
  testId?: string;
};

type Medida = { x: number; w: number };

/**
 * Folga entre a escolhida e a borda do grupo, quando ele rola para mostrá-la: a largura
 * do esmaecido (os 32 px do `mask-image` no CSS), para a escolhida não ficar apagada.
 */
const FOLGA_DA_ROLAGEM = 32;

/**
 * Marca os lados do grupo que têm mais opções fora da vista (o CSS esmaece esse lado).
 * Só quando o grupo transborda (no celular ele rola de lado); no fim, a marca some.
 */
function marcarOQueSobra(raiz: HTMLElement) {
  const sobra = raiz.scrollWidth - raiz.clientWidth;
  raiz.toggleAttribute("data-mais-antes", sobra > 1 && raiz.scrollLeft > 1);
  raiz.toggleAttribute("data-mais-depois", sobra > 1 && raiz.scrollLeft < sobra - 1);
}

/**
 * Traz a opção para dentro da faixa mexendo só no scrollLeft do grupo: a página não rola.
 * A faixa conta sem o esmaecido: a opção à vista, mas debaixo dele, também anda. Nas pontas
 * do grupo não há esmaecido, e o limite do scrollLeft cuida disso.
 */
function trazerParaAFaixa(raiz: HTMLElement, el: HTMLElement) {
  const sobra = raiz.scrollWidth - raiz.clientWidth;
  if (sobra <= 0) return;
  let x = raiz.scrollLeft;
  const comecoComFolga = el.offsetLeft - FOLGA_DA_ROLAGEM;
  const fimComFolga = el.offsetLeft + el.offsetWidth + FOLGA_DA_ROLAGEM - raiz.clientWidth;
  if (comecoComFolga < x) x = comecoComFolga;
  else if (fimComFolga > x) x = fimComFolga;
  raiz.scrollLeft = Math.min(Math.max(x, 0), sobra);
}

/**
 * Escolha única entre poucas opções, todas à vista (período, status). O fundo da
 * opção escolhida desliza até ela. As setas andam entre as opções (e dão a volta),
 * Home e End vão às pontas. A escolha aparece na hora e quem usa recebe o valor numa
 * transição: uma tela pesada não segura o toque.
 *
 * No celular, se as opções não cabem, o grupo rola de lado: a escolhida (pelo toque, de
 * fora ou ao abrir, como a aba que vem do endereço) é trazida para a faixa, e o lado que
 * tem mais opções fica esmaecido.
 */
export function Segmentado<V extends string>({ rotulo, opcoes, valor: valorDeFora, aoMudar, className, testId }: Props<V>) {
  const grupo = useRef<HTMLDivElement>(null);
  const botoes = useRef(new Map<string, HTMLButtonElement>());
  const [valor, setValor] = useState(valorDeFora);
  // As escolhas feitas aqui que ainda não voltaram de fora. Com dois toques rápidos, a
  // resposta do primeiro chega depois do segundo e não pode puxar o fundo de volta.
  const enviados = useRef<V[]>([]);
  const [trilho, setTrilho] = useState<Medida | null>(null);
  const [pronto, setPronto] = useState(false);

  useLayoutEffect(() => {
    const i = enviados.current.indexOf(valorDeFora);
    if (i === -1) {
      // Mudou de fora (ou é a primeira vez): o de fora manda.
      enviados.current = [];
      setValor(valorDeFora);
      return;
    }
    enviados.current = enviados.current.slice(i + 1);
    if (enviados.current.length === 0) setValor(valorDeFora);
  }, [valorDeFora]);

  const temEscolhida = opcoes.some((o) => o.valor === valor);
  const chave = opcoes.map((o) => `${o.valor}:${o.rotulo}:${o.total ?? ""}`).join("|");

  useLayoutEffect(() => {
    const raiz = grupo.current;
    const medir = () => {
      if (raiz) marcarOQueSobra(raiz);
      const el = botoes.current.get(valor);
      if (!el) return;
      const nova = { x: el.offsetLeft, w: el.offsetWidth };
      setTrilho((velha) => (velha && velha.x === nova.x && velha.w === nova.w ? velha : nova));
    };
    medir();
    // Só depois da primeira medida o fundo desliza: na abertura ele já nasce no lugar.
    const quadro = requestAnimationFrame(() => setPronto(true));
    // A largura muda com a fonte carregando, o total chegando e a tela girando.
    const observador = typeof ResizeObserver === "function" && raiz ? new ResizeObserver(medir) : null;
    if (observador && raiz) {
      observador.observe(raiz);
      botoes.current.forEach((b) => observador.observe(b));
    }
    return () => {
      cancelAnimationFrame(quadro);
      observador?.disconnect();
    };
  }, [valor, chave]);

  // A escolhida à vista na faixa: ao abrir, ao tocar e quando muda de fora.
  useLayoutEffect(() => {
    const raiz = grupo.current;
    const el = botoes.current.get(valor);
    if (!raiz || !el) return;
    trazerParaAFaixa(raiz, el);
    marcarOQueSobra(raiz);
  }, [valor]);

  const escolher = (v: V) => {
    if (v === valor) return;
    // Voltar ao valor que a tela já tem zera a lista: nada mais está a caminho.
    enviados.current = v === valorDeFora ? [] : [...enviados.current, v];
    setValor(v);
    startTransition(() => aoMudar(v));
  };

  const andar = (e: KeyboardEvent<HTMLDivElement>) => {
    // Alt + seta é "voltar" do navegador; Cmd e Ctrl + seta também não são nossos.
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || opcoes.length === 0) return;
    const i = opcoes.findIndex((o) => o.valor === valor);
    const n = opcoes.length;
    let destino: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") destino = i === -1 ? 0 : (i + 1) % n;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") destino = i === -1 ? n - 1 : (i - 1 + n) % n;
    else if (e.key === "Home") destino = 0;
    else if (e.key === "End") destino = n - 1;
    if (destino === null) return;
    e.preventDefault();
    const proxima = opcoes[destino];
    escolher(proxima.valor);
    botoes.current.get(proxima.valor)?.focus();
  };

  return (
    <div
      ref={grupo}
      role="radiogroup"
      aria-label={rotulo}
      className={cx(s.grupo, className)}
      onKeyDown={andar}
      onScroll={(e) => marcarOQueSobra(e.currentTarget)}
      data-testid={testId}
    >
      {trilho && temEscolhida ? (
        <span
          className={s.trilho}
          data-pronto={pronto ? "" : undefined}
          style={{ "--t-x": `${trilho.x}px`, "--t-w": `${trilho.w}px` } as CSSProperties}
          aria-hidden="true"
        />
      ) : null}
      {opcoes.map((o, i) => {
        const marcada = o.valor === valor;
        // Sem nenhuma escolhida, a primeira entra no Tab: o grupo nunca some do teclado.
        const noTab = marcada || (!temEscolhida && i === 0);
        const total = o.total !== undefined ? o.total.toLocaleString("pt-BR") : null;
        return (
          <button
            key={o.valor}
            ref={(el) => {
              if (el) botoes.current.set(o.valor, el);
              else botoes.current.delete(o.valor);
            }}
            type="button"
            role="radio"
            aria-checked={marcada}
            aria-label={total !== null ? `${o.rotulo}, ${total}` : undefined}
            tabIndex={noTab ? 0 : -1}
            className={s.opcao}
            data-valor={o.valor}
            data-testid={o.testId}
            data-assistente-alvo={o.alvo}
            onClick={() => escolher(o.valor)}
          >
            {o.rotulo}
            {total !== null ? <span className={s.total}>{total}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
