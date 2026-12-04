/**
 * O "Seu dia" do assistente (docs/spec-assistente-seu-dia.md): o dia da pessoa,
 * tirado dos dados, com uma ação em cada linha. Conta nos dados, sem IA e sem
 * I/O: as consultas ficam no useSeuDia, e aqui só se monta o resumo, para o
 * vitest testar cada regra.
 */

import type { Database } from "@/integrations/supabase/types";
import type { AppointmentStatus } from "@/hooks/useAgenda";
import type { AssignType, MetaComProgresso } from "@/hooks/useSalesGoals";
import type { Metrica, TipoPeriodo } from "@/lib/metas";
import { diaDoPrazo, situacaoDoPrazo } from "@/components/activities/prazo";
import { dataCurta, formatCurrency } from "@/lib/format";
import { FUSO, diaDeBrasilia } from "@/lib/painel";
import { conversaUsaTemplate } from "@/lib/templateWhatsapp";
import { DIAS_SEM_USO_PARA_DESLIGAR } from "./aberturaDoDia";

type Linha<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];

export type Papel = "admin" | "membro";

/**
 * Começo da nota (activities, tipo note) de toda ação aplicada pelo Seu dia.
 * Diferente do NOTA_ASSISTENTE da Fase 1 (propostas.ts) de propósito: aquela
 * marca a versão do prompt aplicada pelo assistente, esta marca a ação no CRM.
 */
export const NOTA_DO_SEU_DIA = "Pela assistente: ";

/** Textos fixos da spec (seção 1, "Textos"). */
export const TEXTO_DIA_VAZIO = "Tudo em dia. Nada esperando você agora.";
/** Linha 1 e linha 4 quando a janela de 24 h do WhatsApp fechou: no lugar do rascunho. */
export const TEXTO_JANELA_FECHADA = "Passou 24 h. Responda com um modelo aprovado.";
// Quem fala é a assistente, e a regra conta aberturas, não dias do calendário.
export const TEXTO_DESLIGADO_SEM_USO =
  `Parei de abrir sozinha porque você fechou sem usar ${DIAS_SEM_USO_PARA_DESLIGAR} vezes seguidas.`;
/** Rodapé com a abertura ligada. */
export const RODAPE_DESLIGAR = "Não abrir sozinho";
/** Rodapé com a abertura desligada (pela pessoa ou sem uso). */
export const RODAPE_RELIGAR = "Abrir sozinho todo dia";

/**
 * A rota que abre a conversa: a caixa do WhatsApp lê `?conversa=`
 * (src/components/whatsapp/Inbox.tsx). `/inbox` é o e-mail.
 */
export function rotaDaConversa(id: string): string {
  return `/whatsapp?conversa=${encodeURIComponent(id)}`;
}

/** A caixa do WhatsApp ("Ver conversas"). */
export const ROTA_DAS_CONVERSAS = "/whatsapp";
/** A tela de Tarefas ("Ver tarefas"). */
export const ROTA_DAS_TAREFAS = "/tasks";

/** As linhas, na ordem em que aparecem. */
export type TipoDeLinha = "esperando" | "reunioes" | "tarefas" | "parados" | "meta" | "operacao";

/** O título de cada linha. */
export const TITULO_DA_LINHA: Readonly<Record<TipoDeLinha, string>> = {
  esperando: "Esperando você",
  reunioes: "Reuniões de hoje",
  tarefas: "Tarefas",
  parados: "Negócios parados",
  meta: "Meta do mês",
  operacao: "Sua equipe",
};

/** O texto de cada botão. "Abrir conversa" também serve à linha 1 quando o servidor diz que a janela fechou. */
export const ROTULO_DA_ACAO = {
  sugerirResposta: "Sugerir resposta",
  responder: "Responder",
  verConversas: "Ver conversas",
  preparar: "Preparar",
  verTarefas: "Ver tarefas",
  escreverFollowup: "Escrever follow-up",
  abrirConversa: "Abrir conversa",
  criarTarefa: "Criar tarefa",
  moverEtapa: "Mover etapa",
  verOQuePodeFechar: "Ver o que pode fechar",
  verAEquipe: "Ver a equipe",
} as const;

/** As perguntas prontas da meta e da equipe (a da reunião leva o título). */
export const PERGUNTA_DA_META = "Quais negócios podem fechar este mês para bater a meta?";
export const PERGUNTA_DA_EQUIPE = "Como está a equipe hoje?";

/** Os textos fixos dos itens. */
export const TEXTO_SEM_NOME = "Sem nome";
export const TEXTO_REUNIAO_SEM_TITULO = "Reunião";
export const TEXTO_TAREFA_DE_HOJE = "Para hoje";
export const TEXTO_META_BATIDA = "Meta batida";

/**
 * Quantos itens as linhas "Esperando você" e "Tarefas" mostram, como os
 * parados. O resto fica no LinhaDoDia.total, que vale para o número e o balão.
 */
export const ITENS_NA_LINHA = 5;

/**
 * Os status de reunião que não se preparam mais (src/hooks/useAgenda.ts): a
 * cancelada, a realizada e a de quem não veio. Ficam a marcada e a confirmada.
 */
export const STATUS_DE_REUNIAO_ENCERRADA = ["cancelled", "completed", "no_show"] as const satisfies readonly AppointmentStatus[];
const REUNIAO_ENCERRADA: ReadonlySet<string> = new Set(STATUS_DE_REUNIAO_ENCERRADA);

/** A tarefa que o cartão "Criar tarefa" abre preenchida (e editável). */
export interface TarefaSugerida {
  titulo: string;
  /**
   * O dia de Brasília ("AAAA-MM-DD") do prazo sugerido. A tela grava com
   * dataParaISO (src/lib/format.ts), como o ActivityFormDialog.
   */
  quando: string;
  negocioId: string | null;
  contatoId: string | null;
  /** Os nomes do vínculo, para o cartão não precisar ler o negócio só para mostrá-los. */
  negocioNome?: string | null;
  contatoNome?: string | null;
}

export type Acao =
  | { tipo: "navegar"; rotulo: string; rota: string }
  | { tipo: "perguntar"; rotulo: string; pergunta: string }
  | { tipo: "rascunho"; rotulo: string; conversaId: string }
  | { tipo: "criar_tarefa"; rotulo: string; sugestao: TarefaSugerida }
  /**
   * funilId e etapaId vêm do NegocioDoDia (etapa.pipeline_id e stage_id): o
   * cartão lista as etapas com o useStages(funilId) de src/hooks/useDeals.ts,
   * o mesmo da tela de Negócios.
   */
  | { tipo: "mover_etapa"; rotulo: string; negocioId: string; funilId: string; etapaId: string };

export interface ItemDoDia {
  id: string;
  titulo: string;
  detalhe: string | null;
  acoes: Acao[];
}

export interface LinhaDoDia {
  tipo: TipoDeLinha;
  titulo: string;
  itens: ItemDoDia[];
  /**
   * Quantos itens a linha tem ao todo. A lista mostra no máximo ITENS_NA_LINHA;
   * o resto fica no "Ver conversas" ou no "Ver tarefas". Vale para o número
   * (pendentes) e para a linhaPrincipal. Sem o campo, vale itens.length.
   */
  total?: number;
  /** Ações da linha inteira (por exemplo "Ver conversas"). */
  acoes: Acao[];
}

export interface SeuDia {
  /** O dia de Brasília ("AAAA-MM-DD") do resumo. */
  dia: string;
  saudacao: string;
  /** Só as linhas com item. */
  linhas: LinhaDoDia[];
  /** O número do botão: o total de esperando e de tarefas, mais os negócios parados listados. */
  pendentes: number;
}

/** O nome que a linha mostra: o contato do CRM, senão o nome do canal. */
type NomeDoContato = Pick<Linha<"contacts">, "first_name" | "last_name">;

/**
 * Linha 1: conversa com a equipe. O filtro de espera e de dono é da função
 * pura. created_at entra porque o tempo de espera usa last_message_at ??
 * created_at, como em src/lib/sla.ts.
 */
export type ConversaDoDia = Pick<
  Linha<"conversations">,
  | "id" | "status" | "assigned_to" | "is_demo" | "unread_count" | "first_response_at" | "last_message_at"
  | "created_at" | "channel_contact_name" | "contact_id" | "deal_id"
> & { contato: NomeDoContato | null };

/** Linha 2: reunião de hoje. Appointments não tem is_demo. */
export type ReuniaoDoDia = Pick<
  Linha<"appointments">,
  "id" | "title" | "starts_at" | "ends_at" | "status" | "owner_id" | "contact_id" | "deal_id"
> & { contato: NomeDoContato | null };

/**
 * Linha 3: tarefa sem concluir, só do tipo "task" (a reunião vira atividade
 * "meeting" por gatilho e tem a linha dela). O prazo é lido com diaDoPrazo
 * (src/components/activities/prazo.ts), como a tela de Tarefas.
 */
export type TarefaDoDia = Pick<
  Linha<"activities">,
  "id" | "title" | "type" | "due_date" | "completed_at" | "user_id" | "is_demo" | "deal_id" | "contact_id"
>;

/**
 * Linha 4: negócio, com a etapa e a conversa aberta dele (para o follow-up).
 * "Criado há 7 dias ou mais" é regra da função pura, sobre created_at.
 */
export type NegocioDoDia = Pick<
  Linha<"deals">,
  "id" | "title" | "value" | "status" | "created_at" | "owner_id" | "is_demo" | "contact_id" | "stage_id"
> & {
  /** A moeda do negócio (deals.currency), para o valor sair como no NegocioCompleto. Sem ela, real. */
  currency?: Linha<"deals">["currency"] | null;
  etapa: Pick<Linha<"pipeline_stages">, "name" | "pipeline_id"> | null;
  /**
   * A conversa não fechada do negócio, quando houver (conversaDoNegocio). Com
   * conversaUsaTemplate(conversa) (src/lib/templateWhatsapp.ts), a linha mostra
   * TEXTO_JANELA_FECHADA e o atalho para a conversa no lugar do rascunho: 7
   * dias sem mensagem já fecharam a janela de 24 h.
   */
  conversa: Pick<Linha<"conversations">, "id" | "channel" | "provider"> | null;
  /**
   * Os ids de todas as conversas do negócio (conversasDoNegocio: as ligadas
   * pelo deal_id e as do contato). Follow-up pendente em qualquer uma tira o
   * negócio dos parados. Sem o campo, vale só a `conversa`.
   */
  todasAsConversas?: string[];
  /**
   * O contato do negócio, para a tarefa sugerida ("Falar com {contato}").
   * Opcional: sem ele, a tarefa leva o título do negócio.
   */
  contato?: NomeDoContato | null;
};

/**
 * Uma conversa lida para os parados (useSeuDia): ligada ao negócio pelo
 * deal_id ou do contato dele. O negócio criado à mão, o importado e o de quem
 * desligou o negócio automático não têm o deal_id na conversa: o app acha o
 * WhatsApp do negócio pelo contato (src/hooks/useDealTimeline.ts).
 */
export type ConversaDoNegocio = Pick<
  Linha<"conversations">,
  "id" | "deal_id" | "contact_id" | "channel" | "provider" | "status" | "last_message_at"
>;

/** As conversas do negócio: as ligadas pelo deal_id e as do contato dele. */
export function conversasDoNegocio(
  negocio: Pick<NegocioDoDia, "id" | "contact_id">,
  conversas: readonly ConversaDoNegocio[],
): ConversaDoNegocio[] {
  return conversas.filter((c) => c.deal_id === negocio.id || (!!negocio.contact_id && c.contact_id === negocio.contact_id));
}

/** O instante da última mensagem, para ordenar; sem data legível, a mais antiga de todas. */
function instanteDaMensagem(c: ConversaDoNegocio): number {
  const ms = c.last_message_at ? Date.parse(c.last_message_at) : Number.NaN;
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
}

/**
 * A conversa do rascunho de follow-up: a não encerrada ligada pelo deal_id; sem
 * ela, a não encerrada do contato. Entre várias, a de mensagem mais recente. A
 * encerrada não tem campo para o rascunho.
 */
export function conversaDoNegocio(
  negocio: Pick<NegocioDoDia, "id" | "contact_id">,
  conversas: readonly ConversaDoNegocio[],
): ConversaDoNegocio | null {
  const abertas = conversasDoNegocio(negocio, conversas)
    .filter((c) => c.status !== "closed")
    // A mais recente primeiro; no empate, pelo id, para a escolha não variar entre leituras.
    .sort((a, b) => instanteDaMensagem(b) - instanteDaMensagem(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return abertas.find((c) => c.deal_id === negocio.id) ?? abertas[0] ?? null;
}

/**
 * Linha 5: a meta como o useSalesGoals devolve (a mesma conta da tela de
 * Metas). Meta de demonstração fica de fora. Com mais de uma meta de revenue
 * no mês, vale a de period_kind "mes" (o valor que a tela de Metas grava) e,
 * entre elas, a primeira por period_end.
 */
export type MetaDoDia = Pick<
  MetaComProgresso,
  | "id" | "name" | "goal_type" | "assign_type" | "user_id" | "team_id" | "target_value"
  | "period_kind" | "period_start" | "period_end" | "realizado" | "progresso" | "is_demo"
>;

/**
 * A meta da linha 5, em literais: importar valor do useSalesGoals criaria o
 * cliente do Supabase, e este módulo é puro. O teste compara com o hook.
 */
export const META_DO_DIA = {
  /** goal_type da receita ganha. */
  tipo: "revenue",
  /** period_kind da meta mensal. */
  periodo: "mes",
  /** assign_type da meta de uma pessoa (ASSIGN_INDIVIDUAL do hook). */
  individual: "individual",
  /** assign_type da meta da empresa, com team_id nulo (ASSIGN_TEAM do hook). */
  empresa: "team",
} as const satisfies { tipo: Metrica; periodo: TipoPeriodo; individual: AssignType; empresa: AssignType };

/** As linhas cruas das consultas do useSeuDia (RLS do próprio usuário). */
export interface DadosDoDia {
  conversas: ConversaDoDia[];
  reunioes: ReuniaoDoDia[];
  tarefas: TarefaDoDia[];
  negocios: NegocioDoDia[];
  /** Ids das conversas com follow-up automático pendente: o negócio delas sai dos parados. */
  conversasComFollowup: Linha<"followup_executions">["conversation_id"][];
  /**
   * Ids, entre os negócios lidos, dos que tiveram atividade (inclusive a troca
   * de etapa do histórico) ou mensagem numa conversa deles (conversasDoNegocio:
   * pelo deal_id ou pelo contato) nos últimos 7 dias. Só cobre os lotes que o
   * useSeuDia leu (por valor, até achar 5 parados); a mensagem vem de
   * conversations.last_message_at. "Parado" não usa `updated_at`: o
   * predict-deal-close grava no negócio só de abrir o cartão.
   */
  negociosComMovimento: Linha<"deals">["id"][];
  /** Vazio com o painel fechado: só carrega com ele aberto. */
  metas: MetaDoDia[];
  /**
   * Linha 6: conversas distintas com mensagem da IA ontem, fora da
   * demonstração. 0 com o painel fechado: só carrega com ele aberto.
   */
  iaOntem: number;
  /**
   * Linha 6: quantas conversas esperam outra pessoa da equipe (a regra da
   * linha 1, com outro responsável). Só a contagem: o número do administrador
   * lê só as conversas dele e as sem responsável. 0 com o painel fechado.
   */
  esperamOutros: number;
}

/** Dias sem movimento (e de vida) que fazem um negócio parado. */
export const DIAS_PARA_PARADO = 7;
/** Quantos parados a linha lista, os de maior valor. O useSeuDia para de ler ao achar estes. */
export const PARADOS_NA_LISTA = ITENS_NA_LINHA;

const DIA_MS = 86_400_000;

/**
 * O instante (ISO, não um dia) de DIAS_PARA_PARADO dias antes de agora: o
 * parado foi criado até ele e não se moveu depois dele. O mesmo corte serve às
 * consultas do useSeuDia.
 */
export function corteDoParado(agora: Date): string {
  return new Date(agora.getTime() - DIAS_PARA_PARADO * DIA_MS).toISOString();
}

/**
 * A regra dos parados (linha 4): aberto, fora da demonstração, criado há 7 dias
 * ou mais, sem movimento nos últimos 7 dias e sem follow-up automático pendente
 * na conversa. A mesma regra no montarSeuDia e no laço de lotes do useSeuDia.
 */
export function estaParado(
  negocio: NegocioDoDia,
  agora: Date,
  comMovimento: ReadonlySet<string>,
  conversasComFollowup: ReadonlySet<string>,
): boolean {
  if (negocio.status !== "open" || negocio.is_demo) return false;
  const criado = Date.parse(negocio.created_at);
  // Data ilegível não vira parado: na dúvida, não cobra a pessoa.
  if (Number.isNaN(criado) || agora.getTime() - criado < DIAS_PARA_PARADO * DIA_MS) return false;
  if (comMovimento.has(negocio.id)) return false;
  // O follow-up automático já está cuidando do cliente, em qualquer conversa do negócio.
  const conversas = [...(negocio.conversa ? [negocio.conversa.id] : []), ...(negocio.todasAsConversas ?? [])];
  return !conversas.some((id) => conversasComFollowup.has(id));
}

/* ---------- textos ---------- */

// Um formatador de cada: criar um Intl por item pesa.
// A hora sai do Intl com o fuso de Brasília: o getHours segue o fuso do aparelho.
const formatadorDaHoraCheia = new Intl.DateTimeFormat("en-US", { timeZone: FUSO, hour: "numeric", hourCycle: "h23" });
// O mesmo formato da Agenda ("14:30").
const formatadorDaHora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: FUSO });

/** A hora (0 a 23) de Brasília no instante. */
function horaDeBrasilia(agora: Date): number {
  const valor = formatadorDaHoraCheia.formatToParts(agora).find((p) => p.type === "hour")?.value;
  // Algum motor escreve meia-noite como "24".
  return Number(valor) % 24;
}

/**
 * "Bom dia, {nome}. Hoje:"; boa tarde a partir das 12h e boa noite a partir das
 * 18h de Brasília. Só o primeiro nome, como a saudação do painel. Sem nome,
 * "Bom dia. Hoje:".
 */
export function saudacaoDoDia(agora: Date, nome?: string | null): string {
  const hora = horaDeBrasilia(agora);
  const cumprimento = hora >= 18 ? "Boa noite" : hora >= 12 ? "Boa tarde" : "Bom dia";
  const primeiro = (nome ?? "").trim().split(/\s+/)[0] ?? "";
  return primeiro ? `${cumprimento}, ${primeiro}. Hoje:` : `${cumprimento}. Hoje:`;
}

/** "1.234": contagem com o separador de milhar. */
function numero(n: number): string {
  return n.toLocaleString("pt-BR");
}

/** "Maria Silva", ou null sem nome nenhum. */
function nomeDe(contato: NomeDoContato | null | undefined): string | null {
  if (!contato) return null;
  return [contato.first_name, contato.last_name].map((parte) => parte?.trim()).filter(Boolean).join(" ") || null;
}

/** O nome da conversa: o contato do CRM, senão o nome do canal, senão "Sem nome". */
function nomeDaConversa(c: ConversaDoDia): string {
  return nomeDe(c.contato) || c.channel_contact_name?.trim() || TEXTO_SEM_NOME;
}

/** "Esperando há 2 h". null sem data legível. */
function textoDaEspera(minutos: number | null): string | null {
  if (minutos === null) return null;
  if (minutos < 1) return "Esperando há menos de 1 min";
  if (minutos < 60) return `Esperando há ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `Esperando há ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `Esperando há ${numero(dias)} ${dias === 1 ? "dia" : "dias"}`;
}

/** "14:30", ou null com a data ilegível. */
function horaDaReuniao(instante: string | null | undefined): string | null {
  if (!instante) return null;
  const data = new Date(instante);
  return Number.isNaN(data.getTime()) ? null : formatadorDaHora.format(data);
}

/** O dia de Brasília do instante, ou null com a data ilegível (a linha não cai por um dado ruim). */
function diaOuNulo(instante: string | null | undefined): string | null {
  if (!instante) return null;
  try {
    return diaDeBrasilia(instante);
  } catch {
    return null;
  }
}

/* ---------- as regras das linhas ---------- */

/**
 * O cliente espera pela equipe, pela regra da caixa (src/lib/sla.ts): conversa
 * com a equipe, fora da demonstração, com não lidas ou ainda sem resposta nossa.
 */
function clienteEsperando(c: ConversaDoDia): boolean {
  return c.status === "human_takeover" && !c.is_demo && (c.unread_count > 0 || !c.first_response_at);
}

/** Minutos de espera, desde a última mensagem (ou a criação); null sem data legível. */
function minutosDeEspera(c: ConversaDoDia, agora: Date): number | null {
  const desde = Date.parse(c.last_message_at ?? c.created_at);
  if (Number.isNaN(desde)) return null;
  return Math.max(0, Math.floor((agora.getTime() - desde) / 60_000));
}

function linhaEsperando(dados: DadosDoDia, agora: Date, admin: boolean, eu: string): LinhaDoDia {
  const todas = dados.conversas
    // Membro: as dele. Administrador: também as sem responsável, que não têm outro dono.
    .filter((c) => clienteEsperando(c) && (c.assigned_to === eu || (admin && !c.assigned_to)))
    .map((c) => ({ c, minutos: minutosDeEspera(c, agora) }))
    // Quem espera há mais tempo vem primeiro; sem data, no fim.
    .sort((a, b) => (b.minutos ?? -1) - (a.minutos ?? -1));
  // A lista mostra as primeiras; o resto fica no "Ver conversas" e no total.
  const itens = todas.slice(0, ITENS_NA_LINHA).map(({ c, minutos }): ItemDoDia => ({
    id: c.id,
    titulo: nomeDaConversa(c),
    detalhe: textoDaEspera(minutos),
    acoes: [
      { tipo: "rascunho", rotulo: ROTULO_DA_ACAO.sugerirResposta, conversaId: c.id },
      { tipo: "navegar", rotulo: ROTULO_DA_ACAO.responder, rota: rotaDaConversa(c.id) },
    ],
  }));
  return {
    tipo: "esperando",
    titulo: TITULO_DA_LINHA.esperando,
    itens,
    total: todas.length,
    acoes: [{ tipo: "navegar", rotulo: ROTULO_DA_ACAO.verConversas, rota: ROTA_DAS_CONVERSAS }],
  };
}

function linhaReunioes(dados: DadosDoDia, hoje: string, admin: boolean, eu: string): LinhaDoDia {
  const itens = dados.reunioes
    // Só as que ainda se preparam. Membro: as dele. Administrador: também as sem dono, como na linha 1.
    .filter((r) => !REUNIAO_ENCERRADA.has(r.status) && (r.owner_id === eu || (admin && !r.owner_id))
      && diaOuNulo(r.starts_at) === hoje)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .map((r): ItemDoDia => {
      const nome = r.title?.trim();
      const inicio = horaDaReuniao(r.starts_at);
      const fim = horaDaReuniao(r.ends_at);
      const quando = fim ? `${inicio} às ${fim}` : inicio;
      // Sem título, a hora diz de qual reunião se fala.
      const pergunta = nome
        ? `Me ajuda a preparar a reunião ${nome} de hoje?`
        : `Me ajuda a preparar a reunião das ${inicio} de hoje?`;
      return {
        id: r.id,
        titulo: nome || TEXTO_REUNIAO_SEM_TITULO,
        detalhe: [quando, nomeDe(r.contato)].filter(Boolean).join(" · ") || null,
        acoes: [{ tipo: "perguntar", rotulo: ROTULO_DA_ACAO.preparar, pergunta }],
      };
    });
  return { tipo: "reunioes", titulo: TITULO_DA_LINHA.reunioes, itens, acoes: [] };
}

function linhaTarefas(dados: DadosDoDia, hoje: string, eu: string): LinhaDoDia {
  const todas = dados.tarefas
    // Só "task": a reunião vira atividade "meeting" por gatilho e já tem a linha 2.
    .filter((t) => t.type === "task" && !t.completed_at && !t.is_demo && t.user_id === eu)
    // O prazo lido como na tela de Tarefas: a meia-noite UTC antiga é o próprio dia, não a véspera.
    .map((t) => ({ t, dia: diaDoPrazo(t.due_date), situacao: situacaoDoPrazo(t, hoje) }))
    .filter(({ situacao }) => situacao === "atrasada" || situacao === "hoje")
    // A mais atrasada primeiro.
    .sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0));
  // A lista mostra as primeiras; o resto fica no "Ver tarefas" e no total.
  const itens = todas.slice(0, ITENS_NA_LINHA).map(({ t, dia, situacao }): ItemDoDia => ({
    id: t.id,
    titulo: t.title,
    detalhe: situacao === "hoje" ? TEXTO_TAREFA_DE_HOJE : `Atrasada, era para ${dataCurta(dia, hoje)}`,
    acoes: [],
  }));
  return {
    tipo: "tarefas",
    titulo: TITULO_DA_LINHA.tarefas,
    itens,
    total: todas.length,
    acoes: [{ tipo: "navegar", rotulo: ROTULO_DA_ACAO.verTarefas, rota: ROTA_DAS_TAREFAS }],
  };
}

/** Quantos itens a linha tem ao todo: o total, ou os da lista. */
function totalDa(linha: LinhaDoDia): number {
  return linha.total ?? linha.itens.length;
}

/**
 * O valor na moeda do negócio, como o NegocioCompleto. Sem moeda, real; moeda
 * que o Intl não conhece também cai no real (a linha não cai por um dado ruim).
 */
function valorNaMoeda(valor: number | null, moeda: string | null | undefined): string {
  try {
    return formatCurrency(valor, moeda ?? undefined);
  } catch {
    return formatCurrency(valor);
  }
}

function linhaParados(dados: DadosDoDia, agora: Date, hoje: string, eu: string): LinhaDoDia {
  const movimento = new Set(dados.negociosComMovimento);
  const followup = new Set(dados.conversasComFollowup);
  const itens = dados.negocios
    .filter((n) => n.owner_id === eu && estaParado(n, agora, movimento, followup))
    // Os de maior valor; no empate, o mais antigo (parado há mais tempo).
    .sort((a, b) =>
      Number(b.value ?? 0) - Number(a.value ?? 0)
      || Date.parse(a.created_at) - Date.parse(b.created_at)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, PARADOS_NA_LISTA)
    .map((n): ItemDoDia => {
      const acoes: Acao[] = [];
      let detalhe = [valorNaMoeda(n.value, n.currency), n.etapa?.name?.trim()].filter(Boolean).join(" · ");
      if (n.conversa) {
        if (conversaUsaTemplate(n.conversa)) {
          // 7 dias sem mensagem já fecharam a janela de 24 h: texto livre não chega.
          detalhe = `${detalhe}. ${TEXTO_JANELA_FECHADA}`;
          acoes.push({ tipo: "navegar", rotulo: ROTULO_DA_ACAO.abrirConversa, rota: rotaDaConversa(n.conversa.id) });
        } else {
          acoes.push({ tipo: "rascunho", rotulo: ROTULO_DA_ACAO.escreverFollowup, conversaId: n.conversa.id });
        }
      }
      const contatoNome = nomeDe(n.contato);
      const negocioNome = n.title?.trim() || null;
      acoes.push({
        tipo: "criar_tarefa",
        rotulo: ROTULO_DA_ACAO.criarTarefa,
        sugestao: {
          titulo: `Falar com ${contatoNome || negocioNome || "o cliente"}`,
          quando: hoje,
          negocioId: n.id,
          contatoId: n.contact_id ?? null,
          // Os nomes vão junto: o cartão não lê o negócio só para mostrá-los.
          negocioNome,
          contatoNome,
        },
      });
      // Sem etapa (ou sem o funil dela), o cartão não tem o que listar.
      if (n.stage_id && n.etapa?.pipeline_id) {
        acoes.push({
          tipo: "mover_etapa",
          rotulo: ROTULO_DA_ACAO.moverEtapa,
          negocioId: n.id,
          funilId: n.etapa.pipeline_id,
          etapaId: n.stage_id,
        });
      }
      return { id: n.id, titulo: n.title, detalhe, acoes };
    });
  return { tipo: "parados", titulo: TITULO_DA_LINHA.parados, itens, acoes: [] };
}

function linhaMeta(dados: DadosDoDia, hoje: string, admin: boolean, eu: string): LinhaDoDia {
  const meta = dados.metas
    .filter((m) =>
      !m.is_demo
      && m.goal_type === META_DO_DIA.tipo
      && m.period_kind === META_DO_DIA.periodo
      // A meta do mês contém hoje: uma que já acabou não diz quanto falta.
      && m.period_start <= hoje && hoje <= m.period_end
      && (admin
        ? m.assign_type === META_DO_DIA.empresa && !m.team_id
        : m.assign_type === META_DO_DIA.individual && m.user_id === eu))
    .sort((a, b) => (a.period_end < b.period_end ? -1 : a.period_end > b.period_end ? 1 : 0))[0];
  if (!meta) return { tipo: "meta", titulo: TITULO_DA_LINHA.meta, itens: [], acoes: [] };

  const alvo = Number(meta.target_value ?? 0);
  const feito = Number(meta.realizado ?? 0);
  const falta = alvo - feito;
  const item: ItemDoDia = falta > 0
    ? {
      id: meta.id,
      titulo: `Faltam ${formatCurrency(falta)} para bater a meta`,
      detalhe: `${formatCurrency(feito)} de ${formatCurrency(alvo)}`,
      acoes: [{ tipo: "perguntar", rotulo: ROTULO_DA_ACAO.verOQuePodeFechar, pergunta: PERGUNTA_DA_META }],
    }
    // Batida, a pergunta de "o que pode fechar para bater" não serve mais.
    : { id: meta.id, titulo: TEXTO_META_BATIDA, detalhe: `${formatCurrency(feito)} de ${formatCurrency(alvo)}`, acoes: [] };
  return { tipo: "meta", titulo: TITULO_DA_LINHA.meta, itens: [item], acoes: [] };
}

function linhaOperacao(dados: DadosDoDia): LinhaDoDia {
  const itens: ItemDoDia[] = [];
  const ia = Math.max(0, Math.floor(dados.iaOntem || 0));
  // Zero não aparece: com o painel fechado, o número nem foi lido.
  if (ia > 0) {
    itens.push({
      id: "ia-ontem",
      titulo: ia === 1 ? "Ontem a IA atendeu 1 conversa" : `Ontem a IA atendeu ${numero(ia)} conversas`,
      detalhe: null,
      acoes: [],
    });
  }
  // A regra da linha 1, com outra pessoa como responsável: só a contagem, lida com o painel aberto.
  const daEquipe = Math.max(0, Math.floor(dados.esperamOutros || 0));
  if (daEquipe > 0) {
    itens.push({
      id: "esperam-a-equipe",
      titulo: daEquipe === 1
        ? "1 conversa espera outra pessoa da equipe"
        : `${numero(daEquipe)} conversas esperam outras pessoas da equipe`,
      detalhe: null,
      acoes: [],
    });
  }
  return {
    tipo: "operacao",
    titulo: TITULO_DA_LINHA.operacao,
    itens,
    acoes: [{ tipo: "perguntar", rotulo: ROTULO_DA_ACAO.verAEquipe, pergunta: PERGUNTA_DA_EQUIPE }],
  };
}

export function montarSeuDia(
  dados: DadosDoDia,
  agora: Date,
  papel: Papel,
  usuario: { id: string; nome: string },
): SeuDia {
  const hoje = diaDeBrasilia(agora);
  const admin = papel === "admin";
  const eu = usuario.id;

  const esperando = linhaEsperando(dados, agora, admin, eu);
  const tarefas = linhaTarefas(dados, hoje, eu);
  const parados = linhaParados(dados, agora, hoje, eu);
  const todas = [
    esperando,
    linhaReunioes(dados, hoje, admin, eu),
    tarefas,
    parados,
    linhaMeta(dados, hoje, admin, eu),
    ...(admin ? [linhaOperacao(dados)] : []),
  ];

  return {
    dia: hoje,
    saudacao: saudacaoDoDia(agora, usuario.nome),
    linhas: todas.filter((linha) => linha.itens.length > 0),
    // Reunião, meta e operação não são coisa a fazer: não entram no número.
    // Esperando e tarefas contam todas, não só as 5 da lista; os parados, só os listados.
    pendentes: totalDa(esperando) + totalDa(tarefas) + parados.itens.length,
  };
}

/** A ordem do balão: o que mais pede ação primeiro. Meta e operação nunca (não carregam com o painel fechado). */
const TEXTO_DO_BALAO: ReadonlyArray<[TipoDeLinha, (n: number) => string]> = [
  ["esperando", (n) => (n === 1 ? "1 cliente esperando você." : `${numero(n)} clientes esperando você.`)],
  // As atrasadas contam junto: "para hoje" não diria isso.
  ["tarefas", (n) => (n === 1 ? "1 tarefa para fazer." : `${numero(n)} tarefas para fazer.`)],
  ["parados", (n) => (n === 1 ? "1 negócio parado." : `${numero(n)} negócios parados.`)],
  ["reunioes", (n) => (n === 1 ? "1 reunião hoje." : `${numero(n)} reuniões hoje.`)],
];

/**
 * A linha principal do dia, o texto do balão no canto (tela estreita). null
 * quando não há o que dizer. Conta o total da linha, não só os itens da lista.
 */
export function linhaPrincipal(seuDia: SeuDia): string | null {
  for (const [tipo, texto] of TEXTO_DO_BALAO) {
    const linha = seuDia.linhas.find((l) => l.tipo === tipo && l.itens.length > 0);
    if (linha) return texto(Math.max(totalDa(linha), linha.itens.length));
  }
  return null;
}

/** O texto do número do botão: some no zero e para em "9+". */
export function rotuloDoNumero(pendentes: number): string | null {
  const n = Math.floor(pendentes);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 9 ? "9+" : String(n);
}
