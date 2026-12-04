import { act, render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import { useDetalheNoEndereco } from "./useDetalheNoEndereco";

let api: ReturnType<typeof useDetalheNoEndereco> = { aberto: null, abrir: () => {}, fechar: () => {} };
const MARCA = "detalheDaLista:conversa";

function Tela() {
  api = useDetalheNoEndereco("conversa", { limparAoTrocar: ["mensagem"] });
  const { pathname, search } = useLocation();
  return <p data-testid="endereco">{pathname + search}</p>;
}

type Entrada = string | { search: string; state?: unknown };

/** Monta com o histórico dado; o último passo é o atual. "/outra" é uma tela antes das conversas. */
function montar(...passos: Entrada[]) {
  const router = createMemoryRouter(
    [
      { path: "/whatsapp", element: <Tela /> },
      { path: "/outra", element: <p data-testid="endereco">/outra</p> },
    ],
    {
      initialEntries: passos.map((p) =>
        p === "/outra" ? "/outra" : typeof p === "string" ? { pathname: "/whatsapp", search: p } : { pathname: "/whatsapp", ...p },
      ),
      initialIndex: passos.length - 1,
    },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function celularLigado(ligado: boolean) {
  window.matchMedia = ((consulta: string) => ({
    matches: ligado && consulta === CONSULTA_DO_CELULAR,
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

const original = window.matchMedia;
beforeEach(() => celularLigado(false));
afterEach(() => {
  window.matchMedia = original;
});

const endereco = () => screen.getByTestId("endereco").textContent;

describe("useDetalheNoEndereco no computador", () => {
  it("lê o item aberto do endereço (o link do assistente abre direto)", () => {
    montar("?conversa=c1");
    expect(api.aberto).toBe("c1");
  });

  it("abrir troca a entrada do histórico, guarda os outros parâmetros e tira os do item anterior", () => {
    const router = montar("?conversa=c1&mensagem=m9&numero=n2");
    act(() => api.abrir("c2"));
    expect(router.state.historyAction).toBe("REPLACE");
    expect(endereco()).toBe("/whatsapp?conversa=c2&numero=n2");
    expect(api.aberto).toBe("c2");
  });

  it("trocar de item guarda o state do passo (a marca da lista sobrevive a girar o celular)", () => {
    const router = montar({ search: "?conversa=c1", state: { [MARCA]: true, outro: "x" } });
    act(() => api.abrir("c2"));
    expect(router.state.location.state).toEqual({ [MARCA]: true, outro: "x" });
  });

  it("abrir o mesmo item não navega", () => {
    const router = montar("?conversa=c1");
    const antes = router.state.location.key;
    act(() => api.abrir("c1"));
    expect(router.state.location.key).toBe(antes);
  });

  it("fechar sem nada aberto não navega", () => {
    const router = montar("?numero=n2");
    const antes = router.state.location.key;
    act(() => api.fechar());
    expect(router.state.location.key).toBe(antes);
    expect(endereco()).toBe("/whatsapp?numero=n2");
  });
});

describe("useDetalheNoEndereco no celular", () => {
  beforeEach(() => celularLigado(true));

  it("abrir a partir da lista cria um passo, e o fechar volta pelo histórico, com os parâmetros da lista", () => {
    const router = montar("?numero=n2");
    act(() => api.abrir("c1"));
    expect(router.state.historyAction).toBe("PUSH");
    expect(router.state.location.state).toEqual({ [MARCA]: true });
    act(() => api.fechar());
    expect(router.state.historyAction).toBe("POP");
    expect(endereco()).toBe("/whatsapp?numero=n2");
    expect(api.aberto).toBeNull();
  });

  it("dois toques rápidos no Voltar voltam um passo só (não saem da tela)", () => {
    montar("/outra", "?numero=n2");
    act(() => api.abrir("c1"));
    act(() => {
      api.fechar();
      api.fechar();
    });
    expect(endereco()).toBe("/whatsapp?numero=n2");
  });

  it("trocar de item com um já aberto pela lista não cria passo: o Voltar leva à lista", () => {
    const router = montar("?numero=n2");
    act(() => api.abrir("c1"));
    act(() => api.abrir("c2"));
    expect(router.state.historyAction).toBe("REPLACE");
    expect(router.state.location.state).toEqual({ [MARCA]: true });
    act(() => api.fechar());
    expect(endereco()).toBe("/whatsapp?numero=n2");
  });

  it("aberto por link direto, o fechar só tira o item (não sai da tela pelo histórico)", () => {
    const router = montar("/outra", "?conversa=c1&mensagem=m9");
    act(() => api.fechar());
    expect(router.state.historyAction).toBe("REPLACE");
    expect(endereco()).toBe("/whatsapp");
    expect(api.aberto).toBeNull();
  });

  it("aberto por link direto, trocar de item também não cria passo", () => {
    const router = montar("/outra", "?conversa=c1");
    act(() => api.abrir("c2"));
    expect(router.state.historyAction).toBe("REPLACE");
    act(() => api.fechar());
    expect(endereco()).toBe("/whatsapp");
  });
});
