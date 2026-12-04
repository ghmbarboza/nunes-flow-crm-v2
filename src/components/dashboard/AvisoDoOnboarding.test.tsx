import type { CSSProperties } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AvisoDoOnboarding, TEXTOS_DO_AVISO_DO_ONBOARDING } from "./AvisoDoOnboarding";

// O aviso do onboarding que não terminou (docs/spec-onboarding-aviso-e-passos.md, T2).

const auth = { isAdmin: true as boolean | undefined, role: "admin" as string };
const org = { data: undefined as { setup_completed: boolean | null } | null | undefined };
const progresso = {
  data: undefined as { completed_steps: string[]; current_step: string | null } | null | undefined,
  error: null as Error | null,
};
const lerOrganizacao = vi.fn(() => org);
const lerProgresso = vi.fn(() => progresso);

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/hooks/useSetup", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useSetup")>()),
  useOrganization: () => lerOrganizacao(),
  useSetupProgress: () => lerProgresso(),
}));

const NEGOCIO = ["voce", "empresa", "publico"];
const MODELO = ["pipeline", "modelo"];

function renderizar() {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <Routes>
        <Route path="/dashboard" element={<AvisoDoOnboarding />} />
        <Route path="/setup" element={<p>Tela do onboarding</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  auth.isAdmin = true;
  auth.role = "admin";
  org.data = { setup_completed: false };
  progresso.data = { completed_steps: [...NEGOCIO, ...MODELO], current_step: "canal" };
  progresso.error = null;
  lerOrganizacao.mockClear();
  lerProgresso.mockClear();
});

describe("AvisoDoOnboarding", () => {
  it("admin com o onboarding aberto: título, o passo onde parou e o botão", () => {
    renderizar();
    const aviso = screen.getByTestId("aviso-onboarding");
    expect(aviso).toHaveTextContent(TEXTOS_DO_AVISO_DO_ONBOARDING.titulo);
    expect(aviso).toHaveTextContent("Você parou no passo 4 de 7: Seus dados.");
    expect(screen.getByRole("link", { name: "Continuar configuração" })).toHaveAttribute("href", "/setup");
  });

  it("setup_completed nulo também conta como aberto", () => {
    org.data = { setup_completed: null };
    renderizar();
    expect(screen.getByTestId("aviso-onboarding")).toBeInTheDocument();
  });

  it("a frase acompanha o progresso: nada respondido é o passo 1, tudo fechado é o 7", () => {
    progresso.data = { completed_steps: [], current_step: "voce" };
    const { unmount } = renderizar();
    expect(screen.getByTestId("aviso-onboarding")).toHaveTextContent("Você parou no passo 1 de 7: Assistente.");
    unmount();

    progresso.data = { completed_steps: [...NEGOCIO, ...MODELO, "dados", "ia", "canal"], current_step: "voz" };
    renderizar();
    expect(screen.getByTestId("aviso-onboarding")).toHaveTextContent("Você parou no passo 7 de 7: Plataforma.");
  });

  it("progresso nulo vale como vazio: passo 1", () => {
    progresso.data = null;
    renderizar();
    expect(screen.getByTestId("aviso-onboarding")).toHaveTextContent("Você parou no passo 1 de 7: Assistente.");
  });

  it("o botão leva a /setup", () => {
    renderizar();
    fireEvent.click(screen.getByRole("link", { name: "Continuar configuração" }));
    expect(screen.getByText("Tela do onboarding")).toBeInTheDocument();
  });

  it("não aparece para o membro, sem nenhuma consulta", () => {
    auth.isAdmin = false;
    auth.role = "member";
    renderizar();
    expect(screen.queryByTestId("aviso-onboarding")).not.toBeInTheDocument();
    expect(lerOrganizacao).not.toHaveBeenCalled();
    expect(lerProgresso).not.toHaveBeenCalled();
  });

  it("sem isAdmin (ainda carregando o perfil), não consulta nada", () => {
    auth.isAdmin = undefined;
    renderizar();
    expect(screen.queryByTestId("aviso-onboarding")).not.toBeInTheDocument();
    expect(lerOrganizacao).not.toHaveBeenCalled();
    expect(lerProgresso).not.toHaveBeenCalled();
  });

  it("onboarding concluído: não aparece, e o progresso nem é lido (ler cria a linha)", () => {
    org.data = { setup_completed: true };
    renderizar();
    expect(screen.queryByTestId("aviso-onboarding")).not.toBeInTheDocument();
    expect(lerOrganizacao).toHaveBeenCalled();
    expect(lerProgresso).not.toHaveBeenCalled();
  });

  it("organização carregando: nada aparece, e o progresso não é lido", () => {
    org.data = undefined;
    renderizar();
    expect(screen.queryByTestId("aviso-onboarding")).not.toBeInTheDocument();
    expect(lerProgresso).not.toHaveBeenCalled();
  });

  it("progresso carregando: nada aparece", () => {
    progresso.data = undefined;
    renderizar();
    expect(lerProgresso).toHaveBeenCalled();
    expect(screen.queryByTestId("aviso-onboarding")).not.toBeInTheDocument();
  });

  it("erro ao ler o progresso: aparece com título e botão, sem a frase do passo", () => {
    progresso.data = undefined;
    progresso.error = new Error("falhou");
    renderizar();
    const aviso = screen.getByTestId("aviso-onboarding");
    expect(aviso).toHaveTextContent(TEXTOS_DO_AVISO_DO_ONBOARDING.titulo);
    expect(aviso).not.toHaveTextContent(/Você parou/);
    expect(screen.getByRole("link", { name: "Continuar configuração" })).toHaveAttribute("href", "/setup");
  });

  it("dado e erro juntos: a frase continua", () => {
    // No react-query v5, a releitura que falha guarda o dado de antes e preenche o erro.
    progresso.error = new Error("a releitura falhou");
    renderizar();
    expect(screen.getByTestId("aviso-onboarding")).toHaveTextContent("Você parou no passo 4 de 7: Seus dados.");
  });

  it("entra com a coreografia da tela, na ordem que o Dashboard passa", () => {
    render(
      <MemoryRouter>
        <AvisoDoOnboarding style={{ "--via-ordem": 1 } as CSSProperties} />
      </MemoryRouter>,
    );
    const aviso = screen.getByTestId("aviso-onboarding");
    expect(aviso).toHaveAttribute("data-entrada");
    expect(aviso.style.getPropertyValue("--via-ordem")).toBe("1");
  });

  it("fica fora da impressão e não tem botão de fechar", () => {
    renderizar();
    expect(screen.getByTestId("aviso-onboarding")).toHaveAttribute("data-sem-impressao");
    expect(screen.queryByRole("button", { name: "Dispensar aviso" })).not.toBeInTheDocument();
  });
});
