import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ProvedoresIACard } from "./ProvedoresIACard";

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
const m = vi.hoisted(() => ({ success: vi.fn(), invoke: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: m.success, warning: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ in: () => Promise.resolve({ data: [], error: null }) }) }) }),
    functions: { invoke: m.invoke },
  },
}));

// Os textos do cartão "IA: provedor e reserva", como a spec os define (seção 3, Configurações › Integrações).
const PROPOSITO = "Qual IA responde seus clientes. Com a sua chave da Anthropic, é o Claude; a IA da plataforma fica de reserva.";
const PARAGRAFO =
  "A IA já funciona sem configurar nada. Com a chave da Anthropic, as respostas saem pelo Claude Haiku 5.5, e o uso é cobrado pela Anthropic, na sua conta. Quando o provedor falha, fica sem crédito ou atinge o limite, a resposta sai pelo próximo da lista, para o atendimento não parar.";
const CONFERIDA = "A chave da Anthropic é conferida na hora de guardar.";
const RODAPE = "O uso da chave própria é cobrado pelo provedor, na sua conta. Para remover uma chave, use a lista de chaves no fim desta página.";

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ProvedoresIACard abrirPorPadrao />
    </QueryClientProvider>,
  );
}

/** O texto como a pessoa lê: espaços e quebras do JSX viram um espaço só. */
const lido = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();

describe("ProvedoresIACard: os textos do cartão", () => {
  it("o título e o propósito, no cabeçalho do cartão", () => {
    montar();
    const gatilho = screen.getByTestId("integration-ia-toggle");
    expect(within(gatilho).getByText("IA: provedor e reserva")).toBeInTheDocument();
    expect(within(gatilho).getByText(PROPOSITO)).toBeInTheDocument();
  });

  it("o parágrafo cita o modelo das respostas, e a linha da conferência vem antes do rodapé", () => {
    montar();
    const cartao = screen.getByTestId("integration-ia");
    const paragrafos = Array.from(cartao.querySelectorAll("p")).map(lido);
    expect(paragrafos).toContain(PARAGRAFO);
    const conferida = paragrafos.indexOf(CONFERIDA);
    const rodape = paragrafos.indexOf(RODAPE);
    expect(conferida).toBeGreaterThan(-1);
    expect(rodape).toBeGreaterThan(-1);
    expect(conferida).toBeLessThan(rodape);
    expect(conferida).toBeGreaterThan(paragrafos.indexOf(PARAGRAFO));
  });

  it("nenhum texto do cartão tem travessão", () => {
    montar();
    expect(screen.getByTestId("integration-ia").textContent).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("ProvedoresIACard: hover e nomes", () => {
  it("a linha \"IA: provedor e reserva\" tem retorno no hover", () => {
    montar();
    expect(screen.getByTestId("integration-ia-toggle").className).toContain("hover:bg-[var(--via-canvas)]");
  });

  it("guardar a chave avisa \"cofre\", nunca \"Vault\"", async () => {
    m.invoke.mockResolvedValue({ data: { success: true }, error: null });
    montar();
    fireEvent.change(screen.getByTestId("integration-ia-anthropic"), { target: { value: "sk-ant-teste" } });
    fireEvent.click(screen.getByTestId("integration-ia-salvar"));
    await waitFor(() => expect(m.success).toHaveBeenCalledWith("Chave de IA guardada no cofre."));
    expect(screen.getByTestId("integration-ia").textContent).not.toMatch(/vault/i);
  });
});
