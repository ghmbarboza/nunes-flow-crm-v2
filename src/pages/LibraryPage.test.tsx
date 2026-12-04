import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bloco, lerCss } from "@/test/css";

/**
 * Configurações › Biblioteca: as categorias em chips do kit que quebram linha, com o
 * `?categoria=` de hoje e nomes sem inglês, os cartões dos modelos com o hover do kit, os
 * meus modelos como cartões que levam ao editor, a prévia sem travessão, com o aviso de hoje
 * no follow-up, e a falha de leitura com o `error-state` que os e2e procuram.
 */

const banco = vi.hoisted(() => ({
  modelos: [] as unknown[],
  meus: [] as unknown[] | undefined,
  ativar: vi.fn(),
  ativando: false,
  erro: null as unknown,
  erroDosMeus: null as unknown,
  recarregar: vi.fn(),
  recarregarMeus: vi.fn(),
  ctx: { company: "Acme", sector: "", product: "", tone: "", audience: "", problem: "" },
}));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/hooks/useLibraryTemplates", async (original) => {
  const real = await original<typeof import("@/hooks/useLibraryTemplates")>();
  return {
    ...real,
    useLibraryTemplates: () => ({ data: banco.modelos, isLoading: false, error: banco.erro, refetch: banco.recarregar }),
    useActivateTemplate: () => ({ mutate: banco.ativar, isPending: banco.ativando }),
    useOrgTemplateContext: () => ({ data: banco.ctx }),
  };
});
vi.mock("@/hooks/useEmailTemplates", () => ({
  useEmailTemplates: () => ({ data: banco.meus, isLoading: false, error: banco.erroDosMeus, refetch: banco.recarregarMeus }),
}));

import LibraryPage from "./LibraryPage";
import { DESTINO_POR_CATEGORIA } from "@/hooks/useLibraryTemplates";

const SEQUENCIA = {
  id: "m1", category: "email_sequence", subcategory: "nutricao", title: "Nutrição em 3 passos",
  description: "Três e-mails para aquecer o lead.", is_active: true, sort_order: 1,
  content: {
    steps: [
      { order: 1, delay_days: 0, subject: "Olá da {{company}}", body: "Primeiro contato." },
      { order: 2, delay_days: 2, subject: "Lembrete", body: "Segundo contato." },
      { order: 3, delay_days: 5, subject: "Último", body: "Terceiro contato." },
    ],
  },
};
const FOLLOWUP = {
  id: "m2", category: "followup", subcategory: "reengajamento", title: "Retomada no WhatsApp",
  description: "Duas tentativas.", is_active: true, sort_order: 1,
  content: { steps: [{ order: 1, delay_hours: 24, message: "Oi!" }, { order: 2, delay_hours: 48, message: "Oi de novo!" }] },
};
const AUTOMACAO = {
  id: "m3", category: "automation", subcategory: "geral", title: "Avisar o time",
  description: "Uma ação.", is_active: true, sort_order: 1,
  content: { trigger: { label: "Negócio ganho" }, actions: [{ label: "Notificar" }] },
};

function Endereco() {
  const { pathname, search } = useLocation();
  return <output data-testid="endereco">{pathname + search}</output>;
}

const tela = (inicio = "/settings/library") => (
  <MemoryRouter initialEntries={[inicio]}>
    <LibraryPage />
    <Endereco />
  </MemoryRouter>
);

const endereco = () => screen.getByTestId("endereco").textContent;

beforeEach(() => {
  banco.modelos = [SEQUENCIA, FOLLOWUP, AUTOMACAO];
  banco.meus = [];
  banco.ativar = vi.fn();
  banco.ativando = false;
  banco.erro = null;
  banco.erroDosMeus = null;
  banco.recarregar = vi.fn();
  banco.recarregarMeus = vi.fn();
  avisos.success.mockReset();
  avisos.error.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("LibraryPage: as categorias em chips, com o ?categoria= de hoje", () => {
  it("os nomes estão em português, na ordem de hoje, com o total de cada uma", () => {
    render(tela());
    const grupo = screen.getByRole("group", { name: "Categorias da Biblioteca" });
    const botoes = within(grupo).getAllByRole("button");
    expect(botoes.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Todos, 3", "Sequências de e-mail, 1", "Modelos, 0", "WhatsApp, 1", "Automações, 1",
      "IA: perguntas frequentes, 0", "IA: objeções, 0", "Meus modelos, 0",
    ]);
    expect(grupo.textContent).not.toMatch(/Template|Email/);
    expect(within(grupo).getByRole("button", { name: "Todos, 3" })).toHaveAttribute("aria-pressed", "true");
    expect(botoes.filter((b) => b.getAttribute("aria-pressed") === "true")).toHaveLength(1);
    // Saiu o seletor de rádios que rolava de lado.
    expect(screen.queryByRole("radiogroup")).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    // Os testids de hoje (os e2e acham as categorias por eles), agora no botão de cada chip.
    expect(screen.getByTestId("library-filtros")).toBe(grupo);
    expect(screen.getByTestId("library-filtro-email_sequence").tagName).toBe("BUTTON");
    expect(screen.getByTestId("library-filtro-meus-templates")).toHaveAccessibleName("Meus modelos, 0");
  });

  it("os chips quebram linha: nenhuma categoria fica escondida numa rolagem de lado", () => {
    const css = lerCss("components/library/Biblioteca.module.css");
    expect(bloco(css, ".filtros")).toContain("flex-wrap: wrap");
    expect(css).not.toMatch(/overflow-x:\s*auto/);
    render(tela());
    expect(screen.getByTestId("library-filtros").className).toMatch(/filtros/);
  });

  it("?categoria= abre já filtrado (o link dos estados vazios das outras telas)", () => {
    render(tela("/settings/library?categoria=email_sequence"));
    expect(screen.getByTestId("library-filtro-email_sequence")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("library-filtro-todos")).toHaveAttribute("aria-pressed", "false");
    const cartoes = screen.getAllByTestId("library-card");
    expect(cartoes).toHaveLength(1);
    expect(cartoes[0]).toHaveTextContent("Sequências de e-mail");
    expect(screen.getByRole("heading", { level: 2, name: "Sequências de e-mail" })).toBeInTheDocument();
  });

  it("trocar a categoria escreve no endereço; Todos tira o parâmetro", async () => {
    render(tela());
    fireEvent.click(screen.getByTestId("library-filtro-followup"));
    await waitFor(() => expect(endereco()).toBe("/settings/library?categoria=followup"));
    expect(screen.getAllByTestId("library-card")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("library-filtro-todos"));
    await waitFor(() => expect(endereco()).toBe("/settings/library"));
    expect(screen.getAllByTestId("library-card")).toHaveLength(3);
  });

  it("categoria sem modelos: diz o filtro e oferece ver todos", async () => {
    render(tela("/settings/library?categoria=ai_faq"));
    expect(screen.getByRole("heading", { name: "Nenhum modelo nesta categoria" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("library-ver-todos"));
    await waitFor(() => expect(endereco()).toBe("/settings/library"));
  });
});

describe("LibraryPage: os cartões dos modelos", () => {
  it("título, descrição e o resumo em português; o hover é o do kit (só a sombra troca)", () => {
    render(tela());
    const cartao = screen.getAllByTestId("library-card")[0];
    expect(within(cartao).getByRole("heading", { level: 3, name: "Nutrição em 3 passos" })).toBeInTheDocument();
    expect(cartao).toHaveTextContent("Sequências de e-mail · Nutrição · 3 e-mails");
    expect(screen.getAllByTestId("library-card")[2]).toHaveTextContent("Automações · Geral · 1 ação");
    const css = lerCss("components/library/Biblioteca.module.css");
    expect(bloco(css, ".modelo:hover")).toContain("box-shadow: var(--via-sombra-flutuante)");
    expect(bloco(css, ".modelo:hover")).not.toMatch(/transform|translate|scale/);
    expect(bloco(css, ".abrir::after")).toContain("inset: 0");
  });

  it("'Ver modelo' abre a prévia, sem travessão", () => {
    render(tela());
    fireEvent.click(within(screen.getAllByTestId("library-card")[0]).getByTestId("library-ver-modelo"));
    const previa = screen.getByTestId("library-preview");
    expect(within(previa).getByText("Etapa 1: na hora")).toBeInTheDocument();
    expect(within(previa).getByText("Etapa 2: 2 dias depois")).toBeInTheDocument();
    // As variáveis já vêm com os dados da empresa.
    expect(within(previa).getByText("Olá da Acme")).toBeInTheDocument();
    expect(screen.getByTestId("library-contexto-aviso")).toHaveTextContent("Prévia com os dados da sua empresa:");
    expect(previa.textContent).not.toMatch(/[–—]/);
    expect(screen.queryByTestId("library-aviso-substitui")).not.toBeInTheDocument();
  });

  it("follow-up: a prévia avisa que substitui a cadência de hoje", () => {
    render(tela("/settings/library?categoria=followup"));
    fireEvent.click(screen.getByTestId("library-ver-modelo"));
    const aviso = screen.getByTestId("library-aviso-substitui");
    expect(aviso).toHaveTextContent(
      "A configuração de follow-up é única por organização. Ativar este modelo substitui a cadência de tentativas atual.",
    );
    expect(within(screen.getByTestId("library-preview")).getByText("Tentativa 1: 1 dia depois")).toBeInTheDocument();
    expect(screen.getByTestId("library-preview").textContent).not.toMatch(/[–—]/);
  });

  it("'Usar este modelo' ativa e leva ao destino de hoje", () => {
    banco.ativar = vi.fn((_t, { onSuccess }) => onSuccess({ destino: DESTINO_POR_CATEGORIA.followup }));
    render(tela("/settings/library?categoria=followup"));
    fireEvent.click(screen.getByTestId("library-ver-modelo"));
    act(() => {
      fireEvent.click(screen.getByTestId("library-usar"));
    });
    expect(banco.ativar).toHaveBeenCalledWith(FOLLOWUP, expect.anything());
    expect(endereco()).toBe("/settings/automations?secao=cadencias");
  });
});

describe("LibraryPage: meus modelos", () => {
  it("sem nenhum: o vazio cita a categoria Modelos e leva aos modelos prontos", async () => {
    render(tela("/settings/library?categoria=meus_templates"));
    expect(screen.getByRole("heading", { name: "Nenhum modelo de e-mail seu ainda" })).toBeInTheDocument();
    expect(screen.getByText(/ative um modelo pronto da categoria Modelos\./)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Template/);
    fireEvent.click(screen.getByRole("button", { name: "Ver modelos prontos" }));
    await waitFor(() => expect(endereco()).toBe("/settings/library?categoria=email_template"));
  });

  it("com modelos: cada cartão é o link do kit para o editor, e o gerenciar fica no topo da seção", () => {
    banco.meus = [{ id: "e1", name: "Boas-vindas", subject: "Bem-vindo!", from_template_id: "m9" }];
    render(tela("/settings/library?categoria=meus_templates"));
    const cartao = screen.getByTestId("library-card-meu");
    expect(cartao.tagName).toBe("A");
    expect(cartao).toHaveAttribute("href", "/email-templates");
    expect(cartao).toHaveAttribute("data-interativo", "true");
    expect(cartao).toHaveTextContent("Meu modelo · nasceu de um modelo da Biblioteca");
    expect(screen.getByTestId("library-gerenciar-meus")).toHaveTextContent("Gerenciar meus modelos");
  });

  it("a falha ao ler os meus modelos é erro, não o vazio, e tenta de novo", () => {
    banco.meus = undefined;
    banco.erroDosMeus = new Error("Sem conexão.");
    render(tela("/settings/library?categoria=meus_templates"));
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar os seus modelos");
    expect(erro).toHaveTextContent("Sem conexão.");
    expect(screen.queryByRole("heading", { name: "Nenhum modelo de e-mail seu ainda" })).not.toBeInTheDocument();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(banco.recarregarMeus).toHaveBeenCalled();
  });
});

describe("LibraryPage: a releitura dos meus modelos que falha", () => {
  it("com a lista já lida, a lista fica na tela e o erro não aparece", () => {
    banco.meus = [{ id: "e1", name: "Boas-vindas", subject: "Bem-vindo!", from_template_id: null }];
    banco.erroDosMeus = new Error("Sem conexão.");
    render(tela("/settings/library?categoria=meus_templates"));
    expect(screen.queryByTestId("error-state")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("library-card-meu").length).toBeGreaterThan(0);
  });
});

describe("LibraryPage: a falha ao ler os modelos prontos", () => {
  it("o Aviso de erro com o error-state que os e2e procuram, e o tentar de novo", () => {
    banco.modelos = undefined as unknown as unknown[];
    banco.erro = new Error("Sem conexão.");
    render(tela());
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar os modelos");
    expect(erro).toHaveTextContent("Sem conexão.");
    expect(screen.queryByTestId("library-card")).not.toBeInTheDocument();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(banco.recarregar).toHaveBeenCalled();
  });
});
