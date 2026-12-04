import { describe, expect, it } from "vitest";
import { NOTA_DO_SEU_DIA, rotaDaConversa, type LinhaDoDia, type SeuDia } from "@/lib/assistente/seuDia";
import {
  ERRO_DO_CARTAO, ERRO_DO_RASCUNHO, TEXTO_ABRIR_CONVERSA, TEXTO_ABRIR_NEGOCIO, TEXTO_CARREGANDO, TEXTO_CARREGANDO_CARTAO,
  TITULO_DA_NOTA, avisoDoSeuDia, diaVazio, ehRotaDeConversa, mudaAMeta, notaDoSeuDia, rotaDoNegocio, saudacaoDeHoje,
  type AcaoAplicada,
} from "./regras";

const linha = (tipo: LinhaDoDia["tipo"]): LinhaDoDia => ({
  tipo,
  titulo: tipo,
  itens: [{ id: `${tipo}-1`, titulo: "Item", detalhe: null, acoes: [] }],
  acoes: [],
});
const dia = (linhas: LinhaDoDia[]): SeuDia => ({ dia: "2026-11-20", saudacao: "Bom dia. Hoje:", linhas, pendentes: 0 });

describe("saudacaoDeHoje", () => {
  it("com o nome, a saudação de hoje do painel", () => {
    expect(saudacaoDeHoje("Ana")).toBe("Oi, Ana. Em que posso te ajudar?");
    expect(saudacaoDeHoje("  Ana ")).toBe("Oi, Ana. Em que posso te ajudar?");
  });

  it("sem nome (nulo ou vazio), sem a vírgula pendurada", () => {
    expect(saudacaoDeHoje(null)).toBe("Oi. Em que posso te ajudar?");
    expect(saudacaoDeHoje("   ")).toBe("Oi. Em que posso te ajudar?");
  });
});

describe("ehRotaDeConversa: o que fecha o painel", () => {
  it("a rota de uma conversa fecha", () => {
    expect(ehRotaDeConversa(rotaDaConversa("c1"))).toBe(true);
    expect(ehRotaDeConversa("/whatsapp?aba=todas&conversa=c1")).toBe(true);
  });

  it("a caixa sem conversa, as tarefas e outras telas seguem o de hoje", () => {
    expect(ehRotaDeConversa("/whatsapp")).toBe(false);
    expect(ehRotaDeConversa("/whatsapp?conversa=")).toBe(false);
    expect(ehRotaDeConversa("/tasks")).toBe(false);
    expect(ehRotaDeConversa("/inbox?conversa=c1")).toBe(false);
    expect(ehRotaDeConversa("https://exemplo.com/whatsapp?conversa=c1")).toBe(false);
  });
});

describe("diaVazio", () => {
  it("sem linha nenhuma, o dia está vazio", () => {
    expect(diaVazio(dia([]))).toBe(true);
  });

  it("meta e operação não enchem o dia", () => {
    expect(diaVazio(dia([linha("meta"), linha("operacao")]))).toBe(true);
  });

  it("esperando, tarefas, parados ou reunião enchem o dia", () => {
    for (const tipo of ["esperando", "tarefas", "parados", "reunioes"] as const) {
      expect(diaVazio(dia([linha(tipo), linha("meta")]))).toBe(false);
    }
  });
});

describe("os textos de cada ação aplicada", () => {
  const acoes: AcaoAplicada[] = [{ tipo: "etapa", etapa: "Proposta" }, { tipo: "ganho" }, { tipo: "perdido" }, { tipo: "tarefa" }];

  it("a nota começa com NOTA_DO_SEU_DIA e diz o que mudou", () => {
    expect(acoes.map(notaDoSeuDia)).toEqual([
      "Pela assistente: etapa mudada para Proposta.",
      "Pela assistente: negócio ganho.",
      "Pela assistente: negócio perdido.",
      "Pela assistente: tarefa criada.",
    ]);
    for (const a of acoes) expect(notaDoSeuDia(a).startsWith(NOTA_DO_SEU_DIA)).toBe(true);
    expect(TITULO_DA_NOTA).toBe("Anotação");
  });

  it("o aviso curto de sucesso", () => {
    expect(acoes.map(avisoDoSeuDia)).toEqual([
      "Negócio movido para Proposta.",
      "Negócio marcado como ganho.",
      "Negócio marcado como perdido.",
      "Tarefa criada.",
    ]);
  });

  it("só Ganho e Perdido mudam a meta", () => {
    expect(acoes.map(mudaAMeta)).toEqual([false, true, true, false]);
  });

  it("nenhum texto da tela tem travessão", () => {
    const textos = [
      ...acoes.map(notaDoSeuDia), ...acoes.map(avisoDoSeuDia), saudacaoDeHoje("Ana"), saudacaoDeHoje(null),
      ERRO_DO_RASCUNHO, TEXTO_ABRIR_CONVERSA, TEXTO_CARREGANDO, TITULO_DA_NOTA, ERRO_DO_CARTAO, TEXTO_ABRIR_NEGOCIO,
      TEXTO_CARREGANDO_CARTAO,
    ];
    for (const t of textos) expect(t).not.toMatch(/[—–]/);
  });
});

describe("rotaDoNegocio: o Abrir o negócio do cartão de etapa", () => {
  it("abre a janela do negócio em Negócios (o ?negocio= do useNegocioAberto)", () => {
    expect(rotaDoNegocio("d1")).toBe("/deals?negocio=d1");
    const url = new URL(rotaDoNegocio("0b6f1c2a-3b4d-4e5f-8a9b-0c1d2e3f4a5b"), "https://x.invalid");
    expect(url.pathname).toBe("/deals");
    expect(url.searchParams.get("negocio")).toBe("0b6f1c2a-3b4d-4e5f-8a9b-0c1d2e3f4a5b");
  });

  it("não é rota de conversa", () => {
    expect(ehRotaDeConversa(rotaDoNegocio("d1"))).toBe(false);
  });
});
