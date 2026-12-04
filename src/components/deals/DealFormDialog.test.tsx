import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpcaoDeVinculo } from "@/hooks/useBuscaDeVinculos";
import type { Deal } from "@/hooks/useDeals";
import { toast } from "sonner";
import { prepararCombobox } from "@/test/combobox";
import { DealFormDialog, MSG_SEM_CONTATO, MSG_SEM_EMPRESA, MSG_SEM_TITULO } from "./DealFormDialog";

const { banco } = vi.hoisted(() => ({
  banco: {
    org: { data: undefined as unknown, isError: false },
    contatos: [] as OpcaoDeVinculo[],
    empresas: [] as OpcaoDeVinculo[],
    contatoDaFicha: undefined as unknown,
    etapas: [] as unknown[],
    criarNegocio: vi.fn(),
    editarNegocio: vi.fn(),
    criarContato: vi.fn(),
    criarEmpresa: vi.fn(),
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/usePipelines", () => ({
  usePipelines: () => ({ data: [{ id: "p1", name: "Padrão", is_default: true }] }),
}));
vi.mock("@/hooks/useOrgMembers", () => ({ useOrgMembers: () => ({ data: [] }) }));
vi.mock("@/hooks/useSetup", () => ({ useOrganization: () => banco.org }));
vi.mock("@/hooks/useDeals", async (original) => ({
  ...(await original<typeof import("@/hooks/useDeals")>()),
  useStages: () => ({ data: banco.etapas, isLoading: false }),
  useCreateDeal: () => ({ mutateAsync: banco.criarNegocio, isPending: false }),
  useUpdateDeal: () => ({ mutateAsync: banco.editarNegocio, isPending: false }),
}));
vi.mock("@/hooks/useContacts", () => ({
  useContact: (id: string | null) => ({ data: id ? banco.contatoDaFicha : undefined }),
  useCreateContact: () => ({ mutateAsync: banco.criarContato }),
}));
vi.mock("@/hooks/useCompanies", () => ({
  useCreateCompany: () => ({ mutateAsync: banco.criarEmpresa }),
}));
vi.mock("@/hooks/useBuscaDeVinculos", async (original) => {
  const real = await original<typeof import("@/hooks/useBuscaDeVinculos")>();
  const busca = (lista: () => OpcaoDeVinculo[]) => (texto: string) => {
    const t = texto.trim().toLowerCase();
    const data = lista().filter((o) => !t || o.nome.toLowerCase().includes(t));
    return { data, isFetching: false, isError: false } as UseQueryResult<OpcaoDeVinculo[]>;
  };
  return {
    ...real,
    useBuscaDeContatos: busca(() => banco.contatos),
    useBuscaDeEmpresas: busca(() => banco.empresas),
  };
});

const ACME = { id: "e1", nome: "Acme" };
const EDITAR = {
  id: "d1", title: "Antigo", value: 100, stage_id: "s1", owner_id: null,
  contact_id: "c1", company_id: "e1", close_date: "2024-03-10",
  stage: { id: "s1", name: "Novo", color: "#000", order: 0, pipeline_id: "p1" },
  contact: { id: "c1", first_name: "Ana", last_name: "Souza", email: null, phone: null, whatsapp_phone: null },
  company: { id: "e1", name: "Acme" },
} as unknown as Deal;
const ANA: OpcaoDeVinculo = { id: "c1", nome: "Ana Souza", company_id: null, empresa: null };
const BETO: OpcaoDeVinculo = { id: "c2", nome: "Beto Lima", company_id: "e1", empresa: ACME };

beforeAll(() => {
  prepararCombobox();
  // Só a data é falsa: a espera da busca e o waitFor seguem no relógio de verdade.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-13T15:00:00Z"));
});
afterAll(() => vi.useRealTimers());

beforeEach(() => {
  banco.org = { data: { id: "org-1", business_model: "b2b" }, isError: false };
  banco.contatos = [ANA, BETO];
  banco.empresas = [{ id: "e1", nome: "Acme" }, { id: "e2", nome: "Zeta" }];
  banco.contatoDaFicha = undefined;
  banco.etapas = [{ id: "s1", name: "Novo", win_probability: 10, pipeline_id: "p1" }];
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
  banco.criarNegocio.mockReset().mockResolvedValue({});
  banco.editarNegocio.mockReset().mockResolvedValue({});
  banco.criarContato.mockReset().mockResolvedValue({ id: "c9" });
  banco.criarEmpresa.mockReset().mockResolvedValue({ id: "e9", name: "Nova" });
});

function modelo(business_model: string | null) {
  banco.org = { data: business_model === null ? null : { id: "org-1", business_model }, isError: false };
}

function montar(props: Partial<Parameters<typeof DealFormDialog>[0]> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return render(<DealFormDialog open onOpenChange={() => {}} {...props} />, { wrapper });
}

// O rótulo leva a marca de obrigatório: "Contato (obrigatório)".
const campo = (nome: "Contato" | "Empresa") => screen.getByRole("combobox", { name: new RegExp(`^${nome}`) });

/** Escolhe e espera o foco voltar ao campo, como quando a pessoa clica em salvar depois. */
async function escolher(nome: "Contato" | "Empresa", opcao: string) {
  fireEvent.click(campo(nome));
  fireEvent.click(screen.getByText(opcao));
  await waitFor(() => expect(campo(nome)).toHaveFocus());
}

function titulo(texto: string) {
  fireEvent.change(screen.getByLabelText("Título"), { target: { value: texto } });
}

function salvar() {
  fireEvent.click(screen.getByTestId("deal-submit"));
}

describe("DealFormDialog: contato obrigatório", () => {
  it.each(["b2b", "b2c", "mixed"])("sem contato não salva (%s)", async (m) => {
    modelo(m);
    montar();
    titulo("Negócio");
    salvar();

    expect(await screen.findByText(MSG_SEM_CONTATO)).toBeInTheDocument();
    expect(campo("Contato")).toHaveAttribute("aria-invalid", "true");
    expect(campo("Contato")).toHaveAccessibleDescription(MSG_SEM_CONTATO);
    expect(campo("Contato")).toHaveFocus();
    expect(banco.criarNegocio).not.toHaveBeenCalled();
  });

  it("escolher o contato tira o erro dele", async () => {
    montar();
    titulo("Negócio");
    salvar();
    await screen.findByText(MSG_SEM_CONTATO);
    await escolher("Contato", "Ana Souza");
    expect(screen.queryByText(MSG_SEM_CONTATO)).not.toBeInTheDocument();
    expect(campo("Contato")).not.toHaveAttribute("aria-invalid");
  });
});

describe("DealFormDialog: empresa", () => {
  it.each([["b2b"], ["mixed"], [""], [null]])("sem empresa não salva (modelo %s)", async (m) => {
    modelo(m);
    montar();
    titulo("Negócio");
    await escolher("Contato", "Ana Souza");
    salvar();

    expect(await screen.findByText(MSG_SEM_EMPRESA)).toBeInTheDocument();
    expect(campo("Empresa")).toHaveAccessibleDescription(MSG_SEM_EMPRESA);
    expect(campo("Empresa")).toHaveFocus();
    expect(banco.criarNegocio).not.toHaveBeenCalled();
  });

  it("b2c não mostra a empresa e salva só com o contato", async () => {
    modelo("b2c");
    montar();
    expect(screen.queryByRole("combobox", { name: /^Empresa/ })).not.toBeInTheDocument();
    titulo("Negócio");
    await escolher("Contato", "Ana Souza");
    salvar();

    await waitFor(() => expect(banco.criarNegocio).toHaveBeenCalledTimes(1));
    expect(banco.criarNegocio).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Negócio", contact_id: "c1", company_id: null, stage_id: "s1" }),
    );
  });

  it("b2b com contato e empresa salva os dois", async () => {
    montar();
    titulo("Negócio");
    await escolher("Contato", "Ana Souza");
    await escolher("Empresa", "Zeta");
    salvar();
    await waitFor(() =>
      expect(banco.criarNegocio).toHaveBeenCalledWith(expect.objectContaining({ contact_id: "c1", company_id: "e2" })),
    );
  });

  it("contato com empresa preenche a empresa vazia", async () => {
    montar();
    await escolher("Contato", "Beto Lima");
    expect(campo("Empresa")).toHaveTextContent("Acme");
  });

  it("contato com empresa não troca a empresa já escolhida", async () => {
    montar();
    await escolher("Empresa", "Zeta");
    await escolher("Contato", "Beto Lima");
    expect(campo("Empresa")).toHaveTextContent("Zeta");
  });

  it("contato criado no campo, com a empresa escolhida, nasce ligado a ela", async () => {
    montar();
    await escolher("Empresa", "Zeta");
    fireEvent.click(campo("Contato"));
    fireEvent.change(screen.getByLabelText("Buscar contato"), { target: { value: "Carla Maria Dias" } });
    fireEvent.click(await screen.findByText("Criar contato “Carla Maria Dias”"));

    await waitFor(() => expect(campo("Contato")).toHaveTextContent("Carla Maria Dias"));
    expect(banco.criarContato).toHaveBeenCalledWith({
      first_name: "Carla",
      last_name: "Maria Dias",
      company_id: "e2",
    });
  });

  it("contato criado sem empresa escolhida nasce sem empresa, com uma palavra só", async () => {
    montar();
    fireEvent.click(campo("Contato"));
    fireEvent.change(screen.getByLabelText("Buscar contato"), { target: { value: "Carla" } });
    fireEvent.click(await screen.findByText("Criar contato “Carla”"));
    await waitFor(() =>
      expect(banco.criarContato).toHaveBeenCalledWith({ first_name: "Carla", last_name: null, company_id: null }),
    );
  });

  it("empresa criada no campo fica escolhida", async () => {
    montar();
    fireEvent.click(campo("Empresa"));
    fireEvent.change(screen.getByLabelText("Buscar empresa"), { target: { value: "Nova" } });
    fireEvent.click(await screen.findByText("Criar empresa “Nova”"));
    await waitFor(() => expect(campo("Empresa")).toHaveTextContent("Nova"));
    expect(banco.criarEmpresa).toHaveBeenCalledWith({ name: "Nova" });
  });
});

describe("DealFormDialog: organização carregando", () => {
  it("não mostra a empresa nem libera o Criar antes de saber o modelo", () => {
    banco.org = { data: undefined, isError: false };
    montar();
    expect(screen.queryByRole("combobox", { name: /^Empresa/ })).not.toBeInTheDocument();
    expect(campo("Contato")).toBeDisabled();
    expect(screen.getByTestId("deal-submit")).toBeDisabled();
  });

  it("se a org não carregar, pede a empresa (não chuta B2C)", () => {
    banco.org = { data: undefined, isError: true };
    montar();
    expect(campo("Empresa")).toBeInTheDocument();
    expect(screen.getByTestId("deal-submit")).toBeEnabled();
  });
});

describe("DealFormDialog: ficha do contato", () => {
  it("mostra o nome do contato e traz a empresa dele", async () => {
    banco.contatoDaFicha = {
      id: "c2", first_name: "Beto", last_name: "Lima", email: null, phone: null, whatsapp_phone: null,
      company: { id: "e1", name: "Acme" },
    };
    montar({ defaultContactId: "c2", defaultTitle: "Beto Lima" });
    await waitFor(() => expect(campo("Contato")).toHaveTextContent("Beto Lima"));
    expect(campo("Empresa")).toHaveTextContent("Acme");

    salvar();
    await waitFor(() =>
      expect(banco.criarNegocio).toHaveBeenCalledWith(expect.objectContaining({ contact_id: "c2", company_id: "e1" })),
    );
  });
});

describe("DealFormDialog: título", () => {
  it("sem título mostra o erro embaixo e põe o foco nele", async () => {
    montar();
    await escolher("Contato", "Beto Lima");
    salvar();
    expect(await screen.findByText(MSG_SEM_TITULO)).toBeInTheDocument();
    const campoTitulo = screen.getByLabelText("Título");
    expect(campoTitulo).toHaveAttribute("aria-invalid", "true");
    expect(campoTitulo).toHaveAccessibleDescription(MSG_SEM_TITULO);
    expect(campoTitulo).toHaveFocus();
    expect(banco.criarNegocio).not.toHaveBeenCalled();
  });
});

describe("DealFormDialog: previsão de fechamento", () => {
  const ERRO = "A previsão de fechamento vai de hoje até 31/12/2031.";

  it("o campo vai de hoje (Brasília) até 31/12 de daqui a 5 anos", () => {
    montar();
    const data = screen.getByLabelText("Previsão de fechamento");
    expect(data).toHaveAttribute("min", "2026-11-13");
    expect(data).toHaveAttribute("max", "2031-12-31");
  });

  it.each(["2032-01-01", "2026-11-12", "20266-01-01"])("data fora do limite não salva (%s)", async (dia) => {
    montar();
    titulo("Negócio");
    await escolher("Contato", "Beto Lima");
    fireEvent.change(screen.getByLabelText("Previsão de fechamento"), { target: { value: dia } });
    salvar();
    expect(await screen.findByText(ERRO)).toBeInTheDocument();
    expect(screen.getByLabelText("Previsão de fechamento")).toHaveFocus();
    expect(banco.criarNegocio).not.toHaveBeenCalled();
  });

  it("data no limite salva", async () => {
    montar();
    titulo("Negócio");
    await escolher("Contato", "Beto Lima");
    fireEvent.change(screen.getByLabelText("Previsão de fechamento"), { target: { value: "2031-12-31" } });
    salvar();
    await waitFor(() =>
      expect(banco.criarNegocio).toHaveBeenCalledWith(expect.objectContaining({ close_date: "2031-12-31" })),
    );
  });
});

describe("DealFormDialog: edição", () => {
  const ANTIGO = EDITAR;

  it("mostra contato e empresa do negócio", () => {
    montar({ deal: ANTIGO });
    expect(campo("Contato")).toHaveTextContent("Ana Souza");
    expect(campo("Empresa")).toHaveTextContent("Acme");
  });

  it("data antiga gravada e não trocada salva", async () => {
    montar({ deal: ANTIGO });
    expect(screen.getByLabelText("Previsão de fechamento")).toHaveAttribute("min", "2024-03-10");
    salvar();
    await waitFor(() =>
      expect(banco.editarNegocio).toHaveBeenCalledWith(
        expect.objectContaining({ id: "d1", close_date: "2024-03-10", contact_id: "c1", company_id: "e1" }),
      ),
    );
  });

  it("negócio antigo sem contato pede para completar ao salvar", async () => {
    montar({ deal: { ...ANTIGO, contact_id: null, contact: null } as Deal });
    salvar();
    expect(await screen.findByText(MSG_SEM_CONTATO)).toBeInTheDocument();
    expect(banco.editarNegocio).not.toHaveBeenCalled();
  });

  it("no b2c a empresa gravada continua como estava", async () => {
    modelo("b2c");
    montar({ deal: ANTIGO });
    salvar();
    await waitFor(() =>
      expect(banco.editarNegocio).toHaveBeenCalledWith(expect.objectContaining({ company_id: "e1" })),
    );
  });
});

describe("DealFormDialog: correções da revisão", () => {
  it("rótulos marcam o que é obrigatório", () => {
    montar();
    expect(screen.getByRole("combobox", { name: "Contato (obrigatório)" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Empresa (obrigatória)" })).toBeInTheDocument();
  });

  it("Esc na busca do contato fecha só a lista; o formulário continua", async () => {
    // Com o open fixo, o Dialog ficaria na tela de qualquer jeito: o que prova é ele não pedir para fechar.
    const onOpenChange = vi.fn();
    montar({ onOpenChange });
    fireEvent.click(campo("Contato"));
    const busca = screen.getByLabelText("Buscar contato");
    fireEvent.keyDown(busca, { key: "Escape" });
    await waitFor(() => expect(screen.queryByLabelText("Buscar contato")).not.toBeInTheDocument());
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByTestId("deal-dialog")).toBeInTheDocument();
  });

  it("enquanto o nome da ficha carrega, o contato mostra (sem nome)", () => {
    montar({ defaultContactId: "c2" });
    expect(campo("Contato")).toHaveTextContent("(sem nome)");
    expect(campo("Contato")).not.toHaveTextContent("Escolha o contato");
  });

  it("data digitada pela metade não passa como vazia e não apaga a gravada", async () => {
    montar({ deal: EDITAR });
    const data = screen.getByLabelText("Previsão de fechamento");
    Object.defineProperty(data, "validity", { configurable: true, value: { badInput: true } });
    fireEvent.change(data, { target: { value: "" } });
    salvar();
    expect(await screen.findByText("A previsão de fechamento vai de hoje até 31/12/2031.")).toBeInTheDocument();
    expect(data).toHaveFocus();
    expect(banco.editarNegocio).not.toHaveBeenCalled();
  });

  it("funil sem etapas avisa onde criar as etapas", async () => {
    banco.etapas = [];
    montar();
    titulo("Negócio");
    await escolher("Contato", "Beto Lima");
    salvar();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Este funil ainda não tem etapas. Crie as etapas em Configurações, no Funil."),
    );
    expect(banco.criarNegocio).not.toHaveBeenCalled();
  });

  it("no b2c, aberto pela ficha de um contato com empresa, o contato criado vai sem empresa", async () => {
    modelo("b2c");
    banco.contatoDaFicha = {
      id: "c2", first_name: "Beto", last_name: "Lima", email: null, phone: null, whatsapp_phone: null,
      company: { id: "e1", name: "Acme" },
    };
    montar({ defaultContactId: "c2" });
    await waitFor(() => expect(campo("Contato")).toHaveTextContent("Beto Lima"));
    fireEvent.click(campo("Contato"));
    fireEvent.change(screen.getByLabelText("Buscar contato"), { target: { value: "Carla" } });
    fireEvent.click(await screen.findByText("Criar contato “Carla”"));
    await waitFor(() =>
      expect(banco.criarContato).toHaveBeenCalledWith({ first_name: "Carla", last_name: null, company_id: null }),
    );
  });
});


describe("DealFormDialog: aviso de sucesso", () => {
  it("aberta pela tela de Negócios (com aoSalvar): passa o criado, sem aviso", async () => {
    banco.criarNegocio.mockResolvedValue({ id: "d9" });
    const aoSalvar = vi.fn();
    const onOpenChange = vi.fn();
    montar({ aoSalvar, onOpenChange });
    titulo("Negócio novo");
    await escolher("Contato", "Beto Lima");
    salvar();
    await waitFor(() => expect(aoSalvar).toHaveBeenCalledWith({ id: "d9", criado: true, desde: Date.now() }));
    expect(toast.success).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("com aoSalvar, a edição passa o id do negócio, sem aviso", async () => {
    const aoSalvar = vi.fn();
    montar({ deal: EDITAR, aoSalvar });
    salvar();
    await waitFor(() => expect(aoSalvar).toHaveBeenCalledWith({ id: "d1", criado: false, desde: Date.now() }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("aberta de outro lugar (sem aoSalvar): avisa como sempre", async () => {
    banco.criarNegocio.mockResolvedValue({ id: "d9" });
    montar();
    titulo("Negócio novo");
    await escolher("Contato", "Beto Lima");
    salvar();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Negócio criado."));
  });

  it("o desde é de antes de gravar: a lista espera a consulta recarregar depois dele", async () => {
    const antes = Date.parse("2026-11-13T15:00:00Z");
    // Gravar leva 5 s: o desde tem de ser o relógio de antes, não o de depois.
    banco.editarNegocio.mockImplementation(async () => {
      vi.setSystemTime(antes + 5000);
    });
    vi.setSystemTime(antes);
    const aoSalvar = vi.fn();
    montar({ deal: EDITAR, aoSalvar });
    salvar();
    await waitFor(() => expect(aoSalvar).toHaveBeenCalled());
    expect(aoSalvar.mock.calls[0][0].desde).toBe(antes);
    vi.setSystemTime(antes);
  });

  it("o responsável do filtro da tela vem marcado ao criar e vai para o negócio", async () => {
    modelo("b2c");
    montar({ defaultOwnerId: "u7" });
    titulo("Negócio");
    await escolher("Contato", "Ana Souza");
    salvar();
    await waitFor(() => expect(banco.criarNegocio).toHaveBeenCalledTimes(1));
    expect(banco.criarNegocio).toHaveBeenCalledWith(expect.objectContaining({ owner_id: "u7" }));
  });

  it("sem responsável no filtro, o negócio nasce sem responsável", async () => {
    modelo("b2c");
    montar();
    titulo("Negócio");
    await escolher("Contato", "Ana Souza");
    salvar();
    await waitFor(() => expect(banco.criarNegocio).toHaveBeenCalledTimes(1));
    expect(banco.criarNegocio).toHaveBeenCalledWith(expect.objectContaining({ owner_id: null }));
  });

  it("ao editar, o responsável é o do negócio, não o do filtro", async () => {
    montar({ deal: EDITAR, defaultOwnerId: "u7" });
    salvar();
    await waitFor(() => expect(banco.editarNegocio).toHaveBeenCalledTimes(1));
    expect(banco.editarNegocio).toHaveBeenCalledWith(expect.objectContaining({ owner_id: null }));
  });

  it("diz 'Responsável', não 'Owner', e rola por dentro no celular", () => {
    montar();
    expect(screen.getByText("Responsável")).toBeInTheDocument();
    expect(screen.queryByText("Owner")).toBeNull();
    expect(screen.getByTestId("deal-dialog")).toHaveClass("max-h-[90dvh]", "overflow-y-auto");
  });
});

describe("DealFormDialog: foco inicial", () => {
  it("o \"Preencher\" do negócio completo abre com o foco no campo que falta", async () => {
    modelo("b2b");
    montar({ deal: EDITAR, focoInicial: "close_date" });
    await waitFor(() => expect(screen.getByLabelText("Previsão de fechamento")).toHaveFocus());
  });

  it("o campo pedido desativado (contato antes da organização chegar): o foco fica dentro da janela", async () => {
    banco.org = { data: undefined, isError: false };
    montar({ deal: EDITAR, focoInicial: "contact" });
    expect(campo("Contato")).toBeDisabled();
    await waitFor(() => expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement));
    expect(campo("Contato")).not.toHaveFocus();
  });

  it("sem foco pedido, o foco fica onde sempre ficou", async () => {
    modelo("b2b");
    montar({ deal: EDITAR });
    await waitFor(() => expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement));
    expect(screen.getByLabelText("Previsão de fechamento")).not.toHaveFocus();
  });
});
