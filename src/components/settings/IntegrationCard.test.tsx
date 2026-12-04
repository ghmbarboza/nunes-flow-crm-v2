import { fireEvent, render, screen, within } from "@testing-library/react";
import { Plug } from "lucide-react";
import { describe, expect, it } from "vitest";
import { IntegrationCard } from "./IntegrationCard";

function montar() {
  return render(
    <IntegrationCard
      icon={Plug}
      title="Calendário: Nylas (Google Calendar e Outlook)"
      purpose="Cada pessoa conecta o próprio calendário."
      recomendacao="recomendado"
      status="pendente"
      statusLabel="Chave salva, voz desativada"
      testId="integration-x"
    >
      <p>Conteúdo do cartão</p>
    </IntegrationCard>,
  );
}

const classes = (el: Element) => (el.getAttribute("class") ?? "").split(/\s+/);

describe("IntegrationCard: o cabeçalho", () => {
  // Em 1280 o cartão fica em duas colunas (~490 px): com `min-w-0` o nome encolhia
  // até sumir para os selos caberem. O jsdom não mede, então a trava é a classe.
  it("o nome não encolhe a zero: tem largura mínima e os selos descem quando não cabem", () => {
    montar();
    const nome = screen.getByTestId("integration-x-nome");
    expect(classes(nome)).toContain("min-w-[min(100%,14rem)]");
    expect(classes(nome)).toContain("flex-[1_1_14rem]");
    expect(classes(nome)).not.toContain("min-w-0");
    expect(nome).toHaveTextContent("Calendário: Nylas (Google Calendar e Outlook)");
    expect(nome).toHaveTextContent("Cada pessoa conecta o próprio calendário.");

    // Nome e selos dividem uma linha que quebra: os selos vão para baixo, não por cima.
    const selos = screen.getByTestId("integration-x-selos");
    expect(classes(selos.parentElement!)).toContain("sm:flex-wrap");
    expect(within(selos).getByText("Recomendado")).toBeInTheDocument();
    expect(within(selos).getByText("Chave salva, voz desativada")).toBeInTheDocument();
  });

  it("no celular (abaixo de sm), os selos ficam numa linha própria, de ponta a ponta do cartão", () => {
    montar();
    // Na coluna do nome (uns 180 px em 390), "Recomendado" e "Não configurado" não cabiam
    // juntos e quebravam um por linha. Abaixo de sm, o gatilho é uma grade de 3 colunas: o
    // ícone, o nome e a seta na 1ª linha, e os selos ocupando as 3 colunas na 2ª.
    const gatilho = screen.getByTestId("integration-x-toggle");
    expect(classes(gatilho)).toEqual(expect.arrayContaining(["grid", "grid-cols-[auto_minmax(0,1fr)_auto]", "sm:flex"]));
    const selos = screen.getByTestId("integration-x-selos");
    expect(classes(selos.parentElement!)).toEqual(expect.arrayContaining(["contents", "sm:flex"]));
    expect(selos.parentElement!.parentElement).toBe(gatilho);
    expect(classes(selos)).toEqual(expect.arrayContaining(["col-span-full", "row-start-2", "flex-wrap"]));
    expect(classes(gatilho.lastElementChild!)).toEqual(expect.arrayContaining(["col-start-3", "row-start-1"]));
  });

  it("os selos aparecem uma vez só (sem a linha repetida do celular)", () => {
    montar();
    expect(screen.getAllByText("Recomendado")).toHaveLength(1);
    expect(screen.getAllByTestId("status-pendente")).toHaveLength(1);
  });

  it("a linha do cartão tem retorno no hover e no foco", () => {
    montar();
    const gatilho = screen.getByTestId("integration-x-toggle");
    expect(classes(gatilho)).toContain("hover:bg-[var(--via-canvas)]");
    expect(classes(gatilho)).toContain("focus-visible:[box-shadow:var(--via-anel)]");
  });

  it("abre e fecha pela linha", () => {
    montar();
    expect(screen.queryByText("Conteúdo do cartão")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("integration-x-toggle"));
    expect(screen.getByText("Conteúdo do cartão")).toBeInTheDocument();
  });
});

describe("IntegrationCard: os selos do kit", () => {
  it("a relevância é um Selo (fato) e o status é um Estado (texto e ícone), no tom do status", () => {
    montar();
    const selos = screen.getByTestId("integration-x-selos");
    expect(within(selos).getByText("Recomendado")).toHaveAttribute("data-variante", "fato");
    const status = screen.getByTestId("status-pendente");
    expect(status.querySelector("[data-tom]")).toHaveAttribute("data-tom", "atencao");
    expect(status).toHaveTextContent("Chave salva, voz desativada");
  });

  it("configurado é sucesso; não configurado é neutro", () => {
    const { rerender } = render(
      <IntegrationCard icon={Plug} title="A" purpose="B" recomendacao="opcional" status="ok" statusLabel="Configurado" testId="integration-y">
        <p>x</p>
      </IntegrationCard>,
    );
    const tom = () => screen.getByTestId("integration-y-selos").querySelector("[data-tom]");
    expect(tom()).toHaveAttribute("data-tom", "sucesso");
    rerender(
      <IntegrationCard icon={Plug} title="A" purpose="B" recomendacao="opcional" status="ausente" statusLabel="Não configurado" testId="integration-y">
        <p>x</p>
      </IntegrationCard>,
    );
    expect(tom()).toHaveAttribute("data-tom", "neutro");
    expect(screen.queryByTestId("status-pendente")).toBeNull();
  });
});

describe("IntegrationCard: o nível do título e a largura", () => {
  it("o gatilho fica dentro de um h2: entre o h1 da página e os h3 de dentro, sem pular nível", () => {
    montar();
    const titulo = screen.getByRole("heading", { level: 2 });
    expect(titulo).toHaveAttribute("data-testid", "integration-x-titulo");
    expect(titulo).toContainElement(screen.getByTestId("integration-x-toggle"));
    expect(titulo).toHaveTextContent("Calendário: Nylas (Google Calendar e Outlook)");
  });

  it("o título e o botão se chamam só pelo nome; o propósito e os selos são a descrição", () => {
    montar();
    expect(screen.getByRole("heading", { level: 2, name: "Calendário: Nylas (Google Calendar e Outlook)" })).toBeInTheDocument();
    const botao = screen.getByTestId("integration-x-toggle");
    expect(botao).toHaveAccessibleName("Calendário: Nylas (Google Calendar e Outlook)");
    expect(botao).toHaveAccessibleDescription(/Cada pessoa conecta o próprio calendário\..*Recomendado.*Chave salva, voz desativada/);
  });

  it("o h2 do cartão não usa a letra dos títulos grandes", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const css = readFileSync(resolve(__dirname, "integracoes/Integracoes.module.css"), "utf8");
    expect(css).toMatch(/\.cabecalho \{\s*margin: 0;\s*font: inherit;\s*letter-spacing: normal;/);
    montar();
    expect(screen.getByRole("heading", { level: 2 }).className).toMatch(/cabecalho/);
  });

  it("o cartão não soma o respiro do via-card ao do cabeçalho", () => {
    montar();
    expect(screen.getByTestId("integration-x").className.split(" ")).toEqual(expect.arrayContaining(["via-card", "p-0"]));
  });

  it("só o cartão marcado como inteiro ocupa a largura toda da grade", () => {
    montar();
    expect(screen.getByTestId("integration-x")).not.toHaveAttribute("data-inteira");
    render(
      <IntegrationCard icon={Plug} title="ERP" purpose="B" recomendacao="opcional" status="ok" statusLabel="Ativo" inteira testId="integration-z">
        <p>x</p>
      </IntegrationCard>,
    );
    const inteiro = screen.getByTestId("integration-z");
    expect(inteiro).toHaveAttribute("data-inteira", "true");
    expect(inteiro.className).toMatch(/inteira/);
  });
});
