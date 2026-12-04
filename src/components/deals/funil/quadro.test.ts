import { describe, expect, it } from "vitest";
import type { Deal } from "@/hooks/useDeals";
import { formatCurrency } from "@/lib/format";
import {
  POR_PAGINA, cartoesDaColuna, conferirFixados, cursorDepois, etapasAfetadas, etapasOndeEsta, filtroDepoisDe, fixar, moverNosTotais,
  mudancaAoVivo, mudouOsTotais, soltar, somarTotais, type ContextoAoVivo, type Fixado,
} from "./quadro";

const negocio = (id: string, campos: Partial<Deal> = {}): Deal =>
  ({
    id, title: `Negócio ${id}`, value: 100, currency: "BRL", status: "open", stage_id: "e1", owner_id: "u1",
    created_at: `2026-11-20T10:00:${id.padStart(2, "0")}.000000+00:00`,
    stage: { id: "e1", name: "Proposta", color: "#123456", order: 1, pipeline_id: "p1" },
    contact: { id: "c1", first_name: "Ana", last_name: null, email: null, phone: null, whatsapp_phone: null },
    company: { id: "x1", name: "Acme" },
    ...campos,
  }) as Deal;

const pagina = (n: number, de = 0) => Array.from({ length: n }, (_, i) => negocio(String(de + i)));
const FECHAMENTO = { id: "e2", name: "Fechamento", color: "#654321", order: 2, pipeline_id: "p1" };

describe("cursorDepois e filtroDepoisDe", () => {
  it("página cheia: o cursor é o último negócio dela; incompleta: acabou", () => {
    const cheia = pagina(POR_PAGINA);
    expect(cursorDepois(cheia)).toEqual({ criadoEm: cheia[POR_PAGINA - 1].created_at, id: cheia[POR_PAGINA - 1].id });
    expect(cursorDepois(pagina(POR_PAGINA - 1))).toBeUndefined();
    expect(cursorDepois([])).toBeUndefined();
  });

  it("o filtro pede o que vem depois na ordem do quadro, com a data entre aspas", () => {
    expect(filtroDepoisDe({ criadoEm: "2026-11-20T10:00:01.5+00:00", id: "abc" })).toBe(
      'created_at.lt."2026-11-20T10:00:01.5+00:00",and(created_at.eq."2026-11-20T10:00:01.5+00:00",id.lt.abc)',
    );
  });
});

describe("fixar, soltar e cartoesDaColuna", () => {
  it("o arrastado vai para o topo da coluna de destino, com a etapa nova embutida", () => {
    const fixados = fixar([], negocio("7"), FECHAMENTO);
    expect(fixados).toHaveLength(1);
    expect(fixados[0].etapaId).toBe("e2");
    expect(fixados[0].deal.stage_id).toBe("e2");
    expect(fixados[0].deal.stage).toEqual(FECHAMENTO);
    const paginas = [[negocio("1", { stage_id: "e2" }), negocio("2", { stage_id: "e2" })]];
    expect(cartoesDaColuna("e2", paginas, fixados).map((d) => d.id)).toEqual(["7", "1", "2"]);
  });

  it("o arrastado não aparece na coluna de onde saiu, nem repetido na de destino", () => {
    const fixados = fixar([], negocio("1"), FECHAMENTO);
    expect(cartoesDaColuna("e1", [[negocio("1"), negocio("2")]], fixados).map((d) => d.id)).toEqual(["2"]);
    expect(cartoesDaColuna("e2", [[negocio("1", { stage_id: "e2" }), negocio("3", { stage_id: "e2" })]], fixados).map((d) => d.id)).toEqual(["1", "3"]);
  });

  it("o mais recente fixado fica em cima; arrastar de novo só muda de coluna", () => {
    let fixados: Fixado[] = fixar([], negocio("1"), FECHAMENTO);
    fixados = fixar(fixados, negocio("2"), FECHAMENTO);
    expect(cartoesDaColuna("e2", [], fixados).map((d) => d.id)).toEqual(["2", "1"]);
    fixados = fixar(fixados, fixados[1].deal, { ...FECHAMENTO, id: "e3" });
    expect(cartoesDaColuna("e2", [], fixados).map((d) => d.id)).toEqual(["2"]);
    expect(cartoesDaColuna("e3", [], fixados).map((d) => d.id)).toEqual(["1"]);
  });

  it("páginas que se repetem (um negócio entrou no meio) não repetem o cartão", () => {
    expect(cartoesDaColuna("e1", [[negocio("1"), negocio("2")], [negocio("2"), negocio("3")]], []).map((d) => d.id)).toEqual(["1", "2", "3"]);
    expect(cartoesDaColuna("e1", undefined, [])).toEqual([]);
  });

  it("soltar tira o fixado (o servidor recusou)", () => {
    const fixados = fixar(fixar([], negocio("1"), FECHAMENTO), negocio("2"), FECHAMENTO);
    expect(soltar(fixados, "1").map((f) => f.deal.id)).toEqual(["2"]);
  });
});

describe("etapasAfetadas e etapasOndeEsta", () => {
  const etapas = ["e1", "e2"];
  it("a etapa de antes e a de depois, só deste funil, sem repetir", () => {
    expect(etapasAfetadas({ tipo: "UPDATE", antes: { stage_id: "e1" }, depois: { stage_id: "e2" } }, etapas)).toEqual(["e1", "e2"]);
    expect(etapasAfetadas({ tipo: "UPDATE", antes: { stage_id: "e1" }, depois: { stage_id: "e1" } }, etapas)).toEqual(["e1"]);
    expect(etapasAfetadas({ tipo: "INSERT", antes: {}, depois: { stage_id: "e2" } }, etapas)).toEqual(["e2"]);
    expect(etapasAfetadas({ tipo: "DELETE", antes: { stage_id: "e1" }, depois: {} }, etapas)).toEqual(["e1"]);
    expect(etapasAfetadas({ tipo: "UPDATE", antes: { stage_id: "x9" }, depois: { stage_id: "x8" } }, etapas)).toEqual([]);
    expect(etapasAfetadas({ tipo: "UPDATE", antes: { stage_id: null }, depois: { stage_id: "e1" } }, etapas)).toEqual(["e1"]);
  });

  it("com RLS a linha de antes chega só com o id: a etapa de antes vem de onde o quadro tem o negócio", () => {
    const mudanca = { tipo: "UPDATE" as const, antes: { id: "1" }, depois: { id: "1", stage_id: "e2" } };
    expect(etapasAfetadas(mudanca, etapas)).toEqual(["e2"]);
    expect(etapasAfetadas(mudanca, etapas, ["e1"])).toEqual(["e2", "e1"]);
    // Uma etapa de outro funil no cache não entra.
    expect(etapasAfetadas(mudanca, etapas, ["x9"])).toEqual(["e2"]);
  });

  it("onde está: a etapa nos totais e as colunas em cache que mostram o cartão", () => {
    const totais = somarTotais([{ id: "1", stage_id: "e1", value: 10 }]);
    expect(etapasOndeEsta("1", totais, [])).toEqual(["e1"]);
    // O cache da coluna pode estar uma mudança atrás: as duas valem.
    expect(etapasOndeEsta("1", totais, [["e1", [[negocio("1")]]], ["e3", [[negocio("2")], [negocio("1")]]]])).toEqual(["e1", "e3"]);
    expect(etapasOndeEsta("9", totais, [["e1", [[negocio("1")]]], ["e2", undefined]])).toEqual([]);
    expect(etapasOndeEsta("1", undefined, [])).toEqual([]);
  });
});

describe("mudancaAoVivo", () => {
  const fixados = fixar([], negocio("1"), FECHAMENTO);
  const equipe: ContextoAoVivo = { responsavel: null, pendentes: new Set() };

  it("sem fixado tocado, a mesma lista", () => {
    expect(mudancaAoVivo(fixados, { tipo: "UPDATE", antes: { id: "9" }, depois: { id: "9", status: "won" } }, equipe)).toBe(fixados);
  });

  it("ganho, perdido, outra etapa ou apagado soltam o fixado", () => {
    expect(mudancaAoVivo(fixados, { tipo: "UPDATE", antes: { id: "1" }, depois: { id: "1", status: "won", stage_id: "e2" } }, equipe)).toEqual([]);
    expect(mudancaAoVivo(fixados, { tipo: "UPDATE", antes: { id: "1" }, depois: { id: "1", status: "lost", stage_id: "e2" } }, equipe)).toEqual([]);
    expect(mudancaAoVivo(fixados, { tipo: "UPDATE", antes: { id: "1" }, depois: { id: "1", status: "open", stage_id: "e1" } }, equipe)).toEqual([]);
    expect(mudancaAoVivo(fixados, { tipo: "DELETE", antes: { id: "1", stage_id: "e2" }, depois: {} }, equipe)).toEqual([]);
  });

  it("a mudança na mesma etapa, em aberto, atualiza o cartão e guarda o embutido", () => {
    const depois = mudancaAoVivo(fixados, {
      tipo: "UPDATE", antes: { id: "1" }, depois: { id: "1", status: "open", stage_id: "e2", title: "Novo título", value: 900 },
    }, equipe);
    expect(depois).toHaveLength(1);
    expect(depois[0].deal.title).toBe("Novo título");
    expect(depois[0].deal.value).toBe(900);
    expect(depois[0].deal.stage).toEqual(FECHAMENTO);
    expect(depois[0].deal.contact?.first_name).toBe("Ana");
  });

  it("enquanto a tela move o negócio, a etapa de um passo anterior não solta o fixado nem muda a etapa dele", () => {
    // Arrastou para e2 e logo para e3: o aviso do primeiro passo (e2) chega com o segundo no ar.
    const noE3 = fixar([], negocio("1"), { ...FECHAMENTO, id: "e3" });
    const movendo: ContextoAoVivo = { responsavel: null, pendentes: new Set(["1"]) };
    const depois = mudancaAoVivo(noE3, { tipo: "UPDATE", antes: { id: "1", stage_id: "e1" }, depois: { id: "1", status: "open", stage_id: "e2", title: "T" } }, movendo);
    expect(depois).toHaveLength(1);
    expect(depois[0].etapaId).toBe("e3");
    expect(depois[0].deal.stage_id).toBe("e3");
    expect(depois[0].deal.title).toBe("T");
    // Ganho por outra pessoa no meio do movimento: sai do quadro mesmo assim.
    expect(mudancaAoVivo(noE3, { tipo: "UPDATE", antes: { id: "1" }, depois: { id: "1", status: "won", stage_id: "e3" } }, movendo)).toEqual([]);
  });

  it("com o filtro de responsável, o negócio passado para outra pessoa sai do quadro", () => {
    const meus: ContextoAoVivo = { responsavel: "u1", pendentes: new Set() };
    expect(mudancaAoVivo(fixados, { tipo: "UPDATE", antes: { id: "1" }, depois: { id: "1", status: "open", stage_id: "e2", owner_id: "u2" } }, meus)).toEqual([]);
    expect(mudancaAoVivo(fixados, { tipo: "UPDATE", antes: { id: "1" }, depois: { id: "1", status: "open", stage_id: "e2", owner_id: "u1" } }, meus)).toHaveLength(1);
    // Sem filtro (a equipe toda), trocar o responsável não tira do quadro.
    expect(mudancaAoVivo(fixados, { tipo: "UPDATE", antes: { id: "1" }, depois: { id: "1", status: "open", stage_id: "e2", owner_id: "u2" } }, equipe)).toHaveLength(1);
  });
});

describe("conferirFixados", () => {
  const PROPOSTA = { id: "e1", name: "Proposta", color: "#123456", order: 1, pipeline_id: "p1" };
  const nada = new Set<string>();

  it("nada muda: a mesma lista (o quadro não desenha de novo)", () => {
    const fixados = fixar([], negocio("7"), FECHAMENTO);
    const totais = somarTotais([{ id: "7", stage_id: "e2", value: 100 }]);
    expect(conferirFixados(fixados, totais, nada)).toBe(fixados);
    expect(conferirFixados(fixados, undefined, nada)).toBe(fixados);
  });

  it("solta o que saiu do quadro (apagado por outra pessoa) e o que está em outra etapa", () => {
    const fixados = fixar(fixar(fixar([], negocio("7"), FECHAMENTO), negocio("8"), FECHAMENTO), negocio("9"), PROPOSTA);
    // O 7 foi apagado; o 8 foi levado de volta para a Proposta por outra pessoa; o 9 continua.
    const totais = somarTotais([
      { id: "8", stage_id: "e1", value: 100 },
      { id: "9", stage_id: "e1", value: 100 },
    ]);
    expect(conferirFixados(fixados, totais, nada).map((f) => f.deal.id)).toEqual(["9"]);
  });

  it("o pendente fica, mesmo fora dos totais (a leitura pode ser de antes do movimento)", () => {
    const fixados = fixar([], negocio("7"), FECHAMENTO);
    const totais = somarTotais([{ id: "7", stage_id: "e1", value: 100 }]);
    expect(conferirFixados(fixados, totais, new Set(["7"]))).toBe(fixados);
    expect(conferirFixados(fixados, somarTotais([]), new Set(["7"]))).toBe(fixados);
  });
});

describe("mudouOsTotais", () => {
  const totais = somarTotais([{ id: "1", stage_id: "e1", value: 100 }]);
  const quadro = { totais, etapaIds: ["e1", "e2"], responsavel: null };
  // Como o banco manda com RLS: a linha de antes só com o id.
  const mudou = (depois: Partial<Deal>, tipo: "INSERT" | "UPDATE" | "DELETE" = "UPDATE", q = quadro) =>
    mudouOsTotais({ tipo, antes: { id: depois.id ?? "1" }, depois: tipo === "DELETE" ? {} : depois }, q);
  const linha = { id: "1", stage_id: "e1", status: "open" as const, value: 100, owner_id: "u1", title: "A" };

  it("título, previsão e o resto não mexem; etapa, valor, ganho ou perdido mexem", () => {
    expect(mudou({ ...linha, title: "B" })).toBe(false);
    expect(mudou({ ...linha, stage_id: "e2" })).toBe(true);
    expect(mudou({ ...linha, value: 101 })).toBe(true);
    expect(mudou({ ...linha, status: "won" })).toBe(true);
    // Para outro funil: sai do quadro.
    expect(mudou({ ...linha, stage_id: "x9" })).toBe(true);
  });

  it("entrar no quadro mexe; o que não estava e continua fora não mexe", () => {
    expect(mudou({ ...linha, id: "2" }, "INSERT")).toBe(true);
    expect(mudou({ ...linha, id: "2", status: "won" }, "INSERT")).toBe(false);
    expect(mudou({ ...linha, id: "2", stage_id: "x9" })).toBe(false);
  });

  it("apagar o que estava no quadro mexe", () => {
    expect(mudou({ id: "1" }, "DELETE")).toBe(true);
    expect(mudou({ id: "9" }, "DELETE")).toBe(false);
  });

  it("com o filtro de responsável: passar para outra pessoa tira do quadro; de outra pessoa não entra", () => {
    const meus = { ...quadro, responsavel: "u1" };
    expect(mudou({ ...linha, owner_id: "u2" }, "UPDATE", meus)).toBe(true);
    expect(mudou({ ...linha, id: "2", owner_id: "u2" }, "INSERT", meus)).toBe(false);
    expect(mudou({ ...linha, id: "2", owner_id: "u1" }, "INSERT", meus)).toBe(true);
    // Sem filtro, trocar o responsável não mexe nos números.
    expect(mudou({ ...linha, owner_id: "u2" })).toBe(false);
  });

  it("sem os totais lidos, conta como mudou", () => {
    expect(mudou({ ...linha, title: "B" }, "UPDATE", { ...quadro, totais: undefined })).toBe(true);
  });
});

describe("somarTotais e moverNosTotais", () => {
  it("quantos e quanto por etapa e no funil, com valor vazio ou em texto", () => {
    const totais = somarTotais([
      { id: "1", stage_id: "e1", value: 100 },
      { id: "2", stage_id: "e1", value: "250.5" },
      { id: "3", stage_id: "e2", value: null },
      { id: "4", stage_id: null, value: 999 },
      { id: "1", stage_id: "e1", value: 100 },
    ]);
    expect(totais.porEtapa.get("e1")).toEqual({ quantos: 2, total: 350.5 });
    expect(totais.porEtapa.get("e2")).toEqual({ quantos: 1, total: 0 });
    expect(totais.quantos).toBe(3);
    expect(totais.total).toBe(350.5);
    expect([...totais.ids]).toEqual(["1", "2", "3"]);
    expect(totais.porId.get("2")).toEqual({ etapaId: "e1", valor: 250.5 });
    expect(totais.porId.get("3")).toEqual({ etapaId: "e2", valor: 0 });
    expect(totais.porId.has("4")).toBe(false);
  });

  it("mover passa 1 e o valor de uma coluna para a outra, sem mexer no total do funil", () => {
    const antes = somarTotais([{ id: "1", stage_id: "e1", value: 100 }, { id: "2", stage_id: "e1", value: 50 }]);
    const depois = moverNosTotais(antes, "e1", "e2", 100);
    expect(depois.porEtapa.get("e1")).toEqual({ quantos: 1, total: 50 });
    expect(depois.porEtapa.get("e2")).toEqual({ quantos: 1, total: 100 });
    expect(depois.quantos).toBe(2);
    expect(depois.total).toBe(150);
    // Sem mudar o original (o cache de antes serve para desfazer).
    expect(antes.porEtapa.get("e1")).toEqual({ quantos: 2, total: 150 });
    expect(moverNosTotais(antes, "e1", "e1", 100)).toBe(antes);
    // Sem o id, onde o negócio está fica como estava; com ele, muda também.
    expect(depois.porId.get("1")?.etapaId).toBe("e1");
    const comId = moverNosTotais(antes, "e1", "e2", 100, "1");
    expect(comId.porId.get("1")).toEqual({ etapaId: "e2", valor: 100 });
    expect(antes.porId.get("1")?.etapaId).toBe("e1");
    // O aviso ao vivo do próprio movimento chega igual ao que os totais já têm.
    expect(mudouOsTotais(
      { tipo: "UPDATE", antes: { id: "1" }, depois: { id: "1", stage_id: "e2", status: "open", value: 100 } },
      { totais: comId, etapaIds: ["e1", "e2"], responsavel: null },
    )).toBe(false);
  });

  it("em centavos: somar e tirar casas decimais não deixa resto nem \"-R$ 0,00\"", () => {
    const totais = somarTotais([{ id: "1", stage_id: "e1", value: 0.1 }, { id: "2", stage_id: "e1", value: 0.2 }]);
    expect(totais.porEtapa.get("e1")?.total).toBe(0.3);
    expect(totais.total).toBe(0.3);
    const um = moverNosTotais(totais, "e1", "e2", 0.3);
    expect(um.porEtapa.get("e1")).toEqual({ quantos: 1, total: 0 });
    expect(Object.is(um.porEtapa.get("e1")?.total, -0)).toBe(false);
    expect(formatCurrency(um.porEtapa.get("e1")!.total)).not.toContain("-");
    // O resto negativo de uma subtração (-0,0000…) arredonda para -0, que sai "-R$ 0,00": vira 0.
    const quase = { ...totais, porEtapa: new Map([["e1", { quantos: 2, total: 0.3 }]]) };
    const tirado = moverNosTotais(quase, "e1", "e2", 0.30000000000000004).porEtapa.get("e1")!;
    expect(Object.is(tirado.total, -0)).toBe(false);
    expect(formatCurrency(tirado.total)).toBe(formatCurrency(0));
    // A coluna que fica vazia fica com 0, mesmo que a soma de antes tivesse resto.
    const resto = { ...totais, porEtapa: new Map([["e1", { quantos: 1, total: 0.30000000000000004 }]]) };
    expect(moverNosTotais(resto, "e1", "e2", 0.3).porEtapa.get("e1")).toEqual({ quantos: 0, total: 0 });
  });
});
