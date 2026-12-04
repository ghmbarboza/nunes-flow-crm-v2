import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "./SettingsPage";
import { DADOS_DOS_ITENS, ITENS_DAS_CONFIGURACOES } from "@/components/settings/catalogo";
import { esquecerRolagemDaEntrada } from "@/components/settings/rolagem";
import { ehAlvoPermitido } from "@/components/assistente/cursor/alvos";
import { bloco, lerCss } from "@/test/css";

const auth = { isAdmin: true };

vi.mock("@/components/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));

// Cada item vira uma marca: o teste é da entrada, da página do item e das rotas, não do conteúdo.
const { marca } = vi.hoisted(() => ({
  marca: (nome: string) => () => ({ default: () => <div data-testid={`conteudo-${nome}`} /> }),
}));
vi.mock("@/components/settings/PerfilSettings", marca("perfil"));
vi.mock("@/components/settings/EmpresaSettings", marca("empresa"));
// Usuários com a seção da âncora antiga (/settings/security leva a #seguranca).
vi.mock("@/components/settings/UsuariosSettings", () => ({
  default: () => (
    <div data-testid="conteudo-team">
      <section id="seguranca" data-testid="secao-seguranca" />
    </div>
  ),
}));
vi.mock("@/components/settings/NotificationsTab", marca("notifications"));
vi.mock("@/components/settings/FunilSettings", marca("funil"));
vi.mock("@/components/settings/CaptureFormsSettings", marca("capture"));
vi.mock("@/components/settings/ImportacaoSettings", marca("importacao"));
vi.mock("@/components/settings/pontuacao/PontuacaoSettings", marca("pontuacao"));
vi.mock("@/components/settings/CanaisSettings", marca("canais"));
vi.mock("@/components/settings/AISettings", marca("ia"));
vi.mock("@/components/settings/AgendaSettings", marca("agenda"));
vi.mock("@/components/settings/AtendimentoSettings", marca("atendimento"));
vi.mock("@/components/settings/EmailSettings", marca("email"));
vi.mock("@/components/settings/AutomationsTab", marca("automations"));
vi.mock("@/pages/CampaignsPage", marca("campaigns"));
vi.mock("@/pages/LibraryPage", marca("library"));
vi.mock("@/components/settings/IntegrationsTab", marca("integrations"));
vi.mock("@/components/settings/ApiSettings", marca("api"));
vi.mock("@/components/settings/PrimeirosPassosSettings", marca("inicio"));

function Onde() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="onde">{`${pathname}${search}${hash}`}</output>;
}

// Navegar como o resto do app faria (outra tela, outra âncora), fora das Configurações.
let navegar: NavigateFunction = () => {};
function Navegador() {
  navegar = useNavigate();
  return null;
}

function abrir(caminho: string) {
  // O <main id="conteudo"> da casca: no computador é ele quem rola.
  return render(
    <main id="conteudo">
      <MemoryRouter initialEntries={[caminho]}>
        <Navegador />
        <Routes>
          <Route
            path="/settings/*"
            element={
              <>
                <SettingsPage />
                <Onde />
              </>
            }
          />
          <Route path="*" element={<Onde />} />
        </Routes>
      </MemoryRouter>
    </main>,
  );
}

/** Os grupos da entrada, cada um com o título e os nomes dos itens, na ordem da tela. */
function grupos() {
  return screen.getAllByTestId("config-grupo").map((g) => [
    within(g).getByRole("heading", { level: 2 }).textContent,
    within(g).getAllByTestId("config-item").map((el) => el.getAttribute("aria-label")),
  ]);
}

const original = window.matchMedia;
function noCelular() {
  window.matchMedia = ((consulta: string) => ({
    matches: consulta === "(max-width: 899px)",
    media: consulta,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  auth.isAdmin = true;
  esquecerRolagemDaEntrada();
});
afterEach(() => {
  window.matchMedia = original;
});

describe("a entrada das Configurações", () => {
  it("admin: o título, os grupos e os itens na ordem pedida, sem o menu de abas", () => {
    abrir("/settings");
    expect(screen.getByRole("heading", { level: 1, name: "Configurações" })).toBeInTheDocument();
    expect(grupos()).toEqual([
      ["Conta", ["Seu perfil", "Empresa", "Usuários", "Notificações"]],
      ["Vendas", ["Funil", "Formulários", "Importação", "Pontuação"]],
      ["Atendimento", ["Canais", "IA", "Agenda", "Respostas rápidas", "E-mail"]],
      ["Automação", ["Automações", "Campanhas", "Biblioteca de modelos"]],
      ["Conexões", ["Integrações", "API"]],
      ["Começar", ["Primeiros passos"]],
    ]);
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByTestId(/^conteudo-/)).not.toBeInTheDocument();
  });

  it("membro: só o que é de todos, sem grupo vazio", () => {
    auth.isAdmin = false;
    abrir("/settings");
    expect(grupos()).toEqual([
      ["Conta", ["Seu perfil", "Usuários", "Notificações"]],
      ["Vendas", ["Funil"]],
      ["Atendimento", ["Agenda", "Respostas rápidas"]],
      ["Automação", ["Automações", "Campanhas", "Biblioteca de modelos"]],
    ]);
  });

  it("cada item é um link para a página dele, com a linha do que faz como descrição", () => {
    abrir("/settings");
    for (const item of ITENS_DAS_CONFIGURACOES) {
      const link = screen.getByRole("link", { name: DADOS_DOS_ITENS[item].titulo });
      expect(link, item).toHaveAttribute("href", `/settings/${item}`);
      expect(link, item).toHaveAccessibleDescription(DADOS_DOS_ITENS[item].descricao);
    }
  });

  it("cada item é alvo do cursor da assistente (config-aba-<item>), aceito por ele", () => {
    abrir("/settings");
    const itens = screen.getAllByTestId("config-item");
    expect(itens).toHaveLength(ITENS_DAS_CONFIGURACOES.length);
    for (const item of ITENS_DAS_CONFIGURACOES) {
      const el = itens.find((i) => i.getAttribute("data-item") === item);
      expect(el, item).toHaveAttribute("data-assistente-alvo", `config-aba-${item}`);
      expect(ehAlvoPermitido(el!), item).toBe(true);
    }
  });

  it("tocar no item abre a página dele", () => {
    abrir("/settings");
    fireEvent.click(screen.getByRole("link", { name: "IA" }));
    expect(screen.getByTestId("onde")).toHaveTextContent(/^\/settings\/ia$/);
    expect(screen.getByRole("heading", { level: 1, name: "IA" })).toBeInTheDocument();
    expect(screen.getByTestId("conteudo-ia")).toBeInTheDocument();
  });

  it("no celular, cada grupo é uma lista: as mesmas linhas, links e alvos, com a seta", () => {
    noCelular();
    const { container } = abrir("/settings");
    expect(grupos()[0]).toEqual(["Conta", ["Seu perfil", "Empresa", "Usuários", "Notificações"]]);
    const perfil = screen.getByRole("link", { name: "Seu perfil" });
    expect(perfil).toHaveAttribute("href", "/settings/perfil");
    expect(perfil).toHaveAttribute("data-assistente-alvo", "config-aba-perfil");
    expect(perfil).toHaveAccessibleDescription("Seu nome, foto, telefone e senha.");
    // A linha não é o cartão do kit (que é do computador): leva a seta no fim.
    expect(perfil).not.toHaveAttribute("data-interativo");
    expect(perfil.querySelector("svg:last-child")).not.toBeNull();
    expect(container.querySelectorAll("[data-interativo]")).toHaveLength(0);
  });

  it("no computador, cada item é o cartão do kit que responde ao hover", () => {
    abrir("/settings");
    for (const el of screen.getAllByTestId("config-item")) expect(el).toHaveAttribute("data-interativo");
  });
});

describe("a página do item", () => {
  it("o h1 é o nome do item; 'Configurações', em cima, volta à entrada", () => {
    abrir("/settings/funil");
    expect(screen.getByRole("heading", { level: 1, name: "Funil" })).toBeInTheDocument();
    expect(screen.getByTestId("conteudo-funil")).toBeInTheDocument();
    const voltar = screen.getByTestId("config-voltar");
    expect(voltar).toHaveAccessibleName("Configurações");
    expect(voltar).toHaveAttribute("href", "/settings");
    fireEvent.click(voltar);
    expect(screen.getByTestId("onde")).toHaveTextContent(/^\/settings$/);
    expect(screen.getByRole("heading", { level: 1, name: "Configurações" })).toBeInTheDocument();
  });

  it.each(ITENS_DAS_CONFIGURACOES.map((item) => [item]))("/settings/%s abre o conteúdo do item, com o título dele", (item) => {
    abrir(`/settings/${item}`);
    expect(screen.getByRole("heading", { level: 1, name: DADOS_DOS_ITENS[item].titulo })).toBeInTheDocument();
    expect(screen.getByTestId(`conteudo-${item}`)).toBeInTheDocument();
    expect(screen.queryByTestId("config-grupo")).not.toBeInTheDocument();
  });

  it("item de admin aberto pelo membro: o aviso no lugar do conteúdo", () => {
    auth.isAdmin = false;
    const { unmount } = abrir("/settings/canais");
    expect(screen.getByRole("heading", { level: 1, name: "Canais" })).toBeInTheDocument();
    expect(screen.queryByTestId("conteudo-canais")).not.toBeInTheDocument();
    expect(screen.getByTestId("settings-so-admin")).toHaveTextContent("Esta parte é só para administradores.");
    unmount();
    abrir("/settings/empresa");
    expect(screen.queryByTestId("conteudo-empresa")).not.toBeInTheDocument();
    expect(screen.getByTestId("settings-so-admin")).toBeInTheDocument();
  });

  it("o item de todos abre para o membro, sem o aviso", () => {
    auth.isAdmin = false;
    abrir("/settings/perfil");
    expect(screen.getByTestId("conteudo-perfil")).toBeInTheDocument();
    expect(screen.queryByTestId("settings-so-admin")).not.toBeInTheDocument();
  });
});

describe("os endereços", () => {
  it.each([
    ["/settings/general", "/settings/perfil", "conteudo-perfil"],
    ["/settings/automations?secao=funil", "/settings/funil", "conteudo-funil"],
    ["/settings/integrations?integration=channels", "/settings/canais", "conteudo-canais"],
    ["/settings/pipeline", "/settings/funil", "conteudo-funil"],
    ["/settings/channels", "/settings/canais", "conteudo-canais"],
    ["/settings/sequences", "/settings/automations?secao=cadencias", "conteudo-automations"],
    ["/settings/security", "/settings/team#seguranca", "conteudo-team"],
    ["/settings/demonstration", "/settings/inicio#demonstracao", "conteudo-inicio"],
    ["/settings/follow-up", "/settings/automations?secao=cadencias", "conteudo-automations"],
    ["/settings/onboarding", "/settings/inicio", "conteudo-inicio"],
  ])("o link antigo %s vai para %s", (antigo, novo, conteudo) => {
    abrir(antigo);
    expect(screen.getByTestId("onde").textContent).toBe(novo);
    expect(screen.getByTestId(conteudo)).toBeInTheDocument();
  });

  it("o link antigo leva o # junto", () => {
    abrir("/settings/automations?secao=funil#etapas");
    expect(screen.getByTestId("onde").textContent).toBe("/settings/funil#etapas");
  });

  it("os outros parâmetros de Automações e Integrações não redirecionam", () => {
    const { unmount } = abrir("/settings/automations?secao=cadencias");
    expect(screen.getByTestId("onde").textContent).toBe("/settings/automations?secao=cadencias");
    expect(screen.getByTestId("conteudo-automations")).toBeInTheDocument();
    unmount();
    abrir("/settings/integrations?integration=ia");
    expect(screen.getByTestId("onde").textContent).toBe("/settings/integrations?integration=ia");
    expect(screen.getByTestId("conteudo-integrations")).toBeInTheDocument();
  });

  it("a sobra no caminho sai, com a busca e o # mantidos: /settings/ia/versoes abre a IA em /settings/ia", () => {
    abrir("/settings/ia/versoes?aba=versions#topo");
    expect(screen.getByTestId("onde").textContent).toBe("/settings/ia?aba=versions#topo");
    expect(screen.getByTestId("conteudo-ia")).toBeInTheDocument();
  });

  it.each(["/settings/nao-existe", "/settings/constructor", "/settings/toString"])("%s volta à entrada", (caminho) => {
    abrir(caminho);
    expect(screen.getByTestId("onde").textContent).toBe("/settings");
    expect(screen.getByRole("heading", { level: 1, name: "Configurações" })).toBeInTheDocument();
  });

  it("/settings/ com a barra do fim é a entrada", () => {
    abrir("/settings/");
    expect(screen.getAllByTestId("config-grupo").length).toBeGreaterThan(0);
  });
});

describe("a rolagem entre a entrada e o item", () => {
  const main = () => document.getElementById("conteudo")!;

  it("o item abre no topo, e a volta devolve a entrada aonde ela estava", () => {
    abrir("/settings");
    main().scrollTop = 520;
    fireEvent.click(screen.getByRole("link", { name: "Integrações" }));
    expect(screen.getByRole("heading", { level: 1, name: "Integrações" })).toBeInTheDocument();
    expect(main().scrollTop).toBe(0);
    main().scrollTop = 80;
    fireEvent.click(screen.getByTestId("config-voltar"));
    expect(screen.getByRole("heading", { level: 1, name: "Configurações" })).toBeInTheDocument();
    expect(main().scrollTop).toBe(520);
  });

  it("a volta vale uma vez: a entrada aberta de novo, sem passar por um item, não puxa a rolagem velha", () => {
    const { unmount } = abrir("/settings");
    main().scrollTop = 300;
    fireEvent.click(screen.getByRole("link", { name: "API" }));
    fireEvent.click(screen.getByTestId("config-voltar"));
    expect(main().scrollTop).toBe(300);
    unmount();
    abrir("/settings");
    expect(main().scrollTop).toBe(0);
  });

  it("o foco vai ao título do item ao abrir pelo cartão, e volta ao cartão ao voltar", () => {
    abrir("/settings");
    const cartao = screen.getByRole("link", { name: "Integrações" });
    cartao.focus();
    fireEvent.click(cartao);
    const titulo = screen.getByTestId("config-titulo");
    expect(titulo).toHaveAttribute("tabindex", "-1");
    expect(document.activeElement).toBe(titulo);
    // O título não é controle: o anel de foco nele sai (a regra do CSS da moldura).
    expect(bloco(lerCss("components/settings/PaginaDeConfiguracao.module.css"), ".cabecalho h1:focus")).toContain("outline: none");
    const voltar = screen.getByTestId("config-voltar");
    voltar.focus();
    fireEvent.click(voltar);
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "Integrações" }));
  });

  it("com o foco fora do conteúdo (a conversa com a assistente), abrir um item não puxa o foco", () => {
    const conversa = document.createElement("textarea");
    document.body.appendChild(conversa);
    try {
      conversa.focus();
      abrir("/settings/ia");
      expect(screen.getByRole("heading", { level: 1, name: "IA" })).toBeInTheDocument();
      expect(document.activeElement).toBe(conversa);
    } finally {
      conversa.remove();
    }
  });

  it("o item aberto direto: o 'Configurações' leva à entrada no topo", () => {
    abrir("/settings/api");
    main().scrollTop = 400;
    fireEvent.click(screen.getByTestId("config-voltar"));
    expect(screen.getByRole("heading", { level: 1, name: "Configurações" })).toBeInTheDocument();
    expect(main().scrollTop).toBe(0);
  });

  it("quem sai das Configurações por um item e volta à entrada depois a encontra no topo", () => {
    abrir("/settings");
    main().scrollTop = 520;
    fireEvent.click(screen.getByRole("link", { name: "API" }));
    act(() => navegar("/tasks"));
    expect(screen.getByTestId("onde").textContent).toBe("/tasks");
    main().scrollTop = 300;
    act(() => navegar("/settings"));
    expect(screen.getByRole("heading", { level: 1, name: "Configurações" })).toBeInTheDocument();
    expect(main().scrollTop).toBe(0);
  });

  it("uma âncora nova no mesmo item (o # muda sem remontar) também rola até a seção", () => {
    const rolou = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = rolou;
    try {
      abrir("/settings/team");
      expect(rolou).not.toHaveBeenCalled();
      const titulo = screen.getByTestId("config-titulo");
      act(() => navegar("/settings/team#seguranca"));
      // A mesma página (não remontou) e a seção à vista.
      expect(screen.getByTestId("config-titulo")).toBe(titulo);
      expect(rolou).toHaveBeenCalled();
      expect(rolou.mock.contexts.at(-1)).toBe(screen.getByTestId("secao-seguranca"));
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it("com âncora, a seção dela vem à vista em vez do topo", () => {
    const rolou = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = rolou;
    try {
      abrir("/settings/security");
      expect(screen.getByTestId("onde").textContent).toBe("/settings/team#seguranca");
      expect(rolou).toHaveBeenCalledTimes(1);
      expect(rolou.mock.contexts[0]).toBe(screen.getByTestId("secao-seguranca"));
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});
