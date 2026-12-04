import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import PrimeirosPassosSettings from "./PrimeirosPassosSettings";
import { s } from "./primeiros-passos/estilos";

const h = vi.hoisted(() => ({ planejando: false }));

// As seções têm conteúdo próprio, com testes próprios: aqui só a moldura da página. O de
// O seu CRM marca `data-planejando` como o de verdade, com o planejador aberto.
vi.mock("./SeuCRMSettings", () => ({
  default: () => <div data-testid="conteudo-seu-crm" data-planejando={h.planejando ? "" : undefined} />,
}));
vi.mock("./OnboardingSettings", () => ({ default: () => <div data-testid="conteudo-onboarding" /> }));
vi.mock("./KitInicialSettings", () => ({ default: () => <div data-testid="conteudo-kit" /> }));
vi.mock("./DemonstrationSettings", () => ({ default: () => <div data-testid="conteudo-demonstracao" /> }));

function montar() {
  return render(
    <MemoryRouter>
      <PrimeirosPassosSettings />
    </MemoryRouter>,
  );
}

describe("PrimeirosPassosSettings", () => {
  it("os títulos das seções são h2: o h1 é o do item, na moldura", () => {
    montar();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "O seu CRM",
      "Refazer os primeiros passos",
      "Kit inicial",
      "Extras da atendente",
      "Dados de demonstração",
    ]);
  });

  it("as seções e as âncoras #kit e #demonstracao ficam", () => {
    const { container } = montar();
    for (const id of ["seu-crm", "onboarding", "kit", "extras", "demonstracao"]) {
      expect(screen.getByTestId(`settings-secao-${id}`)).toBeInTheDocument();
    }
    const demonstracao = container.querySelector("#demonstracao");
    expect(demonstracao).toBe(screen.getByTestId("settings-secao-demonstracao"));
    expect(within(demonstracao as HTMLElement).getByTestId("conteudo-demonstracao")).toBeInTheDocument();
    const kit = container.querySelector("#kit");
    expect(kit).toBe(screen.getByTestId("settings-secao-kit"));
    expect(within(kit as HTMLElement).getByTestId("conteudo-kit")).toBeInTheDocument();
  });

  it("cada seção é um cartão do kit com o título h2 que a nomeia, sem cartão dentro", () => {
    montar();
    for (const [id, titulo] of [
      ["seu-crm", "O seu CRM"],
      ["onboarding", "Refazer os primeiros passos"],
      ["kit", "Kit inicial"],
      ["extras", "Extras da atendente"],
      ["demonstracao", "Dados de demonstração"],
    ]) {
      const secao = screen.getByTestId(`settings-secao-${id}`);
      expect(secao.tagName).toBe("SECTION");
      expect(secao).toHaveAttribute("data-tom", "branco");
      expect(secao).toHaveAccessibleName(titulo);
      expect(within(secao).getByRole("heading", { level: 2 })).toHaveTextContent(titulo);
      expect(secao.querySelector("[data-recheio]")).toBeNull();
    }
  });

  it("com o planejador aberto, só O seu CRM deixa de ser caixa (o planejador tem os cartões dele)", () => {
    const semCaixa = `.${s.secaoDoCrm}:has([data-planejando])`;
    const ids = ["seu-crm", "onboarding", "kit", "extras", "demonstracao"];
    h.planejando = false;
    const { unmount } = montar();
    for (const id of ids) expect(screen.getByTestId(`settings-secao-${id}`).matches(semCaixa)).toBe(false);
    unmount();

    h.planejando = true;
    try {
      montar();
      for (const id of ids) {
        expect(screen.getByTestId(`settings-secao-${id}`).matches(semCaixa), id).toBe(id === "seu-crm");
      }
    } finally {
      h.planejando = false;
    }
  });

  it("a página não tem travessão", () => {
    const { container } = montar();
    expect(container.textContent).not.toMatch(/[–—]/);
  });

  it("os extras são links, com retorno no hover, e sem travessão", () => {
    montar();
    const extras = screen.getByTestId("settings-extras");
    const voz = within(extras).getByRole("link", { name: "Voz da atendente" });
    const gmail = within(extras).getByRole("link", { name: "E-mails do Gmail" });
    expect(voz).toHaveAttribute("href", "/settings/ia#voz-da-agente");
    expect(gmail).toHaveAttribute("href", "/settings/integrations");
    for (const link of [voz, gmail]) expect(link.className).toContain("hover:decoration-2");
    expect(within(extras).queryByRole("button")).not.toBeInTheDocument();
    expect(extras.textContent).not.toMatch(/[–—]/);
    expect(extras).toHaveTextContent("Voz da atendente: responder em áudio pelo ElevenLabs, em Configurações › IA.");
  });
});
