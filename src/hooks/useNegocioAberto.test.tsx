import { act, render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { useNegocioAberto } from "./useNegocioAberto";

type Hook = ReturnType<typeof useNegocioAberto>;

// Monta o hook dentro de um roteador em memória e devolve o roteador para ler o histórico.
function montar(entradas: string[]) {
  const atual: { hook: Hook | null } = { hook: null };
  function Sonda() {
    atual.hook = useNegocioAberto();
    return null;
  }
  const router = createMemoryRouter(
    [
      { path: "/deals", element: <Sonda /> },
      { path: "/inicio", element: <div /> },
    ],
    { initialEntries: entradas, initialIndex: entradas.length - 1 },
  );
  render(<RouterProvider router={router} />);
  const hook = () => {
    if (!atual.hook) throw new Error("o hook não montou");
    return atual.hook;
  };
  const url = () => `${router.state.location.pathname}${router.state.location.search}`;
  return { router, hook, url };
}

describe("useNegocioAberto", () => {
  it("lê o id do parâmetro negocio", () => {
    const { hook } = montar(["/deals?negocio=d1"]);
    expect(hook().id).toBe("d1");
  });

  it("sem o parâmetro, não há negócio aberto", () => {
    const { hook } = montar(["/deals?funil=f1"]);
    expect(hook().id).toBeNull();
  });

  it("abrir acrescenta o parâmetro, preserva os outros e grava o state", () => {
    const { router, hook, url } = montar(["/deals?funil=f1&vista=lista"]);
    act(() => hook().abrir("d1"));

    const params = new URLSearchParams(router.state.location.search);
    expect(params.get("negocio")).toBe("d1");
    expect(params.get("funil")).toBe("f1");
    expect(params.get("vista")).toBe("lista");
    expect(router.state.location.pathname).toBe("/deals");
    expect(router.state.historyAction).toBe("PUSH");
    expect(router.state.location.state).toEqual({ negocioNaJanela: true });
    expect(hook().id).toBe("d1");
    expect(url()).toContain("negocio=d1");
  });

  it("abrir o mesmo negócio já aberto não empilha outra entrada", () => {
    const { router, hook, url } = montar(["/inicio", "/deals?funil=f1"]);
    act(() => hook().abrir("d1"));
    const chave = router.state.location.key;
    act(() => hook().abrir("d1"));

    expect(router.state.location.key).toBe(chave);
    // Um "voltar" só fecha a janela.
    act(() => hook().fechar());
    expect(url()).toBe("/deals?funil=f1");
  });

  it("abrir outro negócio com a janela aberta troca o parâmetro com replace e mantém o state", async () => {
    const { router, hook, url } = montar(["/inicio", "/deals?funil=f1"]);
    act(() => hook().abrir("d1"));
    act(() => hook().abrir("d2"));

    expect(router.state.historyAction).toBe("REPLACE");
    expect(router.state.location.state).toEqual({ negocioNaJanela: true });
    expect(hook().id).toBe("d2");
    expect(new URLSearchParams(router.state.location.search).get("funil")).toBe("f1");

    // Não empilhou: fechar volta direto para Negócios sem negócio aberto.
    act(() => hook().fechar());
    expect(url()).toBe("/deals?funil=f1");
    await act(() => router.navigate(-1));
    expect(url()).toBe("/inicio");
  });

  it("fechar depois de abrir volta no histórico, com os parâmetros de antes", () => {
    const { router, hook, url } = montar(["/deals?funil=f1"]);
    act(() => hook().abrir("d1"));
    act(() => hook().fechar());

    expect(router.state.historyAction).toBe("POP");
    expect(url()).toBe("/deals?funil=f1");
    expect(hook().id).toBeNull();
  });

  it("fechar duas vezes antes do popstate (Esc e X juntos) só volta uma entrada", () => {
    const { hook, url } = montar(["/inicio", "/deals?funil=f1"]);
    act(() => hook().abrir("d1"));

    act(() => {
      const mesmo = hook();
      mesmo.fechar();
      mesmo.fechar();
    });

    expect(url()).toBe("/deals?funil=f1");
  });

  it("depois do avançar, a janela reaberta fecha de novo", async () => {
    const { router, hook, url } = montar(["/inicio", "/deals?funil=f1"]);
    act(() => hook().abrir("d1"));
    act(() => hook().fechar());
    await act(() => router.navigate(1));
    expect(hook().id).toBe("d1");

    act(() => hook().fechar());

    expect(url()).toBe("/deals?funil=f1");
  });

  it("fechar um link aberto direto tira o parâmetro com replace", async () => {
    const { router, hook, url } = montar(["/inicio", "/deals?funil=f1&negocio=d1"]);
    act(() => hook().fechar());

    expect(router.state.historyAction).toBe("REPLACE");
    expect(url()).toBe("/deals?funil=f1");
    expect(hook().id).toBeNull();

    // Replace, não push: o "voltar" sai de Negócios em vez de reabrir a janela.
    await act(() => router.navigate(-1));
    expect(url()).toBe("/inicio");
  });
});
