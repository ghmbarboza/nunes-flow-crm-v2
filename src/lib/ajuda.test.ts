import { createElement, type ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AJUDA_VIVER_DE_IA, MSG_AJUDA_NAO_GUARDOU, MSG_HORARIO_SEM_WHATSAPP, MSG_WHATSAPP_INVALIDO, MSG_WHATSAPP_SEM_PAIS, ajudaParaGravar,
  contatoDaAjuda, gravarAjudaDaOrg, linkDoWhatsAppDaAjuda, useAjudaDaOrg,
} from "./ajuda";

// A org de quem está logado (o hook só lê com ela).
const org = vi.hoisted(() => ({ id: "org-1" as string | null }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => org.id }));

// O UPDATE de `gravarAjudaDaOrg`: o que o banco devolve e o que foi pedido.
const banco = vi.hoisted(() => ({ resposta: null as unknown, pedido: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    banco.pedido.push(["from", tabela]);
    const elo: Record<string, unknown> = {};
    for (const m of ["update", "eq", "select"])
      elo[m] = (...args: unknown[]) => {
        banco.pedido.push([m, ...args]);
        return elo;
      };
    elo.maybeSingle = () => {
      banco.pedido.push(["maybeSingle"]);
      return Promise.resolve({ data: { ajuda: { whatsapp: "5511999998888" } }, error: null });
    };
    elo.then = (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) => Promise.resolve(banco.resposta).then(ok, falha);
    return elo;
  };
  return { supabase: { from } };
});

beforeEach(() => {
  banco.resposta = null;
  banco.pedido = [];
  org.id = "org-1";
});

describe("contatoDaAjuda", () => {
  it("válido: devolve o contato da org", () => {
    expect(contatoDaAjuda({ whatsapp: "5511999998888", horario: "de segunda a sexta, das 9h às 18h" }))
      .toEqual({ whatsapp: "5511999998888", horario: "de segunda a sexta, das 9h às 18h" });
  });

  it("válido sem horário: o horário fica vazio", () => {
    expect(contatoDaAjuda({ whatsapp: "551199999888" })).toEqual({ whatsapp: "551199999888", horario: "" });
  });

  it("horário longo demais ou que não é texto cai fora, mas o número vale", () => {
    expect(contatoDaAjuda({ whatsapp: "5511999998888", horario: "x".repeat(81) })).toEqual({ whatsapp: "5511999998888", horario: "" });
    expect(contatoDaAjuda({ whatsapp: "5511999998888", horario: 9 })).toEqual({ whatsapp: "5511999998888", horario: "" });
  });

  it("número inválido: vale o padrão", () => {
    // "11999998888": sem o código do país, o wa.me abriria um número de outro país (M2).
    for (const whatsapp of ["119999888", "11999998888", "5511999998888123", "55 11 99999-8888", "+5511999998888", 5511999998888])
      expect(contatoDaAjuda({ whatsapp, horario: "seg a sex" })).toBe(AJUDA_VIVER_DE_IA);
  });

  it("vazio: vale o padrão", () => {
    expect(contatoDaAjuda(null)).toBe(AJUDA_VIVER_DE_IA);
    expect(contatoDaAjuda(undefined)).toBe(AJUDA_VIVER_DE_IA);
    expect(contatoDaAjuda({})).toBe(AJUDA_VIVER_DE_IA);
    expect(contatoDaAjuda({ whatsapp: "" })).toBe(AJUDA_VIVER_DE_IA);
  });

  it("lixo: vale o padrão", () => {
    for (const lixo of ["5511999998888", 42, true, [], ["5511999998888"], { telefone: "5511999998888" }])
      expect(contatoDaAjuda(lixo)).toBe(AJUDA_VIVER_DE_IA);
  });
});

describe("linkDoWhatsAppDaAjuda", () => {
  it("com o contato da org, o wa.me usa o número dela e leva a mensagem", () => {
    const contato = contatoDaAjuda({ whatsapp: "5521988887777" });
    expect(linkDoWhatsAppDaAjuda("Oi, travei no Bling", contato))
      .toBe(`https://wa.me/5521988887777?text=${encodeURIComponent("Oi, travei no Bling")}`);
  });

  it("sem contato na org, vale o padrão: sem número, sem link", () => {
    expect(linkDoWhatsAppDaAjuda("Oi", contatoDaAjuda(null))).toBeNull();
  });
});

describe("ajudaParaGravar", () => {
  it("tira espaço, +, parênteses e hífen e grava só os dígitos", () => {
    expect(ajudaParaGravar("+55 (11) 99999-8888", "  seg a sex  ")).toEqual({ ok: true, ajuda: { whatsapp: "5511999998888", horario: "seg a sex" } });
  });

  it("número e horário vazios gravam null (vale o padrão)", () => {
    expect(ajudaParaGravar("   ", "  ")).toEqual({ ok: true, ajuda: null });
  });

  it("B2: horário sem número não grava (nem apaga o contato): pede o WhatsApp", () => {
    expect(ajudaParaGravar("   ", "seg a sex")).toEqual({ ok: false, erro: MSG_HORARIO_SEM_WHATSAPP });
    expect(MSG_HORARIO_SEM_WHATSAPP).toBe("Preencha o WhatsApp para guardar o horário.");
  });

  it("M2: sem o código do país (10 ou 11 dígitos, como \"(11) 99999-8888\"): pede o código do país", () => {
    for (const n of ["(11) 99999-8888", "11999998888", "1133334444", "119999888"])
      expect(ajudaParaGravar(n, "")).toEqual({ ok: false, erro: MSG_WHATSAPP_SEM_PAIS });
    expect(MSG_WHATSAPP_SEM_PAIS).toBe("Inclua o código do país (55 no Brasil) e o DDD.");
  });

  it("M2: com o código do país, de 12 a 15 dígitos, grava", () => {
    expect(ajudaParaGravar("55 11 3333-4444", "")).toEqual({ ok: true, ajuda: { whatsapp: "551133334444", horario: "" } });
    expect(ajudaParaGravar("+55 (11) 99999-8888", "")).toEqual({ ok: true, ajuda: { whatsapp: "5511999998888", horario: "" } });
    expect(ajudaParaGravar("123456789012345", "")).toEqual({ ok: true, ajuda: { whatsapp: "123456789012345", horario: "" } });
  });

  it("número longo ou com letra é recusado", () => {
    for (const n of ["5511999998888123", "55119999a8888"])
      expect(ajudaParaGravar(n, "")).toEqual({ ok: false, erro: MSG_WHATSAPP_INVALIDO });
  });
});

describe("useAjudaDaOrg", () => {
  const embrulho = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
  };

  it("com a org, lê organizations.ajuda dela", async () => {
    const { result } = renderHook(() => useAjudaDaOrg(), { wrapper: embrulho() });
    await waitFor(() => expect(result.current.data).toEqual({ whatsapp: "5511999998888" }));
    expect(banco.pedido).toEqual([["from", "organizations"], ["select", "ajuda"], ["eq", "id", "org-1"], ["maybeSingle"]]);
  });

  it("M8: sem a org carregada, não consulta (nada de eq(\"id\", null))", async () => {
    org.id = null;
    const { result } = renderHook(() => useAjudaDaOrg(), { wrapper: embrulho() });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.fetchStatus).toBe("idle");
    expect(banco.pedido).toEqual([]);
  });
});

describe("gravarAjudaDaOrg", () => {
  it("grava com .update({ ajuda }).eq('id', orgId).select('id')", async () => {
    banco.resposta = { data: [{ id: "org-1" }], error: null };
    await gravarAjudaDaOrg("org-1", { whatsapp: "5511999998888", horario: "" });
    expect(banco.pedido).toEqual([
      ["from", "organizations"],
      ["update", { ajuda: { whatsapp: "5511999998888", horario: "" } }],
      ["eq", "id", "org-1"],
      ["select", "id"],
    ]);
  });

  it("0 linhas (a regra de acesso barrou) é erro", async () => {
    banco.resposta = { data: [], error: null };
    await expect(gravarAjudaDaOrg("org-1", null)).rejects.toThrow(MSG_AJUDA_NAO_GUARDOU);
  });

  it("erro do banco é erro", async () => {
    banco.resposta = { data: null, error: { message: "column does not exist" } };
    await expect(gravarAjudaDaOrg("org-1", null)).rejects.toThrow(MSG_AJUDA_NAO_GUARDOU);
  });
});
