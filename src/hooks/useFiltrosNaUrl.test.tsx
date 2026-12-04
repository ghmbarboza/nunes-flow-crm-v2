import { act, render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { useFiltrosNaUrl } from "./useFiltrosNaUrl";

type Chave = "vista" | "responsavel";
type Mudar = ReturnType<typeof useFiltrosNaUrl<Chave>>[1];

let mudarFora: Mudar = () => {};
const mudancas: Mudar[] = [];

function Tela({ historico }: { historico?: "push" | "replace" }) {
  // Objeto literal a cada render, de propósito: o `mudar` não pode mudar por isso.
  const [valores, mudar] = useFiltrosNaUrl<Chave>(
    { vista: "kanban", responsavel: "todos" },
    { historico, validos: { vista: ["kanban", "lista"] } },
  );
  const { search, state } = useLocation();
  mudarFora = mudar;
  mudancas.push(mudar);
  return (
    <>
      <p data-testid="valores">{`${valores.vista}|${valores.responsavel}`}</p>
      <p data-testid="endereco">{search}</p>
      <p data-testid="estado">{JSON.stringify(state ?? null)}</p>
    </>
  );
}

function montar(inicio: string, historico?: "push" | "replace", estado?: unknown) {
  const router = createMemoryRouter([{ path: "/deals", element: <Tela historico={historico} /> }], {
    initialEntries: [{ pathname: "/deals", search: inicio, state: estado }],
  });
  render(<RouterProvider router={router} />);
  return router;
}

describe("useFiltrosNaUrl", () => {
  it("lê do endereço, com o padrão quando falta", () => {
    montar("?vista=lista");
    expect(screen.getByTestId("valores")).toHaveTextContent("lista|todos");
  });

  it("valor fora dos válidos (endereço velho ou digitado) vale o padrão", () => {
    montar("?vista=xyz&responsavel=u9");
    expect(screen.getByTestId("valores")).toHaveTextContent("kanban|u9");
  });

  it("muda vários de uma vez, guarda os outros parâmetros e tira o padrão do endereço", () => {
    montar("?negocio=n1&vista=lista");
    act(() => mudarFora({ vista: "kanban", responsavel: "u1" }));
    expect(screen.getByTestId("valores")).toHaveTextContent("kanban|u1");
    expect(screen.getByTestId("endereco")).toHaveTextContent("?negocio=n1&responsavel=u1");
  });

  it("texto vazio tira o parâmetro, e undefined não mexe nele", () => {
    montar("?vista=lista&responsavel=u1");
    act(() => mudarFora({ responsavel: "", vista: undefined }));
    expect(screen.getByTestId("endereco")).toHaveTextContent("?vista=lista");
  });

  it("por padrão troca a entrada do histórico, sem passo no voltar, e guarda o state", () => {
    const router = montar("", undefined, { abriu: true });
    act(() => mudarFora({ vista: "lista" }));
    expect(router.state.historyAction).toBe("REPLACE");
    expect(screen.getByTestId("estado")).toHaveTextContent('{"abriu":true}');
  });

  it("com push cria o passo, e o voltar desfaz", () => {
    const router = montar("", "push");
    act(() => mudarFora({ vista: "lista" }));
    expect(router.state.historyAction).toBe("PUSH");
    act(() => {
      void router.navigate(-1);
    });
    expect(screen.getByTestId("valores")).toHaveTextContent("kanban|todos");
  });

  it("push só desta vez, com um state que diz de onde veio", () => {
    const router = montar("");
    act(() => mudarFora({ vista: "lista" }, { historico: "push", state: { daLista: true } }));
    expect(router.state.historyAction).toBe("PUSH");
    expect(screen.getByTestId("estado")).toHaveTextContent('{"daLista":true}');
  });

  it("não navega quando nada muda, e o mudar é o mesmo entre renders do mesmo endereço", () => {
    const router = montar("?vista=lista");
    const antes = router.state.location.key;
    mudancas.length = 0;
    act(() => mudarFora({ vista: "lista" }));
    expect(router.state.location.key).toBe(antes);
    expect(new Set(mudancas).size).toBeLessThanOrEqual(1);
  });
});
