import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MSG_REDIRECT_INVALIDO, useSaveCaptureForm, type SaveCaptureFormInput } from "./useCaptureForms";

const banco = vi.hoisted(() => ({ insert: vi.fn() }));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }),
      insert: banco.insert,
    }),
  },
}));

function montar() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return renderHook(() => useSaveCaptureForm(), { wrapper });
}

const base: SaveCaptureFormInput = {
  name: "Contato",
  slug: "contato",
  fields: [{ key: "name", label: "Nome", type: "text", required: true }],
  is_active: true,
  target_pipeline_id: null,
  target_stage_id: null,
  automation_id: null,
};

beforeEach(() => {
  banco.insert.mockReset();
  banco.insert.mockResolvedValue({ error: null });
});

describe("useSaveCaptureForm: endereço depois do envio", () => {
  it.each(["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,<script>x</script>", "/obrigado", "https://user:senha@site.com"])(
    "recusa %s sem gravar",
    async (url) => {
      const { result } = montar();
      let erro: unknown;
      await act(async () => {
        await result.current.mutateAsync({ ...base, redirect_url: url }).catch((e) => { erro = e; });
      });
      expect((erro as Error).message).toBe(MSG_REDIRECT_INVALIDO);
      expect(banco.insert).not.toHaveBeenCalled();
    },
  );

  it("aceita https e grava", async () => {
    const { result } = montar();
    await act(async () => {
      await result.current.mutateAsync({ ...base, redirect_url: " https://site.com/obrigado " });
    });
    expect(banco.insert).toHaveBeenCalledWith(expect.objectContaining({ redirect_url: "https://site.com/obrigado" }));
  });

  it("vazio vira null", async () => {
    const { result } = montar();
    await act(async () => {
      await result.current.mutateAsync({ ...base, redirect_url: "  " });
    });
    expect(banco.insert).toHaveBeenCalledWith(expect.objectContaining({ redirect_url: null }));
  });
});
