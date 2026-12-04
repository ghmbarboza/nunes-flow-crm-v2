import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bloco, lerCss } from "@/test/css";
import { Chegada } from "./Chegada";

// O jsdom não aplica o CSS: as regras do guia são lidas como texto (sem os comentários).
const cssDoTour = lerCss("components/casca/tour/Tour.module.css");

const voo = vi.hoisted(() => ({
  ativo: true,
  pousar: vi.fn(),
  voar: vi.fn(() => Promise.resolve()),
  mudarEstado: vi.fn(),
  legenda: vi.fn(),
  soltar: vi.fn(),
}));
const tour = vi.hoisted(() => ({
  ativo: false,
  visto: false,
  origem: null,
  guia: "livre",
  iniciar: vi.fn(),
  encerrar: vi.fn(),
  revelarGuia: vi.fn(),
  liberarGuia: vi.fn(),
}));

vi.mock("@/components/via", async (original) => ({
  ...(await original<typeof import("@/components/via")>()),
  useVooSimbolo: () => voo,
}));
vi.mock("./tour/TourProvider", () => ({ useTour: () => tour }));

const matchMediaOriginal = window.matchMedia;
function reduzirMovimento(sim: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: sim && q.includes("prefers-reduced-motion"),
    media: q,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

function Estado() {
  const loc = useLocation();
  return <span data-testid="state">{JSON.stringify(loc.state)}</span>;
}

function montar(state: unknown) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/dashboard", state }]}>
      <Routes>
        <Route
          path="/dashboard"
          element={
            <Chegada>
              <div data-testid="casca">casca</div>
              <Estado />
            </Chegada>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  voo.ativo = true;
});

afterEach(() => {
  window.matchMedia = matchMediaOriginal;
});

describe("Chegada", () => {
  it("com movimento reduzido, a casca aparece aberta, o símbolo é solto e o state é limpo", async () => {
    reduzirMovimento(true);
    montar({ chegada: true });
    expect(screen.getByTestId("chegada")).toHaveAttribute("data-revelacao", "ok");
    expect(voo.soltar).toHaveBeenCalled();
    expect(voo.voar).not.toHaveBeenCalled();
    expect(tour.iniciar).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("null"));
  });

  it("sem state.chegada, aparece aberta", () => {
    reduzirMovimento(false);
    voo.ativo = false;
    montar(null);
    expect(screen.getByTestId("chegada")).toHaveAttribute("data-revelacao", "ok");
    expect(tour.iniciar).not.toHaveBeenCalled();
  });

  it("a volta da conexão (sem state.chegada, com o símbolo no canto): a casca o solta na hora, e o rosto do canto entra sem vão", () => {
    reduzirMovimento(false);
    montar(null);
    expect(screen.getByTestId("chegada")).toHaveAttribute("data-revelacao", "ok");
    // Seco, sem desvanecer: o botão do canto espera o símbolo sair, e um esmaecer deixaria o canto vazio.
    expect(voo.soltar).toHaveBeenCalledTimes(1);
    expect(voo.soltar).toHaveBeenCalledWith();
    expect(tour.iniciar).not.toHaveBeenCalled();
  });

  it("com o símbolo em voo, monta fechada e começa o tour pela chegada", async () => {
    reduzirMovimento(false);
    montar({ chegada: true });
    expect(screen.getByTestId("chegada")).toHaveAttribute("data-revelacao", "0");
    expect(tour.iniciar).toHaveBeenCalledWith({ chegada: true });
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("null"));
  });

  it("fechada é inert; quando o símbolo pousa no guia, sai e o guia aparece no mesmo passo, e a moldura abre", async () => {
    reduzirMovimento(false);
    // o guia do tour na casa, no canto de baixo à direita (o TourDaPlataforma, fora deste teste)
    const guia = document.createElement("button");
    guia.id = "tour-guia";
    guia.getBoundingClientRect = () => ({ left: 956, top: 700, right: 1008, bottom: 752, width: 52, height: 52, x: 956, y: 700, toJSON() {} }) as DOMRect;
    document.body.appendChild(guia);
    let pousar: () => void = () => {};
    voo.voar.mockImplementation(() => new Promise<void>((r) => (pousar = r)));
    try {
      montar({ chegada: true });
      const moldura = screen.getByTestId("chegada");
      expect(moldura).toHaveAttribute("data-revelacao", "0");
      expect(moldura).toHaveAttribute("inert");
      await waitFor(() => expect(voo.voar).toHaveBeenCalledWith({ x: 982, y: 726, tamanho: 52 }, expect.objectContaining({ estado: "acordada" })));
      // em voo: o guia continua escondido e o símbolo, na tela
      expect(tour.revelarGuia).not.toHaveBeenCalled();
      expect(voo.soltar).not.toHaveBeenCalled();
      await act(async () => pousar());
      // pousou: as duas trocas no mesmo passo (um render só), e a plataforma abre
      expect(voo.soltar).toHaveBeenCalledTimes(1);
      expect(tour.revelarGuia).toHaveBeenCalledTimes(1);
      expect(moldura).toHaveAttribute("data-revelacao", "abre");
      expect(moldura).not.toHaveAttribute("inert");
    } finally {
      guia.remove();
      voo.voar.mockImplementation(() => Promise.resolve());
    }
  });

  it("no pouso, o símbolo e o rosto do guia cruzam como no onboarding: ele desvanece e o rosto entra em 240 ms", async () => {
    reduzirMovimento(false);
    const guia = document.createElement("button");
    guia.id = "tour-guia";
    guia.getBoundingClientRect = () => ({ left: 956, top: 700, right: 1008, bottom: 752, width: 52, height: 52, x: 956, y: 700, toJSON() {} }) as DOMRect;
    document.body.appendChild(guia);
    try {
      montar({ chegada: true });
      await waitFor(() => expect(tour.revelarGuia).toHaveBeenCalledTimes(1));
      // O símbolo sai desvanecendo, não seco, no mesmo passo em que o guia aparece.
      expect(voo.soltar).toHaveBeenCalledTimes(1);
      expect(voo.soltar).toHaveBeenCalledWith({ desvanecer: true });
    } finally {
      guia.remove();
    }
    // O rosto entra pela opacidade do guia, em 240 ms. Escondido, ele some na hora e fica
    // fora do Tab e do leitor de tela (visibility).
    expect(bloco(cssDoTour, ".guia")).toMatch(/opacity 240ms var\(--via-ease-out\)/);
    const oculto = bloco(cssDoTour, ".oculto");
    expect(oculto).toMatch(/visibility: hidden;/);
    expect(oculto).toMatch(/opacity: 0;/);
    expect(oculto).toMatch(/transition: none;/);
    // Com movimento reduzido, sem animação: o guia não tem transição (e a chegada nem voa).
    const reduzido = cssDoTour.slice(cssDoTour.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduzido).toMatch(/\.guia,[^{]*\{\s*transition: none;/);
  });

  it("com movimento reduzido, o símbolo que sobrou sai seco (sem desvanecer)", () => {
    reduzirMovimento(true);
    montar({ chegada: true });
    expect(voo.soltar).toHaveBeenCalledTimes(1);
    expect(voo.soltar).toHaveBeenCalledWith();
  });
});
