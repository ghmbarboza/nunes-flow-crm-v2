import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import type { Json } from "@/integrations/supabase/types";
import { useAuth } from "@/hooks/useAuth";
import { useAcompanharPropostas, useProposta } from "@/hooks/usePropostaAssistente";
import type { Papel } from "@/components/casca/tour/paradas";
import { CursorDaAssistente } from "@/components/assistente/cursor/CursorDaAssistente";
import { useRoteiro } from "@/components/assistente/cursor/useRoteiro";
import { conferirRoteiro } from "@/components/assistente/cursor/alvos";
import { useCelular, useMovimentoReduzido } from "@/components/assistente/useMidia";
import {
  BRILHO_MINIMO_MS, PROPOSTA_VENCE_EM_MS, TEXTO_DO_MOTIVO, fatoValido, inicioDaProposta, linhaDeReferencia, situacaoDaProposta,
  type FatoSugerido, type PropostaAssistente, type ReferenciaDaProposta, type ResultadoDaDecisao, type StatusProposta,
} from "@/lib/assistente/propostas";
import type { CaminhoDoServidor, Passo, Roteiro } from "@/lib/assistente/roteiro";
import {
  TEXTO_DA_PARADA, casoValido, chaveDoBrilho, confirmaAplicar, roteiroDaPropostaPronta, roteiroDaResposta,
  type ControleDoShow, type MotivoDaParada, type RespostaDoAssistente, type ResultadoDoRoteiro, type ShowEmCurso,
  type ShowNoContexto,
} from "@/lib/assistente/show";

/**
 * Estado do assistente do CRM, montado uma vez acima das rotas: o painel não
 * fecha nem perde a conversa quando a pessoa clica num link da resposta.
 *
 * Histórico no banco (assistente_conversas), visível só para quem conversou:
 * a conversa acompanha a pessoa em qualquer computador. Conversas antigas que
 * estavam só no navegador são levadas para o banco na primeira abertura.
 */
export interface MensagemAssistente {
  papel: "usuario" | "assistente";
  texto: string;
  erro?: boolean;
  /** A proposta que o assistente criou nesta resposta: só a referência, nunca o prompt. */
  proposta?: ReferenciaDaProposta;
  /** O fato pronto desta resposta (sugerir_fato), conferido por fatoValido. */
  fato?: FatoSugerido;
  /**
   * Só nesta tela: o "pode" que mandou o cursor clicar no Aplicar. Não vai
   * para a function nem para o banco (ficaria uma pergunta sem resposta no
   * histórico da IA).
   */
  local?: boolean;
}
export interface Conversa {
  id: string;
  titulo: string;
  mensagens: MensagemAssistente[];
  atualizada: number;
}

interface Valor extends ShowNoContexto {
  aberto: boolean;
  abrir: (pergunta?: string) => void;
  fechar: () => void;
  conversa: Conversa | null;
  conversas: Conversa[];
  carregando: boolean;
  /**
   * A leitura das conversas no banco falhou: não dá para saber se a pessoa já
   * conversou. O painel não trata como quem nunca conversou (sem convite nem boas-vindas).
   */
  conversasFalharam: boolean;
  enviando: boolean;
  enviar: (texto: string, opcoes?: { nova?: boolean }) => Promise<void>;
  tentarDeNovo: () => Promise<void>;
  novaConversa: () => void;
  selecionar: (id: string) => void;
  apagar: (id: string) => Promise<void>;
  /** Grava na mensagem o resumo e a situação da proposta (pronta, aplicada, descartada). */
  atualizarProposta: (id: string, dados: { resumo?: string | null; situacao?: StatusProposta }) => void;
  /**
   * Quando a resposta com a proposta chegou, no relógio deste navegador: a
   * idade dela conta daqui (o card usa no contador e no vencimento). As
   * achadas ao carregar não têm: contam do criada_em.
   */
  vistaDaProposta: (id: string) => number | undefined;
  /** Alguma ação está em curso (proposta gerando ou sendo aplicada): liga o brilho. */
  agindo: boolean;
  /** Marca o começo e o fim de uma ação, por chave ("aplicar:<id>"). */
  acao: { iniciar: (chave: string) => void; terminar: (chave: string) => void };
  /** O que o painel diz quando o último show parou por um problema (TEXTO_DA_PARADA); some no próximo envio. */
  avisoDoShow: string | null;
}

const Ctx = createContext<Valor | null>(null);

/** Fora do provider (testes de tela soltos): nenhum show, e o controle não faz nada. */
const SEM_SHOW: ShowNoContexto = {
  show: null,
  controleDoShow: {
    iniciar: () => {}, pausar: () => {}, continuar: () => {}, parar: () => {},
    clicarNoAplicar: () => false, registrarDecisao: () => {},
  },
};
const CtxShow = createContext<ShowNoContexto>(SEM_SHOW);

/**
 * O show do cursor para as telas que ele mexe (Configurações › IA). Não exige o
 * provider: a tela de IA também é montada sozinha nos testes.
 */
export function useShowDaAssistente(): ShowNoContexto {
  return useContext(CtxShow);
}
const MAX_CONVERSAS = 50;
const HISTORICO_ENVIADO = 16;
const MAX_MENSAGENS_GUARDADAS = 200;
const TAMANHO_TITULO = 80;
/** Abaixo do teto do banco (512 KB por conversa), com folga para acentos. Conta o texto e o fato. */
export const MAX_CARACTERES_GUARDADOS = 200_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Ao carregar, só as conversas recentes podem ter proposta ainda gerando. */
const RECENTE_MS = 10 * 60_000;
const SITUACOES: readonly StatusProposta[] = ["gerando", "pendente", "aplicada", "descartada", "falhou"];

/** Os caracteres que a mensagem ocupa no banco: o texto e, se houver, o fato inteiro. */
function tamanhoGuardado(m: MensagemAssistente): number {
  const f = m.fato;
  // O fato também vai para o banco: sem ele na conta, a conversa passaria do teto.
  const doFato = f ? f.titulo.length + f.texto.length + (f.pergunta?.length ?? 0) + (f.aviso?.length ?? 0) : 0;
  return m.texto.length + doFato;
}

/** As mensagens mais recentes que cabem no histórico do banco (texto e fato somados). */
function paraGuardar(mensagens: MensagemAssistente[]): Json {
  const ultimas = mensagens.filter((m) => !m.local).slice(-MAX_MENSAGENS_GUARDADAS);
  let total = 0;
  let inicio = ultimas.length;
  while (inicio > 0 && total + tamanhoGuardado(ultimas[inicio - 1]) <= MAX_CARACTERES_GUARDADOS) total += tamanhoGuardado(ultimas[--inicio]);
  return ultimas.slice(inicio) as unknown as Json;
}

/**
 * O que vai de contexto para a IA: só pares pergunta e resposta que deram certo.
 * Pergunta cuja resposta falhou fica de fora, para não mandar duas perguntas
 * seguidas (alguns provedores recusam).
 */
function historicoParaIA(todas: MensagemAssistente[], limite: number): MensagemAssistente[] {
  const mensagens = todas.filter((m) => !m.local);
  const pares = mensagens.filter((m, i) => !m.erro && !(m.papel === "usuario" && (mensagens[i + 1]?.erro || i === mensagens.length - 1)));
  // A proposta vai como uma linha de referência (id, situação e resumo), nunca o prompt.
  return pares.slice(-limite).map(({ papel, texto, proposta }) => ({
    papel, texto: proposta ? `${texto}\n${linhaDeReferencia(proposta)}` : texto,
  }));
}

/** A referência da proposta, só com id uuid; resumo e situação só se tiverem forma. */
function referenciaValida(bruto: unknown): ReferenciaDaProposta | undefined {
  if (!bruto || typeof bruto !== "object") return undefined;
  const r = bruto as Record<string, unknown>;
  if (typeof r.id !== "string" || !UUID.test(r.id)) return undefined;
  return {
    id: r.id,
    ...(typeof r.resumo === "string" || r.resumo === null ? { resumo: r.resumo as string | null } : {}),
    ...(SITUACOES.includes(r.situacao as StatusProposta) ? { situacao: r.situacao as StatusProposta } : {}),
  };
}

/**
 * Só o que tem forma de mensagem: dado salvo por versão antiga não derruba a
 * tela. Proposta e fato sem forma saem da mensagem; o texto fica.
 */
const mensagensValidas = (bruto: unknown): MensagemAssistente[] =>
  (Array.isArray(bruto) ? bruto : [])
    .filter((m): m is MensagemAssistente =>
      !!m && (m.papel === "usuario" || m.papel === "assistente") && typeof m.texto === "string")
    .map((m) => {
      const { proposta, fato, ...resto } = m;
      const ref = referenciaValida(proposta);
      const fatoBom = fatoValido(fato);
      return { ...resto, ...(ref ? { proposta: ref } : {}), ...(fatoBom ? { fato: fatoBom } : {}) };
    });

/** Propostas que podem estar gerando: conversa recente e mensagem ainda sem resumo nem desfecho. */
function propostasEmAberto(conversas: Conversa[], agora: number): string[] {
  return conversas
    .filter((c) => agora - c.atualizada <= RECENTE_MS)
    .flatMap((c) => c.mensagens)
    .filter((m) => m.proposta && !m.proposta.resumo && (!m.proposta.situacao || m.proposta.situacao === "gerando"))
    .map((m) => m.proposta!.id);
}

/** Uma proposta acompanhada pelo contexto (ver acompanhadas, no provider). */
type Acompanhada = { id: string; gerando: boolean; desde: number; vistaEm?: number };

/** O caminho que o servidor escolheu, só com valor conhecido. */
const caminhoValido = (bruto: unknown): CaminhoDoServidor | undefined =>
  bruto === "inteiro" || bruto === "ajuste" ? bruto : undefined;

/** Uma espera do executor pela proposta pronta (OpcoesDoRoteiro.esperarProposta). */
type EsperaDoShow = { chave: number; propostaId: string; vistaEm?: number; fim: (p: PropostaAssistente | null) => void };

/**
 * Espera a proposta sair de "gerando" com o mesmo hook do card: a consulta leve
 * enquanto gera e a linha inteira, uma vez, quando fica pendente. O cache é o
 * mesmo do card, então não há leitura a mais. Não desenha nada.
 */
function EsperaDaProposta({ espera }: { espera: EsperaDoShow }) {
  const { proposta, situacao, completa, erro } = useProposta(espera.propostaId, espera.vistaEm);
  const { fim } = espera;
  useEffect(() => {
    // Leitura que falhou: o show não fica parado esperando à toa (o card mostra o "Tentar de novo").
    if (erro || proposta === null) { fim(null); return; }
    if (!proposta || !situacao || situacao === "gerando") return;
    if (situacao !== "pendente") { fim(null); return; }
    if (completa) fim(proposta);
  }, [proposta, situacao, completa, erro, fim]);
  return null;
}

/** O show sem o que o executor sabe (fase, legenda): o resto vem de useRoteiro. */
type BaseDoShow = { id: string; roteiro: Roteiro; passo: number };

/** O aviso de uma parada pelo motivo: só os problemas dizem algo; a vontade da pessoa, não. */
function avisoDoMotivo(motivo: MotivoDaParada): string | null {
  return motivo === "campoDiferente" || motivo === "propostaFora" ? TEXTO_DA_PARADA[motivo] : null;
}

/** O que o painel diz quando o show parou por um problema; null quando parou por vontade da pessoa ou acabou. */
function avisoDoResultado(r: ResultadoDoRoteiro): string | null {
  if (r.tipo === "alvoRecusado") return TEXTO_DA_PARADA.alvoRecusado;
  if (r.tipo === "tempoEsgotado") return TEXTO_DA_PARADA.tempoEsgotado;
  if (r.tipo === "parou") return avisoDoMotivo(r.motivo);
  return null;
}

/** O roteiro tem uma proposta (espera, ajuste ou revisão): a decisão sobre ela vale para o show. */
function propostaDoRoteiro(r: Roteiro): string | null {
  return r.caminho === "espera" || r.caminho === "ajuste" || r.caminho === "revisao" ? r.propostaId : null;
}

type Linha = { id: string; titulo: string; mensagens: Json; updated_at: string };
const daLinha = (l: Linha): Conversa => ({
  id: l.id, titulo: l.titulo,
  mensagens: mensagensValidas(l.mensagens),
  atualizada: new Date(l.updated_at).getTime(),
});

/** Conversas que versões anteriores guardavam só no navegador. */
function lerDoNavegador(chave: string): Conversa[] {
  try {
    const bruto = localStorage.getItem(chave);
    const lista = bruto ? (JSON.parse(bruto) as Conversa[]) : [];
    return Array.isArray(lista) ? lista.filter((c) => c?.id && Array.isArray(c.mensagens) && c.mensagens.length > 0) : [];
  } catch {
    return [];
  }
}

export function AssistenteProvider({ children }: { children: ReactNode }) {
  const { user, profile, isAdmin } = useAuth();
  const localizacao = useLocation();
  const { pathname } = localizacao;
  const navegar = useNavigate();
  const userId = user?.id ?? null;
  // O membro só ganha o irParaTela: o conferirRoteiro (no iniciar e no executor) recusa o resto.
  const papel: Papel = isAdmin ? "admin" : "membro";
  const papelRef = useRef(papel);
  papelRef.current = papel;
  // O controle do show nasce depois (precisa do brilho): o envio o chama por aqui.
  const controleRef = useRef<ControleDoShow>(SEM_SHOW.controleDoShow);
  const showRef = useRef<ShowEmCurso | null>(null);
  const [avisoDoShow, setAvisoDoShow] = useState<string | null>(null);
  const orgId = profile?.org_id ?? null;
  const [aberto, setAberto] = useState(false);
  const [conversas, setConversas] = useState<Conversa[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [conversasFalharam, setConversasFalharam] = useState(false);
  const [atualId, setAtualId] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Refs: o estado do React só muda no próximo render, e um duplo clique ou a
  // troca de conta no meio do envio precisam ser vistos na hora.
  const ocupado = useRef(false);
  const contaAtual = useRef(userId);
  const apagadas = useRef(new Set<string>());
  contaAtual.current = userId;
  const conversasRef = useRef(conversas);
  conversasRef.current = conversas;

  // Propostas acompanhadas mesmo com o painel fechado. `gerando`: já se sabe que
  // está gerando (veio agora na resposta); as do carregamento esperam a 1ª leitura.
  // `desde`: começo do acompanhamento (teto da consulta); `vistaEm`: quando a
  // resposta com ela chegou (a idade conta daqui, não do relógio do banco).
  const [acompanhadas, setAcompanhadas] = useState<Acompanhada[]>([]);
  // Propostas cujo show a pessoa parou: a geração segue no servidor (o card mostra), mas o
  // brilho apaga. Pedir a mesma proposta de novo religa.
  const [silenciadas, setSilenciadas] = useState<ReadonlySet<string>>(() => new Set());
  // Quando cada proposta chegou na resposta. Fica depois do acompanhamento: o
  // card que abre mais tarde ainda conta a idade pelo relógio deste navegador.
  const [vistas, setVistas] = useState<Readonly<Record<string, number>>>({});
  // Ações em curso, pelo card (por chave). O brilho junta estas e as que geram.
  const [acoes, setAcoes] = useState<ReadonlySet<string>>(() => new Set());
  const [agindo, setAgindo] = useState(false);
  const ligouEm = useRef(0);

  const salvar = useCallback(async (c: Conversa) => {
    if (!userId || !orgId) return;
    const { error } = await supabase.from("assistente_conversas").upsert({
      id: c.id, org_id: orgId, user_id: userId, titulo: c.titulo,
      mensagens: paraGuardar(c.mensagens),
      updated_at: new Date(c.atualizada).toISOString(),
    });
    if (error) {
      console.error("[assistente] histórico não salvo", error);
      toast.error("A conversa continua aqui, mas não foi salva no histórico. Tente de novo mais tarde.");
    }
  }, [userId, orgId]);

  useEffect(() => {
    setConversas([]);
    // A falha da conta anterior não vale para a nova: ela lê de novo.
    setConversasFalharam(false);
    setAtualId(null);
    // Troca de conta: nada da conta anterior segue acompanhado nem brilhando.
    setAcompanhadas([]);
    setSilenciadas(new Set());
    setVistas({});
    setAcoes(new Set());
    setAgindo(false);
    // O show da conta anterior não continua na nova.
    if (showRef.current) controleRef.current.parar("interrompido");
    setAvisoDoShow(null);
    if (!userId || !orgId) return;
    let ativo = true;
    (async () => {
      setCarregando(true);
      const chaveAntiga = `assistente_crm_${userId}`;
      const antigas = lerDoNavegador(chaveAntiga);
      if (antigas.length) {
        const { error } = await supabase.from("assistente_conversas").upsert(antigas.slice(0, MAX_CONVERSAS).map((c) => ({
          id: UUID.test(c.id) ? c.id : crypto.randomUUID(), org_id: orgId, user_id: userId, titulo: (c.titulo || "Conversa").slice(0, TAMANHO_TITULO),
          mensagens: paraGuardar(mensagensValidas(c.mensagens)),
          updated_at: new Date(c.atualizada || Date.now()).toISOString(),
        })), { ignoreDuplicates: true });
        if (error) console.error("[assistente] conversas do navegador não migradas", error);
        else try { localStorage.removeItem(chaveAntiga); } catch { /* sem armazenamento: nada a limpar */ }
      }
      const { data, error } = await supabase.from("assistente_conversas")
        .select("id, titulo, mensagens, updated_at").order("updated_at", { ascending: false }).limit(MAX_CONVERSAS);
      if (!ativo) return;
      if (error) {
        console.error("[assistente] histórico não carregou", error);
        toast.error("Não foi possível carregar as conversas anteriores da assistente.");
        setConversasFalharam(true);
      } else {
        setConversasFalharam(false);
        const lidas = (data ?? []).map(daLinha);
        setConversas(lidas);
        const agora = Date.now();
        const abertas = propostasEmAberto(lidas, agora);
        if (abertas.length) setAcompanhadas((as) => [...as, ...abertas.filter((id) => !as.some((a) => a.id === id)).map((id) => ({ id, gerando: false, desde: agora }))]);
      }
      setCarregando(false);
    })();
    return () => { ativo = false; };
  }, [userId, orgId]);

  const conversa = conversas.find((c) => c.id === atualId) ?? null;

  /** Pergunta dentro da conversa `base` (ou numa nova) e guarda a resposta. */
  const perguntar = useCallback(async (pergunta: string, base: Conversa | null) => {
    if (ocupado.current) return;
    ocupado.current = true;
    const conta = contaAtual.current;
    const id = base?.id ?? crypto.randomUUID();
    const historico = historicoParaIA(base?.mensagens ?? [], HISTORICO_ENVIADO);
    const comPergunta: Conversa = {
      id, titulo: base?.titulo ?? pergunta.slice(0, TAMANHO_TITULO),
      mensagens: [...(base?.mensagens ?? []), { papel: "usuario", texto: pergunta }], atualizada: Date.now(),
    };
    setConversas((cs) => [comPergunta, ...cs.filter((c) => c.id !== id)]);
    setAtualId(id);
    setEnviando(true);
    let resposta: MensagemAssistente;
    let roteiro: Roteiro | null = null;
    try {
      const { data, error } = await supabase.functions.invoke<RespostaDoAssistente>("assistente", { body: { mensagem: pergunta, historico, tela: pathname } });
      if (error) throw await erroDeFunction(error, "A assistente não respondeu.");
      if (data?.error) throw new Error(data.error);
      resposta = { papel: "assistente", texto: String(data?.resposta ?? "") };
      const proposta = referenciaValida(data?.proposta);
      if (proposta) resposta.proposta = { id: proposta.id };
      // O fato pronto (sugerir_fato): só o que passa na conferência fica na mensagem.
      const fato = fatoValido(data?.fato);
      if (fato) resposta.fato = fato;
      // O show: quem decide o que cada papel ganha é o roteiroDaResposta (o membro só é levado a uma tela).
      // Um roteiro que não se monta não derruba a resposta.
      try {
        // O tipo é o que a function promete; o valor ainda é conferido (versão antiga, resposta torta).
        const caminho = caminhoValido((data?.proposta as { caminho?: unknown } | undefined)?.caminho);
        roteiro = roteiroDaResposta({
          papel: papelRef.current,
          proposta: proposta ? { id: proposta.id, ...(caminho ? { caminho } : {}) } : null,
          caso: casoValido(data?.caso),
          fato: fato ?? null,
          ...(data?.navegar != null ? { navegar: data.navegar } : {}),
        });
      } catch (e) {
        console.warn("[assistente] o cursor não começou", e);
      }
    } catch (e) {
      resposta = { papel: "assistente", texto: e instanceof Error ? e.message : "A assistente não respondeu.", erro: true };
    }
    ocupado.current = false;
    setEnviando(false);
    // Trocou de conta ou apagou a conversa enquanto esperava: a resposta não volta.
    if (contaAtual.current !== conta || apagadas.current.has(id)) return;
    const novaProposta = resposta.proposta?.id;
    if (novaProposta) {
      const vistaEm = Date.now();
      setVistas((v) => (novaProposta in v ? v : { ...v, [novaProposta]: vistaEm }));
      setAcompanhadas((as) => (as.some((a) => a.id === novaProposta) ? as : [...as, { id: novaProposta, gerando: true, desde: vistaEm, vistaEm }]));
    }
    // Parte da conversa como está agora: uma proposta que ficou pronta durante a
    // espera já gravou o resumo na mensagem, e a resposta não pode apagá-lo.
    const agora = conversasRef.current.find((c) => c.id === id);
    const anteriores = agora && agora.mensagens.length === comPergunta.mensagens.length ? agora.mensagens : comPergunta.mensagens;
    const final: Conversa = { ...comPergunta, mensagens: [...anteriores, resposta], atualizada: Date.now() };
    setConversas((cs) => [final, ...cs.filter((c) => c.id !== id)]);
    // Depois da resposta na tela (e da vista da proposta, que conta a espera).
    if (roteiro) controleRef.current.iniciar(roteiro);
    await salvar(final);
  }, [pathname, salvar]);

  const enviar = useCallback(async (texto: string, opcoes?: { nova?: boolean }) => {
    const pergunta = texto.trim();
    if (!pergunta) return;
    setAvisoDoShow(null);
    const show = showRef.current;
    // O "pode" com o cursor parado no Aplicar: o cursor clica, e o texto não vai
    // para a function (reconhecido aqui, sem passar pelo modelo). Aparece na
    // conversa, só nesta tela, para a pessoa ver que foi ouvida.
    if (show?.fase === "noAplicar" && confirmaAplicar(pergunta) && controleRef.current.clicarNoAplicar()) {
      if (conversa) {
        const comPode: Conversa = { ...conversa, mensagens: [...conversa.mensagens, { papel: "usuario", texto: pergunta, local: true }] };
        conversasRef.current = conversasRef.current.map((c) => (c.id === comPode.id ? comPode : c));
        setConversas((cs) => cs.map((c) => (c.id === comPode.id ? comPode : c)));
      }
      return;
    }
    // A resposta ao "Foi isto?" encerra a marca na conversa; o texto segue para a function.
    if (show?.fase === "naMensagem") controleRef.current.parar("respondeu");
    await perguntar(pergunta, opcoes?.nova ? null : conversa);
  }, [conversa, perguntar]);

  /** Refaz a última pergunta quando a resposta deu erro. */
  const tentarDeNovo = useCallback(async () => {
    if (!conversa) return;
    const msgs = conversa.mensagens;
    const ultima = msgs[msgs.length - 1];
    const pergunta = msgs[msgs.length - 2];
    if (!ultima?.erro || pergunta?.papel !== "usuario") return;
    await perguntar(pergunta.texto, { ...conversa, mensagens: msgs.slice(0, -2) });
  }, [conversa, perguntar]);

  const apagar = useCallback(async (id: string) => {
    const { error } = await supabase.from("assistente_conversas").delete().eq("id", id);
    if (error) {
      toast.error("Não foi possível apagar a conversa.");
      return;
    }
    apagadas.current.add(id);
    // As propostas da conversa apagada saem do acompanhamento: o brilho delas apaga.
    const daConversa = new Set(
      (conversasRef.current.find((c) => c.id === id)?.mensagens ?? []).flatMap((m) => (m.proposta ? [m.proposta.id] : [])),
    );
    if (daConversa.size) setAcompanhadas((as) => as.filter((a) => !daConversa.has(a.id)));
    setConversas((cs) => cs.filter((c) => c.id !== id));
    setAtualId((atual) => (atual === id ? null : atual));
  }, []);

  const atualizarProposta = useCallback((idProposta: string, dados: { resumo?: string | null; situacao?: StatusProposta }) => {
    const alvo = conversasRef.current.find((c) => c.mensagens.some((m) => m.proposta?.id === idProposta));
    if (!alvo) return;
    let mudou = false;
    const mensagens = alvo.mensagens.map((m) => {
      if (m.proposta?.id !== idProposta) return m;
      const proposta = { ...m.proposta, ...(dados.resumo !== undefined ? { resumo: dados.resumo } : {}), ...(dados.situacao ? { situacao: dados.situacao } : {}) };
      if (proposta.resumo === m.proposta.resumo && proposta.situacao === m.proposta.situacao) return m;
      mudou = true;
      return { ...m, proposta };
    });
    if (!mudou) return;
    // Sem mexer em `atualizada`: a conversa não pula para o topo do histórico.
    const nova: Conversa = { ...alvo, mensagens };
    conversasRef.current = conversasRef.current.map((c) => (c.id === nova.id ? nova : c));
    setConversas((cs) => cs.map((c) => (c.id === nova.id ? nova : c)));
    void salvar(nova);
  }, [salvar]);

  // Acompanhamento: quando a proposta sai de "gerando" (ou vence), grava o desfecho
  // na mensagem e deixa de consultar.
  const alvos = useMemo(() => acompanhadas.map(({ id, desde, vistaEm }) => ({ id, desde, vistaEm })), [acompanhadas]);
  const acompanhamento = useAcompanharPropostas(alvos);
  // Relógio para o vencimento: a consulta que volta igual pode não redesenhar.
  const [relogio, setRelogio] = useState(0);
  useEffect(() => {
    const agora = Date.now();
    const prontas = new Set<string>();
    const vistasGerando = new Set<string>();
    let proximoVencimento = Infinity;
    acompanhadas.forEach((a, i) => {
      const proposta = acompanhamento[i]?.id === a.id ? acompanhamento[i].proposta : undefined;
      if (proposta === null) { prontas.add(a.id); return; }
      if (proposta === undefined) {
        // Sem leitura (ainda não veio ou falhou): a que chegou gerando vence 3 min
        // depois de vista, e o brilho apaga mesmo assim.
        if (a.gerando && a.vistaEm !== undefined) {
          const falta = a.vistaEm + PROPOSTA_VENCE_EM_MS - agora;
          if (falta < 0) prontas.add(a.id);
          else proximoVencimento = Math.min(proximoVencimento, falta);
        }
        return;
      }
      const situacao = situacaoDaProposta(proposta, agora, a.vistaEm);
      if (situacao === "gerando") {
        vistasGerando.add(a.id);
        const inicio = inicioDaProposta(proposta, a.vistaEm);
        if (Number.isFinite(inicio)) proximoVencimento = Math.min(proximoVencimento, inicio + PROPOSTA_VENCE_EM_MS - agora);
        return;
      }
      prontas.add(a.id);
      atualizarProposta(a.id, { ...(proposta.resumo ? { resumo: proposta.resumo } : {}), situacao });
    });
    if (prontas.size || acompanhadas.some((a) => vistasGerando.has(a.id) && !a.gerando)) {
      setAcompanhadas((as) => as
        .filter((a) => !prontas.has(a.id))
        .map((a) => (vistasGerando.has(a.id) && !a.gerando ? { ...a, gerando: true } : a)));
    }
    if (proximoVencimento === Infinity) return;
    const t = window.setTimeout(() => setRelogio((r) => r + 1), Math.max(0, proximoVencimento) + 50);
    return () => window.clearTimeout(t);
  }, [acompanhamento, acompanhadas, atualizarProposta, relogio]);

  const vistaDaProposta = useCallback((id: string) => vistas[id], [vistas]);

  const acao = useMemo(() => ({
    iniciar: (chave: string) => setAcoes((a) => (a.has(chave) ? a : new Set(a).add(chave))),
    terminar: (chave: string) => setAcoes((a) => {
      if (!a.has(chave)) return a;
      const n = new Set(a);
      n.delete(chave);
      return n;
    }),
  }), []);

  // O brilho: ligado com qualquer ação em curso e, depois de ligar, pelo menos
  // BRILHO_MINIMO_MS na tela, para não piscar numa ação rápida.
  const emCurso = acoes.size > 0 || acompanhadas.some((a) => a.gerando && !silenciadas.has(a.id));
  useEffect(() => {
    if (emCurso) {
      if (!agindo) {
        ligouEm.current = Date.now();
        setAgindo(true);
      }
      return;
    }
    if (!agindo) return;
    const falta = BRILHO_MINIMO_MS - (Date.now() - ligouEm.current);
    if (falta <= 0) {
      setAgindo(false);
      return;
    }
    const t = window.setTimeout(() => setAgindo(false), falta);
    // Desmontar, trocar de conta ou religar antes do fim cancela o desligar.
    return () => window.clearTimeout(t);
  }, [emCurso, agindo]);

  // --- O show do cursor ------------------------------------------------------------------------
  const vistasRef = useRef(vistas);
  vistasRef.current = vistas;
  const [esperas, setEsperas] = useState<EsperaDoShow[]>([]);
  const contadorDeEsperas = useRef(0);
  /** Espera a proposta pronta (pendente, com a linha inteira); null se falhou, venceu ou o sinal abortou. */
  const esperarProposta = useCallback((propostaId: string, sinal: AbortSignal) => new Promise<PropostaAssistente | null>((resolver) => {
    if (sinal.aborted) { resolver(null); return; }
    const chave = ++contadorDeEsperas.current;
    const vistaEm = vistasRef.current[propostaId];
    let feito = false;
    const fim = (p: PropostaAssistente | null) => {
      if (feito) return;
      feito = true;
      window.clearTimeout(teto);
      sinal.removeEventListener("abort", aoAbortar);
      setEsperas((es) => es.filter((e) => e.chave !== chave));
      resolver(p);
    };
    const aoAbortar = () => fim(null);
    // O vencimento conta de quando a resposta chegou, como no card.
    const falta = vistaEm !== undefined ? vistaEm + PROPOSTA_VENCE_EM_MS - Date.now() : PROPOSTA_VENCE_EM_MS;
    const teto = window.setTimeout(() => fim(null), Math.max(0, falta));
    sinal.addEventListener("abort", aoAbortar);
    setEsperas((es) => [...es, { chave, propostaId, vistaEm, fim }]);
  }), []);

  const localRef = useRef(localizacao);
  localRef.current = localizacao;
  const [base, setBase] = useState<BaseDoShow | null>(null);
  const baseRef = useRef(base);
  const movimentoReduzido = useMovimentoReduzido();
  const celular = useCelular();
  const celularRef = useRef(celular);
  celularRef.current = celular;
  const aoMudarPasso = useCallback((passo: number, _atual: Passo) => {
    const b = baseRef.current;
    if (!b || b.passo === passo) return;
    const nova = { ...b, passo };
    baseRef.current = nova;
    setBase(nova);
  }, []);
  const localizacaoAgora = useCallback(() => ({ pathname: localRef.current.pathname, search: localRef.current.search }), []);
  // Cada rodar ou continuar ganha um número: o resultado de um que outro substituiu é ignorado.
  const execucao = useRef(0);
  // O próprio contexto está parando ou trocando o executor: o fim que ele avisa agora já
  // é tratado aqui (com o aviso certo, ou é o do show velho, não o do novo).
  const pelaCasa = useRef(false);

  const encerrar = useCallback((id: string, aviso: string | null) => {
    if (baseRef.current?.id !== id) return;
    execucao.current++;
    baseRef.current = null;
    setBase(null);
    setAvisoDoShow(aviso);
    acao.terminar(chaveDoBrilho({ id }));
  }, [acao]);

  /** A pessoa parou (Parar ou Esc): a proposta do show segue gerando no servidor, sem brilho. */
  const silenciar = useCallback((roteiro: Roteiro, motivo: MotivoDaParada) => {
    const id = propostaDoRoteiro(roteiro);
    if (!id || (motivo !== "pessoa" && motivo !== "esc")) return;
    setSilenciadas((s) => (s.has(id) ? s : new Set(s).add(id)));
  }, []);

  // O executor encerrou sem devolver resultado ao rodar (Esc ou "Parar" com o show pausado):
  // a barra, o brilho e o "Salvar" voltam ao normal.
  const aoEncerrar = useCallback((motivo: MotivoDaParada) => {
    const b = baseRef.current;
    if (!b || pelaCasa.current) return;
    silenciar(b.roteiro, motivo);
    encerrar(b.id, avisoDoMotivo(motivo));
  }, [encerrar, silenciar]);
  const executor = useRoteiro({ papel, movimentoReduzido, esperarProposta, navegar, localizacao: localizacaoAgora, aoMudarPasso, aoEncerrar });
  const executorRef = useRef(executor);
  executorRef.current = executor;
  /** Chama o executor sem que o aoEncerrar dele encerre o show por conta própria. */
  const pelaCasaDo = useCallback(<T,>(chamar: () => T): T => {
    pelaCasa.current = true;
    try {
      return chamar();
    } finally {
      pelaCasa.current = false;
    }
  }, []);

  /** O fim de um show: o executor arruma a tela (o cursor em casa, o campo como estava salvo) antes de o show sair. */
  const finalizar = useCallback((id: string, aviso: string | null) => {
    if (baseRef.current?.id !== id) return;
    pelaCasaDo(() => executorRef.current.parar("interrompido"));
    encerrar(id, aviso);
  }, [encerrar, pelaCasaDo]);

  const acompanharRef = useRef<(id: string, rodando: Promise<ResultadoDoRoteiro>) => void>(() => {});

  const iniciar = useCallback((roteiro: Roteiro) => {
    // Pediu de novo a proposta que tinha parado: o brilho dela volta.
    const daProposta = propostaDoRoteiro(roteiro);
    if (daProposta) setSilenciadas((s) => (s.has(daProposta) ? new Set([...s].filter((x) => x !== daProposta)) : s));
    // Conferido antes de mexer no show em curso: um roteiro recusado não derruba o que já está na tela.
    if (!conferirRoteiro(roteiro, papelRef.current).ok) {
      console.warn("[assistente] roteiro recusado antes do primeiro passo");
      if (!baseRef.current) setAvisoDoShow(TEXTO_DA_PARADA.alvoRecusado);
      return;
    }
    const atual = baseRef.current;
    // Continuação: o ajuste ou a revisão da proposta que a espera em curso aguardava.
    const continuacao = !!atual && atual.roteiro.caminho === "espera"
      && (roteiro.caminho === "ajuste" || roteiro.caminho === "revisao")
      && roteiro.propostaId === atual.roteiro.propostaId;
    let id: string;
    if (continuacao && atual) id = atual.id;
    else {
      if (atual) acao.terminar(chaveDoBrilho(atual));
      id = crypto.randomUUID();
      // O brilho fica ligado durante o show inteiro.
      acao.iniciar(chaveDoBrilho({ id }));
    }
    const nova: BaseDoShow = {
      id, roteiro,
      passo: continuacao && (roteiro.caminho === "ajuste" || roteiro.caminho === "revisao") ? roteiro.primeiroPassoNoCampo : 0,
    };
    baseRef.current = nova;
    setBase(nova);
    setAvisoDoShow(null);
    acompanharRef.current(id, pelaCasaDo(() => executorRef.current.rodar(roteiro)));
  }, [acao, pelaCasaDo]);

  acompanharRef.current = (id, rodando) => {
    const minha = ++execucao.current;
    void rodando.then((r) => {
      if (execucao.current !== minha || baseRef.current?.id !== id) return;
      if (r.tipo === "pausou") return;
      const b = baseRef.current;
      if (r.tipo === "terminou" && b.roteiro.caminho === "espera") {
        // Pronta, o ajuste ou a revisão seguem do campo, sem voltar para casa.
        if (!r.proposta) { finalizar(id, TEXTO_DA_PARADA.propostaFora); return; }
        let pronto: Roteiro;
        try {
          pronto = roteiroDaPropostaPronta(r.proposta, b.roteiro.caminhoDoServidor);
        } catch (e) {
          // Proposta sem mudança, por exemplo: o card mostra o resto.
          console.warn("[assistente] a proposta não virou roteiro", e);
          finalizar(id, null);
          return;
        }
        iniciar(pronto);
        return;
      }
      // No celular o painel cobre a tela: a tela pedida chegou, e o painel fecha para ela aparecer.
      if (r.tipo === "terminou" && b.roteiro.caminho === "irParaTela" && celularRef.current) setAberto(false);
      finalizar(id, avisoDoResultado(r));
    }, (e) => {
      console.error("[assistente] o cursor falhou", e);
      if (execucao.current === minha) finalizar(id, TEXTO_DA_PARADA.erro);
    });
  };

  const estado = executor.estado;
  const show = useMemo<ShowEmCurso | null>(() => {
    if (!base) return null;
    const doExecutor = estado.fase !== "parado" ? estado : null;
    return {
      id: base.id,
      roteiro: base.roteiro,
      passo: doExecutor ? doExecutor.passo : base.passo,
      legenda: doExecutor ? doExecutor.legenda : null,
      fase: doExecutor ? doExecutor.fase : "andando",
      // A recusa do banco no Aplicar: quem guarda e limpa é o executor.
      aviso: doExecutor?.aviso ?? null,
    };
  }, [base, estado]);
  showRef.current = show;

  const controleDoShow = useMemo<ControleDoShow>(() => ({
    iniciar,
    pausar: () => { if (baseRef.current) executorRef.current.pausar(); },
    continuar: () => {
      const b = baseRef.current;
      if (!b || showRef.current?.fase !== "pausado") return;
      acompanharRef.current(b.id, executorRef.current.continuar());
    },
    parar: (motivo: MotivoDaParada = "pessoa") => {
      const b = baseRef.current;
      if (!b) return;
      pelaCasaDo(() => executorRef.current.parar(motivo));
      silenciar(b.roteiro, motivo);
      // Encerra aqui mesmo: o painel volta na hora, e o resultado que chegar depois é ignorado.
      encerrar(b.id, null);
    },
    clicarNoAplicar: () => {
      if (!baseRef.current || showRef.current?.fase !== "noAplicar") return false;
      return executorRef.current.clicarNoAplicar();
    },
    registrarDecisao: (propostaId: string, resultado: ResultadoDaDecisao, qual: "aplicar" | "descartar" = "aplicar") => {
      const b = baseRef.current;
      if (!b || propostaDoRoteiro(b.roteiro) !== propostaId) return;
      // A recusa (o aviso no Aplicar) é do executor: ele a mostra e a limpa.
      executorRef.current.registrarDecisao(propostaId, resultado, qual);
      if (!resultado.ok) return;
      atualizarProposta(propostaId, { situacao: qual === "descartar" ? "descartada" : "aplicada" });
      // Descartada, o show para (o executor devolve o campo ao que estava salvo).
      if (qual === "descartar") encerrar(b.id, null);
    },
  }), [iniciar, encerrar, atualizarProposta, pelaCasaDo, silenciar]);
  controleRef.current = controleDoShow;

  // Trocar de tela com o cursor parado (no Aplicar, no "Foi isto?" ou pausado) encerra o
  // show: o que ele aponta saiu da tela. Andando, quem troca a tela é o próprio cursor.
  const rotaDoShow = useRef(pathname);
  useEffect(() => {
    if (rotaDoShow.current === pathname) return;
    rotaDoShow.current = pathname;
    const fase = showRef.current?.fase;
    if (fase === "noAplicar" || fase === "naMensagem" || fase === "pausado") controleRef.current.parar("interrompido");
  }, [pathname]);

  const showNoContexto = useMemo<ShowNoContexto>(() => ({ show, controleDoShow }), [show, controleDoShow]);

  const valor = useMemo<Valor>(() => ({
    aberto,
    abrir: (pergunta) => { setAberto(true); if (pergunta) void enviar(pergunta, { nova: true }); },
    fechar: () => setAberto(false),
    conversa, conversas, carregando, conversasFalharam, enviando, enviar, tentarDeNovo, apagar,
    novaConversa: () => setAtualId(null),
    selecionar: (id) => setAtualId(id),
    atualizarProposta, vistaDaProposta, agindo, acao, avisoDoShow, show, controleDoShow,
  }), [aberto, conversa, conversas, carregando, conversasFalharam, enviando, enviar, tentarDeNovo, apagar, atualizarProposta, vistaDaProposta, agindo, acao, avisoDoShow, show, controleDoShow]);

  return (
    <Ctx.Provider value={valor}>
      <CtxShow.Provider value={showNoContexto}>
        {children}
        {esperas.map((e) => <EsperaDaProposta key={e.chave} espera={e} />)}
        <CursorDaAssistente
          posicao={executor.cursor.posicao}
          movimento={executor.cursor.movimento}
          legenda={executor.cursor.legenda}
          clique={executor.cursor.clique}
          celular={celular}
          movimentoReduzido={movimentoReduzido}
          aoChegar={executor.aoChegar}
        />
      </CtxShow.Provider>
    </Ctx.Provider>
  );
}

export function useAssistente() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAssistente precisa de <AssistenteProvider>");
  return v;
}
