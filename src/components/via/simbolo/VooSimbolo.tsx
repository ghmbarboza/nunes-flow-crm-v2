import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { cx, type Classes } from "../cx";

import { Simbolo, type EstadoSimbolo } from "./Simbolo";
import estilos from "./VooSimbolo.module.css";

const s = estilos as Classes<"voo" | "legenda" | "sai" | "some">;

/**
 * O símbolo em trânsito: um símbolo só, fixo na tela, que viaja de um ponto medido a
 * outro. É ele que liga as telas sem corte (criar conta → onboarding, canal →
 * despertar, preparo → canto da plataforma).
 *
 * O provedor fica acima das rotas (App.tsx): o símbolo continua na tela quando a rota
 * troca. Quem chega na tela nova olha `ativo`: se há um símbolo em voo, a tela faz a
 * entrada a partir dele e chama `soltar()` quando o símbolo dela assumir o lugar.
 *
 * Com movimento reduzido, `voar` vai direto ao destino e resolve na hora. Sem um
 * símbolo pousado antes, `voar` não faz nada (resolve na hora, sem viajante).
 */

/** Centro na tela (px da janela) e lado do disco. */
export interface PontoSimbolo {
  x: number;
  y: number;
  tamanho: number;
}

export interface LegendaVoo {
  titulo: string;
  detalhe?: string;
}

export interface OpcoesVoo {
  /** Padrão 840 ms. Use DURACAO_VOO_LONGO_MS no voo até o canto da plataforma. */
  duracaoMs?: number;
  /** Troca o estado junto com o voo. */
  estado?: EstadoSimbolo;
}

export interface OpcoesPouso {
  /**
   * A passagem do login: a sombra do símbolo em trânsito chega aos poucos, sem tranco
   * na troca com o símbolo do cartão. Os outros voos mostram a sombra de uma vez.
   */
  metamorfose?: boolean;
}

export interface ControleVoo {
  /** Há um símbolo em trânsito na tela. */
  ativo: boolean;
  /** Mostra o símbolo parado em `em`, sem animar (o ponto de partida). */
  pousar(em: PontoSimbolo, estado?: EstadoSimbolo, opcoes?: OpcoesPouso): void;
  /**
   * Anima do ponto atual até `para`. Resolve quando chega, quando o símbolo é solto no
   * meio do caminho ou quando o provedor desmonta. Sem `pousar` antes, não faz nada.
   */
  voar(para: PontoSimbolo, opcoes?: OpcoesVoo): Promise<void>;
  mudarEstado(estado: EstadoSimbolo): void;
  /** Texto sob o símbolo ("Preparando o seu espaço"); acompanha o voo. `null` apaga com fade. */
  legenda(texto: LegendaVoo | null): void;
  /**
   * Tira o símbolo e a legenda da tela (a tela de destino já mostra o dela).
   * `desvanecer` apaga os dois juntos em 200 ms; `ativo` continua verdadeiro até o fim.
   */
  soltar(opcoes?: { desvanecer?: boolean }): void;
}

export const DURACAO_VOO_MS = 840;
export const DURACAO_VOO_LONGO_MS = 950;
const DESVANECER_MS = 200;
/** Distância da borda de baixo do símbolo ao topo da legenda. */
const FOLGA_LEGENDA = 20;

/** Centro e lado de um elemento na tela. `alvo` pode ser o id. */
export function medirSimbolo(alvo: string | Element | null | undefined): PontoSimbolo | null {
  if (typeof document === "undefined" || !alvo) return null;
  const el = typeof alvo === "string" ? document.getElementById(alvo) : alvo;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r.width) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, tamanho: r.width };
}

/** Espera o elemento com esse id aparecer (a tela de destino montar). `null` se passar do limite. */
export function esperarElemento(id: string, limiteMs = 2000): Promise<HTMLElement | null> {
  return new Promise((resolver) => {
    if (typeof document === "undefined") return resolver(null);
    const inicio = performance.now();
    const olhar = () => {
      const el = document.getElementById(id);
      if (el && el.getBoundingClientRect().width) return resolver(el);
      if (performance.now() - inicio > limiteMs) return resolver(null);
      setTimeout(olhar, 16);
    };
    olhar();
  });
}

/**
 * Espera a rolagem parar: a posição fica igual por 3 quadros seguidos (ou passa o
 * limite). Medir antes disso devolve a posição de onde o elemento ESTAVA, e o símbolo
 * voa para o lugar errado. Com `alvo`, olha a posição do próprio elemento na tela, e
 * não só a da página: assim também vale quando quem rola é um contêiner de dentro.
 */
export function esperarRolagemParar(limiteMs = 900, alvo?: Element | null): Promise<void> {
  return new Promise((resolverPromessa) => {
    if (typeof window === "undefined" || typeof requestAnimationFrame === "undefined") return resolverPromessa();
    // Aba oculta não roda requestAnimationFrame: o limite também vale por um timer.
    let feito = false;
    const reserva = setTimeout(() => resolver(), limiteMs + 50);
    const resolver = () => {
      if (feito) return;
      feito = true;
      clearTimeout(reserva);
      resolverPromessa();
    };
    const inicio = performance.now();
    const posicao = (): string => {
      if (alvo) {
        const r = alvo.getBoundingClientRect();
        return `${Math.round(r.left)},${Math.round(r.top)},${window.scrollX},${window.scrollY}`;
      }
      return `${window.scrollX},${window.scrollY}`;
    };
    let ultimo = posicao();
    let parados = 0;
    const olhar = () => {
      const agora = posicao();
      parados = agora === ultimo ? parados + 1 : 0;
      ultimo = agora;
      if (feito) return;
      if (parados >= 3 || performance.now() - inicio > limiteMs) return resolver();
      requestAnimationFrame(olhar);
    };
    requestAnimationFrame(olhar);
  });
}

/**
 * Traz o elemento para a vista quando ele não está inteiro nela, espera a rolagem
 * parar e só então mede (centro e lado, como `medirSimbolo`). Toda passagem que mede
 * um alvo para o símbolo voar mede por aqui: nada fica desalinhado quando a página
 * está rolada ou quando um cartão acabou de abrir.
 */
export async function rolarAteEMedir(
  alvo: string | Element | null | undefined,
  opcoes: { bloco?: ScrollLogicalPosition } = {},
): Promise<PontoSimbolo | null> {
  if (typeof document === "undefined" || !alvo) return null;
  const el = typeof alvo === "string" ? document.getElementById(alvo) : alvo;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const altura = window.innerHeight || document.documentElement.clientHeight;
  const topoLivre = topoLivreDaTela();
  const inteiro = r.top >= topoLivre && r.bottom <= altura;
  if (!inteiro && typeof el.scrollIntoView === "function") {
    // Mais alto que a área livre: o começo dele fica logo abaixo da barra (o
    // scroll-padding-top do jornada.css desconta a barra no scrollIntoView).
    const cabe = r.bottom - r.top <= altura - topoLivre;
    const bloco = cabe ? (opcoes.bloco ?? "center") : "start";
    el.scrollIntoView({ block: bloco, behavior: movimentoReduzido() ? "auto" : "smooth" });
    await esperarRolagemParar(900, el);
  }
  return medirSimbolo(el);
}

/**
 * Onde a área livre da tela começa: abaixo da barra de etapas do onboarding
 * (`#setup-barra`, presa no topo), quando ela está na tela; 0 fora do onboarding ou
 * com a barra recolhida (`data-recolhe`).
 */
function topoLivreDaTela(): number {
  const barra = document.getElementById("setup-barra");
  if (!barra || barra.hasAttribute("data-recolhe")) return 0;
  const fundo = barra.getBoundingClientRect().bottom;
  return Math.max(0, fundo, barra.offsetHeight || 0);
}

export function movimentoReduzido(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return !!window.matchMedia("(prefers-reduced-motion: reduce)")?.matches;
  } catch {
    return false;
  }
}

/**
 * Dois quadros: o navegador pinta o ponto de partida antes de a transição começar.
 * Aba oculta não roda requestAnimationFrame: um timer de reserva segue em 100 ms.
 */
function doisQuadros(): Promise<void> {
  return new Promise((resolverPromessa) => {
    if (typeof requestAnimationFrame === "undefined") return resolverPromessa();
    let feito = false;
    const resolver = () => {
      if (feito) return;
      feito = true;
      clearTimeout(reserva);
      resolverPromessa();
    };
    const reserva = setTimeout(resolver, 100);
    requestAnimationFrame(() => requestAnimationFrame(resolver));
  });
}

const VAZIO: ControleVoo = {
  ativo: false,
  pousar: () => {},
  voar: () => Promise.resolve(),
  mudarEstado: () => {},
  legenda: () => {},
  soltar: () => {},
};

const Contexto = createContext<ControleVoo>(VAZIO);

/** Sem provedor (testes de uma tela solta), devolve um controle que não faz nada e `ativo: false`. */
export function useVooSimbolo(): ControleVoo {
  return useContext(Contexto);
}

interface Quadro {
  ponto: PontoSimbolo;
  estado: EstadoSimbolo;
  duracaoMs: number;
  saindo: boolean;
  /** Ligado no `pousar` da passagem do login; segue com o símbolo até ele ser solto. */
  metamorfose: boolean;
}

export function VooSimboloProvider({ children }: { children: ReactNode }) {
  const [quadro, setQuadro] = useState<Quadro | null>(null);
  const [texto, setTexto] = useState<{ legenda: LegendaVoo; saindo: boolean } | null>(null);
  const atual = useRef<Quadro | null>(null);
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  /** Quem espera um `voar` em curso: solto, desmontado ou chegado, todos seguem. */
  const esperando = useRef<Set<() => void>>(new Set());
  const vivo = useRef(true);

  const depois = useCallback((fn: () => void, ms: number) => {
    if (!vivo.current) return;
    const t = setTimeout(() => {
      timers.current.delete(t);
      fn();
    }, ms);
    timers.current.add(t);
  }, []);

  const liberarVoos = useCallback(() => {
    // Cada um se tira da lista ao ser chamado.
    [...esperando.current].forEach((chegar) => chegar());
  }, []);

  useEffect(() => {
    vivo.current = true;
    const lista = timers.current;
    return () => {
      vivo.current = false;
      lista.forEach(clearTimeout);
      lista.clear();
      // Desmontar não deixa nenhum `await voar()` pendurado.
      liberarVoos();
    };
  }, [liberarVoos]);

  const definir = useCallback((q: Quadro | null) => {
    atual.current = q;
    setQuadro(q);
  }, []);

  const pousar = useCallback<ControleVoo["pousar"]>(
    (em, estado, opcoes) =>
      definir({
        ponto: em,
        estado: estado ?? atual.current?.estado ?? "acordada",
        duracaoMs: 0,
        saindo: false,
        metamorfose: opcoes?.metamorfose ?? false,
      }),
    [definir],
  );

  const voar = useCallback<ControleVoo["voar"]>(
    async (para, opcoes = {}) => {
      const antes = atual.current;
      // Sem símbolo pousado (ou já saindo), não há o que voar.
      if (!antes || antes.saindo || !vivo.current) return;
      const estado = opcoes.estado ?? antes.estado;
      if (movimentoReduzido()) {
        definir({ ponto: para, estado, duracaoMs: 0, saindo: false, metamorfose: antes.metamorfose });
        return;
      }
      await doisQuadros();
      // soltar() nesses dois quadros (a pessoa trocou de etapa ou saiu): o voo não traz o símbolo de volta.
      if (!vivo.current || !atual.current || atual.current.saindo) return;
      const duracaoMs = opcoes.duracaoMs ?? DURACAO_VOO_MS;
      definir({ ponto: para, estado, duracaoMs, saindo: false, metamorfose: antes.metamorfose });
      await new Promise<void>((resolver) => {
        const chegar = () => {
          if (!esperando.current.delete(chegar)) return;
          resolver();
        };
        esperando.current.add(chegar);
        depois(chegar, duracaoMs);
      });
    },
    [definir, depois],
  );

  const mudarEstado = useCallback<ControleVoo["mudarEstado"]>(
    (estado) => {
      if (atual.current) definir({ ...atual.current, estado });
    },
    [definir],
  );

  const legenda = useCallback<ControleVoo["legenda"]>(
    (t) => {
      if (t) {
        setTexto({ legenda: t, saindo: false });
        return;
      }
      if (movimentoReduzido()) {
        setTexto(null);
        return;
      }
      setTexto((v) => (v ? { ...v, saindo: true } : v));
      depois(() => setTexto((v) => (v?.saindo ? null : v)), DESVANECER_MS);
    },
    [depois],
  );

  const soltar = useCallback<ControleVoo["soltar"]>(
    (opcoes) => {
      if (!atual.current) return;
      // Quem esperava o voo segue: o símbolo não vai mais chegar.
      liberarVoos();
      if (!opcoes?.desvanecer || movimentoReduzido()) {
        definir(null);
        setTexto(null);
        return;
      }
      // Símbolo e legenda esmaecem juntos.
      definir({ ...atual.current, saindo: true });
      setTexto((v) => (v ? { ...v, saindo: true } : v));
      depois(() => {
        if (!atual.current?.saindo) return;
        definir(null);
        setTexto((v) => (v?.saindo ? null : v));
      }, DESVANECER_MS);
    },
    [definir, depois, liberarVoos],
  );

  const controle = useMemo<ControleVoo>(
    () => ({ ativo: quadro !== null, pousar, voar, mudarEstado, legenda, soltar }),
    [quadro, pousar, voar, mudarEstado, legenda, soltar],
  );

  return (
    <Contexto.Provider value={controle}>
      {children}
      {quadro && (
        <Simbolo
          decorativo
          estado={quadro.estado}
          tamanho={quadro.ponto.tamanho}
          className={cx(s.voo, quadro.saindo && s.some)}
          data-voo-simbolo=""
          data-metamorfose={quadro.metamorfose ? "" : undefined}
          style={{
            left: quadro.ponto.x,
            top: quadro.ponto.y,
            // left, top, width, height seguem o voo; cor, canto e opacidade mantêm o tempo do símbolo.
            transitionDuration: `${quadro.duracaoMs}ms, ${quadro.duracaoMs}ms, ${quadro.duracaoMs}ms, ${quadro.duracaoMs}ms, 500ms, 280ms, 200ms`,
          }}
        />
      )}
      {quadro && texto && (
        <div
          aria-hidden="true"
          data-identidade="via"
          data-voo-legenda=""
          className={cx(s.legenda, texto.saindo && s.sai)}
          style={{
            left: quadro.ponto.x,
            top: quadro.ponto.y + quadro.ponto.tamanho / 2 + FOLGA_LEGENDA,
            transitionDuration: `${quadro.duracaoMs}ms, ${quadro.duracaoMs}ms, 200ms`,
          }}
        >
          <b>{texto.legenda.titulo}</b>
          {texto.legenda.detalhe && <span>{texto.legenda.detalhe}</span>}
        </div>
      )}
    </Contexto.Provider>
  );
}
