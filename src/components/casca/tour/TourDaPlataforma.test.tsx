import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TourProvider, useTour } from "./TourProvider";
import { TourDaPlataforma } from "./TourDaPlataforma";
import { reiniciarFerramentasDoBanco } from "@/lib/ferramentaExterna";
import type { BancoFalso } from "@/lib/ferramentaExterna.falso";
import { bloco, lerCss } from "@/test/css";
import { paradasDoTour } from "./paradas";
import estilos from "./Tour.module.css";
import type { PendenciaDoCanal, StatusDoCanal } from "@/lib/channelStatus";
import { ConviteDoCanto } from "@/components/assistente/ConviteDoCanto";

const auth = vi.hoisted(() => ({ user: { id: "u1" }, isAdmin: true, profile: { org_id: "org-1" } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
// A ferramenta da empresa (src/lib/ferramentaExterna.ts) num banco falso, sem rede. Por padrão
// sem a tabela (vale o localStorage); os testes do convite ligam a tabela e põem as linhas.
const ferramentas = vi.hoisted(() => ({ banco: null as BancoFalso | null }));
vi.mock("@/integrations/supabase/client", async (original) => {
  const { comBancoFalso, criarBancoFalso } = await import("@/lib/ferramentaExterna.falso");
  const real = await original<typeof import("@/integrations/supabase/client")>();
  ferramentas.banco = criarBancoFalso();
  return { ...real, supabase: comBancoFalso(real.supabase, { falso: ferramentas.banco }) };
});
vi.mock("@/hooks/useAIConfig", () => ({ useAIConfig: () => ({ data: { agent_name: "Bia" } }) }));
// O canal de atendimento: por padrão conectado e lido (o fim de sempre). `pronto` diz se
// as leituras do status (as contas e a Zernio) já chegaram.
const canal = vi.hoisted(() => ({ status: { estado: "conectado", label: "Conectado" } as StatusDoCanal, pronto: true }));
vi.mock("@/hooks/useChannelStatus", () => ({ useChannelStatus: () => canal.status }));
vi.mock("@/hooks/useChannelAccounts", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useChannelAccounts")>()),
  useChannelAccounts: () => ({ data: canal.pronto ? [] : undefined }),
}));
vi.mock("@/hooks/useZernioConfig", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useZernioConfig")>()),
  useZernioConfig: () => ({ data: canal.pronto ? null : undefined }),
}));
// O modelo do CRM. Cada leitura devolve um objeto novo, como a releitura da organização.
const leitura = vi.hoisted(() => ({ modelo: null as { areas: string[]; abre_em: string } | null }));
vi.mock("@/hooks/useModeloDoCRM", () => ({
  useModeloDoCRM: () => ({
    modelo: leitura.modelo ? { ...leitura.modelo, areas: [...leitura.modelo.areas] } : null,
    carregando: false,
  }),
}));
// Conta quantas vezes a lista de paradas é montada.
vi.mock("./paradas", async (original) => {
  const real = await original<typeof import("./paradas")>();
  return { ...real, paradasDoTour: vi.fn(real.paradasDoTour) };
});

const matchMediaOriginal = window.matchMedia;

let controle: ReturnType<typeof useTour>;
function Espiao() {
  controle = useTour();
  const { pathname, search } = useLocation();
  return (
    <>
      <span data-testid="rota">{pathname}</span>
      <span data-testid="busca">{search}</span>
    </>
  );
}

function montar() {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <TourProvider>
        <Espiao />
        <TourDaPlataforma />
      </TourProvider>
    </MemoryRouter>,
  );
}

/** Uma linha de ferramentas_da_empresa: o Bling que a empresa disse usar, ainda a conectar. */
const LINHA_BLING = {
  id: "00000000-0000-4000-8000-0000000000a1", org_id: "org-1", nome: "Bling", tipo: "erp", sistema: "bling", origem: "onboarding", status: "a_conectar",
  webhook_endpoint_id: null, created_at: "2026-11-06T10:00:00.000Z", updated_at: "2026-11-06T10:00:00.000Z",
};

beforeEach(() => {
  auth.isAdmin = true;
  canal.status = { estado: "conectado", label: "Conectado" };
  canal.pronto = true;
  leitura.modelo = null;
  vi.mocked(paradasDoTour).mockClear();
  window.localStorage.clear();
  ferramentas.banco?.limpar();
  if (ferramentas.banco) ferramentas.banco.semTabela = true;
  reiniciarFerramentasDoBanco();
  // movimento reduzido: sem viagem, as trocas são imediatas
  window.matchMedia = ((q: string) => ({
    matches: q.includes("prefers-reduced-motion"),
    media: q,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});

afterEach(() => {
  window.matchMedia = matchMediaOriginal;
});

const balao = () => screen.getByTestId("tour-balao");

// O jsdom não aplica o CSS: as regras do guia são lidas como texto (sem os comentários).
const cssDoTour = lerCss("components/casca/tour/Tour.module.css");
const ANEL_DO_GUIA = ".ponto :global(.via-conversa-avatar-pulso)::before";

describe("TourDaPlataforma", () => {
  it("começa sozinho uma vez por pessoa e o foco vai para Próximo", async () => {
    montar();
    await waitFor(() => expect(screen.getByTestId("tour-balao")).toBeInTheDocument(), { timeout: 2000 });
    expect(balao()).toHaveTextContent("O menu");
    expect(balao()).toHaveTextContent("1 de 10");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
    expect(screen.getByTestId("tour-guia")).toHaveAccessibleName("Encerrar o tour");
  });

  it("o guia é o rosto da assistente em 44 (o do onboarding), sem o símbolo; sem a foto, o rosto desenhado", () => {
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    act(() => controle.iniciar());
    const guia = screen.getByTestId("tour-guia");
    const rosto = within(guia).getByTestId("tour-rosto");
    // Sempre 44: na casa, o `scale` do CSS leva a 52 (a chegada mede o botão crescido).
    expect(rosto).toHaveStyle({ width: "44px", height: "44px" });
    expect(guia.querySelector("[data-desenho]")).toBeNull();
    fireEvent.error(rosto.querySelector("img")!);
    expect(within(guia).getByTestId("tour-rosto-reserva")).toBeInTheDocument();
    expect(guia).toHaveAccessibleName("Encerrar o tour");
  });

  it("o anel pulsa 3 vezes a cada parada, menos de 5 s, e fica apagado depois; com movimento reduzido, não aparece", () => {
    const anel = bloco(cssDoTour, ANEL_DO_GUIA);
    expect(anel).toMatch(/animation-iteration-count: 3;/);
    expect(anel).toMatch(/animation-fill-mode: forwards;/);
    // A volta é a do onboarding (src/index.css): 3 delas cabem em menos de 5 s.
    const global = lerCss("index.css");
    const volta = Number(global.match(/\.via-conversa-avatar-pulso::before \{[^}]*animation: via-conversa-pulso ([\d.]+)s/)?.[1]);
    expect(volta).toBeGreaterThan(0);
    expect(3 * volta).toBeLessThan(5);
    const reduzido = cssDoTour.slice(cssDoTour.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(bloco(reduzido, ANEL_DO_GUIA)).toMatch(/display: none;/);
  });

  it("na viagem o guia só desliza: sem o estica que amassava o rosto", () => {
    expect(cssDoTour).not.toMatch(/@keyframes estica/);
    expect(cssDoTour).not.toMatch(/scale\(1\.06, 0\.94\)|scale\(0\.94, 1\.06\)/);
    // A viagem continua: o guia anda em 0,76 s e cresce na casa.
    expect(bloco(cssDoTour, ".guia")).toMatch(/left 0\.76s var\(--via-ease-travessia\)/);
    expect(bloco(cssDoTour, ".guia")).toMatch(/top 0\.76s var\(--via-ease-travessia\)/);
    expect(cssDoTour).toMatch(/\.casa \.ponto,\s*\.celular \.ponto \{\s*transform: scale\(1\.1818\);/);
  });

  it("sem sistema a conectar: o admin vê 10 paradas, Integrações com o texto geral e o fim sem convite", async () => {
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    act(() => controle.iniciar());
    await waitFor(() => expect(balao()).toHaveTextContent("1 de 10"));
    // O guia chegou (o foco foi para Próximo): antes disso o balão está escondido e o clique não vale.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
    for (let i = 2; i <= 8; i++) {
      fireEvent.click(screen.getByTestId("tour-proximo"));
      await waitFor(() => expect(balao()).toHaveTextContent(`${i} de 10`));
    }
    expect(balao()).toHaveTextContent("Integrações");
    expect(balao()).toHaveTextContent("Aqui você conecta o WhatsApp, o e-mail, a agenda e os sistemas da empresa.");
    expect(screen.getByTestId("rota")).toHaveTextContent("/settings/integrations");
    fireEvent.click(screen.getByTestId("tour-proximo"));
    await waitFor(() => expect(balao()).toHaveTextContent("9 de 10"));
    fireEvent.click(screen.getByTestId("tour-proximo"));
    await waitFor(() => expect(balao()).toHaveTextContent("10 de 10"));
    expect(balao()).toHaveTextContent("Tudo pronto. Se precisar de mim, estou aqui no canto, embaixo.");
  });

  it("com o sistema da empresa: o admin vê 10 paradas, Integrações fala dele e o fim aponta para o convite; o membro, 8", async () => {
    // O convite vai aparecer: a tabela existe e o Bling está a_conectar, sem ter sido aberto aqui.
    ferramentas.banco!.semTabela = false;
    ferramentas.banco!.linhas.push(structuredClone(LINHA_BLING));
    window.localStorage.setItem("via:tour-visto:u1", "1");
    const { unmount } = montar();
    act(() => controle.iniciar());
    await waitFor(() => expect(balao()).toHaveTextContent("1 de 10"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
    for (let i = 2; i <= 8; i++) {
      fireEvent.click(screen.getByTestId("tour-proximo"));
      await waitFor(() => expect(balao()).toHaveTextContent(`${i} de 10`));
    }
    expect(balao()).toHaveTextContent("É aqui que o Bling se conecta ao Flow CRM. Quando o passeio acabar, eu te mostro como.");
    for (let i = 9; i <= 10; i++) {
      fireEvent.click(screen.getByTestId("tour-proximo"));
      await waitFor(() => expect(balao()).toHaveTextContent(`${i} de 10`));
    }
    expect(balao()).toHaveTextContent("Tudo pronto. Agora vamos conectar o Bling: o convite está aqui no canto.");
    unmount();
    auth.isAdmin = false;
    montar();
    act(() => controle.iniciar());
    await waitFor(() => expect(balao()).toHaveTextContent("1 de 8"));
  });

  describe("o tour só promete o convite quando ele vai aparecer (achado 5 da revisão final)", () => {
    /** Passa até Integrações (8) e depois até o Pronto (10), devolvendo os dois textos. */
    const textosDoSistema = async () => {
      window.localStorage.setItem("via:tour-visto:u1", "1");
      montar();
      act(() => controle.iniciar());
      await waitFor(() => expect(balao()).toHaveTextContent("1 de 10"));
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
      for (let i = 2; i <= 8; i++) {
        fireEvent.click(screen.getByTestId("tour-proximo"));
        await waitFor(() => expect(balao()).toHaveTextContent(`${i} de 10`));
      }
      const integracoes = balao().textContent;
      for (let i = 9; i <= 10; i++) {
        fireEvent.click(screen.getByTestId("tour-proximo"));
        await waitFor(() => expect(balao()).toHaveTextContent(`${i} de 10`));
      }
      return { integracoes, pronto: balao().textContent };
    };
    const GERAL = "Aqui você conecta o WhatsApp, o e-mail, a agenda e os sistemas da empresa.";
    const FIM_GERAL = "Tudo pronto. Se precisar de mim, estou aqui no canto, embaixo.";

    it("banco pronto, convite já aberto neste aparelho: o texto geral e o fim sem convite", async () => {
      ferramentas.banco!.semTabela = false;
      ferramentas.banco!.linhas.push(structuredClone(LINHA_BLING));
      window.localStorage.setItem(`via:ferramenta:aberta:${LINHA_BLING.id}`, "1");
      const { integracoes, pronto } = await textosDoSistema();
      expect(integracoes).toContain(GERAL);
      expect(integracoes).not.toContain("Bling");
      expect(pronto).toContain(FIM_GERAL);
    });

    it("banco pronto, convite pendente: Integrações fala do sistema e o fim aponta para o convite", async () => {
      ferramentas.banco!.semTabela = false;
      ferramentas.banco!.linhas.push(structuredClone(LINHA_BLING));
      const { integracoes, pronto } = await textosDoSistema();
      expect(integracoes).toContain("É aqui que o Bling se conecta ao Flow CRM. Quando o passeio acabar, eu te mostro como.");
      expect(pronto).toContain("Tudo pronto. Agora vamos conectar o Bling: o convite está aqui no canto.");
    });

    it("sem a tabela no banco o convite não aparece: mesmo com a resposta neste aparelho, o texto geral", async () => {
      window.localStorage.setItem("via:ferramenta:org-1", JSON.stringify({ usa: true, nome: "Bling", convite: "pendente", em: "" }));
      const { integracoes, pronto } = await textosDoSistema();
      expect(integracoes).toContain(GERAL);
      expect(pronto).toContain(FIM_GERAL);
    });
  });

  it("não começa sozinho quando já foi visto", async () => {
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    await new Promise((r) => setTimeout(r, 800));
    expect(screen.queryByTestId("tour-balao")).not.toBeInTheDocument();
  });

  it("avança com o teclado, abre a rota da parada e encerra com Esc", async () => {
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    act(() => controle.iniciar());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));

    // Enter/Espaço no botão focado = clique
    fireEvent.click(document.activeElement!);
    await waitFor(() => expect(balao()).toHaveTextContent("2 de 10"));
    expect(balao()).toHaveTextContent("Dashboard");

    fireEvent.click(screen.getByTestId("tour-proximo"));
    await waitFor(() => expect(balao()).toHaveTextContent("3 de 10"));
    // A ordem do menu: depois do Dashboard, Negócios.
    expect(balao()).toHaveTextContent("Negócios");
    expect(screen.getByTestId("rota")).toHaveTextContent("/deals");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("tour-guia")).not.toBeInTheDocument());
    expect(controle.ativo).toBe(false);
    expect(window.localStorage.getItem("via:tour-visto:u1")).toBe("1");
  });

  it("Pular tour encerra e grava o visto", async () => {
    montar();
    act(() => controle.iniciar());
    await waitFor(() => expect(screen.getByTestId("tour-pular")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tour-pular"));
    await waitFor(() => expect(controle.ativo).toBe(false));
    expect(window.localStorage.getItem("via:tour-visto:u1")).toBe("1");
  });

  it("com o modelo de produtos: o admin vê 10 paradas, o Dashboard e a ordem do modelo, e o fim abre a tela inicial dele", async () => {
    // Gravado antes do Dashboard fixo (sem ele): o tour o põe na frente, como o menu.
    leitura.modelo = { areas: ["produtos", "contatos", "negocios", "whatsapp"], abre_em: "produtos" };
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    act(() => controle.iniciar());
    await waitFor(() => expect(balao()).toHaveTextContent("1 de 10"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
    fireEvent.click(screen.getByTestId("tour-proximo"));
    await waitFor(() => expect(balao()).toHaveTextContent("2 de 10"));
    expect(balao()).toHaveTextContent("Dashboard");
    expect(screen.getByTestId("rota")).toHaveTextContent("/dashboard");
    fireEvent.click(screen.getByTestId("tour-proximo"));
    await waitFor(() => expect(balao()).toHaveTextContent("3 de 10"));
    expect(balao()).toHaveTextContent("Produtos/Serviços");
    expect(balao()).toHaveTextContent("O que a empresa vende, com preço, para usar nos negócios.");
    expect(screen.getByTestId("rota")).toHaveTextContent("/products");
    for (let i = 4; i <= 10; i++) {
      fireEvent.click(screen.getByTestId("tour-proximo"));
      await waitFor(() => expect(balao()).toHaveTextContent(`${i} de 10`));
    }
    expect(balao()).toHaveTextContent("Tudo pronto.");
    expect(screen.getByTestId("rota")).toHaveTextContent("/products");
    // O modelo chega como objeto novo a cada render; a lista de paradas não é remontada por isso.
    expect(vi.mocked(paradasDoTour).mock.calls.length).toBeLessThanOrEqual(2);
    expect(vi.mocked(paradasDoTour)).toHaveBeenLastCalledWith("admin", { areas: leitura.modelo.areas, abre_em: "produtos" });
  });

  it("com o modelo de produtos, quem é da equipe vê 8 paradas", async () => {
    auth.isAdmin = false;
    leitura.modelo = { areas: ["produtos", "contatos", "negocios", "whatsapp"], abre_em: "produtos" };
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    act(() => controle.iniciar());
    await waitFor(() => expect(balao()).toHaveTextContent("1 de 8"));
  });

  it("para quem é da equipe são 8 paradas, e a última diz Começar a usar", async () => {
    auth.isAdmin = false;
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    act(() => controle.iniciar());
    await waitFor(() => expect(balao()).toHaveTextContent("1 de 8"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
    for (let i = 2; i <= 8; i++) {
      fireEvent.click(screen.getByTestId("tour-proximo"));
      await waitFor(() => expect(balao()).toHaveTextContent(`${i} de 8`));
    }
    expect(balao()).not.toHaveTextContent("Configurações");
    expect(screen.getByTestId("tour-proximo")).toHaveTextContent("Começar a usar");
    expect(screen.queryByTestId("tour-pular")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("tour-proximo"));
    await waitFor(() => expect(controle.ativo).toBe(false));
  });

  describe("Voltar no balão", () => {
    it("some na 1ª parada e aparece da 2ª em diante, entre Pular tour e Próximo", async () => {
      window.localStorage.setItem("via:tour-visto:u1", "1");
      montar();
      act(() => controle.iniciar());
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
      expect(balao()).toHaveTextContent("1 de 10");
      expect(screen.queryByTestId("tour-voltar")).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId("tour-proximo"));
      await waitFor(() => expect(balao()).toHaveTextContent("2 de 10"));
      const voltar = screen.getByTestId("tour-voltar");
      expect(voltar).toHaveTextContent("Voltar");
      expect(voltar).toHaveAttribute("id", "tour-voltar");
      expect(voltar).toHaveAttribute("data-variante", "contorno");
      // a ordem dos botões no balão
      const rotulos = within(balao()).getAllByRole("button").map((b) => b.textContent);
      expect(rotulos).toEqual(["Pular tour", "Voltar", "Próximo"]);
    });

    it("leva à parada anterior pelo mesmo caminho do Próximo (abre a rota dela) e o foco fica no Voltar", async () => {
      window.localStorage.setItem("via:tour-visto:u1", "1");
      montar();
      act(() => controle.iniciar());
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
      fireEvent.click(screen.getByTestId("tour-proximo"));
      await waitFor(() => expect(balao()).toHaveTextContent("2 de 10"));
      fireEvent.click(screen.getByTestId("tour-proximo"));
      await waitFor(() => expect(balao()).toHaveTextContent("3 de 10"));
      expect(balao()).toHaveTextContent("Negócios");
      expect(screen.getByTestId("rota")).toHaveTextContent("/deals");

      fireEvent.click(screen.getByTestId("tour-voltar"));
      await waitFor(() => expect(balao()).toHaveTextContent("2 de 10"));
      expect(balao()).toHaveTextContent("Dashboard");
      expect(screen.getByTestId("rota")).toHaveTextContent("/dashboard");
      // quem volta com o teclado continua no Voltar
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-voltar")));

      // de volta à 1ª parada o Voltar some: o foco vai para o Próximo
      fireEvent.click(document.activeElement!);
      await waitFor(() => expect(balao()).toHaveTextContent("1 de 10"));
      expect(balao()).toHaveTextContent("O menu");
      expect(screen.queryByTestId("tour-voltar")).not.toBeInTheDocument();
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
    });

    it("na última parada ficam Voltar e Começar a usar; voltar dela traz o Pular tour de novo", async () => {
      auth.isAdmin = false;
      window.localStorage.setItem("via:tour-visto:u1", "1");
      montar();
      act(() => controle.iniciar());
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
      for (let i = 2; i <= 8; i++) {
        fireEvent.click(screen.getByTestId("tour-proximo"));
        await waitFor(() => expect(balao()).toHaveTextContent(`${i} de 8`));
      }
      const rotulos = within(balao()).getAllByRole("button").map((b) => b.textContent);
      expect(rotulos).toEqual(["Voltar", "Começar a usar"]);

      fireEvent.click(screen.getByTestId("tour-voltar"));
      await waitFor(() => expect(balao()).toHaveTextContent("7 de 8"));
      expect(controle.ativo).toBe(true);
      expect(screen.getByTestId("tour-pular")).toBeInTheDocument();
      expect(screen.getByTestId("tour-proximo")).toHaveTextContent("Próximo");
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-voltar")));
    });
  });

  it("clicar num item do menu durante o tour leva à parada dele", async () => {
    window.localStorage.setItem("via:tour-visto:u1", "1");
    const item = document.createElement("a");
    item.id = "menu-whatsapp";
    item.href = "/whatsapp";
    document.body.appendChild(item);
    montar();
    act(() => controle.iniciar());
    await waitFor(() => expect(balao()).toHaveTextContent("1 de 10"));
    // O guia já saiu da casa e chegou (o foco foi para Próximo). Clicar antes disso é o
    // caso da casa, que tem teste próprio; aqui o clique caía entre a saída e o render.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
    fireEvent.click(item);
    await waitFor(() => expect(balao()).toHaveTextContent("6 de 10"));
    expect(balao()).toHaveTextContent("Bia responde por você");
    expect(screen.getByTestId("rota")).toHaveTextContent("/whatsapp");
    item.remove();
  });
});

/** Movimento normal (sem `prefers-reduced-motion`), com o relógio na mão. */
describe("TourDaPlataforma: o fim com o WhatsApp por conectar", () => {
  const NAO_CONECTADO: StatusDoCanal = { estado: "nao_conectado", label: "Não conectado" };
  const faltando = (pendencia: PendenciaDoCanal): StatusDoCanal => ({ estado: "aguardando_pareamento", label: "Falta 1 passo", pendencia });
  const SEM_NADA =
    "Tudo pronto. Falta só conectar o WhatsApp: sem ele, a sua atendente não recebe mensagens. Eu te levo lá e te guio em cada passo.";
  const FIM_GERAL = "Tudo pronto. Se precisar de mim, estou aqui no canto, embaixo.";
  const CHAVE_CANAL = "via:convite-canal:org-1";

  /** O canto da casca: o convite aparece quando o tour sai e já foi visto (como no AssistentePainel). */
  function CantoDoTour() {
    const t = useTour();
    return <ConviteDoCanto mostrar={!t.ativo && t.visto} admin={auth.isAdmin} />;
  }
  function montarComCanto() {
    return render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <TourProvider>
          <Espiao />
          <TourDaPlataforma />
          <CantoDoTour />
        </TourProvider>
      </MemoryRouter>,
    );
  }
  /** Começa o tour e passa parada a parada até a última. */
  const irAoFim = async (total: number) => {
    act(() => controle.iniciar());
    await waitFor(() => expect(balao()).toHaveTextContent(`1 de ${total}`));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
    for (let i = 2; i <= total; i++) {
      fireEvent.click(screen.getByTestId("tour-proximo"));
      await waitFor(() => expect(balao()).toHaveTextContent(`${i} de ${total}`));
    }
  };
  const botoes = () => within(balao()).getAllByRole("button").map((b) => b.textContent);

  beforeEach(() => {
    canal.status = NAO_CONECTADO;
  });

  it("sem nada começado: o fim chama para conectar, com Depois e Conectar o WhatsApp, que abre o guia da escolha", async () => {
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    await irAoFim(10);
    expect(balao()).toHaveTextContent(SEM_NADA);
    expect(balao()).not.toHaveTextContent(FIM_GERAL);
    expect(botoes()).toEqual(["Depois", "Voltar", "Conectar o WhatsApp"]);
    expect(screen.getByTestId("tour-depois")).toHaveAttribute("data-variante", "discreto");
    expect(screen.getByTestId("tour-proximo")).toHaveAttribute("data-variante", "principal");
    expect(screen.queryByTestId("tour-pular")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("tour-proximo"));
    expect(screen.getByTestId("rota")).toHaveTextContent("/settings/canais");
    expect(screen.getByTestId("busca")).toHaveTextContent("?guia=escolher");
    await waitFor(() => expect(controle.ativo).toBe(false));
    expect(window.localStorage.getItem("via:tour-visto:u1")).toBe("1");
  });

  it.each<[string, PendenciaDoCanal, string, string]>([
    ["o webhook na Meta", { tipo: "webhook_meta", contaId: "c1" }, "Tudo pronto. O WhatsApp está quase lá: falta cadastrar o webhook na Meta. Leva uns 3 minutos, e eu te guio.", "?guia=meta_official"],
    ["o QR Code", { tipo: "qr_evolution", contaId: "c1", configId: "cfg-1" }, "Tudo pronto. O número já está no servidor: falta ler o QR Code com o celular. Eu te levo lá.", "?guia=evolution&instancia=cfg-1"],
    ["a conta da Zernio", { tipo: "zernio_sem_canal" }, "Tudo pronto. A chave da Zernio já está salva: falta entrar na conta do WhatsApp. Eu te levo lá.", "?guia=zernio"],
  ])("com a conexão no meio (%s): o fim diz o que falta e Terminar a conexão leva ao passo", async (_nome, pendencia, texto, busca) => {
    canal.status = faltando(pendencia);
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    await irAoFim(10);
    expect(balao()).toHaveTextContent(texto);
    expect(botoes()).toEqual(["Depois", "Voltar", "Terminar a conexão"]);
    fireEvent.click(screen.getByTestId("tour-proximo"));
    expect(screen.getByTestId("rota")).toHaveTextContent("/settings/canais");
    expect(screen.getByTestId("busca")).toHaveTextContent(busca);
    await waitFor(() => expect(controle.ativo).toBe(false));
  });

  it("Depois encerra onde está e deixa o convite do canal no canto", async () => {
    montarComCanto();
    await irAoFim(10);
    expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
    fireEvent.click(screen.getByTestId("tour-depois"));
    await waitFor(() => expect(controle.ativo).toBe(false));
    expect(screen.getByTestId("rota")).toHaveTextContent("/dashboard");
    const convite = await screen.findByTestId("canto-convite-canal", undefined, { timeout: 2000 });
    expect(convite).toHaveAccessibleName("Vamos conectar o WhatsApp?");
  });

  it("Depois vale mesmo com um “Agora não” antigo do convite do canal neste aparelho", async () => {
    window.localStorage.setItem(CHAVE_CANAL, new Date().toISOString());
    canal.status = faltando({ tipo: "webhook_meta" });
    montarComCanto();
    await irAoFim(10);
    fireEvent.click(screen.getByTestId("tour-depois"));
    await waitFor(() => expect(controle.ativo).toBe(false));
    expect(window.localStorage.getItem(CHAVE_CANAL)).toBeNull();
    const convite = await screen.findByTestId("canto-convite-canal", undefined, { timeout: 2000 });
    expect(convite).toHaveAccessibleName("Vamos terminar de conectar o WhatsApp?");
  });

  it("o canal vem antes do sistema da empresa: Integrações fala do sistema, o fim fala do WhatsApp", async () => {
    ferramentas.banco!.semTabela = false;
    ferramentas.banco!.linhas.push(structuredClone(LINHA_BLING));
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    act(() => controle.iniciar());
    await waitFor(() => expect(balao()).toHaveTextContent("1 de 10"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
    for (let i = 2; i <= 10; i++) {
      fireEvent.click(screen.getByTestId("tour-proximo"));
      await waitFor(() => expect(balao()).toHaveTextContent(`${i} de 10`));
      if (i === 8) expect(balao()).toHaveTextContent("É aqui que o Bling se conecta ao Flow CRM.");
    }
    expect(balao()).toHaveTextContent(SEM_NADA);
    expect(balao()).not.toHaveTextContent("Bling");
  });

  it("com o canal conectado, o fim de sempre", async () => {
    canal.status = { estado: "conectado", label: "Conectado" };
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    await irAoFim(10);
    expect(balao()).toHaveTextContent(FIM_GERAL);
    expect(botoes()).toEqual(["Voltar", "Começar a usar"]);
  });

  it("enquanto o status do canal chega, o fim de sempre (sem prometer um canal que talvez já esteja conectado)", async () => {
    canal.pronto = false;
    window.localStorage.setItem("via:tour-visto:u1", "1");
    montar();
    await irAoFim(10);
    expect(balao()).toHaveTextContent(FIM_GERAL);
    expect(botoes()).toEqual(["Voltar", "Começar a usar"]);
  });

  it("quem é da equipe não cuida do canal: o fim de sempre, sem convite do canal no canto", async () => {
    auth.isAdmin = false;
    montarComCanto();
    await irAoFim(8);
    expect(balao()).toHaveTextContent(FIM_GERAL);
    expect(botoes()).toEqual(["Voltar", "Começar a usar"]);
    fireEvent.click(screen.getByTestId("tour-proximo"));
    await waitFor(() => expect(controle.ativo).toBe(false));
    await new Promise((r) => setTimeout(r, 900));
    expect(screen.queryByTestId("canto-convite-canal")).toBeNull();
  });
});

describe("TourDaPlataforma com movimento", () => {
  beforeEach(() => {
    window.localStorage.setItem("via:tour-visto:u1", "1");
    window.matchMedia = ((q: string) => ({
      matches: false,
      media: q,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.getElementById("canto-assistente")?.remove();
  });

  const passar = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });

  it("o guia fica 380 ms na casa, viaja, e o balão fala aos 1180 ms; Esc volta e o foco vai ao canto", () => {
    montar();
    act(() => controle.iniciar());
    const guia = screen.getByTestId("tour-guia");
    expect(guia).toBeInTheDocument();
    // escondido (viagem e casa): sem foco nem Tab no balão
    expect(balao()).toHaveAttribute("inert");
    passar(379);
    expect(balao()).toHaveAttribute("inert");
    passar(780);
    expect(balao()).toHaveAttribute("inert");
    passar(40); // 1199 ms: o guia chegou e o balão fala
    expect(balao()).not.toHaveAttribute("inert");
    expect(balao()).toHaveTextContent("1 de 10");
    passar(20); // o foco entra no quadro seguinte
    expect(document.activeElement).toBe(screen.getByTestId("tour-proximo"));

    fireEvent.click(screen.getByTestId("tour-proximo"));
    expect(balao()).toHaveAttribute("inert"); // viajando
    passar(800);
    expect(balao()).toHaveTextContent("2 de 10");
    expect(balao()).not.toHaveAttribute("inert");

    // Esc: o guia volta para a casa (900 ms) e só então o tour sai
    fireEvent.keyDown(document, { key: "Escape" });
    passar(899);
    expect(screen.getByTestId("tour-guia")).toBeInTheDocument();
    expect(controle.ativo).toBe(true);
    passar(1);
    expect(screen.queryByTestId("tour-guia")).not.toBeInTheDocument();
    expect(controle.ativo).toBe(false);

    // o botão do canto aparece um instante depois: o foco vai para ele
    const canto = document.createElement("button");
    canto.id = "canto-assistente";
    canto.getBoundingClientRect = () => ({ left: 956, top: 700, right: 1008, bottom: 752, width: 52, height: 52, x: 956, y: 700, toJSON() {} }) as DOMRect;
    document.body.appendChild(canto);
    passar(40);
    expect(document.activeElement).toBe(canto);
  });

  it("Voltar viaja como o Próximo: o balão some na viagem e o foco cai no Voltar quando o guia chega", () => {
    montar();
    act(() => controle.iniciar());
    passar(1200);
    fireEvent.click(screen.getByTestId("tour-proximo"));
    passar(800);
    fireEvent.click(screen.getByTestId("tour-proximo"));
    passar(820);
    expect(balao()).toHaveTextContent("3 de 10");

    fireEvent.click(screen.getByTestId("tour-voltar"));
    expect(balao()).toHaveAttribute("inert"); // viajando para trás
    expect(screen.getByTestId("rota")).toHaveTextContent("/dashboard");
    passar(799);
    expect(balao()).toHaveAttribute("inert");
    passar(1);
    expect(balao()).not.toHaveAttribute("inert");
    expect(balao()).toHaveTextContent("2 de 10");
    passar(20); // o foco entra no quadro seguinte
    expect(document.activeElement).toBe(screen.getByTestId("tour-voltar"));
  });

  it("o anel do rosto acende quando o balão fala, apaga na viagem e recomeça na parada seguinte", () => {
    const pulsa = () => screen.getByTestId("tour-rosto").classList.contains("via-conversa-avatar-pulso");
    montar();
    act(() => controle.iniciar());
    // Na casa e na saída, calado.
    expect(pulsa()).toBe(false);
    passar(1199);
    expect(balao()).not.toHaveAttribute("inert");
    expect(pulsa()).toBe(true);
    // Viajando, o anel sai (o pseudo-elemento some com a classe)...
    fireEvent.click(screen.getByTestId("tour-proximo"));
    expect(pulsa()).toBe(false);
    passar(799);
    expect(pulsa()).toBe(false);
    // ...e na parada seguinte volta do começo: mais 3 voltas.
    passar(1);
    expect(balao()).toHaveTextContent("2 de 10");
    expect(pulsa()).toBe(true);
    // Voltando para a casa, calado de novo.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(pulsa()).toBe(false);
  });

  it("o guia anda de verdade, e nem na viagem nem na parada ganha classe além das de sempre (o estica saiu)", () => {
    // O menu com tamanho: a 1ª parada fica ao lado dele; a 2ª, sem alvo, no meio da tela.
    const menu = document.createElement("nav");
    menu.id = "menu-lateral";
    menu.getBoundingClientRect = () => ({ left: 0, top: 0, right: 240, bottom: 768, width: 240, height: 768, x: 0, y: 0, toJSON() {} }) as DOMRect;
    document.body.appendChild(menu);
    // O envoltório do botão só tem a dele; a caixa que viaja, só as de posição (casa, celular, oculto).
    const envoltorio = () => screen.getByTestId("tour-guia").parentElement!;
    const caixa = () => envoltorio().parentElement!;
    const posicao = () => `${caixa().style.left} ${caixa().style.top}`;
    const DE_SEMPRE = [estilos.guia, estilos.casa, estilos.celular, estilos.oculto];
    const soAsDeSempre = (quando: string) => {
      expect(Array.from(envoltorio().classList), quando).toEqual([estilos.wrap]);
      expect(Array.from(caixa().classList).filter((c) => !DE_SEMPRE.includes(c)), quando).toEqual([]);
    };
    try {
      montar();
      act(() => controle.iniciar());
      const naCasa = posicao();
      soAsDeSempre("na casa");
      passar(400);
      expect(posicao()).not.toBe(naCasa);
      soAsDeSempre("saindo da casa");
      passar(800);
      expect(balao()).toHaveTextContent("1 de 10");
      soAsDeSempre("na 1ª parada");
      const naPrimeira = posicao();
      fireEvent.click(screen.getByTestId("tour-proximo"));
      expect(posicao()).not.toBe(naPrimeira);
      soAsDeSempre("viajando");
      passar(400);
      soAsDeSempre("no meio da viagem");
      passar(400);
      expect(balao()).toHaveTextContent("2 de 10");
      soAsDeSempre("na 2ª parada");
    } finally {
      menu.remove();
    }
  });

  it("na chegada, o guia fica oculto e fora do Tab até revelarGuia; revelado, o rosto entra pela opacidade em 240 ms", () => {
    montar();
    act(() => controle.iniciar({ chegada: true }));
    const guia = screen.getByTestId("tour-guia");
    const caixa = guia.parentElement!.parentElement!;
    expect(caixa).toHaveClass(estilos.oculto);
    expect(guia).toHaveAttribute("tabindex", "-1");
    // Enquanto o símbolo voa até ele, o guia espera escondido, por mais que o voo demore.
    passar(2000);
    expect(caixa).toHaveClass(estilos.oculto);
    act(() => controle.revelarGuia());
    expect(caixa).not.toHaveClass(estilos.oculto);
    expect(guia).not.toHaveAttribute("tabindex");
    // Sem o .oculto vale a transição do .guia: o rosto entra em 240 ms. Escondido, a
    // opacidade é 0 e sem transição (sumir é na hora).
    expect(bloco(cssDoTour, ".guia")).toMatch(/opacity 240ms var\(--via-ease-out\)/);
    const oculto = bloco(cssDoTour, ".oculto");
    expect(oculto).toMatch(/opacity: 0;/);
    expect(oculto).toMatch(/transition: none;/);
  });

  describe("a casa do guia é o canto de baixo, à direita (onde mora o botão da assistente)", () => {
    const original = { largura: window.innerWidth, altura: window.innerHeight };
    const janela = (largura: number, altura: number) => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: largura });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: altura });
    };
    afterEach(() => janela(original.largura, original.altura));
    // A caixa que o tour posiciona: o centro do guia de 44 px fica no centro do botão de 52.
    const caixaDoGuia = () => screen.getByTestId("tour-guia").closest<HTMLElement>("div[style]")!;

    it("no computador: o centro do guia fica a 42 px da direita e de baixo", () => {
      janela(1280, 800);
      montar();
      act(() => controle.iniciar());
      expect(caixaDoGuia().style.left).toBe(`${1280 - 42 - 22}px`);
      expect(caixaDoGuia().style.top).toBe(`${800 - 42 - 22}px`);
    });

    it("no celular: acima do dock, à direita, e o balão começa a 16 px da borda esquerda", () => {
      janela(390, 844);
      montar();
      act(() => controle.iniciar());
      passar(1300);
      expect(caixaDoGuia().style.left).toBe(`${390 - 42 - 22}px`);
      expect(caixaDoGuia().style.top).toBe(`${844 - 100 - 26 - 22}px`);
      // o balão é posicionado a partir do guia: voltar até a margem de 16 px
      expect(balao().style.getPropertyValue("--balao-x-celular")).toBe(`${16 - (390 - 64)}px`);
    });

    it("na partida, o balão (ainda escondido) fica do lado de dentro da tela, à esquerda do guia", () => {
      janela(1280, 800);
      montar();
      act(() => controle.iniciar());
      expect(balao()).toHaveAttribute("inert");
      expect(balao()).toHaveAttribute("data-lado", "esquerda");
    });

    it("voltando para a casa, o balão some do lado em que estava, sem saltar para o outro", () => {
      janela(1280, 800);
      // A 1ª parada é o menu lateral: com tamanho, o balão fala à direita dele.
      const menu = document.createElement("nav");
      menu.id = "menu-lateral";
      menu.getBoundingClientRect = () => ({ left: 0, top: 0, right: 240, bottom: 800, width: 240, height: 800, x: 0, y: 0, toJSON() {} }) as DOMRect;
      document.body.appendChild(menu);
      try {
        montar();
        act(() => controle.iniciar());
        passar(1200);
        expect(balao()).not.toHaveAttribute("inert");
        expect(balao()).toHaveAttribute("data-lado", "direita");
        fireEvent.keyDown(document, { key: "Escape" });
        expect(balao()).toHaveAttribute("inert"); // sumindo, a caminho da casa
        expect(balao()).toHaveAttribute("data-lado", "direita");
        passar(899);
        expect(balao()).toHaveAttribute("data-lado", "direita");
        // Fora e de novo: a partida volta a ter o balão à esquerda, não o lado da última parada.
        passar(1);
        expect(screen.queryByTestId("tour-guia")).not.toBeInTheDocument();
        act(() => controle.iniciar());
        expect(balao()).toHaveAttribute("data-lado", "esquerda");
      } finally {
        menu.remove();
      }
    });

    it("a janela sai do celular no meio da volta: o balão não fica com o lado do celular", () => {
      janela(390, 844);
      montar();
      act(() => controle.iniciar());
      passar(1300);
      expect(balao()).toHaveAttribute("data-lado", "celular");
      fireEvent.keyDown(document, { key: "Escape" });
      janela(1280, 800);
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      passar(40);
      expect(balao()).toHaveAttribute("data-lado", "esquerda");
    });
  });

  it("clicar no menu enquanto o guia ainda está na casa leva a ele assim que sai", () => {
    const item = document.createElement("a");
    item.id = "menu-whatsapp";
    item.href = "/whatsapp";
    document.body.appendChild(item);
    try {
      montar();
      act(() => controle.iniciar());
      passar(100);
      fireEvent.click(item); // ainda na casa (os primeiros 380 ms)
      passar(280); // sai da casa direto para a parada pedida
      expect(screen.getByTestId("rota")).toHaveTextContent("/whatsapp");
      passar(800);
      expect(balao()).toHaveTextContent("6 de 10");
      expect(balao()).not.toHaveAttribute("inert");
    } finally {
      item.remove();
    }
  });

  it("sair da casca no meio do tour encerra o tour, grava o visto e cancela as esperas", () => {
    window.localStorage.clear();
    let trocar: (v: boolean) => void = () => {};
    function Casca() {
      const [mostrar, setMostrar] = useState(true);
      trocar = setMostrar;
      return mostrar ? <TourDaPlataforma /> : null;
    }
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <TourProvider>
          <Espiao />
          <Casca />
        </TourProvider>
      </MemoryRouter>,
    );
    passar(600); // começa sozinho
    expect(controle.ativo).toBe(true);
    passar(1300);
    expect(balao()).toHaveTextContent("1 de 10");
    act(() => trocar(false));
    expect(controle.ativo).toBe(false);
    expect(window.localStorage.getItem("via:tour-visto:u1")).toBe("1");
    // nada do tour fica rodando depois (só o agendador do React, que termina sozinho)
    passar(2000);
    expect(vi.getTimerCount()).toBe(0);
    expect(controle.ativo).toBe(false);
  });

  it("encerrar e desmontar antes de o canto aparecer não deixa espera pendurada", () => {
    let trocar: (v: boolean) => void = () => {};
    function Casca() {
      const [mostrar, setMostrar] = useState(true);
      trocar = setMostrar;
      return mostrar ? <TourDaPlataforma /> : null;
    }
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <TourProvider>
          <Espiao />
          <Casca />
        </TourProvider>
      </MemoryRouter>,
    );
    act(() => controle.iniciar());
    passar(1200);
    fireEvent.click(screen.getByTestId("tour-pular"));
    passar(900); // o guia em casa: o tour sai e começa a esperar o canto
    expect(controle.ativo).toBe(false);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    act(() => trocar(false));
    expect(vi.getTimerCount()).toBe(0);
  });
});
