import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// O hook das metas cria o cliente do Supabase ao carregar: no teste ele não existe.
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { APPOINTMENT_STATUS_LABEL } from "@/hooks/useAgenda";
import { ASSIGN_INDIVIDUAL, ASSIGN_TEAM } from "@/hooks/useSalesGoals";
import { METRICAS, TIPOS_PERIODO } from "@/lib/metas";
import * as modulo from "./seuDia";
import {
  DIAS_PARA_PARADO, ITENS_NA_LINHA, META_DO_DIA, PARADOS_NA_LISTA, PERGUNTA_DA_META, ROTULO_DA_ACAO,
  STATUS_DE_REUNIAO_ENCERRADA, TEXTO_DESLIGADO_SEM_USO, TEXTO_JANELA_FECHADA, TEXTO_META_BATIDA, TITULO_DA_LINHA,
  conversaDoNegocio, conversasDoNegocio, corteDoParado, estaParado, linhaPrincipal, montarSeuDia, rotuloDoNumero,
  saudacaoDoDia,
  type ConversaDoDia, type ConversaDoNegocio, type DadosDoDia, type LinhaDoDia, type MetaDoDia, type NegocioDoDia,
  type ReuniaoDoDia, type SeuDia, type TarefaDoDia, type TipoDeLinha,
} from "./seuDia";

const EU = { id: "u-eu", nome: "Ana Paula Souza" };
const OUTRA = "u-outra";
/** 20/11/2026, 10h de Brasília. */
const AGORA = new Date("2026-11-20T13:00:00Z");
/** 20/11/2026, 22h30 de Brasília: em UTC já é dia 21. */
const NOITE = new Date("2026-11-21T01:30:00Z");

// Instantes (não dias) relativos a agora.
const minutosAntes = (min: number, de: Date = AGORA) => new Date(de.getTime() - min * 60_000).toISOString();
const diasAntes = (dias: number, de: Date = AGORA) => minutosAntes(dias * 24 * 60, de);

const dados = (campos: Partial<DadosDoDia> = {}): DadosDoDia => ({
  conversas: [], reunioes: [], tarefas: [], negocios: [], conversasComFollowup: [], negociosComMovimento: [],
  metas: [], iaOntem: 0, esperamOutros: 0, ...campos,
});

/** Conversa com a equipe, minha, com o cliente esperando há 30 min. */
const conversa = (campos: Partial<ConversaDoDia> = {}): ConversaDoDia => ({
  id: "c1",
  status: "human_takeover",
  assigned_to: EU.id,
  is_demo: false,
  unread_count: 1,
  first_response_at: diasAntes(1),
  last_message_at: minutosAntes(30),
  created_at: diasAntes(3),
  channel_contact_name: "Mari do Zap",
  contact_id: "ct1",
  deal_id: null,
  contato: { first_name: "Maria", last_name: "Silva" },
  ...campos,
});

/** Reunião minha, hoje das 14h30 às 15h de Brasília. */
const reuniao = (campos: Partial<ReuniaoDoDia> = {}): ReuniaoDoDia => ({
  id: "r1",
  title: "Demo Acme",
  starts_at: "2026-11-20T17:30:00Z",
  ends_at: "2026-11-20T18:00:00Z",
  status: "scheduled",
  owner_id: EU.id,
  contact_id: "ct2",
  deal_id: null,
  contato: { first_name: "João", last_name: null },
  ...campos,
});

/** Tarefa minha para hoje, gravada ao meio-dia de Brasília (o dataParaISO). */
const tarefa = (campos: Partial<TarefaDoDia> = {}): TarefaDoDia => ({
  id: "t1",
  title: "Ligar para o João",
  type: "task",
  due_date: "2026-11-20T15:00:00.000Z",
  completed_at: null,
  user_id: EU.id,
  is_demo: false,
  deal_id: null,
  contact_id: null,
  ...campos,
});

/** Negócio meu, aberto há 10 dias, numa etapa, com conversa pela Evolution (sem janela de 24 h). */
const negocio = (campos: Partial<NegocioDoDia> = {}): NegocioDoDia => ({
  id: "n1",
  title: "Plano anual Acme",
  value: 12000,
  status: "open",
  created_at: diasAntes(10),
  owner_id: EU.id,
  is_demo: false,
  contact_id: "ct3",
  stage_id: "e1",
  etapa: { name: "Proposta", pipeline_id: "f1" },
  conversa: { id: "c9", channel: "whatsapp", provider: "evolution" },
  contato: { first_name: "Carla", last_name: "Dias" },
  ...campos,
});

/** Meta mensal de receita, minha, de novembro: R$ 42 mil de R$ 50 mil. */
const meta = (campos: Partial<MetaDoDia> = {}): MetaDoDia => ({
  id: "m1",
  name: null,
  goal_type: "revenue",
  assign_type: "individual",
  user_id: EU.id,
  team_id: null,
  target_value: 50000,
  period_kind: "mes",
  period_start: "2026-11-01",
  period_end: "2026-11-30",
  realizado: 42000,
  progresso: { percentual: 84, atingiu: false, semDados: false },
  is_demo: false,
  ...campos,
});
const metaDaEmpresa = (campos: Partial<MetaDoDia> = {}) => meta({ assign_type: "team", user_id: null, ...campos });

const membro = (d: DadosDoDia, agora: Date = AGORA) => montarSeuDia(d, agora, "membro", EU);
const admin = (d: DadosDoDia, agora: Date = AGORA) => montarSeuDia(d, agora, "admin", EU);
const linha = (dia: SeuDia, tipo: TipoDeLinha): LinhaDoDia | undefined => dia.linhas.find((l) => l.tipo === tipo);
const ids = (dia: SeuDia, tipo: TipoDeLinha) => linha(dia, tipo)?.itens.map((i) => i.id) ?? [];
const item = (dia: SeuDia, tipo: TipoDeLinha, id: string) => linha(dia, tipo)?.itens.find((i) => i.id === id);
/** Vários parados, um por valor, com id "v<valor>". */
const paradosPorValor = (...valores: number[]) => valores.map((v) => negocio({ id: `v${v}`, value: v }));

describe("linha 1, esperando você", () => {
  const tres = [
    conversa({ id: "minha" }),
    conversa({ id: "da-outra", assigned_to: OUTRA }),
    conversa({ id: "sem-dono", assigned_to: null }),
  ];

  it("membro: só as conversas com ele", () => {
    expect(ids(membro(dados({ conversas: tres })), "esperando")).toEqual(["minha"]);
  });

  it("administrador: as dele e as sem responsável, não as de outra pessoa", () => {
    expect(ids(admin(dados({ conversas: tres })), "esperando")).toEqual(["minha", "sem-dono"]);
  });

  it("só a conversa com a equipe: a da IA e a encerrada não entram", () => {
    const dia = admin(dados({
      conversas: [
        conversa({ id: "equipe" }),
        conversa({ id: "ia", status: "ai_active" }),
        conversa({ id: "encerrada", status: "closed" }),
      ],
    }));
    expect(ids(dia, "esperando")).toEqual(["equipe"]);
  });

  it("a demonstração fica de fora", () => {
    const dia = admin(dados({ conversas: [conversa({ id: "demo", is_demo: true }), conversa({ id: "real" })] }));
    expect(ids(dia, "esperando")).toEqual(["real"]);
  });

  it("espera pela regra da caixa: com não lidas ou ainda sem resposta nossa", () => {
    const dia = membro(dados({
      conversas: [
        conversa({ id: "nao-lidas", unread_count: 2, first_response_at: diasAntes(1) }),
        conversa({ id: "sem-resposta", unread_count: 0, first_response_at: null }),
        conversa({ id: "respondida", unread_count: 0, first_response_at: diasAntes(1) }),
      ],
    }));
    expect(ids(dia, "esperando")).toEqual(["nao-lidas", "sem-resposta"]);
  });

  it("o tempo conta da última mensagem e, sem ela, da criação", () => {
    const dia = membro(dados({
      conversas: [
        conversa({ id: "agora", last_message_at: minutosAntes(0) }),
        conversa({ id: "minutos", last_message_at: minutosAntes(15) }),
        conversa({ id: "horas", last_message_at: minutosAntes(125) }),
        conversa({ id: "um-dia", last_message_at: diasAntes(1) }),
        conversa({ id: "criada", last_message_at: null, created_at: diasAntes(3), unread_count: 0, first_response_at: null }),
      ],
    }));
    expect(item(dia, "esperando", "agora")?.detalhe).toBe("Esperando há menos de 1 min");
    expect(item(dia, "esperando", "minutos")?.detalhe).toBe("Esperando há 15 min");
    expect(item(dia, "esperando", "horas")?.detalhe).toBe("Esperando há 2 h");
    expect(item(dia, "esperando", "um-dia")?.detalhe).toBe("Esperando há 1 dia");
    expect(item(dia, "esperando", "criada")?.detalhe).toBe("Esperando há 3 dias");
  });

  it("quem espera há mais tempo vem primeiro", () => {
    const dia = membro(dados({
      conversas: [
        conversa({ id: "recente", last_message_at: minutosAntes(5) }),
        conversa({ id: "antiga", last_message_at: minutosAntes(300) }),
        conversa({ id: "meio", last_message_at: minutosAntes(60) }),
      ],
    }));
    expect(ids(dia, "esperando")).toEqual(["antiga", "meio", "recente"]);
  });

  it("o nome: o do contato, senão o do canal, senão Sem nome", () => {
    const dia = membro(dados({
      conversas: [
        conversa({ id: "contato" }),
        conversa({ id: "canal", contato: null, channel_contact_name: " Mari do Zap " }),
        conversa({ id: "nada", contato: null, channel_contact_name: null }),
      ],
    }));
    expect(item(dia, "esperando", "contato")?.titulo).toBe("Maria Silva");
    expect(item(dia, "esperando", "canal")?.titulo).toBe("Mari do Zap");
    expect(item(dia, "esperando", "nada")?.titulo).toBe("Sem nome");
  });

  it("as ações: Sugerir resposta e Responder; na linha, Ver conversas", () => {
    const dia = membro(dados({ conversas: [conversa()] }));
    expect(linha(dia, "esperando")?.titulo).toBe("Esperando você");
    expect(item(dia, "esperando", "c1")?.acoes).toEqual([
      { tipo: "rascunho", rotulo: "Sugerir resposta", conversaId: "c1" },
      { tipo: "navegar", rotulo: "Responder", rota: "/whatsapp?conversa=c1" },
    ]);
    expect(linha(dia, "esperando")?.acoes).toEqual([{ tipo: "navegar", rotulo: "Ver conversas", rota: "/whatsapp" }]);
  });

  it(`no máximo ${ITENS_NA_LINHA} na lista, as que esperam há mais tempo; o total conta todas`, () => {
    expect(ITENS_NA_LINHA).toBe(5);
    // 8 conversas: a de índice i espera há (i + 1) horas.
    const conversas = Array.from({ length: 8 }, (_, i) => conversa({ id: `c${i}`, last_message_at: minutosAntes((i + 1) * 60) }));
    const dia = membro(dados({ conversas }));
    expect(ids(dia, "esperando")).toEqual(["c7", "c6", "c5", "c4", "c3"]);
    expect(linha(dia, "esperando")?.total).toBe(8);
    expect(dia.pendentes).toBe(8);
  });

  it("com até 5, a lista mostra todas e o total é o mesmo", () => {
    const dia = membro(dados({ conversas: [conversa({ id: "a" }), conversa({ id: "b" })] }));
    expect(linha(dia, "esperando")).toMatchObject({ total: 2 });
    expect(ids(dia, "esperando")).toHaveLength(2);
  });
});

describe("linha 2, reuniões de hoje", () => {
  it("só as do dia de Brasília, também às 22h30 (em UTC já é o dia seguinte)", () => {
    const dia = membro(dados({
      reunioes: [
        reuniao({ id: "ontem-a-noite", starts_at: "2026-11-20T02:00:00Z", ends_at: "2026-11-20T02:30:00Z" }), // 19/11, 23h
        reuniao({ id: "de-manha", starts_at: "2026-11-20T12:00:00Z", ends_at: "2026-11-20T13:00:00Z" }), // 20/11, 9h
        reuniao({ id: "a-noite", starts_at: "2026-11-21T02:00:00Z", ends_at: "2026-11-21T02:30:00Z" }), // 20/11, 23h
        reuniao({ id: "amanha", starts_at: "2026-11-21T13:00:00Z", ends_at: "2026-11-21T14:00:00Z" }), // 21/11, 10h
      ],
    }), NOITE);
    expect(dia.dia).toBe("2026-11-20");
    expect(ids(dia, "reunioes")).toEqual(["de-manha", "a-noite"]);
  });

  it("só as que ainda se preparam: a cancelada, a realizada e a de quem não veio ficam de fora", () => {
    const dia = membro(dados({
      reunioes: [
        reuniao({ id: "cancelada", status: "cancelled" }),
        reuniao({ id: "realizada", status: "completed" }),
        reuniao({ id: "nao-veio", status: "no_show" }),
        reuniao({ id: "marcada", status: "scheduled" }),
        reuniao({ id: "confirmada", status: "confirmed" }),
      ],
    }));
    expect(ids(dia, "reunioes")).toEqual(["marcada", "confirmada"]);
  });

  it("os status encerrados são os da Agenda, e sobram só a marcada e a confirmada", () => {
    const todos = Object.keys(APPOINTMENT_STATUS_LABEL);
    for (const status of STATUS_DE_REUNIAO_ENCERRADA) expect(todos).toContain(status);
    expect(todos.filter((s) => !(STATUS_DE_REUNIAO_ENCERRADA as readonly string[]).includes(s)).sort()).toEqual(["confirmed", "scheduled"]);
  });

  it("membro: só as dele; administrador: as dele e as sem dono, não as de outra pessoa (como a linha 1)", () => {
    const reunioes = [reuniao({ id: "minha" }), reuniao({ id: "da-outra", owner_id: OUTRA }), reuniao({ id: "sem-dono", owner_id: null })];
    expect(ids(membro(dados({ reunioes })), "reunioes")).toEqual(["minha"]);
    expect(ids(admin(dados({ reunioes })), "reunioes")).toEqual(["minha", "sem-dono"]);
  });

  it("em ordem de início", () => {
    const dia = membro(dados({
      reunioes: [
        reuniao({ id: "16h", starts_at: "2026-11-20T19:00:00Z", ends_at: "2026-11-20T19:30:00Z" }),
        reuniao({ id: "9h", starts_at: "2026-11-20T12:00:00Z", ends_at: "2026-11-20T12:30:00Z" }),
      ],
    }));
    expect(ids(dia, "reunioes")).toEqual(["9h", "16h"]);
  });

  it("o detalhe: a hora de Brasília e o contato", () => {
    const dia = membro(dados({ reunioes: [reuniao(), reuniao({ id: "sem-contato", contato: null })] }));
    expect(linha(dia, "reunioes")?.titulo).toBe("Reuniões de hoje");
    expect(item(dia, "reunioes", "r1")).toMatchObject({ titulo: "Demo Acme", detalhe: "14:30 às 15:00 · João" });
    expect(item(dia, "reunioes", "sem-contato")?.detalhe).toBe("14:30 às 15:00");
  });

  it("Preparar pergunta pela reunião", () => {
    const dia = membro(dados({ reunioes: [reuniao()] }));
    expect(item(dia, "reunioes", "r1")?.acoes).toEqual([
      { tipo: "perguntar", rotulo: "Preparar", pergunta: "Me ajuda a preparar a reunião Demo Acme de hoje?" },
    ]);
    expect(linha(dia, "reunioes")?.acoes).toEqual([]);
  });

  it("sem título: Reunião, e a pergunta diz a hora", () => {
    const dia = membro(dados({ reunioes: [reuniao({ title: "  " })] }));
    expect(item(dia, "reunioes", "r1")?.titulo).toBe("Reunião");
    expect(item(dia, "reunioes", "r1")?.acoes).toEqual([
      { tipo: "perguntar", rotulo: "Preparar", pergunta: "Me ajuda a preparar a reunião das 14:30 de hoje?" },
    ]);
  });

  it("data ilegível não derruba o dia", () => {
    const dia = membro(dados({ reunioes: [reuniao({ id: "ruim", starts_at: "não é data" }), reuniao()] }));
    expect(ids(dia, "reunioes")).toEqual(["r1"]);
  });
});

describe("linha 3, tarefas", () => {
  it("só as do tipo tarefa: a reunião (meeting) e as outras não entram", () => {
    const dia = membro(dados({
      tarefas: [tarefa({ id: "tarefa" }), tarefa({ id: "reuniao", type: "meeting" }), tarefa({ id: "ligacao", type: "call" })],
    }));
    expect(ids(dia, "tarefas")).toEqual(["tarefa"]);
  });

  it("a concluída não entra", () => {
    const dia = membro(dados({ tarefas: [tarefa({ id: "feita", completed_at: minutosAntes(10) }), tarefa()] }));
    expect(ids(dia, "tarefas")).toEqual(["t1"]);
  });

  it("só as do próprio usuário, também para o administrador", () => {
    const tarefas = [tarefa({ id: "minha" }), tarefa({ id: "da-outra", user_id: OUTRA }), tarefa({ id: "sem-dono", user_id: null })];
    expect(ids(membro(dados({ tarefas })), "tarefas")).toEqual(["minha"]);
    expect(ids(admin(dados({ tarefas })), "tarefas")).toEqual(["minha"]);
  });

  it("a demonstração fica de fora", () => {
    const dia = membro(dados({ tarefas: [tarefa({ id: "demo", is_demo: true }), tarefa()] }));
    expect(ids(dia, "tarefas")).toEqual(["t1"]);
  });

  it("as atrasadas e as de hoje entram; as de amanhã e as sem prazo, não", () => {
    const dia = membro(dados({
      tarefas: [
        tarefa({ id: "atrasada", due_date: "2026-11-18T15:00:00.000Z" }),
        tarefa({ id: "hoje" }),
        tarefa({ id: "amanha", due_date: "2026-11-21T15:00:00.000Z" }),
        tarefa({ id: "sem-prazo", due_date: null }),
      ],
    }));
    expect(ids(dia, "tarefas")).toEqual(["atrasada", "hoje"]);
  });

  it("a tarefa de amanhã gravada à meia-noite UTC não conta como de hoje", () => {
    // 21/11 à meia-noite UTC é 20/11 às 21h em Brasília: lida pelo fuso, viraria de hoje.
    const dia = membro(dados({
      tarefas: [
        tarefa({ id: "amanha-z", due_date: "2026-11-21T00:00:00Z" }),
        tarefa({ id: "amanha-mais-zero", due_date: "2026-11-21T00:00:00+00:00" }),
        tarefa({ id: "hoje-antiga", due_date: "2026-11-20T00:00:00+00:00" }),
      ],
    }));
    expect(ids(dia, "tarefas")).toEqual(["hoje-antiga"]);
    // E a de hoje gravada assim é de hoje, não de ontem.
    expect(item(dia, "tarefas", "hoje-antiga")?.detalhe).toBe("Para hoje");
  });

  it("às 22h30 de Brasília, a de hoje ainda é de hoje e a de amanhã não entra", () => {
    const dia = membro(dados({
      tarefas: [tarefa({ id: "hoje" }), tarefa({ id: "amanha", due_date: "2026-11-21T15:00:00.000Z" })],
    }), NOITE);
    expect(ids(dia, "tarefas")).toEqual(["hoje"]);
    expect(item(dia, "tarefas", "hoje")?.detalhe).toBe("Para hoje");
  });

  it("o detalhe: Para hoje, ou Atrasada com o dia do prazo", () => {
    const dia = membro(dados({ tarefas: [tarefa({ id: "atrasada", due_date: "2026-11-18T15:00:00.000Z" }), tarefa({ id: "hoje" })] }));
    expect(linha(dia, "tarefas")?.titulo).toBe("Tarefas");
    expect(item(dia, "tarefas", "hoje")).toMatchObject({ titulo: "Ligar para o João", detalhe: "Para hoje", acoes: [] });
    expect(item(dia, "tarefas", "atrasada")?.detalhe).toBe("Atrasada, era para 18 de nov.");
  });

  it("a mais atrasada primeiro", () => {
    const dia = membro(dados({
      tarefas: [
        tarefa({ id: "hoje" }),
        tarefa({ id: "ontem", due_date: "2026-11-19T15:00:00.000Z" }),
        tarefa({ id: "semana-passada", due_date: "2026-11-13T15:00:00.000Z" }),
      ],
    }));
    expect(ids(dia, "tarefas")).toEqual(["semana-passada", "ontem", "hoje"]);
  });

  it("na linha, Ver tarefas", () => {
    const dia = membro(dados({ tarefas: [tarefa()] }));
    expect(linha(dia, "tarefas")?.acoes).toEqual([{ tipo: "navegar", rotulo: "Ver tarefas", rota: "/tasks" }]);
  });

  it(`no máximo ${ITENS_NA_LINHA} na lista, as mais atrasadas; o total conta todas, também no número`, () => {
    // 7 tarefas: a de índice i venceu há i dias (a 0 é de hoje).
    const tarefas = Array.from({ length: 7 }, (_, i) => tarefa({ id: `t${i}`, due_date: diasAntes(i, new Date("2026-11-20T15:00:00Z")) }));
    const dia = membro(dados({ tarefas }));
    expect(ids(dia, "tarefas")).toEqual(["t6", "t5", "t4", "t3", "t2"]);
    expect(linha(dia, "tarefas")?.total).toBe(7);
    expect(dia.pendentes).toBe(7);
  });
});

describe("estaParado", () => {
  const nada = new Set<string>();

  it("aberto, criado há 7 dias ou mais, sem movimento e sem follow-up: parado", () => {
    expect(estaParado(negocio(), AGORA, nada, nada)).toBe(true);
    expect(estaParado(negocio({ created_at: diasAntes(7) }), AGORA, nada, nada)).toBe(true);
  });

  it("criado há menos de 7 dias não está parado", () => {
    expect(estaParado(negocio({ created_at: minutosAntes(7 * 24 * 60 - 1) }), AGORA, nada, nada)).toBe(false);
  });

  it("ganho ou perdido não está parado", () => {
    expect(estaParado(negocio({ status: "won" }), AGORA, nada, nada)).toBe(false);
    expect(estaParado(negocio({ status: "lost" }), AGORA, nada, nada)).toBe(false);
  });

  it("o de demonstração não está parado", () => {
    expect(estaParado(negocio({ is_demo: true }), AGORA, nada, nada)).toBe(false);
  });

  it("com movimento nos últimos 7 dias não está parado", () => {
    expect(estaParado(negocio(), AGORA, new Set(["n1"]), nada)).toBe(false);
    expect(estaParado(negocio(), AGORA, new Set(["outro"]), nada)).toBe(true);
  });

  it("com follow-up automático pendente na conversa não está parado", () => {
    expect(estaParado(negocio(), AGORA, nada, new Set(["c9"]))).toBe(false);
    expect(estaParado(negocio(), AGORA, nada, new Set(["outra-conversa"]))).toBe(true);
  });

  it("sem conversa, o follow-up não importa", () => {
    expect(estaParado(negocio({ conversa: null }), AGORA, nada, new Set(["c9"]))).toBe(true);
  });

  it("follow-up pendente em qualquer conversa do negócio (a do contato também) tira dos parados", () => {
    const comOutras = negocio({ todasAsConversas: ["c9", "do-contato"] });
    expect(estaParado(comOutras, AGORA, nada, new Set(["do-contato"]))).toBe(false);
    expect(estaParado(negocio({ conversa: null, todasAsConversas: ["encerrada"] }), AGORA, nada, new Set(["encerrada"]))).toBe(false);
    expect(estaParado(comOutras, AGORA, nada, new Set(["de-outro-negocio"]))).toBe(true);
  });

  it("data de criação ilegível não vira parado", () => {
    expect(estaParado(negocio({ created_at: "não é data" }), AGORA, nada, nada)).toBe(false);
  });

  it("o corte é 7 dias antes de agora", () => {
    expect(DIAS_PARA_PARADO).toBe(7);
    expect(corteDoParado(AGORA)).toBe("2026-11-13T13:00:00.000Z");
  });
});

describe("a conversa do negócio (pelo deal_id ou pelo contato)", () => {
  const conv = (campos: Partial<ConversaDoNegocio>): ConversaDoNegocio => ({
    id: "cv", deal_id: null, contact_id: null, channel: "whatsapp", provider: "evolution", status: "human_takeover",
    last_message_at: diasAntes(10), ...campos,
  });
  const alvo = { id: "n1", contact_id: "ct3" };

  it("as do negócio: as ligadas pelo deal_id e as do contato; as de outro contato não", () => {
    const conversas = [
      conv({ id: "pelo-negocio", deal_id: "n1" }),
      conv({ id: "pelo-contato", contact_id: "ct3" }),
      conv({ id: "contato-com-outro-negocio", contact_id: "ct3", deal_id: "n2" }),
      conv({ id: "de-outro", contact_id: "ct4", deal_id: "n2" }),
    ];
    expect(conversasDoNegocio(alvo, conversas).map((c) => c.id)).toEqual(["pelo-negocio", "pelo-contato", "contato-com-outro-negocio"]);
    // Negócio sem contato: só pelo deal_id (contato nulo não casa com conversa sem contato).
    expect(conversasDoNegocio({ id: "n1", contact_id: null }, [...conversas, conv({ id: "sem-contato" })]).map((c) => c.id))
      .toEqual(["pelo-negocio"]);
  });

  it("a do rascunho: a ligada pelo deal_id, mesmo com uma do contato mais recente", () => {
    const conversas = [conv({ id: "do-contato", contact_id: "ct3", last_message_at: diasAntes(8) }), conv({ id: "do-negocio", deal_id: "n1" })];
    expect(conversaDoNegocio(alvo, conversas)?.id).toBe("do-negocio");
  });

  it("sem a ligada, a não encerrada mais recente do contato", () => {
    const conversas = [
      conv({ id: "antiga", contact_id: "ct3", last_message_at: diasAntes(20) }),
      conv({ id: "recente", contact_id: "ct3", last_message_at: diasAntes(9) }),
      conv({ id: "sem-data", contact_id: "ct3", last_message_at: null }),
      conv({ id: "encerrada", contact_id: "ct3", status: "closed", last_message_at: diasAntes(8) }),
    ];
    expect(conversaDoNegocio(alvo, conversas)?.id).toBe("recente");
  });

  it("a encerrada nunca: nem a ligada pelo deal_id; sem nenhuma aberta, nenhuma", () => {
    const encerradaDoNegocio = conv({ id: "encerrada", deal_id: "n1", status: "closed", last_message_at: diasAntes(8) });
    expect(conversaDoNegocio(alvo, [encerradaDoNegocio, conv({ id: "do-contato", contact_id: "ct3" })])?.id).toBe("do-contato");
    expect(conversaDoNegocio(alvo, [encerradaDoNegocio])).toBeNull();
    expect(conversaDoNegocio(alvo, [])).toBeNull();
  });
});

describe("linha 4, negócios parados", () => {
  it("só os do próprio usuário, também para o administrador", () => {
    const negocios = [negocio({ id: "meu" }), negocio({ id: "da-outra", owner_id: OUTRA }), negocio({ id: "sem-dono", owner_id: null })];
    expect(ids(membro(dados({ negocios })), "parados")).toEqual(["meu"]);
    expect(ids(admin(dados({ negocios })), "parados")).toEqual(["meu"]);
  });

  it("só os parados: fora o recente, o fechado, o de demonstração e o que se moveu", () => {
    const dia = membro(dados({
      negocios: [
        negocio({ id: "parado" }),
        negocio({ id: "recente", created_at: diasAntes(2) }),
        negocio({ id: "ganho", status: "won" }),
        negocio({ id: "demo", is_demo: true }),
        negocio({ id: "mexido" }),
      ],
      negociosComMovimento: ["mexido"],
    }));
    expect(ids(dia, "parados")).toEqual(["parado"]);
  });

  it(`os ${PARADOS_NA_LISTA} de maior valor, do maior para o menor`, () => {
    const dia = membro(dados({ negocios: paradosPorValor(100, 900, 500, 700, 300, 800, 200) }));
    expect(ids(dia, "parados")).toEqual(["v900", "v800", "v700", "v500", "v300"]);
    expect(dia.pendentes).toBe(5);
  });

  it("no empate de valor, o mais antigo primeiro", () => {
    const dia = membro(dados({
      negocios: [negocio({ id: "novo", created_at: diasAntes(8) }), negocio({ id: "velho", created_at: diasAntes(30) })],
    }));
    expect(ids(dia, "parados")).toEqual(["velho", "novo"]);
  });

  it("o de follow-up pendente sai e abre a vaga para o próximo", () => {
    const negocios = paradosPorValor(900, 800, 700, 600, 500, 400);
    negocios[0] = { ...negocios[0], conversa: { id: "com-cadencia", channel: "whatsapp", provider: "evolution" } };
    const dia = membro(dados({ negocios, conversasComFollowup: ["com-cadencia"] }));
    expect(ids(dia, "parados")).toEqual(["v800", "v700", "v600", "v500", "v400"]);
  });

  it("o detalhe: o valor e a etapa", () => {
    const dia = membro(dados({ negocios: [negocio(), negocio({ id: "sem-etapa", stage_id: null, etapa: null })] }));
    expect(linha(dia, "parados")?.titulo).toBe("Negócios parados");
    expect(item(dia, "parados", "n1")?.titulo).toBe("Plano anual Acme");
    expect(item(dia, "parados", "n1")?.detalhe).toMatch(/^R\$\s12\.000,00 · Proposta$/);
    expect(item(dia, "parados", "sem-etapa")?.detalhe).toMatch(/^R\$\s12\.000,00$/);
  });

  it("o valor sai na moeda do negócio, como no NegocioCompleto; sem moeda ou com uma que não existe, em real", () => {
    const dia = membro(dados({
      negocios: [
        negocio({ id: "dolar", currency: "USD" }),
        negocio({ id: "euro", currency: "EUR" }),
        negocio({ id: "real", currency: "BRL" }),
        negocio({ id: "sem-moeda", currency: null }),
        negocio({ id: "moeda-torta", currency: "R$" }),
      ],
    }));
    expect(item(dia, "parados", "dolar")?.detalhe).toMatch(/^US\$\s12\.000,00 · Proposta$/);
    expect(item(dia, "parados", "euro")?.detalhe).toMatch(/^€\s12\.000,00 · Proposta$/);
    for (const id of ["real", "sem-moeda", "moeda-torta"]) expect(item(dia, "parados", id)?.detalhe).toMatch(/^R\$\s12\.000,00 · Proposta$/);
  });

  it("com a janela aberta: Escrever follow-up, Criar tarefa e Mover etapa", () => {
    const dia = membro(dados({ negocios: [negocio()] }));
    expect(item(dia, "parados", "n1")?.acoes).toEqual([
      { tipo: "rascunho", rotulo: "Escrever follow-up", conversaId: "c9" },
      {
        tipo: "criar_tarefa",
        rotulo: "Criar tarefa",
        sugestao: {
          titulo: "Falar com Carla Dias", quando: "2026-11-20", negocioId: "n1", contatoId: "ct3",
          negocioNome: "Plano anual Acme", contatoNome: "Carla Dias",
        },
      },
      { tipo: "mover_etapa", rotulo: "Mover etapa", negocioId: "n1", funilId: "f1", etapaId: "e1" },
    ]);
    expect(linha(dia, "parados")?.acoes).toEqual([]);
  });

  it("sem conversa, sem rascunho", () => {
    const dia = membro(dados({ negocios: [negocio({ conversa: null })] }));
    const acoes = item(dia, "parados", "n1")?.acoes ?? [];
    expect(acoes.map((a) => a.tipo)).toEqual(["criar_tarefa", "mover_etapa"]);
    expect(item(dia, "parados", "n1")?.detalhe).not.toContain(TEXTO_JANELA_FECHADA);
  });

  it.each(["meta_official", "zernio"] as const)(
    "janela fechada (WhatsApp por %s): o texto e o atalho para a conversa, sem rascunho",
    (provider) => {
      const dia = membro(dados({ negocios: [negocio({ conversa: { id: "c9", channel: "whatsapp", provider } })] }));
      const alvo = item(dia, "parados", "n1");
      expect(alvo?.detalhe).toMatch(/^R\$\s12\.000,00 · Proposta\. Passou 24 h\. Responda com um modelo aprovado\.$/);
      expect(alvo?.acoes.map((a) => a.tipo)).toEqual(["navegar", "criar_tarefa", "mover_etapa"]);
      expect(alvo?.acoes[0]).toEqual({ tipo: "navegar", rotulo: "Abrir conversa", rota: "/whatsapp?conversa=c9" });
    },
  );

  it("fora do WhatsApp, o Zernio não usa modelo: tem rascunho", () => {
    const dia = membro(dados({ negocios: [negocio({ conversa: { id: "c9", channel: "instagram", provider: "zernio" } })] }));
    expect(item(dia, "parados", "n1")?.acoes[0]).toEqual({ tipo: "rascunho", rotulo: "Escrever follow-up", conversaId: "c9" });
  });

  it("sem etapa, sem Mover etapa", () => {
    const dia = membro(dados({
      negocios: [
        negocio({ id: "sem-etapa", stage_id: null, etapa: null }),
        negocio({ id: "etapa-sem-funil", stage_id: "e1", etapa: null }),
      ],
    }));
    for (const id of ["sem-etapa", "etapa-sem-funil"]) {
      expect(item(dia, "parados", id)?.acoes.map((a) => a.tipo)).toEqual(["rascunho", "criar_tarefa"]);
    }
  });

  it("sem contato, a tarefa sugerida leva o nome do negócio", () => {
    const dia = membro(dados({
      negocios: [
        negocio({ id: "sem-contato", contato: null, contact_id: null }),
        negocio({ id: "contato-sem-nome", contato: undefined }),
      ],
    }));
    expect(item(dia, "parados", "sem-contato")?.acoes[1]).toEqual({
      tipo: "criar_tarefa",
      rotulo: "Criar tarefa",
      sugestao: {
        titulo: "Falar com Plano anual Acme", quando: "2026-11-20", negocioId: "sem-contato", contatoId: null,
        negocioNome: "Plano anual Acme", contatoNome: null,
      },
    });
    expect(item(dia, "parados", "contato-sem-nome")?.acoes[1]).toMatchObject({
      sugestao: { titulo: "Falar com Plano anual Acme", contatoId: "ct3", contatoNome: null },
    });
  });

  it("a tarefa sugerida leva os nomes do negócio e do contato, aparados", () => {
    const dia = membro(dados({
      negocios: [negocio({ title: "  Plano anual Acme  ", contato: { first_name: " Carla ", last_name: null } })],
    }));
    expect(item(dia, "parados", "n1")?.acoes[1]).toMatchObject({
      sugestao: { titulo: "Falar com Carla", negocioNome: "Plano anual Acme", contatoNome: "Carla" },
    });
  });

  it("às 22h30 de Brasília, a tarefa sugerida é para hoje, o dia de Brasília", () => {
    const dia = membro(dados({ negocios: [negocio()] }), NOITE);
    expect(item(dia, "parados", "n1")?.acoes[1]).toMatchObject({ sugestao: { quando: "2026-11-20" } });
  });
});

describe("linha 5, meta do mês", () => {
  it("os literais são os do hook e das metas", () => {
    expect(META_DO_DIA.individual).toBe(ASSIGN_INDIVIDUAL);
    expect(META_DO_DIA.empresa).toBe(ASSIGN_TEAM);
    expect(METRICAS.find((m) => m.value === META_DO_DIA.tipo)).toMatchObject({ label: "Receita ganha", unidade: "moeda" });
    expect(TIPOS_PERIODO.find((t) => t.value === META_DO_DIA.periodo)?.label).toBe("Mês");
  });

  it("membro: a meta individual dele", () => {
    const metas = [meta({ id: "da-outra", user_id: OUTRA }), metaDaEmpresa({ id: "empresa" }), meta({ id: "minha" })];
    expect(ids(membro(dados({ metas })), "meta")).toEqual(["minha"]);
  });

  it("administrador: a da empresa, sem time; nem a individual dele, nem a de um time", () => {
    const metas = [meta({ id: "individual" }), metaDaEmpresa({ id: "de-um-time", team_id: "time-1" }), metaDaEmpresa({ id: "empresa" })];
    expect(ids(admin(dados({ metas })), "meta")).toEqual(["empresa"]);
  });

  it("só a meta de receita", () => {
    expect(linha(membro(dados({ metas: [meta({ goal_type: "deals" })] })), "meta")).toBeUndefined();
  });

  it("só a meta mensal", () => {
    const trimestral = meta({ period_kind: "trimestre", period_start: "2026-10-01", period_end: "2026-12-31" });
    expect(linha(membro(dados({ metas: [trimestral] })), "meta")).toBeUndefined();
  });

  it("com mais de uma, vale a primeira pelo fim do período", () => {
    const metas = [meta({ id: "fim-30" }), meta({ id: "fim-25", period_end: "2026-11-25" })];
    expect(ids(membro(dados({ metas })), "meta")).toEqual(["fim-25"]);
  });

  it("a que não contém hoje fica de fora", () => {
    const metas = [meta({ id: "outubro", period_start: "2026-10-01", period_end: "2026-10-31" }), meta({ id: "novembro" })];
    expect(ids(membro(dados({ metas })), "meta")).toEqual(["novembro"]);
  });

  it("a demonstração fica de fora", () => {
    expect(linha(membro(dados({ metas: [meta({ is_demo: true })] })), "meta")).toBeUndefined();
  });

  it("sem meta, sem linha", () => {
    expect(linha(membro(dados()), "meta")).toBeUndefined();
  });

  it("diz quanto falta, em reais, e pergunta o que pode fechar", () => {
    const dia = membro(dados({ metas: [meta()] }));
    expect(linha(dia, "meta")?.titulo).toBe("Meta do mês");
    const alvo = item(dia, "meta", "m1");
    expect(alvo?.titulo).toMatch(/^Faltam R\$\s8\.000,00 para bater a meta$/);
    expect(alvo?.detalhe).toMatch(/^R\$\s42\.000,00 de R\$\s50\.000,00$/);
    expect(alvo?.acoes).toEqual([
      { tipo: "perguntar", rotulo: "Ver o que pode fechar", pergunta: "Quais negócios podem fechar este mês para bater a meta?" },
    ]);
    expect(PERGUNTA_DA_META).toBe("Quais negócios podem fechar este mês para bater a meta?");
  });

  it("sem realizado, falta a meta inteira", () => {
    const dia = membro(dados({ metas: [meta({ realizado: null })] }));
    expect(item(dia, "meta", "m1")?.titulo).toMatch(/^Faltam R\$\s50\.000,00 para bater a meta$/);
  });

  it("batida: Meta batida, sem a pergunta", () => {
    const dia = membro(dados({ metas: [meta({ realizado: 52000 })] }));
    expect(TEXTO_META_BATIDA).toBe("Meta batida");
    expect(item(dia, "meta", "m1")).toMatchObject({ titulo: "Meta batida", acoes: [] });
    expect(item(dia, "meta", "m1")?.detalhe).toMatch(/^R\$\s52\.000,00 de R\$\s50\.000,00$/);
  });
});

describe("linha 6, a operação (só administrador)", () => {
  it("o membro não vê", () => {
    expect(linha(membro(dados({ iaOntem: 5, esperamOutros: 4 })), "operacao")).toBeUndefined();
  });

  it("a IA de ontem e a contagem das conversas que esperam outras pessoas", () => {
    const dia = admin(dados({ iaOntem: 12, esperamOutros: 2 }));
    expect(linha(dia, "operacao")?.titulo).toBe("Sua equipe");
    expect(linha(dia, "operacao")?.itens.map((i) => i.titulo)).toEqual([
      "Ontem a IA atendeu 12 conversas",
      "2 conversas esperam outras pessoas da equipe",
    ]);
    expect(linha(dia, "operacao")?.acoes).toEqual([
      { tipo: "perguntar", rotulo: "Ver a equipe", pergunta: "Como está a equipe hoje?" },
    ]);
  });

  it("a conta das outras pessoas vem só do esperamOutros: conversa de outra pessoa na lista não conta", () => {
    // O número do administrador nem lê as conversas dos outros; se uma vier, não vira item nem conta.
    const dia = admin(dados({ conversas: [conversa({ id: "da-outra", assigned_to: OUTRA })], esperamOutros: 0 }));
    expect(linha(dia, "operacao")).toBeUndefined();
    expect(ids(dia, "esperando")).toEqual([]);
    expect(dia.pendentes).toBe(0);
  });

  it("no singular, e com o separador de milhar", () => {
    expect(linha(admin(dados({ iaOntem: 1, esperamOutros: 1 })), "operacao")?.itens.map((i) => i.titulo)).toEqual([
      "Ontem a IA atendeu 1 conversa",
      "1 conversa espera outra pessoa da equipe",
    ]);
    expect(linha(admin(dados({ esperamOutros: 2500 })), "operacao")?.itens.map((i) => i.titulo))
      .toEqual(["2.500 conversas esperam outras pessoas da equipe"]);
  });

  it("zero não aparece; sem os dois, sem linha", () => {
    expect(linha(admin(dados({ conversas: [conversa()] })), "operacao")).toBeUndefined();
    const soEquipe = admin(dados({ esperamOutros: 3 }));
    expect(linha(soEquipe, "operacao")?.itens.map((i) => i.id)).toEqual(["esperam-a-equipe"]);
    const soIa = admin(dados({ iaOntem: 3 }));
    expect(linha(soIa, "operacao")?.itens.map((i) => i.id)).toEqual(["ia-ontem"]);
  });

  it("as conversas dos outros não entram no número", () => {
    expect(admin(dados({ esperamOutros: 7, conversas: [conversa()] })).pendentes).toBe(1);
  });
});

describe("o número do botão", () => {
  it("soma esperando, tarefas e parados listados; reunião, meta e operação não contam", () => {
    const dia = admin(dados({
      conversas: [conversa({ id: "minha" }), conversa({ id: "da-outra", assigned_to: OUTRA })],
      reunioes: [reuniao()],
      tarefas: [tarefa(), tarefa({ id: "t2" })],
      negocios: paradosPorValor(1, 2, 3, 4, 5, 6, 7),
      metas: [metaDaEmpresa()],
      iaOntem: 3,
      esperamOutros: 4,
    }));
    expect(dia.linhas.map((l) => l.tipo)).toEqual(["esperando", "reunioes", "tarefas", "parados", "meta", "operacao"]);
    expect(dia.pendentes).toBe(1 + 2 + 5);
  });

  it("esperando e tarefas contam o total, não só os 5 da lista", () => {
    const dia = membro(dados({
      conversas: Array.from({ length: 7 }, (_, i) => conversa({ id: `c${i}` })),
      tarefas: Array.from({ length: 6 }, (_, i) => tarefa({ id: `t${i}` })),
    }));
    expect(ids(dia, "esperando")).toHaveLength(5);
    expect(ids(dia, "tarefas")).toHaveLength(5);
    expect(dia.pendentes).toBe(7 + 6);
    expect(rotuloDoNumero(dia.pendentes)).toBe("9+");
  });

  it("dia só com reunião: número zero", () => {
    const dia = membro(dados({ reunioes: [reuniao()] }));
    expect(dia.pendentes).toBe(0);
    expect(dia.linhas.map((l) => l.tipo)).toEqual(["reunioes"]);
  });

  it.each<[number, string | null]>([
    [0, null], [-2, null], [Number.NaN, null], [Number.POSITIVE_INFINITY, null],
    [1, "1"], [9, "9"], [9.8, "9"], [10, "9+"], [42, "9+"],
  ])("rotuloDoNumero(%s) é %s", (pendentes, rotulo) => {
    expect(rotuloDoNumero(pendentes)).toBe(rotulo);
  });
});

describe("o dia vazio", () => {
  it("sem nada: sem linhas e número zero, com a saudação", () => {
    expect(membro(dados())).toEqual({ dia: "2026-11-20", saudacao: "Bom dia, Ana. Hoje:", linhas: [], pendentes: 0 });
  });

  it("o que é dos outros, de demonstração ou já feito não enche o dia do membro", () => {
    const dia = membro(dados({
      conversas: [conversa({ assigned_to: OUTRA }), conversa({ id: "demo", is_demo: true })],
      reunioes: [reuniao({ owner_id: OUTRA }), reuniao({ id: "cancelada", status: "cancelled" })],
      tarefas: [tarefa({ completed_at: minutosAntes(5) }), tarefa({ id: "demo", is_demo: true })],
      negocios: [negocio({ owner_id: OUTRA }), negocio({ id: "demo", is_demo: true })],
      metas: [meta({ is_demo: true })],
      iaOntem: 9,
    }));
    expect(dia.linhas).toEqual([]);
    expect(dia.pendentes).toBe(0);
  });
});

describe("a saudação", () => {
  it.each([
    ["2026-11-20T03:00:00Z", "Bom dia"], // 0h de Brasília
    ["2026-11-20T14:59:59Z", "Bom dia"], // 11h59
    ["2026-11-20T15:00:00Z", "Boa tarde"], // 12h
    ["2026-11-20T20:59:59Z", "Boa tarde"], // 17h59
    ["2026-11-20T21:00:00Z", "Boa noite"], // 18h
    ["2026-11-21T02:59:59Z", "Boa noite"], // 23h59
  ])("às %s: %s", (instante, cumprimento) => {
    expect(saudacaoDoDia(new Date(instante), "Ana")).toBe(`${cumprimento}, Ana. Hoje:`);
    expect(montarSeuDia(dados(), new Date(instante), "membro", { id: EU.id, nome: "Ana" }).saudacao).toBe(`${cumprimento}, Ana. Hoje:`);
  });

  it("só o primeiro nome", () => {
    expect(saudacaoDoDia(AGORA, "  Ana Paula Souza ")).toBe("Bom dia, Ana. Hoje:");
  });

  it.each(["", "   ", null, undefined])("sem nome (%j): Bom dia. Hoje:", (nome) => {
    expect(saudacaoDoDia(AGORA, nome)).toBe("Bom dia. Hoje:");
  });
});

describe("com o aparelho em outro fuso, a hora e o dia continuam os de Brasília", () => {
  const fusoDoTeste = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "UTC";
  });
  afterAll(() => {
    process.env.TZ = fusoDoTeste;
  });

  it("o aparelho está mesmo em UTC (sem isto, o resto não prova nada)", () => {
    expect(new Date("2026-11-20T14:59:59Z").getHours()).toBe(14);
  });

  it.each([
    ["2026-11-20T14:59:59Z", "Bom dia"], // 11h59 em Brasília, 14h59 em UTC
    ["2026-11-20T20:59:59Z", "Boa tarde"], // 17h59 em Brasília, 20h59 em UTC
    ["2026-11-21T02:30:00Z", "Boa noite"], // 23h30 em Brasília, 2h30 em UTC
  ])("a saudação às %s: %s", (instante, cumprimento) => {
    expect(saudacaoDoDia(new Date(instante), "Ana")).toBe(`${cumprimento}, Ana. Hoje:`);
  });

  it("a reunião das 23h de Brasília é de hoje, com a hora de Brasília", () => {
    const dia = membro(dados({
      reunioes: [reuniao({ starts_at: "2026-11-21T02:00:00Z", ends_at: "2026-11-21T02:30:00Z" })],
    }), NOITE);
    expect(dia.dia).toBe("2026-11-20");
    expect(item(dia, "reunioes", "r1")?.detalhe).toBe("23:00 às 23:30 · João");
  });
});

describe("linhaPrincipal (o balão)", () => {
  const linhaCom = (tipo: TipoDeLinha, n: number): LinhaDoDia => ({
    tipo,
    titulo: TITULO_DA_LINHA[tipo],
    itens: Array.from({ length: n }, (_, i) => ({ id: `${tipo}-${i}`, titulo: "x", detalhe: null, acoes: [] })),
    acoes: [],
  });
  const diaCom = (...linhas: LinhaDoDia[]): SeuDia => ({ dia: "2026-11-20", saudacao: "Bom dia. Hoje:", linhas, pendentes: 0 });

  it("sem nada, null", () => {
    expect(linhaPrincipal(membro(dados()))).toBeNull();
    expect(linhaPrincipal(diaCom(linhaCom("esperando", 0)))).toBeNull();
  });

  it("esperando vem primeiro, no singular e no plural", () => {
    expect(linhaPrincipal(diaCom(linhaCom("reunioes", 1), linhaCom("tarefas", 1), linhaCom("esperando", 1)))).toBe("1 cliente esperando você.");
    expect(linhaPrincipal(diaCom(linhaCom("esperando", 2)))).toBe("2 clientes esperando você.");
  });

  it("depois as tarefas (as atrasadas contam: para fazer, não para hoje), os parados e as reuniões", () => {
    expect(linhaPrincipal(diaCom(linhaCom("reunioes", 1), linhaCom("parados", 1), linhaCom("tarefas", 3)))).toBe("3 tarefas para fazer.");
    expect(linhaPrincipal(diaCom(linhaCom("tarefas", 1)))).toBe("1 tarefa para fazer.");
    expect(linhaPrincipal(diaCom(linhaCom("reunioes", 2), linhaCom("parados", 2)))).toBe("2 negócios parados.");
    expect(linhaPrincipal(diaCom(linhaCom("parados", 1)))).toBe("1 negócio parado.");
    expect(linhaPrincipal(diaCom(linhaCom("reunioes", 1)))).toBe("1 reunião hoje.");
    expect(linhaPrincipal(diaCom(linhaCom("reunioes", 2)))).toBe("2 reuniões hoje.");
  });

  it("meta e operação nunca", () => {
    expect(linhaPrincipal(diaCom(linhaCom("meta", 1), linhaCom("operacao", 2)))).toBeNull();
    expect(linhaPrincipal(admin(dados({ metas: [metaDaEmpresa()], iaOntem: 4 })))).toBeNull();
  });

  it("com os dados de verdade", () => {
    expect(linhaPrincipal(membro(dados({ reunioes: [reuniao()], negocios: [negocio()] })))).toBe("1 negócio parado.");
  });

  it("conta o total da linha, não só os itens da lista", () => {
    expect(linhaPrincipal(diaCom({ ...linhaCom("esperando", 5), total: 12 }))).toBe("12 clientes esperando você.");
    expect(linhaPrincipal(diaCom({ ...linhaCom("tarefas", 5), total: 1234 }))).toBe("1.234 tarefas para fazer.");
    const dia = membro(dados({
      tarefas: [tarefa({ id: "atrasada", due_date: "2026-11-18T15:00:00.000Z" }), ...Array.from({ length: 6 }, (_, i) => tarefa({ id: `t${i}` }))],
    }));
    expect(linhaPrincipal(dia)).toBe("7 tarefas para fazer.");
  });
});

describe("os textos", () => {
  it("os títulos das linhas e os rótulos das ações", () => {
    expect(TITULO_DA_LINHA).toEqual({
      esperando: "Esperando você",
      reunioes: "Reuniões de hoje",
      tarefas: "Tarefas",
      parados: "Negócios parados",
      meta: "Meta do mês",
      operacao: "Sua equipe",
    });
    expect(ROTULO_DA_ACAO.abrirConversa).toBe("Abrir conversa");
  });

  it("desligada por falta de uso, a assistente fala no feminino e conta aberturas, não dias", () => {
    expect(TEXTO_DESLIGADO_SEM_USO).toBe("Parei de abrir sozinha porque você fechou sem usar 3 vezes seguidas.");
  });

  it("nenhum texto fixo tem travessão", () => {
    const textos = [
      ...(Object.values(modulo) as unknown[]).filter((v): v is string => typeof v === "string"),
      ...Object.values(TITULO_DA_LINHA),
      ...Object.values(ROTULO_DA_ACAO),
    ];
    expect(textos.length).toBeGreaterThan(15);
    for (const texto of textos) expect(texto).not.toMatch(/[—–]/);
  });
});
