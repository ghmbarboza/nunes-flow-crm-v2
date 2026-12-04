import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StatusDaConta } from "./StatusDaConta";

const m = vi.hoisted(() => ({ chaves: {} as Record<string, boolean>, servicos: [] as string[][] }));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/hooks/useSetupChecklist", () => ({
  useSetupChecklist: () => ({ canal: { ok: true }, ia: { ok: true }, pipeline: { ok: true } }),
}));
vi.mock("@/hooks/useEmailConnection", () => ({ useEmailConnection: () => ({ data: null }) }));
vi.mock("@/hooks/useAgenda", () => ({ useCalendarStatus: () => ({ data: null }) }));
vi.mock("@/components/settings/CredenciaisServico", () => ({
  useCredenciaisCadastradas: (servicos: string[]) => {
    m.servicos.push(servicos);
    return { data: m.chaves };
  },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => Promise.resolve({ count: 0 }) }) }) },
}));

async function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><StatusDaConta /></MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.findByTestId("status-chave-ia");
}

beforeEach(() => { m.chaves = {}; m.servicos = []; });

describe("StatusDaConta: Chave de IA", () => {
  it("com a chave da Anthropic", async () => {
    m.chaves = { anthropic: true };
    const item = await abrir();
    expect(item.textContent).toContain("Chave de IA");
    expect(item.textContent).toContain("Respostas pela sua chave da Anthropic");
    expect(item.getAttribute("href")).toBe("/settings/integrations?integration=ia");
  });

  it("com chave própria de outro provedor", async () => {
    m.chaves = { gemini: true };
    expect((await abrir()).textContent).toContain("Respostas pela sua chave própria");
  });

  it("sem chave", async () => {
    const item = await abrir();
    expect(item.textContent).toContain("Sem chave: a IA da plataforma responde");
  });

  it("vem logo depois de IA ativa e a consulta inclui os três provedores", async () => {
    await abrir();
    const ids = screen.getAllByRole("link").map((a) => a.getAttribute("data-testid"));
    expect(ids.indexOf("status-chave-ia")).toBe(ids.indexOf("status-ia") + 1);
    expect(m.servicos[0]).toEqual(expect.arrayContaining(["anthropic", "openai", "gemini"]));
  });
});
