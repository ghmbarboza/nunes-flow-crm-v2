import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ESTADO_INICIAL, estadoDaBusca, ferramentaIdDaBusca, LIMITE_FERRAMENTA, LIMITE_OBJETIVO, guardarRascunho, lerRascunho, limparRascunho,
} from "@/components/integracoes/studio/estado";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAdmin: true, profile: { org_id: "org-1" } }) }));
const { mutacao, ligar, salvar } = vi.hoisted(() => ({
  mutacao: () => ({ mutateAsync: () => Promise.resolve(), isPending: false }),
  ligar: vi.fn(() => Promise.resolve()),
  salvar: vi.fn(() => Promise.resolve({ id: "ep-1" })),
}));
vi.mock("@/lib/ferramentaExterna", async (original) => ({
  ...(await original<typeof import("@/lib/ferramentaExterna")>()),
  ligarFerramentaAoDestino: ligar,
}));
vi.mock("@/hooks/useStudioIntegracao", async (original) => ({
  ...(await original<typeof import("@/hooks/useStudioIntegracao")>()),
  useLerDocumentacao: mutacao, useGerarReceita: mutacao, useCorrigirReceita: mutacao, useTestarReceita: mutacao,
}));
vi.mock("@/hooks/useWebhooks", async (original) => ({
  ...(await original<typeof import("@/hooks/useWebhooks")>()),
  useSaveWebhookEndpoint: () => ({ mutateAsync: salvar, isPending: false }),
}));

import StudioIntegracaoPage from "./StudioIntegracaoPage";

function Onde() {
  const { pathname, search } = useLocation();
  return <span data-testid="onde">{pathname + search}</span>;
}

const montar = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <StudioIntegracaoPage />
      <Onde />
    </MemoryRouter>,
  );

afterEach(() => limparRascunho());

describe("Studio preenchido pela busca", () => {
  it("estadoDaBusca: apara, respeita os limites e marca Negócio ganho", () => {
    expect(estadoDaBusca("", null)).toBeNull();
    expect(estadoDaBusca("?outra=1", null)).toBeNull();
    const longo = "x".repeat(LIMITE_OBJETIVO + 50);
    const e = estadoDaBusca(`?ferramenta=${encodeURIComponent("  Bling  ")}&objetivo=${longo}`, null)!;
    expect(e.ferramenta).toBe("Bling");
    expect(e.objetivo).toHaveLength(LIMITE_OBJETIVO);
    expect(e.eventos).toContain("deal.won");
    expect(e.etapa).toBe("ferramenta");
    expect(estadoDaBusca(`?ferramenta=${"y".repeat(LIMITE_FERRAMENTA + 9)}`, null)!.ferramenta).toHaveLength(LIMITE_FERRAMENTA);
    // Rascunho de outra ferramenta não se mistura; o da mesma, que já andou, continua.
    const outro = { ...ESTADO_INICIAL, etapa: "documentacao" as const, ferramenta: "Tiny", objetivo: "pedido no Tiny", eventos: ["contact.updated"] };
    expect(estadoDaBusca("?ferramenta=Bling", outro)).toMatchObject({ ferramenta: "Bling", etapa: "ferramenta", eventos: ["deal.won"] });
    const mesmo = { ...outro, ferramenta: "Bling" };
    expect(estadoDaBusca("?ferramenta=bling", mesmo)).toBe(mesmo);
  });

  it("abre com o nome, o objetivo e Negócio ganho marcado, e limpa a busca do endereço", () => {
    guardarRascunho({ ...ESTADO_INICIAL, ferramenta: "Tiny", objetivo: "rascunho antigo" });
    const objetivo = "Quando um negócio for ganho, cadastrar o cliente e mandar o pedido para o Bling.";
    montar(`/integracoes/implementacao?ferramenta=Bling&objetivo=${encodeURIComponent(objetivo)}`);
    expect(screen.getByTestId("studio-ferramenta-nome")).toHaveValue("Bling");
    expect(screen.getByTestId("studio-objetivo")).toHaveValue(objetivo);
    expect(screen.getByTestId("studio-evento-deal.won")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("studio-continuar-ferramenta")).toBeEnabled();
    expect(screen.getByTestId("onde")).toHaveTextContent(/^\/integracoes\/implementacao$/);
  });

  it("sem busca, segue pelo rascunho como antes", () => {
    guardarRascunho({ ...ESTADO_INICIAL, ferramenta: "Tiny", objetivo: "pedido no Tiny" });
    montar("/integracoes/implementacao");
    expect(screen.getByTestId("studio-ferramenta-nome")).toHaveValue("Tiny");
  });
});

describe("Studio e a ferramenta da empresa", () => {
  const ID = "00000000-0000-4000-8000-0000000000a1";
  const RECEITA = { versao: 1, base_url: "https://api.bling.com.br", eventos: { "deal.won": [{ id: "pedido", metodo: "POST", url: "/pedidos" }] } };

  it("ferramenta_id: só uuid entra no estado; o rascunho da mesma ferramenta ganha o id", () => {
    expect(ferramentaIdDaBusca(`?ferramenta_id=${ID}`)).toBe(ID);
    expect(ferramentaIdDaBusca("?ferramenta_id=1;drop")).toBeNull();
    expect(ferramentaIdDaBusca("")).toBeNull();
    expect(estadoDaBusca(`?ferramenta=Bling&ferramenta_id=${ID}`, null)).toMatchObject({ ferramenta: "Bling", ferramentaId: ID });
    expect(estadoDaBusca("?ferramenta=Bling&ferramenta_id=xyz", null)?.ferramentaId).toBeNull();
    const rascunho = { ...ESTADO_INICIAL, etapa: "receita" as const, ferramenta: "Bling", objetivo: "pedido" };
    expect(estadoDaBusca(`?ferramenta=Bling&ferramenta_id=${ID}`, rascunho)).toMatchObject({ etapa: "receita", ferramentaId: ID });
  });

  it("o link do convite chega ao estado (e ao rascunho) e sai do endereço", () => {
    montar(`/integracoes/implementacao?ferramenta=Bling&objetivo=pedido&ferramenta_id=${ID}`);
    expect(screen.getByTestId("onde")).toHaveTextContent(/^\/integracoes\/implementacao$/);
    expect(lerRascunho()?.ferramentaId).toBe(ID);
  });

  it("ativar liga a ferramenta ao destino (com o id do convite)", async () => {
    ligar.mockClear();
    guardarRascunho({ ...ESTADO_INICIAL, etapa: "pronto", ferramenta: "Bling", objetivo: "pedido", receita: RECEITA, endpointId: "ep-1", ferramentaId: ID });
    montar("/integracoes/implementacao");
    fireEvent.click(screen.getByTestId("studio-ativar"));
    await waitFor(() => expect(ligar).toHaveBeenCalledWith("org-1", { id: ID, nome: "Bling", endpointId: "ep-1" }));
    expect(salvar).toHaveBeenCalledWith(expect.objectContaining({ id: "ep-1", is_active: true }));
  });

  it("ativação que falha não liga nada", async () => {
    ligar.mockClear();
    salvar.mockRejectedValueOnce(new Error("sem permissão"));
    guardarRascunho({ ...ESTADO_INICIAL, etapa: "pronto", ferramenta: "Bling", objetivo: "pedido", receita: RECEITA, endpointId: "ep-1", ferramentaId: null });
    montar("/integracoes/implementacao");
    fireEvent.click(screen.getByTestId("studio-ativar"));
    await waitFor(() => expect(salvar).toHaveBeenCalled());
    expect(ligar).not.toHaveBeenCalled();
  });
});
