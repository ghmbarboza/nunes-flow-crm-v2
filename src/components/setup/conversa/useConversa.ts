import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAIConfig } from "@/hooks/useAIConfig";
import {
  SKIPPED_PREFIX, useOrganization, useSaveSetupStep, useSetupProgress, useSkipSetupStep, useUpdateOrganization, type SetupStepKey,
} from "@/hooks/useSetup";
import { interpretarEscolha, reformulacaoDasOpcoes, type Opcao } from "./interpretar";
import {
  etapaDeRetomada, interpretarResposta, patchDaResposta, proximoTurno, resumoDaResposta, turno as turnoPorId, valorInicial,
  type ContextoConversa, type ParteDaConversa, type Turno,
} from "./roteiro";
import type { ConteudoRico, Dialogo, OpcoesDaPergunta, Resposta, ResultadoAcao } from "./dialogo";
import { ACOES } from "./acoes";
import { mensagemDe } from "./acoes/comum";
import { useServicos, type FimDoPedidoDeChave } from "./servicos";
import { movimentoReduzido } from "@/components/via/simbolo";
import { relerFerramentas, useSistemasDaOrg, type LinhaFerramenta } from "@/lib/ferramentaExterna";
import { CRM_PROVIDERS, useCrmConnections, type CrmConnection } from "@/hooks/useCrmConnections";

/**
 * O motor da conversa: percorre o roteiro, fala, pergunta e espera a resposta
 * digitada: a única forma de interação. Cada resposta é gravada NA HORA
 * (perfil ou organização), e a etapa do assistente é marcada como concluída
 * quando a conversa sai dela. Fechar no meio não perde nada:
 * `setup_progress.current_step` diz onde recomeçar e as perguntas abrem já
 * com o que está no banco.
 *
 * Os turnos de ação (atendente, funil, canal…) rodam como roteiros em código
 * (acoes/) por cima do mesmo mecanismo: eles chamam `perguntar` e esperam a
 * mesma caixa de texto. Erro nunca trava a conversa: a plataforma conta o que
 * houve e segue, ou pergunta de novo.
 *
 * A transcrição vive só em memória. O que importa está no banco; reabrir mostra
 * a abertura de "bem-vindo de volta" e segue da etapa salva.
 */
export interface Mensagem {
  id: string;
  de: "plataforma" | "voce";
  texto?: string;
  conteudo?: ConteudoRico;
  /** O que a pessoa vê junto: as falas desde a última resposta, mais a resposta. */
  grupo: string;
  turnoId: string;
}

/** O que o campo de resposta mostra para a pergunta ativa. */
export interface PerguntaAtiva {
  /** Muda a cada pergunta: o campo remonta limpo. */
  chave: string;
  turnoId: string;
  etapa: SetupStepKey;
  opcoes?: Opcao[];
  exemplo?: string;
  multilinha?: boolean;
  obrigatorio: boolean;
  /** Como a resposta em branco aparece no balão (só quando não é obrigatória). */
  pular?: string;
  secreto?: boolean;
  max: number;
  testid?: string;
  valorInicial: string;
}

interface RespostaCrua { texto: string; vazio: boolean; cancelada?: boolean }

/** Quando a resposta não foi entendida: pergunta de novo, com as alternativas na frase, como uma pessoa faria. */
const naoEntendi = (reformulacao: string) => `Não peguei bem. ${reformulacao}`;
const reformularOpcoes = (opcoes: Opcao[]) => {
  const alternativas = reformulacaoDasOpcoes(opcoes);
  return alternativas ? `É ${alternativas}?` : "Pode dizer de outro jeito?";
};
const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
// O erro do banco chega como objeto comum: o `mensagemDe` lê o `message` dele.
let seq = 0;
const novoId = () => `m${++seq}`;

export interface OpcoesConversa {
  /** A conversa acabou (a última fala foi dita): quem chama segue para o preparo. */
  onTerminar: () => void;
  /**
   * Pausa fixa de "digitando" antes de cada balão (ms). Zero nos testes. Sem
   * valor, vale o ritmo de fala da assistente (`pausaDaFala`).
   */
  atraso?: number;
  /** Falso segura o primeiro oi (o chat ainda está abrindo). Padrão: true. */
  iniciar?: boolean;
  /** A visita em curso: a do negócio ou a da atendente. */
  parte: ParteDaConversa;
  /** A fase abriu numa reabertura do onboarding, não vinda da fase anterior. */
  retomada?: boolean;
  /** A pessoa voltou a esta parte pelo "Voltar" da barra (`ContextoConversa.revisao`). */
  revisao?: boolean;
}

/** Tempo para ler a despedida antes de a conversa sair. */
const PAUSA_ANTES_DE_SAIR_MS = 1800;

/**
 * O ritmo de fala sem `atraso`: espera 420 ms antes da primeira fala de uma
 * vez (260 ms antes das seguintes), mostra "digitando" pelo tamanho do texto
 * (420 ms + 13 ms por letra, no máximo 1,5 s) e então o balão entra. Com
 * movimento reduzido, tudo × 0,35.
 */
export function pausaDaFala(texto: string, primeira: boolean, reduzido = false): { espera: number; digitando: number } {
  const k = reduzido ? 0.35 : 1;
  return {
    espera: Math.round((primeira ? 420 : 260) * k),
    digitando: Math.round(Math.min(1500, 420 + texto.length * 13) * k),
  };
}

const maisRecente = <T extends { created_at: string }>(lista: readonly T[]): T | undefined =>
  [...lista].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))[0];

/**
 * De onde os dados da empresa já vêm, para a pergunta do sistema dizer "além do X":
 * o sistema conectado (ou conectando) mais recente; senão, o CRM conectado
 * (`connected`: uma importação que falhou fica `error` e não conta) que sincronizou
 * por último, ou o mais recente se nenhum sincronizou; senão, null.
 */
export function sistemaDeOrigemDe(linhas: readonly LinhaFerramenta[], conexoes: readonly CrmConnection[] | undefined): string | null {
  const sistema = maisRecente(linhas.filter((l) => (l.status === "conectada" || l.status === "conectando") && l.nome?.trim()));
  if (sistema) return sistema.nome!.trim();
  const conectadas = (conexoes ?? []).filter((c) => c.status === "connected");
  const sincronizadas = conectadas.filter((c) => c.last_sync_at);
  const crm = sincronizadas.length
    ? [...sincronizadas].sort((a, b) => (a.last_sync_at! < b.last_sync_at! ? 1 : a.last_sync_at! > b.last_sync_at! ? -1 : 0))[0]
    : maisRecente(conectadas);
  const rotulo = crm ? CRM_PROVIDERS.find((p) => p.id === crm.provider)?.label.trim() : undefined;
  return rotulo || null;
}

export function useConversa({ onTerminar, atraso, iniciar = true, parte, retomada, revisao = false }: OpcoesConversa) {
  const { user, profile, refreshProfile } = useAuth();
  const { data: org, isLoading: carregandoOrg } = useOrganization();
  const { data: progresso, isLoading: carregandoProgresso } = useSetupProgress();
  const { data: agente } = useAIConfig();
  const atualizarOrg = useUpdateOrganization();
  const salvarEtapa = useSaveSetupStep();
  const pularEtapaDb = useSkipSetupStep();

  // O roteiro roda como uma função assíncrona longa e pode passar da hora da
  // tela: `vivo` diz se ela ainda está montada.
  const vivo = useRef(true);

  // O pedido da chave em aberto: o diálogo (fora dos balões) na tela e quem
  // espera a resposta. Um de cada vez; a atendente só pede um.
  const [chaveAberta, setChaveAberta] = useState(false);
  const pedidoDeChave = useRef<((r: FimDoPedidoDeChave) => void) | null>(null);
  const pedirChave = useCallback(() => new Promise<FimDoPedidoDeChave>((resolve) => {
    if (!vivo.current) { resolve("depois"); return; }
    pedidoDeChave.current?.("depois");
    pedidoDeChave.current = resolve;
    setChaveAberta(true);
  }), []);
  const fecharChave = useCallback((r: FimDoPedidoDeChave) => {
    const resolver = pedidoDeChave.current;
    pedidoDeChave.current = null;
    setChaveAberta(false);
    resolver?.(r);
  }, []);
  const servicos = useServicos({ pedirChave });
  // Carregadas desde já: a reação à pergunta do sistema lê o que foi lido
  // (`situacaoDoSistema`), e a pergunta diz "além do X" quando os dados já vêm de um sistema.
  const orgId = typeof (org as Record<string, unknown> | null | undefined)?.id === "string" ? ((org as Record<string, unknown>).id as string) : null;
  const { linhas: sistemas } = useSistemasDaOrg(orgId);
  // Relê uma vez ao abrir: a conversa de conexão grava fora deste store, e a volta
  // pelo navegador não relê. Sem isso a pergunta e a reação leriam um banco velho.
  const relida = useRef<string | null>(null);
  useEffect(() => {
    if (!orgId || relida.current === orgId) return;
    relida.current = orgId;
    void relerFerramentas(orgId);
  }, [orgId]);
  const { data: conexoesCrm } = useCrmConnections();
  const sistemaDeOrigem = useMemo(() => sistemaDeOrigemDe(sistemas, conexoesCrm), [sistemas, conexoesCrm]);

  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [turnoAtual, setTurnoAtual] = useState<Turno | null>(null);
  const [pergunta, setPergunta] = useState<PerguntaAtiva | null>(null);
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [digitando, setDigitando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  // O roteiro chegou ao fim (a última fala já foi dita).
  const [encerrada, setEncerrada] = useState(false);
  // Marcas desta sessão (etapa concluída / pulada): a trilha reage na hora,
  // sem esperar o refetch de setup_progress.
  const [marcas, setMarcas] = useState<string[]>([]);

  // O roteiro roda como uma função assíncrona longa: o que ele lê no meio do
  // caminho vem de refs, não do closure de uma renderização antiga.
  const respostasRef = useRef<Record<string, string>>({});
  const marcasRef = useRef<string[]>([]);
  const grupoRef = useRef(1);
  const pendente = useRef<{ resolver: (r: RespostaCrua) => void } | null>(null);
  const iniciou = useRef(false);
  useEffect(() => () => {
    vivo.current = false;
    pendente.current?.resolver({ texto: "", vazio: true, cancelada: true });
    pendente.current = null;
    // A tela saiu com o diálogo da chave aberto: vale "depois", e ninguém fica esperando.
    const resolver = pedidoDeChave.current;
    pedidoDeChave.current = null;
    resolver?.("depois");
  }, []);

  const carregando = carregandoOrg || carregandoProgresso || !progresso;

  const ctx: ContextoConversa = useMemo(() => ({
    parte,
    retomada,
    revisao,
    perfil: profile ? { full_name: profile.full_name, phone: profile.phone } : null,
    org: (org as Record<string, unknown> | null) ?? null,
    agente: agente ? { agent_name: agente.agent_name } : null,
    respostas,
    concluidas: Array.from(new Set([...(progresso?.completed_steps ?? []), ...marcas])),
    // Pelas etapas fechadas, não pelo `current_step`: depois do canal ele aponta para "voz".
    retomarEm: etapaDeRetomada([...(progresso?.completed_steps ?? []), ...marcas]),
    sistemaDeOrigem,
  }), [parte, retomada, revisao, profile, org, agente, respostas, progresso, marcas, sistemaDeOrigem]);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const contexto = (): ContextoConversa => ({
    ...ctxRef.current,
    respostas: { ...respostasRef.current },
    concluidas: Array.from(new Set([...ctxRef.current.concluidas, ...marcasRef.current])),
  });

  /**
   * Na revisão (o "Voltar" da barra), etapa já concluída não é gravada de novo: o progresso não
   * muda, e uma falha ao regravar não aparece para quem só reviu. Etapa pulada grava, porque a
   * revisão pode ter feito o que tinha ficado para depois.
   */
  const jaConcluidaNaRevisao = (etapa: SetupStepKey) => !!ctxRef.current.revisao && contexto().concluidas.includes(etapa);

  const marcar = (marca: string) => {
    if (marcasRef.current.includes(marca)) return;
    marcasRef.current = [...marcasRef.current, marca];
    setMarcas(marcasRef.current);
  };
  const guardarResposta = (id: string, valor: string | undefined) => {
    const proximo = { ...respostasRef.current };
    if (valor === undefined) delete proximo[id];
    else proximo[id] = valor;
    respostasRef.current = proximo;
    setRespostas(proximo);
  };

  const novaMensagem = (m: Omit<Mensagem, "id" | "grupo">): string => {
    const id = novoId();
    // O grupo é lido AGORA: o updater do React roda depois, e a resposta da
    // pessoa já teria aberto o grupo seguinte.
    const grupo = `g${grupoRef.current}`;
    setMensagens((prev) => [...prev, { ...m, id, grupo }]);
    return id;
  };

  /** Balões da plataforma, um de cada vez, com a pausa de "digitando". */
  const falar = async (textos: string | string[], turnoId: string) => {
    const lista = (Array.isArray(textos) ? textos : [textos]).filter(Boolean);
    for (const [i, texto] of lista.entries()) {
      if (atraso === undefined) {
        const p = pausaDaFala(texto, i === 0, movimentoReduzido());
        await esperar(p.espera);
        if (!vivo.current) return;
        setDigitando(true);
        await esperar(p.digitando);
        if (!vivo.current) return;
        setDigitando(false);
      } else if (atraso > 0) {
        setDigitando(true);
        await esperar(atraso);
        if (!vivo.current) return;
        setDigitando(false);
      }
      novaMensagem({ de: "plataforma", texto, turnoId });
    }
  };
  const mostrar = async (conteudo: ConteudoRico, turnoId: string) => novaMensagem({ de: "plataforma", conteudo, turnoId });
  const atualizar = (id: string, conteudo: ConteudoRico | null) =>
    setMensagens((prev) => (conteudo === null ? prev.filter((m) => m.id !== id) : prev.map((m) => (m.id === id ? { ...m, conteudo } : m))));
  /** A resposta fecha o grupo: o que vier depois já é a próxima troca. */
  const balaoDaPessoa = (texto: string, turnoId: string) => {
    novaMensagem({ de: "voce", texto, turnoId });
    grupoRef.current += 1;
  };

  /** Mostra o campo e espera a pessoa responder (ou a espera ser cancelada). */
  const esperarResposta = (p: Omit<PerguntaAtiva, "chave">, sinal?: AbortSignal) => new Promise<RespostaCrua>((resolve) => {
    if (!vivo.current || sinal?.aborted) { resolve({ texto: "", vazio: true, cancelada: true }); return; }
    const terminar = (r: RespostaCrua) => {
      pendente.current = null;
      sinal?.removeEventListener("abort", aoCancelar);
      if (vivo.current) { setPergunta(null); setOcupado(true); }
      resolve(r);
    };
    const aoCancelar = () => terminar({ texto: "", vazio: true, cancelada: true });
    sinal?.addEventListener("abort", aoCancelar);
    pendente.current = { resolver: terminar };
    setPergunta({ ...p, chave: `${p.turnoId}#${grupoRef.current}` });
    setOcupado(false);
  });

  /** A pessoa respondeu a pergunta ativa. `pulou` é a pergunta opcional deixada em branco. */
  const responder = useCallback((texto: string, { pulou = false } = {}) => {
    pendente.current?.resolver({ texto, vazio: pulou });
  }, []);

  const gravar = async (t: Turno, valor: string, c: ContextoConversa) => {
    const g = patchDaResposta(t, valor, c);
    if (g?.alvo === "perfil") {
      if (!user) throw new Error("Sessão expirada. Entre de novo.");
      const { error } = await supabase.from("profiles").update({ ...g.patch, updated_at: new Date().toISOString() }).eq("id", user.id);
      if (error) throw error;
      await refreshProfile();
    } else if (g?.alvo === "org") {
      await atualizarOrg.mutateAsync(g.patch);
    }
  };

  /**
   * Um turno de pergunta: espera a resposta, entende (escolha), grava, marca
   * etapas puladas, fecha a etapa ao sair dela, reage. Erro ao gravar não
   * trava: a plataforma conta e pergunta de novo, com o texto preservado.
   */
  const perguntarTurno = async (t: Turno): Promise<Turno | null> => {
    const opcoes = t.opcoes?.(contexto());
    let rascunho: string | undefined;
    for (;;) {
      let c = contexto();
      const r = await esperarResposta({
        turnoId: t.id, etapa: t.etapa, opcoes, exemplo: t.exemplo?.(c), multilinha: t.multilinha, obrigatorio: !!t.obrigatorio,
        pular: t.pular, max: t.max ?? 500, testid: t.testid, valorInicial: rascunho ?? valorInicial(t, c),
      });
      if (r.cancelada || !vivo.current) return null;
      const pulou = r.vazio;
      let valor = r.texto.trim();
      // Na revisão, pular uma pergunta opcional mantém a resposta de antes. A pergunta com o próprio
      // "pular" (o nome do sistema) grava algo ao pular: o balão continua com o texto dela.
      let rotulo = pulou ? (c.revisao && !t.pular ? "Fica como está" : (t.pular ?? "Deixar para depois")) : valor;
      if (!pulou && t.tipo === "escolha") {
        const entendido = interpretarResposta(t, r.texto, c);
        if (!entendido) {
          balaoDaPessoa(valor, t.id);
          await falar(naoEntendi(t.reformular?.(c) ?? reformularOpcoes(opcoes ?? [])), t.id);
          rascunho = "";
          continue;
        }
        valor = entendido.valor;
        rotulo = resumoDaResposta(t, valor, c, r.texto.trim());
      }
      balaoDaPessoa(rotulo, t.id);
      guardarResposta(t.id, valor);
      c = contexto();
      try {
        if (!pulou) await gravar(t, valor, c);
        if (pulou) t.aoPular?.(c);
        else t.guardarLocal?.(valor, c);
        const puladas = t.pularEtapas?.(valor) ?? [];
        for (const etapa of puladas) {
          await pularEtapaDb.mutateAsync({ step: etapa });
          marcar(`${SKIPPED_PREFIX}${etapa}`);
        }
        const proximo = proximoTurno(t.id, c, valor);
        if (!puladas.includes(t.etapa) && (!proximo || proximo.etapa !== t.etapa) && !jaConcluidaNaRevisao(t.etapa)) {
          await salvarEtapa.mutateAsync({ step: t.etapa });
          marcar(t.etapa);
        }
        const reacao = pulou ? undefined : t.reacao?.(valor, c);
        if (reacao) await falar(reacao, t.id);
        return proximo;
      } catch (e) {
        guardarResposta(t.id, undefined);
        rascunho = r.texto;
        await falar(`Não consegui salvar (${mensagemDe(e)}). Vamos tentar de novo?`, t.id);
      }
    }
  };

  /** O que um roteiro de ação (acoes/) recebe: fala, mostra, pergunta, sempre no turno `t`. */
  const criarDialogo = (t: Turno): Dialogo => ({
    get ctx() { return contexto(); },
    falar: (texto) => falar(texto, t.id),
    mostrar: (conteudo) => mostrar(conteudo, t.id),
    atualizar,
    esperar: async (ms) => { await esperar(ms); },
    encerrado: () => !vivo.current,
    servicos,
    perguntar: async (texto: string | string[], o: OpcoesDaPergunta = {}): Promise<Resposta> => {
      await falar(texto, t.id);
      for (;;) {
        const r = await esperarResposta({
          turnoId: t.id, etapa: t.etapa, opcoes: o.opcoes, exemplo: o.exemplo, multilinha: o.multilinha, obrigatorio: o.obrigatorio ?? true,
          pular: o.pular, secreto: o.secreto, max: o.max ?? 500, testid: o.testid, valorInicial: o.valorInicial ?? "",
        }, o.sinal);
        if (r.cancelada) return { texto: "", vazio: true, cancelada: true };
        if (r.vazio) { balaoDaPessoa(o.pular ?? "Pular", t.id); return { texto: "", vazio: true }; }
        const texto = r.texto.trim();
        if (!o.opcoes) { balaoDaPessoa(o.secreto ? "••••••••" : texto, t.id); return { texto, vazio: false }; }
        const op = (o.interpretar ?? interpretarEscolha)(texto, o.opcoes);
        if (op) { balaoDaPessoa(op.rotulo, t.id); return { texto, opcao: op.valor, vazio: false }; }
        balaoDaPessoa(texto, t.id);
        await falar(naoEntendi(o.reformular ?? reformularOpcoes(o.opcoes)), t.id);
      }
    },
  });

  /** Roda o roteiro de ação do turno e fecha a etapa com o resultado dele. */
  const executarAcao = async (t: Turno): Promise<Turno | null> => {
    let resultado: ResultadoAcao;
    try {
      resultado = await ACOES[t.acao!](criarDialogo(t));
    } catch (e) {
      if (!vivo.current) return null;
      console.error(`[conversa] a ação "${t.acao}" falhou`, e);
      resultado = { pulou: true, resumo: `Não consegui terminar esta parte agora (${mensagemDe(e)}). Vamos seguir; você resolve depois em Configurações.` };
    }
    if (!vivo.current) return null;
    setOcupado(true);
    try {
      for (const etapa of [t.etapa, ...(resultado.etapasTambem ?? [])]) {
        // Na revisão, a etapa concluída continua concluída: nem regravada, nem marcada como pulada
        // quando a ação falha ou fica para depois (o que estava guardado não se perde).
        if (jaConcluidaNaRevisao(etapa)) continue;
        if (resultado.pulou) await pularEtapaDb.mutateAsync({ step: etapa });
        else await salvarEtapa.mutateAsync({ step: etapa });
        marcar(resultado.pulou ? `${SKIPPED_PREFIX}${etapa}` : etapa);
      }
    } catch (e) {
      await falar(`Não consegui registrar a etapa (${mensagemDe(e)}), mas o que foi feito está salvo.`, t.id);
    }
    if (resultado.resumo) await falar(resultado.resumo, t.id);
    if (resultado.aoTerminar) {
      try {
        await resultado.aoTerminar();
      } catch (e) {
        if (!vivo.current) return null;
        await falar(`Não deu certo: ${mensagemDe(e)}. Dá para fazer depois em Configurações.`, t.id);
      }
    }
    return proximoTurno(t.id, contexto(), "");
  };

  /** Percorre o roteiro a partir de `inicio` até acabar ou a tela fechar. */
  const rodar = async (inicio: Turno) => {
    setOcupado(true);
    let t: Turno | null = inicio;
    while (t && vivo.current) {
      setTurnoAtual(t);
      await falar(t.fala(contexto()), t.id);
      if (!vivo.current) return;
      if (t.tipo === "fala") t = proximoTurno(t.id, contexto(), "");
      else if (t.tipo === "acao") t = await executarAcao(t);
      else t = await perguntarTurno(t);
    }
    if (!vivo.current) return;
    setTurnoAtual(null);
    setOcupado(false);
    setEncerrada(true);
    if (atraso !== 0) await esperar(PAUSA_ANTES_DE_SAIR_MS);
    if (vivo.current) onTerminar();
  };

  // Abertura: assim que o banco respondeu (e o chat abriu), a plataforma dá o primeiro oi.
  useEffect(() => {
    if (carregando || !iniciar || iniciou.current) return;
    iniciou.current = true;
    void rodar(turnoPorId("inicio"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregando, iniciar]);

  const chave = useMemo(() => ({ aberta: chaveAberta, fechar: fecharChave }), [chaveAberta, fecharChave]);

  return { carregando, mensagens, turnoAtual, pergunta, digitando, ocupado, encerrada, ctx, responder, chave };
}

export type Conversa = ReturnType<typeof useConversa>;
