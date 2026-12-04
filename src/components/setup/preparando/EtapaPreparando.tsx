import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";

import { Aviso, Botao, cx, type Classes } from "@/components/via";
import {
  DURACAO_VOO_LONGO_MS,
  Simbolo,
  esperarElemento,
  medirSimbolo,
  movimentoReduzido,
  rolarAteEMedir,
  useVooSimbolo,
  type EstadoSimbolo,
  type PontoSimbolo,
} from "@/components/via/simbolo";
import { useAIConfig } from "@/hooks/useAIConfig";
import { useAuth } from "@/hooks/useAuth";
import { useImports } from "@/hooks/useImportacao";
import { useImportacaoEmSegundoPlano } from "@/hooks/useImportacaoEmSegundoPlano";
import { linhaDoPreparo, resumoDoUltimoLote } from "@/lib/importacaoResumo";
import { crmAprovado, escolhaDosDados, funilDasMarcas } from "@/components/setup/dados/marcas";
import { caminhoInicial } from "@/components/casca/areas";
import { useModeloDoCRM } from "@/hooks/useModeloDoCRM";
import { useChannelAccounts } from "@/hooks/useChannelAccounts";
import {
  useCompleteSetup,
  useOrganization,
  useSaveSetupStep,
  useSetupProgress,
  useSkipSetupStep,
} from "@/hooks/useSetup";
import { useSetupChecklist } from "@/hooks/useSetupChecklist";
import { useFerramentaDaOrg } from "@/lib/ferramentaExterna";
import type { WhatsAppProvider } from "@/hooks/useWhatsAppConfig";

import estilos from "./EtapaPreparando.module.css";
import { FALA_FINAL, PREPARO, TITULO_ABERTURA, TITULO_PRONTO, textoDeApoio, type DadosDoPreparo } from "./passos";

const s = estilos as Classes<
  | "prep"
  | "sr"
  | "wrap"
  | "simbolo"
  | "oculto"
  | "pousa"
  | "titulo"
  | "sub"
  | "palavra"
  | "escondido"
  | "corpo"
  | "agora"
  | "item"
  | "itemT"
  | "itemD"
  | "falaFinal"
  | "falaT"
  | "fio"
  | "trilho"
  | "fill"
  | "puxando"
  | "nos"
  | "no"
  | "ponto"
  | "conta"
  | "contaVoo"
  | "anda"
  | "falha"
>;

/**
 * Fases: chega (o símbolo em voo ainda não pousou) → fala (título e texto, palavra
 * por palavra) → preparo (um passo por nó do fio; a conclusão grava em paralelo) →
 * fim (check; as contas do fio voltam para ela) → despede (só ela e a frase final;
 * depois de ler, a plataforma). Quem trouxe os dados lê, do fim até a saída, uma
 * linha sobre a importação, e a saída espera o tempo de lê-la.
 */
export type FasePreparo = "chega" | "fala" | "preparo" | "fim" | "despede";

/** Tempos da coreografia (ms). Com movimento reduzido, tudo vale 0,35 disto. */
const TEMPOS_PREPARO = {
  passo: 1250,
  falaInicio: 120,
  falaPalavra: 90,
  falaEntrada: 500,
  depoisDaFala: 250,
  check: 120,
  acordaDoCheck: 1100,
  puxaOFio: 1700,
  leitura: 1400,
  /** Leitura a mais por palavra da linha dos dados, antes de a plataforma abrir. */
  leituraPorPalavra: 240,
} as const;

/** Com movimento reduzido, o ritmo é o mesmo, só mais curto. */
const FATOR_REDUZIDO = 0.35;

const palavrasDe = (texto: string) => texto.split(/\s+/).filter(Boolean);

/** Quanto dura uma fala de `n` palavras, do começo até a última palavra assentar. */
function duracaoFala(n: number): number {
  if (n <= 0) return 0;
  return TEMPOS_PREPARO.falaInicio + (n - 1) * TEMPOS_PREPARO.falaPalavra + TEMPOS_PREPARO.falaEntrada;
}

/** Um texto dito por ela: as palavras entram uma a uma. `desde` encadeia duas falas. */
function Fala({ texto, desde = 0, animar }: { texto: string; desde?: number; animar: boolean }) {
  if (!animar) return <>{texto}</>;
  return (
    <>
      {palavrasDe(texto).map((p, i) => (
        <span key={i}>
          {i > 0 ? " " : null}
          <span
            className={s.palavra}
            style={{ animationDelay: `${TEMPOS_PREPARO.falaInicio + (desde + i) * TEMPOS_PREPARO.falaPalavra}ms` }}
          >
            {p}
          </span>
        </span>
      ))}
    </>
  );
}

interface ContaVoo {
  id: number;
  x: number;
  y: number;
  anda: boolean;
}

interface EstadoPreparo {
  fase: FasePreparo;
  /** Passo atual, de 0 a 5 (5 = todos feitos). */
  prep: number;
  simbolo: EstadoSimbolo;
  /** O símbolo em voo ainda não pousou aqui: o deste palco fica escondido. */
  esconde: boolean;
  puxando: boolean;
  soltos: number[];
  contas: ContaVoo[];
  pousa: boolean;
}

const TOTAL = PREPARO.length;
const EXTRAS = ["voz", "email", "kit"] as const;

export interface PropsEtapaPreparando {
  /** Chamado depois de gravar a conclusão e navegar para a plataforma. */
  onConcluido: () => void;
  /** O provedor que o canal acabou de conectar (sem ele, lê das contas de canal). */
  provedor?: WhatsAppProvider | null;
  /** A barra de etapas sobe quando ela puxa o fio (a plataforma não tem a barra). */
  onRecolherBarra?: (sim: boolean) => void;
}

/**
 * O preparo: a assistente no meio, um passo grande por vez e um fio de cinco nós.
 * A conclusão é de verdade: os extras (voz, e-mail, kit) ficam marcados como
 * deixados para depois, o progresso vira "concluido" e a organização fecha o setup
 * (o guard para de mandar para /setup). Tudo isso roda enquanto o fio anda; o fim
 * espera a gravação. Sem gravar, ela não diz que está pronto.
 */
export function EtapaPreparando({ onConcluido, provedor, onRecolherBarra }: PropsEtapaPreparando) {
  const voo = useVooSimbolo();
  const vooRef = useRef(voo);
  vooRef.current = voo;
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const onConcluidoRef = useRef(onConcluido);
  onConcluidoRef.current = onConcluido;
  const recolherRef = useRef(onRecolherBarra);
  recolherRef.current = onRecolherBarra;

  const { data: org } = useOrganization();
  // A plataforma abre na tela inicial do modelo. A ida roda de dentro dos
  // temporizadores: lê o modelo mais novo pela ref, não o da hora do agendamento.
  const { modelo } = useModeloDoCRM();
  const modeloRef = useRef(modelo);
  modeloRef.current = modelo;
  const ferramenta = useFerramentaDaOrg((org as { id?: string } | null | undefined)?.id ?? null);
  const { data: ia } = useAIConfig();
  const { data: contas } = useChannelAccounts();
  const { data: progresso } = useSetupProgress();
  const checklist = useSetupChecklist();
  const salvarEtapa = useSaveSetupStep();
  const pularEtapa = useSkipSetupStep();
  const completar = useCompleteSetup();
  const { user } = useAuth();
  const { data: imports } = useImports();
  const importacao = useImportacaoEmSegundoPlano();
  // A hora da montagem basta: só decide se a importação de outra pessoa já parou.
  const [agora] = useState(() => Date.now());

  // As gravações leem sempre o valor mais novo (os objetos de mutation mudam a cada render).
  const gravacoes = useRef({ salvarEtapa, pularEtapa, completar, progresso });
  gravacoes.current = { salvarEtapa, pularEtapa, completar, progresso };

  const [mov] = useState(() => !movimentoReduzido());
  const t = (ms: number) => (mov ? ms : Math.round(ms * FATOR_REDUZIDO));

  const [st, setSt] = useState<EstadoPreparo>(() => ({
    fase: voo.ativo ? "chega" : "fala",
    prep: 0,
    simbolo: voo.ativo ? "carregando" : "fala",
    esconde: voo.ativo,
    puxando: false,
    soltos: [],
    contas: [],
    pousa: false,
  }));
  const set = (mudanca: Partial<EstadoPreparo> | ((a: EstadoPreparo) => Partial<EstadoPreparo>)) =>
    setSt((a) => ({ ...a, ...(typeof mudanca === "function" ? mudanca(a) : mudanca) }));

  const [erro, setErro] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState("");

  const montado = useRef(true);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  };
  const limpar = () => {
    timers.current.forEach(clearTimeout);
    timers.current.clear();
  };

  const empresa = org?.name?.trim() || null;
  const lead = textoDeApoio(empresa);
  const nTitulo = palavrasDe(TITULO_ABERTURA).length;
  const nAbertura = nTitulo + palavrasDe(lead).length;

  // O provedor do canal: o que acabou de conectar, ou o da primeira conta conectada.
  const provedorConectado =
    provedor ?? contas?.find((c) => c.is_active && c.estado === "conectada")?.provider ?? null;
  const dados: DadosDoPreparo = {
    empresa,
    setor: org?.business_sector,
    atendente: ia?.agent_name,
    canalConectado: checklist.canal.ok,
    provedor: provedorConectado,
    sistema: ferramenta.usa ? { usa: true, nome: ferramenta.nome } : null,
    funil: funilDasMarcas(progresso?.completed_steps),
    modeloAprovado: crmAprovado(progresso?.completed_steps, modelo !== null),
  };

  // A linha dos dados: o motor desta aba, senão o último lote do banco. Quem
  // começou do zero não lê nada sobre importação.
  const trouxe = escolhaDosDados(progresso?.completed_steps) === "trazer";
  const linhaDosDados = trouxe
    ? linhaDoPreparo(
        importacao.estado,
        resumoDoUltimoLote(imports ?? [], { rodandoAqui: importacao.rodandoAqui, euId: user?.id ?? null, agora }),
      )
    : null;
  // As etapas encadeadas por temporizador leem a linha de agora, não a da montagem.
  const linhaRef = useRef(linhaDosDados);
  linhaRef.current = linhaDosDados;
  const linhaAnunciada = useRef<string | null>(null);

  /* ---------- a conclusão de verdade ---------- */
  const conclusao = useRef<"parada" | "rodando" | "ok" | "erro">("parada");
  const chegouAoFim = useRef(false);
  const terminou = useRef(false);

  const gravar = async () => {
    const g = gravacoes.current;
    const feitos = new Set(g.progresso?.completed_steps ?? []);
    // Os extras não foram perguntados: ficam marcados como deixados para depois.
    for (const step of EXTRAS) {
      if (!feitos.has(step) && !feitos.has(`pulado:${step}`)) await gravacoes.current.pularEtapa.mutateAsync({ step });
    }
    await gravacoes.current.salvarEtapa.mutateAsync({ step: "concluido" });
    // Escreve no cache antes de invalidar: o guard não devolve a pessoa ao /setup.
    await gravacoes.current.completar.mutateAsync();
  };

  const mostrarErro = () => {
    setErro("Não consegui concluir agora. Confira a sua internet e tente de novo.");
    setAnuncio("Não deu para concluir.");
  };

  const concluir = () => {
    if (conclusao.current === "rodando" || conclusao.current === "ok") return;
    conclusao.current = "rodando";
    setErro(null);
    gravar().then(
      () => {
        if (!montado.current) return;
        conclusao.current = "ok";
        if (chegouAoFim.current) terminarPreparo();
      },
      () => {
        if (!montado.current) return;
        conclusao.current = "erro";
        if (chegouAoFim.current) mostrarErro();
      },
    );
  };

  const tentarDeNovo = () => {
    setErro(null);
    concluir();
  };

  /* ---------- despede: só ela e a frase final; depois de ler, a plataforma ---------- */
  const irParaPlataforma = async (origem: PontoSimbolo | null) => {
    if (mov && origem) {
      const ponto = await rolarAteEMedir("p-simbolo");
      if (!montado.current) return;
      // Sem legenda: o viajante leva só o símbolo até o canto da plataforma.
      vooRef.current.legenda(null);
      vooRef.current.pousar(ponto ?? origem, "acordada");
    }
    // Direto ao destino, sem passar por "/": a Chegada da casca lê o `state` ao montar.
    navigateRef.current(caminhoInicial(modeloRef.current), { replace: true, state: { chegada: true } });
    onConcluidoRef.current();
  };

  const despedir = (origem: PontoSimbolo | null) => {
    recolherRef.current?.(true);
    set({ fase: "despede", simbolo: mov ? "fala" : "acordada", contas: [] });
    setAnuncio(FALA_FINAL);
    const fala = mov ? duracaoFala(palavrasDe(FALA_FINAL).length) : 0;
    // A linha dos dados fica na tela até a saída: o tempo de lê-la não encurta
    // com movimento reduzido (é leitura, não animação).
    const linha = linhaRef.current;
    const leituraDaLinha = linha ? palavrasDe(linha).length * TEMPOS_PREPARO.leituraPorPalavra : 0;
    if (mov) later(() => set({ simbolo: "acordada" }), fala);
    later(() => void irParaPlataforma(origem), fala + t(TEMPOS_PREPARO.leitura) + leituraDaLinha);
  };

  /* ---------- puxar o fio: cada nó solta a sua conta, que volta para ela ---------- */
  const puxarFio = async () => {
    const src = mov ? await rolarAteEMedir("p-simbolo") : null;
    if (!montado.current) return;
    limpar();
    if (!src) {
      despedir(null);
      return;
    }
    recolherRef.current?.(true);
    set({ puxando: true, soltos: [], contas: [], simbolo: "carregando", pousa: false });
    [4, 3, 2, 1, 0].forEach((i, k) => {
      later(() => {
        const b = medirSimbolo(`pn-${i}`);
        if (!b) {
          set((a) => ({ soltos: [...a.soltos, i] }));
          return;
        }
        set((a) => ({ soltos: [...a.soltos, i], contas: [...a.contas, { id: i, x: b.x, y: b.y, anda: false }] }));
        later(
          () =>
            set((a) => ({
              contas: a.contas.map((c) => (c.id === i ? { ...c, x: src.x, y: src.y, anda: true } : c)),
            })),
          40,
        );
      }, k * 90);
    });
    const chega = 4 * 90 + 40 + 780;
    later(() => set({ contas: [], simbolo: "acordada", pousa: true }), chega);
    later(() => despedir(src), chega + 300);
  };

  /* ---------- fim: só depois de a conclusão gravar ---------- */
  const terminarPreparo = () => {
    if (terminou.current) return;
    terminou.current = true;
    set({ prep: TOTAL });
    const linha = linhaRef.current;
    linhaAnunciada.current = linha;
    setAnuncio(linha ? `Sua plataforma está pronta. ${linha}` : "Sua plataforma está pronta.");
    later(() => set({ fase: "fim", simbolo: "check" }), t(TEMPOS_PREPARO.check));
    later(() => set({ simbolo: "acordada" }), t(TEMPOS_PREPARO.acordaDoCheck));
    later(() => void puxarFio(), t(TEMPOS_PREPARO.puxaOFio));
  };

  const chegarAoFim = () => {
    chegouAoFim.current = true;
    if (conclusao.current === "ok") terminarPreparo();
    else if (conclusao.current === "erro") mostrarErro();
    // "rodando": a gravação termina e chama terminarPreparo.
  };

  /* ---------- preparo: um passo grande por vez; a conclusão grava em paralelo ---------- */
  const iniciarPreparo = () => {
    const passo = t(TEMPOS_PREPARO.passo);
    set({ fase: "preparo", prep: 0, simbolo: "carregando", puxando: false, soltos: [], contas: [], pousa: false });
    setAnuncio(`${PREPARO[0].titulo}…`);
    concluir();
    for (let i = 1; i < TOTAL; i++) {
      later(() => {
        set({ prep: i });
        setAnuncio(`${PREPARO[i].titulo}…`);
      }, passo * i);
    }
    later(chegarAoFim, passo * TOTAL);
  };

  const falarAbertura = () => {
    if (!mov) {
      iniciarPreparo();
      return;
    }
    set({ fase: "fala", simbolo: "fala" });
    later(iniciarPreparo, duracaoFala(nAbertura) + TEMPOS_PREPARO.depoisDaFala);
  };

  /* ---------- chegada: vindo da conversa, o símbolo em voo pousa no meio ---------- */
  useEffect(() => {
    montado.current = true;
    // Um marcador por execução: no StrictMode a 1ª execução para no próximo await.
    let vivo = true;
    (async () => {
      if (!vooRef.current.ativo) {
        falarAbertura();
        return;
      }
      const el = await esperarElemento("p-simbolo");
      if (!vivo) return;
      const alvo = el ? await rolarAteEMedir(el) : null;
      if (!vivo) return;
      vooRef.current.legenda(null);
      if (alvo) await vooRef.current.voar(alvo, { duracaoMs: DURACAO_VOO_LONGO_MS, estado: "carregando" });
      if (!vivo) return;
      vooRef.current.soltar();
      set({ esconde: false });
      falarAbertura();
    })();
    return () => {
      vivo = false;
      montado.current = false;
      limpar();
      recolherRef.current?.(false);
    };
    // Só na montagem.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // O título fica escondido enquanto o símbolo em voo não pousa; o foco que
  // ficou no body (ou na fase, como reserva) passa a ele quando aparece.
  const secao = useRef<HTMLElement>(null);
  const tituloVisivel = st.fase !== "chega";
  useEffect(() => {
    if (!tituloVisivel) return;
    const ativo = document.activeElement;
    const perdido = !ativo || ativo === document.body || ativo === document.documentElement || (ativo !== secao.current && !!secao.current && ativo.contains(secao.current));
    if (perdido) document.getElementById("p-titulo")?.focus({ preventScroll: true });
  }, [tituloVisivel]);

  const { fase } = st;
  const mostraLinha = !!linhaDosDados && (fase === "fim" || fase === "despede");

  // A importação pode terminar com a linha já na tela: a mudança também é anunciada.
  useEffect(() => {
    if (!mostraLinha || !linhaDosDados || linhaDosDados === linhaAnunciada.current) return;
    linhaAnunciada.current = linhaDosDados;
    setAnuncio(linhaDosDados);
  }, [mostraLinha, linhaDosDados]);

  const pronto = st.prep >= TOTAL;
  const mostraTexto = fase !== "chega";
  const mostraPassos = fase === "preparo" || fase === "fim" || fase === "despede";
  const animar = fase === "fala";
  const some = fase === "despede" || undefined;
  const titulo = pronto ? TITULO_PRONTO : TITULO_ABERTURA;
  const faseDo = (i: number) =>
    !mostraPassos ? undefined : i < st.prep ? "feito" : i === st.prep ? "ativo" : undefined;
  const escala = st.puxando || !mostraPassos ? 0 : Math.min(st.prep, TOTAL - 1) / (TOTAL - 1);

  return (
    <section
      ref={secao}
      className={s.prep}
      aria-labelledby="p-titulo"
      data-etapa="preparando"
      data-fase={fase}
      data-testid="preparando"
    >
      <p className={s.sr} role="status" aria-live="polite">
        {anuncio}
      </p>
      <div className={s.wrap} aria-hidden="true">
        <span id="p-simbolo" className={cx(s.simbolo, st.esconde && s.oculto, st.pousa && s.pousa)}>
          <Simbolo decorativo tamanho={112} estado={st.simbolo} digitando={st.simbolo === "fala"} />
        </span>
      </div>
      <div className={s.corpo}>
        <h1 id="p-titulo" tabIndex={-1} className={cx(s.titulo, !mostraTexto && s.escondido)} data-some={some}>
          <Fala key={titulo} texto={titulo} animar={animar} />
        </h1>
        <p className={cx(s.sub, !mostraTexto && s.escondido)} data-some={some}>
          <Fala texto={lead} desde={nTitulo} animar={animar} />
        </p>
        <div className={cx(s.agora, !mostraPassos && s.escondido)} data-some={some}>
          {PREPARO.map((p, i) => (
            <div
              key={p.titulo}
              className={s.item}
              data-fase={faseDo(i)}
              aria-hidden={faseDo(i) === "ativo" ? "false" : "true"}
            >
              <span className={s.itemT}>{p.titulo}</span>
              <span className={s.itemD}>{p.detalhe(dados)}</span>
            </div>
          ))}
        </div>
        <div className={cx(s.fio, !mostraPassos && s.escondido)} aria-hidden="true" data-some={some}>
          <div className={s.trilho}>
            <span
              className={cx(s.fill, st.puxando && s.puxando)}
              style={{ transform: `scaleX(${escala.toFixed(4)})` }}
            />
          </div>
          <ol className={s.nos}>
            {PREPARO.map((p, i) => (
              <li key={p.titulo} className={s.no} data-fase={faseDo(i)} data-solto={st.soltos.includes(i) || undefined}>
                <span id={`pn-${i}`} className={s.ponto}>
                  <svg viewBox="0 0 24 24">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <p className={cx(s.conta, !mostraPassos && s.escondido)} data-some={some}>
          {pronto ? `${TOTAL} de ${TOTAL} concluídos` : `Passo ${st.prep + 1} de ${TOTAL}`}
        </p>
        {/* Sem data-some: a linha dos dados continua à vista na despedida. */}
        {mostraLinha ? (
          <p className={s.sub} data-testid="preparando-dados">
            {linhaDosDados}
          </p>
        ) : null}
        {/* A frase final, grande, logo abaixo do símbolo: camada por cima do título. */}
        <div
          className={s.falaFinal}
          data-fase={fase === "despede" ? "ativo" : undefined}
          aria-hidden={fase === "despede" ? "false" : "true"}
        >
          {fase === "despede" ? (
            <p className={s.falaT} data-testid="preparando-frase">
              <Fala texto={FALA_FINAL} animar={mov} />
            </p>
          ) : null}
        </div>
      </div>
      {erro ? (
        <div className={s.falha}>
          <Aviso
            tom="erro"
            titulo="Não deu para concluir"
            acao={
              <Botao variante="contorno" tamanho="compacto" onClick={tentarDeNovo}>
                Tentar de novo
              </Botao>
            }
          >
            {erro}
          </Aviso>
        </div>
      ) : null}
      {st.contas.length > 0 && typeof document !== "undefined"
        ? createPortal(
            st.contas.map((c) => (
              <span
                key={c.id}
                className={cx(s.contaVoo, c.anda && s.anda)}
                style={{ left: c.x, top: c.y }}
                aria-hidden="true"
              />
            )),
            document.body,
          )
        : null}
    </section>
  );
}
