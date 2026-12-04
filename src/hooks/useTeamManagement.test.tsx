import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { useTeamManagement } from "./useTeamManagement";

const banco = vi.hoisted(() => ({
  invoke: vi.fn(),
  update: vi.fn(),
  insert: vi.fn(),
  delete: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "eu" } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: banco.invoke },
    from: () => ({
      select: () => ({ order: () => Promise.resolve({ data: [], error: null }), then: (r: (v: unknown) => unknown) => r({ data: [], error: null }) }),
      update: banco.update,
      insert: banco.insert,
      delete: banco.delete,
    }),
  },
}));

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return renderHook(() => useTeamManagement(), { wrapper });
}

beforeEach(() => {
  banco.invoke.mockReset();
  banco.invoke.mockResolvedValue({ data: { ok: true }, error: null });
  banco.update.mockReset();
  banco.insert.mockReset();
  banco.delete.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
});

describe("useTeamManagement: mudanças passam pela function equipe", () => {
  it.each([
    ["approveMember", "u2", { acao: "aprovar", user_id: "u2" }, "Usuário aprovado"],
    ["rejectMember", "u2", { acao: "rejeitar", user_id: "u2" }, "Usuário rejeitado"],
    ["deactivateMember", "u2", { acao: "desativar", user_id: "u2" }, "Usuário desativado"],
    ["reactivateMember", "u2", { acao: "reativar", user_id: "u2" }, "Usuário reativado"],
    ["changeRole", { userId: "u2", newRole: "admin" }, { acao: "trocar_papel", user_id: "u2", papel: "admin" }, "Papel atualizado"],
    ["setAssignedChannels", { userId: "u2", channels: ["c1"] }, { acao: "canais", user_id: "u2", canais: ["c1"] }, "Canais atualizados"],
  ] as const)("%s chama equipe com o corpo do contrato", async (nome, arg, corpo, aviso) => {
    const { result } = montar();
    await act(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (result.current[nome] as any).mutateAsync(arg);
    });
    expect(banco.invoke).toHaveBeenCalledWith("equipe", { body: corpo });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(aviso));
    expect(banco.update).not.toHaveBeenCalled();
    expect(banco.insert).not.toHaveBeenCalled();
    expect(banco.delete).not.toHaveBeenCalled();
  });

  it("mostra a mensagem do servidor quando a function recusa", async () => {
    const resposta = new Response(JSON.stringify({ error: "Você é o único administrador. Promova outra pessoa antes de mudar o seu papel." }), { status: 403 });
    banco.invoke.mockResolvedValue({ data: null, error: new FunctionsHttpError(resposta) });
    const { result } = montar();
    await act(async () => {
      await result.current.changeRole.mutateAsync({ userId: "eu", newRole: "member" }).catch(() => undefined);
    });
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Você é o único administrador. Promova outra pessoa antes de mudar o seu papel."),
    );
  });

  it("não chama a function para desativar a própria conta", async () => {
    const { result } = montar();
    await act(async () => {
      await result.current.deactivateMember.mutateAsync("eu").catch(() => undefined);
    });
    expect(banco.invoke).not.toHaveBeenCalled();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Você não pode desativar sua própria conta."));
  });
});
