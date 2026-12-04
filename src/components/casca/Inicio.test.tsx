import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fecharModelo, montarModelo, type ModeloDoCRM } from "@/lib/modeloDoCRM";

/** A rota "/" leva à tela inicial do modelo (sem modelo, ao Dashboard), com o `state`. */

const leitura = vi.hoisted(() => ({ modelo: null as ModeloDoCRM | null, carregando: false }));
vi.mock("@/hooks/useModeloDoCRM", () => ({ useModeloDoCRM: () => leitura }));

import { Inicio } from "./Inicio";

function modeloDe(principal: "vender" | "produtos" | "atender" | "numeros"): ModeloDoCRM {
  const menu = montarModelo([principal], principal);
  return fecharModelo({ objetivos: [principal], principal, texto_livre: "", ...menu }, null);
}

function Destino() {
  const { pathname, state } = useLocation();
  return (
    <div data-testid="destino" data-state={JSON.stringify(state ?? null)}>
      {pathname}
    </div>
  );
}

function arvore(state?: unknown) {
  return (
    <MemoryRouter initialEntries={[{ pathname: "/", state }]}>
      <Routes>
        <Route path="/" element={<Inicio />} />
        <Route path="*" element={<Destino />} />
      </Routes>
    </MemoryRouter>
  );
}

function montar(state?: unknown) {
  return render(arvore(state));
}

beforeEach(() => {
  leitura.modelo = null;
  leitura.carregando = false;
});

describe("Inicio (a rota /)", () => {
  it("sem modelo, vai ao Dashboard", () => {
    montar();
    expect(screen.getByTestId("destino")).toHaveTextContent("/dashboard");
  });

  it("com o modelo de vender, vai a Negócios", () => {
    leitura.modelo = modeloDe("vender");
    montar();
    expect(screen.getByTestId("destino")).toHaveTextContent("/deals");
  });

  it("com o modelo de produtos, vai a Produtos", () => {
    leitura.modelo = modeloDe("produtos");
    montar();
    expect(screen.getByTestId("destino")).toHaveTextContent("/products");
  });

  it("o state de quem mandou para cá chega ao destino", () => {
    leitura.modelo = modeloDe("vender");
    montar({ chegada: true });
    const destino = screen.getByTestId("destino");
    expect(destino).toHaveTextContent("/deals");
    expect(JSON.parse(destino.dataset.state!)).toEqual({ chegada: true });
  });

  it("enquanto a organização carrega, não navega e mostra o fundo neutro", () => {
    leitura.carregando = true;
    const { container } = montar();
    expect(screen.queryByTestId("destino")).not.toBeInTheDocument();
    const fundo = container.firstElementChild as HTMLElement;
    expect(fundo).toHaveClass("min-h-screen");
    expect(fundo).toHaveAttribute("aria-hidden");
  });

  it("passou do teto da espera sem modelo: vai ao Dashboard, e o modelo que chega depois não a traz de volta", () => {
    leitura.carregando = true;
    const { rerender } = montar({ chegada: true });
    expect(screen.queryByTestId("destino")).not.toBeInTheDocument();
    // A espera acabou (falha da leitura ou o teto de 4 s) sem a organização.
    leitura.carregando = false;
    rerender(arvore({ chegada: true }));
    const destino = screen.getByTestId("destino");
    expect(destino).toHaveTextContent("/dashboard");
    expect(JSON.parse(destino.dataset.state!)).toEqual({ chegada: true });
    leitura.modelo = modeloDe("vender");
    rerender(arvore({ chegada: true }));
    expect(screen.getByTestId("destino")).toHaveTextContent("/dashboard");
  });
});
