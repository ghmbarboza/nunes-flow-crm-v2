import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bloco, lerCss } from "@/test/css";
import { formatDateTime, quandoComHora } from "@/lib/format";

/**
 * Regras: a lista das automações na Tabela, com o "..." da linha; o "Ativa" avisa quando a
 * gravação falha (INT-24); excluir pede confirmação no `Confirmar`; salvar destaca a linha;
 * o histórico com a data das listas e o erro longo quebrando em vez de empurrar a tabela.
 */
const banco = vi.hoisted(() => ({
  automacoes: [] as unknown[],
  logs: [] as unknown[],
  alternar: vi.fn(),
  excluir: vi.fn(),
}));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/hooks/useAutomations", async (original) => ({
  ...(await original<typeof import("@/hooks/useAutomations")>()),
  useAutomations: () => ({ data: banco.automacoes, isLoading: false, error: null }),
  useAutomationLogs: (id: string | null) => ({ data: id ? banco.logs : [], isLoading: false }),
  useToggleAutomation: () => ({ mutate: banco.alternar }),
  useDeleteAutomation: () => ({ mutateAsync: banco.excluir, isPending: false }),
}));
// O construtor tem o teste dele: aqui só o que a lista recebe ao salvar.
vi.mock("@/components/automations/AutomationBuilderDialog", () => ({
  AutomationBuilderDialog: (p: { open: boolean; aoSalvar?: (s: { id?: string; nome: string }) => void; onOpenChange: (o: boolean) => void }) =>
    p.open ? (
      <button type="button" onClick={() => { p.aoSalvar?.({ nome: "Lead novo" }); p.onOpenChange(false); }}>
        salvar de mentira
      </button>
    ) : null,
}));

import AutomationsSettings from "./AutomationsSettings";

const auto = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, description: null, is_active: true, run_count: 3, error_count: 0,
  trigger: { type: "contact_created" }, conditions: [], actions: [{ type: "send_email", params: { template_id: "t" } }],
  ...extra,
});

function abrir() {
  return render(
    <MemoryRouter>
      <AutomationsSettings />
    </MemoryRouter>,
  );
}

async function escolherNoMenu(rotuloDoMenu: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: rotuloDoMenu }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

beforeEach(() => {
  banco.automacoes = [auto("a-1", "Boas-vindas"), auto("a-2", "Lead novo", { is_active: false, actions: [] })];
  banco.logs = [];
  banco.alternar.mockReset();
  banco.excluir.mockReset();
  avisos.success.mockReset();
  avisos.error.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("Regras: a lista", () => {
  it("a Tabela com o gatilho, as ações no plural certo e o h2 da seção", () => {
    abrir();
    expect(screen.getByRole("heading", { level: 2, name: "Regras de gatilho e ação" })).toBeInTheDocument();
    const tabela = screen.getByRole("table", { name: "Automações" });
    const linhas = within(tabela).getAllByTestId("automation-row");
    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toHaveTextContent("Novo contato criado");
    expect(linhas[0]).toHaveTextContent("1 ação");
    expect(linhas[1]).toHaveTextContent("0 ações");
    expect(tabela.textContent).not.toMatch(/\(ões\)|[—–]/);
    expect(screen.getByRole("button", { name: "Ações para Boas-vindas" })).toBeInTheDocument();
  });

  it("o Ativa avisa quando a gravação falha (INT-24)", () => {
    banco.alternar.mockImplementation((_vars: unknown, opcoes: { onError: (e: Error) => void }) => opcoes.onError(new Error("rede")));
    abrir();
    fireEvent.click(screen.getByRole("switch", { name: "Ativar a automação Boas-vindas" }));
    expect(banco.alternar).toHaveBeenCalledWith({ id: "a-1", is_active: false }, expect.anything());
    expect(avisos.error).toHaveBeenCalledWith('Não foi possível desligar a automação "Boas-vindas". Tente de novo.');

    fireEvent.click(screen.getByRole("switch", { name: "Ativar a automação Lead novo" }));
    expect(avisos.error).toHaveBeenLastCalledWith('Não foi possível ligar a automação "Lead novo". Tente de novo.');
  });

  it("salvar no construtor destaca a linha salva, sem aviso de sucesso", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Nova automação" }));
    fireEvent.click(screen.getByRole("button", { name: "salvar de mentira" }));
    const linha = screen.getAllByTestId("automation-row").find((l) => l.getAttribute("data-nome") === "Lead novo")!;
    await waitFor(() => expect(linha.className).toMatch(/linhaDestaque/));
    expect(avisos.success).not.toHaveBeenCalled();
  });
});

describe("Regras: excluir pede confirmação", () => {
  it("Voltar não exclui; Excluir automação exclui, sem aviso de sucesso", async () => {
    banco.excluir.mockResolvedValue(undefined);
    abrir();
    await escolherNoMenu("Ações para Boas-vindas", "Excluir");
    const pergunta = await screen.findByTestId("automation-excluir-confirmar");
    expect(pergunta).toHaveTextContent("Excluir esta automação?");
    expect(pergunta).toHaveTextContent("Boas-vindas");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    expect(banco.excluir).not.toHaveBeenCalled();

    await escolherNoMenu("Ações para Boas-vindas", "Excluir");
    await act(async () => {
      fireEvent.click(await screen.findByTestId("automation-excluir-confirmar-sim"));
    });
    expect(banco.excluir).toHaveBeenCalledWith("a-1");
    await waitFor(() => expect(screen.queryByTestId("automation-excluir-confirmar")).not.toBeInTheDocument());
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("a falha ao excluir avisa e a pergunta fica aberta", async () => {
    banco.excluir.mockRejectedValue(new Error("Sem conexão."));
    abrir();
    await escolherNoMenu("Ações para Boas-vindas", "Excluir");
    await act(async () => {
      fireEvent.click(await screen.findByTestId("automation-excluir-confirmar-sim"));
    });
    expect(avisos.error).toHaveBeenCalledWith("Sem conexão.");
    expect(screen.getByTestId("automation-excluir-confirmar")).toBeInTheDocument();
  });
});

describe("Regras: o histórico da automação", () => {
  const ERRO_LONGO =
    "O provedor de e-mail recusou o envio: https://api.exemplo.com/v1/mensagens/0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c retornou 422 com o corpo inteiro da resposta";

  it("a data das listas (o dia de Brasília) e o erro longo na célula que quebra, com o texto inteiro no title", async () => {
    const quando = "2026-03-05T17:30:00Z";
    banco.logs = [
      { id: "l-1", ran_at: quando, status: "error", error_msg: ERRO_LONGO },
      { id: "l-2", ran_at: "2026-03-04T12:00:00Z", status: "success", error_msg: null },
    ];
    abrir();
    await escolherNoMenu("Ações para Boas-vindas", "Ver histórico");
    const tabela = await screen.findByRole("table", { name: "Execuções da automação" });
    const [comErro] = within(tabela).getAllByRole("row").slice(1);
    expect(comErro).toHaveTextContent(quandoComHora(quando));
    expect(comErro).not.toHaveTextContent(formatDateTime(quando));
    const detalhe = within(comErro).getByText(ERRO_LONGO);
    expect(detalhe.className).toMatch(/celulaApoio/);
    expect(detalhe).toHaveAttribute("title", ERRO_LONGO);
    expect(tabela.textContent).not.toMatch(/[—–]/);
  });

  it("o apoio quebra linha e tem largura máxima: o erro longo não empurra a tabela", () => {
    const regra = bloco(lerCss("components/settings/automacoes/Automacoes.module.css"), ".celulaApoio");
    expect(regra).toMatch(/white-space: normal;/);
    expect(regra).toMatch(/max-width: 420px;/);
    expect(regra).toMatch(/overflow-wrap: anywhere;/);
    expect(regra).toMatch(/-webkit-line-clamp: 2;/);
  });
});
