import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SeuCRMSettings from "./SeuCRMSettings";
import PrimeirosPassosSettings from "./PrimeirosPassosSettings";
import { s as estilosDosPassos } from "./primeiros-passos/estilos";
import type { PropsPlanejadorDoCRM } from "@/components/modelo/PlanejadorDoCRM";
import { MOTIVO_FUNIL_EM_CONFIGURACOES, type ModeloDoCRM, type RascunhoDoModelo } from "@/lib/modeloDoCRM";
import { bloco, lerCss } from "@/test/css";

const { estado, chamadas, planejador, ORG } = vi.hoisted(() => ({
  ORG: { business_sector: "servicos", name: "Oficina Azul" } as unknown,
  estado: {
    modelo: { modelo: null as unknown, carregando: false },
    org: { isLoading: false, data: undefined as unknown },
    funil: { etapas: ["Novo", "Proposta", "Ganho"], negocios: 2, carregando: false, erro: false },
  },
  chamadas: {
    guardar: vi.fn(),
    reler: vi.fn(),
    relerOrganizacao: vi.fn(),
    sucesso: vi.fn(),
    funilMontou: vi.fn(),
  },
  planejador: { props: null as PropsPlanejadorDoCRM | null },
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: { success: chamadas.sucesso, error: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "user-9" } }) }));
vi.mock("@/hooks/useSetup", () => ({
  useOrganization: () => ({
    data: estado.org.data,
    isLoading: estado.org.isLoading,
    refetch: chamadas.relerOrganizacao,
  }),
}));
// Os hooks são falsos; o texto do erro ao guardar é o de verdade.
vi.mock("@/hooks/useModeloDoCRM", async (original) => ({
  textoDoErroAoGuardarModelo: (await original<typeof import("@/hooks/useModeloDoCRM")>()).textoDoErroAoGuardarModelo,
  useModeloDoCRM: () => estado.modelo,
  useGuardarModeloDoCRM: () => ({ mutateAsync: chamadas.guardar }),
  useFunilAtual: () => {
    chamadas.funilMontou();
    return { ...estado.funil, reler: chamadas.reler };
  },
}));
// Primeiros passos inteira só no teste da seção sem caixa: as outras seções têm testes próprios.
vi.mock("./OnboardingSettings", () => ({ default: () => null }));
vi.mock("./KitInicialSettings", () => ({ default: () => null }));
vi.mock("./DemonstrationSettings", () => ({ default: () => null }));
vi.mock("@/components/modelo/PlanejadorDoCRM", () => ({
  PlanejadorDoCRM: (p: PropsPlanejadorDoCRM) => {
    planejador.props = p;
    return (
      <div data-testid="planejador-do-crm" data-vista={p.vistaInicial}>
        <h3>Para que você vai usar o CRM?</h3>
        {p.erro ? <p data-testid="modelo-erro">{p.erro}</p> : null}
      </div>
    );
  },
}));

const RASCUNHO: RascunhoDoModelo = {
  objetivos: ["vender", "atender"],
  principal: "atender",
  texto_livre: "",
  // O Dashboard em primeiro, como todo modelo sai das regras e da leitura.
  areas: ["dashboard", "whatsapp", "contatos", "negocios"],
  abre_em: "whatsapp",
};
const GUARDADO: ModeloDoCRM = { ...RASCUNHO, versao: 1, aprovado_em: "2026-11-01T12:00:00.000Z", aprovado_por: "user-1" };
/** O que outro admin guardou depois que esta aba leu a organização. */
const DO_OUTRO_ADMIN: ModeloDoCRM = {
  ...GUARDADO,
  objetivos: ["produtos"],
  principal: "produtos",
  areas: ["dashboard", "produtos", "contatos"],
  abre_em: "produtos",
  aprovado_em: "2026-11-09T09:00:00.000Z",
  aprovado_por: "user-2",
};

beforeEach(() => {
  estado.modelo = { modelo: null, carregando: false };
  estado.org = { isLoading: false, data: ORG };
  estado.funil = { etapas: ["Novo", "Proposta", "Ganho"], negocios: 2, carregando: false, erro: false };
  chamadas.guardar.mockReset().mockResolvedValue(undefined);
  chamadas.reler.mockReset();
  chamadas.relerOrganizacao.mockReset().mockResolvedValue({});
  chamadas.sucesso.mockReset();
  chamadas.funilMontou.mockReset();
  planejador.props = null;
});

/** O contêiner da espera ao abrir (o esqueleto do planejador). */
const espera = () => screen.getByRole("status", { name: "Abrindo o seu CRM" }).parentElement!;
const titulo = () => screen.getByRole("heading", { name: "Para que você vai usar o CRM?" });

/** Clica com o foco no botão, como pelo teclado, e espera o planejador abrir. */
async function abrirPor(testId: string) {
  const botao = screen.getByTestId(testId);
  botao.focus();
  fireEvent.click(botao);
  return screen.findByTestId("planejador-do-crm");
}

describe("SeuCRMSettings: o resumo", () => {
  it("sem modelo: o convite e o botão Planejar; o funil não é lido", () => {
    render(<SeuCRMSettings />);
    expect(screen.getByText("Diga para que a empresa usa o CRM e eu monto o menu e a tela inicial.")).toBeInTheDocument();
    expect(screen.getByTestId("seu-crm-planejar")).toHaveTextContent("Planejar o meu CRM");
    expect(screen.queryByTestId("seu-crm-resumo")).not.toBeInTheDocument();
    expect(screen.queryByTestId("planejador-do-crm")).not.toBeInTheDocument();
    expect(chamadas.funilMontou).not.toHaveBeenCalled();
    expect(chamadas.relerOrganizacao).not.toHaveBeenCalled();
  });

  it("com modelo: objetivo principal, tela inicial e áreas do menu", () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    render(<SeuCRMSettings />);
    const resumo = screen.getByTestId("seu-crm-resumo");
    expect(resumo).toHaveTextContent("Objetivo principal: Atender clientes com a IA.");
    expect(resumo).toHaveTextContent("Abre em: WhatsApp.");
    expect(resumo).toHaveTextContent("No menu: Dashboard, WhatsApp, Contatos e Negócios.");
    expect(screen.getByTestId("seu-crm-ajustar")).toHaveTextContent("Ajustar");
    expect(screen.getByTestId("seu-crm-mudar-objetivo")).toHaveTextContent("Mudar o objetivo");
    expect(screen.queryByTestId("seu-crm-planejar")).not.toBeInTheDocument();
  });

  it("os botões são os do kit, sem cartão próprio (o cartão é o da seção)", () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    const { container } = render(<SeuCRMSettings />);
    for (const id of ["seu-crm-ajustar", "seu-crm-mudar-objetivo"]) {
      expect(screen.getByTestId(id)).toHaveAttribute("data-variante", "contorno");
    }
    expect(container.querySelector("[data-recheio], .bg-card")).toBeNull();
  });

  it("enquanto a organização é lida, o esqueleto, sem oferecer Planejar (mesmo depois do teto da espera do menu)", () => {
    // O `carregando` do modelo já acabou (o teto), mas a organização não chegou.
    estado.org = { isLoading: true, data: undefined };
    const { rerender } = render(<SeuCRMSettings />);
    expect(screen.getByTestId("seu-crm")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status", { name: "Carregando o seu CRM" })).toBeInTheDocument();
    expect(screen.queryByTestId("seu-crm-planejar")).not.toBeInTheDocument();

    estado.org = { isLoading: false, data: ORG };
    rerender(<SeuCRMSettings />);
    expect(screen.getByTestId("seu-crm")).not.toHaveAttribute("aria-busy");
    expect(screen.getByTestId("seu-crm-planejar")).toBeInTheDocument();
  });
});

describe("SeuCRMSettings: o planejador", () => {
  it("Planejar abre nos objetivos, com as props de Configurações", async () => {
    render(<SeuCRMSettings />);
    expect(await abrirPor("seu-crm-planejar")).toHaveAttribute("data-vista", "objetivos");
    const p = planejador.props!;
    expect(p.lugar).toBe("configuracoes");
    expect(p.rotuloAprovar).toBe("Guardar");
    expect(p.inicial).toBeNull();
    expect(p.setor).toBe("servicos");
    expect(p.empresa).toBe("Oficina Azul");
    expect(p.funil).toEqual({ etapas: ["Novo", "Proposta", "Ganho"], editavel: false, motivo: MOTIVO_FUNIL_EM_CONFIGURACOES });
    expect(screen.getByTestId("planejador-do-crm").closest("[data-identidade]")).toHaveAttribute("data-identidade", "via");
  });

  it("Ajustar abre na prévia, com o modelo guardado", async () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    render(<SeuCRMSettings />);
    expect(await abrirPor("seu-crm-ajustar")).toHaveAttribute("data-vista", "previa");
    expect(planejador.props!.inicial).toEqual(GUARDADO);
  });

  it("Mudar o objetivo abre nos objetivos", async () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    render(<SeuCRMSettings />);
    expect(await abrirPor("seu-crm-mudar-objetivo")).toHaveAttribute("data-vista", "objetivos");
  });

  it("enquanto o funil carrega, o esqueleto no lugar do planejador", async () => {
    estado.funil = { ...estado.funil, carregando: true };
    render(<SeuCRMSettings />);
    fireEvent.click(screen.getByTestId("seu-crm-planejar"));
    await act(async () => {});
    expect(screen.queryByTestId("planejador-do-crm")).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Abrindo o seu CRM" })).toBeInTheDocument();
  });

  it("erro ao ler o funil: o aviso, Tentar de novo relê e Cancelar volta", async () => {
    estado.funil = { ...estado.funil, erro: true };
    render(<SeuCRMSettings />);
    fireEvent.click(screen.getByTestId("seu-crm-planejar"));
    expect(screen.getByText("Não consegui abrir o seu CRM agora. Confira a sua internet e tente de novo.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(chamadas.reler).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByTestId("seu-crm-planejar")).toBeInTheDocument();
    await act(async () => {});
  });

  it("Guardar grava o modelo e volta ao resumo, sem aviso de sucesso (o resumo e o menu já mostram a mudança)", async () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    render(<SeuCRMSettings />);
    await abrirPor("seu-crm-ajustar");
    act(() => planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: null }));
    expect(planejador.props!.guardando).toBe(true);
    await waitFor(() => expect(screen.getByTestId("seu-crm-resumo")).toBeInTheDocument());
    expect(chamadas.guardar).toHaveBeenCalledTimes(1);
    expect(chamadas.guardar.mock.calls[0][0]).toMatchObject({ ...RASCUNHO, versao: 1, aprovado_por: "user-9" });
    expect(chamadas.sucesso).not.toHaveBeenCalled();
    expect(screen.queryByTestId("planejador-do-crm")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId("seu-crm-ajustar"));
  });

  it("duplo Guardar grava uma vez só", async () => {
    render(<SeuCRMSettings />);
    await abrirPor("seu-crm-planejar");
    act(() => {
      planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: null });
      planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: null });
    });
    await waitFor(() => expect(screen.queryByTestId("planejador-do-crm")).not.toBeInTheDocument());
    expect(chamadas.guardar).toHaveBeenCalledTimes(1);
  });

  it("enquanto guarda, Cancelar fica parado; volta quando a gravação falha", async () => {
    let falhar: (e: unknown) => void = () => {};
    chamadas.guardar.mockReturnValue(new Promise((_ok, f) => (falhar = f)));
    render(<SeuCRMSettings />);
    await abrirPor("seu-crm-planejar");
    act(() => planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: null }));
    const cancelar = screen.getByRole("button", { name: "Cancelar" });
    expect(cancelar).toBeDisabled();
    fireEvent.click(cancelar);
    expect(screen.getByTestId("planejador-do-crm")).toBeInTheDocument();
    await act(async () => falhar(new TypeError("Failed to fetch")));
    expect(screen.getByRole("button", { name: "Cancelar" })).not.toBeDisabled();
  });

  it("falha de rede ao guardar: o erro manda conferir a internet, e o planejador continua aberto e sem aviso de sucesso", async () => {
    chamadas.guardar.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<SeuCRMSettings />);
    await abrirPor("seu-crm-planejar");
    act(() => planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: null }));
    await waitFor(() =>
      expect(planejador.props!.erro).toBe("Não consegui guardar o seu CRM agora. Confira a sua internet e tente de novo."),
    );
    expect(screen.getByTestId("planejador-do-crm")).toBeInTheDocument();
    expect(planejador.props!.guardando).toBe(false);
    expect(chamadas.sucesso).not.toHaveBeenCalled();
  });

  it.each([
    ["o banco barrou (0 linhas)", new Error("Só quem administra a conta altera o CRM."), "Só quem administra a conta altera o CRM."],
    [
      "erro do banco",
      new Error("Could not find the 'crm_model' column of 'organizations' in the schema cache"),
      "Não consegui guardar o seu CRM agora. Tente de novo em alguns minutos.",
    ],
  ])("%s ao guardar: o texto não culpa a internet", async (_caso, falha, texto) => {
    chamadas.guardar.mockRejectedValue(falha);
    render(<SeuCRMSettings />);
    await abrirPor("seu-crm-planejar");
    act(() => planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: null }));
    await waitFor(() => expect(planejador.props!.erro).toBe(texto));
  });

  it("Cancelar fecha sem gravar", async () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    render(<SeuCRMSettings />);
    await abrirPor("seu-crm-ajustar");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByTestId("planejador-do-crm")).not.toBeInTheDocument();
    expect(screen.getByTestId("seu-crm-resumo")).toBeInTheDocument();
    expect(chamadas.guardar).not.toHaveBeenCalled();
  });
});

describe("SeuCRMSettings: a organização é relida ao abrir", () => {
  it("Ajustar relê a organização e abre com o modelo de agora, não com o do cache da aba", async () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    let terminar: (lida: unknown) => void = () => {};
    chamadas.relerOrganizacao.mockReturnValue(new Promise((ok) => (terminar = ok)));
    render(<SeuCRMSettings />);
    fireEvent.click(screen.getByTestId("seu-crm-ajustar"));
    expect(chamadas.relerOrganizacao).toHaveBeenCalledTimes(1);
    // O funil já chegou, a organização não: o planejador espera.
    expect(screen.queryByTestId("planejador-do-crm")).not.toBeInTheDocument();
    expect(espera()).toHaveAttribute("aria-busy", "true");

    // A releitura traz o modelo que outro admin guardou (o resto da tela ainda tem o do cache).
    await act(async () => terminar({ data: { name: "Oficina Azul", crm_model: DO_OUTRO_ADMIN } }));
    expect(screen.getByTestId("planejador-do-crm")).toHaveAttribute("data-vista", "previa");
    expect(planejador.props!.inicial).toEqual(DO_OUTRO_ADMIN);
  });

  it("Planejar também relê: um modelo guardado por outro admin vem para o planejador", async () => {
    let terminar: (lida: unknown) => void = () => {};
    chamadas.relerOrganizacao.mockReturnValue(new Promise((ok) => (terminar = ok)));
    render(<SeuCRMSettings />);
    fireEvent.click(screen.getByTestId("seu-crm-planejar"));
    expect(chamadas.relerOrganizacao).toHaveBeenCalledTimes(1);
    await act(async () => terminar({ data: { name: "Oficina Azul", crm_model: DO_OUTRO_ADMIN } }));
    expect(planejador.props!.inicial).toEqual(DO_OUTRO_ADMIN);
  });

  it("se a releitura falha, abre com o que tem", async () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    chamadas.relerOrganizacao.mockRejectedValue(new Error("rede"));
    render(<SeuCRMSettings />);
    expect(await abrirPor("seu-crm-mudar-objetivo")).toHaveAttribute("data-vista", "objetivos");
    expect(planejador.props!.inicial).toEqual(GUARDADO);
  });
});

describe("SeuCRMSettings: o foco", () => {
  it("na espera, o foco vai para o contêiner dela; com o planejador na tela, para o título", async () => {
    let terminar: (lida: unknown) => void = () => {};
    chamadas.relerOrganizacao.mockReturnValue(new Promise((ok) => (terminar = ok)));
    render(<SeuCRMSettings />);
    const planejar = screen.getByTestId("seu-crm-planejar");
    planejar.focus();
    fireEvent.click(planejar);
    expect(document.activeElement).toBe(espera());
    expect(espera()).toHaveAttribute("tabindex", "-1");
    await act(async () => terminar({ data: { name: "Oficina Azul", crm_model: null } }));
    expect(document.activeElement).toBe(titulo());
  });

  it("o foco vai para o título também na 2ª vez que abre, e volta ao botão que abriu ao fechar", async () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    render(<SeuCRMSettings />);
    await abrirPor("seu-crm-ajustar");
    expect(document.activeElement).toBe(titulo());
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(document.activeElement).toBe(screen.getByTestId("seu-crm-ajustar"));

    await abrirPor("seu-crm-mudar-objetivo");
    expect(document.activeElement).toBe(titulo());
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(document.activeElement).toBe(screen.getByTestId("seu-crm-mudar-objetivo"));
  });

  it("Guardar depois de Mudar o objetivo devolve o foco a Mudar o objetivo", async () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    render(<SeuCRMSettings />);
    await abrirPor("seu-crm-mudar-objetivo");
    act(() => planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: null }));
    await waitFor(() => expect(screen.getByTestId("seu-crm-resumo")).toBeInTheDocument());
    expect(document.activeElement).toBe(screen.getByTestId("seu-crm-mudar-objetivo"));
  });

  it("o primeiro Guardar (Planejar some) leva o foco a Ajustar; Cancelar sem modelo volta a Planejar", async () => {
    chamadas.guardar.mockImplementation(async () => {
      estado.modelo = { modelo: GUARDADO, carregando: false };
    });
    const { unmount } = render(<SeuCRMSettings />);
    await abrirPor("seu-crm-planejar");
    act(() => planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: null }));
    await waitFor(() => expect(screen.getByTestId("seu-crm-resumo")).toBeInTheDocument());
    expect(document.activeElement).toBe(screen.getByTestId("seu-crm-ajustar"));
    unmount();

    estado.modelo = { modelo: null, carregando: false };
    render(<SeuCRMSettings />);
    await abrirPor("seu-crm-planejar");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(document.activeElement).toBe(screen.getByTestId("seu-crm-planejar"));
  });

  it("erro ao ler o funil: o foco vai para Tentar de novo, e volta para ele depois de um Tentar de novo que falha", async () => {
    estado.funil = { ...estado.funil, erro: true };
    const { rerender } = render(<SeuCRMSettings />);
    const planejar = screen.getByTestId("seu-crm-planejar");
    planejar.focus();
    fireEvent.click(planejar);
    await act(async () => {});
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tentar de novo" }));

    // Tentar de novo: a releitura volta à espera (o botão some) e falha outra vez.
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    estado.funil = { ...estado.funil, erro: false, carregando: true };
    rerender(<SeuCRMSettings />);
    expect(document.activeElement).toBe(espera());
    estado.funil = { ...estado.funil, erro: true, carregando: false };
    rerender(<SeuCRMSettings />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Tentar de novo" }));
  });
});

describe("SeuCRMSettings: a organização que não foi lida", () => {
  const ERRO = "Não consegui abrir o seu CRM agora. Confira a sua internet e tente de novo.";
  const tentar = () => screen.getByTestId("seu-crm-tentar-de-novo");

  /** A releitura fica pendente e, como no React Query sem dado, volta a organização a "carregando". */
  function relerPendente() {
    let terminar: (lida: unknown) => void = () => {};
    chamadas.relerOrganizacao.mockImplementation(() => {
      estado.org = { isLoading: true, data: undefined };
      return new Promise((ok) => (terminar = ok));
    });
    return (lida: unknown) => terminar(lida);
  }

  beforeEach(() => {
    estado.org = { isLoading: false, data: undefined };
  });

  it("leitura em erro e sem dado: o erro e Tentar de novo, sem Planejar nem o resumo", () => {
    estado.modelo = { modelo: null, carregando: false };
    render(<SeuCRMSettings />);
    expect(screen.getByTestId("seu-crm-erro-ao-abrir")).toHaveTextContent(ERRO);
    expect(screen.getByTestId("seu-crm-erro-ao-abrir").parentElement).toHaveAttribute("aria-live", "assertive");
    expect(tentar()).toHaveTextContent("Tentar de novo");
    expect(screen.queryByTestId("seu-crm-planejar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("seu-crm-resumo")).not.toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Carregando o seu CRM" })).not.toBeInTheDocument();
    expect(screen.getByTestId("seu-crm")).not.toHaveAttribute("aria-busy");
  });

  it("a região viva já existe antes do texto (no carregamento inicial)", () => {
    estado.org = { isLoading: true, data: undefined };
    const { rerender } = render(<SeuCRMSettings />);
    const regiao = screen.getByTestId("seu-crm").querySelector('[aria-live="assertive"]');
    expect(regiao).toBeEmptyDOMElement();
    estado.org = { isLoading: false, data: undefined };
    rerender(<SeuCRMSettings />);
    expect(screen.getByTestId("seu-crm").querySelector('[aria-live="assertive"]')).toBe(regiao);
    expect(regiao).toHaveTextContent(ERRO);
  });

  it("Tentar de novo relê uma vez e o botão fica na tela, carregando, até a leitura voltar; se falha, o foco fica nele", async () => {
    const terminar = relerPendente();
    const { rerender } = render(<SeuCRMSettings />);
    tentar().focus();
    fireEvent.click(tentar());
    expect(chamadas.relerOrganizacao).toHaveBeenCalledTimes(1);
    rerender(<SeuCRMSettings />);
    // A organização está "carregando" de novo, mas o erro não vira esqueleto.
    expect(screen.queryByRole("status", { name: "Carregando o seu CRM" })).not.toBeInTheDocument();
    expect(screen.getByTestId("seu-crm-erro-ao-abrir")).toBeInTheDocument();
    expect(tentar()).toHaveAttribute("aria-busy", "true");
    expect(tentar()).toHaveAttribute("aria-disabled", "true");
    expect(document.activeElement).toBe(tentar());
    fireEvent.click(tentar());
    expect(chamadas.relerOrganizacao).toHaveBeenCalledTimes(1);

    // Falha outra vez: o botão volta ao normal, com o foco nele.
    await act(async () => {
      estado.org = { isLoading: false, data: undefined };
      terminar({ data: undefined, isError: true });
    });
    expect(tentar()).not.toHaveAttribute("aria-busy");
    expect(tentar()).not.toHaveAttribute("aria-disabled");
    expect(document.activeElement).toBe(tentar());
    expect(screen.queryByTestId("seu-crm-planejar")).not.toBeInTheDocument();
  });

  it("Tentar de novo que dá certo: o resumo entra e o foco vai para o primeiro botão dele", async () => {
    estado.modelo = { modelo: GUARDADO, carregando: false };
    const terminar = relerPendente();
    render(<SeuCRMSettings />);
    tentar().focus();
    fireEvent.click(tentar());
    await act(async () => {
      estado.org = { isLoading: false, data: ORG };
      terminar({ data: ORG });
    });
    expect(screen.queryByTestId("seu-crm-tentar-de-novo")).not.toBeInTheDocument();
    expect(screen.queryByTestId("seu-crm-erro-ao-abrir")).not.toBeInTheDocument();
    expect(screen.getByTestId("seu-crm-resumo")).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId("seu-crm-ajustar"));
  });

  it("Tentar de novo que dá certo sem modelo: o convite, com o foco em Planejar", async () => {
    const terminar = relerPendente();
    render(<SeuCRMSettings />);
    tentar().focus();
    fireEvent.click(tentar());
    await act(async () => {
      estado.org = { isLoading: false, data: ORG };
      terminar({ data: ORG });
    });
    expect(document.activeElement).toBe(screen.getByTestId("seu-crm-planejar"));
  });

  it("se a pessoa sai da seção enquanto relê, o foco não volta para ela", async () => {
    const terminar = relerPendente();
    render(
      <>
        <button type="button">Fora da seção</button>
        <SeuCRMSettings />
      </>,
    );
    tentar().focus();
    fireEvent.click(tentar());
    const fora = screen.getByRole("button", { name: "Fora da seção" });
    fora.focus();
    await act(async () => {
      estado.org = { isLoading: false, data: ORG };
      terminar({ data: ORG });
    });
    expect(screen.getByTestId("seu-crm-planejar")).toBeInTheDocument();
    expect(document.activeElement).toBe(fora);
  });

  it("um planejador aberto não dá lugar ao esqueleto da seção", async () => {
    estado.org = { isLoading: false, data: ORG };
    const { rerender } = render(<SeuCRMSettings />);
    await abrirPor("seu-crm-planejar");
    estado.org = { isLoading: true, data: undefined };
    rerender(<SeuCRMSettings />);
    expect(screen.getByTestId("planejador-do-crm")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Carregando o seu CRM" })).not.toBeInTheDocument();
  });
});

describe("SeuCRMSettings: o foco que tem dono", () => {
  it("se a pessoa põe o foco fora da seção durante a espera, ele fica lá quando o planejador abre", async () => {
    let terminar: (lida: unknown) => void = () => {};
    chamadas.relerOrganizacao.mockReturnValue(new Promise((ok) => (terminar = ok)));
    render(
      <>
        <button type="button">Fora da seção</button>
        <SeuCRMSettings />
      </>,
    );
    const planejar = screen.getByTestId("seu-crm-planejar");
    planejar.focus();
    fireEvent.click(planejar);
    expect(document.activeElement).toBe(espera());
    const fora = screen.getByRole("button", { name: "Fora da seção" });
    fora.focus();
    await act(async () => terminar({ data: { name: "Oficina Azul", crm_model: null } }));
    expect(screen.getByTestId("planejador-do-crm")).toBeInTheDocument();
    expect(document.activeElement).toBe(fora);
  });
});

describe("SeuCRMSettings: a seção sem caixa com o planejador aberto", () => {
  it("o planejador aberto marca a raiz desde a espera (a seção perde a caixa sem pular); fechado, não", async () => {
    let terminar: (lida: unknown) => void = () => {};
    chamadas.relerOrganizacao.mockReturnValue(new Promise((ok) => (terminar = ok)));
    render(<SeuCRMSettings />);
    expect(screen.getByTestId("seu-crm")).not.toHaveAttribute("data-planejando");
    fireEvent.click(screen.getByTestId("seu-crm-planejar"));
    expect(espera()).toBeInTheDocument();
    expect(screen.getByTestId("seu-crm")).toHaveAttribute("data-planejando");
    await act(async () => terminar({ data: { name: "Oficina Azul", crm_model: null } }));
    expect(screen.getByTestId("planejador-do-crm").closest("[data-planejando]")).toBe(screen.getByTestId("seu-crm"));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByTestId("seu-crm")).not.toHaveAttribute("data-planejando");
  });

  it("em Primeiros passos, O seu CRM deixa de ser caixa só com o planejador aberto, sem remontar o cartão", async () => {
    render(
      <MemoryRouter>
        <PrimeirosPassosSettings />
      </MemoryRouter>,
    );
    const secao = screen.getByTestId("settings-secao-seu-crm");
    const semCaixa = `.${estilosDosPassos.secaoDoCrm}:has([data-planejando])`;
    expect(secao).toHaveAttribute("data-tom", "branco");
    expect(secao.matches(semCaixa)).toBe(false);

    await abrirPor("seu-crm-planejar");
    expect(screen.getByTestId("settings-secao-seu-crm")).toBe(secao);
    expect(secao.matches(semCaixa)).toBe(true);
    // A regra tira o recheio (a largura volta ao planejador), o fundo e a linha do cartão.
    const regra = bloco(lerCss("components/settings/primeiros-passos/PrimeirosPassos.module.css"), ".secaoDoCrm:has([data-planejando])");
    for (const d of ["padding: 0", "background: transparent", "box-shadow: none"]) expect(regra, d).toContain(d);

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByTestId("planejador-do-crm")).not.toBeInTheDocument();
    expect(secao.matches(semCaixa)).toBe(false);
  });
});
