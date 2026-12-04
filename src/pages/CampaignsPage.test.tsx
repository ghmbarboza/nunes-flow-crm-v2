import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Campaign } from "@/hooks/useCampaigns";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import { formatDateTime, quandoComHora } from "@/lib/format";

/**
 * Configurações › Campanhas: o bloqueio sem provedor oficial (compacto, sem travessão), as
 * partes num seletor com o `?tab=` de hoje, a lista na Tabela com o "Disparar" à vista e o
 * cancelar no menu da linha, os dois pedindo confirmação, e as falhas de leitura com o
 * `error-state`. A janela e a aba de modelos são de mentira.
 */

type Providers = { meta: boolean; zernio: boolean };
const banco = vi.hoisted(() => ({
  setup: { meta: true, zernio: false } as Record<string, unknown> | null | undefined,
  erroDoCanal: null as unknown,
  lerCanal: vi.fn(),
  campanhas: [] as unknown[] | undefined,
  erroDaLista: null as unknown,
  lerLista: vi.fn(),
  disparar: vi.fn(),
  cancelar: vi.fn(),
  janela: null as null | { open: boolean; aoSalvar?: (s: Salvo) => void; activeProviders: Providers },
}));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/hooks/useWhatsAppConfig", () => ({
  useWhatsAppSetup: () => ({ data: banco.setup, isLoading: false, error: banco.erroDoCanal, refetch: banco.lerCanal }),
}));
vi.mock("@/hooks/useCampaigns", () => ({
  CAMPAIGN_STATUS_LABEL: { draft: "Rascunho", scheduled: "Agendada", sending: "Enviando", completed: "Concluída", cancelled: "Cancelada" },
  useCampaigns: () => ({
    data: banco.campanhas, isLoading: false, dataUpdatedAt: 1, error: banco.erroDaLista, refetch: banco.lerLista,
  }),
  useSendCampaign: () => ({ mutateAsync: banco.disparar, isPending: false }),
  useCancelCampaign: () => ({ mutateAsync: banco.cancelar, isPending: false }),
}));
// A janela de mentira guarda o que recebe: o objeto dos provedores é conferido por identidade.
vi.mock("@/components/campaigns/CampaignFormDialog", () => ({
  CampaignFormDialog: (p: { open: boolean; aoSalvar?: (s: Salvo) => void; activeProviders: Providers }) => {
    banco.janela = p;
    return <div data-testid="janela-campanha" data-aberta={String(p.open)} />;
  },
}));
vi.mock("@/components/campaigns/TemplatesTab", () => ({
  TemplatesTab: () => <div data-testid="aba-modelos" />,
}));

import CampaignsPage from "./CampaignsPage";

const campanha = (id: string, name: string, extra: Partial<Campaign> = {}) =>
  ({
    id, name, channel: "whatsapp", provider: "meta_official", status: "draft",
    total_recipients: 12, sent_count: 0, scheduled_at: null, ...extra,
  }) as Campaign;

function Endereco() {
  const { search } = useLocation();
  return <output data-testid="endereco">{search}</output>;
}

const tela = (inicio = "/settings/campaigns") => (
  <MemoryRouter initialEntries={[inicio]}>
    <CampaignsPage />
    <Endereco />
  </MemoryRouter>
);

async function escolherNoMenu(rotuloDoMenu: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: rotuloDoMenu }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

async function itensDoMenu(rotuloDoMenu: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: rotuloDoMenu }), { key: "Enter" });
  return (await screen.findAllByRole("menuitem")).map((i) => i.textContent);
}

// A Tabela vira lista abaixo de 900 px: o celular é a consulta que casa.
const matchMediaOriginal = window.matchMedia;
function noCelular() {
  window.matchMedia = ((query: string) => ({
    matches: query === "(max-width: 899px)",
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

beforeEach(() => {
  banco.setup = { meta: true, zernio: false };
  banco.erroDoCanal = null;
  banco.lerCanal = vi.fn();
  banco.campanhas = [campanha("c1", "Black Friday"), campanha("c2", "Natal", { status: "completed", sent_count: 12 })];
  banco.erroDaLista = null;
  banco.lerLista = vi.fn();
  banco.disparar = vi.fn().mockResolvedValue({});
  banco.cancelar = vi.fn().mockResolvedValue(undefined);
  banco.janela = null;
  avisos.success.mockReset();
  avisos.error.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  window.matchMedia = matchMediaOriginal;
});

describe("CampaignsPage: sem provedor oficial", () => {
  it("mostra o bloqueio sem travessão, com o porquê e o link para os canais", () => {
    banco.setup = { meta: false, zernio: false };
    render(tela());
    const bloqueio = screen.getByTestId("campaigns-blocked");
    expect(within(bloqueio).getByRole("heading", { name: "Campanhas exigem um provedor oficial" })).toBeInTheDocument();
    expect(bloqueio.textContent).toContain("Evolution");
    expect(bloqueio.textContent).not.toMatch(/[–—]/);
    expect(screen.getByTestId("campaigns-blocked-link")).toHaveAttribute("href", "/settings/canais");
    expect(screen.queryByRole("radiogroup")).not.toBeInTheDocument();
  });

  it("o bloqueio é compacto, sem o esboço das linhas: não parece uma lista carregando", () => {
    banco.setup = { meta: false, zernio: false };
    render(tela());
    const bloqueio = screen.getByTestId("campaigns-blocked");
    expect(bloqueio.querySelector("[data-forma]")).toBeNull();
    expect(bloqueio.firstElementChild?.className).toMatch(/compacto/);
  });
});

describe("CampaignsPage: a falha ao ler", () => {
  it("os canais: o Aviso de erro com o tentar de novo, e não o bloqueio", () => {
    banco.setup = undefined;
    banco.erroDoCanal = new Error("Sem conexão.");
    render(tela());
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar os canais");
    expect(erro).toHaveTextContent("Sem conexão.");
    expect(screen.queryByTestId("campaigns-blocked")).not.toBeInTheDocument();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(banco.lerCanal).toHaveBeenCalled();
  });

  it("a lista: o Aviso de erro com o tentar de novo, e não 'Nenhuma campanha ainda'", () => {
    banco.campanhas = undefined;
    banco.erroDaLista = new Error("Sem conexão.");
    render(tela());
    const erro = within(screen.getByTestId("campanhas-lista")).getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar as campanhas");
    expect(screen.queryByRole("heading", { name: "Nenhuma campanha ainda" })).not.toBeInTheDocument();
    // Criar não depende da lista: o botão segue no topo da seção.
    expect(screen.getByTestId("campanha-nova")).toBeInTheDocument();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(banco.lerLista).toHaveBeenCalled();
  });
});

describe("CampaignsPage: as partes no seletor, com o ?tab= de hoje", () => {
  it("abre em Campanhas; Modelos escreve ?tab=templates no endereço", async () => {
    render(tela());
    const grupo = screen.getByRole("radiogroup", { name: "Partes das campanhas" });
    expect(within(grupo).getByRole("radio", { name: "Campanhas" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    fireEvent.click(within(grupo).getByRole("radio", { name: "Modelos" }));
    await waitFor(() => expect(screen.getByTestId("endereco").textContent).toBe("?tab=templates"));
    expect(screen.getByTestId("aba-modelos")).toBeInTheDocument();
    expect(screen.queryByTestId("campanhas-lista")).not.toBeInTheDocument();
  });

  it("?tab=templates abre direto em Modelos; voltar a Campanhas tira o parâmetro", async () => {
    render(tela("/settings/campaigns?tab=templates"));
    expect(screen.getByRole("radio", { name: "Modelos" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("aba-modelos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Campanhas" }));
    await waitFor(() => expect(screen.getByTestId("endereco").textContent).toBe(""));
    expect(screen.getByTestId("campanhas-lista")).toBeInTheDocument();
  });
});

describe("CampaignsPage: a lista", () => {
  it("o h2 da seção é 'Suas campanhas': o h1 e a opção do seletor já dizem 'Campanhas'", () => {
    render(tela());
    expect(screen.getByRole("heading", { level: 2, name: "Suas campanhas" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: "Campanhas" })).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Campanhas" })).toBeInTheDocument();
  });

  it("as campanhas na Tabela, com a situação em texto; só a que pode disparar tem o Disparar e o menu", () => {
    render(tela());
    const tabela = screen.getByRole("table", { name: "Campanhas" });
    expect(within(tabela).getAllByTestId("campanha-linha")).toHaveLength(2);
    expect(within(tabela).getByText("Rascunho")).toBeInTheDocument();
    expect(within(tabela).getByText("Concluída")).toBeInTheDocument();
    const disparar = screen.getByRole("button", { name: "Disparar a campanha Black Friday" });
    expect(disparar).toHaveTextContent("Disparar");
    // Numa coluna interativa: o clique no botão não conta como clique na linha.
    expect(disparar.closest("td")).toHaveAttribute("data-coluna", "disparar");
    expect(screen.queryByRole("button", { name: "Disparar a campanha Natal" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ações para Black Friday" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ações para Natal" })).not.toBeInTheDocument();
  });

  it("o provedor sob o canal usa a linha de apoio, sem a largura mínima do texto do modelo", () => {
    render(tela());
    const provedor = within(screen.getAllByTestId("campanha-linha")[0]).getByText("API Oficial (Meta)");
    expect(provedor.className).toMatch(/celulaApoio/);
    expect(provedor.className).not.toMatch(/textoDoModelo/);
  });

  it("o envio agendado na data das listas (o dia de Brasília); sem agendamento, Manual", () => {
    const agendada = "2026-03-05T17:30:00Z";
    banco.campanhas = [campanha("c1", "Black Friday", { status: "scheduled", scheduled_at: agendada }), campanha("c2", "Natal")];
    render(tela());
    const [primeira, segunda] = screen.getAllByTestId("campanha-linha");
    const envio = primeira.querySelector("td[data-coluna='agendamento']");
    expect(envio).toHaveTextContent(quandoComHora(agendada));
    expect(envio?.textContent).not.toBe(formatDateTime(agendada));
    expect(segunda.querySelector("td[data-coluna='agendamento']")).toHaveTextContent("Manual");
  });

  it("'Nova campanha' abre a janela; a campanha criada não ganha aviso de sucesso", () => {
    render(tela());
    fireEvent.click(screen.getByRole("button", { name: "Nova campanha" }));
    expect(screen.getByTestId("janela-campanha")).toHaveAttribute("data-aberta", "true");
    // A página passa o aoSalvar: a janela destaca a linha em vez de avisar.
    expect(typeof banco.janela?.aoSalvar).toBe("function");
  });

  it("os provedores que a janela recebe são o mesmo objeto entre os renders (senão ela recomeça)", () => {
    const { rerender } = render(tela());
    const primeiro = banco.janela!.activeProviders;
    expect(primeiro).toEqual({ meta: true, zernio: false });
    // A consulta devolve um objeto novo com os mesmos provedores (a lista recarregou).
    banco.setup = { meta: true, zernio: false };
    rerender(tela());
    expect(banco.janela!.activeProviders).toBe(primeiro);
    // Mudou o provedor: aí sim um objeto novo.
    banco.setup = { meta: true, zernio: true };
    rerender(tela());
    expect(banco.janela!.activeProviders).not.toBe(primeiro);
    expect(banco.janela!.activeProviders).toEqual({ meta: true, zernio: true });
  });

  it("sem campanhas: o vazio ensina e cria a primeira", () => {
    banco.campanhas = [];
    render(tela());
    expect(screen.getByRole("heading", { name: "Nenhuma campanha ainda" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Criar a primeira campanha" }));
    expect(screen.getByTestId("janela-campanha")).toHaveAttribute("data-aberta", "true");
  });

  it("no celular, o Disparar fica no lado do item, sob a situação", () => {
    noCelular();
    render(tela());
    const lista = screen.getByRole("list", { name: "Campanhas" });
    const disparar = within(lista).getByRole("button", { name: "Disparar a campanha Black Friday" });
    const lado = disparar.closest("[class*='ladoDaLinha']") as HTMLElement;
    expect(lado).not.toBeNull();
    expect(within(lado).getByText("Rascunho")).toBeInTheDocument();
    fireEvent.click(disparar);
    expect(screen.getByTestId("campanha-disparar-confirmar")).toBeInTheDocument();
  });
});

describe("CampaignsPage: disparar e cancelar pedem confirmação", () => {
  it("o Disparar da linha abre a pergunta, que diz quantos recebem; Voltar não dispara", async () => {
    render(tela());
    fireEvent.click(screen.getByRole("button", { name: "Disparar a campanha Black Friday" }));
    const pergunta = await screen.findByTestId("campanha-disparar-confirmar");
    expect(within(pergunta).getByText("Disparar a campanha Black Friday?")).toBeInTheDocument();
    expect(pergunta.textContent).toContain("12 destinatários");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByTestId("campanha-disparar-confirmar")).not.toBeInTheDocument());
    expect(banco.disparar).not.toHaveBeenCalled();
  });

  it("o Disparar saiu do menu: lá fica só o cancelar", async () => {
    render(tela());
    expect(await itensDoMenu("Ações para Black Friday")).toEqual(["Cancelar campanha"]);
  });

  it("Disparar confirmado: dispara sem aviso de sucesso (a situação muda na lista)", async () => {
    render(tela());
    fireEvent.click(screen.getByTestId("campanha-disparar"));
    await act(async () => {
      fireEvent.click(await screen.findByTestId("campanha-disparar-confirmar-sim"));
    });
    expect(banco.disparar).toHaveBeenCalledWith("c1");
    await waitFor(() => expect(screen.queryByTestId("campanha-disparar-confirmar")).not.toBeInTheDocument());
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("Disparar que falha: avisa o erro e a pergunta fica aberta", async () => {
    banco.disparar = vi.fn().mockRejectedValue(new Error("Sem saldo no provedor."));
    render(tela());
    fireEvent.click(screen.getByTestId("campanha-disparar"));
    await act(async () => {
      fireEvent.click(await screen.findByTestId("campanha-disparar-confirmar-sim"));
    });
    expect(avisos.error).toHaveBeenCalledWith("Sem saldo no provedor.");
    expect(screen.getByTestId("campanha-disparar-confirmar")).toBeInTheDocument();
  });

  it("Cancelar campanha: pergunta antes e cancela só no confirmar", async () => {
    render(tela());
    await escolherNoMenu("Ações para Black Friday", "Cancelar campanha");
    const pergunta = await screen.findByTestId("campanha-cancelar-confirmar");
    expect(within(pergunta).getByText("Cancelar a campanha Black Friday?")).toBeInTheDocument();
    expect(banco.cancelar).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByTestId("campanha-cancelar-confirmar-sim"));
    });
    expect(banco.cancelar).toHaveBeenCalledWith("c1");
    expect(avisos.success).not.toHaveBeenCalled();
  });
});
