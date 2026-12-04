import type { ReactNode } from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { useServicos } from "./servicos";

/**
 * A ligação entre a leitura da chave (`useTemChaveDaIA`) e a atendente
 * (`chave.tem`): sem ela, a conversa nunca ofereceria "colocar a chave". Os
 * outros hooks são de mentira; só a leitura da chave importa aqui.
 */
const { leitura } = vi.hoisted(() => ({ leitura: { data: undefined as boolean | undefined } }));

vi.mock("@/hooks/useChaveDaIA", () => ({ useTemChaveDaIA: () => ({ data: leitura.data, isLoading: leitura.data === undefined }) }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useAIConfig", () => ({
  useAIConfig: () => ({ data: null }),
  useImportFAQs: () => ({ mutateAsync: vi.fn() }),
  useImportObjections: () => ({ mutateAsync: vi.fn() }),
  useUpsertAIConfig: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/hooks/useGenerateSystemPrompt", () => ({ useGenerateSystemPrompt: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/hooks/useSetup", () => ({
  acrescentarMotivosDePerda: vi.fn(),
  useApplyPipeline: () => ({ mutateAsync: vi.fn() }),
  useOrganization: () => ({ data: { id: "org-1" } }),
  useUpdateOrganization: () => ({ mutateAsync: vi.fn() }),
}));

const envolver = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe("useServicos: chave.tem() segue a leitura da chave", () => {
  it("sem saber, sem chave e com chave; e muda depois da releitura, no mesmo objeto", () => {
    leitura.data = undefined;
    const { result, rerender } = renderHook(() => useServicos({ pedirChave: vi.fn() }), { wrapper: envolver });
    const servicos = result.current;
    // Ainda lendo: não se sabe (a atendente trata como "não tem").
    expect(servicos.chave.tem()).toBeNull();

    leitura.data = false;
    rerender();
    expect(servicos.chave.tem()).toBe(false);

    // A releitura depois de guardar a chave: o mesmo objeto já responde "tem".
    leitura.data = true;
    rerender();
    expect(result.current).toBe(servicos);
    expect(servicos.chave.tem()).toBe(true);

    leitura.data = false;
    rerender();
    expect(servicos.chave.tem()).toBe(false);
  });
});
