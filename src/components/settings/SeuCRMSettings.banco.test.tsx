import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PropsPlanejadorDoCRM } from "@/components/modelo/PlanejadorDoCRM";
import type { RascunhoDoModelo } from "@/lib/modeloDoCRM";

/**
 * O que a pessoa lê quando o banco recusa a gravação (achado B2 da revisão):
 * o banco sem a coluna `crm_model` e a regra de acesso que barra (0 linhas).
 * Os hooks do modelo são os de verdade; só o cliente do Supabase é falso.
 */
const { banco, planejador } = vi.hoisted(() => ({
  banco: {
    respostaDoUpdate: null as unknown,
    pedidos: [] as string[],
    /** Liga o `useOrganization` de verdade, que lê a organização por este cliente falso. */
    orgDeVerdade: false,
    /** O que a leitura da organização devolve com `orgDeVerdade`. */
    leituraDaOrg: null as unknown,
    leiturasDaOrg: 0,
  },
  planejador: { props: null as PropsPlanejadorDoCRM | null },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "user-1" } }) }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
// O banco velho: a linha da organização vem sem `crm_model`.
vi.mock("@/hooks/useSetup", async (original) => {
  const real = await original<typeof import("@/hooks/useSetup")>();
  const lida = { data: { id: "org-1", name: "Oficina", business_sector: "servicos" }, isLoading: false };
  return {
    ...real,
    useOrganization: () => (banco.orgDeVerdade ? real.useOrganization() : { ...lida, refetch: () => Promise.resolve(lida) }),
  };
});
vi.mock("@/integrations/supabase/client", () => {
  const respostas: Record<string, unknown> = {
    deals: { count: 0, error: null },
    pipelines: { data: { id: "p1" }, error: null },
    pipeline_stages: { data: [{ name: "Lead" }, { name: "Ganho" }], error: null },
  };
  const from = (tabela: string) => {
    banco.pedidos.push(tabela);
    let atualiza = false;
    const r = () => {
      if (tabela !== "organizations") return Promise.resolve(respostas[tabela]);
      if (atualiza) return Promise.resolve(banco.respostaDoUpdate);
      banco.leiturasDaOrg++;
      return Promise.resolve(banco.leituraDaOrg);
    };
    const elo: Record<string, unknown> = {};
    for (const m of ["select", "update", "eq", "order", "limit"])
      elo[m] = () => {
        if (m === "update") atualiza = true;
        return elo;
      };
    elo.maybeSingle = r;
    elo.then = (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) => r().then(ok, falha);
    return elo;
  };
  return { supabase: { from } };
});
vi.mock("@/components/modelo/PlanejadorDoCRM", () => ({
  PlanejadorDoCRM: (p: PropsPlanejadorDoCRM) => {
    planejador.props = p;
    return <h3>planejador</h3>;
  },
}));

import SeuCRMSettings from "./SeuCRMSettings";

const RASCUNHO: RascunhoDoModelo = { objetivos: ["vender"], principal: "vender", texto_livre: "", areas: ["negocios"], abre_em: "negocios" };

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const W = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return render(<SeuCRMSettings />, { wrapper: W });
}

beforeEach(() => {
  planejador.props = null;
  banco.pedidos = [];
  banco.orgDeVerdade = false;
  banco.leituraDaOrg = null;
  banco.leiturasDaOrg = 0;
});

describe("SeuCRMSettings: o que a pessoa lê quando o banco recusa", () => {
  it.each([
    [
      "a coluna ainda não existe (PGRST204)",
      { data: null, error: { code: "PGRST204", message: "Could not find the 'crm_model' column of 'organizations' in the schema cache" } },
      "Não consegui guardar o seu CRM agora. Tente de novo em alguns minutos.",
    ],
    ["a regra de acesso barra (0 linhas)", { data: [], error: null }, "Só quem administra a conta altera o CRM."],
  ])("%s", async (_caso, resposta, texto) => {
    banco.respostaDoUpdate = resposta;
    montar();
    // Sem modelo (a coluna não veio): o convite de sempre, sem quebrar.
    fireEvent.click(screen.getByTestId("seu-crm-planejar"));
    await waitFor(() => expect(planejador.props).not.toBeNull());
    act(() => planejador.props!.onAprovar({ rascunho: RASCUNHO, etapas: null }));
    await waitFor(() => expect(planejador.props!.erro).toBe(texto));
    expect(banco.pedidos).toContain("organizations");
  });
});

describe("SeuCRMSettings: a organização que não foi lida (a leitura de verdade)", () => {
  const SEM_REDE = { data: null, error: { message: "TypeError: Failed to fetch", code: "" } };
  const esperar = (ms: number) => act(() => new Promise((ok) => setTimeout(ok, ms)));

  it("em erro e sem dado: não oferece Planejar, Tentar de novo relê uma vez, e nada relê sozinho (sem laço)", async () => {
    banco.orgDeVerdade = true;
    banco.leituraDaOrg = SEM_REDE;
    montar();
    const tentar = await screen.findByTestId("seu-crm-tentar-de-novo");
    expect(screen.getByTestId("seu-crm-erro-ao-abrir")).toBeInTheDocument();
    expect(screen.queryByTestId("seu-crm-planejar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("seu-crm-resumo")).not.toBeInTheDocument();

    // Parada: o número de leituras não cresce sozinho.
    const leituras = banco.leiturasDaOrg;
    await esperar(600);
    expect(banco.leiturasDaOrg).toBe(leituras);

    // Tentar de novo: uma leitura, o botão fica (e falha de novo, com o foco nele).
    tentar.focus();
    fireEvent.click(tentar);
    expect(screen.getByTestId("seu-crm-tentar-de-novo")).toBe(tentar);
    await waitFor(() => expect(tentar).not.toHaveAttribute("aria-busy"));
    expect(banco.leiturasDaOrg).toBe(leituras + 1);
    expect(screen.getByTestId("seu-crm-tentar-de-novo")).toBe(tentar);
    expect(document.activeElement).toBe(tentar);
    await esperar(600);
    expect(banco.leiturasDaOrg).toBe(leituras + 1);
    expect(planejador.props).toBeNull();

    // A rede volta: o resumo entra, com o foco no primeiro botão dele.
    banco.leituraDaOrg = {
      data: {
        id: "org-1",
        name: "Oficina",
        crm_model: { versao: 1, objetivos: ["vender"], principal: "vender", texto_livre: "", areas: ["negocios"], abre_em: "negocios", aprovado_em: "2026-11-01T00:00:00.000Z", aprovado_por: null },
      },
      error: null,
    };
    fireEvent.click(tentar);
    await screen.findByTestId("seu-crm-resumo");
    expect(banco.leiturasDaOrg).toBe(leituras + 2);
    expect(document.activeElement).toBe(screen.getByTestId("seu-crm-ajustar"));
    await esperar(600);
    expect(banco.leiturasDaOrg).toBe(leituras + 2);
  });
});
