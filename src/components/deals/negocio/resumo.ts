import type { Activity, ActivityType } from "@/hooks/useActivities";
import type { Contact } from "@/hooks/useContacts";
import type { Conversation } from "@/hooks/useConversations";
import type { Deal, PipelineStage } from "@/hooks/useDeals";
import type { Json } from "@/integrations/supabase/types";
import { diaDoPrazo, estaAtrasada } from "@/components/activities/prazo";
import { rotuloDaOrigem } from "@/components/dashboard/formatos";
import { dataCurta, quandoNaLista } from "@/lib/format";
import { diaDeBrasilia } from "@/lib/painel";
import { missingRequiredRules, parseRequiredFields, requiredFieldLabel } from "@/lib/required-fields";

/*
 * A conta do negócio completo, sem tela: o que o topo, a régua, a faixa de números e a
 * Visão geral mostram. Tudo puro, com o dia de Brasília vindo de fora (`hoje`), para o
 * teste fixar a data.
 */

export type AbaDoNegocio = "visao" | "conversa" | "atividades" | "historico";

/** O campo da edição do negócio que recebe o foco ao abrir (o id do campo no DealFormDialog). */
export type CampoDaEdicao = "value" | "close_date" | "contact" | "company";

/** Mais que isso sem falar com o contato: o número fica em alerta e vira sugestão. */
export const DIAS_SEM_CONTATO = 3;
/** Quantas sugestões o "O que fazer agora" mostra, no máximo. */
export const MAX_SUGESTOES = 3;

/** As atividades que são falar com a pessoa (a nota e a tarefa não são). */
const TIPOS_DE_CONTATO: ReadonlySet<ActivityType> = new Set<ActivityType>(["call", "email", "meeting"]);

const SO_O_DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Dias de calendário de Brasília do dia do instante até `hoje`. Nunca negativo; inválido: null. */
export function diasDesde(instante: string, hoje: string): number | null {
  let dia: string;
  try {
    dia = SO_O_DIA.test(instante) ? instante : diaDeBrasilia(instante);
  } catch {
    return null;
  }
  const [a1, m1, d1] = dia.split("-").map(Number);
  const [a2, m2, d2] = hoje.split("-").map(Number);
  const diferenca = Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000);
  return Number.isFinite(diferenca) ? Math.max(0, diferenca) : null;
}

/** A lista em texto corrido: "a, b e c". */
export function listaEmTexto(itens: readonly string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

/** Fecha a frase com ponto, sem dobrar o da data curta ("18 de nov."). */
function comPonto(frase: string): string {
  return frase.endsWith(".") ? frase : `${frase}.`;
}

function plural(n: number, um: string, varios: string): string {
  return `${n} ${n === 1 ? um : varios}`;
}

/** O que ainda é para fazer: não concluída e não é nota nem mudança de etapa. */
export function ehPendente(a: Pick<Activity, "type" | "completed_at">): boolean {
  return !a.completed_at && a.type !== "note" && a.type !== "stage_change";
}

/** 0 atrasada, 1 hoje, 2 depois, 3 sem prazo. */
function grupoDoPrazo(a: Pick<Activity, "due_date">, hoje: string): number {
  const dia = diaDoPrazo(a.due_date);
  if (!dia) return 3;
  if (dia < hoje) return 0;
  return dia === hoje ? 1 : 2;
}

/**
 * As pendentes na ordem de fazer: as atrasadas (a mais antiga primeiro), as de hoje, as
 * próximas pelo prazo e, no fim, as sem prazo (a mais antiga primeiro).
 */
export function proximasTarefas(atividades: readonly Activity[], hoje: string): Activity[] {
  return atividades
    .filter(ehPendente)
    .sort((x, y) => {
      const grupo = grupoDoPrazo(x, hoje) - grupoDoPrazo(y, hoje);
      if (grupo !== 0) return grupo;
      const dia = (diaDoPrazo(x.due_date) ?? "").localeCompare(diaDoPrazo(y.due_date) ?? "");
      if (dia !== 0) return dia;
      const prazo = (x.due_date ?? "").localeCompare(y.due_date ?? "");
      return prazo !== 0 ? prazo : (x.created_at ?? "").localeCompare(y.created_at ?? "");
    });
}

function instanteValido(valor: string | null | undefined): number | null {
  if (!valor) return null;
  const t = new Date(valor).getTime();
  return Number.isNaN(t) ? null : t;
}

/**
 * O último contato com a pessoa: o mais novo entre a última mensagem das conversas, a
 * ligação, reunião ou e-mail concluído no negócio, o último e-mail e a última ligação da Voz.
 */
export function ultimoContato(e: {
  conversas: readonly Pick<Conversation, "last_message_at">[];
  atividades: readonly Pick<Activity, "type" | "completed_at">[];
  email: string | null;
  ligacao: string | null;
}): string | null {
  const candidatos = [
    ...e.conversas.map((c) => c.last_message_at),
    ...e.atividades.filter((a) => TIPOS_DE_CONTATO.has(a.type)).map((a) => a.completed_at),
    e.email,
    e.ligacao,
  ];
  let melhor: { valor: string; t: number } | null = null;
  for (const valor of candidatos) {
    const t = instanteValido(valor);
    if (valor && t !== null && (!melhor || t > melhor.t)) melhor = { valor, t };
  }
  return melhor?.valor ?? null;
}

/**
 * Dias na etapa: desde a mudança de etapa mais recente; sem nenhuma, desde a criação.
 * Sem o registro completo (`registroDeEtapaCompleto`) ou sem etapa, não há número.
 */
export function diasNaEtapa(e: {
  entradaNaEtapa: string | null;
  criadoEm: string;
  temEtapa: boolean;
  registroCompleto: boolean;
  hoje: string;
}): number | null {
  if (!e.registroCompleto || !e.temEtapa) return null;
  return diasDesde(e.entradaNaEtapa ?? e.criadoEm, e.hoje);
}

export type Chance =
  | { tipo: "ia" | "etapa"; valor: number }
  | { tipo: "fechado"; status: "won" | "lost"; em: string | null };

function entre0e100(n: number): number {
  return Math.min(100, Math.max(0, Math.round(n)));
}

/** A chance de fechar: a da IA quando houver; sem ela, a da etapa. Fechado: quando fechou. */
export function chanceDeFechar(deal: Pick<Deal, "status" | "ai_close_probability" | "probability" | "closed_at">): Chance {
  if (deal.status !== "open") return { tipo: "fechado", status: deal.status, em: deal.closed_at ?? null };
  const ia = deal.ai_close_probability === null || deal.ai_close_probability === undefined ? NaN : Number(deal.ai_close_probability);
  if (Number.isFinite(ia)) return { tipo: "ia", valor: entre0e100(ia) };
  return { tipo: "etapa", valor: entre0e100(Number(deal.probability ?? 0)) };
}

/** A etapa logo depois da atual, na ordem do funil. Sem etapa, a primeira. */
export function proximaEtapa(etapas: readonly PipelineStage[], etapaAtualId: string | null): PipelineStage | null {
  if (!etapaAtualId) return etapas[0] ?? null;
  const i = etapas.findIndex((e) => e.id === etapaAtualId);
  return i >= 0 ? etapas[i + 1] ?? null : null;
}

export interface Pendencia {
  /** A regra da etapa ("deal.close_date", "contact.email"). */
  campo: string;
  /** Como entra na frase: "a previsão de fechamento". */
  texto: string;
  /** Onde se preenche: a edição do negócio ou a do contato. */
  onde: "negocio" | "contato";
  /** Na edição do negócio, o campo que recebe o foco; null quando é no contato. */
  campoDaEdicao: CampoDaEdicao | null;
}

export interface PendenciasDaEtapa {
  etapa: { id: string; nome: string };
  faltando: Pendencia[];
  /** "Para avançar para Proposta, falta a previsão de fechamento." */
  frase: string;
}

const CAMPO_DA_EDICAO: Record<string, CampoDaEdicao> = {
  "deal.value": "value",
  "deal.company": "company",
  "deal.close_date": "close_date",
};

const TEXTO_DO_CAMPO: Record<string, string> = {
  "contact.email": "o e-mail do contato",
  "contact.phone": "o telefone do contato",
  "deal.value": "o valor do negócio",
  "deal.company": "a empresa",
  "deal.close_date": "a previsão de fechamento",
};

/** O recorte do negócio que a regra da etapa lê, com o contato mais novo quando houver. */
type NegocioParaPendencias = Pick<Deal, "status" | "stage_id" | "contact_id" | "value" | "company_id" | "close_date"> & {
  contact: { email?: string | null; phone?: string | null; whatsapp_phone?: string | null } | null;
};

/** O que falta para o negócio aberto entrar na próxima etapa, pela mesma regra do Kanban. */
export function pendenciasDaProximaEtapa(
  etapas: readonly PipelineStage[],
  deal: NegocioParaPendencias,
): PendenciasDaEtapa | null {
  if (deal.status !== "open") return null;
  const proxima = proximaEtapa(etapas, deal.stage_id);
  if (!proxima) return null;
  const faltam = missingRequiredRules(parseRequiredFields(proxima.required_fields), deal);
  if (faltam.length === 0) return null;
  const faltando: Pendencia[] = faltam.map((regra) => {
    const doContato = regra.field.startsWith("contact.");
    // Sem contato vinculado, o caminho é vincular um na edição do negócio.
    const onde = doContato && deal.contact_id ? "contato" : "negocio";
    return {
      campo: regra.field,
      texto: TEXTO_DO_CAMPO[regra.field] ?? requiredFieldLabel(regra.field).toLocaleLowerCase("pt-BR"),
      onde,
      campoDaEdicao: onde === "contato" ? null : doContato ? "contact" : CAMPO_DA_EDICAO[regra.field] ?? null,
    };
  });
  const verbo = faltando.length === 1 ? "falta" : "faltam";
  return {
    etapa: { id: proxima.id, nome: proxima.name },
    faltando,
    frase: `Para avançar para ${proxima.name}, ${verbo} ${listaEmTexto(faltando.map((f) => f.texto))}.`,
  };
}

export type TipoDeSugestao = "tarefa_atrasada" | "sem_contato" | "previsao_vencida" | "sem_proxima_tarefa";

export type AlvoDaSugestao =
  | { tipo: "aba"; aba: AbaDoNegocio }
  /** A janela de nova atividade, com o tipo travado (o `lockedType` do ActivityFormDialog). */
  | { tipo: "nova_atividade"; atividade: "call" | "task" }
  /** A edição do negócio, com o foco no campo da sugestão. */
  | { tipo: "editar_negocio"; campo?: CampoDaEdicao };

export interface Sugestao {
  tipo: TipoDeSugestao;
  titulo: string;
  apoio: string;
  acao: { rotulo: string; alvo: AlvoDaSugestao };
}

/**
 * O "O que fazer agora": regras fixas, da mais urgente para a menos, no máximo
 * `MAX_SUGESTOES`. Negócio fechado não tem sugestão.
 */
export function sugestoesDoNegocio(e: {
  aberto: boolean;
  atrasadas: readonly Activity[];
  pendentes: readonly Activity[];
  /** null: nenhum contato registrado. */
  diasSemContato: number | null;
  /** O negócio tem contato vinculado (sem ele, a sugestão é vincular um). */
  temContato: boolean;
  temConversa: boolean;
  /** A previsão de fechamento (data). */
  previsao: string | null;
  hoje: string;
}): Sugestao[] {
  if (!e.aberto) return [];
  const lista: Sugestao[] = [];

  if (e.atrasadas.length > 0) {
    const primeira = e.atrasadas[0];
    const dia = diaDoPrazo(primeira.due_date);
    const quando = dia ? dataCurta(dia, e.hoje) : "";
    lista.push({
      tipo: "tarefa_atrasada",
      titulo: e.atrasadas.length === 1 ? `Tarefa atrasada: ${primeira.title}` : `${e.atrasadas.length} tarefas atrasadas`,
      apoio: e.atrasadas.length === 1
        ? comPonto(`Era para ${quando}`)
        : comPonto(`A mais antiga: ${primeira.title}, de ${quando}`),
      acao: { rotulo: "Ver tarefas", alvo: { tipo: "aba", aba: "atividades" } },
    });
  }

  if (!e.temContato) {
    lista.push({
      tipo: "sem_contato",
      titulo: "Negócio sem contato",
      apoio: "Vincule um contato para conversar e registrar o que acontece.",
      acao: { rotulo: "Vincular contato", alvo: { tipo: "editar_negocio", campo: "contact" } },
    });
  } else if (e.diasSemContato === null || e.diasSemContato > DIAS_SEM_CONTATO) {
    lista.push({
      tipo: "sem_contato",
      titulo: e.diasSemContato === null ? "Nenhum contato registrado" : `Sem contato há ${e.diasSemContato} dias`,
      apoio: e.diasSemContato === null
        ? "Mande a primeira mensagem ou registre uma ligação."
        : "Retome a conversa antes que o negócio esfrie.",
      acao: e.temConversa
        ? { rotulo: "Abrir a conversa", alvo: { tipo: "aba", aba: "conversa" } }
        : { rotulo: "Registrar ligação", alvo: { tipo: "nova_atividade", atividade: "call" } },
    });
  }

  const diaDaPrevisao = e.previsao ? diaDoPrazo(e.previsao) : null;
  if (diaDaPrevisao && diaDaPrevisao < e.hoje) {
    lista.push({
      tipo: "previsao_vencida",
      titulo: "A previsão de fechamento passou",
      apoio: `${comPonto(`Era ${dataCurta(diaDaPrevisao, e.hoje)}`)} Atualize a data ou marque o resultado.`,
      acao: { rotulo: "Mudar a previsão", alvo: { tipo: "editar_negocio", campo: "close_date" } },
    });
  }

  if (e.pendentes.length === 0) {
    lista.push({
      tipo: "sem_proxima_tarefa",
      titulo: "Nenhuma próxima tarefa",
      apoio: "Marque o próximo passo para o negócio não parar.",
      acao: { rotulo: "Criar tarefa", alvo: { tipo: "nova_atividade", atividade: "task" } },
    });
  }

  return lista.slice(0, MAX_SUGESTOES);
}

/** "Hoje", "Ontem", "Há 5 dias"; nenhum contato: "Nunca". */
export function textoDoUltimoContato(dias: number | null): string {
  if (dias === null) return "Nunca";
  if (dias === 0) return "Hoje";
  if (dias === 1) return "Ontem";
  return `Há ${dias} dias`;
}

export type IdDoNumero = "ultimo_contato" | "atrasadas" | "na_etapa" | "chance" | "fechado" | "origem";

export interface Numero {
  id: IdDoNumero;
  rotulo: string;
  valor: string;
  apoio: string | null;
  /** Pede atenção: o valor vai no tom de erro. */
  alerta: boolean;
}

/** A faixa de números, na ordem: último contato, atrasadas, na etapa, chance (ou fechado), origem. */
export function numerosDoNegocio(e: {
  aberto: boolean;
  ultimoContato: string | null;
  diasSemContato: number | null;
  atrasadas: number;
  pendentes: number;
  diasNaEtapa: number | null;
  etapaNome: string | null;
  chance: Chance;
  origem: string | null;
  hoje: string;
}): Numero[] {
  const numeros: Numero[] = [
    {
      id: "ultimo_contato",
      rotulo: "Último contato",
      valor: textoDoUltimoContato(e.diasSemContato),
      apoio: e.ultimoContato ? quandoNaLista(e.ultimoContato, e.hoje) || null : null,
      alerta: e.aberto && (e.diasSemContato === null || e.diasSemContato > DIAS_SEM_CONTATO),
    },
    {
      id: "atrasadas",
      rotulo: "Atrasadas",
      valor: String(e.atrasadas),
      apoio: e.pendentes === 0 ? "Nada pendente" : plural(e.pendentes, "pendente", "pendentes"),
      // Negócio fechado não pede ação: o número fica, sem o tom de alerta.
      alerta: e.aberto && e.atrasadas > 0,
    },
  ];
  if (e.aberto && e.diasNaEtapa !== null) {
    numeros.push({
      id: "na_etapa",
      rotulo: "Na etapa",
      valor: e.diasNaEtapa === 0 ? "Desde hoje" : plural(e.diasNaEtapa, "dia", "dias"),
      apoio: e.etapaNome,
      alerta: false,
    });
  }
  if (e.chance.tipo === "fechado") {
    numeros.push({
      id: "fechado",
      rotulo: "Fechado em",
      valor: e.chance.em ? dataCurta(e.chance.em, e.hoje) || "Sem data" : "Sem data",
      apoio: e.chance.status === "won" ? "Ganho" : "Perdido",
      alerta: false,
    });
  } else {
    numeros.push({
      id: "chance",
      rotulo: "Chance de fechar",
      valor: `${e.chance.valor}%`,
      apoio: e.chance.tipo === "ia" ? "pela IA" : "pela etapa",
      alerta: false,
    });
  }
  numeros.push({ id: "origem", rotulo: "Origem", valor: e.origem ?? "Não informada", apoio: null, alerta: false });
  return numeros;
}

export interface CampoExtra {
  chave: string;
  rotulo: string;
  valor: string;
}

function textoDoValor(valor: Json | undefined): string {
  if (valor === null || valor === undefined) return "";
  if (typeof valor === "string") return valor.trim();
  if (typeof valor === "number") return Number.isFinite(valor) ? valor.toLocaleString("pt-BR") : "";
  if (typeof valor === "boolean") return valor ? "Sim" : "Não";
  if (Array.isArray(valor)) return valor.map(textoDoValor).filter(Boolean).join(", ");
  return "";
}

function rotuloLegivel(rotulo: string, chave: string): string {
  const base = (rotulo.trim() || chave.replace(/_/g, " ")).trim();
  return base.charAt(0).toLocaleUpperCase("pt-BR") + base.slice(1);
}

/**
 * Os campos personalizados do negócio, na ordem das definições, só os preenchidos.
 * Chave sem definição (as da sincronização, como o id externo) fica de fora.
 */
export function camposExtras(
  definicoes: readonly { field_key: string; field_label: string; field_order: number }[],
  valores: Json | null | undefined,
): CampoExtra[] {
  if (!valores || typeof valores !== "object" || Array.isArray(valores)) return [];
  const mapa = valores as { [chave: string]: Json | undefined };
  return [...definicoes]
    .sort((a, b) => a.field_order - b.field_order || a.field_label.localeCompare(b.field_label, "pt-BR"))
    .flatMap((d) => {
      const valor = textoDoValor(mapa[d.field_key]);
      return valor ? [{ chave: d.field_key, rotulo: rotuloLegivel(d.field_label, d.field_key), valor }] : [];
    });
}

export interface EntradasDoResumo {
  deal: Deal;
  /** O contato completo (com a origem); enquanto não chega, vale o recorte do negócio. */
  contato: Pick<Contact, "email" | "phone" | "whatsapp_phone" | "source"> | null;
  etapas: readonly PipelineStage[];
  conversas: readonly Conversation[];
  /** As atividades do negócio, sem as de etapa. */
  atividades: readonly Activity[];
  /** Quando foi a mudança de etapa mais recente (a atividade `stage_change` "Movido para ..."). */
  entradaNaEtapa: string | null;
  ultimoEmail: string | null;
  ultimaLigacao: string | null;
  registroCompleto: boolean;
  hoje: string;
}

export interface ResumoDoNegocio {
  hoje: string;
  aberto: boolean;
  conversas: Conversation[];
  /** As pendentes na ordem de fazer (`proximasTarefas`). */
  pendentes: Activity[];
  atrasadas: Activity[];
  ultimoContato: string | null;
  /** null: nenhum contato registrado. */
  diasSemContato: number | null;
  /** null: sem número (negócio fechado, registro desligado ou sem etapa). */
  diasNaEtapa: number | null;
  chance: Chance;
  /** O nome da origem do contato, pronto para a tela. */
  origem: string | null;
  /** A posição na régua, contando de 1. */
  posicao: { indice: number; total: number } | null;
  pendencias: PendenciasDaEtapa | null;
  sugestoes: Sugestao[];
  numeros: Numero[];
}

export function montarResumo(e: EntradasDoResumo): ResumoDoNegocio {
  const { deal, hoje } = e;
  const aberto = deal.status === "open";
  const pendentes = proximasTarefas(e.atividades, hoje);
  const atrasadas = pendentes.filter((a) => estaAtrasada(a, hoje));
  const ultimo = ultimoContato({
    conversas: e.conversas,
    atividades: e.atividades,
    email: e.ultimoEmail,
    ligacao: e.ultimaLigacao,
  });
  const diasSemContato = ultimo ? diasDesde(ultimo, hoje) : null;
  const etapaAtual = e.etapas.find((s) => s.id === deal.stage_id) ?? null;
  const indice = etapaAtual ? e.etapas.indexOf(etapaAtual) + 1 : 0;
  // Negócio fechado não está parado numa etapa: sem número, na régua e na faixa.
  const naEtapa = aberto
    ? diasNaEtapa({
        entradaNaEtapa: e.entradaNaEtapa,
        criadoEm: deal.created_at,
        temEtapa: !!deal.stage_id,
        registroCompleto: e.registroCompleto,
        hoje,
      })
    : null;
  const chance = chanceDeFechar(deal);
  const origem = e.contato?.source?.trim() ? rotuloDaOrigem(e.contato.source) : null;
  const contatoDaRegra = e.contato
    ? { email: e.contato.email, phone: e.contato.phone, whatsapp_phone: e.contato.whatsapp_phone }
    : deal.contact;

  return {
    hoje,
    aberto,
    conversas: [...e.conversas],
    pendentes,
    atrasadas,
    ultimoContato: ultimo,
    diasSemContato,
    diasNaEtapa: naEtapa,
    chance,
    origem,
    posicao: indice > 0 ? { indice, total: e.etapas.length } : null,
    // Sem etapa, a "próxima" seria a primeira do funil padrão, que pode nem ser o dele.
    pendencias: deal.stage_id ? pendenciasDaProximaEtapa(e.etapas, { ...deal, contact: contatoDaRegra }) : null,
    sugestoes: sugestoesDoNegocio({
      aberto,
      atrasadas,
      pendentes,
      diasSemContato,
      temContato: !!deal.contact_id,
      temConversa: e.conversas.length > 0,
      previsao: deal.close_date,
      hoje,
    }),
    numeros: numerosDoNegocio({
      aberto,
      ultimoContato: ultimo,
      diasSemContato,
      atrasadas: atrasadas.length,
      pendentes: pendentes.length,
      diasNaEtapa: naEtapa,
      etapaNome: etapaAtual?.name ?? deal.stage?.name ?? null,
      chance,
      origem,
      hoje,
    }),
  };
}
