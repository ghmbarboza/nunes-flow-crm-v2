// Cadastro de destino FlowCRM e Painel: só https (SEG-8). O servidor também
// recusa; aqui o admin fica sabendo na hora de salvar, e nada é gravado.
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { from, insert } = vi.hoisted(() => {
  const single = vi.fn(async () => ({ data: { id: "ep-novo" }, error: null }));
  const insert = vi.fn(() => ({ select: () => ({ single }) }));
  const from = vi.fn(() => ({ insert }));
  return { from, insert };
});

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from } }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));

import { erroDaUrlDoDestino, useSaveWebhookEndpoint, type EndpointInput } from "./useWebhooks";

function salvar() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return renderHook(() => useSaveWebhookEndpoint(), { wrapper }).result.current;
}

const base: EndpointInput = { name: "Meu sistema", url: "", events: ["deal.won"], format: "flowcrm", is_active: true };

describe("erroDaUrlDoDestino", () => {
  it("recusa http, outros esquemas e texto que não é URL, com mensagem em português", () => {
    expect(erroDaUrlDoDestino("http://hooks.exemplo.com.br/x")).toBe("A URL precisa começar com https://.");
    expect(erroDaUrlDoDestino("http://169.254.169.254/latest/meta-data/")).toBe("A URL precisa começar com https://.");
    expect(erroDaUrlDoDestino("ftp://hooks.exemplo.com.br")).toBe("A URL precisa começar com https://.");
    expect(erroDaUrlDoDestino("hooks.exemplo.com.br")).toBe("A URL precisa começar com https://.");
    expect(erroDaUrlDoDestino("https://")).toBe("A URL não é válida. Confira o endereço.");
  });

  it("aceita https, com espaço em volta e em maiúsculas", () => {
    expect(erroDaUrlDoDestino("https://hooks.exemplo.com.br/flowcrm")).toBeNull();
    expect(erroDaUrlDoDestino("  HTTPS://hooks.exemplo.com.br/x  ")).toBeNull();
  });
});

describe("useSaveWebhookEndpoint: só https", () => {
  beforeEach(() => { from.mockClear(); insert.mockClear(); });

  it.each(["flowcrm", "painel_preditivo"] as const)("formato %s com http:// não grava", async (format) => {
    const m = salvar();
    await expect(m.mutateAsync({ ...base, format, url: "http://hooks.exemplo.com.br/x" }))
      .rejects.toThrow("A URL precisa começar com https://.");
    expect(from).not.toHaveBeenCalled();
  });

  it("com https:// grava", async () => {
    const m = salvar();
    await expect(m.mutateAsync({ ...base, url: "https://hooks.exemplo.com.br/x" })).resolves.toEqual({ id: "ep-novo" });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ url: "https://hooks.exemplo.com.br/x", org_id: "org-1" }));
  });
});
