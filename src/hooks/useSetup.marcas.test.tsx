import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SETUP_STEPS, useResetSetup, useSaveSetupStep, useSkipSetupStep } from "./useSetup";

const ORG_ID = "org-1";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ profile: { org_id: ORG_ID } }),
}));

/**
 * Supabase de mentira: guarda a linha de `setup_progress` em memória e anota
 * cada upsert, para o teste ver exatamente o que iria ao banco.
 */
const banco = vi.hoisted(() => ({
  progresso: null as { completed_steps: string[]; current_step: string } | null,
  erroLeitura: null as Error | null,
  upserts: [] as Record<string, unknown>[],
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve(
              tabela === "setup_progress"
                ? { data: banco.erroLeitura ? null : banco.progresso, error: banco.erroLeitura }
                : { data: null, error: null },
            ),
        }),
      }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      upsert: (linha: Record<string, unknown>) => {
        banco.upserts.push(linha);
        return Promise.resolve({ error: null });
      },
    }),
  },
}));

function montar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

beforeEach(() => {
  banco.progresso = null;
  banco.erroLeitura = null;
  banco.upserts = [];
});

describe("SETUP_STEPS", () => {
  it("abre com os dados", () => {
    expect(SETUP_STEPS[0]).toEqual({
      key: "dados",
      label: "Seus dados",
      peso: "personalizacao",
      historia: "Primeiro, os clientes que você já tem: eles vêm junto, ou você começa do zero.",
    });
    expect(SETUP_STEPS[1].key).toBe("voce");
  });
});

describe("useSaveSetupStep com marcas", () => {
  it("grava a etapa e as marcas, e segue para a próxima da lista", async () => {
    banco.progresso = { completed_steps: [], current_step: "dados" };
    const { wrapper } = montar();
    const { result } = renderHook(() => useSaveSetupStep(), { wrapper });

    await act(() => result.current.mutateAsync({ step: "dados", marcas: ["funil:planilha"] }));

    expect(banco.upserts).toHaveLength(1);
    expect(banco.upserts[0]).toMatchObject({
      org_id: ORG_ID,
      completed_steps: ["dados", "funil:planilha"],
      current_step: "voce",
    });
  });

  it("uma marca funil: nova troca a anterior", async () => {
    banco.progresso = { completed_steps: ["dados", "funil:planilha"], current_step: "voce" };
    const { wrapper } = montar();
    const { result } = renderHook(() => useSaveSetupStep(), { wrapper });

    await act(() => result.current.mutateAsync({ step: "dados", marcas: ["funil:mantido"] }));

    expect(banco.upserts[0].completed_steps).toEqual(["dados", "funil:mantido"]);
  });

  it("sem marcas, igual a antes: a marca do funil fica", async () => {
    banco.progresso = { completed_steps: ["dados", "funil:pipedrive"], current_step: "voce" };
    const { wrapper } = montar();
    const { result } = renderHook(() => useSaveSetupStep(), { wrapper });

    await act(() => result.current.mutateAsync({ step: "voce" }));

    expect(banco.upserts[0]).toMatchObject({
      completed_steps: ["dados", "funil:pipedrive", "voce"],
      current_step: "empresa",
    });
  });
});

describe("useSaveSetupStep, o cache e a leitura", () => {
  it("o cache já sai com a etapa e as marcas, sem esperar o refetch", async () => {
    banco.progresso = { completed_steps: ["voce"], current_step: "dados" };
    const { client, wrapper } = montar();
    client.setQueryData(["setup-progress", ORG_ID], { org_id: ORG_ID, ...banco.progresso });
    const { result } = renderHook(() => useSaveSetupStep(), { wrapper });

    await act(() => result.current.mutateAsync({ step: "dados", marcas: ["funil:planilha"] }));

    // Logo depois do mutateAsync: quem troca de tela (a conversa) lê as marcas daqui.
    expect(client.getQueryData(["setup-progress", ORG_ID])).toMatchObject({
      org_id: ORG_ID,
      completed_steps: ["voce", "dados", "funil:planilha"],
      current_step: "voce",
    });
    expect(client.getQueryState(["setup-progress", ORG_ID])?.isInvalidated).toBe(true);
  });

  it("se não der para ler o progresso, não grava nada (as etapas feitas não se perdem)", async () => {
    banco.progresso = { completed_steps: ["voce", "empresa", "canal"], current_step: "dados" };
    banco.erroLeitura = new Error("sem rede");
    const { wrapper } = montar();
    const { result } = renderHook(() => useSaveSetupStep(), { wrapper });

    await expect(act(() => result.current.mutateAsync({ step: "dados", marcas: ["funil:planilha"] }))).rejects.toThrow("sem rede");
    expect(banco.upserts).toHaveLength(0);
  });
});

describe("useSkipSetupStep", () => {
  it("pula, tira a etapa feita e escreve no cache antes do refetch; a marca do funil fica", async () => {
    banco.progresso = { completed_steps: ["dados", "funil:planilha", "voce"], current_step: "dados" };
    const { client, wrapper } = montar();
    client.setQueryData(["setup-progress", ORG_ID], { org_id: ORG_ID, ...banco.progresso });
    const { result } = renderHook(() => useSkipSetupStep(), { wrapper });

    await act(() => result.current.mutateAsync({ step: "dados" }));

    expect(banco.upserts[0]).toMatchObject({
      completed_steps: ["funil:planilha", "voce", "pulado:dados"],
      current_step: "voce",
    });
    expect(client.getQueryData(["setup-progress", ORG_ID])).toMatchObject({
      completed_steps: ["funil:planilha", "voce", "pulado:dados"],
      current_step: "voce",
    });
  });

  it("com limparMarcasDoFunil, as marcas funil: saem", async () => {
    banco.progresso = { completed_steps: ["funil:planilha", "funil:mantido", "voce"], current_step: "dados" };
    const { client, wrapper } = montar();
    client.setQueryData(["setup-progress", ORG_ID], { org_id: ORG_ID, ...banco.progresso });
    const { result } = renderHook(() => useSkipSetupStep(), { wrapper });

    await act(() => result.current.mutateAsync({ step: "dados", limparMarcasDoFunil: true }));

    expect(banco.upserts[0]).toMatchObject({ completed_steps: ["voce", "pulado:dados"], current_step: "voce" });
    expect(client.getQueryData(["setup-progress", ORG_ID])).toMatchObject({ completed_steps: ["voce", "pulado:dados"] });
  });

  it("se não der para ler o progresso, não grava nada", async () => {
    banco.progresso = { completed_steps: ["voce", "empresa"], current_step: "dados" };
    banco.erroLeitura = new Error("sem rede");
    const { wrapper } = montar();
    const { result } = renderHook(() => useSkipSetupStep(), { wrapper });

    await expect(act(() => result.current.mutateAsync({ step: "dados" }))).rejects.toThrow("sem rede");
    expect(banco.upserts).toHaveLength(0);
  });
});

describe("useResetSetup", () => {
  it("volta para os dados guardando só as marcas funil:, no banco e no cache", async () => {
    banco.progresso = {
      completed_steps: ["dados", "funil:rdstation", "voce", "empresa", "pulado:canal"],
      current_step: "voz",
    };
    const { client, wrapper } = montar();
    client.setQueryData(["setup-progress", ORG_ID], { org_id: ORG_ID, ...banco.progresso });
    const { result } = renderHook(() => useResetSetup(), { wrapper });

    await act(() => result.current.mutateAsync());

    expect(banco.upserts).toHaveLength(1);
    expect(banco.upserts[0]).toMatchObject({
      org_id: ORG_ID,
      completed_steps: ["funil:rdstation"],
      current_step: "dados",
    });
    expect(client.getQueryData(["setup-progress", ORG_ID])).toMatchObject({
      org_id: ORG_ID,
      completed_steps: ["funil:rdstation"],
      current_step: "dados",
    });
  });

  it("sem marca funil:, volta vazio", async () => {
    banco.progresso = { completed_steps: ["pulado:dados", "voce"], current_step: "empresa" };
    const { wrapper } = montar();
    const { result } = renderHook(() => useResetSetup(), { wrapper });

    await act(() => result.current.mutateAsync());

    expect(banco.upserts[0]).toMatchObject({ completed_steps: [], current_step: "dados" });
  });

  it("se não der para ler o progresso, não zera nada (a marca do funil não se perde)", async () => {
    banco.progresso = { completed_steps: ["dados", "funil:planilha"], current_step: "voce" };
    banco.erroLeitura = new Error("sem rede");
    const { wrapper } = montar();
    const { result } = renderHook(() => useResetSetup(), { wrapper });

    await expect(act(() => result.current.mutateAsync())).rejects.toThrow("sem rede");
    expect(banco.upserts).toHaveLength(0);
  });
});
