import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PlayCircle, X } from "lucide-react";
import { ID_ENTRADA_CHAT } from "@/components/conversa/ids";
import { movimentoReduzido } from "@/components/via/simbolo/VooSimbolo";
import type { Guia } from "@/lib/guias";

/**
 * O guia em vídeo de uma conexão. Com um `guia`, o popup abre sozinho (uma vez
 * para cada guia) e ocupa 70% da tela. Fechado (X, Esc ou clique fora), vira
 * um botão no canto de baixo, à direita (acima do botão da assistente, quando ele
 * está na tela), que abre de novo. Sem `guia`, some.
 *
 * `abrirSozinho={false}` mostra só o botão do canto: é para quem retoma a
 * conexão no meio (recarregou a página, voltou da tela do Bling), que não
 * pediu o vídeo agora. Quando ele vira `true`, o popup abre.
 *
 * `pedido`: o "Ver em vídeo" da conversa. Cada vez que o número sobe, o popup
 * abre (se houver guia); o mesmo número não reabre o que a pessoa fechou, e o
 * número com que o componente nasce não abre nada. Sem `pedido`, igual a antes.
 *
 * `soComPedido`: sem o botão do canto. O popup só abre com `pedido` e, fechado,
 * nada fica na tela; o foco volta para onde estava (o "Ver em vídeo" que abriu)
 * ou, se ele estava solto (o menu que abriu já fechou), para o campo da conversa.
 * É a conversa de conexão, que oferece o vídeo onde ele vale, na leitura ampla:
 * título e rodapé em 16 px e o X com 44 px.
 *
 * O vídeo começa sozinho e sem som (os guias não têm áudio), com os controles
 * do navegador. Com movimento reduzido, espera o play.
 */
export function GuiaEmVideo({ guia, abrirSozinho = true, pedido, soComPedido = false }: {
  guia: Guia | null;
  abrirSozinho?: boolean;
  /** Sem o botão do canto: abre só com `pedido`, e fechado some. */
  soComPedido?: boolean;
  /**
   * Um pedido para abrir agora ("Ver em vídeo" na conversa): cada vez que o
   * número sobe, o popup abre.
   */
  pedido?: number;
}) {
  const id = guia?.id ?? null;
  const sozinho = abrirSozinho && !soComPedido;
  // "Vez" = o guia e a ordem de abrir. Mudou a vez, o popup abre (ou não) de novo; a mesma vez não reabre o que a pessoa fechou.
  const vez = `${id ?? ""}|${sozinho}`;
  const [vista, setVista] = useState(() => ({ vez, aberto: id !== null && sozinho }));
  // O último pedido visto: só um número maior que ele abre o popup.
  const [pedidoVisto, setPedidoVisto] = useState(pedido);
  let agora = vista;
  if (vista.vez !== vez) agora = { vez, aberto: id !== null && sozinho };
  if (pedido !== pedidoVisto) {
    setPedidoVisto(pedido);
    const subiu = pedido !== undefined && (pedidoVisto === undefined || pedido > pedidoVisto);
    if (subiu && id !== null) agora = { vez, aberto: true };
  }
  if (agora !== vista) setVista(agora);
  const aberto = agora.aberto;
  const abrir = (v: boolean) => setVista({ vez, aberto: v });

  const popup = useRef<HTMLDivElement>(null);
  const fechar = useRef<HTMLButtonElement>(null);
  const reabrir = useRef<HTMLButtonElement>(null);
  /** Onde o botão do mouse desceu: arrastar a barra do vídeo e soltar no fundo não fecha. */
  const desceuNoFundo = useRef(false);
  /** O popup já esteve aberto nesta vida: ao fechar, o foco vai para o botão do canto. */
  const jaAbriu = useRef(false);
  /** Sem o botão do canto: onde estava o foco quando o popup abriu. */
  const antes = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!aberto) {
      if (jaAbriu.current && soComPedido) {
        // Sem o botão do canto, o foco volta para quem pediu o vídeo. Pedido pelo
        // menu, o foco guardado é o body (o menu fechou): vai para o campo da conversa.
        const alvo = antes.current;
        if (alvo && alvo.isConnected && alvo !== document.body) alvo.focus();
        else document.getElementById(ID_ENTRADA_CHAT)?.focus();
        return;
      }
      if (jaAbriu.current) {
        // Com o convite do canto na tela, o botão do canto espera escondido (o CSS da
        // assistente): o foco vai para o botão da assistente, e não se perde no body.
        const botao = reabrir.current;
        if (botao && getComputedStyle(botao).display !== "none") botao.focus();
        else document.getElementById("canto-assistente")?.focus();
      }
      return;
    }
    jaAbriu.current = true;
    antes.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    fechar.current?.focus();
    const noTeclado = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        setVista((a) => ({ ...a, aberto: false }));
        return;
      }
      if (e.key !== "Tab") return;
      // O popup cobre a tela: o Tab fica entre o X e o vídeo.
      const itens = Array.from(popup.current?.querySelectorAll<HTMLElement>("button, video") ?? []);
      if (itens.length === 0) return;
      const i = itens.indexOf(document.activeElement as HTMLElement);
      const proximo = e.shiftKey ? (i <= 0 ? itens.length - 1 : i - 1) : (i === -1 || i === itens.length - 1 ? 0 : i + 1);
      e.preventDefault();
      itens[proximo].focus();
    };
    document.addEventListener("keydown", noTeclado);
    return () => document.removeEventListener("keydown", noTeclado);
    // soComPedido não muda numa mesma tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  if (!guia || (soComPedido && !aberto)) return null;

  return createPortal(
    aberto ? (
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center"
        style={{ background: "rgba(2, 22, 42, 0.55)" }}
        onMouseDown={(e) => { desceuNoFundo.current = e.target === e.currentTarget; }}
        onClick={(e) => { if (e.target === e.currentTarget && desceuNoFundo.current) abrir(false); }}
        data-testid="guia-fundo"
      >
        <div
          ref={popup}
          role="dialog"
          aria-modal="true"
          aria-label={guia.titulo}
          className="flex max-h-[92vh] w-[70vw] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl max-md:w-[94vw]"
          data-testid="guia-popup"
        >
          <div className="flex items-center justify-between gap-3 px-5 py-3" style={{ borderBottom: "1px solid var(--via-border-hairline)" }}>
            <p className={`${soComPedido ? "text-base" : "text-sm"} font-medium`} style={{ color: "var(--via-text-primary)" }} data-testid="guia-titulo">
              {guia.titulo}
            </p>
            <button
              ref={fechar}
              type="button"
              className={`flex ${soComPedido ? "h-11 w-11" : "h-8 w-8"} items-center justify-center rounded-md hover:bg-black/5`}
              aria-label="Fechar o guia"
              onClick={() => abrir(false)}
              data-testid="guia-fechar"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
          <video
            key={guia.id}
            className="block max-h-[70vh] w-full bg-white"
            style={{ aspectRatio: "16 / 9" }}
            src={guia.video}
            poster={guia.capa}
            controls
            tabIndex={0}
            autoPlay={!movimentoReduzido()}
            muted
            playsInline
            data-testid="guia-video"
          />
          <p className={`px-5 py-3 ${soComPedido ? "text-base" : "text-xs"}`} style={{ color: "var(--via-text-muted)" }} data-testid="guia-rodape">
            {/* Sem o botão do canto, o guia não fica em lugar nenhum depois de fechar. */}
            {soComPedido ? "Feche para seguir os passos." : "Feche para seguir os passos. O guia fica no canto de baixo da tela."}
          </p>
        </div>
      </div>
    ) : (
      // Acima do dock do celular (z 45), abaixo do painel da assistente e dos diálogos (z 50).
      // Com o botão da assistente no mesmo canto, o CSS dele sobe este para cima dele (`data-acima-do-canto`).
      <button
        ref={reabrir}
        type="button"
        data-acima-do-canto=""
        className="fixed bottom-4 right-4 z-[48] flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium text-white shadow-lg max-[899px]:bottom-[100px]"
        style={{ background: "var(--via-navy)" }}
        aria-label={`Ver o guia em vídeo: ${guia.titulo}`}
        onClick={() => abrir(true)}
        data-testid="guia-reabrir"
      >
        <PlayCircle className="h-4 w-4" strokeWidth={1.5} />
        Ver o guia em vídeo
      </button>
    ),
    document.body,
  );
}
