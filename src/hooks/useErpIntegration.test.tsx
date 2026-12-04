// SEG-5 e INT-2: o navegador não lê a credencial de saída do ERP; a credencial
// só vai no salvar quando é nova (sem upsert); a URL de saída só aceita https.
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { COLUNAS_ERP, credencialParaSalvar, credencialSalva, urlDeSaidaValida, useErpConfig, useSaveErpConfig } from "./useErpIntegration";

const banco = vi.hoisted(() => ({
  selects: [] as string[],
  chamadas: [] as Array<[string, ...unknown[]]>,
  linhasAtualizadas: [] as unknown[],
  // Respostas do update, uma por chamada; acabou a fila, usa linhasAtualizadas.
  respostasDoUpdate: [] as Array<{ data: unknown[] | null; error: unknown }>,
  erroDoInsert: null as unknown,
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: (colunas: string) => {
        banco.selects.push(colunas);
        return { eq: () => ({ maybeSingle: async () => ({ data: { id: "e1", outbound_auth_type: "bearer" }, error: null }) }) };
      },
      update: (v: unknown) => {
        banco.chamadas.push(["update", v]);
        return {
          eq: (...a: unknown[]) => {
            banco.chamadas.push(["eq", ...a]);
            return {
              select: async (c: string) => {
                banco.chamadas.push(["select", c]);
                return banco.respostasDoUpdate.shift() ?? { data: banco.linhasAtualizadas, error: null };
              },
            };
          },
        };
      },
      insert: async (v: unknown) => {
        banco.chamadas.push(["insert", v]);
        return { error: banco.erroDoInsert };
      },
      upsert: async (...a: unknown[]) => {
        banco.chamadas.push(["upsert", ...a]);
        return { error: null };
      },
    }),
    functions: { invoke: vi.fn() },
  },
}));

function envolver() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe("useErpConfig", () => {
  it("pede só as colunas da tela, sem a credencial de saída", async () => {
    const { result } = renderHook(() => useErpConfig(), { wrapper: envolver() });
    await waitFor(() => expect(result.current.data).toBeTruthy());
    expect(banco.selects).toEqual([COLUNAS_ERP]);
    expect(COLUNAS_ERP).not.toMatch(/\*|outbound_auth_config/);
    // O token de entrada continua: a tela mostra para o admin copiar.
    expect(COLUNAS_ERP).toMatch(/\binbound_token\b/);
    expect(COLUNAS_ERP).toMatch(/\boutbound_auth_type\b/);
  });
});

describe("urlDeSaidaValida", () => {
  it("aceita https e vazio", () => {
    expect(urlDeSaidaValida("https://erp.cliente.com/webhook")).toBe(true);
    expect(urlDeSaidaValida("  ")).toBe(true);
  });

  it("recusa http e o que não é URL", () => {
    for (const u of ["http://erp.cliente.com", "ftp://erp.cliente.com", "erp.cliente.com", "javascript:alert(1)", "https://"]) {
      expect(urlDeSaidaValida(u)).toBe(false);
    }
  });
});

describe("credencialParaSalvar", () => {
  it("credencial salva e nada digitado: não manda credencial (o banco mantém a salva)", () => {
    expect(credencialSalva("bearer", "bearer")).toBe(true);
    expect(credencialParaSalvar("bearer", "bearer", {})).toEqual({ patch: {} });
    expect(credencialParaSalvar("basic", "basic", { username: " ", password: "" })).toEqual({ patch: {} });
  });

  it("credencial nova digitada vai inteira", () => {
    expect(credencialParaSalvar("bearer", "bearer", { token: " novo " })).toEqual({ patch: { outbound_auth_config: { token: "novo" } } });
    expect(credencialParaSalvar("none", "basic", { username: "ana", password: " s3nha " }))
      .toEqual({ patch: { outbound_auth_config: { username: "ana", password: " s3nha " } } });
  });

  it("tipo novo sem credencial, ou credencial pela metade, é recusado", () => {
    expect(credencialSalva("bearer", "basic")).toBe(false);
    expect(credencialParaSalvar("bearer", "basic", {}).erro).toBeTruthy();
    expect(credencialParaSalvar("basic", "basic", { password: "nova" }).erro).toBeTruthy();
    expect(credencialParaSalvar("api_key", "api_key", { token: "k" }).erro).toBeTruthy();
  });

  it("sem autenticação, a credencial antiga é apagada", () => {
    expect(credencialParaSalvar("bearer", "none", { token: "x" })).toEqual({ patch: { outbound_auth_config: {} } });
  });
});

// O authenticated não lê o outbound_auth_config (migration 20261120180000), e o
// upsert (ON CONFLICT DO UPDATE) lê o excluded dessa coluna: o banco recusaria.
describe("useSaveErpConfig", () => {
  beforeEach(() => {
    banco.chamadas = [];
    banco.linhasAtualizadas = [];
    banco.respostasDoUpdate = [];
    banco.erroDoInsert = null;
  });

  it("com a linha da empresa: atualiza com a credencial nova e não usa upsert", async () => {
    banco.linhasAtualizadas = [{ id: "e1" }];
    const { result } = renderHook(() => useSaveErpConfig(), { wrapper: envolver() });
    await result.current.mutateAsync({ outbound_auth_config: { token: "novo" } });
    const nomes = banco.chamadas.map((c) => c[0]);
    expect(nomes).toEqual(["update", "eq", "select"]);
    expect(banco.chamadas[0][1]).toMatchObject({ outbound_auth_config: { token: "novo" } });
    expect(banco.chamadas[1]).toEqual(["eq", "org_id", "org-1"]);
    expect(banco.chamadas[2]).toEqual(["select", "id"]);
  });

  it("sem a linha: insere com o org_id, e nunca usa upsert", async () => {
    const { result } = renderHook(() => useSaveErpConfig(), { wrapper: envolver() });
    await result.current.mutateAsync({ is_active: true, outbound_auth_config: { token: "t" } });
    const nomes = banco.chamadas.map((c) => c[0]);
    expect(nomes).toEqual(["update", "eq", "select", "insert"]);
    expect(banco.chamadas[3][1]).toMatchObject({ org_id: "org-1", is_active: true, outbound_auth_config: { token: "t" } });
    expect(nomes).not.toContain("upsert");
  });

  it("erro no update: lança e não insere", async () => {
    const erro = { code: "42501", message: "permission denied" };
    banco.respostasDoUpdate = [{ data: null, error: erro }];
    const { result } = renderHook(() => useSaveErpConfig(), { wrapper: envolver() });
    await expect(result.current.mutateAsync({ is_active: true })).rejects.toBe(erro);
    expect(banco.chamadas.map((c) => c[0])).toEqual(["update", "eq", "select"]);
  });

  it("erro no insert que não é 23505: lança", async () => {
    const erro = { code: "42501", message: "permission denied" };
    banco.erroDoInsert = erro;
    const { result } = renderHook(() => useSaveErpConfig(), { wrapper: envolver() });
    await expect(result.current.mutateAsync({ is_active: true })).rejects.toBe(erro);
    expect(banco.chamadas.map((c) => c[0])).toEqual(["update", "eq", "select", "insert"]);
  });

  // Duas abas no primeiro salvar: as duas acham 0 linhas e as duas inserem.
  it("insert com 23505 (outra aba gravou primeiro): atualiza de novo e segue", async () => {
    banco.respostasDoUpdate = [{ data: [], error: null }, { data: [{ id: "e1" }], error: null }];
    banco.erroDoInsert = { code: "23505", message: "duplicate key value violates unique constraint" };
    const { result } = renderHook(() => useSaveErpConfig(), { wrapper: envolver() });
    await result.current.mutateAsync({ outbound_auth_config: { token: "novo" } });
    const nomes = banco.chamadas.map((c) => c[0]);
    expect(nomes).toEqual(["update", "eq", "select", "insert", "update", "eq", "select"]);
    expect(banco.chamadas[4][1]).toMatchObject({ outbound_auth_config: { token: "novo" } });
  });

  it("insert com 23505 e a linha ainda não aparece: lança o erro do insert", async () => {
    const erro = { code: "23505", message: "duplicate key value violates unique constraint" };
    banco.erroDoInsert = erro;
    const { result } = renderHook(() => useSaveErpConfig(), { wrapper: envolver() });
    await expect(result.current.mutateAsync({ is_active: true })).rejects.toBe(erro);
    expect(banco.chamadas.map((c) => c[0])).toEqual(["update", "eq", "select", "insert", "update", "eq", "select"]);
  });
});
