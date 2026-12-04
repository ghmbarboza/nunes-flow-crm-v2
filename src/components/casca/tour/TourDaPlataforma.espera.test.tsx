import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { MenuLateral } from "@/components/casca/MenuLateral";
import { fecharModelo, montarModelo, type ObjetivoId } from "@/lib/modeloDoCRM";
import { TourProvider, useTour } from "./TourProvider";
import { TourDaPlataforma } from "./TourDaPlataforma";

/**
 * O tour e a espera pela organização (achado K1 da revisão final): com o menu
 * lateral e o `useModeloDoCRM` de verdade, só a leitura da organização é falsa.
 */

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const auth = vi.hoisted(() => ({ user: { id: "u9" }, isAdmin: false, profile: { org_id: "org-1" } }));
const org = vi.hoisted(() => ({ data: undefined as unknown, isLoading: true }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/hooks/useSetup", () => ({ useOrganization: () => org }));
// O menu traz o sino no pé; aqui ele não importa (e o real pede o react-query).
vi.mock("@/components/notifications/NotificationBell", () => ({
  NotificationBell: () => <button type="button">Notificações</button>,
}));
vi.mock("@/hooks/useAIConfig", () => ({ useAIConfig: () => ({ data: { agent_name: "Bia" } }) }));
// O canal de atendimento (o fim do tour): conectado e lido, sem rede.
vi.mock("@/hooks/useChannelStatus", () => ({ useChannelStatus: () => ({ estado: "conectado", label: "Conectado" }) }));
vi.mock("@/hooks/useChannelAccounts", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useChannelAccounts")>()),
  useChannelAccounts: () => ({ data: [] }),
}));
vi.mock("@/hooks/useZernioConfig", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useZernioConfig")>()),
  useZernioConfig: () => ({ data: null }),
}));
vi.mock("@/lib/ferramentaExterna", async (orig) => ({
  ...(await orig<typeof import("@/lib/ferramentaExterna")>()),
  useFerramentaExterna: () => ({ usa: false, registro: null, semTabela: true, nome: null }),
}));

function modeloDe(principal: ObjetivoId) {
  return fecharModelo({ objetivos: [principal], principal, texto_livre: "", ...montarModelo([principal], principal) }, null);
}

let controle: ReturnType<typeof useTour>;
let forcar: () => void = () => {};
function Espiao() {
  controle = useTour();
  return <span data-testid="rota">{useLocation().pathname}</span>;
}
function App({ rota = "/dashboard" }: { rota?: string }) {
  const [, setN] = useState(0);
  forcar = () => setN((n) => n + 1);
  return (
    <MemoryRouter initialEntries={[rota]}>
      <TourProvider>
        <SidebarProvider>
          <MenuLateral />
          <Espiao />
          <TourDaPlataforma />
        </SidebarProvider>
      </TourProvider>
    </MemoryRouter>
  );
}

/** A organização chega (com ou sem modelo) e a tela desenha de novo. */
function chegar(modelo: unknown) {
  org.isLoading = false;
  org.data = { name: "X", crm_model: modelo };
  act(() => forcar());
}

const rectOriginal = HTMLElement.prototype.getBoundingClientRect;
const mmOriginal = window.matchMedia;
beforeEach(() => {
  window.localStorage.clear();
  auth.isAdmin = false;
  org.data = undefined;
  org.isLoading = true;
  // Os itens do menu têm tamanho (jsdom não mede): o tour os encontra.
  HTMLElement.prototype.getBoundingClientRect = function () {
    if (/^menu-/.test(this.id)) return { left: 0, top: 100, right: 240, bottom: 140, width: 240, height: 40, x: 0, y: 100, toJSON() {} } as DOMRect;
    return rectOriginal.call(this);
  };
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1280 });
  // Movimento reduzido: as viagens são imediatas.
  window.matchMedia = ((q: string) => ({
    matches: q.includes("prefers-reduced-motion"),
    media: q,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});
afterEach(() => {
  HTMLElement.prototype.getBoundingClientRect = rectOriginal;
  window.matchMedia = mmOriginal;
});

const balao = () => screen.getByTestId("tour-balao");
const esperar = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

/** Abre pela pílula (o tour já visto não começa sozinho) e anda até a parada `n`. */
async function abrirAte(n: number, total: number) {
  window.localStorage.setItem("via:tour-visto:u9", "1");
  act(() => controle.iniciar());
  await waitFor(() => expect(balao()).toHaveTextContent(`1 de ${total}`));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
  for (let i = 2; i <= n; i++) {
    fireEvent.click(screen.getByTestId("tour-proximo"));
    await waitFor(() => expect(balao()).toHaveTextContent(`${i} de ${total}`));
  }
}

describe("o tour espera a organização", () => {
  it("não começa sozinho enquanto ela carrega; começa quando ela chega, e a parada de área tem alvo", async () => {
    render(<App />);
    await esperar(900);
    expect(screen.queryByTestId("tour-balao")).not.toBeInTheDocument();
    expect(screen.getByTestId("menu-lateral")).toHaveAttribute("aria-busy", "true");

    chegar(null);
    await waitFor(() => expect(balao()).toBeInTheDocument(), { timeout: 2000 });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("tour-proximo")));
    fireEvent.click(screen.getByTestId("tour-proximo"));
    await waitFor(() => expect(balao()).toHaveTextContent("2 de 8"));
    expect(balao()).toHaveTextContent("Dashboard");
    expect(balao().dataset.lado).toBe("direita");
  });

  it("aberto durante a espera, sem modelo: mede de novo quando o menu aparece", async () => {
    render(<App />);
    await abrirAte(2, 8);
    // O menu de cima ainda vazio: a parada fica sem alvo.
    expect(balao().dataset.lado).toBe("fim");
    await esperar(600); // passa a medida tardia (450 ms)
    chegar(null);
    expect(document.getElementById("menu-dashboard")).not.toBeNull();
    await waitFor(() => expect(balao().dataset.lado).toBe("direita"));
    expect(balao()).toHaveTextContent("2 de 8");
  });

  it("o modelo chega com o tour no WhatsApp: segue no WhatsApp, no lugar dele na lista nova", async () => {
    render(<App />);
    // Sem modelo, o WhatsApp é a 6ª parada; no modelo de atender, a 3ª (depois do Dashboard).
    await abrirAte(6, 8);
    expect(balao()).toHaveTextContent("WhatsApp");
    chegar(modeloDe("atender"));
    await waitFor(() => expect(balao()).toHaveTextContent("3 de 8"));
    expect(balao()).toHaveTextContent("WhatsApp");
    expect(screen.getByTestId("rota")).toHaveTextContent("/whatsapp");
  });

  it("o modelo chega e a parada da tela não está mais na lista: recomeça da primeira", async () => {
    render(<App />);
    // Tarefas não está no modelo de produtos.
    await abrirAte(5, 8);
    expect(balao()).toHaveTextContent("Tarefas");
    chegar(modeloDe("produtos"));
    await waitFor(() => expect(balao()).toHaveTextContent("1 de 8"));
    expect(balao()).toHaveTextContent("O menu");
    expect(balao()).not.toHaveTextContent("Tarefas");
  });

  it("o modelo chega com o tour no fim: o fim abre a tela inicial do modelo", async () => {
    render(<App />);
    await abrirAte(8, 8);
    expect(screen.getByTestId("rota")).toHaveTextContent("/dashboard");
    chegar(modeloDe("produtos"));
    await waitFor(() => expect(balao()).toHaveTextContent("8 de 8"));
    expect(balao()).toHaveTextContent("Tudo pronto.");
    await waitFor(() => expect(screen.getByTestId("rota")).toHaveTextContent("/products"));
  });
});

describe("a lista muda com o guia na casa", () => {
  it("no começo, com uma parada pedida: ela é remapeada para a de mesmo id, e o guia vai direto a ela sem abrir outra tela", async () => {
    window.localStorage.setItem("via:tour-visto:u9", "1");
    render(<App />);
    chegar(null);
    // A pílula abre o tour: o guia fica na casa até a primeira espera (0 ms aqui) passar.
    act(() => controle.iniciar());
    expect(balao()).toHaveTextContent("1 de 8");
    // Ainda na casa, a pessoa clica no WhatsApp do menu (a 6ª parada da lista de sempre).
    fireEvent.click(document.getElementById("menu-whatsapp")!);
    // O modelo chega antes de o guia sair: na lista nova, o WhatsApp é a 3ª parada.
    chegar(modeloDe("atender"));
    expect(balao()).toHaveTextContent("1 de 8");
    // Na casa, nada abriu ainda.
    expect(screen.getByTestId("rota")).toHaveTextContent("/dashboard");

    await waitFor(() => expect(balao()).toHaveTextContent("3 de 8"));
    expect(balao()).toHaveTextContent("WhatsApp");
    // O guia foi direto à tela da parada pedida, sem passar por outra.
    expect(screen.getByTestId("rota")).toHaveTextContent("/whatsapp");
    await esperar(150);
    expect(balao()).toHaveTextContent("3 de 8");
    expect(screen.getByTestId("rota")).toHaveTextContent("/whatsapp");
  });

  it("no encerramento: o balão que volta para a casa segue na mesma parada da lista nova, e nada navega", async () => {
    render(<App />);
    await abrirAte(6, 8);
    expect(balao()).toHaveTextContent("WhatsApp");
    expect(screen.getByTestId("rota")).toHaveTextContent("/whatsapp");
    // Esc: o guia volta para a casa (60 ms aqui) e, no meio da volta, o modelo chega.
    fireEvent.keyDown(document, { key: "Escape" });
    chegar(modeloDe("atender"));
    expect(balao()).toHaveTextContent("WhatsApp");
    expect(balao()).toHaveTextContent("3 de 8");

    await waitFor(() => expect(screen.queryByTestId("tour-balao")).not.toBeInTheDocument());
    expect(controle.ativo).toBe(false);
    expect(screen.getByTestId("rota")).toHaveTextContent("/whatsapp");
  });
});
