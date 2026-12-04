import { describe, expect, it } from "vitest";
import { MAX_ETAPAS_DO_FUNIL, funilDaPlanilha, funilDoCrm } from "./importacaoFunil";
import type { CrmStage } from "@/hooks/useCrmConnections";

const col = (valores: string[]) => valores.map((v) => ["Negócio", v]);

describe("funilDaPlanilha", () => {
  it("as etapas na ordem em que aparecem pela primeira vez", () => {
    expect(funilDaPlanilha(col(["Proposta", "Prospecção", "Proposta", "Fechamento", "Prospecção"]), 1)).toEqual(["Proposta", "Prospecção", "Fechamento"]);
  });

  it("repetição com acento, caixa e espaços diferentes conta uma vez (fica a primeira grafia, sem espaço duplo)", () => {
    expect(funilDaPlanilha(col(["Negociação", "NEGOCIACAO", "  negociação ", "Em  contato", "em contato"]), 1)).toEqual(["Negociação", "Em contato"]);
  });

  it("pontuação não conta, como no servidor: Pós-venda e Pós venda são a mesma etapa", () => {
    expect(funilDaPlanilha(col(["Pós-venda", "Pós venda", "pos_venda", "Proposta.", "Proposta", "-"]), 1)).toEqual(["Pós-venda", "Proposta."]);
  });

  it("vazios ficam de fora; coluna toda vazia → null", () => {
    expect(funilDaPlanilha(col(["", "  ", "Lead", ""]), 1)).toEqual(["Lead"]);
    expect(funilDaPlanilha(col(["", " "]), 1)).toBeNull();
    expect(funilDaPlanilha([], 1)).toBeNull();
    expect(funilDaPlanilha([["só uma coluna"]], 1)).toBeNull();
  });

  it("12 etapas viram funil; 13 → null", () => {
    const doze = Array.from({ length: MAX_ETAPAS_DO_FUNIL }, (_, i) => `Etapa ${i + 1}`);
    expect(funilDaPlanilha(col(doze), 1)).toEqual(doze);
    expect(funilDaPlanilha(col([...doze, "Etapa 13"]), 1)).toBeNull();
  });
});

const etapa = (name: string, order: number, extra: Partial<CrmStage> = {}): CrmStage => ({ id: name, name, pipeline: "Vendas", order, ...extra });

describe("funilDoCrm", () => {
  it("o primeiro funil, na ordem dele, sem ganho e perda", () => {
    const estrutura = {
      pipelines: [
        {
          id: "p1", name: "Vendas", stages: [
            etapa("Proposta", 2), etapa("Ganho", 4, { won: true }), etapa("Prospecção", 1), etapa("Perdido", 5, { lost: true }), etapa("Fechamento", 3),
          ],
        },
        { id: "p2", name: "Pós-venda", stages: [etapa("Onboarding", 1)] },
      ],
    };
    expect(funilDoCrm(estrutura)).toEqual(["Prospecção", "Proposta", "Fechamento"]);
  });

  it("sem funil, ou só com ganho e perda → null", () => {
    expect(funilDoCrm({ pipelines: [] })).toBeNull();
    expect(funilDoCrm({ pipelines: [{ id: "p", name: "V", stages: [etapa("Ganho", 1, { won: true }), etapa("Perdido", 2, { lost: true })] }] })).toBeNull();
  });

  it("mais de 12 etapas → null", () => {
    const stages = Array.from({ length: 13 }, (_, i) => etapa(`E${i + 1}`, i));
    expect(funilDoCrm({ pipelines: [{ id: "p", name: "V", stages }] })).toBeNull();
    expect(funilDoCrm({ pipelines: [{ id: "p", name: "V", stages: stages.slice(0, 12) }] })).toHaveLength(12);
  });
});
