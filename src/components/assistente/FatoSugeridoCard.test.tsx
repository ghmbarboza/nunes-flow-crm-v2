import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { FatoSugerido } from "@/lib/assistente/propostas";
import { FatoSugeridoCard } from "./FatoSugeridoCard";

const FATO: FatoSugerido = {
  titulo: "Desconto à vista",
  texto: "Pagamento à vista no Pix tem **5%** de desconto. Veja [aqui](https://exemplo.com).",
  pergunta: "Tem desconto no Pix?",
  aviso: "Confira: 5% não veio das suas mensagens.",
};

/** Mostra onde a navegação parou e o state que chegou. */
function Destino() {
  const l = useLocation();
  return (
    <div>
      <span data-testid="onde">{l.pathname + l.search}</span>
      <span data-testid="state">{JSON.stringify(l.state)}</span>
    </div>
  );
}

function montar(fato: FatoSugerido = FATO, onNavegar = vi.fn()) {
  render(
    <MemoryRouter initialEntries={["/whatsapp"]}>
      <Routes>
        <Route path="/whatsapp" element={<FatoSugeridoCard fato={fato} onNavegar={onNavegar} />} />
        <Route path="/settings/ia" element={<Destino />} />
      </Routes>
    </MemoryRouter>,
  );
  return { onNavegar };
}

describe("FatoSugeridoCard", () => {
  it("mostra o rótulo, o título, o texto, a pergunta, o aviso e a nota", () => {
    montar();
    const card = screen.getByTestId("fato-sugerido");
    expect(within(card).getByText("Fato para a base de conhecimento")).toBeInTheDocument();
    expect(within(card).getByRole("heading", { name: "Desconto à vista" })).toBeInTheDocument();
    expect(within(card).getByText("Responde: Tem desconto no Pix?")).toBeInTheDocument();
    expect(within(screen.getByTestId("fato-aviso")).getByText("Confira: 5% não veio das suas mensagens.")).toBeInTheDocument();
    expect(within(card).getByText("Nada é salvo até você clicar em Salvar fato.")).toBeInTheDocument();
  });

  it("o texto vai como texto puro: sem markdown e sem link", () => {
    montar();
    const card = screen.getByTestId("fato-sugerido");
    expect(within(card).getByText(FATO.texto)).toBeInTheDocument();
    expect(within(card).queryByRole("link")).toBeNull();
    expect(card.querySelector("strong")).toBeNull();
  });

  it("sem pergunta e sem aviso, não mostra os dois", () => {
    montar({ ...FATO, pergunta: null, aviso: null });
    expect(screen.queryByText(/^Responde:/)).toBeNull();
    expect(screen.queryByTestId("fato-aviso")).toBeNull();
    expect(screen.getByText(FATO.texto)).toBeInTheDocument();
  });

  it("Abrir em Fatos navega para Conhecimento com o fato no state (nunca na URL) e chama onNavegar", () => {
    const { onNavegar } = montar();
    fireEvent.click(screen.getByTestId("fato-abrir"));
    expect(screen.getByTestId("onde")).toHaveTextContent("/settings/ia?aba=knowledge");
    expect(screen.getByTestId("onde").textContent).not.toMatch(/fato|titulo|desconto/i);
    expect(JSON.parse(screen.getByTestId("state").textContent ?? "null")).toEqual({ fatoSugerido: FATO });
    expect(onNavegar).toHaveBeenCalledTimes(1);
  });
});

describe("FatoSugeridoCard: o CSS", () => {
  const css = readFileSync(resolve(__dirname, "FatoSugeridoCard.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const regra = (seletor: string) => {
    const i = css.indexOf(`${seletor} {`);
    return i < 0 ? "" : css.slice(i, css.indexOf("}", i));
  };

  it("o card quebra o link longo do aviso e da nota em vez de vazar em 390 px", () => {
    expect(regra(".card")).toMatch(/overflow-wrap:\s*anywhere;/);
  });
});
