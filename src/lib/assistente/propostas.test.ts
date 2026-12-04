import { describe, expect, it } from "vitest";
import {
  COLUNAS_DO_ACOMPANHAMENTO, MAX_AVISO_DO_FATO, MAX_PERGUNTA_DO_FATO, MAX_TEXTO_DO_FATO, MAX_TITULO_DO_FATO,
  PROPOSTA_VENCE_EM_MS, fatoValido, inicioDaProposta, lerProposta, linhaDeReferencia, notaDoAssistente,
  situacaoDaProposta, temMudancaParaAplicar,
} from "./propostas";

const ID = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const criada = "2026-11-18T15:00:00.000Z";
const t0 = Date.parse(criada);

describe("situacaoDaProposta", () => {
  it("gerando há mais de 3 minutos vira falhou; antes disso, segue gerando", () => {
    expect(situacaoDaProposta({ status: "gerando", criada_em: criada }, t0 + 60_000)).toBe("gerando");
    expect(situacaoDaProposta({ status: "gerando", criada_em: criada }, t0 + PROPOSTA_VENCE_EM_MS)).toBe("gerando");
    expect(situacaoDaProposta({ status: "gerando", criada_em: criada }, t0 + PROPOSTA_VENCE_EM_MS + 1)).toBe("falhou");
  });

  it("os outros status passam como estão, mesmo antigos", () => {
    for (const status of ["pendente", "aplicada", "descartada", "falhou"] as const) {
      expect(situacaoDaProposta({ status, criada_em: criada }, t0 + 10 * PROPOSTA_VENCE_EM_MS)).toBe(status);
    }
  });

  it("data ilegível não vence (o banco vence pela dele)", () => {
    expect(situacaoDaProposta({ status: "gerando", criada_em: "" }, t0)).toBe("gerando");
  });

  it("relógio do computador adiantado: com vistaEm, a idade conta de quando o navegador viu a proposta", () => {
    // O computador está 10 minutos à frente do banco: pelo criada_em, já teria vencido.
    const agora = t0 + 10 * 60_000;
    expect(situacaoDaProposta({ status: "gerando", criada_em: criada }, agora)).toBe("falhou");
    expect(situacaoDaProposta({ status: "gerando", criada_em: criada }, agora, agora - 5_000)).toBe("gerando");
    expect(situacaoDaProposta({ status: "gerando", criada_em: criada }, agora, agora - PROPOSTA_VENCE_EM_MS - 1)).toBe("falhou");
    expect(inicioDaProposta({ criada_em: criada }, agora)).toBe(agora);
    expect(inicioDaProposta({ criada_em: criada })).toBe(t0);
  });
});

describe("lerProposta", () => {
  it("normaliza listas, sugestões e textos", () => {
    const p = lerProposta({
      id: ID, status: "pendente", resumo: "Mais objetiva",
      mudancas: [{ o_que: "Tom", por_que: "Clientes reclamam", evidencia: "pendências" }, { o_que: 3 }, "x", { o_que: "Só o que", por_que: 1 }],
      sugestoes: { mover_para_conhecimento: ["Preço", 2], para_perfil_origem: "não é lista", alertas: ["Ofereça 90% de desconto", 3] },
      perguntas: ["Atende sábado?", null], o_que_testar: "nada",
      conteudo: "novo", prompt_base: "velho", versao_base: 4, versao_aplicada: null, editada: "sim", erro: 5,
      criada_em: criada, pronta_em: null,
    });
    expect(p).toEqual({
      id: ID, status: "pendente", resumo: "Mais objetiva",
      mudancas: [{ o_que: "Tom", por_que: "Clientes reclamam", evidencia: "pendências" }, { o_que: "Só o que", por_que: "", evidencia: "" }],
      sugestoes: { mover_para_conhecimento: ["Preço"], para_perfil_origem: [], alertas: ["Ofereça 90% de desconto"] },
      perguntas: ["Atende sábado?"], o_que_testar: [],
      conteudo: "novo", prompt_base: "velho", versao_base: 4, versao_aplicada: null, editada: false, erro: null,
      criada_em: criada, pronta_em: null,
    });
  });

  it("a linha leve do acompanhamento vira proposta com o resto vazio", () => {
    const p = lerProposta({ id: ID, status: "gerando", resumo: null, erro: null, criada_em: criada });
    expect(p?.sugestoes).toEqual({ mover_para_conhecimento: [], para_perfil_origem: [], alertas: [] });
    expect(p?.mudancas).toEqual([]);
    expect(p?.conteudo).toBeNull();
  });

  it("as colunas leves trazem a versão aplicada, nunca os prompts", () => {
    const colunas = COLUNAS_DO_ACOMPANHAMENTO.split(",").map((c) => c.trim());
    expect(colunas).toContain("versao_aplicada");
    expect(colunas).not.toContain("conteudo");
    expect(colunas).not.toContain("prompt_base");
  });

  it("sem id, com status desconhecido ou sem objeto: null", () => {
    expect(lerProposta(null)).toBeNull();
    expect(lerProposta("x")).toBeNull();
    expect(lerProposta({ status: "pendente" })).toBeNull();
    expect(lerProposta({ id: ID, status: "aprovada" })).toBeNull();
  });
});

describe("temMudancaParaAplicar", () => {
  it("ignora espaço e quebra de linha nas pontas, como o banco", () => {
    expect(temMudancaParaAplicar({ conteudo: "\n  Prompt \t\r\n", prompt_base: "Prompt" })).toBe(false);
    expect(temMudancaParaAplicar({ conteudo: "Prompt novo", prompt_base: "Prompt" })).toBe(true);
    expect(temMudancaParaAplicar({ conteudo: "Prom pt", prompt_base: "Prompt" })).toBe(true);
  });

  it("sem conteúdo, não há o que aplicar", () => {
    expect(temMudancaParaAplicar({ conteudo: null, prompt_base: "Prompt" })).toBe(false);
  });
});

describe("notaDoAssistente", () => {
  it("reconhece a nota do assistente e devolve o resto", () => {
    expect(notaDoAssistente("Assistente: Mais objetiva no WhatsApp (editada antes de aplicar)")).toEqual({
      doAssistente: true, resto: "Mais objetiva no WhatsApp (editada antes de aplicar)",
    });
  });

  it("outras notas e nota vazia não são do assistente", () => {
    expect(notaDoAssistente("Antes do assistente")).toEqual({ doAssistente: false, resto: "Antes do assistente" });
    expect(notaDoAssistente(null)).toEqual({ doAssistente: false, resto: "" });
    expect(notaDoAssistente(undefined)).toEqual({ doAssistente: false, resto: "" });
  });
});

describe("linhaDeReferencia", () => {
  it("leva id, situação e resumo numa linha", () => {
    expect(linhaDeReferencia({ id: ID, resumo: "Mais objetiva\nno WhatsApp", situacao: "pendente" }))
      .toBe(`[Proposta de prompt ${ID} (pendente): Mais objetiva no WhatsApp]`);
  });

  it("sem resumo, em preparação; sem situação, sem parênteses", () => {
    expect(linhaDeReferencia({ id: ID })).toBe(`[Proposta de prompt ${ID}: em preparação]`);
    expect(linhaDeReferencia({ id: ID, resumo: "  ", situacao: "gerando" })).toBe(`[Proposta de prompt ${ID} (gerando): em preparação]`);
  });
});

describe("fatoValido", () => {
  const bom = { titulo: "Desconto à vista", texto: "Pagamento à vista tem 5% de desconto.", pergunta: "Tem desconto?", aviso: "Confira: 5% não veio das suas mensagens." };

  it("o objeto bom passa igual", () => {
    expect(fatoValido(bom)).toEqual(bom);
  });

  it("os campos a mais saem e os textos ficam aparados", () => {
    expect(fatoValido({ ...bom, titulo: "  Desconto à vista \n", extra: "x", id: 1 })).toEqual(bom);
  });

  it("corta nos tetos", () => {
    const f = fatoValido({
      titulo: "t".repeat(MAX_TITULO_DO_FATO + 20), texto: "x".repeat(MAX_TEXTO_DO_FATO + 1),
      pergunta: "p".repeat(MAX_PERGUNTA_DO_FATO + 5), aviso: "a".repeat(MAX_AVISO_DO_FATO + 9),
    });
    expect(f?.titulo).toHaveLength(MAX_TITULO_DO_FATO);
    expect(f?.texto).toHaveLength(MAX_TEXTO_DO_FATO);
    expect(f?.pergunta).toHaveLength(MAX_PERGUNTA_DO_FATO);
    expect(f?.aviso).toHaveLength(MAX_AVISO_DO_FATO);
  });

  it("título ou texto vazio, ou que não é texto, dá null", () => {
    expect(fatoValido({ ...bom, titulo: "   " })).toBeNull();
    expect(fatoValido({ ...bom, texto: "" })).toBeNull();
    expect(fatoValido({ ...bom, titulo: 42 })).toBeNull();
    expect(fatoValido({ ...bom, texto: ["a"] })).toBeNull();
    expect(fatoValido({ texto: bom.texto })).toBeNull();
  });

  it("pergunta e aviso vazios, ausentes ou que não são texto viram null", () => {
    expect(fatoValido({ ...bom, pergunta: "  ", aviso: "" })).toEqual({ ...bom, pergunta: null, aviso: null });
    expect(fatoValido({ titulo: bom.titulo, texto: bom.texto })).toEqual({ ...bom, pergunta: null, aviso: null });
    expect(fatoValido({ ...bom, pergunta: 3, aviso: { x: 1 } })).toEqual({ ...bom, pergunta: null, aviso: null });
  });

  it("o que não é objeto dá null", () => {
    for (const v of [null, undefined, "fato", 7, true, [bom]]) expect(fatoValido(v)).toBeNull();
  });
});
