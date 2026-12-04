// A ChaveDaIA com o hook de verdade (useGuardarChaveDaIA): só o supabase é falso.
// O texto de cada falha vem do hook; aqui se confere que ele chega à vista.
import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MSG_CHAVE_SEM_REDE } from "@/lib/chaveDaIA";
import { ChaveDaIA } from "./ChaveDaIA";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke }, from: () => ({}) } }));

const CHAVE = "sk-ant-teste-segredo-0123";

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;
  return render(<ChaveDaIA onContinuar={vi.fn()} />, { wrapper: envolver });
}

const campo = () => screen.getByTestId("setup-chave-campo") as HTMLInputElement;

async function enviarEFalhar() {
  fireEvent.change(campo(), { target: { value: CHAVE } });
  fireEvent.submit(campo().closest("form")!);
  return screen.findByTestId("setup-chave-erro");
}

beforeEach(() => invoke.mockReset());

describe("ChaveDaIA: as falhas do hook chegam à vista", () => {
  it("sem rede: o texto da conexão; o campo é limpo e recebe o foco", async () => {
    invoke.mockResolvedValue({ data: null, error: new FunctionsFetchError(new TypeError("Failed to fetch")) });
    montar();
    const erro = await enviarEFalhar();
    expect(within(erro).getByRole("alert")).toHaveTextContent(MSG_CHAVE_SEM_REDE);
    expect(campo().value).toBe("");
    await waitFor(() => expect(document.activeElement).toBe(campo()));
  });

  it("503 `anthropic_indisponivel`: o texto do servidor; o campo é limpo e recebe o foco", async () => {
    const fora = "Não deu para conferir a chave com a Anthropic agora. Tente de novo em alguns instantes. A chave não foi guardada.";
    invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response(JSON.stringify({ error: fora, motivo: "anthropic_indisponivel" }), { status: 503 })),
    });
    montar();
    const erro = await enviarEFalhar();
    expect(within(erro).getByRole("alert")).toHaveTextContent(fora);
    expect(campo().value).toBe("");
    await waitFor(() => expect(document.activeElement).toBe(campo()));
  });
});
