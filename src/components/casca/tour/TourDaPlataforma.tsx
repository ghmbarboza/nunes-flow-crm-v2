import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useOrgId } from "@/hooks/useOrgId";
import { useFerramentaExterna } from "@/lib/ferramentaExterna";
import { caminhoDoGuia } from "@/lib/channelStatus";
import { esquecerAdiamentoDoCanal } from "@/lib/assistente/convite";
import { useCanalDoConvite } from "@/components/assistente/ConviteDoCanto";
import { useAIConfig } from "@/hooks/useAIConfig";
import { useModeloDoCRM } from "@/hooks/useModeloDoCRM";
import type { MenuDoModelo } from "@/lib/modeloDoCRM";
import { Botao, cx, movimentoReduzido, type Classes } from "@/components/via";
// O rosto direto do arquivo: o índice da conversa traria a folha dela para o pacote principal.
import { AvatarAssistente } from "@/components/conversa/AvatarAssistente";
import { acaoDoCanalNoFim, paradaDoElemento, paradasDoTour, primeiroAlvoVisivel, textoDaParada, type CanalNoFim } from "./paradas";
import { useTour } from "./TourProvider";
import estilos from "./Tour.module.css";
import { CELULAR_ATE, centroDoCanto } from "@/components/assistente/posicaoDoCanto";

const s = estilos as Classes<
  | "raiz"
  | "moldura"
  | "sumir"
  | "guia"
  | "oculto"
  | "casa"
  | "celular"
  | "wrap"
  | "ponto"
  | "balao"
  | "direita"
  | "esquerda"
  | "fim"
  | "noCelular"
  | "balaoOculto"
  | "rotulo"
  | "texto"
  | "acoes"
  | "conta"
  | "botoes"
>;

/**
 * O tour da plataforma (o tour da referência, medindo o DOM em vez de geometria fixa).
 *
 * O guia é o rosto da assistente, 44 px num botão (`#tour-guia`): sai da casa dele (o
 * canto inferior direito, onde mora o botão do canto) e viaja de parada em parada; a
 * moldura contorna o que a parada mostra e o balão fala. Trocar de parada abre a rota
 * dela. A cada parada, o anel do rosto pulsa 3 vezes. Ao encerrar (fim, "Pular tour",
 * Esc ou clique no guia), o guia volta para a casa, cresce para 52 px e só então o
 * tour sai do estado: o botão do canto (o mesmo rosto) reaparece no mesmo lugar, sem
 * piscar.
 *
 * No celular (< 900 px) não há moldura: o guia fica na casa (acima do dock), o balão
 * fica fixo acima dele e a seta aponta para o item do dock.
 */

const GUIA = 44;
const CELULAR = CELULAR_ATE;
const LARGURA_BALAO = 336;
const ALTURA_BALAO = 190;
const MARGEM = 16;
/** A viagem do guia (0,76 s) com folga: o balão volta quando ele chega. */
const VIAGEM_MS = 800;
const VOLTA_MS = 900;
/** Quanto o foco espera o botão do canto aparecer depois do tour (passos de 16 ms). */
const ESPERA_CANTO_MS = 1500;

type Fase = "fora" | "ativo" | "casa";
type Lado = "direita" | "esquerda" | "fim" | "celular";

interface Retangulo {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Geo {
  guia: { left: number; top: number };
  moldura: Retangulo | null;
  lado: Lado;
  /** Deslocamento vertical do balão em relação ao guia (lados direita/esquerda). */
  balaoY: number;
  /** Celular: onde a seta aponta, em px a partir da borda esquerda do balão. */
  setaX: number | null;
  /** Celular: o balão vai de margem a margem (sem a barra de rolagem). */
  larguraCelular: number;
}

interface Estado {
  fase: Fase;
  parada: number;
  paradaVisivel: number;
  /** O guia está (ou vai) para a casa. */
  saindo: boolean;
  viajando: boolean;
}

const INICIAL: Estado = {
  fase: "fora",
  parada: 0,
  paradaVisivel: 0,
  saindo: false,
  viajando: false,
};

const limitar = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

/** A casa do guia: o centro do botão da assistente (`centroDoCanto`), no canto de baixo à direita. */
function casaDoGuia(largura: number, altura: number): { left: number; top: number } {
  const { x, y } = centroDoCanto(largura, altura);
  return { left: x - GUIA / 2, top: y - GUIA / 2 };
}

function medir(
  alvos: readonly string[],
  fim: boolean,
  emCasa: boolean,
  alturaBalao: number,
  /** O lado do balão na parada de antes: indo para a casa, o balão some sem trocar de lado. */
  ladoAnterior: Lado = "esquerda",
): Geo {
  // a largura sem a barra de rolagem: o balão e a seta não passam da borda
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  const celular = vw <= CELULAR;
  const casa = casaDoGuia(vw, vh);
  const larguraCelular = vw - 2 * MARGEM;
  const alvo = fim ? null : primeiroAlvoVisivel(alvos);

  if (celular) {
    let setaX: number | null = null;
    if (alvo) {
      const r = alvo.getBoundingClientRect();
      setaX = limitar(r.left + r.width / 2 - MARGEM, 22, vw - 2 * MARGEM - 22);
    }
    return { guia: casa, moldura: null, lado: "celular", balaoY: 0, setaX, larguraCelular };
  }

  if (emCasa) {
    // Na casa o balão está escondido. Voltando de uma parada, ele some do lado em que estava
    // (trocar de lado no meio do esmaecer o faria saltar); na partida, fica à esquerda,
    // porque a casa é o canto direito.
    // A janela saiu do celular no meio da volta: o balão de celular não vale aqui.
    const lado = ladoAnterior === "celular" ? "esquerda" : ladoAnterior;
    return { guia: casa, moldura: null, lado, balaoY: -10, setaX: null, larguraCelular };
  }

  if (!alvo) {
    // A última parada: o guia no meio da área aberta, o balão embaixo dele.
    const area = document.getElementById("conteudo")?.getBoundingClientRect();
    const esquerda = area && area.width ? area.left : 0;
    const direita = area && area.width ? area.right : vw;
    return {
      guia: { left: Math.round((esquerda + direita) / 2 - GUIA / 2), top: Math.round(vh * 0.24) },
      moldura: null,
      lado: "fim",
      balaoY: 0,
      setaX: null,
      larguraCelular,
    };
  }

  const r = alvo.getBoundingClientRect();
  const folga = r.height > 80 ? 0 : 4;
  const l = Math.max(r.left - folga, 6);
  const t = Math.max(r.top - folga, 6);
  const rr = Math.min(r.right + folga, vw - 6);
  const rb = Math.min(r.bottom + folga, vh - 6);
  const moldura = { left: l, top: t, width: Math.max(rr - l, 0), height: Math.max(rb - t, 0) };

  const cabeDireita = r.right + 16 + GUIA + 12 + LARGURA_BALAO + MARGEM <= vw;
  if (cabeDireita) {
    const meio = (Math.max(r.top, 0) + Math.min(r.bottom, vh)) / 2;
    const top = limitar(Math.round(meio - GUIA / 2), 8, vh - GUIA - 8);
    return {
      guia: { left: Math.round(r.right + 16), top },
      moldura,
      lado: "direita",
      balaoY: Math.min(-10, vh - MARGEM - alturaBalao - top),
      setaX: null,
      larguraCelular,
    };
  }
  // Sem espaço à direita (o topo, de ponta a ponta): o guia logo abaixo, no fim do
  // alvo, e o balão do lado esquerdo dele.
  const top = limitar(Math.round(r.bottom + 14), 8, vh - GUIA - 8);
  return {
    guia: { left: limitar(Math.round(r.right - GUIA - 28), 8, vw - GUIA - 8), top },
    moldura,
    lado: "esquerda",
    balaoY: Math.min(-10, vh - MARGEM - alturaBalao - top),
    setaX: null,
    larguraCelular,
  };
}

/** De onde veio o pedido de viagem: o foco volta para o mesmo botão quando o guia chega. */
type OrigemDoFoco = "proximo" | "voltar";

/**
 * O foco depois da viagem. Quem voltou com o teclado continua no "Voltar" (e segue
 * voltando sem procurar o botão); na 1ª parada ele some e o foco vai para o "Próximo".
 */
function focarNoBalao(origem: OrigemDoFoco = "proximo") {
  const ir = () => {
    const voltar = origem === "voltar" ? document.getElementById("tour-voltar") : null;
    (voltar ?? document.getElementById("tour-proximo"))?.focus({ preventScroll: true });
  };
  if (typeof requestAnimationFrame === "undefined") ir();
  else requestAnimationFrame(ir);
}

export function TourDaPlataforma() {
  const tour = useTour();
  const { isAdmin } = useAuth();
  const { data: aiConfig } = useAIConfig();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // A parada Integrações (todo admin a vê) fala do sistema da empresa e o "Pronto"
  // aponta para o convite do canto só quando o convite vai aparecer: a mesma condição
  // do ConviteDoCanto (pendente neste aparelho e com a tabela no banco). Aberto aqui,
  // ou sem a tabela, vale o texto geral (src/lib/ferramentaExterna.ts).
  const ferramenta = useFerramentaExterna();
  const usaSistema = !!isAdmin && ferramenta.usa && ferramenta.registro?.convite === "pendente" && !ferramenta.semTabela;
  // O WhatsApp por conectar (configuração de admin): o fim leva até ele, e o "Depois" deixa
  // o convite do canal no canto (ConviteDoCanto). Enquanto o status não chega, o fim fala
  // como antes: nada de prometer um canal que talvez já esteja conectado.
  const orgId = useOrgId();
  const canal = useCanalDoConvite();
  const canalNoFim: CanalNoFim | null =
    isAdmin && canal.pronto && canal.status.estado !== "conectado" ? { pendencia: canal.status.pendencia ?? null } : null;
  // O tour segue o menu do modelo. O objeto do modelo troca de identidade a cada
  // releitura da organização: as paradas dependem só do que importa, em texto.
  // Enquanto a organização carrega, o menu de cima está vazio: o tour não começa
  // sozinho e, aberto pela pílula, mede de novo quando o menu aparece.
  const { modelo, carregando } = useModeloDoCRM();
  const chaveDoModelo = JSON.stringify(modelo ? { areas: modelo.areas, abre_em: modelo.abre_em } : null);
  const paradas = useMemo(
    () => paradasDoTour(isAdmin ? "admin" : "membro", JSON.parse(chaveDoModelo) as MenuDoModelo | null),
    [isAdmin, chaveDoModelo],
  );
  const paradasRef = useRef(paradas);
  paradasRef.current = paradas;
  const tourRef = useRef(tour);
  tourRef.current = tour;
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const [st, setSt] = useState<Estado>(INICIAL);
  const atual = useRef(st);
  const set = useCallback((m: Partial<Estado> | ((a: Estado) => Partial<Estado>)) => {
    setSt((a) => {
      const novo = { ...a, ...(typeof m === "function" ? m(a) : m) };
      atual.current = novo;
      return novo;
    });
  }, []);

  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timers.current.delete(t);
      fn();
    }, ms);
    timers.current.add(t);
  }, []);
  const limpar = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current.clear();
  }, []);
  // Saiu da casca (Studio, 404, outra conta) com o tour na tela: ele termina aqui,
  // e o botão do canto volta. Sem isso o canto sumia lá fora e o tour recomeçava do
  // zero na volta. As esperas pendentes (inclusive a do foco no canto) morrem juntas.
  useEffect(
    () => () => {
      limpar();
      if (tourRef.current.ativo) tourRef.current.encerrar();
    },
    [limpar],
  );

  const mov = () => !movimentoReduzido();

  /** A parada pedida enquanto o guia ainda está na casa (clique no menu nos primeiros instantes). */
  const pendente = useRef<number | null>(null);

  /* ---------- começo, viagem e volta ---------- */

  // O tour entrou: o guia nasce na casa (sem piscar: antes de pintar).
  useLayoutEffect(() => {
    if (tour.ativo && atual.current.fase === "fora") {
      limpar();
      pendente.current = null;
      set({ ...INICIAL, fase: "ativo", saindo: true, viajando: true });
      if (tourRef.current.origem !== "chegada") {
        // Pedido (menu da conta ou começo sozinho): 380 ms na casa, sai, e o balão fala.
        const m = mov();
        later(() => {
          set({ saindo: false });
          sairDaCasa();
        }, m ? 380 : 0);
        later(() => {
          set({ viajando: false });
          focarNoBalao();
        }, m ? 1180 : 60);
      }
    } else if (!tour.ativo && atual.current.fase !== "fora") {
      // Encerrado de fora (troca de conta, por exemplo).
      limpar();
      set(INICIAL);
    }
    // Só quando o tour entra ou sai; o resto vai pelos refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour.ativo]);

  // Chegada: a `Chegada` libera o guia quando a plataforma abriu; ele sai e o balão vem 800 ms depois.
  useEffect(() => {
    const a = atual.current;
    if (!tour.ativo || tour.origem !== "chegada" || tour.guia !== "livre") return;
    if (a.fase !== "ativo" || !a.saindo) return;
    set({ saindo: false });
    later(() => {
      set({ viajando: false });
      focarNoBalao();
    }, mov() ? VIAGEM_MS : 60);
    sairDaCasa();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour.ativo, tour.origem, tour.guia]);

  /** O guia viaja até a parada `n` (abre a rota dela) e o balão fala quando ele chega. */
  const viajarPara = useCallback(
    (n: number, origem: OrigemDoFoco = "proximo") => {
      limpar();
      set({ parada: n, viajando: true, saindo: false });
      const rota = paradasRef.current[n]!.rota;
      if (rota && rota !== pathnameRef.current) navigate(rota);
      later(() => {
        set({ viajando: false, paradaVisivel: n });
        focarNoBalao(origem);
      }, mov() ? VIAGEM_MS : 60);
    },
    [limpar, later, navigate, set],
  );

  const irParada = useCallback(
    (n: number, origem: OrigemDoFoco = "proximo") => {
      const a = atual.current;
      if (a.fase !== "ativo" || n < 0 || n >= paradasRef.current.length) return;
      // O guia ainda está na casa: a parada fica guardada e ele vai direto para ela ao sair.
      if (a.saindo) {
        pendente.current = n;
        return;
      }
      if (n === a.parada) return;
      viajarPara(n, origem);
    },
    [viajarPara],
  );

  /** O guia saiu da casa: se a pessoa já pediu uma parada, ele vai direto para ela. */
  function sairDaCasa() {
    const n = pendente.current;
    pendente.current = null;
    if (n !== null && n !== atual.current.parada) viajarPara(n);
  }

  const encerrarTour = useCallback(() => {
    if (atual.current.fase !== "ativo") return;
    limpar();
    pendente.current = null;
    set({ fase: "casa", saindo: true, viajando: true });
    later(() => {
      set(INICIAL);
      tourRef.current.encerrar();
      // O botão do canto assume o lugar do guia: o foco vai para ele. A espera é dos
      // timers deste componente, então desmontar (ou começar outro tour) a cancela.
      let restante = ESPERA_CANTO_MS;
      const focarCanto = () => {
        const el = document.getElementById("canto-assistente");
        if (el && el.getBoundingClientRect().width) {
          const ativo = document.activeElement;
          if (!ativo || ativo === document.body || !ativo.isConnected) el.focus({ preventScroll: true });
          return;
        }
        restante -= 16;
        if (restante > 0) later(focarCanto, 16);
      };
      focarCanto();
    }, mov() ? VOLTA_MS : 60);
  }, [limpar, later, set]);

  const proximo = () => {
    const a = atual.current;
    if (a.paradaVisivel >= paradasRef.current.length - 1) encerrarTour();
    else irParada(a.parada + 1);
  };

  // Voltar faz a mesma viagem do Próximo (abre a rota da parada), só que para trás.
  const voltar = () => {
    const a = atual.current;
    if (a.parada > 0) irParada(a.parada - 1, "voltar");
  };

  // O fim com o canal por conectar: o principal encerra e abre Configurações › Canais já
  // no guia que resolve (enquanto o guia volta para a casa); "Depois" encerra e o convite
  // do canal fica no canto, mesmo que um "Agora não" antigo dele ainda valesse.
  const conectarCanal = (canalDoFim: CanalNoFim) => {
    if (atual.current.fase !== "ativo") return;
    encerrarTour();
    navigate(caminhoDoGuia(canalDoFim.pendencia));
  };
  const depois = () => {
    if (atual.current.fase !== "ativo") return;
    if (orgId) esquecerAdiamentoDoCanal(orgId);
    encerrarTour();
  };

  // A lista mudou no meio do tour (o modelo chegou depois da espera, o papel mudou):
  // o tour segue na parada de mesmo id, que pode estar em outro lugar da lista, e abre
  // a rota dela; se ela sumiu, recomeça da primeira. Assim o balão nunca fala de uma
  // área com a tela em outra.
  const paradasAntes = useRef(paradas);
  useEffect(() => {
    const antes = paradasAntes.current;
    paradasAntes.current = paradas;
    if (antes === paradas) return;
    const a = atual.current;
    if (a.fase === "fora") return;
    const naLista = (i: number) => paradas.findIndex((p) => p.id === antes[i]?.id);
    const achada = naLista(a.parada);
    const n = achada >= 0 ? achada : 0;
    if (a.fase !== "ativo" || a.saindo) {
      // O guia está na casa (no começo ou voltando): só os índices acompanham a lista.
      const visivel = naLista(a.paradaVisivel);
      if (pendente.current !== null) {
        const p = naLista(pendente.current);
        pendente.current = p >= 0 ? p : null;
      }
      set({ parada: n, paradaVisivel: visivel >= 0 ? visivel : n });
      return;
    }
    const rota = paradas[n]!.rota;
    const mesmaTela = !rota || rota === pathnameRef.current;
    if (n === a.parada && n === a.paradaVisivel && !a.viajando && mesmaTela) return;
    set({ paradaVisivel: n });
    viajarPara(n);
  }, [paradas, set, viajarPara]);

  /* ---------- teclado e cliques no menu ---------- */

  useEffect(() => {
    if (st.fase !== "ativo") return;
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !ev.defaultPrevented) {
        ev.preventDefault();
        encerrarTour();
      }
    };
    // Clicar num item do menu (ou do dock) durante o tour leva à parada dele.
    const clique = (ev: MouseEvent) => {
      const alvo = ev.target as Element | null;
      if (!alvo || alvo.closest?.("[data-tour-raiz]")) return;
      const n = paradaDoElemento(alvo, paradasRef.current);
      if (n < 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      irParada(n);
    };
    document.addEventListener("keydown", tecla);
    document.addEventListener("click", clique, true);
    return () => {
      document.removeEventListener("keydown", tecla);
      document.removeEventListener("click", clique, true);
    };
  }, [st.fase, encerrarTour, irParada]);

  /* ---------- começo sozinho, uma vez por pessoa ---------- */

  // Só depois da espera pela organização: antes, o menu de cima ainda não tem as áreas.
  useEffect(() => {
    if (carregando) return;
    const t = setTimeout(() => {
      const atualTour = tourRef.current;
      if (!atualTour.ativo && !atualTour.visto) atualTour.iniciar();
    }, 600);
    return () => clearTimeout(t);
  }, [carregando]);

  /* ---------- medida (a cada parada, rota, resize e rolagem) ---------- */

  const [medidaTick, setMedidaTick] = useState(0);
  useEffect(() => {
    if (st.fase === "fora") return;
    let quadro = 0;
    const pedir = () => {
      if (quadro) return;
      quadro = requestAnimationFrame(() => {
        quadro = 0;
        setMedidaTick((n) => n + 1);
      });
    };
    window.addEventListener("resize", pedir);
    window.addEventListener("scroll", pedir, true);
    // A tela nova pode mudar de tamanho enquanto carrega; e o menu aparece quando a
    // espera pela organização acaba (a do menu pode acabar um quadro depois da do tour).
    const tardio = setTimeout(pedir, 450);
    return () => {
      window.removeEventListener("resize", pedir);
      window.removeEventListener("scroll", pedir, true);
      clearTimeout(tardio);
      if (quadro) cancelAnimationFrame(quadro);
    };
  }, [st.fase, st.parada, pathname, carregando]);

  const balaoRef = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<Geo | null>(null);
  const ultimoLado = useRef<Lado>("esquerda");
  const ultimaMoldura = useRef<Retangulo | null>(null);

  const ultima = paradas.length - 1;
  const paradaAgora = Math.min(st.parada, ultima);
  const pv = Math.min(st.paradaVisivel, ultima);

  useLayoutEffect(() => {
    if (st.fase === "fora") {
      ultimaMoldura.current = null;
      ultimoLado.current = "esquerda";
      setGeo(null);
      return;
    }
    const p = paradas[paradaAgora]!;
    const novo = medir(p.alvos, !!p.fim, st.saindo, balaoRef.current?.offsetHeight || ALTURA_BALAO, ultimoLado.current);
    if (!st.saindo) ultimoLado.current = novo.lado;
    if (novo.moldura) ultimaMoldura.current = novo.moldura;
    setGeo((g) => (g && JSON.stringify(g) === JSON.stringify(novo) ? g : novo));
    // `pv`: a parada que fala mudou, e o balão com ela (o texto e a linha nova do "Voltar"): mede de novo.
  }, [st.fase, st.saindo, paradaAgora, pv, paradas, medidaTick, pathname, carregando]);

  // No celular, o item do dock da parada ganha um contorno (lá não há moldura).
  useEffect(() => {
    if (st.fase !== "ativo" || st.viajando || geo?.lado !== "celular") return;
    const el = primeiroAlvoVisivel(paradas[pv]?.alvos ?? []);
    if (!el || paradas[pv]?.fim) return;
    el.setAttribute("data-tour-realce", "");
    return () => el.removeAttribute("data-tour-realce");
  }, [st.fase, st.viajando, geo?.lado, pv, paradas]);

  if (st.fase === "fora" || !geo) return null;

  const paradaVis = paradas[pv]!;
  const ehFim = !!paradaVis.fim;
  const tourAtivo = st.fase === "ativo";
  const emCasa = st.fase === "casa" || st.saindo;
  const oculto = tour.origem === "chegada" && tour.guia === "oculto";
  const fala = tourAtivo && !st.viajando && !emCasa;
  const balaoOculto = st.viajando || !tourAtivo || emCasa;
  const celular = geo.lado === "celular";
  const lado: Lado = celular ? "celular" : ehFim ? "fim" : geo.lado;
  const molduraVisivel = tourAtivo && !emCasa && !!geo.moldura && !celular;
  // O canal só muda o fim: lá, o principal leva à conexão e o "Depois" fica no lugar do "Pular tour".
  const canalDoFim = ehFim ? canalNoFim : null;
  const texto = textoDaParada(paradaVis, aiConfig?.agent_name, usaSistema ? { nome: ferramenta.nome } : null, canalDoFim);

  return (
    <div className={s.raiz} data-identidade="via" data-tour-raiz="">
      {/* o anúncio só quando o balão aparece (o texto escondido não é lido antes da hora) */}
      <p className="sr-only" aria-live="polite">
        {balaoOculto ? "" : `${paradaVis.rotulo}. ${texto} ${pv + 1} de ${paradas.length}.`}
      </p>
      {!celular && (geo.moldura ?? ultimaMoldura.current) ? (
        <div
          className={cx(s.moldura, !molduraVisivel && s.sumir)}
          style={geo.moldura ?? ultimaMoldura.current ?? undefined}
          aria-hidden="true"
          data-testid="tour-moldura"
        />
      ) : null}
      <div
        className={cx(s.guia, emCasa && s.casa, celular && s.celular, oculto && s.oculto)}
        style={{ left: geo.guia.left, top: geo.guia.top }}
      >
        <div className={s.wrap}>
          <button
            type="button"
            id="tour-guia"
            data-testid="tour-guia"
            className={s.ponto}
            onClick={encerrarTour}
            aria-label="Encerrar o tour"
            tabIndex={oculto ? -1 : undefined}
          >
            {/* Sempre 44: na casa, o `scale` do CSS leva a 52, e a chegada mede o botão já crescido. */}
            <AvatarAssistente tamanho={GUIA} pensando={fala} testId="tour-rosto" />
          </button>
        </div>
        <div
          ref={balaoRef}
          role="region"
          aria-label="Tour da plataforma"
          data-testid="tour-balao"
          data-lado={lado}
          className={cx(
            s.balao,
            lado === "direita" && s.direita,
            lado === "esquerda" && s.esquerda,
            lado === "fim" && s.fim,
            lado === "celular" && s.noCelular,
            balaoOculto && s.balaoOculto,
          )}
          style={
            {
              "--balao-y": `${geo.balaoY}px`,
              "--seta-y": `${16 - geo.balaoY}px`,
              "--seta-x": geo.setaX === null ? undefined : `${geo.setaX}px`,
              "--balao-largura-celular": `${geo.larguraCelular}px`,
              // celular: o balão começa a 16 px da borda esquerda, onde quer que o guia esteja
              "--balao-x-celular": `${MARGEM - geo.guia.left}px`,
            } as CSSProperties
          }
          data-seta={celular && geo.setaX !== null ? "" : undefined}
          // escondido (viagem, casa), o balão não guarda o foco nem recebe Tab
          {...(balaoOculto ? { inert: "" } : {})}
        >
          <p className={s.rotulo}>{paradaVis.rotulo}</p>
          <p className={s.texto}>{texto}</p>
          <div className={s.acoes}>
            <span className={s.conta}>
              {pv + 1} de {paradas.length}
            </span>
            {/* Sem espaço numa linha, o "Pular tour" fica ao lado da contagem e o par
                Voltar e Próximo desce inteiro, à direita: o texto dos botões não aperta. */}
            {!ehFim ? (
              <Botao variante="discreto" onClick={encerrarTour} data-testid="tour-pular">
                Pular tour
              </Botao>
            ) : canalDoFim ? (
              <Botao variante="discreto" onClick={depois} data-testid="tour-depois">
                Depois
              </Botao>
            ) : null}
            <div className={s.botoes}>
              {pv > 0 ? (
                <Botao id="tour-voltar" data-testid="tour-voltar" variante="contorno" onClick={voltar}>
                  Voltar
                </Botao>
              ) : null}
              <Botao
                id="tour-proximo"
                data-testid="tour-proximo"
                variante="principal"
                onClick={canalDoFim ? () => conectarCanal(canalDoFim) : proximo}
              >
                {canalDoFim ? acaoDoCanalNoFim(canalDoFim.pendencia) : ehFim ? "Começar a usar" : "Próximo"}
              </Botao>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
