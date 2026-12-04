// O disparo chama a function campaign-dispatcher, que pode estourar o tempo depois de já ter
// começado o envio. Por isso a lista recarrega no fim, dando certo ou errado: senão ela
// seguia mostrando "Rascunho" numa campanha que está saindo.
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSendCampaign } from "./useCampaigns";

const banco = vi.hoisted(() => ({
  resposta: { data: null, error: null } as { data: unknown; error: unknown },
  chamadas: [] as unknown[][],
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: async (...a: unknown[]) => {
        banco.chamadas.push(a);
        return banco.resposta;
      },
    },
  },
}));

function montar() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const recarregar = vi.spyOn(qc, "invalidateQueries");
  const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useSendCampaign(), { wrapper: envolver });
  return { result, recarregar };
}

describe("useSendCampaign", () => {
  beforeEach(() => {
    banco.resposta = { data: null, error: null };
    banco.chamadas = [];
  });

  it("dá certo: chama a function com a campanha e recarrega a lista", async () => {
    banco.resposta = { data: { ok: true }, error: null };
    const { result, recarregar } = montar();
    await result.current.mutateAsync("c1");
    expect(banco.chamadas).toEqual([["campaign-dispatcher", { body: { campaign_id: "c1" } }]]);
    expect(recarregar).toHaveBeenCalledWith({ queryKey: ["campaigns", "org-1"] });
  });

  it("estoura o tempo: lança o erro e recarrega a lista do mesmo jeito", async () => {
    banco.resposta = { data: null, error: new Error("Tempo esgotado.") };
    const { result, recarregar } = montar();
    await expect(result.current.mutateAsync("c1")).rejects.toThrow("Tempo esgotado.");
    expect(recarregar).toHaveBeenCalledWith({ queryKey: ["campaigns", "org-1"] });
  });

  it("a function responde com erro no corpo: lança e recarrega a lista", async () => {
    banco.resposta = { data: { error: "Campanha já disparada." }, error: null };
    const { result, recarregar } = montar();
    await expect(result.current.mutateAsync("c1")).rejects.toThrow("Campanha já disparada.");
    expect(recarregar).toHaveBeenCalledWith({ queryKey: ["campaigns", "org-1"] });
  });
});
