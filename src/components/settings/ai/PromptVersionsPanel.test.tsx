import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const versoes = vi.hoisted(() => [
  { id: "v3", version: 3, notes: "Assistente: Mais objetiva no WhatsApp (editada antes de aplicar)", system_prompt: "c", created_at: "2026-11-18T15:00:00Z", created_by: null },
  { id: "v2", version: 2, notes: "Antes do assistente", system_prompt: "b", created_at: "2026-11-18T14:00:00Z", created_by: null },
  { id: "v1", version: 1, notes: null, system_prompt: "a", created_at: "2026-11-17T14:00:00Z", created_by: null },
]);
vi.mock("@/hooks/useAIConfig", () => ({
  usePromptVersions: () => ({ data: versoes, isLoading: false }),
  useRevertPromptVersion: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useOrgMembers", () => ({ useOrgMemberNames: () => new Map() }));

import { PromptVersionsPanel } from "./PromptVersionsPanel";

const item = (versao: number) => screen.getByText(`Versão ${versao}`, { exact: false }).closest("li")!;

describe("PromptVersionsPanel", () => {
  it("a versão aplicada pelo assistente mostra o selo e o resto da nota", () => {
    render(<PromptVersionsPanel />);
    const v3 = item(3);
    expect(within(v3).getByTestId("versao-selo-assistente")).toHaveTextContent("Assistente");
    expect(within(v3).getByText("Mais objetiva no WhatsApp (editada antes de aplicar)")).toBeInTheDocument();
    expect(v3).not.toHaveTextContent("Assistente: ");
  });

  it("o resumo fica numa linha própria, abaixo de 'Versão N' e do selo", () => {
    render(<PromptVersionsPanel />);
    const v3 = item(3);
    const titulo = within(v3).getByText("Versão 3", { exact: false });
    const nota = within(v3).getByTestId("versao-nota");
    expect(nota).toHaveTextContent("Mais objetiva no WhatsApp (editada antes de aplicar)");
    expect(titulo).not.toContainElement(nota);
    expect(titulo).toContainElement(within(v3).getByTestId("versao-selo-assistente"));
    expect(nota.tagName).toBe("P");
    // A nota vem depois do título, como irmã dele.
    expect(titulo.compareDocumentPosition(nota) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(titulo.parentElement).toBe(nota.parentElement);
  });

  it("as outras versões não ganham o selo e mostram a nota como está", () => {
    render(<PromptVersionsPanel />);
    expect(within(item(2)).queryByTestId("versao-selo-assistente")).toBeNull();
    expect(within(item(2)).getByText("Antes do assistente")).toBeInTheDocument();
    expect(within(item(1)).queryByTestId("versao-selo-assistente")).toBeNull();
    expect(screen.getAllByTestId("versao-selo-assistente")).toHaveLength(1);
  });
});

describe("PromptVersionsPanel: o nome do botão começa pelo texto visível", () => {
  it("'Voltar a esta, versão N' (quem usa comando de voz diz o que vê)", () => {
    render(<PromptVersionsPanel />);
    const botao = within(item(2)).getByRole("button", { name: "Voltar a esta, versão 2" });
    expect(botao).toHaveTextContent("Voltar a esta");
    expect(botao.getAttribute("aria-label")?.startsWith(botao.textContent ?? "")).toBe(true);
  });
});
