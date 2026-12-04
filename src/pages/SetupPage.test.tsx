import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SetupPage from "./SetupPage";
import type { Fase } from "@/components/setup/fase";

const { estado, fluxo } = vi.hoisted(() => ({
  estado: { isAdmin: true },
  fluxo: {} as {
    onFase?: (f: Fase | null) => void;
    onRecolherBarra?: (sim: boolean) => void;
    onAlcancada?: (f: Fase | null) => void;
    voltar?: () => void;
    irPara?: (f: Fase) => void;
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAdmin: estado.isAdmin }) }));
// A barra lê o andamento da importação desta aba; aqui, nenhuma.
vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({
  useImportacaoEmSegundoPlano: () => ({ estado: { fase: "parada" }, iniciar: () => false, limpar: () => {}, rodandoAqui: new Set() }),
}));
vi.mock("@/components/setup/FluxoSetup", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  type Props = { onFase?: (f: Fase | null) => void; onRecolherBarra?: (sim: boolean) => void; onAlcancada?: (f: Fase | null) => void };
  return {
    // O "Voltar" e os passos da barra chegam ao fluxo pela ref.
    FluxoSetup: forwardRef<{ voltar(): void; irPara(f: Fase): void }, Props>(function FluxoSetup(p, ref) {
      useImperativeHandle(ref, () => ({ voltar: () => fluxo.voltar?.(), irPara: (f: Fase) => fluxo.irPara?.(f) }));
      fluxo.onFase = p.onFase;
      fluxo.onRecolherBarra = p.onRecolherBarra;
      fluxo.onAlcancada = p.onAlcancada;
      return <p>fluxo</p>;
    }),
  };
});

function montar() {
  return render(
    <MemoryRouter initialEntries={["/setup"]}>
      <Routes>
        <Route path="/setup" element={<SetupPage />} />
        <Route path="/" element={<p>inicio</p>} />
        <Route path="/dashboard" element={<p>painel</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  estado.isAdmin = true;
  fluxo.onFase = undefined;
  fluxo.onRecolherBarra = undefined;
  fluxo.voltar = vi.fn();
  fluxo.irPara = vi.fn();
});

describe("SetupPage", () => {
  it("tela inteira com a barra de etapas e o fluxo; entrar rearma o guard; “Continuar depois” libera o app nesta aba e leva ao Dashboard", () => {
    window.sessionStorage.setItem("via:setup-dispensado", "1");
    montar();
    const pagina = screen.getByTestId("setup-page");
    expect(pagina).toHaveAttribute("data-identidade", "via");
    expect(screen.getByTestId("setup-marca")).toBeInTheDocument();
    expect(screen.getByText("fluxo")).toBeInTheDocument();
    // Sem X e sem a casca do app.
    expect(screen.queryByRole("button", { name: /close|fechar/i })).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem("via:setup-dispensado")).toBeNull();

    fireEvent.click(screen.getByTestId("setup-depois"));
    expect(window.sessionStorage.getItem("via:setup-dispensado")).toBe("1");
    // O Dashboard, onde fica o aviso do que falta; não a tela inicial do modelo.
    expect(screen.getByText("painel")).toBeInTheDocument();
    expect(screen.queryByText("inicio")).toBeNull();
  });

  it("a barra mostra os sete passos e acompanha a fase; o preparo é o passo Plataforma", () => {
    montar();
    const barra = screen.getByTestId("setup-barra");
    expect(barra).toHaveAttribute("id", "setup-barra");
    const passos = within(barra).getAllByRole("listitem");
    expect(passos).toHaveLength(7);
    expect(passos.map((p) => p.textContent)).toEqual([
      expect.stringContaining("Assistente"),
      expect.stringContaining("Seu negócio"),
      expect.stringContaining("Seu CRM"),
      expect.stringContaining("Seus dados"),
      expect.stringContaining("Atendente"),
      expect.stringContaining("Canal"),
      expect.stringContaining("Plataforma"),
    ]);

    act(() => fluxo.onFase?.("despertar"));
    expect(passos[0]).toHaveAttribute("aria-current", "step");
    expect(screen.getByTestId("setup-barra-contador")).toHaveTextContent("Passo 1 de 7");

    act(() => fluxo.onFase?.("modelo"));
    expect(passos[2]).toHaveAttribute("aria-current", "step");
    expect(passos[0]).toHaveTextContent("Passo 1 de 7, Assistente (feito)");
    expect(passos[1]).toHaveTextContent("(feito)");
    expect(passos[3]).not.toHaveTextContent("(feito)");
    expect(screen.getByTestId("setup-barra-contador")).toHaveTextContent("Passo 3 de 7");

    act(() => fluxo.onFase?.("preparando"));
    expect(passos[6]).toHaveAttribute("aria-current", "step");
    expect(passos[6]).toHaveTextContent("Passo 7 de 7, Plataforma (atual)");
    expect(passos[5]).toHaveTextContent("(feito)");
  });

  it("“Voltar” aparece do passo 2 ao 6 e pede a fase anterior ao fluxo; no passo 1 e no preparo, não", () => {
    montar();
    expect(screen.queryByTestId("setup-voltar")).toBeNull();

    for (const fase of ["despertar", "preparando"] as const) {
      act(() => fluxo.onFase?.(fase));
      expect(screen.queryByTestId("setup-voltar")).toBeNull();
    }
    for (const fase of ["conversa", "modelo", "dados", "atendente", "canal"] as const) {
      act(() => fluxo.onFase?.(fase));
      expect(screen.getByTestId("setup-voltar")).toHaveTextContent("Voltar");
    }

    fireEvent.click(screen.getByTestId("setup-voltar"));
    expect(fluxo.voltar).toHaveBeenCalledTimes(1);
    // Ao lado de "Continuar depois", antes dele.
    const voltar = screen.getByTestId("setup-voltar");
    expect(voltar.compareDocumentPosition(screen.getByTestId("setup-depois")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a fase mais adiante que o fluxo avisa chega à barra: os passos até ela seguem feitos", () => {
    montar();
    act(() => fluxo.onAlcancada?.("canal"));
    act(() => fluxo.onFase?.("dados"));
    const passos = within(screen.getByTestId("setup-barra")).getAllByRole("listitem");
    expect(passos[4]).toHaveTextContent("(feito)");
    expect(passos[3]).toHaveAttribute("aria-current", "step");
  });

  it("o preparo recolhe a barra", () => {
    montar();
    const barra = screen.getByTestId("setup-barra");
    expect(barra).not.toHaveAttribute("data-recolhe");
    act(() => fluxo.onRecolherBarra?.(true));
    expect(barra).toHaveAttribute("data-recolhe");
  });

  it("membro não configura a org: vai para o app", () => {
    estado.isAdmin = false;
    montar();
    expect(screen.getByText("inicio")).toBeInTheDocument();
  });

  /** Os botões da lista de passos (fora o "Voltar" e o "Continuar depois"). Pelo DOM: recolhida, a barra sai da árvore de acessibilidade. */
  const botoesDosPassos = () =>
    Array.from(screen.getByTestId("setup-barra").querySelectorAll<HTMLButtonElement>("nav button"));

  it("os passos feitos e o de onde a pessoa parou pedem a fase ao fluxo", () => {
    montar();
    act(() => fluxo.onAlcancada?.("dados"));
    act(() => fluxo.onFase?.("conversa"));
    expect(botoesDosPassos().map((b) => b.getAttribute("data-passo"))).toEqual(["despertar", "modelo", "dados"]);

    fireEvent.click(screen.getByRole("button", { name: "Passo 3 de 7, Seu CRM (feito)" }));
    expect(fluxo.irPara).toHaveBeenLastCalledWith("modelo");
    fireEvent.click(screen.getByRole("button", { name: "Passo 4 de 7, Seus dados (onde você parou)" }));
    expect(fluxo.irPara).toHaveBeenLastCalledWith("dados");
    expect(fluxo.irPara).toHaveBeenCalledTimes(2);
  });

  it("no preparo, nenhum passo é botão, nem com a barra à vista; recolhida, também não", () => {
    montar();
    act(() => fluxo.onAlcancada?.("preparando"));
    act(() => fluxo.onFase?.("preparando"));
    expect(screen.getByTestId("setup-barra")).not.toHaveAttribute("data-recolhe");
    expect(botoesDosPassos()).toEqual([]);

    // Recolhida (sem o preparo na tela, só para isolar a regra): nada aceita clique.
    act(() => fluxo.onFase?.("canal"));
    expect(botoesDosPassos().length).toBeGreaterThan(0);
    act(() => fluxo.onRecolherBarra?.(true));
    expect(botoesDosPassos()).toEqual([]);
  });

  it("enquanto o progresso carrega (sem fase), nenhum passo é botão", () => {
    montar();
    act(() => fluxo.onAlcancada?.("dados"));
    expect(botoesDosPassos()).toEqual([]);
  });
});
