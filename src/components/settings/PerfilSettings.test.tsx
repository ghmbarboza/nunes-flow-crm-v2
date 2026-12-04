import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PerfilSettings from "./PerfilSettings";
import { MSG_ARQUIVO_GRANDE_DEMAIS, MSG_FOTO_INVALIDA } from "@/lib/limitesDeArquivo";
import { toast } from "sonner";

/** Configurações › Seu perfil: a foto, os dados pessoais e a senha. Só o cliente do Supabase é falso. */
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
    resets: [] as unknown[][],
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: auth.user, profile: auth.profile, refreshProfile: auth.refreshProfile, isAdmin: auth.isAdmin }),
}));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
const ORG_LIDA = { data: { id: "org-1", name: "Almir Materiais" }, isLoading: false };
vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  useOrganization: () => ORG_LIDA,
  useUpdateOrganization: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/components/ai/MelhorarComIA", () => ({ MelhorarComIA: () => null }));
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
  const authDoBanco = {
    resetPasswordForEmail: (...a: unknown[]) => {
      banco.resets.push(a);
      return Promise.resolve({ error: null });
    },
  };
  return { supabase: { from, storage, auth: authDoBanco } };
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
  banco.resets = [];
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
      <PerfilSettings />
    </QueryClientProvider>,
  );
}

describe("PerfilSettings: o que a página tem", () => {
  it("os dados pessoais e a senha; a empresa e o suporte ficam em Empresa, mesmo para o admin", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    expect(screen.getByLabelText("Nome completo")).toHaveValue("Almir Souza");
    expect(screen.getByTestId("general-save")).toBeInTheDocument();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByTestId("empresa-nome")).toBeNull();
    expect(screen.queryByTestId("contato-suporte")).toBeNull();
  });
});

// O bucket avatars aceita só PNG, JPG, WebP e GIF, até 5 MB (migration 20261120180000).
describe("PerfilSettings: foto de perfil", () => {
  function foto(nome: string, type: string, size: number): File {
    const f = new File(["x"], nome, { type });
    Object.defineProperty(f, "size", { value: size });
    return f;
  }
  const escolher = (file: File) => fireEvent.change(screen.getByTestId("foto-de-perfil-arquivo"), { target: { files: [file] } });

  it("a foto usa o Avatar do kit no tamanho de 64 px (gg), sem reforço de CSS próprio", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    const avatar = document.querySelector('[data-tamanho="gg"]');
    expect(avatar).not.toBeNull();
    expect(avatar).toHaveTextContent("AS");
    const { lerCss } = await import("@/test/css");
    expect(lerCss("components/settings/perfil/Perfil.module.css")).not.toMatch(/\.avatar/);
  });

  it("o seletor lista só os 4 tipos aceitos", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    expect(screen.getByTestId("foto-de-perfil-arquivo")).toHaveAttribute("accept", "image/png,image/jpeg,image/webp,image/gif");
  });

  it("foto acima de 5 MB: avisa e não envia nada", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    await act(async () => { escolher(foto("grande.png", "image/png", 5 * 1024 * 1024 + 1)); });
    expect(toast.error).toHaveBeenCalledWith(MSG_FOTO_INVALIDA);
    expect(banco.uploads).toEqual([]);
    expect(banco.updates).toEqual([]);
  });

  it("tipo fora da lista (SVG): avisa e não envia nada", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    await act(async () => { escolher(foto("logo.svg", "image/svg+xml", 1000)); });
    expect(toast.error).toHaveBeenCalledWith(MSG_FOTO_INVALIDA);
    expect(banco.uploads).toEqual([]);
  });

  it("foto certa sobe para o avatars e grava no perfil", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    await act(async () => { escolher(foto("eu.webp", "image/webp", 2000)); });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Foto de perfil atualizada com sucesso."));
    expect(banco.uploads).toHaveLength(1);
    expect(banco.uploads[0][0]).toBe("avatars");
    expect(banco.uploads[0][1]).toBe("user-1/avatar.webp");
  });

  // O limite global do Storage pode ser menor que 5 MB.
  it("o Storage recusa por tamanho: mostra a frase em português e não grava no perfil", async () => {
    banco.erroDoUpload = { status: 413, statusCode: "413", message: "The object exceeded the maximum allowed size" };
    montar();
    await screen.findByText("Informações pessoais");
    await act(async () => { escolher(foto("eu.png", "image/png", 4 * 1024 * 1024)); });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(MSG_ARQUIVO_GRANDE_DEMAIS));
    expect(banco.updates).toEqual([]);
  });
});

describe("PerfilSettings: as seções do kit", () => {
  it("cada bloco é uma seção com título de nível 2", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    expect(screen.getByRole("heading", { level: 2, name: "Informações pessoais" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Senha" })).toBeInTheDocument();
    // O conteúdo começa nas seções: o título da página (h1) é da moldura.
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("os campos ficam com os ids de hoje; o e-mail é só leitura e diz por quê", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    expect(document.getElementById("full_name")).toBe(screen.getByLabelText("Nome completo"));
    expect(document.getElementById("phone")).toBe(screen.getByLabelText("Telefone"));
    const email = screen.getByLabelText("E-mail");
    expect(email).toHaveAttribute("id", "email");
    expect(email).toHaveValue("almir@exemplo.com");
    expect(email).toBeDisabled();
    expect(email).toHaveAccessibleDescription("É o e-mail de acesso e não muda aqui.");
  });

  it("o salvar fica no fim da seção, depois do último campo", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    const secao = screen.getByRole("region", { name: "Informações pessoais" });
    const salvar = screen.getByTestId("general-save");
    expect(secao).toContainElement(salvar);
    expect(salvar).toHaveTextContent("Salvar alterações");
    const telefone = screen.getByLabelText("Telefone");
    expect(telefone.compareDocumentPosition(salvar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const controles = secao.querySelectorAll("input:not([type=file]), button");
    expect(controles[controles.length - 1]).toBe(salvar);
  });

  it("salvar: carrega enquanto grava, grava o mesmo de hoje e o aviso fica", async () => {
    let liberar: (v: unknown) => void = () => {};
    banco.respostaDoUpdate = new Promise((r) => { liberar = r; });
    montar();
    await screen.findByText("Informações pessoais");
    fireEvent.change(screen.getByLabelText("Nome completo"), { target: { value: "  Almir S. Souza " } });
    fireEvent.change(screen.getByLabelText("Telefone"), { target: { value: " (11) 98888-7777 " } });
    await act(async () => { fireEvent.click(screen.getByTestId("general-save")); });
    expect(screen.getByTestId("general-save")).toHaveAttribute("aria-busy", "true");
    expect(banco.updates).toHaveLength(1);
    expect(banco.updates[0]).toMatchObject({ full_name: "Almir S. Souza", email: "almir@exemplo.com", phone: "(11) 98888-7777" });
    expect(banco.eqs).toContainEqual(["id", "user-1"]);
    await act(async () => { liberar({ data: null, error: null }); });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Informações atualizadas com sucesso."));
    expect(screen.getByTestId("general-save")).not.toHaveAttribute("aria-busy");
  });

  it("salvar com erro: o aviso de erro aparece", async () => {
    banco.respostaDoUpdate = { data: null, error: { message: "falhou" } };
    montar();
    await screen.findByText("Informações pessoais");
    await act(async () => { fireEvent.click(screen.getByTestId("general-save")); });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não foi possível salvar as alterações."));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("a foto usa o Avatar do kit: sem foto, as iniciais; com foto, a imagem", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    const secao = screen.getByRole("region", { name: "Informações pessoais" });
    // O Avatar do kit: disco navy decorativo (o nome está escrito no campo ao lado).
    const avatar = secao.querySelector('[data-tom="navy"][data-tamanho]');
    expect(avatar).toHaveTextContent("AS");
    expect(avatar).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("button", { name: "Alterar foto" })).toBeInTheDocument();
    expect(secao).toHaveTextContent("PNG, JPG, WebP ou GIF, de até 5 MB.");
  });

  it("depois de trocar a foto, o Avatar mostra a nova", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    const f = new File(["x"], "eu.png", { type: "image/png" });
    await act(async () => { fireEvent.change(screen.getByTestId("foto-de-perfil-arquivo"), { target: { files: [f] } }); });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Foto de perfil atualizada com sucesso."));
    const img = screen.getByRole("region", { name: "Informações pessoais" }).querySelector("img");
    expect(img?.getAttribute("src")).toMatch(/^https:\/\/cdn\/avatars\/user-1\/avatar\.png\?t=\d+$/);
  });
});

describe("PerfilSettings: a senha (CFG-20)", () => {
  it("diz em uma frase que o link vai por e-mail para o endereço da pessoa, sem oferecer escolha", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    const senha = screen.getByTestId("perfil-senha");
    expect(senha).toHaveTextContent("Para criar uma senha nova, enviamos um link por e-mail para almir@exemplo.com.");
    expect(senha).not.toHaveTextContent(/Prefere/);
    expect(screen.getByRole("button", { name: "Enviar link" })).toBeInTheDocument();
  });

  it("Enviar link manda o link para o e-mail da conta", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enviar link" })); });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Link de redefinição enviado para almir@exemplo.com."));
    expect(banco.resets).toHaveLength(1);
    expect(banco.resets[0][0]).toBe("almir@exemplo.com");
  });

  it("sem travessão na tela", async () => {
    montar();
    await screen.findByText("Informações pessoais");
    expect(document.body.textContent).not.toMatch(/[—–]/);
  });
});
