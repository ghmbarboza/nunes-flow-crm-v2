import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OnboardingSettings from "./OnboardingSettings";

const { navigate, mutateAsync, toast } = vi.hoisted(() => ({
  navigate: vi.fn(),
  mutateAsync: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
}));

vi.mock("sonner", () => ({ toast }));

vi.mock("@/hooks/useSetup", () => ({
  useResetSetup: () => ({ mutateAsync, isPending: false }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("OnboardingSettings", () => {
  it("reinicia o progresso do wizard e abre /setup ao refazer, sem aviso solto (a tela troca)", async () => {
    mutateAsync.mockResolvedValue(undefined);

    render(<OnboardingSettings />);
    fireEvent.click(screen.getByRole("button", { name: "Refazer os primeiros passos" }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(navigate).toHaveBeenCalledWith("/setup");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("falha ao refazer: avisa e fica na tela", async () => {
    mutateAsync.mockRejectedValue(new Error("Sem conexão."));
    render(<OnboardingSettings />);
    fireEvent.click(screen.getByTestId("onboarding-refazer"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Sem conexão."));
    expect(navigate).not.toHaveBeenCalled();
  });

  it("explica o Refazer com os primeiros passos na ordem nova", () => {
    render(<OnboardingSettings />);
    expect(
      screen.getByText(
        "Refazer reabre os primeiros passos na mesma ordem: a conversa sobre o negócio, o seu CRM, os seus dados, a atendente, o canal e o preparo. Nada é apagado e nada é importado de novo: os dados que já entraram aparecem no passo dos dados.",
      ),
    ).toBeInTheDocument();
  });

  it("é o miolo da seção: sem cartão próprio (sem cartão dentro de cartão)", () => {
    const { container } = render(<OnboardingSettings />);
    expect(container.querySelector("[data-recheio], .bg-card")).toBeNull();
  });
});
