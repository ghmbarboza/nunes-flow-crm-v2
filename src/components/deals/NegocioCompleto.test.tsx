import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import DealDetailPage from "@/pages/DealDetailPage";
import type { Deal, PipelineStage } from "@/hooks/useDeals";
import { montarResumo } from "@/components/deals/negocio/resumo";
import { NegocioCompleto } from "./NegocioCompleto";

// Estado do useDeal que cada teste controla.
const consulta: { data: unknown; isLoading: boolean; error: unknown } = { data: null, isLoading: false, error: null };
const pedidos: Array<string | null> = [];
const { mut, edicao, visao, conversaProps, leitura, contatoEditado, cliente } = vi.hoisted(() => ({
  mut: { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false },
  edicao: {
    props: {} as {
      open?: boolean;
      focoInicial?: string;
      onOpenChange?: (aberta: boolean) => void;
      aoSalvar?: (s: { id: string; criado: boolean; desde: number }) => void;
    },
  },
  visao: { props: {} as Record<string, unknown> },
  conversaProps: { atual: {} as Record<string, unknown> },
  // O que o useResumoDoNegocio falso devolve além da conta.
  leitura: { estadoDasEtapas: "pronto" as "carregando" | "pronto" | "falhou", erroDasConversas: false },
  contatoEditado: { props: null as null | { open?: boolean; contact?: unknown; aoSalvar?: () => void } },
  cliente: { atual: null as null | import("@tanstack/react-query").QueryClient },
}));

const D1 = "11111111-1111-4111-8111-111111111111";
const APAGADO = "22222222-2222-4222-8222-222222222222";

const etapa = (id: string, order: number, extra: Partial<PipelineStage> = {}) =>
  ({ id, name: `Etapa ${id}`, order, color: "#000", pipeline_id: "p1", win_probability: order * 25, required_fields: [], ...extra }) as PipelineStage;
let etapas: PipelineStage[] = [];
let contato: unknown = null;

const negocio = {
  id: D1,
  title: "Contrato Acme",
  value: 12500,
  currency: "BRL",
  status: "open",
  probability: 40,
  ai_close_probability: null,
  close_date: null,
  closed_at: null,
  owner_id: null,
  stage_id: "s1",
  contact_id: null,
  company_id: null,
  created_at: "2026-11-10T12:00:00Z",
  stage: { id: "s1", name: "Etapa s1", color: "#000", order: 1, pipeline_id: "p1" },
  contact: null,
  company: null,
};

vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/hooks/useOrgMembers", () => ({ useOrgMemberNames: () => new Map() }));
vi.mock("@/hooks/usePipelines", () => ({ usePipelines: () => ({ data: [] }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useDeals", async (original) => {
  const real = await original<typeof import("@/hooks/useDeals")>();
  return {
    ...real,
    useDeal: (id: string | null) => {
      pedidos.push(id);
      return consulta;
    },
    useLossReasons: () => ({ data: [] }),
    useMoveDealStage: () => mut,
    useUpdateDeal: () => mut,
  };
});
vi.mock("@/components/deals/negocio/useResumoDoNegocio", () => ({
  useResumoDoNegocio: (deal: Deal) => ({
    resumo: montarResumo({
      deal, contato: null, etapas, conversas: [], atividades: [], entradaNaEtapa: null,
      ultimoEmail: null, ultimaLigacao: null, registroCompleto: true, hoje: "2026-11-20",
    }),
    contato,
    etapas,
    estadoDasEtapas: leitura.estadoDasEtapas,
    pronto: true,
    falhou: false,
    carregandoConversas: false,
    erroDasConversas: leitura.erroDasConversas,
  }),
}));
// As partes com consultas próprias têm teste próprio; aqui só importa o miolo.
vi.mock("@/components/deals/negocio/DadosDoNegocio", () => ({ DadosDoNegocio: () => null }));
vi.mock("@/components/deals/negocio/ConversaDoNegocio", () => ({
  ConversaDoNegocio: (props: Record<string, unknown>) => {
    conversaProps.atual = props;
    return <p data-testid="conversa-falsa">conversa</p>;
  },
}));
vi.mock("@/components/deals/negocio/VisaoGeral", () => ({
  VisaoGeral: (props: Record<string, unknown>) => {
    visao.props = props;
    return <p data-testid="visao-falsa">visão</p>;
  },
}));
vi.mock("@/components/deals/DealActivitiesSection", () => ({
  DealActivitiesSection: () => <p data-testid="atividades-falsas">atividades</p>,
}));
vi.mock("@/components/deals/DealTimeline", () => ({ DealTimeline: () => null }));
vi.mock("@/components/deals/DealFormDialog", () => ({
  DealFormDialog: (props: typeof edicao.props) => {
    edicao.props = props;
    return null;
  },
}));
vi.mock("@/components/contacts/ContactFormDialog", () => ({
  ContactFormDialog: (props: NonNullable<typeof contatoEditado.props>) => {
    contatoEditado.props = props;
    return null;
  },
}));

function OndeEstou() {
  const location = useLocation();
  return <p data-testid="onde">{location.pathname}</p>;
}

function comCliente(children: ReactNode) {
  cliente.atual = new QueryClient();
  return <QueryClientProvider client={cliente.atual}>{children}</QueryClientProvider>;
}

function abrirPagina(url: string) {
  return render(comCliente(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/deals/:id" element={<DealDetailPage />} />
        <Route path="/deals" element={<OndeEstou />} />
      </Routes>
    </MemoryRouter>,
  ));
}

function abrirNaJanela(id: string, aoMudar = vi.fn()) {
  render(comCliente(
    <MemoryRouter>
      <Dialog open onOpenChange={aoMudar}>
        <DialogContent aria-describedby={undefined}>
          <NegocioCompleto id={id} naJanela />
        </DialogContent>
      </Dialog>
    </MemoryRouter>,
  ));
  return aoMudar;
}

/** Abre o "···" do topo (o Radix abre o menu no Enter). */
function abrirMaisAcoes() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Mais ações do negócio" }), { key: "Enter" });
}

beforeEach(() => {
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  mut.mutateAsync.mockReset().mockResolvedValue(undefined);
  mut.isPending = false;
  consulta.data = null;
  consulta.isLoading = false;
  consulta.error = null;
  pedidos.length = 0;
  etapas = [etapa("s1", 1), etapa("s2", 2), etapa("s3", 3)];
  contato = null;
  edicao.props = {};
  visao.props = {};
  conversaProps.atual = {};
  leitura.estadoDasEtapas = "pronto";
  leitura.erroDasConversas = false;
  contatoEditado.props = null;
});

describe("DealDetailPage", () => {
  it("mostra o título, o valor, o caminho de volta e as ações do negócio da URL", () => {
    consulta.data = negocio;
    abrirPagina(`/deals/${D1}`);

    expect(pedidos).toContain(D1);
    expect(screen.getByRole("heading", { level: 1, name: "Contrato Acme" })).toBeInTheDocument();
    expect(screen.getByTestId("deal-value")).toHaveTextContent(/R\$\s*12\.500,00/);
    expect(screen.getByRole("link", { name: "Negócios" })).toHaveAttribute("href", "/deals");
    expect(screen.getByRole("button", { name: /Ganho/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mais ações do negócio" })).toBeInTheDocument();
  });

  it("negócio que não existe: avisa e o botão volta para a lista", () => {
    abrirPagina("/deals/sumiu");

    expect(screen.getByText("Negócio não encontrado")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voltar para negócios" }));
    expect(screen.getByTestId("onde")).toHaveTextContent("/deals");
  });

  it("com erro, a página continua mostrando a mensagem do erro", () => {
    consulta.error = new Error("Sem conexão com o servidor");
    abrirPagina(`/deals/${D1}`);
    expect(screen.getByText("Negócio não encontrado")).toBeInTheDocument();
    expect(screen.getByText("Sem conexão com o servidor")).toBeInTheDocument();
  });

  it("com id que não é uuid, a página ainda consulta o banco, como antes", () => {
    abrirPagina("/deals/sumiu");
    expect(pedidos).toContain("sumiu");
  });
});

describe("NegocioCompleto na janela", () => {
  it("o título do negócio dá nome à janela, e não há caminho de volta", () => {
    consulta.data = negocio;
    abrirNaJanela(D1);

    expect(screen.getByRole("dialog", { name: "Contrato Acme" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Contrato Acme" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Negócios" })).toBeNull();
  });

  it("a raiz leva a identidade (a janela é um portal, fora da página)", () => {
    consulta.data = negocio;
    abrirNaJanela(D1);
    expect(screen.getByTestId("negocio-completo")).toHaveAttribute("data-identidade", "via");
  });

  it("nenhum botão com nome da telemetria fica dentro de uma máscara (o clique perderia o nome)", () => {
    consulta.data = { ...negocio, contact: { id: "c1", first_name: "Marina", last_name: null, email: "m@x.com", phone: null, whatsapp_phone: null } };
    abrirNaJanela(D1);
    expect(document.querySelectorAll("[data-via-event]").length).toBeGreaterThan(0);
    expect(document.querySelectorAll("[data-via-mask] [data-via-event]")).toHaveLength(0);
  });

  it("enquanto carrega, a janela já tem nome", () => {
    consulta.isLoading = true;
    abrirNaJanela(D1);

    expect(screen.getByRole("dialog", { name: "Carregando negócio" })).toBeInTheDocument();
  });

  it("link velho: diz que o negócio não existe mais e o Fechar fecha a janela", () => {
    const aoMudar = abrirNaJanela(APAGADO);

    expect(screen.getByRole("dialog", { name: "Este negócio não existe mais." })).toBeInTheDocument();
    expect(screen.queryByText("Negócio não encontrado")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(aoMudar).toHaveBeenCalledWith(false);
  });

  it("falha na consulta: não diz que o negócio sumiu nem mostra o erro cru", () => {
    consulta.error = new Error("Sem conexão com o servidor");
    const aoMudar = abrirNaJanela(D1);

    expect(screen.getByRole("dialog", { name: "Não foi possível abrir o negócio." })).toBeInTheDocument();
    expect(screen.getByText("Tente de novo em instantes.")).toBeInTheDocument();
    expect(screen.queryByText("Sem conexão com o servidor")).toBeNull();
    expect(screen.queryByText("Este negócio não existe mais.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(aoMudar).toHaveBeenCalledWith(false);
  });

  it("link cortado (id que não é uuid): não existe mais, sem ir ao banco", () => {
    abrirNaJanela("11111111-1111");

    expect(screen.getByRole("dialog", { name: "Este negócio não existe mais." })).toBeInTheDocument();
    expect(pedidos).toContain(null);
    expect(pedidos).not.toContain("11111111-1111");
  });

  it("id recusado pelo Postgres (22P02) conta como não existe mais", () => {
    consulta.error = Object.assign(new Error("invalid input syntax for type uuid"), { code: "22P02" });
    abrirNaJanela(D1);

    expect(screen.getByRole("dialog", { name: "Este negócio não existe mais." })).toBeInTheDocument();
    expect(screen.queryByText("Tente de novo em instantes.")).toBeNull();
  });
});

describe("NegocioCompleto: editar pelo \"···\"", () => {
  it("o \"···\" do topo é compacto, como os botões ao lado", () => {
    consulta.data = negocio;
    abrirNaJanela(D1);
    expect(screen.getByRole("button", { name: "Mais ações do negócio" })).toHaveAttribute("data-tamanho", "compacto");
  });

  it("Editar negócio abre a edição com aoSalvar: o resultado aparece na hora, sem aviso", () => {
    consulta.data = negocio;
    abrirNaJanela(D1);
    expect(screen.queryByRole("button", { name: /^Editar/ })).toBeNull();

    abrirMaisAcoes();
    fireEvent.click(screen.getByRole("menuitem", { name: "Editar negócio" }));
    expect(edicao.props.open).toBe(true);
    expect(edicao.props.aoSalvar).toBeTypeOf("function");
    edicao.props.aoSalvar!({ id: D1, criado: false, desde: 0 });
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("NegocioCompleto: a régua move o negócio", () => {
  it("clicar noutra etapa move, com a probabilidade da etapa", async () => {
    consulta.data = negocio;
    abrirNaJanela(D1);
    const regua = screen.getByTestId("deal-regua");
    expect(within(regua).getByText("Etapa s1").closest("[aria-current]")).toHaveAttribute("aria-current", "step");

    const destino = within(regua).getAllByTestId("deal-etapa").find((e) => e.getAttribute("data-etapa-id") === "s3")!;
    await act(async () => fireEvent.click(destino));
    expect(mut.mutateAsync).toHaveBeenCalledWith({ id: D1, stageId: "s3", probability: 75, deEtapa: "s1" });
  });

  it("etapa com campo obrigatório faltando: avisa o que falta e não move", async () => {
    etapas = [etapa("s1", 1), etapa("s2", 2, { required_fields: [{ field: "deal.close_date" }] as never })];
    consulta.data = negocio;
    abrirNaJanela(D1);

    const destino = screen.getAllByTestId("deal-etapa").find((e) => e.getAttribute("data-etapa-id") === "s2")!;
    await act(async () => fireEvent.click(destino));
    expect(mut.mutateAsync).not.toHaveBeenCalled();
    const aviso = screen.getByTestId("required-fields-dialog");
    expect(aviso).toHaveTextContent('Campos obrigatórios para "Etapa s2"');
    expect(aviso).toHaveTextContent("Previsão de fechamento");
  });

  it("a regra da etapa lê o contato mais novo, o mesmo do aviso da Visão geral", async () => {
    etapas = [etapa("s1", 1), etapa("s2", 2, { required_fields: [{ field: "contact.email" }] as never })];
    // O recorte guardado no negócio ainda não tem o e-mail; o contato já tem.
    consulta.data = { ...negocio, contact_id: "c1", contact: { id: "c1", first_name: "Marina", last_name: null, email: null, phone: null, whatsapp_phone: null } };
    contato = { id: "c1", first_name: "Marina", email: "marina@x.com", phone: null, whatsapp_phone: null };
    abrirNaJanela(D1);

    const destino = screen.getAllByTestId("deal-etapa").find((e) => e.getAttribute("data-etapa-id") === "s2")!;
    await act(async () => fireEvent.click(destino));
    expect(screen.queryByTestId("required-fields-dialog")).toBeNull();
    expect(mut.mutateAsync).toHaveBeenCalledWith({ id: D1, stageId: "s2", probability: 50, deEtapa: "s1" });
  });

  it("negócio fechado: a régua é só leitura (sem botão de mover) e não move", async () => {
    consulta.data = { ...negocio, status: "won" };
    abrirNaJanela(D1);
    const regua = screen.getByTestId("deal-regua");
    expect(within(regua).queryAllByRole("button")).toHaveLength(0);
    expect(within(regua).getByText("Etapa s1").closest("[aria-current]")).toHaveAttribute("aria-current", "step");
    const destino = screen.getAllByTestId("deal-etapa").find((e) => e.getAttribute("data-etapa-id") === "s2")!;
    await act(async () => fireEvent.click(destino));
    expect(mut.mutateAsync).not.toHaveBeenCalled();
  });

  it("com a mudança a caminho, o segundo clique não move de novo", async () => {
    consulta.data = negocio;
    mut.isPending = true;
    abrirNaJanela(D1);
    const destino = screen.getAllByTestId("deal-etapa").find((e) => e.getAttribute("data-etapa-id") === "s3")!;
    expect(destino).toBeDisabled();
    await act(async () => fireEvent.click(destino));
    expect(mut.mutateAsync).not.toHaveBeenCalled();
  });

  it("enquanto as etapas carregam, a régua mostra a etapa guardada no negócio, e não Sem etapa", () => {
    etapas = [];
    leitura.estadoDasEtapas = "carregando";
    consulta.data = negocio;
    abrirNaJanela(D1);
    // A linha de cima da régua (o "Na etapa" da faixa também leva o nome).
    expect(screen.getByText("Etapa s1", { selector: "p span" })).toBeInTheDocument();
    expect(screen.queryByText("Sem etapa")).toBeNull();
    expect(screen.getByRole("status", { name: "Carregando as etapas" })).toBeInTheDocument();
  });

  it("as etapas que não vieram: a régua diz isso", () => {
    etapas = [];
    leitura.estadoDasEtapas = "falhou";
    consulta.data = negocio;
    abrirNaJanela(D1);
    expect(screen.getByText("Não deu para carregar as etapas agora.")).toBeInTheDocument();
    expect(screen.queryByTestId("deal-regua")).toBeNull();
  });
});

describe("NegocioCompleto: as abas", () => {
  it("abre na Visão geral, e as ações dela levam a outras abas", () => {
    consulta.data = negocio;
    abrirNaJanela(D1);
    expect(screen.getByRole("tab", { name: "Visão geral" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("visao-falsa")).toBeInTheDocument();

    act(() => (visao.props.aoIrPara as (aba: string) => void)("conversa"));
    expect(screen.getByRole("tab", { name: "Conversa" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("conversa-falsa")).toBeInTheDocument();
  });

  it("trocar de aba no clique mostra só a aba aberta", () => {
    consulta.data = negocio;
    abrirNaJanela(D1);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Atividades" }));
    expect(screen.getByTestId("atividades-falsas")).toBeInTheDocument();
    expect(screen.queryByTestId("visao-falsa")).toBeNull();
  });
});

describe("NegocioCompleto: a aba Conversa", () => {
  function abrirConversa() {
    abrirNaJanela(D1);
    act(() => (visao.props.aoIrPara as (aba: string) => void)("conversa"));
  }

  it("o vazio fala do contato mais novo, e não do recorte guardado no negócio", () => {
    consulta.data = { ...negocio, contact_id: "c1", contact: { id: "c1", first_name: "Mari", last_name: null, email: null, phone: null, whatsapp_phone: null } };
    contato = { id: "c1", first_name: "Marina", last_name: "Souza", email: null, phone: null, whatsapp_phone: null };
    abrirConversa();
    expect(conversaProps.atual.nomeDoContato).toBe("Marina Souza");
  });

  it("sem o contato carregado, vale o recorte do negócio", () => {
    consulta.data = { ...negocio, contact_id: "c1", contact: { id: "c1", first_name: "Mari", last_name: null, email: null, phone: null, whatsapp_phone: null } };
    abrirConversa();
    expect(conversaProps.atual.nomeDoContato).toBe("Mari");
  });

  it("o erro das conversas chega à aba", () => {
    leitura.erroDasConversas = true;
    consulta.data = negocio;
    abrirConversa();
    expect(conversaProps.atual.falhou).toBe(true);
  });
});

describe("NegocioCompleto: a coluna de dados presa no alto", () => {
  it("no largo, cabe na altura visível e rola por dentro", () => {
    const css = readFileSync(resolve(__dirname, "NegocioCompleto.module.css"), "utf8");
    const largo = css.slice(css.indexOf("@container negocio (min-width: 780px)"));
    const coluna = largo.slice(largo.indexOf(".colunas > :first-child"), largo.indexOf("}", largo.indexOf(".colunas > :first-child")));
    expect(coluna).toMatch(/position:\s*sticky/);
    // Abaixo do topo preso da casca (o tablet já tem o topo do celular).
    expect(coluna).toMatch(/top:\s*calc\(var\(--casca-topo, 0px\) \+ var\(--via-esp-4\)\)/);
    expect(coluna).toMatch(/max-height:\s*calc\(100dvh - var\(--negocio-topo/);
    expect(coluna).toMatch(/overflow-y:\s*auto/);
  });
});

describe("NegocioCompleto: Preencher", () => {
  it("campo do contato abre a edição do contato; salvar relê o negócio", () => {
    contato = { id: "c1", first_name: "Marina" };
    consulta.data = { ...negocio, contact_id: "c1" };
    abrirNaJanela(D1);
    // A janela do contato só monta aberta (ela lê todas as empresas).
    expect(contatoEditado.props).toBeNull();

    act(() => (visao.props.aoEditarContato as () => void)());
    expect(contatoEditado.props?.open).toBe(true);
    expect(contatoEditado.props?.contact).toBe(contato);

    const reler = vi.spyOn(cliente.atual!, "invalidateQueries");
    contatoEditado.props!.aoSalvar!();
    expect(reler).toHaveBeenCalledWith({ queryKey: ["deal", D1] });
  });

  it("campo do negócio abre a edição com o foco no campo que falta; o \"···\" abre sem foco pedido", () => {
    consulta.data = negocio;
    abrirNaJanela(D1);
    act(() => (visao.props.aoEditarNegocio as (campo?: string) => void)("close_date"));
    expect(edicao.props).toMatchObject({ open: true, focoInicial: "close_date" });

    act(() => (edicao.props as { onOpenChange?: (aberta: boolean) => void }).onOpenChange?.(false));
    abrirMaisAcoes();
    fireEvent.click(screen.getByRole("menuitem", { name: "Editar negócio" }));
    expect(edicao.props).toMatchObject({ open: true, focoInicial: undefined });
  });

  it("sem o contato carregado, cai na edição do negócio", () => {
    consulta.data = negocio;
    abrirNaJanela(D1);
    act(() => (visao.props.aoEditarContato as () => void)());
    expect(contatoEditado.props).toBeNull();
    expect(edicao.props.open).toBe(true);
  });
});

describe("NegocioCompleto: ganho, perdido e reaberto sem aviso de sucesso", () => {
  // A janela segue aberta e o selo e os botões mudam ali mesmo: o resultado já está à vista.
  it("Ganho grava e não dá aviso", async () => {
    consulta.data = negocio;
    abrirNaJanela(D1);
    await act(async () => fireEvent.click(screen.getByTestId("deal-mark-won")));
    expect(mut.mutateAsync).toHaveBeenCalledWith({ id: D1, status: "won", probability: 100 });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Perdido grava, fecha a confirmação e não dá aviso", async () => {
    consulta.data = negocio;
    abrirNaJanela(D1);
    fireEvent.click(screen.getByTestId("deal-mark-lost"));
    await act(async () => fireEvent.click(screen.getByTestId("deal-confirm-lost")));
    expect(mut.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ id: D1, status: "lost" }));
    expect(screen.queryByTestId("deal-confirm-lost")).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Reabrir grava e não dá aviso", async () => {
    consulta.data = { ...negocio, status: "won" };
    abrirNaJanela(D1);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Reabrir" })));
    expect(mut.mutateAsync).toHaveBeenCalledWith({ id: D1, status: "open", loss_reason_id: null });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("erro ao marcar continua avisando", async () => {
    consulta.data = negocio;
    mut.mutateAsync.mockRejectedValue(new Error("Sem conexão"));
    abrirNaJanela(D1);
    await act(async () => fireEvent.click(screen.getByTestId("deal-mark-won")));
    expect(toast.error).toHaveBeenCalledWith("Sem conexão");
  });
});
