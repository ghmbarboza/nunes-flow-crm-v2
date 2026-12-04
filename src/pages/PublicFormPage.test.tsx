import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PublicFormPage from "./PublicFormPage";

const banco = vi.hoisted(() => ({
  invoke: vi.fn(),
  redirect: "javascript:alert(document.domain)" as string | null,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: banco.invoke } },
}));

function respostaPadrao(_nome: string, { body }: { body: { action: string } }) {
  if (body.action === "get") {
    return Promise.resolve({
      data: {
        name: "Contato",
        fields: [{ key: "name", label: "Nome", type: "text", required: false }],
        success_message: null,
        redirect_url: banco.redirect,
        consent_text: null,
        theme: {},
      },
      error: null,
    });
  }
  return Promise.resolve({ data: { ok: true }, error: null });
}

function abrir(caminho = "/f/contato") {
  render(
    <MemoryRouter initialEntries={[caminho]}>
      <Routes>
        <Route path="/f/:slug" element={<PublicFormPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function corpoDoEnvio() {
  const chamada = banco.invoke.mock.calls.find(([, op]) => op.body.action === "submit");
  return chamada?.[1].body as Record<string, unknown>;
}

const locationOriginal = window.location;
let destino: { href: string };

beforeEach(() => {
  banco.invoke.mockReset();
  banco.invoke.mockImplementation(respostaPadrao);
  banco.redirect = "javascript:alert(document.domain)";
  // Troca o location por um objeto simples: dá para ver se a página tentou navegar.
  destino = { href: "http://localhost/f/contato" };
  Object.defineProperty(window, "location", { configurable: true, value: destino });
});

afterEach(() => {
  Object.defineProperty(window, "location", { configurable: true, value: locationOriginal });
});

describe("PublicFormPage: campo isca", () => {
  it("fica fora da tela, sem tab nem autocomplete, e vai vazio no envio", async () => {
    abrir();
    const isca = await screen.findByTestId("campo-armadilha");
    expect(isca).toHaveAttribute("tabindex", "-1");
    expect(isca).toHaveAttribute("autocomplete", "off");
    expect(isca.parentElement).toHaveAttribute("aria-hidden", "true");
    expect(isca.parentElement!.style.position).toBe("absolute");
    // Rótulo que preenchedor automático não reconhece (nada de "Site").
    expect(document.querySelector('label[for="f-armadilha"]')?.textContent).toBe("Não preencha este campo");
    expect(isca).toHaveAttribute("name", "armadilha");

    fireEvent.click(screen.getByTestId("form-submit"));
    await screen.findByTestId("form-done");
    expect(corpoDoEnvio().armadilha).toBe("");
  });

  it("manda o que o robô preencheu na isca", async () => {
    abrir();
    fireEvent.change(await screen.findByTestId("campo-armadilha"), { target: { value: "https://spam.example" } });
    fireEvent.click(screen.getByTestId("form-submit"));
    await screen.findByTestId("form-done");
    expect(corpoDoEnvio().armadilha).toBe("https://spam.example");
  });
});

describe("PublicFormPage: redirecionamento depois do envio", () => {
  it("ignora javascript: na página direta", async () => {
    abrir();
    fireEvent.click(await screen.findByTestId("form-submit"));
    await screen.findByTestId("form-done");
    expect(destino.href).toBe("http://localhost/f/contato");
  });

  it("segue um endereço https", async () => {
    banco.redirect = "https://site.example/obrigado";
    abrir();
    fireEvent.click(await screen.findByTestId("form-submit"));
    await waitFor(() => expect(destino.href).toBe("https://site.example/obrigado"));
  });

  it("no embed, não manda javascript: ao site que embutiu", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const postar = vi.spyOn(window.parent, "postMessage");
    abrir("/f/contato?embed=1");
    fireEvent.click(await screen.findByTestId("form-submit"));
    await screen.findByTestId("form-done");
    const redirects = postar.mock.calls.map(([msg]) => (msg as { redirect: unknown }).redirect);
    expect(redirects.every((r) => r === null)).toBe(true);
    expect(destino.href).toBe("http://localhost/f/contato");
    postar.mockRestore();
    vi.unstubAllGlobals();
  });
});
