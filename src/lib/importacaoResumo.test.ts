import { describe, expect, it } from "vitest";
import {
  contagemEmTexto,
  entraramDoResumo,
  errosDoResumo,
  linhaDoPreparo,
  numeroBr,
  resumoDoUltimoLote,
  situacaoDaImportacao,
  temDadosImportados,
  textoDaBarra,
  textoDoAviso,
} from "./importacaoResumo";
import type { ImportRow } from "@/hooks/useImportacao";
import type { EstadoDaImportacao, ResumoDaImportacao } from "./importacaoTipos";

const planilha = (porTipo: Partial<ResumoDaImportacao["porTipo"][number]>[]): ResumoDaImportacao => ({
  origem: { tipo: "planilha", arquivo: "clientes.csv" },
  porTipo: porTipo.map((t, i) => ({ kind: "contacts", importId: `i${i}`, total: 0, criados: 0, atualizados: 0, erros: 0, ...t })),
  errosPorLinha: [],
});
const doCrm = (porTipo: Partial<ResumoDaImportacao["porTipo"][number]>[]): ResumoDaImportacao => ({
  ...planilha(porTipo),
  origem: { tipo: "crm", provedor: "pipedrive", nome: "Pipedrive" },
});

const CRM_TRES = doCrm([
  { kind: "companies", criados: 30, atualizados: 10, erros: 1 },
  { kind: "contacts", criados: 1000, atualizados: 180 },
  { kind: "deals", criados: 230, erros: 2 },
]);

describe("contas e números", () => {
  it("numeroBr usa ponto no milhar", () => {
    expect(numeroBr(0)).toBe("0");
    expect(numeroBr(999)).toBe("999");
    expect(numeroBr(1180)).toBe("1.180");
    expect(numeroBr(1234567)).toBe("1.234.567");
  });

  it("entraram = criados + atualizados por tipo; erros somam", () => {
    expect(entraramDoResumo(CRM_TRES)).toEqual({ contatos: 1180, empresas: 40, negocios: 230, atividades: 0 });
    expect(errosDoResumo(CRM_TRES)).toBe(3);
  });

  it("contagemEmTexto: só os tipos com algo, singular com 1, milhar com ponto", () => {
    expect(contagemEmTexto({ contatos: 1180, empresas: 40, negocios: 230, atividades: 0 })).toBe("1.180 contatos, 40 empresas e 230 negócios");
    expect(contagemEmTexto({ contatos: 1, empresas: 1, negocios: 1, atividades: 1 })).toBe("1 contato, 1 empresa, 1 negócio e 1 atividade");
    expect(contagemEmTexto({ contatos: 0, empresas: 0, negocios: 2, atividades: 0 })).toBe("2 negócios");
    expect(contagemEmTexto({ contatos: 5, empresas: 0, negocios: 0, atividades: 3 })).toBe("5 contatos e 3 atividades");
    expect(contagemEmTexto({ contatos: 0, empresas: 0, negocios: 0, atividades: 0 })).toBe("");
  });
});

describe("textoDaBarra", () => {
  const rodando = (feitas: number, total: number | null): EstadoDaImportacao => ({
    fase: "rodando", origem: { tipo: "planilha", arquivo: "a.csv" }, feitas, total, importIds: [],
  });

  it("com total conhecido, sem total, terminou, parou e parada", () => {
    expect(textoDaBarra(rodando(340, 1200))).toBe("Importando 340 de 1.200");
    expect(textoDaBarra(rodando(340, null))).toBe("Importando: 340 registros");
    expect(textoDaBarra(rodando(1, null))).toBe("Importando: 1 registro");
    expect(textoDaBarra({ fase: "concluida", resumo: CRM_TRES })).toBe("Seus dados chegaram");
    expect(textoDaBarra({ fase: "falhou", resumo: CRM_TRES, mensagem: "x" })).toBe("A importação parou");
    expect(textoDaBarra({ fase: "parada" })).toBeNull();
  });

  it("o total estimado do CRM passou: conta sem o total", () => {
    expect(textoDaBarra(rodando(1300, 1200))).toBe("Importando: 1.300 registros");
  });
});

describe("textoDoAviso", () => {
  it("concluída, com e sem erro (planilha: linhas; CRM: registros)", () => {
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ criados: 1180 }]) })).toBe("Seus dados terminaram de chegar: 1.180 contatos.");
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ criados: 10, erros: 3 }]) })).toBe(
      "Seus dados terminaram de chegar: 10 contatos. 3 linhas com erro: veja em Configurações › Importação › Histórico.",
    );
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ criados: 1, erros: 1 }]) })).toBe(
      "Seus dados terminaram de chegar: 1 contato. 1 linha com erro: veja em Configurações › Importação › Histórico.",
    );
    expect(textoDoAviso({ fase: "concluida", resumo: CRM_TRES })).toBe(
      "Seus dados terminaram de chegar: 1.180 contatos, 40 empresas e 230 negócios. 3 registros com erro: veja em Configurações › Importação › Histórico.",
    );
  });

  it("falhou: a mensagem no meio, sem ponto duplo", () => {
    expect(textoDoAviso({ fase: "falhou", resumo: CRM_TRES, mensagem: "O token expirou." })).toBe(
      "A importação parou no meio: O token expirou. Veja o que entrou em Configurações › Importação › Histórico.",
    );
    expect(textoDoAviso({ fase: "falhou", resumo: CRM_TRES, mensagem: "sem rede" })).toBe(
      "A importação parou no meio: sem rede. Veja o que entrou em Configurações › Importação › Histórico.",
    );
  });

  it("concluída sem nada entrar", () => {
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ erros: 4 }]) })).toBe(
      "Nada entrou: 4 linhas com erro. Veja o motivo em Configurações › Importação › Histórico.",
    );
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{}]) })).toBe("Nada entrou: não havia registros para trazer.");
  });

  it("linhas que já estavam aqui (reimportar só completa o vazio)", () => {
    // Com algo novo: depois da frase de hoje e antes da dos erros.
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ kind: "deals", criados: 2, pulados: 3 }]) })).toBe(
      "Seus dados terminaram de chegar: 2 negócios. 3 linhas já estavam aqui.",
    );
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ criados: 2, pulados: 1, erros: 1 }]) })).toBe(
      "Seus dados terminaram de chegar: 2 contatos. 1 linha já estava aqui. 1 linha com erro: veja em Configurações › Importação › Histórico.",
    );
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ criados: 2, pulados: 1200 }]) })).toBe(
      "Seus dados terminaram de chegar: 2 contatos. 1.200 linhas já estavam aqui.",
    );
    // Sem nada novo.
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ pulados: 4 }]) })).toBe("Nada novo entrou: as 4 linhas já estavam aqui.");
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ pulados: 1 }]) })).toBe("Nada novo entrou: a linha já estava aqui.");
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ pulados: 4, erros: 2 }]) })).toBe(
      "Nada novo entrou: 4 linhas já estavam aqui e 2 com erro. Veja o motivo em Configurações › Importação › Histórico.",
    );
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ pulados: 1, erros: 1 }]) })).toBe(
      "Nada novo entrou: 1 linha já estava aqui e 1 com erro. Veja o motivo em Configurações › Importação › Histórico.",
    );
    // Sem linhas nem pulados: como hoje.
    expect(textoDoAviso({ fase: "concluida", resumo: planilha([{ pulados: 0 }]) })).toBe("Nada entrou: não havia registros para trazer.");
  });
});

describe("linhaDoPreparo", () => {
  const rodando: EstadoDaImportacao = { fase: "rodando", origem: { tipo: "planilha", arquivo: "a.csv" }, feitas: 1, total: 2, importIds: ["i"] };

  it("o motor desta aba vale mais que o banco", () => {
    expect(linhaDoPreparo(rodando, null)).toBe("Seus dados ainda estão chegando. Termina sozinho, e eu aviso quando acabar.");
    expect(linhaDoPreparo({ fase: "concluida", resumo: planilha([{ criados: 1180 }]) }, null)).toBe("Entraram 1.180 contatos.");
    expect(linhaDoPreparo({ fase: "concluida", resumo: planilha([{ criados: 5, erros: 2 }]) }, null)).toBe(
      "Entraram 5 contatos. 2 linhas com erro: veja o motivo em Configurações › Importação › Histórico.",
    );
    expect(linhaDoPreparo({ fase: "concluida", resumo: CRM_TRES }, null)).toBe(
      "Entraram 1.180 contatos, 40 empresas e 230 negócios. 3 registros com erro: veja o motivo em Configurações › Importação › Histórico.",
    );
    expect(linhaDoPreparo({ fase: "concluida", resumo: planilha([{ erros: 7 }]) }, null)).toBe(
      "Nada entrou: 7 linhas com erro. Veja o motivo em Configurações › Importação › Histórico.",
    );
    expect(linhaDoPreparo({ fase: "falhou", resumo: CRM_TRES, mensagem: "x" }, null)).toBe(
      "A importação parou no meio. Veja o que entrou em Configurações › Importação › Histórico.",
    );
  });

  it("sem motor, o último lote do banco", () => {
    const parada = { fase: "parada" } as const;
    expect(linhaDoPreparo(parada, null)).toBeNull();
    expect(linhaDoPreparo(parada, { resumo: doCrm([{ kind: "deals", criados: 1, erros: 1 }]), situacao: "concluida" })).toBe(
      "Entraram 1 negócio. 1 registro com erro: veja o motivo em Configurações › Importação › Histórico.",
    );
    expect(linhaDoPreparo(parada, { resumo: CRM_TRES, situacao: "parou" })).toBe(
      "A importação parou no meio. Veja o que entrou em Configurações › Importação › Histórico.",
    );
    expect(linhaDoPreparo(parada, { resumo: CRM_TRES, situacao: "falhou" })).toBe(
      "A importação parou no meio. Veja o que entrou em Configurações › Importação › Histórico.",
    );
    expect(linhaDoPreparo(parada, { resumo: CRM_TRES, situacao: "andamento" })).toBe(
      "Seus dados ainda estão chegando. Acompanhe em Configurações › Importação.",
    );
  });

  it("linhas que já estavam aqui, do motor e do banco", () => {
    const parada: EstadoDaImportacao = { fase: "parada" };
    expect(linhaDoPreparo({ fase: "concluida", resumo: planilha([{ criados: 5, pulados: 2 }]) }, null)).toBe(
      "Entraram 5 contatos. 2 linhas já estavam aqui.",
    );
    expect(linhaDoPreparo({ fase: "concluida", resumo: planilha([{ criados: 5, pulados: 1, erros: 2 }]) }, null)).toBe(
      "Entraram 5 contatos. 1 linha já estava aqui. 2 linhas com erro: veja o motivo em Configurações › Importação › Histórico.",
    );
    expect(linhaDoPreparo({ fase: "concluida", resumo: planilha([{ pulados: 3 }]) }, null)).toBe("Nada novo entrou: as 3 linhas já estavam aqui.");
    expect(linhaDoPreparo({ fase: "concluida", resumo: planilha([{ pulados: 1 }]) }, null)).toBe("Nada novo entrou: a linha já estava aqui.");
    expect(linhaDoPreparo(parada, { resumo: planilha([{ pulados: 3, erros: 1 }]), situacao: "concluida" })).toBe(
      "Nada novo entrou: 3 linhas já estavam aqui e 1 com erro. Veja o motivo em Configurações › Importação › Histórico.",
    );
  });
});

const AGORA = Date.parse("2026-11-09T15:00:00Z");
const HORA = 60 * 60 * 1000;
const ctx = (extra: Partial<{ rodandoAqui: ReadonlySet<string>; euId: string | null }> = {}) => ({
  rodandoAqui: new Set<string>(), euId: "eu", agora: AGORA, ...extra,
});
const linha = (extra: Partial<ImportRow>): ImportRow => ({
  id: "i1", org_id: "o1", kind: "contacts", source: "csv", file_name: "clientes.csv", status: "completed",
  stats: { total: 10, created: 10, updated: 0, skipped: 0, error: 0 }, mapping: {}, error_report: null,
  created_at: new Date(AGORA - 10 * 60 * 1000).toISOString(), created_by: "eu", completed_at: null, connection_id: null, undone_at: null,
  ...extra,
});

describe("situacaoDaImportacao", () => {
  it("os estados fechados", () => {
    expect(situacaoDaImportacao(linha({ status: "undone" }), ctx())).toBe("desfeita");
    expect(situacaoDaImportacao(linha({ status: "completed" }), ctx())).toBe("concluida");
    expect(situacaoDaImportacao(linha({ status: "failed" }), ctx())).toBe("falhou");
  });

  it("rodando nesta aba → andamento", () => {
    expect(situacaoDaImportacao(linha({ status: "processing" }), ctx({ rodandoAqui: new Set(["i1"]) }))).toBe("andamento");
  });

  it("minha e não roda aqui → parou na hora", () => {
    const agoraMesmo = new Date(AGORA - 1000).toISOString();
    expect(situacaoDaImportacao(linha({ status: "pending", created_at: agoraMesmo }), ctx())).toBe("parou");
    expect(situacaoDaImportacao(linha({ status: "processing", created_at: agoraMesmo }), ctx())).toBe("parou");
  });

  it("de outra pessoa → andamento até 2 h, depois parou", () => {
    const outra = { status: "processing", created_by: "ana" };
    expect(situacaoDaImportacao(linha({ ...outra, created_at: new Date(AGORA - 2 * HORA + 1000).toISOString() }), ctx())).toBe("andamento");
    expect(situacaoDaImportacao(linha({ ...outra, created_at: new Date(AGORA - 2 * HORA).toISOString() }), ctx())).toBe("parou");
    // Sem saber quem sou: vale a regra de outra pessoa.
    expect(situacaoDaImportacao(linha({ status: "pending", created_by: null }), ctx({ euId: null }))).toBe("andamento");
  });
});

describe("temDadosImportados", () => {
  it("vazio, desfeita e importação em que nada entrou não contam, qualquer status", () => {
    expect(temDadosImportados([])).toBe(false);
    expect(temDadosImportados([linha({ status: "undone" })])).toBe(false);
    expect(temDadosImportados([linha({ status: "failed", stats: { total: 10, created: 0, updated: 0, error: 0 } })])).toBe(false);
    expect(temDadosImportados([linha({ status: "failed", stats: {} })])).toBe(false);
    // Toda linha com erro: concluída, mas nada entrou.
    expect(temDadosImportados([linha({ status: "completed", stats: { total: 4, created: 0, updated: 0, error: 4 } })])).toBe(false);
    // A aba fechou antes do 1º lote: a linha fica pendente para sempre, sem nada.
    expect(temDadosImportados([linha({ status: "pending", stats: {} })])).toBe(false);
    expect(temDadosImportados([linha({ status: "processing", stats: { created: 0, updated: 0 } })])).toBe(false);
  });

  it("algo entrou (criados ou atualizados) e não foi desfeita: conta", () => {
    expect(temDadosImportados([linha({ status: "completed" })])).toBe(true);
    expect(temDadosImportados([linha({ status: "processing", stats: { created: 50, updated: 0 } })])).toBe(true);
    expect(temDadosImportados([linha({ status: "failed", stats: { created: 0, updated: 3 } })])).toBe(true);
    expect(temDadosImportados([linha({ status: "undone" }), linha({ status: "completed" })])).toBe(true);
  });
});

describe("resumoDoUltimoLote", () => {
  const minutos = (m: number) => new Date(AGORA - m * 60 * 1000).toISOString();
  const doCrmNoBanco = (id: string, kind: string, m: number, extra: Partial<ImportRow> = {}) =>
    linha({ id, kind, source: "pipedrive", file_name: `pipedrive:${kind}`, connection_id: "cx1", created_at: minutos(m), ...extra });

  it("sem importação válida → null", () => {
    expect(resumoDoUltimoLote([], ctx())).toBeNull();
    expect(resumoDoUltimoLote([linha({ status: "undone" })], ctx())).toBeNull();
  });

  it("as 3 linhas do CRM viram 1 resumo, na ordem em que rodaram", () => {
    const imports = [
      doCrmNoBanco("d", "deals", 2, { stats: { total: 230, created: 230, updated: 0, error: 2 } }),
      doCrmNoBanco("c", "contacts", 8, { stats: { total: 1180, created: 1000, updated: 180, error: 0 } }),
      doCrmNoBanco("e", "companies", 12, { stats: { total: 41, created: 30, updated: 10, error: 1 } }),
      // Sincronização antiga da mesma conexão: fora da janela de 30 min.
      doCrmNoBanco("velha", "contacts", 120),
      // Planilha mais antiga: outro lote.
      linha({ id: "p", created_at: minutos(60) }),
    ];
    const r = resumoDoUltimoLote(imports, ctx());
    expect(r?.situacao).toBe("concluida");
    expect(r?.resumo.origem).toEqual({ tipo: "crm", provedor: "pipedrive", nome: "Pipedrive" });
    expect(r?.resumo.porTipo.map((t) => t.importId)).toEqual(["e", "c", "d"]);
    expect(contagemEmTexto(entraramDoResumo(r!.resumo))).toBe("1.180 contatos, 40 empresas e 230 negócios");
    expect(errosDoResumo(r!.resumo)).toBe(3);
  });

  it("duas sincronizações seguidas: do mesmo tipo fica só a linha mais nova", () => {
    const imports = [
      doCrmNoBanco("c2", "contacts", 3, { stats: { total: 1180, created: 0, updated: 1180, error: 0 } }),
      doCrmNoBanco("e2", "companies", 5, { stats: { total: 40, created: 0, updated: 40, error: 0 } }),
      doCrmNoBanco("c1", "contacts", 15, { stats: { total: 1180, created: 1180, updated: 0, error: 0 } }),
      doCrmNoBanco("e1", "companies", 18, { stats: { total: 40, created: 40, updated: 0, error: 0 } }),
    ];
    const r = resumoDoUltimoLote(imports, ctx());
    expect(r?.resumo.porTipo.map((t) => t.importId)).toEqual(["e2", "c2"]);
    expect(contagemEmTexto(entraramDoResumo(r!.resumo))).toBe("1.180 contatos e 40 empresas");
  });

  it("situação do lote: a pior (andamento > parou > falhou > concluída)", () => {
    const base = [doCrmNoBanco("e", "companies", 12), doCrmNoBanco("c", "contacts", 8)];
    expect(resumoDoUltimoLote([...base, doCrmNoBanco("d", "deals", 2, { status: "failed" })], ctx())?.situacao).toBe("falhou");
    expect(resumoDoUltimoLote([...base, doCrmNoBanco("d", "deals", 2, { status: "processing" })], ctx())?.situacao).toBe("parou");
    expect(
      resumoDoUltimoLote([...base, doCrmNoBanco("d", "deals", 2, { status: "processing" })], ctx({ rodandoAqui: new Set(["d"]) }))?.situacao,
    ).toBe("andamento");
    expect(
      resumoDoUltimoLote(
        [doCrmNoBanco("e", "companies", 12, { status: "failed" }), doCrmNoBanco("d", "deals", 2, { status: "processing", created_by: "ana" })],
        ctx(),
      )?.situacao,
    ).toBe("andamento");
  });

  it("planilha: só a mais nova, com os erros do relatório", () => {
    const imports = [
      linha({ id: "velha", created_at: minutos(5) }),
      linha({
        id: "nova", kind: "deals", file_name: "negocios.csv", created_at: minutos(1),
        stats: { total: 4, created: 1, updated: 1, skipped: 1, error: 1 }, error_report: "linha;erro\n4;título vazio",
      }),
      linha({ id: "desfeita", status: "undone", created_at: minutos(0) }),
    ];
    const r = resumoDoUltimoLote(imports, ctx());
    expect(r).toEqual({
      situacao: "concluida",
      resumo: {
        origem: { tipo: "planilha", arquivo: "negocios.csv" },
        porTipo: [{ kind: "deals", importId: "nova", total: 4, criados: 1, atualizados: 1, erros: 1, pulados: 1 }],
        errosPorLinha: [{ row_number: 4, error: "título vazio" }],
      },
    });
  });
});
