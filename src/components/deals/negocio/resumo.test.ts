import { describe, expect, it } from "vitest";
import type { Activity } from "@/hooks/useActivities";
import type { Conversation } from "@/hooks/useConversations";
import type { Deal, PipelineStage } from "@/hooks/useDeals";
import {
  MAX_SUGESTOES, camposExtras, chanceDeFechar, diasDesde, diasNaEtapa, ehPendente, listaEmTexto,
  montarResumo, numerosDoNegocio, pendenciasDaProximaEtapa, proximaEtapa, proximasTarefas,
  sugestoesDoNegocio, textoDoUltimoContato, ultimoContato, type EntradasDoResumo,
} from "./resumo";

const HOJE = "2026-11-20";

function atividade(p: Partial<Activity> & { id: string }): Activity {
  return {
    title: p.id, type: "task", body: null, due_date: null, completed_at: null, created_at: "2026-11-01T12:00:00Z",
    deal_id: "d1", contact_id: null, company_id: null, user_id: null, org_id: "o1",
    contact: null, company: null, deal: null,
    ...p,
  } as Activity;
}

function etapa(id: string, order: number, required_fields: unknown = []): PipelineStage {
  return { id, name: `Etapa ${id}`, order, pipeline_id: "p1", color: "#000", win_probability: 10, required_fields } as unknown as PipelineStage;
}

function negocio(p: Partial<Deal> = {}): Deal {
  return {
    id: "d1", title: "Usina", value: 1000, currency: "BRL", status: "open", probability: 40,
    ai_close_probability: null, ai_close_factors: null, close_date: null, closed_at: null,
    owner_id: null, stage_id: "s2", contact_id: "c1", company_id: "e1", created_at: "2026-11-10T15:00:00Z",
    stage: { id: "s2", name: "Etapa s2", color: "#000", order: 1, pipeline_id: "p1" },
    contact: { id: "c1", first_name: "Marina", last_name: null, email: "m@x.com", phone: null, whatsapp_phone: "5511" },
    company: { id: "e1", name: "Padaria" },
    ...p,
  } as unknown as Deal;
}

const conversa = (last_message_at: string | null) => ({ last_message_at }) as Conversation;

describe("diasDesde (dia de Brasília)", () => {
  it("conta dias de calendário, não de 24 horas", () => {
    expect(diasDesde("2026-11-20T12:00:00Z", HOJE)).toBe(0);
    // 02:00 UTC do dia 20 ainda é 23:00 do dia 19 em Brasília.
    expect(diasDesde("2026-11-20T02:00:00Z", HOJE)).toBe(1);
    expect(diasDesde("2026-11-15", HOJE)).toBe(5);
  });

  it("futuro conta zero; data inválida não conta", () => {
    expect(diasDesde("2026-12-01T12:00:00Z", HOJE)).toBe(0);
    expect(diasDesde("ontem", HOJE)).toBeNull();
  });
});

describe("listaEmTexto", () => {
  it("junta com vírgula e o último com \"e\"", () => {
    expect(listaEmTexto(["a"])).toBe("a");
    expect(listaEmTexto(["a", "b"])).toBe("a e b");
    expect(listaEmTexto(["a", "b", "c"])).toBe("a, b e c");
  });
});

describe("pendentes e próximas tarefas", () => {
  it("nota, mudança de etapa e concluída não são pendentes", () => {
    expect(ehPendente({ type: "note", completed_at: null })).toBe(false);
    expect(ehPendente({ type: "stage_change", completed_at: null })).toBe(false);
    expect(ehPendente({ type: "call", completed_at: "2026-11-19T10:00:00Z" })).toBe(false);
    expect(ehPendente({ type: "meeting", completed_at: null })).toBe(true);
  });

  it("atrasadas primeiro (a mais antiga), depois hoje, depois pelo prazo, sem prazo no fim", () => {
    const lista = proximasTarefas([
      atividade({ id: "sem-prazo-nova", created_at: "2026-11-15T00:00:00Z" }),
      atividade({ id: "futura", due_date: "2026-11-25T20:00:00Z" }),
      atividade({ id: "hoje", due_date: "2026-11-20T20:00:00Z" }),
      atividade({ id: "atrasada-recente", due_date: "2026-11-19" }),
      atividade({ id: "atrasada-antiga", due_date: "2026-11-12T20:00:00Z" }),
      atividade({ id: "sem-prazo-velha", created_at: "2026-11-02T00:00:00Z" }),
      atividade({ id: "feita", due_date: "2026-11-10", completed_at: "2026-11-11T00:00:00Z" }),
      atividade({ id: "nota", type: "note" }),
    ], HOJE);
    expect(lista.map((a) => a.id)).toEqual([
      "atrasada-antiga", "atrasada-recente", "hoje", "futura", "sem-prazo-velha", "sem-prazo-nova",
    ]);
  });
});

describe("ultimoContato", () => {
  it("o mais novo entre conversas, atividades de contato, e-mail e ligação", () => {
    expect(ultimoContato({
      conversas: [conversa("2026-11-18T10:00:00Z"), conversa(null)],
      atividades: [
        atividade({ id: "a", type: "call", completed_at: "2026-11-19T10:00:00Z" }),
        // Tarefa concluída não é falar com a pessoa.
        atividade({ id: "b", type: "task", completed_at: "2026-11-20T10:00:00Z" }),
        // Ligação ainda não feita também não.
        atividade({ id: "c", type: "call", completed_at: null }),
      ],
      email: "2026-11-17T10:00:00Z",
      ligacao: "lixo",
    })).toBe("2026-11-19T10:00:00Z");
  });

  it("sem nada, nunca", () => {
    expect(ultimoContato({ conversas: [], atividades: [], email: null, ligacao: null })).toBeNull();
  });
});

describe("diasNaEtapa", () => {
  const base = { criadoEm: "2026-11-10T15:00:00Z", temEtapa: true, registroCompleto: true, hoje: HOJE };

  it("desde a mudança mais recente; sem mudança, desde a criação", () => {
    expect(diasNaEtapa({ ...base, entradaNaEtapa: "2026-11-16T15:00:00Z" })).toBe(4);
    expect(diasNaEtapa({ ...base, entradaNaEtapa: null })).toBe(10);
  });

  it("sem o registro completo ou sem etapa, não há número", () => {
    expect(diasNaEtapa({ ...base, entradaNaEtapa: null, registroCompleto: false })).toBeNull();
    expect(diasNaEtapa({ ...base, entradaNaEtapa: null, temEtapa: false })).toBeNull();
  });
});

describe("chanceDeFechar", () => {
  it("a da IA quando houver, arredondada e entre 0 e 100", () => {
    expect(chanceDeFechar({ status: "open", ai_close_probability: 73.6, probability: 40, closed_at: null })).toEqual({ tipo: "ia", valor: 74 });
    expect(chanceDeFechar({ status: "open", ai_close_probability: 140, probability: 40, closed_at: null })).toEqual({ tipo: "ia", valor: 100 });
  });

  it("sem a da IA, a da etapa", () => {
    expect(chanceDeFechar({ status: "open", ai_close_probability: null, probability: 40, closed_at: null })).toEqual({ tipo: "etapa", valor: 40 });
  });

  it("fechado diz quando e como fechou", () => {
    expect(chanceDeFechar({ status: "won", ai_close_probability: 80, probability: 100, closed_at: "2026-11-12T10:00:00Z" }))
      .toEqual({ tipo: "fechado", status: "won", em: "2026-11-12T10:00:00Z" });
  });
});

describe("pendências da próxima etapa", () => {
  const etapas = [etapa("s1", 0), etapa("s2", 1), etapa("s3", 2, [{ field: "deal.close_date" }, { field: "contact.phone" }])];

  it("a próxima é a seguinte na ordem; sem etapa, a primeira; na última, nenhuma", () => {
    expect(proximaEtapa(etapas, "s2")?.id).toBe("s3");
    expect(proximaEtapa(etapas, null)?.id).toBe("s1");
    expect(proximaEtapa(etapas, "s3")).toBeNull();
  });

  it("monta a frase e diz onde preencher cada campo", () => {
    const p = pendenciasDaProximaEtapa(etapas, { ...negocio(), contact: { email: "m@x.com", phone: null, whatsapp_phone: null } });
    expect(p?.etapa).toEqual({ id: "s3", nome: "Etapa s3" });
    expect(p?.frase).toBe("Para avançar para Etapa s3, faltam a previsão de fechamento e o telefone do contato.");
    expect(p?.faltando.map((f) => f.onde)).toEqual(["negocio", "contato"]);
    // Na edição do negócio, o foco vai direto ao campo; no contato, a janela é outra.
    expect(p?.faltando.map((f) => f.campoDaEdicao)).toEqual(["close_date", null]);
  });

  it("um campo só usa \"falta\"; sem contato vinculado, o caminho é a edição do negócio", () => {
    const p = pendenciasDaProximaEtapa(
      [etapa("s2", 1), etapa("s3", 2, [{ field: "contact.email" }])],
      { ...negocio({ contact_id: null }), contact: null },
    );
    expect(p?.frase).toBe("Para avançar para Etapa s3, falta o e-mail do contato.");
    expect(p?.faltando[0].onde).toBe("negocio");
    expect(p?.faltando[0].campoDaEdicao).toBe("contact");
  });

  it("valor e empresa levam o foco ao campo deles na edição", () => {
    const p = pendenciasDaProximaEtapa(
      [etapa("s2", 1), etapa("s3", 2, [{ field: "deal.value", min: 1 }, { field: "deal.company" }])],
      { ...negocio({ value: 0, company_id: null }), contact: null },
    );
    expect(p?.faltando.map((f) => f.campoDaEdicao)).toEqual(["value", "company"]);
    expect(p?.frase).toBe("Para avançar para Etapa s3, faltam o valor do negócio e a empresa.");
  });

  it("nada a cobrar: negócio fechado, sem regra ou regra cumprida", () => {
    expect(pendenciasDaProximaEtapa(etapas, { ...negocio({ status: "won" }), contact: null })).toBeNull();
    expect(pendenciasDaProximaEtapa([etapa("s2", 1), etapa("s3", 2)], { ...negocio(), contact: null })).toBeNull();
    expect(pendenciasDaProximaEtapa(etapas, {
      ...negocio({ close_date: "2026-12-01" }),
      contact: { email: null, phone: null, whatsapp_phone: "5511" },
    })).toBeNull();
  });
});

describe("O que fazer agora", () => {
  const base = {
    aberto: true, atrasadas: [], pendentes: [atividade({ id: "p" })], diasSemContato: 1,
    temContato: true, temConversa: true, previsao: null, hoje: HOJE,
  };

  it("tudo em dia: nenhuma sugestão", () => {
    expect(sugestoesDoNegocio(base)).toEqual([]);
  });

  it("a ordem é atrasada, contato, previsão, próxima tarefa; no máximo 3", () => {
    const atrasada = atividade({ id: "a", title: "Ligar para confirmar a visita", due_date: "2026-11-18T20:00:00Z" });
    const lista = sugestoesDoNegocio({
      ...base, atrasadas: [atrasada], pendentes: [], diasSemContato: null, previsao: "2026-11-19",
    });
    expect(MAX_SUGESTOES).toBe(3);
    expect(lista.map((s) => s.tipo)).toEqual(["tarefa_atrasada", "sem_contato", "previsao_vencida"]);
    expect(lista[0]).toMatchObject({
      titulo: "Tarefa atrasada: Ligar para confirmar a visita",
      apoio: "Era para 18 de nov.",
      acao: { rotulo: "Ver tarefas", alvo: { tipo: "aba", aba: "atividades" } },
    });
    expect(lista[1].titulo).toBe("Nenhum contato registrado");
    expect(lista[2]).toMatchObject({
      apoio: "Era 19 de nov. Atualize a data ou marque o resultado.",
      acao: { rotulo: "Mudar a previsão", alvo: { tipo: "editar_negocio", campo: "close_date" } },
    });
  });

  it("várias atrasadas: diz quantas e a mais antiga", () => {
    const [s] = sugestoesDoNegocio({
      ...base,
      atrasadas: [
        atividade({ id: "a", title: "Mandar proposta", due_date: "2026-11-12" }),
        atividade({ id: "b", title: "Ligar", due_date: "2026-11-18" }),
      ],
    });
    expect(s.titulo).toBe("2 tarefas atrasadas");
    expect(s.apoio).toBe("A mais antiga: Mandar proposta, de 12 de nov.");
  });

  it("sem contato há mais de 3 dias: abre a conversa, ou registra uma ligação se não houver conversa", () => {
    expect(sugestoesDoNegocio({ ...base, diasSemContato: 3 })).toEqual([]);
    expect(sugestoesDoNegocio({ ...base, diasSemContato: 4 })[0]).toMatchObject({
      titulo: "Sem contato há 4 dias",
      acao: { rotulo: "Abrir a conversa", alvo: { tipo: "aba", aba: "conversa" } },
    });
    expect(sugestoesDoNegocio({ ...base, diasSemContato: 4, temConversa: false })[0].acao)
      .toEqual({ rotulo: "Registrar ligação", alvo: { tipo: "nova_atividade", atividade: "call" } });
  });

  it("negócio sem contato vinculado: a sugestão é vincular um, na edição do negócio", () => {
    expect(sugestoesDoNegocio({ ...base, temContato: false, temConversa: false, diasSemContato: null })[0]).toEqual({
      tipo: "sem_contato",
      titulo: "Negócio sem contato",
      apoio: "Vincule um contato para conversar e registrar o que acontece.",
      acao: { rotulo: "Vincular contato", alvo: { tipo: "editar_negocio", campo: "contact" } },
    });
  });

  it("sem próxima tarefa: criar tarefa; previsão de hoje ainda não venceu", () => {
    expect(sugestoesDoNegocio({ ...base, pendentes: [], previsao: HOJE })).toEqual([
      expect.objectContaining({
        tipo: "sem_proxima_tarefa",
        acao: { rotulo: "Criar tarefa", alvo: { tipo: "nova_atividade", atividade: "task" } },
      }),
    ]);
  });

  it("negócio fechado não tem sugestão", () => {
    expect(sugestoesDoNegocio({ ...base, aberto: false, pendentes: [], diasSemContato: null })).toEqual([]);
  });
});

describe("a faixa de números", () => {
  const base = {
    aberto: true, ultimoContato: "2026-11-15T13:00:00Z", diasSemContato: 5, atrasadas: 1, pendentes: 2,
    diasNaEtapa: 7, etapaNome: "Proposta", chance: { tipo: "etapa" as const, valor: 40 }, origem: "Instagram", hoje: HOJE,
  };

  it("cinco números, com os alertas de contato e de atrasada", () => {
    const n = numerosDoNegocio(base);
    expect(n.map((x) => x.id)).toEqual(["ultimo_contato", "atrasadas", "na_etapa", "chance", "origem"]);
    expect(n[0]).toMatchObject({ valor: "Há 5 dias", apoio: "15 de nov.", alerta: true });
    expect(n[1]).toMatchObject({ valor: "1", apoio: "2 pendentes", alerta: true });
    expect(n[2]).toMatchObject({ valor: "7 dias", apoio: "Proposta", alerta: false });
    expect(n[3]).toMatchObject({ valor: "40%", apoio: "pela etapa" });
    expect(n[4]).toMatchObject({ valor: "Instagram" });
  });

  it("sem número da etapa, a faixa fica com quatro; fechado mostra quando fechou", () => {
    const n = numerosDoNegocio({
      ...base, aberto: false, diasNaEtapa: 7, diasSemContato: null, ultimoContato: null, atrasadas: 0, pendentes: 0,
      chance: { tipo: "fechado", status: "won", em: "2026-11-12T10:00:00Z" }, origem: null,
    });
    expect(n.map((x) => x.id)).toEqual(["ultimo_contato", "atrasadas", "fechado", "origem"]);
    expect(n[0]).toMatchObject({ valor: "Nunca", apoio: null, alerta: false });
    expect(n[1]).toMatchObject({ apoio: "Nada pendente", alerta: false });
    // Fechado com tarefa atrasada: o número fica, sem o tom de alerta.
    expect(numerosDoNegocio({ ...base, aberto: false })[1]).toMatchObject({ valor: "1", alerta: false });
    expect(n[2]).toMatchObject({ rotulo: "Fechado em", valor: "12 de nov.", apoio: "Ganho" });
    expect(n[3].valor).toBe("Não informada");
    expect(numerosDoNegocio({ ...base, diasNaEtapa: null }).map((x) => x.id)).not.toContain("na_etapa");
    expect(numerosDoNegocio({ ...base, diasNaEtapa: 0 })[2].valor).toBe("Desde hoje");
  });

  it("o texto do último contato", () => {
    expect([null, 0, 1, 9].map(textoDoUltimoContato)).toEqual(["Nunca", "Hoje", "Ontem", "Há 9 dias"]);
  });
});

describe("camposExtras", () => {
  const definicoes = [
    { field_key: "telhado", field_label: "tipo de telhado", field_order: 2 },
    { field_key: "consumo", field_label: "Consumo médio", field_order: 1 },
    { field_key: "vazio", field_label: "Vazio", field_order: 3 },
    { field_key: "aprovado", field_label: "", field_order: 4 },
  ];

  it("na ordem das definições, só os preenchidos, com o rótulo em maiúscula", () => {
    expect(camposExtras(definicoes, { telhado: "Cerâmico", consumo: 4800, vazio: "  ", aprovado: true, external_id: "x" })).toEqual([
      { chave: "consumo", rotulo: "Consumo médio", valor: "4.800" },
      { chave: "telhado", rotulo: "Tipo de telhado", valor: "Cerâmico" },
      { chave: "aprovado", rotulo: "Aprovado", valor: "Sim" },
    ]);
  });

  it("sem valores, nada", () => {
    expect(camposExtras(definicoes, null)).toEqual([]);
    expect(camposExtras(definicoes, ["a"])).toEqual([]);
  });
});

describe("montarResumo", () => {
  const entradas = (p: Partial<EntradasDoResumo> = {}): EntradasDoResumo => ({
    deal: negocio(),
    contato: { email: "m@x.com", phone: null, whatsapp_phone: "5511", source: "instagram" },
    etapas: [etapa("s1", 0), etapa("s2", 1), etapa("s3", 2, [{ field: "contact.email" }])],
    conversas: [conversa("2026-11-19T18:00:00Z")],
    atividades: [atividade({ id: "t", due_date: "2026-11-18" })],
    entradaNaEtapa: "2026-11-13T12:00:00Z",
    ultimoEmail: null,
    ultimaLigacao: null,
    registroCompleto: true,
    hoje: HOJE,
    ...p,
  });

  it("junta tudo: posição, atrasadas, contato, dias na etapa, origem e números", () => {
    const r = montarResumo(entradas());
    expect(r.posicao).toEqual({ indice: 2, total: 3 });
    expect(r.atrasadas.map((a) => a.id)).toEqual(["t"]);
    expect(r.diasSemContato).toBe(1);
    expect(r.diasNaEtapa).toBe(7);
    expect(r.origem).toBe("Instagram");
    expect(r.pendencias).toBeNull();
    expect(r.sugestoes.map((s) => s.tipo)).toEqual(["tarefa_atrasada"]);
    expect(r.numeros.find((n) => n.id === "na_etapa")?.apoio).toBe("Etapa s2");
  });

  it("a regra da etapa lê o contato mais novo, não o recorte do negócio", () => {
    const r = montarResumo(entradas({ contato: { email: null, phone: null, whatsapp_phone: null, source: null } }));
    expect(r.pendencias?.frase).toBe("Para avançar para Etapa s3, falta o e-mail do contato.");
    expect(r.origem).toBeNull();
  });

  it("negócio fechado não tem dias na etapa (nem na régua) nem sugestões", () => {
    const r = montarResumo(entradas({ deal: negocio({ status: "won", closed_at: "2026-11-18T12:00:00Z" }) }));
    expect(r.diasNaEtapa).toBeNull();
    expect(r.sugestoes).toEqual([]);
    expect(r.numeros.find((n) => n.id === "fechado")?.apoio).toBe("Ganho");
  });

  it("sem contato vinculado, a sugestão de contato é vincular um", () => {
    const r = montarResumo(entradas({ deal: negocio({ contact_id: null, contact: null }), contato: null, conversas: [] }));
    expect(r.sugestoes[1]).toMatchObject({ titulo: "Negócio sem contato" });
  });

  it("negócio sem etapa do funil: sem posição e sem dias na etapa", () => {
    const r = montarResumo(entradas({ deal: negocio({ stage_id: null, stage: null }) }));
    expect(r.posicao).toBeNull();
    expect(r.diasNaEtapa).toBeNull();
  });

  it("negócio sem etapa: nenhuma pendência (a primeira etapa do funil padrão pode nem ser do funil dele)", () => {
    const etapas = [etapa("s1", 0, [{ field: "deal.close_date" }]), etapa("s2", 1)];
    const r = montarResumo(entradas({ deal: negocio({ stage_id: null, stage: null }), etapas }));
    expect(r.pendencias).toBeNull();
    // Com etapa, a mesma regra da próxima etapa vale.
    const comEtapa = montarResumo(entradas({ deal: negocio({ stage_id: "s0" }), etapas: [etapa("s0", 0), ...etapas] }));
    expect(comEtapa.pendencias?.frase).toBe("Para avançar para Etapa s1, falta a previsão de fechamento.");
  });
});
