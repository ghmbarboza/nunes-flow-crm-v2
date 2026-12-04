import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useSalesGoals } from "@/hooks/useSalesGoals";
import {
  PARADOS_NA_LISTA,
  STATUS_DE_REUNIAO_ENCERRADA,
  conversaDoNegocio,
  conversasDoNegocio,
  corteDoParado,
  estaParado,
  montarSeuDia,
  type ConversaDoDia,
  type ConversaDoNegocio,
  type DadosDoDia,
  type MetaDoDia,
  type NegocioDoDia,
  type Papel,
  type ReuniaoDoDia,
  type SeuDia,
  type TarefaDoDia,
} from "@/lib/assistente/seuDia";
import { periodoQueContem } from "@/lib/metas";
import { todasAsLinhas } from "@/lib/paginas";
import { diaDeBrasilia, fimDoDia, inicioDoDia, somarDias } from "@/lib/painel";

/**
 * A chave da consulta do Seu dia. Toda consulta do hook fica sob ela (é o
 * prefixo), para a tela recarregar depois de cada ação (menos a IA de ontem,
 * que não muda no dia).
 */
export function chaveDoSeuDia(userId: string) {
  return ["seu-dia", userId] as const;
}

/** Validade das leituras: passado 1 minuto, voltar para a aba relê. */
export const VALIDADE_DO_SEU_DIA_MS = 60_000;
/** Validade da meta: ela lê o mês inteiro, então abrir e fechar o painel não relê a cada vez. */
export const VALIDADE_DA_META_MS = 5 * 60_000;
/** Negócios por lote na busca dos parados. */
export const NEGOCIOS_POR_LOTE = 50;
/** Lotes no máximo (200 negócios): quem tem muitos negócios se mexendo não espera a leitura de todos. */
export const TETO_DE_LOTES = 4;
/** Tarefas lidas no máximo, das de prazo mais recente: as de hoje nunca ficam de fora. */
export const LIMITE_DE_TAREFAS = 100;

/** O que as consultas do número trazem: tudo do DadosDoDia, menos o que espera o painel aberto. */
type DadosDoNumero = Omit<DadosDoDia, "metas" | "iaOntem" | "esperamOutros">;

// Os campos de cada tipo do seuDia.ts, com o nome do contato.
const CAMPOS_DA_CONVERSA =
  "id, status, assigned_to, is_demo, unread_count, first_response_at, last_message_at, created_at, channel_contact_name, contact_id, deal_id, contato:contacts(first_name, last_name)";
const CAMPOS_DA_REUNIAO =
  "id, title, starts_at, ends_at, status, owner_id, contact_id, deal_id, contato:contacts(first_name, last_name)";
const CAMPOS_DA_TAREFA = "id, title, type, due_date, completed_at, user_id, is_demo, deal_id, contact_id";
// A conversa do negócio não vem junto: ela sai das conversas do lote (lerMovimento), também pelo contato.
const CAMPOS_DO_NEGOCIO =
  "id, title, value, currency, status, created_at, owner_id, is_demo, contact_id, stage_id, etapa:pipeline_stages(name, pipeline_id), contato:contacts(first_name, last_name)";
const CAMPOS_DA_CONVERSA_DO_NEGOCIO = "id, deal_id, contact_id, channel, provider, status, last_message_at";

/** Sem meta: uma lista só, para o resumo não ser refeito a cada render com o painel fechado. */
const SEM_METAS: MetaDoDia[] = [];

/** A regra da caixa (a mesma do montarSeuDia): a já respondida e lida não vem. */
const CLIENTE_ESPERANDO = "unread_count.gt.0,first_response_at.is.null";

/**
 * Linha 1: conversas com a equipe em que o cliente espera. Membro: as dele.
 * Administrador: as dele e as sem responsável; as de outras pessoas viram só a
 * contagem da linha da equipe (lerEsperamOutros). Em páginas: pode passar de 1.000.
 */
function lerConversas(org: string, eu: string, admin: boolean): Promise<ConversaDoDia[]> {
  return todasAsLinhas<ConversaDoDia>((de, ate) => {
    const q = supabase.from("conversations").select(CAMPOS_DA_CONVERSA)
      .eq("org_id", org).eq("status", "human_takeover").eq("is_demo", false)
      .or(CLIENTE_ESPERANDO);
    return (admin ? q.or(`assigned_to.eq.${eu},assigned_to.is.null`) : q.eq("assigned_to", eu))
      .order("id").range(de, ate);
  });
}

/**
 * Linha 2: reuniões do dia de Brasília que ainda se preparam (sem as
 * encerradas). Membro: as dele. Administrador: as dele e as sem dono, como na linha 1.
 */
function lerReunioes(org: string, eu: string, admin: boolean, dia: string): Promise<ReuniaoDoDia[]> {
  return todasAsLinhas<ReuniaoDoDia>((de, ate) => {
    const q = supabase.from("appointments").select(CAMPOS_DA_REUNIAO)
      .eq("org_id", org).gte("starts_at", inicioDoDia(dia)).lte("starts_at", fimDoDia(dia))
      .not("status", "in", `(${STATUS_DE_REUNIAO_ENCERRADA.join(",")})`);
    return (admin ? q.or(`owner_id.eq.${eu},owner_id.is.null`) : q.eq("owner_id", eu))
      .order("id").range(de, ate);
  });
}

/**
 * Linha 3: tarefas do próprio usuário, sem concluir, com prazo até o fim de hoje
 * (o montarSeuDia separa as atrasadas e as de hoje pelo diaDoPrazo). Das de
 * prazo mais recente para trás: com o limite, sobra de fora a mais antiga.
 */
async function lerTarefas(org: string, eu: string, dia: string): Promise<TarefaDoDia[]> {
  const { data, error } = await supabase.from("activities").select(CAMPOS_DA_TAREFA)
    .eq("org_id", org).eq("user_id", eu).eq("type", "task").is("completed_at", null).eq("is_demo", false)
    .lte("due_date", fimDoDia(dia))
    .order("due_date", { ascending: false }).order("id")
    .limit(LIMITE_DE_TAREFAS);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** O negócio como o lote o lê, antes de ganhar a conversa (que sai do lerMovimento). */
type NegocioLido = Omit<NegocioDoDia, "conversa" | "todasAsConversas">;

/**
 * O movimento de um lote nos últimos 7 dias: atividade de qualquer tipo (a troca
 * de etapa e a nota também) e mensagem numa conversa do negócio (pela
 * last_message_at, sem ler as mensagens), a ligada pelo deal_id ou a do contato:
 * o negócio criado à mão, o importado e o de quem desligou o negócio automático
 * não têm o deal_id na conversa. Depois, o follow-up automático pendente nas
 * conversas dos que seguem sem movimento.
 */
async function lerMovimento(org: string, lote: NegocioLido[], corte: string) {
  const ids = lote.map((n) => n.id);
  const contatos = [...new Set(lote.flatMap((n) => (n.contact_id ? [n.contact_id] : [])))];
  // Os ids vêm do banco (uuid): nada de texto livre no filtro.
  const doLote = [`deal_id.in.(${ids.join(",")})`, ...(contatos.length ? [`contact_id.in.(${contatos.join(",")})`] : [])].join(",");
  const [atividades, conversas] = await Promise.all([
    todasAsLinhas<{ deal_id: string | null }>((de, ate) => supabase.from("activities").select("deal_id")
      .eq("org_id", org).in("deal_id", ids).gte("created_at", corte).eq("is_demo", false)
      .order("id").range(de, ate)),
    todasAsLinhas<ConversaDoNegocio>((de, ate) => supabase.from("conversations").select(CAMPOS_DA_CONVERSA_DO_NEGOCIO)
      .eq("org_id", org).eq("is_demo", false).or(doLote)
      .order("id").range(de, ate)),
  ]);

  const comMovimento = new Set(atividades.flatMap((linha) => (linha.deal_id ? [linha.deal_id] : [])));
  const corteMs = Date.parse(corte);
  const negocios = lote.map((n): NegocioDoDia => {
    const delas = conversasDoNegocio(n, conversas);
    if (delas.some((c) => c.last_message_at && Date.parse(c.last_message_at) >= corteMs)) comMovimento.add(n.id);
    const conversa = conversaDoNegocio(n, conversas);
    return {
      ...n,
      conversa: conversa ? { id: conversa.id, channel: conversa.channel, provider: conversa.provider } : null,
      todasAsConversas: delas.map((c) => c.id),
    };
  });

  // O follow-up só importa a quem segue sem movimento: o resto já não está parado.
  const semMovimento = [...new Set(negocios.flatMap((n) => (comMovimento.has(n.id) ? [] : n.todasAsConversas ?? [])))];
  const followups = semMovimento.length === 0
    ? []
    : await todasAsLinhas<{ conversation_id: string }>((de, ate) => supabase.from("followup_executions").select("conversation_id")
      .eq("org_id", org).in("conversation_id", semMovimento).eq("status", "pending")
      .order("id").range(de, ate));
  return { negocios, comMovimento: [...comMovimento], comFollowup: followups.map((f) => f.conversation_id) };
}

/**
 * Linha 4: os negócios abertos do usuário, criados até o corte, por valor (do
 * maior para o menor; no empate, o mais antigo, como o montarSeuDia), em lotes.
 * O movimento só é conferido nos lotes lidos, e a leitura para ao achar
 * PARADOS_NA_LISTA parados, ao acabarem os negócios ou no teto de lotes.
 */
async function lerParados(org: string, eu: string, agora: Date) {
  const corte = corteDoParado(agora);
  const negocios: NegocioDoDia[] = [];
  const comMovimento = new Set<string>();
  const comFollowup = new Set<string>();
  for (let lote = 0; lote < TETO_DE_LOTES; lote += 1) {
    const de = lote * NEGOCIOS_POR_LOTE;
    const { data, error } = await supabase.from("deals").select(CAMPOS_DO_NEGOCIO)
      .eq("org_id", org).eq("owner_id", eu).eq("status", "open").eq("is_demo", false).lte("created_at", corte)
      // O id por último deixa a ordem estável de um lote para o outro.
      .order("value", { ascending: false }).order("created_at").order("id")
      .range(de, de + NEGOCIOS_POR_LOTE - 1);
    if (error) throw new Error(error.message);
    const lidos: NegocioLido[] = data ?? [];
    if (lidos.length === 0) break;

    const movimento = await lerMovimento(org, lidos, corte);
    movimento.comMovimento.forEach((id) => comMovimento.add(id));
    movimento.comFollowup.forEach((id) => comFollowup.add(id));
    negocios.push(...movimento.negocios);

    const parados = negocios.filter((n) => estaParado(n, agora, comMovimento, comFollowup)).length;
    if (parados >= PARADOS_NA_LISTA || lidos.length < NEGOCIOS_POR_LOTE) break;
  }
  return { negocios, negociosComMovimento: [...comMovimento], conversasComFollowup: [...comFollowup] };
}

/**
 * Linha 6 (só administrador): conversas distintas com mensagem da IA ontem, fora
 * da demonstração. Só conta: o !inner junta as mensagens e o head não as baixa.
 * A conversa com mensagem ontem tem a última de ontem para cá: o corte em
 * last_message_at deixa de fora as paradas antes, sem mudar a conta.
 */
async function lerIaOntem(org: string, ontem: string): Promise<number> {
  const { count, error } = await supabase.from("conversations")
    .select("id, conversation_messages!inner(id)", { count: "exact", head: true })
    .eq("org_id", org).eq("is_demo", false).gte("last_message_at", inicioDoDia(ontem))
    .eq("conversation_messages.is_from_ai", true).eq("conversation_messages.is_demo", false)
    .gte("conversation_messages.sent_at", inicioDoDia(ontem)).lte("conversation_messages.sent_at", fimDoDia(ontem));
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * Linha 6 (só administrador): quantas conversas esperam outra pessoa da equipe,
 * pela regra da linha 1 com outro responsável. Só conta (o head não baixa nada):
 * o número do administrador não precisa delas.
 */
async function lerEsperamOutros(org: string, eu: string): Promise<number> {
  const { count, error } = await supabase.from("conversations").select("id", { count: "exact", head: true })
    .eq("org_id", org).eq("status", "human_takeover").eq("is_demo", false)
    .or(CLIENTE_ESPERANDO)
    .not("assigned_to", "is", null).neq("assigned_to", eu);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * O "Seu dia" do usuário logado (docs/spec-assistente-seu-dia.md): as consultas
 * com a RLS do próprio usuário e o resumo do montarSeuDia.
 *
 * - Liga só com o perfil e o papel resolvidos (profileSettled), para quem está
 *   aprovado. Antes disso, `carregando`.
 * - Tudo fica sob chaveDoSeuDia(userId), com o dia de Brasília logo abaixo: na
 *   virada do dia, a próxima leitura já é a do dia novo. Validade de 1 minuto,
 *   releitura ao voltar para a aba, sem polling.
 * - As consultas do número (conversas, reuniões, tarefas e parados) vão juntas.
 *   `carregando` e `erro` são só delas: a meta e a IA de ontem chegam à parte,
 *   e o número não pisca quando o painel abre. Com um resumo na tela, uma
 *   releitura que falha não o apaga: `erro` só vale sem dado.
 * - Com painelAberto = false, metas [], iaOntem 0 e esperamOutros 0: a meta lê o
 *   período inteiro e não pode rodar em toda carga da página. A IA de ontem e as
 *   conversas dos outros são só do administrador. A meta vale 5 minutos; a IA de
 *   ontem não muda no dia (a chave tem o dia).
 */
export function useSeuDia(opcoes: { painelAberto: boolean }): {
  seuDia: SeuDia | null;
  carregando: boolean;
  erro: Error | null;
} {
  const { painelAberto } = opcoes;
  const { user, profile, profileSettled, isApproved, isAdmin } = useAuth();
  const userId = user?.id ?? null;
  const orgId = profile?.org_id ?? null;
  const pronto = !!userId && !!orgId && profileSettled && isApproved;
  const admin = !!isAdmin;
  const papel: Papel = admin ? "admin" : "membro";
  // Como a saudação do painel do assistente.
  const primeiroNome = (profile?.full_name ?? "").trim().split(/\s+/)[0] ?? "";
  const dia = diaDeBrasilia(new Date());
  const chave = chaveDoSeuDia(userId ?? "");

  const leitura = {
    staleTime: VALIDADE_DO_SEU_DIA_MS,
    // O app não relê nada sozinho (App.tsx): aqui relê o que passou da validade.
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  } as const;

  const numero = useQuery({
    queryKey: [...chave, dia, "numero", papel],
    enabled: pronto,
    ...leitura,
    queryFn: async (): Promise<DadosDoNumero> => {
      const org = orgId as string;
      const eu = userId as string;
      const [conversas, reunioes, tarefas, parados] = await Promise.all([
        lerConversas(org, eu, admin),
        lerReunioes(org, eu, admin, dia),
        lerTarefas(org, eu, dia),
        lerParados(org, eu, new Date()),
      ]);
      return { conversas, reunioes, tarefas, ...parados };
    },
  });

  const metasDoMes = useSalesGoals(periodoQueContem("mes", dia), {
    enabled: pronto && painelAberto,
    // A meta lê o mês inteiro: reaproveita por mais tempo que o resto do Seu dia.
    staleTime: VALIDADE_DA_META_MS,
  });

  const ia = useQuery({
    queryKey: [...chave, dia, "ia-ontem"],
    enabled: pronto && painelAberto && admin,
    ...leitura,
    // Ontem não muda mais: lido uma vez por dia (a chave tem o dia). Só uma nova tentativa.
    staleTime: Infinity,
    retry: 1,
    queryFn: () => lerIaOntem(orgId as string, somarDias(dia, -1)),
  });

  const outros = useQuery({
    queryKey: [...chave, dia, "esperam-outros"],
    enabled: pronto && painelAberto && admin,
    ...leitura,
    queryFn: () => lerEsperamOutros(orgId as string, userId as string),
  });

  const metas = painelAberto ? (metasDoMes.data ?? SEM_METAS) : SEM_METAS;
  const iaOntem = painelAberto && admin ? (ia.data ?? 0) : 0;
  const esperamOutros = painelAberto && admin ? (outros.data ?? 0) : 0;
  const dados = pronto ? numero.data : undefined;

  const seuDia = useMemo(
    () => (dados && userId
      // O agora de quando o resumo é montado: a espera ("há 5 min") sai da hora da tela.
      ? montarSeuDia({ ...dados, metas, iaOntem, esperamOutros }, new Date(), papel, { id: userId, nome: primeiroNome })
      : null),
    [dados, metas, iaOntem, esperamOutros, papel, userId, primeiroNome],
  );

  return {
    seuDia,
    carregando: (!!userId && !profileSettled) || (pronto && numero.isPending),
    erro: pronto && !numero.data ? numero.error ?? null : null,
  };
}
