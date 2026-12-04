// O anexo do follow-up vai para o bucket whatsapp-media, que recusa acima de
// 100 MB (migration 20261120180000). O hook confere antes, com a frase certa.
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUploadFollowupMedia } from "./useFollowup";
import { MSG_ANEXO_GRANDE, MSG_ARQUIVO_GRANDE_DEMAIS } from "@/lib/limitesDeArquivo";

const banco = vi.hoisted(() => ({ uploads: [] as unknown[][], erroDoUpload: null as unknown }));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        upload: async (...a: unknown[]) => {
          banco.uploads.push([bucket, ...a]);
          return { error: banco.erroDoUpload };
        },
      }),
    },
  },
}));

function envolver() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function arquivo(nome: string, type: string, size: number): File {
  const f = new File(["x"], nome, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

const MB = 1024 * 1024;

describe("useUploadFollowupMedia", () => {
  beforeEach(() => {
    banco.uploads = [];
    banco.erroDoUpload = null;
  });

  it("anexo acima de 100 MB: lança a frase e não envia nada", async () => {
    const { result } = renderHook(() => useUploadFollowupMedia(), { wrapper: envolver() });
    await expect(result.current.mutateAsync({ stepId: "s1", file: arquivo("video.mp4", "video/mp4", 100 * MB + 1) }))
      .rejects.toThrow(MSG_ANEXO_GRANDE);
    expect(banco.uploads).toEqual([]);
  });

  it("anexo de até 100 MB sobe para o whatsapp-media, no caminho da empresa", async () => {
    const { result } = renderHook(() => useUploadFollowupMedia(), { wrapper: envolver() });
    const path = await result.current.mutateAsync({ stepId: "s1", file: arquivo("video.mp4", "video/mp4", 100 * MB) });
    expect(path).toMatch(/^org-1\/followup\/s1\/\d+-video\.mp4$/);
    expect(banco.uploads).toHaveLength(1);
    expect(banco.uploads[0][0]).toBe("whatsapp-media");
  });

  // O limite global do Storage pode ser menor que 100 MB.
  it("o Storage recusa por tamanho: lança a frase em português, não o erro cru", async () => {
    banco.erroDoUpload = { status: 413, statusCode: "413", message: "The object exceeded the maximum allowed size" };
    const { result } = renderHook(() => useUploadFollowupMedia(), { wrapper: envolver() });
    await expect(result.current.mutateAsync({ stepId: "s1", file: arquivo("video.mp4", "video/mp4", 60 * MB) }))
      .rejects.toThrow(MSG_ARQUIVO_GRANDE_DEMAIS);
  });

  it("outro erro do Storage segue como veio", async () => {
    banco.erroDoUpload = { status: 403, statusCode: "403", message: "new row violates row-level security policy" };
    const { result } = renderHook(() => useUploadFollowupMedia(), { wrapper: envolver() });
    await expect(result.current.mutateAsync({ stepId: "s1", file: arquivo("a.pdf", "application/pdf", 10) }))
      .rejects.toMatchObject({ status: 403 });
  });
});
