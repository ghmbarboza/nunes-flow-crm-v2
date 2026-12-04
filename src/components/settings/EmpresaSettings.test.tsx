import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EmpresaSettings from "./EmpresaSettings";
import { classesCampo } from "@/components/via/Campo";
import { MSG_AJUDA_NAO_GUARDOU, MSG_HORARIO_SEM_WHATSAPP, MSG_WHATSAPP_SEM_PAIS } from "@/lib/ajuda";
import { toast } from "sonner";

/**
 * A seção "Contato do suporte" de Configurações › Empresa: o número e o horário
 * do "Falar com o suporte do Flow CRM", gravados em `organizations.ajuda`. Só o cliente do
 * Supabase é falso; o hook e a gravação são os de verdade.
 */
const { auth, banco } = vi.hoisted(() => ({
  // Objetos fixos: a tela relê o profile a cada mudança dele.
  auth: {
    isAdmin: true,
    user: { id: "user-1", email: "almir@exemplo.com" },
    profile: { full_name: "Almir Souza", email: "almir@exemplo.com", phone: null, avatar_url: null, org_id: "org-1" },
    refreshProfile: () => Promise.resolve(),
  },
  banco: {
    ajuda: null as unknown,
    respostaDoUpdate: { data: [{ id: "org-1" }], error: null } as unknown,
    updates: [] as unknown[],
    eqs: [] as unknown[][],
    selects: [] as unknown[],
    leituras: 0,
    uploads: [] as unknown[][],
    erroDoUpload: null as unknown,
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: auth.user, profile: auth.profile, refreshProfile: auth.refreshProfile, isAdmin: auth.isAdmin }),
}));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
const ORG_LIDA = { data: { id: "org-1", name: "Almir Materiais" }, isLoading: false };
// A gravação de "Sobre a empresa": o teste confere o que vai e liga o "gravando".
const organizacao = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));
vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  useOrganization: () => ORG_LIDA,
  useUpdateOrganization: () => organizacao,
}));
// Uma marca por campo, com o contexto que o botão manda para a IA.
vi.mock("@/components/ai/MelhorarComIA", () => ({
  MelhorarComIA: ({ contexto, maxChars }: { contexto: string; maxChars: number }) => (
    <span data-testid="melhorar" data-contexto={contexto} data-max={maxChars} />
  ),
}));
vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    let atualiza = false;
    const elo: Record<string, unknown> = {};
    elo.update = (v: unknown) => {
      atualiza = true;
      banco.updates.push(v);
      return elo;
    };
    elo.eq = (...a: unknown[]) => {
      banco.eqs.push(a);
      return elo;
    };
    elo.select = (c: unknown) => {
      banco.selects.push(c);
      return elo;
    };
    elo.maybeSingle = () => {
      if (tabela === "organizations") banco.leituras++;
      return Promise.resolve(tabela === "organizations" ? { data: { ajuda: banco.ajuda }, error: null } : { data: null, error: null });
    };
    elo.then = (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) =>
      Promise.resolve(atualiza ? banco.respostaDoUpdate : { data: null, error: null }).then(ok, falha);
    return elo;
  };
  const storage = {
    from: (bucket: string) => ({
      upload: (...a: unknown[]) => {
        banco.uploads.push([bucket, ...a]);
        return Promise.resolve({ error: banco.erroDoUpload });
      },
      getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn/${bucket}/${path}` } }),
    }),
  };
  return { supabase: { from, storage, auth: {} } };
});

beforeEach(() => {
  banco.ajuda = null;
  banco.respostaDoUpdate = { data: [{ id: "org-1" }], error: null };
  banco.updates = [];
  banco.eqs = [];
  banco.selects = [];
  banco.leituras = 0;
  banco.uploads = [];
  banco.erroDoUpload = null;
  organizacao.mutateAsync = vi.fn().mockResolvedValue(undefined);
  organizacao.isPending = false;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

afterEach(() => {
  cleanup();
  auth.isAdmin = true;
});

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <EmpresaSettings />
    </QueryClientProvider>,
  );
}

const digitar = (testId: string, valor: string) => fireEvent.change(screen.getByTestId(testId), { target: { value: valor } });

describe("EmpresaSettings: Contato do suporte", () => {
  it("mostra o contato gravado e grava o novo com .select('id')", async () => {
    banco.ajuda = { whatsapp: "5511999998888", horario: "seg a sex" };
    montar();
    await waitFor(() => expect(screen.getByTestId("suporte-whatsapp")).toHaveValue("5511999998888"));
    expect(screen.getByTestId("suporte-horario")).toHaveValue("seg a sex");
    expect(screen.getByText("Contato do suporte")).toBeInTheDocument();
    digitar("suporte-whatsapp", "+55 (21) 98888-7777");
    digitar("suporte-horario", "de segunda a sexta, das 8h às 17h");
    await act(async () => { fireEvent.click(screen.getByTestId("suporte-salvar")); });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Contato do suporte salvo."));
    expect(banco.updates).toEqual([{ ajuda: { whatsapp: "5521988887777", horario: "de segunda a sexta, das 8h às 17h" } }]);
    expect(banco.eqs).toContainEqual(["id", "org-1"]);
    expect(banco.selects).toContain("id");
  });

  it("campo vazio grava null (vale o contato padrão)", async () => {
    banco.ajuda = { whatsapp: "5511999998888", horario: "" };
    montar();
    await waitFor(() => expect(screen.getByTestId("suporte-whatsapp")).toHaveValue("5511999998888"));
    digitar("suporte-whatsapp", "");
    await act(async () => { fireEvent.click(screen.getByTestId("suporte-salvar")); });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Contato apagado. O botão usa o contato padrão do Flow CRM, quando houver."));
    expect(banco.updates).toEqual([{ ajuda: null }]);
  });

  it("B1: a descrição diz que, sem número, vale o contato padrão do Flow CRM quando houver", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    expect(screen.getByTestId("contato-suporte")).toHaveTextContent("Sem número aqui, o botão usa o contato padrão do Flow CRM, quando houver.");
    expect(screen.getByTestId("contato-suporte")).toHaveTextContent("“Falar com o suporte do Flow CRM”");
  });

  it("M2: número sem o código do país é recusado, com a mensagem do código do país", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    digitar("suporte-whatsapp", "(11) 99999-8888");
    await act(async () => { fireEvent.click(screen.getByTestId("suporte-salvar")); });
    expect(screen.getByTestId("suporte-whatsapp-erro")).toHaveTextContent("Inclua o código do país (55 no Brasil) e o DDD.");
    expect(banco.updates).toEqual([]);
  });

  it("B2: só o horário, sem número: não grava nem apaga o contato; pede o WhatsApp", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    digitar("suporte-horario", "de segunda a sexta");
    await act(async () => { fireEvent.click(screen.getByTestId("suporte-salvar")); });
    expect(screen.getByTestId("suporte-whatsapp-erro")).toHaveTextContent(MSG_HORARIO_SEM_WHATSAPP);
    expect(screen.getByTestId("suporte-horario")).toHaveValue("de segunda a sexta");
    expect(banco.updates).toEqual([]);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("depois de salvar, o contato é lido de novo (a conversa aberta depois usa o novo)", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    await waitFor(() => expect(banco.leituras).toBe(1));
    digitar("suporte-whatsapp", "5521988887777");
    banco.ajuda = { whatsapp: "5521988887777", horario: "" };
    await act(async () => { fireEvent.click(screen.getByTestId("suporte-salvar")); });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Contato do suporte salvo."));
    expect(banco.leituras).toBe(2);
  });

  it("número inválido: mensagem ao lado do campo, sem gravar", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    digitar("suporte-whatsapp", "11 9999");
    await act(async () => { fireEvent.click(screen.getByTestId("suporte-salvar")); });
    expect(screen.getByTestId("suporte-whatsapp-erro")).toHaveTextContent(MSG_WHATSAPP_SEM_PAIS);
    expect(screen.getByTestId("suporte-whatsapp")).toHaveAttribute("aria-invalid", "true");
    expect(banco.updates).toEqual([]);
    expect(toast.success).not.toHaveBeenCalled();
    // Corrigir o número tira o aviso.
    digitar("suporte-whatsapp", "5511999998888");
    expect(screen.queryByTestId("suporte-whatsapp-erro")).toBeNull();
  });

  it("0 linhas gravadas é erro, com aviso na tela", async () => {
    banco.respostaDoUpdate = { data: [], error: null };
    montar();
    await screen.findByTestId("suporte-whatsapp");
    digitar("suporte-whatsapp", "5511999998888");
    await act(async () => { fireEvent.click(screen.getByTestId("suporte-salvar")); });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(MSG_AJUDA_NAO_GUARDOU));
    expect(toast.success).not.toHaveBeenCalled();
  });

});

describe("EmpresaSettings: o que a página tem", () => {
  it("Sobre a empresa e o contato do suporte; os dados pessoais ficam em Seu perfil", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    expect(screen.getByTestId("empresa-nome")).toHaveValue("Almir Materiais");
    expect(screen.getByTestId("contato-suporte")).toBeInTheDocument();
    expect(screen.queryByLabelText("Nome completo")).toBeNull();
    expect(screen.queryByTestId("foto-de-perfil-arquivo")).toBeNull();
  });
});

describe("EmpresaSettings: as seções do kit", () => {
  it("duas seções com título de nível 2, sem título de página", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    expect(screen.getByRole("heading", { level: 2, name: "Sobre a empresa" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Contato do suporte" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("os ids de hoje ficam, cada um no seu campo", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    expect(document.getElementById("empresa-nome")).toBe(screen.getByLabelText("Nome da empresa"));
    expect(document.getElementById("empresa-desc")).toBe(screen.getByLabelText("O que sua empresa vende e para quem?"));
    expect(document.getElementById("empresa-publico")).toBe(screen.getByLabelText("Para quem você vende?"));
    expect(document.getElementById("empresa-problema")).toBe(screen.getByLabelText("Qual problema você resolve para seu cliente?"));
    expect(document.getElementById("suporte-whatsapp")).toBe(screen.getByLabelText("WhatsApp do suporte"));
    expect(document.getElementById("suporte-horario")).toBe(screen.getByLabelText("Horário de atendimento (opcional)"));
    // O Select do shadcn continua no setor e no tamanho, com o rótulo ligado.
    expect(screen.getByTestId("empresa-setor")).toHaveAccessibleName("Setor de atuação");
    expect(screen.getByTestId("empresa-tamanho")).toHaveAccessibleName("Tamanho da equipe");
    expect(screen.getByTestId("empresa-setor")).toHaveAttribute("role", "combobox");
  });

  it("os Select têm a caixa do Campo do kit (altura, letra, recuo e borda dos campos)", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    expect(screen.getByTestId("empresa-setor")).toHaveClass(classesCampo.gatilho);
    expect(screen.getByTestId("empresa-tamanho")).toHaveClass(classesCampo.gatilho);
  });

  it("os textos longos são AreaTexto com o limite de hoje e o Melhorar com IA em cada um", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    expect(screen.getByLabelText("O que sua empresa vende e para quem?")).toHaveAttribute("maxlength", "300");
    expect(screen.getByLabelText("Para quem você vende?")).toHaveAttribute("maxlength", "200");
    expect(screen.getByLabelText("Qual problema você resolve para seu cliente?")).toHaveAttribute("maxlength", "200");
    // O contador do kit mostra o limite.
    expect(screen.getByText("0/300")).toBeInTheDocument();
    const melhorar = screen.getAllByTestId("melhorar");
    expect(melhorar.map((m) => [m.dataset.contexto, m.dataset.max])).toEqual([
      ["o que a empresa vende e para quem", "300"],
      ["o público para quem a empresa vende", "200"],
      ["o problema que a empresa resolve para o cliente", "200"],
    ]);
  });

  it("o apoio de Sobre a empresa é curto e sem travessão", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    expect(screen.getByTestId("empresa-sobre")).toHaveTextContent(
      "A IA usa estes dados para se apresentar e vender. São os mesmos da configuração inicial: mudar aqui muda lá também.",
    );
    expect(document.body.textContent).not.toMatch(/[—–]/);
  });

  it("o salvar de cada seção é o último controle dela", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    for (const [secao, salvar, texto] of [
      ["empresa-sobre", "empresa-salvar", "Salvar empresa"],
      ["contato-suporte", "suporte-salvar", "Salvar contato"],
    ]) {
      const botoes = screen.getByTestId(secao).querySelectorAll("input, textarea, button");
      expect(botoes[botoes.length - 1]).toBe(screen.getByTestId(salvar));
      expect(screen.getByTestId(salvar)).toHaveTextContent(texto);
    }
  });

  it("Salvar empresa grava o mesmo de hoje e o aviso fica", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    digitar("empresa-nome", "  Almir Materiais de Construção ");
    fireEvent.change(screen.getByLabelText("Para quem você vende?"), { target: { value: " Pedreiros " } });
    await act(async () => { fireEvent.click(screen.getByTestId("empresa-salvar")); });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Dados da empresa atualizados."));
    expect(organizacao.mutateAsync).toHaveBeenCalledWith({
      name: "Almir Materiais de Construção",
      business_sector: null,
      company_size: null,
      business_description: null,
      target_audience: "Pedreiros",
      main_problem_solved: null,
    });
  });

  it("nome vazio: avisa e não grava", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    digitar("empresa-nome", "   ");
    await act(async () => { fireEvent.click(screen.getByTestId("empresa-salvar")); });
    expect(toast.error).toHaveBeenCalledWith("O nome da empresa não pode ficar vazio.");
    expect(organizacao.mutateAsync).not.toHaveBeenCalled();
  });

  it("enquanto grava a empresa, o botão carrega", async () => {
    organizacao.isPending = true;
    montar();
    await screen.findByTestId("suporte-whatsapp");
    expect(screen.getByTestId("empresa-salvar")).toHaveAttribute("aria-busy", "true");
  });

  it("enquanto grava o contato, o botão carrega", async () => {
    let liberar: (v: unknown) => void = () => {};
    banco.respostaDoUpdate = new Promise((r) => { liberar = r; });
    montar();
    await screen.findByTestId("suporte-whatsapp");
    digitar("suporte-whatsapp", "5511999998888");
    await act(async () => { fireEvent.click(screen.getByTestId("suporte-salvar")); });
    expect(screen.getByTestId("suporte-salvar")).toHaveAttribute("aria-busy", "true");
    await act(async () => { liberar({ data: [{ id: "org-1" }], error: null }); });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Contato do suporte salvo."));
    expect(screen.getByTestId("suporte-salvar")).not.toHaveAttribute("aria-busy");
  });

  it("o erro do WhatsApp é anunciado e fica ligado ao campo", async () => {
    montar();
    await screen.findByTestId("suporte-whatsapp");
    digitar("suporte-whatsapp", "11 9999");
    await act(async () => { fireEvent.click(screen.getByTestId("suporte-salvar")); });
    const erro = screen.getByTestId("suporte-whatsapp-erro");
    expect(erro).toHaveAttribute("role", "alert");
    expect(screen.getByTestId("suporte-whatsapp")).toHaveAccessibleDescription(erro.textContent ?? "");
  });
});
