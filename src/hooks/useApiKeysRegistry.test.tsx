import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chavesAtivasPorServico } from "./useApiKeysRegistry";
import { useOrgApiKey } from "./useOrgApiKey";
import { ApiKeysList } from "@/components/settings/ApiKeysList";

const banco = vi.hoisted(() => ({
  linhas: [] as Record<string, unknown>[],
  limit: vi.fn(),
  filtros: [] as [string, unknown][],
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => {
  // Consulta falsa: `.eq` filtra de verdade; `.limit` é anotado para o teste.
  const consulta = (linhas: Record<string, unknown>[]) => {
    const promessa = Promise.resolve({ data: linhas, error: null });
    return Object.assign(promessa, {
      eq: (coluna: string, valor: unknown) => {
        banco.filtros.push([coluna, valor]);
        return consulta(linhas.filter((l) => l[coluna] === valor));
      },
      limit: (n: number) => {
        banco.limit(n);
        return consulta(linhas.slice(0, n));
      },
    });
  };
  return {
    supabase: {
      from: () => ({ select: () => consulta(banco.linhas) }),
      functions: { invoke: vi.fn() },
    },
  };
});

function envolver() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  banco.linhas = [];
  banco.limit.mockReset();
  banco.filtros = [];
});

describe("chavesAtivasPorServico", () => {
  it("tira as desligadas e deixa a mais nova de cada serviço", () => {
    const r = chavesAtivasPorServico([
      { service_name: "resend", label: "antiga", is_active: false, updated_at: "2026-11-01T10:00:00Z" },
      { service_name: "anthropic", label: "A", is_active: true, created_at: "2026-10-01T10:00:00Z", updated_at: null },
      { service_name: "anthropic", label: "B", is_active: null, created_at: "2026-10-02T10:00:00Z", updated_at: "2026-11-02T10:00:00Z" },
      { service_name: "anthropic", label: "C", is_active: false, updated_at: "2026-11-09T10:00:00Z" },
    ]);
    expect(r).toEqual([{ service_name: "anthropic", label: "B", is_active: null }]);
  });

  it("sem linhas, lista vazia", () => {
    expect(chavesAtivasPorServico([])).toEqual([]);
  });
});

describe("ApiKeysList", () => {
  it("chave removida some da lista e serviço repetido aparece uma vez", async () => {
    const erros = vi.spyOn(console, "error").mockImplementation(() => {});
    banco.linhas = [
      { service_name: "resend", label: "resend", is_active: false, updated_at: "2026-11-09T10:00:00Z" },
      { service_name: "openai", label: "openai", is_active: false, updated_at: "2026-11-01T10:00:00Z" },
      { service_name: "openai", label: "openai", is_active: true, updated_at: "2026-11-02T10:00:00Z" },
    ];
    const Envolver = envolver();
    render(<Envolver><ApiKeysList /></Envolver>);
    // A lista mostra o nome que a pessoa lê ("OpenAI (GPT)"), não o técnico ("openai").
    await screen.findByText("OpenAI (GPT)");
    expect(screen.queryByText("Resend")).toBeNull();
    expect(screen.getAllByText("OpenAI (GPT)")).toHaveLength(1);
    // Chave de React repetida aparece como aviso no console.
    expect(erros.mock.calls.some((c) => String(c[0]).includes("same key"))).toBe(false);
    erros.mockRestore();
  });

  it("sem chave ativa, a seção mostra o vazio, sem a chave desligada", async () => {
    banco.linhas = [{ service_name: "resend", label: "resend", is_active: false }];
    const Envolver = envolver();
    const { container } = render(<Envolver><ApiKeysList /></Envolver>);
    // Deixa a consulta terminar antes de conferir.
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    const secao = container.querySelector('[data-testid="chaves-cadastradas"]');
    expect(secao).not.toBeNull();
    expect(secao).toHaveTextContent("Nenhuma chave cadastrada");
    expect(screen.queryByText("Resend")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("useOrgApiKey", () => {
  it("acha a chave ativa mesmo com a linha desligada de outro admin vindo antes", async () => {
    banco.linhas = [
      { org_id: "org-1", service_name: "elevenlabs", is_active: false },
      { org_id: "org-1", service_name: "elevenlabs", is_active: true },
    ];
    const { result } = renderHook(() => useOrgApiKey("elevenlabs"), { wrapper: envolver() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe(true);
    expect(banco.limit).not.toHaveBeenCalled();
    expect(banco.filtros).toEqual([["org_id", "org-1"], ["service_name", "elevenlabs"]]);
  });

  it("só linhas desligadas: não configurada", async () => {
    banco.linhas = [
      { org_id: "org-1", service_name: "elevenlabs", is_active: false },
      { org_id: "org-2", service_name: "elevenlabs", is_active: true },
    ];
    const { result } = renderHook(() => useOrgApiKey("elevenlabs"), { wrapper: envolver() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe(false);
  });
});
