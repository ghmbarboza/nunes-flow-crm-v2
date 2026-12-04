import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "./SettingsPage";

const auth = { isAdmin: true };
const imports = { data: [] as unknown[] | undefined, isLoading: false };
const motor = { estado: { fase: "parada" } as { fase: string } };

vi.mock("@/components/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/hooks/useImportacao", () => ({ useImports: () => imports }));
vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({ useImportacaoEmSegundoPlano: () => motor }));

// Os itens em si não são deste teste: só a frase de cima da Importação e as seções de Primeiros passos.
const { vazio } = vi.hoisted(() => ({ vazio: () => ({ default: () => null }) }));
vi.mock("@/components/settings/PerfilSettings", vazio);
vi.mock("@/components/settings/EmpresaSettings", vazio);
vi.mock("@/components/settings/SecuritySettings", vazio);
vi.mock("@/components/settings/IntegrationsTab", vazio);
vi.mock("@/components/settings/AutomationsTab", vazio);
vi.mock("@/components/settings/EquipeSettings", vazio);
vi.mock("@/components/settings/DemonstrationSettings", vazio);
vi.mock("@/components/settings/OnboardingSettings", vazio);
vi.mock("@/components/settings/SeuCRMSettings", vazio);
vi.mock("@/components/settings/KitInicialSettings", vazio);
vi.mock("@/components/settings/AISettings", vazio);
vi.mock("@/components/settings/NotificationsTab", vazio);
vi.mock("@/components/settings/CaptureFormsSettings", vazio);
vi.mock("@/components/settings/EmailSettings", vazio);
vi.mock("@/components/settings/ApiSettings", vazio);
vi.mock("@/components/settings/ImportSettings", vazio);
vi.mock("@/components/settings/AgendaSettings", vazio);
vi.mock("@/components/settings/AtendimentoSettings", vazio);
vi.mock("@/pages/CampaignsPage", vazio);
vi.mock("@/pages/LibraryPage", vazio);

// Com os nomes do seletor de hoje (Histórico, Planilha, Outro CRM e Conversas), e com verbo.
const COM_IMPORTACAO =
  "Em Histórico, veja o que entrou em cada importação, com os erros e o desfazer. Para trazer mais, use Planilha, Outro CRM ou Conversas.";

function abrir(caminho: string) {
  return render(
    <MemoryRouter initialEntries={[caminho]}>
      <SettingsPage />
    </MemoryRouter>,
  );
}

describe("SettingsPage: Importação e Refazer", () => {
  beforeEach(() => {
    auth.isAdmin = true;
    imports.data = [];
    imports.isLoading = false;
    motor.estado = { fase: "parada" };
  });

  it("Importação sem importação: sem a frase de cima (a descrição fica no cartão da entrada)", () => {
    abrir("/settings/importacao");
    expect(screen.getByRole("heading", { level: 1, name: "Importação" })).toBeInTheDocument();
    expect(screen.queryByText(COM_IMPORTACAO)).not.toBeInTheDocument();
  });

  it("Importação com importação: a frase aponta o histórico e as duas formas de trazer mais", () => {
    imports.data = [{ status: "done", stats: { created: 10, updated: 0 } }];
    abrir("/settings/importacao");
    expect(screen.getByText(COM_IMPORTACAO)).toBeInTheDocument();
  });

  it("Importação só desfeita: sem a frase", () => {
    imports.data = [{ status: "undone", stats: { created: 10 } }];
    abrir("/settings/importacao");
    expect(screen.queryByText(COM_IMPORTACAO)).not.toBeInTheDocument();
  });

  it("Importação rodando nesta aba: a frase", () => {
    motor.estado = { fase: "rodando" };
    abrir("/settings/importacao");
    expect(screen.getByText(COM_IMPORTACAO)).toBeInTheDocument();
  });

  it("Primeiros passos: título e sub do Refazer", () => {
    abrir("/settings/inicio");
    const secao = screen.getByTestId("settings-secao-onboarding");
    expect(secao).toHaveTextContent("Refazer os primeiros passos");
    expect(secao).toHaveTextContent("Reabre do começo, já sabendo o que você contou.");
  });

  it("Primeiros passos: a seção O seu CRM vem antes do Refazer, e o cartão da entrada fala dela", () => {
    const { unmount } = abrir("/settings/inicio");
    const seuCrm = screen.getByTestId("settings-secao-seu-crm");
    expect(seuCrm).toHaveTextContent("O seu CRM");
    expect(seuCrm).toHaveTextContent("Para que a empresa usa o CRM, as áreas do menu e a tela que abre primeiro.");
    const refazer = screen.getByTestId("settings-secao-onboarding");
    expect(seuCrm.compareDocumentPosition(refazer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    abrir("/settings");
    expect(screen.getByRole("link", { name: "Primeiros passos" })).toHaveAccessibleDescription(/^Ajuste o seu CRM/);
  });

  it("Primeiros passos não existe para quem não é admin (nem O seu CRM)", () => {
    auth.isAdmin = false;
    abrir("/settings/inicio");
    expect(screen.queryByTestId("settings-secao-seu-crm")).not.toBeInTheDocument();
  });
});
