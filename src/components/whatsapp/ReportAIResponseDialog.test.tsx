import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * CFG-10: só o admin muda o prompt da IA (a diagnose-ai-error recusa os
 * outros). Gerente e diretor abrem o diálogo e leem isso, sem chamar a function.
 */
const papel = vi.hoisted(() => ({ isAdmin: false }));
const diagnosticar = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAdmin: papel.isAdmin, profile: { crm_role: "gerente" } }) }));
vi.mock("@/hooks/useAIConfig", () => ({
  useAIConfig: () => ({ data: { system_prompt: "<guidelines>x</guidelines>" } }),
  useUpsertAIConfig: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useDiagnoseAI", async (original) => ({
  ...(await original<typeof import("@/hooks/useDiagnoseAI")>()),
  useDiagnoseAIError: () => diagnosticar,
}));

import { ReportAIResponseDialog } from "./ReportAIResponseDialog";

beforeEach(() => {
  diagnosticar.mutateAsync.mockReset();
  diagnosticar.mutateAsync.mockResolvedValue({ bloco: "guidelines", causa: "c", sugestao: "s", confianca: "baixa" });
});

describe("ReportAIResponseDialog", () => {
  it("quem não é admin lê que só o admin aplica a mudança, e nada é analisado", () => {
    papel.isAdmin = false;
    render(<ReportAIResponseDialog messageId="m1" onOpenChange={() => {}} />);
    expect(screen.getByTestId("report-so-admin").textContent).toContain("Só o administrador da empresa aplica mudanças");
    expect(screen.queryByTestId("report-analyze")).toBeNull();
    expect(screen.queryByTestId("report-apply")).toBeNull();
    expect(diagnosticar.mutateAsync).not.toHaveBeenCalled();
  });

  it("o admin analisa como antes", async () => {
    papel.isAdmin = true;
    render(<ReportAIResponseDialog messageId="m1" onOpenChange={() => {}} />);
    expect(screen.queryByTestId("report-so-admin")).toBeNull();
    fireEvent.click(screen.getByTestId("report-analyze"));
    expect(diagnosticar.mutateAsync).toHaveBeenCalledWith({ messageId: "m1", categoria: "informacao_incorreta", descricao: "" });
    expect(await screen.findByTestId("report-apply")).toBeTruthy();
  });
});
