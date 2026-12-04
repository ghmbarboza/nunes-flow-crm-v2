import { describe, it, expect } from "vitest";
import {
  diaDeBrasilia,
  fimDoDia,
  inicioDoDia,
  intervaloPara,
  janelaDoPeriodo,
  montarPainel,
  OUTRAS_ORIGENS,
  resumir,
  SEM_ETAPA,
  SEM_ORIGEM,
  somarDias,
  variacao,
  type LinhaContato,
  type LinhaConversa,
  type LinhaGanho,
  type LinhaNegocio,
  type LinhasDoPainel,
} from "./painel";

// Quarta-feira, 11/11/2026, meio-dia em Brasília.
const AGORA = new Date("2026-11-11T15:00:00Z");

/** Um instante no meio do dia de Brasília (15h UTC = 12h de Brasília). */
const em = (dia: string) => `${dia}T15:00:00Z`;

const vazio = (): LinhasDoPainel => ({ negocios: [], ganhos: [], contatos: [], conversas: [] });

let seq = 0;
const contato = (dia: string, source: string | null = "site"): LinhaContato => ({
  id: `c${seq++}`,
  source,
  created_at: em(dia),
});
const negocio = (dia: string, extra: Partial<LinhaNegocio> = {}): LinhaNegocio => ({
  value: 100,
  probability: 50,
  status: "open",
  owner_id: null,
  contact_id: null,
  created_at: em(dia),
  closed_at: null,
  stage: null,
  ...extra,
});
const ganho = (dia: string, value: number | null): LinhaGanho => ({ value, closed_at: em(dia) });
const conversa = (dia: string, extra: Partial<LinhaConversa> = {}): LinhaConversa => ({
  status: "open",
  channel: "whatsapp",
  contact_id: null,
  created_at: em(dia),
  ...extra,
});

describe("dias de Brasília", () => {
  it("vira o dia às 03:00 UTC, não à meia-noite UTC", () => {
    expect(diaDeBrasilia("2026-11-10T02:30:00Z")).toBe("2026-11-09");
    expect(diaDeBrasilia("2026-11-10T03:00:00Z")).toBe("2026-11-10");
    expect(diaDeBrasilia(new Date("2026-11-10T02:59:59.999Z"))).toBe("2026-11-09");
  });

  it("respeita o horário de verão antigo (-02:00 em 2018)", () => {
    expect(diaDeBrasilia("2018-12-01T02:30:00Z")).toBe("2018-12-01");
  });

  it("lança com data inválida", () => {
    expect(() => diaDeBrasilia("não é data")).toThrow("Data inválida.");
  });

  it("começo e fim do dia em UTC", () => {
    expect(inicioDoDia("2026-11-10")).toBe("2026-11-10T03:00:00.000Z");
    expect(fimDoDia("2026-11-10")).toBe("2026-11-11T02:59:59.999Z");
  });

  it("somarDias atravessa mês e ano, nos dois sentidos", () => {
    expect(somarDias("2026-10-31", 1)).toBe("2026-11-01");
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(somarDias("2026-01-01", -1)).toBe("2025-12-31");
    expect(somarDias("2028-02-28", 1)).toBe("2028-02-29");
    expect(somarDias("2026-11-11", 0)).toBe("2026-11-11");
  });
});

describe("janela do período", () => {
  it("7 dias: hoje conta, e a anterior fica colada", () => {
    expect(janelaDoPeriodo(7, AGORA)).toEqual({
      dias: 7,
      de: "2026-11-05",
      ate: "2026-11-11",
      anteriorDe: "2026-10-29",
      anteriorAte: "2026-11-04",
    });
  });

  it("30 dias", () => {
    expect(janelaDoPeriodo(30, AGORA)).toEqual({
      dias: 30,
      de: "2026-10-13",
      ate: "2026-11-11",
      anteriorDe: "2026-09-13",
      anteriorAte: "2026-10-12",
    });
  });

  it("todo o período: só o `ate`", () => {
    expect(janelaDoPeriodo(null, AGORA)).toEqual({
      dias: null,
      de: null,
      ate: "2026-11-11",
      anteriorDe: null,
      anteriorAte: null,
    });
  });

  it("hoje é o de Brasília, mesmo depois da meia-noite UTC", () => {
    expect(janelaDoPeriodo(1, new Date("2026-11-12T02:30:00Z")).ate).toBe("2026-11-11");
  });

  it("arredonda para baixo e usa no mínimo 1 dia", () => {
    expect(janelaDoPeriodo(7.9, AGORA).de).toBe("2026-11-05");
    expect(janelaDoPeriodo(0, AGORA)).toMatchObject({ dias: 1, de: "2026-11-11", anteriorDe: "2026-11-10", anteriorAte: "2026-11-10" });
  });
});

describe("intervaloPara", () => {
  it("dia até 31, semana até 180, mês acima", () => {
    expect(intervaloPara(1)).toBe("dia");
    expect(intervaloPara(31)).toBe("dia");
    expect(intervaloPara(32)).toBe("semana");
    expect(intervaloPara(180)).toBe("semana");
    expect(intervaloPara(181)).toBe("mes");
  });
});

describe("pontos", () => {
  it("por dia, com zero onde não houve nada", () => {
    const linhas = vazio();
    linhas.contatos = [contato("2026-11-05"), contato("2026-11-07"), contato("2026-11-07")];
    const r = montarPainel(linhas, 7, AGORA);
    expect(r.intervalo).toBe("dia");
    const pontos = r.series.leads.pontos;
    expect(pontos.map((p) => p.valor)).toEqual([1, 0, 2, 0, 0, 0, 0]);
    expect(pontos[0]).toEqual({ inicio: "2026-11-05", fim: "2026-11-05", rotulo: "5 nov", periodo: "qui., 5 de nov.", valor: 1 });
    expect(pontos[6].periodo).toBe("qua., 11 de nov.");
  });

  it("as quatro séries têm os mesmos pontos", () => {
    const linhas = vazio();
    linhas.contatos = [contato("2026-11-05")];
    const r = montarPainel(linhas, 7, AGORA);
    const semValor = (s: typeof r.series.leads) => s.pontos.map(({ valor: _v, ...resto }) => resto);
    expect(semValor(r.series.receita)).toEqual(semValor(r.series.leads));
    expect(semValor(r.series.negocios)).toEqual(semValor(r.series.leads));
    expect(semValor(r.series.conversas)).toEqual(semValor(r.series.leads));
    expect(r.series.receita.pontos.every((p) => p.valor === 0)).toBe(true);
  });

  it("por dia, o ano aparece só no ponto de outro ano", () => {
    const r = montarPainel(vazio(), 7, new Date("2026-01-02T15:00:00Z"));
    expect(r.series.leads.pontos.map((p) => p.periodo)).toEqual([
      "sáb., 27 de dez. de 2025",
      "dom., 28 de dez. de 2025",
      "seg., 29 de dez. de 2025",
      "ter., 30 de dez. de 2025",
      "qua., 31 de dez. de 2025",
      "qui., 1 de jan.",
      "sex., 2 de jan.",
    ]);
    expect(r.series.leads.pontos[0].rotulo).toBe("27 dez");
  });

  it("por semana: segunda a domingo, cortada nas duas pontas", () => {
    const linhas = vazio();
    // 40 dias: de sáb. 3/10 a qua. 11/11.
    linhas.contatos = [contato("2026-10-04"), contato("2026-10-05"), contato("2026-10-11"), contato("2026-11-10")];
    const r = montarPainel(linhas, 40, AGORA);
    expect(r.intervalo).toBe("semana");
    const pontos = r.series.leads.pontos;
    expect(pontos[0]).toMatchObject({ inicio: "2026-10-03", fim: "2026-10-04", rotulo: "3 out", periodo: "3 a 4 de out.", valor: 1 });
    expect(pontos[1]).toMatchObject({ inicio: "2026-10-05", fim: "2026-10-11", rotulo: "5 out", periodo: "5 a 11 de out.", valor: 2 });
    const ultimo = pontos[pontos.length - 1];
    expect(ultimo).toMatchObject({ inicio: "2026-11-09", fim: "2026-11-11", rotulo: "9 nov", periodo: "9 a 11 de nov.", valor: 1 });
    // Sem buraco: cada ponto começa no dia seguinte ao fim do anterior, sempre numa segunda.
    for (let i = 1; i < pontos.length; i += 1) {
      expect(pontos[i].inicio).toBe(somarDias(pontos[i - 1].fim, 1));
      expect(new Date(`${pontos[i].inicio}T12:00:00Z`).getUTCDay()).toBe(1);
    }
    expect(pontos.find((p) => p.inicio === "2026-10-26")?.periodo).toBe("26 de out. a 1 de nov.");
    expect(pontos.reduce((s, p) => s + p.valor, 0)).toBe(4);
  });

  it("por semana: um dia só vira o texto do dia", () => {
    // 60 dias: começa no domingo 13/9.
    const r = montarPainel(vazio(), 60, AGORA);
    expect(r.series.leads.pontos[0]).toMatchObject({ inicio: "2026-09-13", fim: "2026-09-13", rotulo: "13 set", periodo: "dom., 13 de set." });
  });

  it("por semana: o ano aparece na semana de outro ano e na que atravessa o ano", () => {
    // Hoje dom. 4/1/2026, 40 dias: de qua. 26/11/2025.
    const r = montarPainel(vazio(), 40, new Date("2026-01-04T15:00:00Z"));
    const periodos = r.series.leads.pontos.map((p) => p.periodo);
    expect(periodos[0]).toBe("26 a 30 de nov. de 2025");
    expect(periodos[1]).toBe("1 a 7 de dez. de 2025");
    expect(periodos[periodos.length - 1]).toBe("29 de dez. de 2025 a 4 de jan. de 2026");
  });

  it("por mês: cortado nas pontas, inteiro no meio", () => {
    const linhas = vazio();
    linhas.contatos = [contato("2025-11-12"), contato("2025-12-31"), contato("2026-11-11")];
    const r = montarPainel(linhas, 365, AGORA);
    expect(r.intervalo).toBe("mes");
    const pontos = r.series.leads.pontos;
    expect(pontos).toHaveLength(13);
    expect(pontos[0]).toMatchObject({ inicio: "2025-11-12", fim: "2025-11-30", rotulo: "nov/25", periodo: "12 a 30 de nov. de 2025", valor: 1 });
    expect(pontos[1]).toMatchObject({ inicio: "2025-12-01", fim: "2025-12-31", rotulo: "dez/25", periodo: "dezembro de 2025", valor: 1 });
    expect(pontos[12]).toMatchObject({ inicio: "2026-11-01", fim: "2026-11-11", rotulo: "nov/26", periodo: "1 a 11 de nov. de 2026", valor: 1 });
  });

  it("por mês: um dia só, e maio com o nome certo", () => {
    const linhas = vazio();
    linhas.contatos = [contato("2026-04-30")];
    const r = montarPainel(linhas, null, AGORA);
    expect(r.intervalo).toBe("mes");
    expect(r.series.leads.pontos[0]).toMatchObject({ inicio: "2026-04-30", fim: "2026-04-30", rotulo: "abr/26", periodo: "30 de abr. de 2026" });
    expect(r.series.leads.pontos[1]).toMatchObject({ rotulo: "mai/26", periodo: "maio de 2026" });
  });
});

describe("todo o período", () => {
  it("começa no primeiro dia com dado de qualquer lista", () => {
    const linhas = vazio();
    linhas.contatos = [contato("2026-11-01")];
    linhas.conversas = [conversa("2026-10-28")];
    const r = montarPainel(linhas, null, AGORA);
    expect(r.janela.de).toBeNull();
    expect(r.intervalo).toBe("dia");
    expect(r.series.leads.pontos[0].inicio).toBe("2026-10-28");
    expect(r.series.leads.pontos).toHaveLength(15);
    expect(r.series.leads.total).toBe(1);
    expect(r.series.leads.anterior).toBeNull();
    expect(r.series.conversas.total).toBe(1);
  });

  it("o ganho mais antigo também abre o período, e o intervalo segue a distância", () => {
    const linhas = vazio();
    linhas.ganhos = [ganho("2026-08-01", 10)]; // 103 dias até hoje
    const r = montarPainel(linhas, null, AGORA);
    expect(r.intervalo).toBe("semana");
    expect(r.series.receita.pontos[0].inicio).toBe("2026-08-01");
  });

  it("sem dado nenhum: pontos vazios e intervalo dia", () => {
    const linhas = vazio();
    linhas.contatos = [{ id: "x", source: null, created_at: "nada" }, contato("2026-11-20")];
    const r = montarPainel(linhas, null, AGORA);
    expect(r.intervalo).toBe("dia");
    for (const s of Object.values(r.series)) {
      expect(s.pontos).toEqual([]);
      expect(s.total).toBe(0);
    }
  });
});

describe("totais e janela anterior", () => {
  it("cada série soma a janela e a anterior; o resto não conta", () => {
    const linhas = vazio();
    linhas.contatos = [
      contato("2026-11-05"),
      { id: "borda", source: null, created_at: "2026-11-05T02:30:00Z" }, // dia 4 em Brasília: anterior
      contato("2026-10-29"),
      contato("2026-10-28"), // fora das duas
    ];
    linhas.negocios = [negocio("2026-11-11"), negocio("2026-11-06"), negocio("2026-11-01")];
    linhas.conversas = [conversa("2026-11-10"), conversa("2026-10-30"), conversa("2026-10-31")];
    linhas.ganhos = [ganho("2026-11-06", 100), ganho("2026-11-07", null), ganho("2026-11-03", 50)];
    const r = montarPainel(linhas, 7, AGORA);
    expect(r.series.leads).toMatchObject({ total: 1, anterior: 2 });
    expect(r.series.negocios).toMatchObject({ total: 2, anterior: 1 });
    expect(r.series.conversas).toMatchObject({ total: 1, anterior: 2 });
    expect(r.series.receita).toMatchObject({ total: 100, anterior: 50 });
    for (const s of Object.values(r.series)) expect(s.pontos.reduce((t, p) => t + p.valor, 0)).toBe(s.total);
  });

  it("receita conta pela data do ganho", () => {
    const linhas = vazio();
    // Negócio criado em setembro (fora) e ganho dentro: conta. Criado dentro e ganho antes da janela: não conta.
    linhas.negocios = [negocio("2026-11-06", { status: "won", value: 999, closed_at: em("2026-10-01") })];
    linhas.ganhos = [ganho("2026-11-08", 300), ganho("2026-10-01", 999)];
    const r = montarPainel(linhas, 7, AGORA);
    expect(r.series.receita.total).toBe(300);
    expect(r.series.receita.pontos.find((p) => p.inicio === "2026-11-08")?.valor).toBe(300);
    expect(r.deals.won).toBe(1);
    expect(r.deals.wonValue).toBe(300);
  });

  it("linha no futuro e linha com data inválida ficam de fora de tudo", () => {
    const linhas = vazio();
    linhas.contatos = [contato("2026-11-12", "futuro"), { id: "x", source: "ruim", created_at: "ontem" }, contato("2026-11-10")];
    linhas.negocios = [negocio("2026-11-12", { stage: { name: "Futuro", order: 0 } })];
    linhas.ganhos = [ganho("2026-11-12", 500), { value: 70, closed_at: "xx" }];
    linhas.conversas = [conversa("2026-11-12")];
    const r = montarPainel(linhas, 7, AGORA);
    expect(r.series.leads.total).toBe(1);
    expect(r.leads.bySource).toEqual([{ source: "site", count: 1, pct: 100 }]);
    expect(r.series.negocios.total).toBe(0);
    expect(r.deals.byStage).toEqual([]);
    expect(r.series.receita.total).toBe(0);
    expect(r.deals.wonValue).toBe(0);
    expect(r.series.conversas.total).toBe(0);
    expect(r.conversations.total).toBe(0);
  });

  it("o dia de cada linha vira às 03:00 UTC (e às 02:00 UTC no horário de verão de 2018)", () => {
    const linhas = vazio();
    linhas.contatos = [
      { id: "a", source: "site", created_at: "2026-11-10T02:59:59.999Z" },
      { id: "b", source: "site", created_at: "2026-11-10T03:00:00Z" },
      { id: "c", source: "site", created_at: "2026-11-10T03:59:59.999Z" },
    ];
    const valor = (r: ReturnType<typeof montarPainel>, dia: string) =>
      r.series.leads.pontos.find((p) => p.inicio === dia)?.valor;
    const r = montarPainel(linhas, 7, AGORA);
    expect(valor(r, "2026-11-09")).toBe(1);
    expect(valor(r, "2026-11-10")).toBe(2);

    const verao = vazio();
    verao.contatos = [
      { id: "d", source: "site", created_at: "2018-12-01T01:59:59.999Z" },
      { id: "e", source: "site", created_at: "2018-12-01T02:00:00Z" },
    ];
    const r2 = montarPainel(verao, 7, new Date("2018-12-05T15:00:00Z"));
    expect(valor(r2, "2018-11-30")).toBe(1);
    expect(valor(r2, "2018-12-01")).toBe(1);
  });

  it("2.500 contatos numa chamada só", () => {
    const linhas = vazio();
    linhas.contatos = Array.from({ length: 2500 }, (_, i) => contato(somarDias("2026-11-11", -(i % 30))));
    const r = montarPainel(linhas, 30, AGORA);
    expect(r.series.leads.pontos).toHaveLength(30);
    expect(r.series.leads.pontos.reduce((s, p) => s + p.valor, 0)).toBe(2500);
    expect(r.series.leads.total).toBe(2500);
    expect(r.leads.total).toBe(2500);
  });
});

describe("variacao", () => {
  it("segue os exemplos", () => {
    expect(variacao(120, 100)).toEqual({ pct: 20, direcao: "subiu" });
    expect(variacao(95, 100)).toEqual({ pct: 5, direcao: "caiu" });
    expect(variacao(100, 100)).toEqual({ pct: 0, direcao: "igual" });
    expect(variacao(1004, 1000)).toEqual({ pct: 0.4, direcao: "subiu" });
    expect(variacao(5, 0)).toBeNull();
    expect(variacao(5, null)).toBeNull();
  });

  it("1 casa abaixo de 10, inteiro de 10 para cima; arredondado a zero é igual", () => {
    expect(variacao(1123, 1000)).toEqual({ pct: 12, direcao: "subiu" });
    expect(variacao(1094, 1000)).toEqual({ pct: 9.4, direcao: "subiu" });
    expect(variacao(10000, 10004)).toEqual({ pct: 0, direcao: "igual" });
  });
});

describe("resumir", () => {
  it("até 12 valores devolve uma cópia", () => {
    const valores = Array.from({ length: 12 }, (_, i) => i);
    const r = resumir(valores);
    expect(r).toEqual(valores);
    expect(r).not.toBe(valores);
  });

  it("13 valores: 7 grupos contados do fim, o primeiro sozinho, cada um a média", () => {
    const valores = Array.from({ length: 13 }, (_, i) => i + 1); // 1..13
    expect(resumir(valores)).toEqual([1, 2.5, 4.5, 6.5, 8.5, 10.5, 12.5]);
  });

  it("30 valores: 10 grupos de 3", () => {
    const valores = Array.from({ length: 30 }, (_, i) => i);
    const r = resumir(valores);
    expect(r).toHaveLength(10);
    expect(r[0]).toBe(1);
    expect(r[9]).toBe(28);
  });

  it("84 valores: 12 grupos de 7, com média", () => {
    const valores = Array.from({ length: 84 }, () => 7);
    expect(resumir(valores)).toEqual(Array(12).fill(7));
  });

  it("respeita o máximo pedido", () => {
    expect(resumir([1, 2, 3, 4, 5], 2)).toEqual([1.5, 4]); // grupos [1, 2] e [3, 4, 5]
  });
});

describe("negócios por etapa", () => {
  it("na ordem do funil, com %, cor da etapa que deu a ordem e Sem etapa no fim", () => {
    const linhas = vazio();
    linhas.negocios = [
      negocio("2026-11-10", { stage: { name: "Qualificado", color: "#aaa", order: 3 } }),
      negocio("2026-11-10", { stage: null, value: 10 }),
      negocio("2026-11-10", { stage: { name: "Arquivo", color: "#bbb", order: null } }),
      negocio("2026-11-10", { stage: { name: "Novo", color: "#f00", order: 0 }, value: 200 }),
      negocio("2026-11-10", { stage: { name: "Novo", color: "#00f", order: 0 }, value: 300 }),
      negocio("2026-11-10", { stage: { name: "Qualificado", color: "#0f0", order: 1 } }),
      negocio("2026-11-10", { stage: { name: "Proposta", order: 2 } }),
    ];
    const r = montarPainel(linhas, 7, AGORA);
    expect(r.deals.byStage).toEqual([
      { stage: "Novo", color: "#f00", count: 2, value: 500, pct: 28.6 },
      { stage: "Qualificado", color: "#0f0", count: 2, value: 200, pct: 28.6 },
      { stage: "Proposta", color: "#667085", count: 1, value: 100, pct: 14.3 },
      { stage: "Arquivo", color: "#bbb", count: 1, value: 100, pct: 14.3 },
      { stage: SEM_ETAPA, color: "#667085", count: 1, value: 10, pct: 14.3 },
    ]);
  });

  it("Sem etapa fica por último mesmo atrás de etapa sem ordem com nome depois dela", () => {
    const linhas = vazio();
    linhas.negocios = [
      negocio("2026-11-10"),
      negocio("2026-11-10", { stage: { name: "Triagem", color: "#ccc", order: null } }),
      negocio("2026-11-10", { stage: { name: "Novo", color: "#f00", order: 0 } }),
    ];
    const r = montarPainel(linhas, 7, AGORA);
    expect(r.deals.byStage.map((e) => e.stage)).toEqual(["Novo", "Triagem", SEM_ETAPA]);
  });

  it("abertos, perdidos e forecast como antes", () => {
    const linhas = vazio();
    linhas.negocios = [
      negocio("2026-11-10", { value: 1000, probability: 30 }),
      negocio("2026-11-10", { value: null, probability: 50 }),
      negocio("2026-11-10", { status: "lost" }),
      negocio("2026-11-10", { status: "won" }),
      negocio("2026-10-01", { value: 5000, probability: 100 }), // fora da janela
    ];
    const r = montarPainel(linhas, 7, AGORA);
    expect(r.deals).toMatchObject({ open: 2, lost: 1, forecast: 300, won: 0, wonValue: 0 });
  });
});

describe("leads por origem", () => {
  const comOrigens = (quantas: number) => {
    const linhas = vazio();
    // Origem i aparece (quantas - i) vezes: tamanhos diferentes, ordem conhecida.
    for (let i = 0; i < quantas; i += 1) {
      for (let k = 0; k < quantas - i; k += 1) linhas.contatos.push(contato("2026-11-10", `origem ${i}`));
    }
    return linhas;
  };

  it("7 origens: listam as 7 pelo nome", () => {
    const r = montarPainel(comOrigens(7), 7, AGORA);
    expect(r.leads.bySource.map((o) => o.source)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => `origem ${i}`));
    expect(r.leads.bySource.some((o) => o.source === OUTRAS_ORIGENS)).toBe(false);
  });

  it("8 origens: 6 pelo nome e Outras origens no fim", () => {
    const r = montarPainel(comOrigens(8), 7, AGORA); // 36 leads; as duas menores têm 2 e 1
    expect(r.leads.total).toBe(36);
    expect(r.leads.bySource).toHaveLength(7);
    expect(r.leads.bySource[0]).toEqual({ source: "origem 0", count: 8, pct: 22.2 });
    expect(r.leads.bySource[6]).toEqual({ source: OUTRAS_ORIGENS, count: 3, pct: 8.3 });
  });

  it("origem vazia ou nula é Sem origem; empate pelo nome", () => {
    const linhas = vazio();
    linhas.contatos = [contato("2026-11-10", ""), contato("2026-11-10", null), contato("2026-11-10", "b"), contato("2026-11-10", "a")];
    const r = montarPainel(linhas, 7, AGORA);
    expect(r.leads.bySource).toEqual([
      { source: SEM_ORIGEM, count: 2, pct: 50 },
      { source: "a", count: 1, pct: 25 },
      { source: "b", count: 1, pct: 25 },
    ]);
  });
  it("a mesma origem com maiúsculas ou espaços diferentes é uma linha só, com o primeiro texto lido", () => {
    const linhas = vazio();
    linhas.contatos = [
      contato("2026-11-10", " whatsapp "),
      contato("2026-11-10", "WhatsApp"),
      contato("2026-11-10", "whatsapp"),
      contato("2026-11-10", "Site"),
      contato("2026-11-10", "   "),
    ];
    const r = montarPainel(linhas, 7, AGORA);
    expect(r.leads.bySource).toEqual([
      { source: "whatsapp", count: 3, pct: 60 },
      { source: SEM_ORIGEM, count: 1, pct: 20 },
      { source: "Site", count: 1, pct: 20 },
    ]);
  });
});

describe("conversas e conversão por canal", () => {
  it("conta como o hook de antes e acha o melhor canal", () => {
    const linhas = vazio();
    linhas.conversas = [
      ...Array.from({ length: 5 }, (_, i) => conversa("2026-11-10", { channel: "instagram", contact_id: `ig${i}`, status: "ai_active" })),
      conversa("2026-11-10", { channel: null, contact_id: "w1", status: "closed" }),
      conversa("2026-11-10", { channel: "whatsapp", contact_id: "w2", status: "human_takeover" }),
      conversa("2026-11-10", { channel: "email", contact_id: "e1" }),
    ];
    linhas.negocios = [
      negocio("2026-11-10", { contact_id: "ig0" }),
      negocio("2026-11-10", { contact_id: "ig1" }),
      negocio("2026-11-10", { contact_id: "w1" }),
      negocio("2026-11-10", { contact_id: "e1" }),
      negocio("2026-10-01", { contact_id: "w2" }), // fora da janela: não converte
    ];
    const r = montarPainel(linhas, 7, AGORA);
    expect(r.conversations).toEqual({
      total: 8,
      open: 7,
      closed: 1,
      ai: 5,
      human: 1,
      byChannel: [
        { channel: "instagram", count: 5 },
        { channel: "whatsapp", count: 2 },
        { channel: "email", count: 1 },
      ],
    });
    expect(r.conversion.byChannel).toEqual([
      { channel: "email", conversations: 1, deals: 1, rate: 100 },
      { channel: "whatsapp", conversations: 2, deals: 1, rate: 50 },
      { channel: "instagram", conversations: 5, deals: 2, rate: 40 },
    ]);
    expect(r.conversion.bestChannel).toBe("instagram");
  });

  it("sem canal com 5 conversas e negócio, não há melhor canal", () => {
    const linhas = vazio();
    linhas.conversas = Array.from({ length: 4 }, (_, i) => conversa("2026-11-10", { contact_id: `w${i}` }));
    linhas.negocios = [negocio("2026-11-10", { contact_id: "w0" })];
    const r = montarPainel(linhas, 7, AGORA);
    expect(r.conversion.byChannel).toEqual([{ channel: "whatsapp", conversations: 4, deals: 1, rate: 25 }]);
    expect(r.conversion.bestChannel).toBeNull();
  });
});
