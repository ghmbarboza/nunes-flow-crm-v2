import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { toast } from "sonner";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import InboxPage from "./InboxPage";

/**
 * A tela de E-mail: cabeçalho com a conta, desconectar com confirmação, sincronizar com o
 * aviso do que mudou, a lista com a conversa ao lado (no endereço, ?email=), o celular com um
 * de cada vez, o vazio sem conta e o corpo do e-mail isolado num quadro sem script.
 */

const MALICIOSO = `<p>Oi</p><img src=x onerror="window.__xss=1"><script>window.__xss=2</script>`;

const { estado, mut, janela } = vi.hoisted(() => ({
  estado: {
    conexao: { id: "c1", email: "eu@empresa.com" } as { id: string; email: string } | null,
    threads: [] as Array<Record<string, unknown>>,
    emails: [] as Array<Record<string, unknown>>,
    credenciais: true,
  },
  mut: {
    connect: { mutateAsync: vi.fn(), isPending: false },
    disconnect: { mutateAsync: vi.fn(), isPending: false },
    sync: { mutateAsync: vi.fn(), isPending: false },
  },
  janela: { props: null as null | { open: boolean; aoEnviar?: (conversa: string | null) => void } },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/email/ComposeEmailDialog", () => ({
  ComposeEmailDialog: (p: { open: boolean; aoEnviar?: (conversa: string | null) => void }) => {
    janela.props = p;
    return <div data-testid="janela-compor" data-aberta={String(p.open)} />;
  },
}));
vi.mock("@/hooks/useOrgApiKey", () => ({ useOrgApiKey: () => ({ data: estado.credenciais }) }));
vi.mock("@/hooks/useEmailConnection", () => ({
  useEmailConnection: () => ({ data: estado.conexao, isLoading: false }),
  useConnectGmail: () => mut.connect,
  useDisconnectGmail: () => mut.disconnect,
  useSyncGmail: () => mut.sync,
}));
vi.mock("@/hooks/useEmails", () => ({
  useEmailThreads: () => ({ data: estado.threads, isLoading: false }),
  useThreadEmails: () => ({ data: estado.emails, isLoading: false }),
}));

const email = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  thread_id: id,
  subject: "Proposta",
  from_email: "ana@cliente.com",
  to_emails: ["eu@empresa.com"],
  direction: "inbound",
  body_html: "<p>Oi</p>",
  sent_at: "2026-11-09T13:00:00Z",
  created_at: "2026-11-09T13:00:00Z",
  ...extra,
});

const conversa = (threadId: string, latest: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  threadId,
  latest,
  count: 1,
  contact: null,
  ...extra,
});

function Endereco() {
  const { search } = useLocation();
  return <p data-testid="endereco">{search}</p>;
}

function montar(inicio = "/inbox") {
  return render(
    <MemoryRouter initialEntries={[inicio]}>
      <InboxPage />
      <Endereco />
    </MemoryRouter>,
  );
}

const endereco = () => screen.getByTestId("endereco").textContent;
const item = (texto: string) =>
  screen.getAllByTestId("email-item").find((b) => b.textContent?.includes(texto)) as HTMLElement;

// matchMedia que avisa quem assina, para ligar o celular no teste.
let celular = false;
const ouvintes = new Set<() => void>();
const original = window.matchMedia;

beforeEach(() => {
  celular = false;
  ouvintes.clear();
  window.matchMedia = ((consulta: string) => ({
    get matches() {
      return celular && consulta === CONSULTA_DO_CELULAR;
    },
    media: consulta,
    addEventListener: (_: string, f: () => void) => ouvintes.add(f),
    removeEventListener: (_: string, f: () => void) => ouvintes.delete(f),
  })) as unknown as typeof window.matchMedia;

  estado.conexao = { id: "c1", email: "eu@empresa.com" };
  estado.credenciais = true;
  const ana = email("t1");
  const bia = email("t2", { subject: "Contrato", from_email: "bia@cliente.com" });
  estado.threads = [conversa("t1", ana), conversa("t2", bia)];
  estado.emails = [ana];
  for (const m of Object.values(mut)) {
    m.mutateAsync = vi.fn().mockResolvedValue(undefined);
    m.isPending = false;
  }
  janela.props = null;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

afterEach(() => {
  window.matchMedia = original;
});

describe("InboxPage: cabeçalho", () => {
  it("título 'E-mail', a conta conectada no resumo, o Mais ações e o 'Novo e-mail'", () => {
    montar();
    expect(screen.getByRole("heading", { level: 1, name: "E-mail" })).toBeInTheDocument();
    expect(screen.getByText("eu@empresa.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mais ações" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Novo e-mail" }));
    expect(screen.getByTestId("janela-compor")).toHaveAttribute("data-aberta", "true");
  });

  it("desconectar pede confirmação: 'Voltar' não desconecta", async () => {
    montar();
    fireEvent.keyDown(screen.getByRole("button", { name: "Mais ações" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Desconectar a conta" }));

    const confirmacao = await screen.findByRole("alertdialog");
    expect(within(confirmacao).getByRole("heading", { name: "Desconectar o Gmail?" })).toBeInTheDocument();
    expect(confirmacao).toHaveTextContent(
      "Os e-mails já sincronizados continuam no CRM. Para receber e enviar de novo, conecte a conta outra vez.",
    );
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(mut.disconnect.mutateAsync).not.toHaveBeenCalled();
  });

  it("confirmar chama o desconectar com a conta, sem aviso de sucesso", async () => {
    montar();
    fireEvent.keyDown(screen.getByRole("button", { name: "Mais ações" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Desconectar a conta" }));
    const confirmacao = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Desconectar" }));
    await waitFor(() => expect(mut.disconnect.mutateAsync).toHaveBeenCalledWith("c1"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("erro ao desconectar avisa", async () => {
    mut.disconnect.mutateAsync = vi.fn().mockRejectedValue(new Error("sem rede"));
    montar();
    fireEvent.keyDown(screen.getByRole("button", { name: "Mais ações" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Desconectar a conta" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Desconectar" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("sem rede"));
  });
});

describe("InboxPage: sincronizar", () => {
  const sincronizar = () => screen.getByRole("button", { name: "Sincronizar com o Gmail" });

  it.each([
    [0, "Nada novo no Gmail."],
    [1, "1 e-mail novo."],
    [3, "3 e-mails novos."],
  ])("com %i novo(s), o aviso diz o que mudou", async (synced, aviso) => {
    mut.sync.mutateAsync = vi.fn().mockResolvedValue({ synced });
    montar();
    fireEvent.click(sincronizar());
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(aviso));
  });

  it("erro avisa", async () => {
    mut.sync.mutateAsync = vi.fn().mockRejectedValue(new Error("Gmail fora"));
    montar();
    fireEvent.click(sincronizar());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Gmail fora"));
  });

  it("enquanto sincroniza, o botão gira e não aceita outro clique", () => {
    mut.sync.isPending = true;
    montar();
    expect(sincronizar()).toHaveAttribute("aria-busy", "true");
    expect(sincronizar()).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(sincronizar());
    expect(mut.sync.mutateAsync).not.toHaveBeenCalled();
  });

  it("fica no topo da coluna da lista", () => {
    montar();
    expect(within(screen.getByRole("region", { name: "E-mails" })).getByRole("button", { name: "Sincronizar com o Gmail" }))
      .toBeInTheDocument();
  });
});

describe("InboxPage: a lista e o e-mail aberto", () => {
  it("sem nada aberto, no computador, o vazio ao lado", () => {
    montar();
    expect(within(screen.getByRole("region", { name: "E-mail aberto" })).getByRole("heading", {
      name: "Selecione um e-mail",
    })).toBeInTheDocument();
  });

  it("o link com ?email= abre direto, com o item marcado na lista", () => {
    montar("/inbox?email=t1");
    const aberto = screen.getByRole("region", { name: "E-mail aberto" });
    expect(within(aberto).getByRole("heading", { level: 2, name: "Proposta" })).toBeInTheDocument();
    expect(item("Proposta")).toHaveAttribute("aria-current", "true");
    expect(item("Contrato")).not.toHaveAttribute("aria-current");
  });

  it("link de um e-mail que não existe mais: diz o que houve", () => {
    estado.emails = [];
    montar("/inbox?email=sumido");
    expect(screen.getByRole("region", { name: "E-mail aberto" })).toHaveTextContent("Este e-mail não está mais no CRM.");
  });

  it("trocar de e-mail troca o endereço e a marca", () => {
    montar("/inbox?email=t1");
    fireEvent.click(item("Contrato"));
    expect(endereco()).toBe("?email=t2");
    expect(item("Contrato")).toHaveAttribute("aria-current", "true");
    expect(item("Proposta")).not.toHaveAttribute("aria-current");
  });

  it("o item mostra quem, o assunto e a data curta; sem dado, 'Sem remetente' e 'Sem assunto'", () => {
    estado.threads = [
      conversa("t1", email("t1", { created_at: "2026-11-09T13:00:00Z" }), { contact: { id: "p1", first_name: "Ana", last_name: "Souza" } }),
      conversa("t3", email("t3", { subject: null, from_email: null }), { count: 3 }),
    ];
    montar();
    expect(item("Ana Souza")).toHaveTextContent("9 de nov.");
    const semDados = item("Sem remetente");
    expect(semDados).toHaveTextContent("Sem assunto");
    expect(semDados).toHaveTextContent("3 e-mails");
    expect(document.body.textContent).not.toContain("(sem");
  });

  it("a conversa mostra quem mandou, para quem, quando e se foi recebido", () => {
    estado.emails = [
      email("e1", { thread_id: "t1" }),
      email("e2", { thread_id: "t1", direction: "outbound", from_email: "eu@empresa.com", to_emails: ["ana@cliente.com"] }),
    ];
    montar("/inbox?email=t1");
    const [recebido, enviado] = screen.getAllByTestId("email-da-conversa");
    expect(recebido).toHaveTextContent("ana@cliente.com");
    expect(recebido).toHaveTextContent("Para: eu@empresa.com");
    expect(recebido).toHaveTextContent("Recebido");
    expect(recebido).toHaveTextContent("9 de nov., 10:00");
    expect(enviado).toHaveTextContent("Para: ana@cliente.com");
    expect(enviado).toHaveTextContent("Enviado");
  });

  it("lista vazia: o que falta e as saídas Sincronizar e Novo e-mail", async () => {
    estado.threads = [];
    mut.sync.mutateAsync = vi.fn().mockResolvedValue({ synced: 0 });
    montar();
    const lista = screen.getByRole("region", { name: "E-mails" });
    expect(within(lista).getByRole("heading", { name: "Nenhum e-mail ainda" })).toBeInTheDocument();
    fireEvent.click(within(lista).getByRole("button", { name: "Novo e-mail" }));
    expect(screen.getByTestId("janela-compor")).toHaveAttribute("data-aberta", "true");
    fireEvent.click(within(lista).getByRole("button", { name: "Sincronizar" }));
    await waitFor(() => expect(mut.sync.mutateAsync).toHaveBeenCalled());
  });
});

describe("InboxPage: no celular", () => {
  beforeEach(() => {
    celular = true;
  });

  it("abrir mostra só o e-mail, com o Voltar; voltar devolve a lista", async () => {
    montar();
    expect(screen.queryByRole("region", { name: "E-mail aberto" })).toBeNull();
    fireEvent.click(item("Contrato"));

    expect(endereco()).toBe("?email=t2");
    expect(screen.queryByRole("region", { name: "E-mails" })).toBeNull();
    expect(screen.getByRole("region", { name: "E-mail aberto" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Voltar para os e-mails" }));
    await waitFor(() => expect(endereco()).toBe(""));
    expect(screen.getByRole("region", { name: "E-mails" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "E-mail aberto" })).toBeNull();
  });
});

describe("InboxPage: depois de enviar", () => {
  it("com a conversa do enviado, ela abre ao lado, sem aviso", () => {
    montar();
    act(() => janela.props!.aoEnviar!("t2"));
    expect(endereco()).toBe("?email=t2");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("sem a conversa, avisa que foi enviado", () => {
    montar();
    act(() => janela.props!.aoEnviar!(null));
    expect(toast.success).toHaveBeenCalledWith("E-mail enviado.");
  });
});

describe("InboxPage: sem conta conectada", () => {
  beforeEach(() => {
    estado.conexao = null;
  });

  it("sem credenciais: 'Conecte seu Gmail' e a saída para configurar", () => {
    estado.credenciais = false;
    montar();
    expect(screen.getByRole("heading", { level: 1, name: "E-mail" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Conecte seu Gmail" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Configurar credenciais" })).toHaveAttribute(
      "href",
      "/settings/integrations?integration=gmail",
    );
  });

  it("com credenciais: 'Falta autorizar', sem travessão, e Conectar Gmail chama o hook", () => {
    montar();
    expect(screen.getByRole("heading", { name: "Falta autorizar a conta do Gmail" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Rever credenciais" })).toHaveAttribute(
      "href",
      "/settings/integrations?integration=gmail",
    );
    expect(document.body.textContent).not.toContain("—");
    fireEvent.click(screen.getByRole("button", { name: "Conectar Gmail" }));
    expect(mut.connect.mutateAsync).toHaveBeenCalled();
  });
});

describe("InboxPage: corpo do e-mail isolado", () => {
  it("o código da página não usa dangerouslySetInnerHTML", () => {
    const fonte = readFileSync(resolve(__dirname, "InboxPage.tsx"), "utf8");
    expect(fonte).not.toContain("dangerouslySetInnerHTML");
  });

  it("mostra o HTML recebido num iframe sem allow-scripts, e nada dele cai na página", () => {
    estado.emails = [email("t1", { body_html: MALICIOSO, sent_at: null })];
    const { container } = montar();
    fireEvent.click(item("Proposta"));

    const quadro = container.querySelector("iframe");
    expect(quadro).not.toBeNull();
    expect(quadro!.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(quadro!.getAttribute("srcdoc")).toContain("<p>Oi</p>");
    expect(quadro!.getAttribute("srcdoc")).not.toContain("onerror");
    expect(quadro!.getAttribute("srcdoc")).not.toContain("<script");
    // Nada do e-mail virou elemento da página do app.
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });

  it("e-mail sem HTML mostra um aviso em texto, sem quadro", () => {
    estado.emails = [email("t1", { body_html: null, sent_at: null })];
    montar();
    fireEvent.click(item("Proposta"));
    expect(screen.getByText("Este e-mail não tem conteúdo para mostrar.")).toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
  });
});
