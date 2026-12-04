import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useSetupProgress } from "@/hooks/useSetup";
import { useSetupChecklist } from "@/hooks/useSetupChecklist";
import type { WhatsAppProvider } from "@/hooks/useWhatsAppConfig";
import { FASES, faseAnterior, faseInicial, proximaFase, type Fase } from "@/components/setup/fase";
import { TelaDados } from "@/components/setup/dados";
import { ConversaSetup } from "@/components/setup/conversa/ConversaSetup";
import { EtapaDespertar } from "@/components/setup/despertar";
import { TelaModelo } from "@/components/setup/modelo";
import { EtapaPreparando } from "@/components/setup/preparando";
import { TelaCanal } from "@/components/setup/telas/TelaCanal";
import { esquecerPrimeirosPassos } from "@/lib/voltaDaConexao";
import estilos from "./Setup.module.css";

export interface PropsFluxoSetup {
  /** A fase atual (null enquanto o progresso carrega), para a barra de etapas. */
  onFase?: (fase: Fase | null) => void;
  /** O preparo puxa o fio: a barra de etapas sobe antes de a plataforma abrir. */
  onRecolherBarra?: (sim: boolean) => void;
  /**
   * A fase mais adiante a que a pessoa chegou nesta visita (onde ela estava antes do "Voltar"):
   * na barra, os passos antes dela continuam feitos.
   */
  onAlcancada?: (fase: Fase | null) => void;
}

/** Dois "Voltar" mais perto que isso são um clique duplo: só o primeiro conta. */
const VOLTAR_DUPLO_MS = 400;

/** Progresso que ainda não existe (`null`) vale como o do começo, a mesma regra do aviso do Dashboard. */
const PROGRESSO_VAZIO = { completed_steps: [] as string[], current_step: null as string | null };

/** O que a página pede ao fluxo de fora dele: o "Voltar" e os passos da barra de etapas. */
export interface ControleDoFluxo {
  /** Volta para a fase anterior da trilha (`faseAnterior`). No despertar e no preparo, nada muda. */
  voltar(): void;
  /**
   * O clique num passo da barra. Um passo feito (antes da fase mais adiante desta
   * visita) abre como revisão, como o "Voltar"; a fase mais adiante volta em modo
   * normal; o atual, os de depois e o clique duplo (VOLTAR_DUPLO_MS) não mudam nada.
   */
  irPara(fase: Fase): void;
}

/**
 * As partes do onboarding, na ordem da jornada: a assistente se apresenta,
 * conversa sobre o negócio, monta o CRM planejado com a pessoa, recebe os
 * dados, volta para escrever a atendente, liga o canal (com "Fazer depois") e
 * prepara a plataforma. Reabrir cai na parte certa pelo progresso salvo
 * (`faseInicial`), e cada parte leva à primeira ainda aberta depois dela
 * (`proximaFase`).
 *
 * O "Voltar" da barra abre a fase anterior como revisão: nada do que foi feito se
 * perde, e seguir dali leva de novo à primeira fase aberta, onde a pessoa estava. Um clique
 * num passo feito da barra faz o mesmo; o passo onde ela parou volta em modo normal.
 *
 * A chave da Anthropic não tem fase: da apresentação se vai direto à conversa,
 * com ou sem ela. A conversa oferece a chave quando a IA da plataforma falha.
 */
export const FluxoSetup = forwardRef<ControleDoFluxo, PropsFluxoSetup>(function FluxoSetup(
  { onFase, onRecolherBarra, onAlcancada },
  ref,
) {
  const { data: progresso, isLoading } = useSetupProgress();
  const checklist = useSetupChecklist();
  const [fase, setFaseNaTela] = useState<Fase | null>(null);
  // A fase da tela e a visita dela (conta cada troca), lidas sem esperar o render: o aviso de uma
  // tela que já saiu (o "Aprovar" que terminou de gravar depois do "Voltar") não move o fluxo,
  // nem quando a mesma fase já voltou à tela numa visita nova.
  const faseRef = useRef<Fase | null>(null);
  const visitaRef = useRef(0);
  // A fase aberta pelo "Voltar": ela já está fechada, e a tela mostra o que está guardado.
  const [revisao, setRevisao] = useState(false);
  // O "Voltar" deixa o foco na barra: na troca, ele vai para o título da fase.
  const voltouPelaBarra = useRef(false);
  // O botão "Voltar" fica no mesmo lugar: um clique duplo voltaria duas fases.
  const ultimoVoltar = useRef(0);
  // A fase mais adiante desta visita: a revisão não a muda.
  const [alcancada, setAlcancada] = useState<Fase | null>(null);
  const setFase = useCallback((proxima: Fase, comoRevisao = false) => {
    faseRef.current = proxima;
    visitaRef.current += 1;
    setRevisao(comoRevisao);
    setFaseNaTela(proxima);
    if (!comoRevisao) setAlcancada((antes) => (antes && FASES.indexOf(antes) >= FASES.indexOf(proxima) ? antes : proxima));
  }, []);
  // A fase em que o onboarding abriu nesta visita ainda é a da tela: a conversa
  // diz "bem-vindo de volta" só na reabertura, não quando chega da fase anterior.
  const [retomada, setRetomada] = useState(true);
  // O resultado do canal nesta visita: vale mais que a leitura do banco (que
  // pode ainda não ter voltado). `undefined` = o canal não passou por aqui.
  const [canal, setCanal] = useState<{ provedor: WhatsAppProvider | null } | undefined>(undefined);
  const raiz = useRef<HTMLDivElement>(null);
  const ultimaFase = useRef<Fase | null>(null);

  // O "Aprovar" do Seu CRM gravando: trocar de fase no meio deixaria a gravação sem tela.
  const gravandoModelo = useRef(false);

  const esqueceuRef = useRef(false);
  useEffect(() => {
    // `null` (sem linha ainda) é o começo: sem isto, o fluxo ficaria parado em "Abrindo o onboarding…".
    if (fase || isLoading || progresso === undefined) return;
    const inicial = faseInicial(progresso ?? PROGRESSO_VAZIO);
    // Fora de "Seus dados", uma ida ou volta da conversa "Conectar meu sistema"
    // nesta aba é velha (a etapa fechou por outro caminho): sem isto, um Refazer
    // logo depois fecharia "Seus dados" sozinha. Uma vez (StrictMode).
    if (inicial !== "dados" && !esqueceuRef.current) {
      esqueceuRef.current = true;
      esquecerPrimeirosPassos();
    }
    setFase(inicial);
  }, [fase, isLoading, progresso, setFase]);

  /** A fase `de`, na visita `visita`, terminou: segue para a primeira ainda aberta depois dela. */
  const seguir = (de: Fase, visita: number) => {
    if (faseRef.current !== de || visitaRef.current !== visita) return;
    const proxima = proximaFase(de, progresso?.completed_steps);
    if (!proxima) return;
    setRetomada(false);
    setFase(proxima);
  };

  useImperativeHandle(ref, () => ({
    voltar() {
      if (gravandoModelo.current) return;
      const agora = Date.now();
      if (agora - ultimoVoltar.current < VOLTAR_DUPLO_MS) return;
      const atual = faseRef.current;
      const anterior = atual ? faseAnterior(atual) : null;
      if (!anterior) return;
      ultimoVoltar.current = agora;
      setRetomada(false);
      voltouPelaBarra.current = true;
      setFase(anterior, true);
    },
    irPara(destino) {
      if (gravandoModelo.current) return;
      // Mesma guarda do "Voltar": um "Voltar" e um clique num passo, colados, contam um.
      const agora = Date.now();
      if (agora - ultimoVoltar.current < VOLTAR_DUPLO_MS) return;
      const atual = faseRef.current;
      // O preparo grava a conclusão: um clique o desmontaria no meio.
      if (!atual || atual === "preparando" || destino === atual) return;
      // Até onde a pessoa já foi nesta visita: os passos de depois usam as respostas de antes.
      const limite = Math.max(FASES.indexOf(atual), alcancada ? FASES.indexOf(alcancada) : -1);
      const alvo = FASES.indexOf(destino);
      if (alvo < 0 || alvo > limite) return;
      ultimoVoltar.current = agora;
      setRetomada(false);
      voltouPelaBarra.current = true;
      // Passo feito: revisão, como o "Voltar". O mais adiante (onde parou): o modo normal, de onde ela segue.
      setFase(destino, alvo < limite);
    },
  }));

  const onFaseRef = useRef(onFase);
  onFaseRef.current = onFase;
  useEffect(() => {
    onFaseRef.current?.(fase);
  }, [fase]);

  const onAlcancadaRef = useRef(onAlcancada);
  onAlcancadaRef.current = onAlcancada;
  useEffect(() => {
    onAlcancadaRef.current?.(alcancada);
  }, [alcancada]);

  // Na troca de fase o botão clicado some junto com a fase antiga; sem isto o
  // foco cairia no body. A fase nova tem a vez (o despertar foca o botão dela);
  // se em 100 ms ninguém focou nada, o foco vai para o título. Título ainda
  // escondido (o preparo espera o símbolo pousar para mostrá-lo): o foco fica
  // na própria fase, e ela o passa ao título quando ele aparecer. Pelo "Voltar",
  // o foco ainda está na barra: ele vai para o título do mesmo jeito.
  useEffect(() => {
    if (!fase || ultimaFase.current === fase) return;
    const primeira = ultimaFase.current === null;
    ultimaFase.current = fase;
    const pelaBarra = voltouPelaBarra.current;
    voltouPelaBarra.current = false;
    if (primeira) return;
    const id = setTimeout(() => {
      const ativo = document.activeElement;
      const semDono = !ativo || ativo === document.body || ativo === document.documentElement;
      const naBarra = pelaBarra && !!ativo && !raiz.current?.contains(ativo);
      if (!semDono && !naBarra) return;
      const titulo = raiz.current?.querySelector<HTMLElement>("h1");
      if (titulo) {
        if (!titulo.hasAttribute("tabindex")) titulo.setAttribute("tabindex", "-1");
        titulo.focus({ preventScroll: true });
      }
      if (document.activeElement === titulo && titulo) return;
      raiz.current?.focus({ preventScroll: true });
    }, 100);
    return () => clearTimeout(id);
  }, [fase]);

  const espera = (
    <div className={estilos.espera} data-testid="setup-step-loading" role="status">
      Abrindo o onboarding…
    </div>
  );

  if (!fase) return espera;

  // "Fazer depois" no Refazer, com o canal já conectado de antes, não desconecta nada.
  const conectado = canal?.provedor != null || checklist.canal.ok;
  // No vitest a conversa anda sem esperar; fora dele, `undefined` usa o ritmo da conversa.
  const atraso = import.meta.env.MODE === "test" ? 0 : undefined;
  // A visita desta tela: os avisos dela levam o número junto (`seguir`).
  const visita = visitaRef.current;

  return (
    // `key` pela fase: a parte que entra aparece de leve (só opacidade: o
    // símbolo em voo mede a posição dos alvos no meio da entrada).
    <div key={fase} ref={raiz} className={estilos.fase} data-fase={fase} tabIndex={-1}>
      {fase === "despertar" && (
        <EtapaDespertar conectado={conectado} revisao={revisao} onContinuar={() => seguir("despertar", visita)} />
      )}
      {fase === "conversa" && (
        <ConversaSetup
          parte="negocio"
          retomada={retomada}
          revisao={revisao}
          onTerminar={() => seguir("conversa", visita)}
          atraso={atraso}
        />
      )}
      {fase === "modelo" && (
        <TelaModelo
          onPronto={() => seguir("modelo", visita)}
          aoGravar={(gravando) => {
            gravandoModelo.current = gravando;
          }}
        />
      )}
      {/* Vinda do "Seu CRM" por um clique: a tela segura os cliques da chegada. */}
      {fase === "dados" && <TelaDados onPronto={() => seguir("dados", visita)} guardarChegada={!retomada} />}
      {fase === "atendente" && (
        <ConversaSetup
          parte="atendente"
          retomada={retomada}
          revisao={revisao}
          onTerminar={() => seguir("atendente", visita)}
          atraso={atraso}
        />
      )}
      {fase === "canal" && (
        <TelaCanal
          onPronto={(r: { provedor: WhatsAppProvider | null }) => {
            setCanal({ provedor: r.provedor });
            seguir("canal", visita);
          }}
        />
      )}
      {fase === "preparando" && (
        <EtapaPreparando onConcluido={() => {}} provedor={canal?.provedor} onRecolherBarra={onRecolherBarra} />
      )}
    </div>
  );
});
