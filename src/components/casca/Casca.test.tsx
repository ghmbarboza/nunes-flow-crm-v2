import { act, render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { MenuLateral } from "./MenuLateral";
import { Topo } from "./Topo";
import { Dock } from "./Dock";
import { AREAS, areaDoCaminho, nomeDaEmpresa } from "./areas";
import { ehAlvoPermitido } from "@/components/assistente/cursor/alvos";
import { fecharModelo, montarModelo, type ObjetivoId, type AreaDoModelo } from "@/lib/modeloDoCRM";

const auth = {
  isAdmin: true,
  profile: { full_name: "Ana Souza", avatar_url: null } as { full_name: string; avatar_url: string | null } | null,
  signOut: vi.fn(async () => {}),
};
const org = {
  data: { name: "Clínica Sorriso Leve" } as { name: string; crm_model?: unknown } | undefined,
  isLoading: false,
};
const tour = { visto: false, ativo: false, iniciar: vi.fn(), encerrar: vi.fn(), origem: null };

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/hooks/useSetup", () => ({ useOrganization: () => org }));
vi.mock("./tour/TourProvider", () => ({ useTour: () => tour }));
vi.mock("@/components/notifications/NotificationBell", () => ({
  NotificationBell: () => <button type="button">Notificações</button>,
}));

function Onde() {
  const { pathname } = useLocation();
  return <output data-testid="onde">{pathname}</output>;
}

function montar(ui: React.ReactNode, rota = "/dashboard", aberto = true) {
  return render(arvore(ui, rota, aberto));
}

/** A mesma árvore do `montar`, para o `rerender` atualizar sem desmontar. */
function arvore(ui: React.ReactNode, rota = "/dashboard", aberto = true) {
  return (
    <MemoryRouter initialEntries={[rota]}>
      <SidebarProvider defaultOpen={aberto}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                {ui}
                <Onde />
              </>
            }
          />
        </Routes>
      </SidebarProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  auth.isAdmin = true;
  auth.profile = { full_name: "Ana Souza", avatar_url: null };
  auth.signOut.mockClear();
  org.data = { name: "Clínica Sorriso Leve" };
  org.isLoading = false;
  tour.visto = false;
  tour.iniciar.mockClear();
});

describe("areas", () => {
  it("acha a área da rota e das rotas filhas", () => {
    expect(areaDoCaminho("/contacts")?.id).toBe("contatos");
    expect(areaDoCaminho("/contacts/123")?.id).toBe("contatos");
    expect(areaDoCaminho("/settings/team")?.id).toBe("configuracoes");
    expect(areaDoCaminho("/deals/")?.id).toBe("negocios");
    expect(areaDoCaminho("/dealsx")).toBeNull();
    expect(areaDoCaminho("/perfil")).toBeNull();
  });

  it("tem ids únicos, rótulos únicos e descrição de uma linha sem a outra marca", () => {
    expect(new Set(AREAS.map((a) => a.id)).size).toBe(AREAS.length);
    expect(new Set(AREAS.map((a) => a.rotulo)).size).toBe(AREAS.length);
    for (const a of AREAS) {
      expect(a.descricao).not.toMatch(/\n|Nina|—/);
      expect(a.descricao.length).toBeGreaterThan(10);
    }
    expect(AREAS.filter((a) => a.noDock).map((a) => a.id)).toEqual(["dashboard", "negocios", "contatos", "whatsapp"]);
  });
});

describe("MenuLateral", () => {
  it("mostra o Dashboard no topo e os três grupos com os itens e o rodapé, com os ids do tour", () => {
    montar(<MenuLateral />);
    const nav = screen.getByRole("navigation", { name: "Menu" });
    expect(nav).toHaveAttribute("id", "menu-lateral");
    const nomes = (g: string) => within(within(nav).getByRole("group", { name: g })).getAllByRole("link").map((l) => l.textContent);
    expect(within(nav).getAllByRole("group").map((g) => g.getAttribute("aria-labelledby"))).toEqual([
      "menu-grupo-vendas",
      "menu-grupo-atendimento",
      "menu-grupo-analises",
    ]);
    expect(nomes("Vendas")).toEqual(["Negócios", "Contatos", "Empresas", "Tarefas", "Agenda", "Produtos/Serviços"]);
    expect(nomes("Atendimento")).toEqual(["WhatsApp", "Email", "Voz"]);
    // A pontuação saiu do menu (fica em Contatos e em Configurações): Análises é só Metas.
    expect(nomes("Análises")).toEqual(["Metas"]);
    expect(within(nav).queryByRole("link", { name: /Lead Scoring|Pontuação/ })).not.toBeInTheDocument();
    // O Dashboard fica sozinho no topo, antes de Vendas, num bloco sem título.
    const topo = screen.getByTestId("menu-bloco-inicio");
    expect(within(topo).getAllByRole("link").map((l) => l.textContent)).toEqual(["Dashboard"]);
    expect(topo.querySelector("h2")).toBeNull();
    expect(topo).not.toHaveAttribute("role");
    expect(topo).not.toHaveAttribute("aria-labelledby");
    expect(nav.querySelectorAll("h2")).toHaveLength(3);
    for (const h of Array.from(nav.querySelectorAll("h2"))) expect(h.textContent).not.toBe("");
    expect(topo.compareDocumentPosition(within(nav).getByRole("group", { name: "Vendas" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const nome of ["Dashboard", "Contatos", "Empresas", "Negócios", "WhatsApp", "Configurações", "Ajuda"]) {
      expect(within(nav).getAllByRole("link", { name: nome })).toHaveLength(1);
    }
    const contatos = within(nav).getByRole("link", { name: "Contatos" });
    expect(contatos).toHaveAttribute("id", "menu-contatos");
    expect(contatos).toHaveAttribute("data-menu-item");
    expect(contatos.style.getPropertyValue("--i")).toBe("2");
    expect(within(nav).getByRole("link", { name: "Dashboard" }).style.getPropertyValue("--i")).toBe("0");
    expect(nav.closest("aside")).toHaveAttribute("data-identidade", "via");
  });

  it("marca o item ativo na rota e na rota filha", () => {
    const { unmount } = montar(<MenuLateral />, "/deals");
    expect(screen.getByRole("link", { name: "Negócios" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Contatos" })).not.toHaveAttribute("aria-current");
    unmount();
    montar(<MenuLateral />, "/settings/team");
    expect(screen.getByRole("link", { name: "Configurações" })).toHaveAttribute("aria-current", "page");
    expect(screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page")).toHaveLength(1);
  });

  it("quem é da equipe não vê Configurações", () => {
    auth.isAdmin = false;
    montar(<MenuLateral />);
    expect(screen.queryByRole("link", { name: "Configurações" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ajuda" })).toBeInTheDocument();
  });

  it("recolhido vira trilho só com ícones, com os mesmos ids, e abre de novo pelo botão do próprio menu", () => {
    montar(
      <>
        <Topo />
        <MenuLateral />
      </>,
      "/contacts/9",
      false,
    );
    const lado = screen.getByTestId("menu-lateral-lado");
    expect(lado).toHaveAttribute("data-recolhido");
    const contatos = screen.getByRole("link", { name: "Contatos" });
    expect(contatos).toHaveAttribute("id", "menu-contatos");
    expect(contatos).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Abrir o menu" }));
    expect(lado).not.toHaveAttribute("data-recolhido");
    fireEvent.click(screen.getByRole("button", { name: "Recolher o menu" }));
    expect(lado).toHaveAttribute("data-recolhido");
  });

  it("o botão de recolher fica no topo do menu, ao lado da marca; o topo do celular não tem um", () => {
    montar(
      <>
        <Topo />
        <MenuLateral />
      </>,
    );
    const botao = screen.getByRole("button", { name: "Recolher o menu" });
    expect(screen.getByTestId("menu-lateral-lado")).toContainElement(botao);
    expect(screen.getByTestId("menu-marca").parentElement).toContainElement(botao);
    expect(screen.getByTestId("topo")).not.toContainElement(botao);
    expect(botao).toHaveAttribute("aria-controls", "menu-lateral");
    expect(botao).toHaveAttribute("aria-expanded", "true");
  });

  it("o fundo da área ativa fica sobre o item, em coordenadas do conteúdo que rola, e mede de novo quando os itens mudam", () => {
    const caixa = (top: number) =>
      ({ left: 12, top, right: 228, bottom: top + 36, width: 216, height: 36, x: 12, y: top, toJSON() {} }) as DOMRect;
    const original = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.id === "menu-lateral") return caixa(60);
      if (this.id === "menu-ajuda") return caixa(auth.isAdmin ? 600 : 560);
      return original.call(this);
    };
    try {
      const { rerender } = montar(<MenuLateral />, "/help");
      const nav = screen.getByRole("navigation", { name: "Menu" });
      const marcador = () => screen.getByTestId("menu-marcador");
      expect(marcador().style.getPropertyValue("--m-x")).toBe("0px");
      expect(marcador().style.getPropertyValue("--m-y")).toBe("540px");
      expect(marcador().style.getPropertyValue("--m-w")).toBe("216px");
      // A navegação rolada: o marcador vive no conteúdo e rola junto (o jsdom não rola).
      Object.defineProperty(nav, "scrollTop", { value: 100, configurable: true });
      auth.isAdmin = false;
      rerender(arvore(<MenuLateral />, "/help"));
      // Configurações saiu (equipe): Ajuda subiu, e a navegação não mudou de tamanho.
      expect(marcador().style.getPropertyValue("--m-y")).toBe("600px");
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original;
    }
  });

  it("o fundo da área ativa é uma peça só, e some numa rota sem área", () => {
    const { unmount } = montar(<MenuLateral />, "/contacts/9");
    expect(screen.getAllByTestId("menu-marcador")).toHaveLength(1);
    unmount();
    montar(<MenuLateral />, "/perfil");
    expect(screen.queryByTestId("menu-marcador")).not.toBeInTheDocument();
  });

  it("no trilho, a dica do item fica presa na janela (fora do recorte da rolagem)", () => {
    montar(<MenuLateral />, "/dashboard", false);
    const contatos = screen.getByRole("link", { name: "Contatos" });
    contatos.getBoundingClientRect = () =>
      ({ left: 14, top: 300, right: 58, bottom: 344, width: 44, height: 44, x: 14, y: 300, toJSON() {} }) as DOMRect;
    fireEvent.mouseEnter(contatos);
    const dica = screen.getByTestId("menu-dica");
    expect(dica).toHaveTextContent("Contatos");
    expect(dica).toHaveAttribute("aria-hidden", "true");
    expect(dica.style.top).toBe("322px");
    expect(dica.style.left).toBe("66px");
    fireEvent.mouseLeave(contatos);
    expect(screen.queryByTestId("menu-dica")).not.toBeInTheDocument();
    // a rolagem da navegação (só ela rola; a marca e a conta ficam) tira a dica
    fireEvent.mouseEnter(contatos);
    fireEvent.scroll(screen.getByRole("navigation", { name: "Menu" }));
    expect(screen.queryByTestId("menu-dica")).not.toBeInTheDocument();
  });
});

describe("A conta no pé do menu", () => {
  it("mostra o nome e o papel com a empresa; sem nome de empresa, Flow CRM, e nomes longos cortados em 26 letras", () => {
    expect(nomeDaEmpresa(undefined)).toBe("Flow CRM");
    expect(nomeDaEmpresa("  ")).toBe("Flow CRM");
    expect(nomeDaEmpresa("Abcdefghijklmnopqrstuvwxyz0123")).toBe("Abcdefghijklmnopqrstuvwxyz…");
    const { unmount } = montar(<MenuLateral />);
    const conta = screen.getByTestId("menu-conta");
    expect(conta).toHaveTextContent("Ana Souza");
    expect(conta).toHaveTextContent("Admin · Clínica Sorriso Leve");
    unmount();
    auth.isAdmin = false;
    org.data = undefined;
    montar(<MenuLateral />, "/settings/team");
    expect(screen.getByTestId("menu-conta")).toHaveTextContent("Equipe · Flow CRM");
  });

  it("a conta e o sino moram juntos no pé, fora da navegação (que rola sozinha)", () => {
    montar(<MenuLateral />);
    const pe = document.getElementById("lado-conta") as HTMLElement;
    expect(pe).toContainElement(screen.getByTestId("menu-conta"));
    expect(within(pe).getByRole("button", { name: "Notificações" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Menu" })).not.toContainElement(pe);
  });

  it("Ver o tour de novo fica no menu da conta, só para quem já viu, e chama iniciar", async () => {
    const { unmount } = montar(<MenuLateral />);
    fireEvent.keyDown(screen.getByTestId("menu-conta"), { key: "Enter" });
    expect(await screen.findByTestId("menu-conta-opcoes")).toBeInTheDocument();
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Sair"]);
    unmount();
    tour.visto = true;
    montar(<MenuLateral />);
    const gatilho = screen.getByTestId("menu-conta");
    expect(gatilho).toHaveAttribute("aria-haspopup", "menu");
    expect(gatilho).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(gatilho, { key: "Enter" });
    const menu = await screen.findByTestId("menu-conta-opcoes");
    expect(gatilho).toHaveAttribute("aria-expanded", "true");
    expect(menu).toHaveAttribute("role", "menu");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Ver o tour de novo" }));
    expect(tour.iniciar).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId("menu-conta-opcoes")).not.toBeInTheDocument());
  });

  it("Sair chama signOut e vai para /auth", async () => {
    montar(<MenuLateral />);
    fireEvent.keyDown(screen.getByTestId("menu-conta"), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Sair" }));
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId("onde")).toHaveTextContent("/auth"));
  });

  it("o menu da conta abre numa camada fora do menu lateral (o menu recorta o que passa da borda)", async () => {
    montar(<MenuLateral />, "/dashboard", false);
    fireEvent.keyDown(screen.getByTestId("menu-conta"), { key: "Enter" });
    const menu = await screen.findByTestId("menu-conta-opcoes");
    expect(screen.getByTestId("menu-lateral-lado")).not.toContainElement(menu);
  });

  it("com o tour aberto, o Esc fecha só o menu da conta (o tour escuta o Esc no documento)", async () => {
    const tecla = vi.fn();
    document.addEventListener("keydown", tecla);
    try {
      montar(<MenuLateral />);
      const gatilho = screen.getByTestId("menu-conta");
      fireEvent.keyDown(gatilho, { key: "Enter" });
      const menu = await screen.findByTestId("menu-conta-opcoes");
      fireEvent.keyDown(menu, { key: "Escape" });
      await waitFor(() => expect(screen.queryByTestId("menu-conta-opcoes")).not.toBeInTheDocument());
      expect(tecla.mock.calls.filter(([e]) => (e as KeyboardEvent).key === "Escape")).toHaveLength(0);
      expect(gatilho).toHaveFocus();
    } finally {
      document.removeEventListener("keydown", tecla);
    }
  });

  it("no trilho, a conta vira só o avatar, com o nome no rótulo", () => {
    montar(<MenuLateral />, "/dashboard", false);
    const conta = screen.getByTestId("menu-conta");
    expect(conta).toHaveAccessibleName("Conta de Ana Souza");
    expect(conta).not.toHaveTextContent("Admin");
  });
});

describe("Topo", () => {
  it("é o topo do celular: a marca, o sino e a conta, sem trilha e sem recolher", () => {
    montar(<Topo />, "/contacts/42");
    const topo = screen.getByTestId("topo");
    expect(topo).toHaveAttribute("id", "topo");
    expect(within(topo).getByTestId("topo-marca")).toBeInTheDocument();
    expect(within(topo).getByRole("button", { name: "Notificações" })).toBeInTheDocument();
    expect(within(topo).getByTestId("topo-conta")).toBeInTheDocument();
    expect(within(topo).queryByRole("button", { name: /menu/ })).not.toBeInTheDocument();
    expect(topo.querySelector("p")).toBeNull();
  });

  it("o menu da conta do celular traz o nome, o papel com a empresa e o tour para quem já viu", async () => {
    tour.visto = true;
    montar(<Topo />);
    fireEvent.keyDown(screen.getByTestId("topo-conta"), { key: "Enter" });
    const menu = await screen.findByTestId("topo-conta-menu");
    expect(menu).toHaveTextContent("Ana Souza");
    expect(menu).toHaveTextContent("Admin · Clínica Sorriso Leve");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Ver o tour de novo" }));
    expect(tour.iniciar).toHaveBeenCalledTimes(1);
  });

  it("no celular, o avatar abre o menu com Sair", async () => {
    montar(<Topo />);
    fireEvent.keyDown(screen.getByTestId("topo-conta"), { key: "Enter" });
    const menu = await screen.findByTestId("topo-conta-menu");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Sair" }));
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId("onde")).toHaveTextContent("/auth"));
  });
});

describe("Dock", () => {
  it("tem 5 itens com ids do tour e marca o ativo", () => {
    montar(<Dock />, "/whatsapp");
    const dock = screen.getByTestId("dock");
    const itens = within(dock).getAllByRole("link");
    expect(itens.map((i) => i.id)).toEqual(["dock-dashboard", "dock-negocios", "dock-contatos", "dock-whatsapp"]);
    expect(within(dock).getByRole("button", { name: "Mais" })).toHaveAttribute("id", "dock-mais");
    // o nome acessível é o rótulo visível (WCAG 2.5.3)
    expect(within(dock).getByRole("link", { name: "Conversas" })).toHaveAttribute("aria-current", "page");
    expect(within(dock).getByRole("link", { name: "Início" })).toHaveAttribute("id", "dock-dashboard");
    expect(within(dock).queryByRole("link", { name: "WhatsApp" })).not.toBeInTheDocument();
  });

  it("Mais abre a folha com o menu inteiro, Esc fecha e devolve o foco", () => {
    montar(<Dock />, "/tasks");
    const mais = screen.getByRole("button", { name: "Mais" });
    expect(mais).toHaveAttribute("data-ativo");
    fireEvent.click(mais);
    const folha = screen.getByRole("dialog", { name: "Menu" });
    expect(within(folha).getByRole("link", { name: /^Tarefas/ })).toHaveAttribute("aria-current", "page");
    expect(within(folha).getByRole("link", { name: /^Configurações/ })).toBeInTheDocument();
    expect(document.activeElement).toBe(within(folha).getAllByRole("link")[0]);
    fireEvent.keyDown(folha, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(mais);
  });

  it("escolher um item na folha navega e fecha", () => {
    auth.isAdmin = false;
    montar(<Dock />, "/dashboard");
    fireEvent.click(screen.getByRole("button", { name: "Mais" }));
    const folha = screen.getByRole("dialog", { name: "Menu" });
    expect(within(folha).queryByRole("link", { name: /^Configurações/ })).not.toBeInTheDocument();
    fireEvent.click(within(folha).getByRole("link", { name: /^Agenda/ }));
    expect(screen.getByTestId("onde")).toHaveTextContent("/agenda");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("o Tab fica preso na folha", () => {
    montar(<Dock />);
    fireEvent.click(screen.getByRole("button", { name: "Mais" }));
    const folha = screen.getByRole("dialog", { name: "Menu" });
    const links = within(folha).getAllByRole("link");
    const ultimo = links[links.length - 1];
    ultimo.focus();
    fireEvent.keyDown(folha, { key: "Tab" });
    expect(document.activeElement).toBe(within(folha).getByRole("button", { name: "Fechar o menu" }));
  });
});

function modeloDe(objetivos: ObjetivoId[], principal: ObjetivoId, ajuste?: { areas: AreaDoModelo[]; abre_em: AreaDoModelo }) {
  const m = ajuste ?? montarModelo(objetivos, principal);
  return fecharModelo({ objetivos, principal, texto_livre: "", ...m }, null);
}
const comModelo = (m: ReturnType<typeof modeloDe>) => {
  org.data = { name: "Clínica Sorriso Leve", crm_model: m };
};
const DE_ATENDER = ["Dashboard", "WhatsApp", "Contatos", "Tarefas", "Agenda"];
const DO_MAIS = ["Negócios", "Empresas", "Produtos/Serviços", "Email", "Voz", "Metas"];

describe("o menu com o modelo do CRM", () => {
  it("o menu lateral tem os grupos Seu CRM e Mais, na ordem, e todos os ids", () => {
    comModelo(modeloDe(["atender"], "atender"));
    montar(<MenuLateral />);
    const nav = screen.getByRole("navigation", { name: "Menu" });
    const nomes = (g: string) => within(within(nav).getByRole("group", { name: g })).getAllByRole("link").map((l) => l.textContent);
    expect(nomes("Seu CRM")).toEqual(DE_ATENDER);
    expect(nomes("Mais")).toEqual(DO_MAIS);
    expect(within(nav).queryByRole("group", { name: "Vendas" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("menu-bloco-inicio")).not.toBeInTheDocument();
    for (const a of AREAS) expect(nav.querySelector(`#menu-${a.id}`)).not.toBeNull();
    const indices = Array.from(nav.querySelectorAll<HTMLElement>("[data-menu-item]")).map((el) => el.style.getPropertyValue("--i"));
    expect(indices).toEqual(Array.from({ length: AREAS.length }, (_, i) => String(i)));
    expect(nav.querySelector("#menu-grupo-seu-crm")).toHaveTextContent("Seu CRM");
    expect(nav.querySelector("#menu-grupo-mais")).toHaveTextContent("Mais");
  });

  it("a folha do celular segue os mesmos blocos e o rodapé sem título", () => {
    comModelo(modeloDe(["atender"], "atender"));
    montar(<Dock />);
    fireEvent.click(screen.getByRole("button", { name: "Mais" }));
    const folha = screen.getByRole("dialog", { name: "Menu" });
    const nomes = (g: string) =>
      within(within(folha).getByRole("region", { name: g })).getAllByRole("link").map((l) => l.querySelector("span span")?.textContent);
    expect(nomes("Seu CRM")).toEqual(DE_ATENDER);
    expect(nomes("Mais")).toEqual(DO_MAIS);
    expect(nomes("Conta e ajuda")).toEqual(["Configurações", "Ajuda"]);
  });

  it("o dock mostra o Dashboard e as 3 primeiras do modelo, com Conversas, e o Mais", () => {
    comModelo(modeloDe(["atender"], "atender"));
    montar(<Dock />, "/whatsapp");
    const dock = screen.getByTestId("dock");
    expect(within(dock).getAllByRole("link").map((l) => l.textContent)).toEqual(["Dashboard", "Conversas", "Contatos", "Tarefas"]);
    expect(within(dock).getByRole("button", { name: "Mais" })).not.toHaveAttribute("data-ativo");
  });

  it("o primeiro item do dock é Início quando o Dashboard abre primeiro", () => {
    comModelo(modeloDe(["numeros"], "numeros"));
    montar(<Dock />);
    expect(within(screen.getByTestId("dock")).getAllByRole("link")[0]).toHaveAccessibleName("Início");
  });

  it("o Dashboard no dock sem ser a tela inicial leva o próprio nome, e vem em primeiro", () => {
    comModelo(modeloDe(["vender"], "vender", { areas: ["contatos", "dashboard", "negocios", "tarefas"], abre_em: "contatos" }));
    montar(<Dock />);
    const links = within(screen.getByTestId("dock")).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["Dashboard", "Contatos", "Negócios", "Tarefas"]);
    expect(links[0]).toHaveAttribute("id", "dock-dashboard");
  });

  it("o Mais fica marcado quando a rota ativa não está no dock do modelo", () => {
    comModelo(modeloDe(["atender"], "atender"));
    montar(<Dock />, "/deals");
    expect(screen.getByRole("button", { name: "Mais" })).toHaveAttribute("data-ativo");
  });

  it("o membro vê o mesmo menu, sem Configurações", () => {
    auth.isAdmin = false;
    comModelo(modeloDe(["atender"], "atender"));
    montar(<MenuLateral />);
    const nav = screen.getByRole("navigation", { name: "Menu" });
    expect(within(nav).queryByRole("link", { name: "Configurações" })).not.toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Ajuda" })).toBeInTheDocument();
    const grupo = within(nav).getByRole("group", { name: "Seu CRM" });
    expect(within(grupo).getAllByRole("link").map((l) => l.textContent)).toEqual(DE_ATENDER);
  });

  it("enquanto a organização carrega, o menu e o dock esperam, e depois aparecem", () => {
    org.data = undefined;
    org.isLoading = true;
    const { unmount } = montar(
      <>
        <MenuLateral />
        <Dock />
      </>,
    );
    const nav = screen.getByRole("navigation", { name: "Menu" });
    expect(nav).toHaveAttribute("aria-busy", "true");
    expect(within(nav).queryByRole("group")).not.toBeInTheDocument();
    expect(within(nav).queryByRole("link", { name: "Contatos" })).not.toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Ajuda" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Configurações" })).toBeInTheDocument();
    const dock = screen.getByTestId("dock");
    expect(dock).toHaveAttribute("aria-busy", "true");
    expect(within(dock).queryAllByRole("link")).toHaveLength(0);
    expect(within(dock).getByRole("button", { name: "Mais" })).toBeInTheDocument();
    unmount();

    org.isLoading = false;
    org.data = { name: "Clínica Sorriso Leve" };
    montar(
      <>
        <MenuLateral />
        <Dock />
      </>,
    );
    const navCarregado = screen.getByRole("navigation", { name: "Menu" });
    expect(navCarregado).not.toHaveAttribute("aria-busy");
    expect(within(navCarregado).getByRole("link", { name: "Contatos" })).toBeInTheDocument();
    expect(within(screen.getByTestId("dock")).getAllByRole("link")).toHaveLength(4);
  });

  it("enquanto a organização carrega, o Mais do dock não fica marcado (a área ativa ainda não tem lugar)", () => {
    org.data = undefined;
    org.isLoading = true;
    montar(<Dock />, "/tasks");
    expect(screen.getByRole("button", { name: "Mais" })).not.toHaveAttribute("data-ativo");
  });

  describe("a folha Mais e a espera pela organização", () => {
    // A organização chega com a folha aberta: o Dock desenha de novo (a leitura é a do mock).
    let redesenhar: () => void = () => {};
    function DockQueRedesenha() {
      const [, setN] = useState(0);
      redesenhar = () => setN((n) => n + 1);
      return <Dock />;
    }
    const grupos = () =>
      within(screen.getByRole("dialog", { name: "Menu" }))
        .getAllByRole("region")
        .map((r) => r.getAttribute("aria-label"));

    it("durante a espera mostra só Conta e ajuda, com aria-busy; depois, os blocos do modelo", () => {
      auth.isAdmin = false;
      org.data = undefined;
      org.isLoading = true;
      montar(<DockQueRedesenha />, "/whatsapp");
      fireEvent.click(screen.getByRole("button", { name: "Mais" }));
      const folha = screen.getByRole("dialog", { name: "Menu" });
      expect(grupos()).toEqual(["Conta e ajuda"]);
      expect(folha.querySelector("[aria-busy='true']")).not.toBeNull();
      expect(within(folha).queryByRole("link", { name: /^Dashboard/ })).not.toBeInTheDocument();
      expect(document.activeElement).toBe(within(folha).getByRole("link", { name: /^Ajuda/ }));

      org.isLoading = false;
      org.data = { name: "X", crm_model: modeloDe(["atender"], "atender") };
      act(() => redesenhar());
      expect(grupos()).toEqual(["Seu CRM", "Mais", "Conta e ajuda"]);
      expect(folha.querySelector("[aria-busy]")).toBeNull();
      // O foco ficou na folha, e o Esc continua fechando.
      expect(folha.contains(document.activeElement)).toBe(true);
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "Menu" })).not.toBeInTheDocument();
    });

    it("o modelo chega depois da espera com a folha aberta: o foco volta ao primeiro item, e o Esc e o Tab seguem na folha", () => {
      // A espera já acabou sem modelo (o menu de sempre); o modelo chega depois.
      org.data = { name: "X" };
      montar(<DockQueRedesenha />, "/whatsapp");
      fireEvent.click(screen.getByRole("button", { name: "Mais" }));
      const folha = screen.getByRole("dialog", { name: "Menu" });
      expect(grupos()).toEqual(["Vendas", "Atendimento", "Análises", "Conta e ajuda"]);
      // O Dashboard vem antes, num bloco sem nome (não é região).
      expect(within(screen.getByTestId("menu-mais-bloco-inicio")).getAllByRole("link")[0]).toHaveAccessibleName(/^Dashboard/);
      expect(screen.getByTestId("menu-mais-bloco-inicio")).not.toHaveAttribute("aria-label");
      expect(document.activeElement).toBe(within(folha).getAllByRole("link")[0]);

      org.data = { name: "X", crm_model: modeloDe(["atender"], "atender") };
      act(() => redesenhar());
      expect(grupos()).toEqual(["Seu CRM", "Mais", "Conta e ajuda"]);
      const links = within(folha).getAllByRole("link");
      expect(document.activeElement).toBe(links[0]);
      // O Dashboard mudou de bloco (do topo para o Seu CRM): o foco que ele tinha volta ao primeiro item.
      expect(links[0]).toHaveAccessibleName(/^Dashboard/);
      expect(links[0].closest("section")).toHaveAttribute("aria-label", "Seu CRM");

      links[links.length - 1].focus();
      fireEvent.keyDown(document.activeElement!, { key: "Tab" });
      expect(document.activeElement).toBe(within(folha).getByRole("button", { name: "Fechar o menu" }));
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "Menu" })).not.toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Mais" }));
    });

    it("o modelo chega com o foco num link que continua na folha: o foco fica nele", () => {
      org.data = { name: "X" };
      montar(<DockQueRedesenha />, "/whatsapp");
      fireEvent.click(screen.getByRole("button", { name: "Mais" }));
      const folha = screen.getByRole("dialog", { name: "Menu" });
      const configuracoes = within(folha).getByRole("link", { name: /^Configurações/ });
      configuracoes.focus();
      expect(document.activeElement).not.toBe(within(folha).getAllByRole("link")[0]);

      org.data = { name: "X", crm_model: modeloDe(["atender"], "atender") };
      act(() => redesenhar());
      expect(grupos()).toEqual(["Seu CRM", "Mais", "Conta e ajuda"]);
      expect(within(folha).getByRole("link", { name: /^Configurações/ })).toBe(configuracoes);
      expect(document.activeElement).toBe(configuracoes);
    });
  });
});

describe("os alvos do cursor da assistente", () => {
  it("todo item do menu lateral e do dock leva data-assistente-alvo (menu-<id> e dock-<id>), aceito pelo cursor", () => {
    montar(<><MenuLateral /><Dock /></>);
    const itensDoMenu = Array.from(screen.getByRole("navigation", { name: "Menu" }).querySelectorAll("[data-menu-item]"));
    // Administrador: as 14 áreas, Configurações inclusive.
    expect(itensDoMenu.map((el) => el.id)).toEqual(expect.arrayContaining(AREAS.map((a) => `menu-${a.id}`)));
    expect(itensDoMenu).toHaveLength(AREAS.length);
    for (const a of AREAS) {
      const item = document.getElementById(`menu-${a.id}`)!;
      expect(item).toHaveAttribute("data-assistente-alvo", `menu-${a.id}`);
      expect(ehAlvoPermitido(item), a.id).toBe(true);
    }
    const atalhos = within(screen.getByTestId("dock")).getAllByRole("link");
    // Configurações nunca fica no dock: só os atalhos que aparecem.
    expect(atalhos.map((el) => el.id)).toEqual(["dock-dashboard", "dock-negocios", "dock-contatos", "dock-whatsapp"]);
    for (const el of atalhos) {
      expect(el).toHaveAttribute("data-assistente-alvo", el.id);
      expect(ehAlvoPermitido(el), el.id).toBe(true);
    }
    // O "Mais" não é alvo: o cursor navega pela rota quando a área não está à vista.
    expect(document.getElementById("dock-mais")).not.toHaveAttribute("data-assistente-alvo");
  });

  it("membro: os itens que ele vê também levam o alvo", () => {
    auth.isAdmin = false;
    montar(<MenuLateral />);
    const itens = Array.from(screen.getByRole("navigation", { name: "Menu" }).querySelectorAll("[data-menu-item]"));
    expect(itens.length).toBeGreaterThan(0);
    expect(document.getElementById("menu-configuracoes")).toBeNull();
    for (const el of itens) expect(el).toHaveAttribute("data-assistente-alvo", el.id);
  });
});

describe("A casca no computador (CSS)", () => {
  const css = readFileSync(resolve(__dirname, "Casca.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const computador = css.slice(css.indexOf("@media (min-width: 900px) {", css.indexOf("/* ---------- a grade")));

  it("a partir de 900 px não há topo, e --casca-topo vale 0 para as telas de altura cheia", () => {
    expect(computador).toMatch(/\.casca \{\s*--casca-topo: 0px;\s*\}/);
    expect(computador).toMatch(/\.casca \.topo \{\s*display: none;\s*\}/);
  });

  it("as medidas da plataforma valem no body que tem a casca (chegam às janelas), e a pílula continua redonda", () => {
    expect(css).toMatch(/:global\(body\):has\(\.casca\) \{[^}]*--via-r-controle: 10px;/);
    expect(css).not.toMatch(/--via-r-pilula: 10px/);
  });

  it("na impressão sai só a tela: sem menu, topo, dock nem o botão da assistente", () => {
    const impressao = css.slice(css.indexOf("@media print"));
    for (const seletor of [".lado", ".topo", ".dock", ":global(#canto-assistente)", ":global([data-sem-impressao])"]) {
      expect(impressao).toContain(seletor);
    }
  });
});

