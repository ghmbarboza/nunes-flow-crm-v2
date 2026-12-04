import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bloco, lerCss } from "@/test/css";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import ApiSettings from "./ApiSettings";
import { nomeDoEscopo, nomesDosEscopos } from "./api/escopos";
import estilos from "./api/Api.module.css";

const h = vi.hoisted(() => ({
  chaves: [] as unknown[],
  logs: [] as unknown[],
  revogar: vi.fn(),
  criar: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/hooks/useApiKeys", async (original) => ({
  ...(await original<typeof import("@/hooks/useApiKeys")>()),
  apiBaseUrl: () => "https://exemplo.supabase.co/functions/v1/api",
  useApiKeys: () => ({ data: h.chaves, isLoading: false, error: null, refetch: vi.fn() }),
  useApiRequestLogs: () => ({ data: h.logs, isLoading: false, error: null }),
  useRevokeApiKey: () => ({ mutateAsync: h.revogar, isPending: false }),
  useCreateApiKey: () => ({ mutateAsync: h.criar, isPending: false }),
}));

const CHAVE = {
  id: "k1",
  name: "Zapier",
  key_prefix: "fcrm_live_ab12cd34",
  scopes: ["deals:read", "contacts:read"],
  rate_limit_per_minute: 120,
  last_used_at: null as string | null,
  revoked_at: null as string | null,
  created_at: "2026-11-01T12:00:00Z",
};

const LOG = {
  id: "l1",
  created_at: "2026-11-20T15:00:00Z",
  status: 500,
  method: "GET",
  path: "/deals",
  duration_ms: 42,
  error: "Falhou",
  key_id: "k1",
  org_id: "o",
};

const area = { writeText: vi.fn() };

beforeEach(() => {
  vi.clearAllMocks();
  h.chaves = [];
  h.logs = [];
  h.revogar.mockReset().mockResolvedValue(undefined);
  area.writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: area, configurable: true });
});

function montar() {
  return render(
    <MemoryRouter>
      <ApiSettings />
    </MemoryRouter>,
  );
}

/** A tela abaixo de 900 px: a Tabela vira lista. */
function noCelular() {
  const original = window.matchMedia;
  window.matchMedia = ((consulta: string) => ({
    matches: consulta === CONSULTA_DO_CELULAR,
    media: consulta,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

/** Abre o "..." da chave e escolhe Revogar. */
async function pedirRevogar(nome = "Zapier") {
  fireEvent.keyDown(screen.getByRole("button", { name: `Ações da chave ${nome}` }), { key: "Enter" });
  fireEvent.click(await screen.findByTestId("api-key-revogar"));
}

describe("ApiSettings: retorno no hover", () => {
  it("o endereço da documentação é um link navy que muda no hover", () => {
    montar();
    const link = screen.getByTestId("api-openapi");
    expect(link).toHaveAttribute("href", "https://exemplo.supabase.co/functions/v1/api/openapi.json");
    expect(link).toHaveTextContent("https://exemplo.supabase.co/functions/v1/api/openapi.json");
    // Sempre sublinhado, o `a:hover` global não muda nada: o hover engrossa a linha.
    expect(link.className).toContain("hover:decoration-2");
    expect(link).toHaveStyle({ color: "var(--via-tinta)" });
  });

  it("na janela da chave, a linha \"Criar e atualizar contatos\" tem retorno no hover", () => {
    montar();
    fireEvent.click(screen.getByTestId("api-key-new"));
    const linha = screen.getByText("Criar e atualizar contatos").closest("label");
    expect(linha).not.toBeNull();
    expect(linha!.className).toContain("hover:bg-[var(--via-canvas)]");
    // Todas as linhas de escopo têm o mesmo retorno.
    const escopos = screen.getAllByRole("checkbox").map((c) => c.closest("label")!);
    expect(escopos.length).toBeGreaterThan(1);
    for (const l of escopos) expect(l.className).toContain("hover:bg-[var(--via-canvas)]");
  });
});

describe("ApiSettings: as seções", () => {
  it("as listas são seções sem caixa (a Tabela vira cartão no celular) e Como usar é um cartão; o título é h2, sem h1", () => {
    h.chaves = [CHAVE];
    h.logs = [LOG];
    montar();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((t) => t.textContent)).toEqual([
      "Chaves de acesso",
      "Como usar",
      "Últimas chamadas",
    ]);
    for (const [id, titulo] of [
      ["api-chaves", "Chaves de acesso"],
      ["api-logs", "Últimas chamadas"],
    ]) {
      const secao = screen.getByTestId(id);
      expect(secao.tagName).toBe("SECTION");
      expect(secao).toHaveAccessibleName(titulo);
      expect(secao).not.toHaveAttribute("data-tom");
      expect(within(secao).getByRole("table", { name: titulo })).toBeInTheDocument();
    }
    const comoUsar = screen.getByTestId("api-como-usar");
    expect(comoUsar).toHaveAttribute("data-tom", "branco");
    expect(comoUsar.querySelector("[data-tom='branco'], table")).toBeNull();
  });

  it("no celular, as listas ficam fora de qualquer cartão (sem cartão dentro de cartão)", () => {
    const voltar = noCelular();
    try {
      h.chaves = [CHAVE];
      h.logs = [LOG];
      montar();
      for (const nome of ["Chaves de acesso", "Últimas chamadas"]) {
        expect(screen.getByRole("list", { name: nome }).closest("[data-tom]")).toBeNull();
      }
    } finally {
      voltar();
    }
  });

  it("sem chave: o vazio ensina e cria a primeira", () => {
    montar();
    expect(screen.getByText("Nenhuma chave ativa")).toBeInTheDocument();
    expect(screen.getByTestId("api-key-new")).toHaveTextContent("Criar a primeira chave");
  });

  it("os textos da tela não têm travessão", () => {
    h.chaves = [CHAVE];
    h.logs = [LOG];
    montar();
    expect(screen.getByTestId("api-settings").textContent).not.toMatch(/[–—]/);
  });
});

describe("ApiSettings: as chaves", () => {
  it("as chaves vão na Tabela, com os escopos pelo nome (INT-26)", () => {
    h.chaves = [CHAVE, { ...CHAVE, id: "k2", name: "Antiga", key_prefix: "fcrm_live_00000000", revoked_at: "2026-11-02T00:00:00Z" }];
    montar();
    const tabela = screen.getByRole("table", { name: "Chaves de acesso" });
    const linha = within(tabela).getByTestId("api-key-fcrm_live_ab12cd34");
    expect(linha).toHaveTextContent("Zapier");
    // Na ordem da janela, numa frase só (só o primeiro com maiúscula), e sem o nome técnico.
    expect(linha).toHaveTextContent("Ler contatos; ler negócios");
    expect(linha.textContent).not.toContain("contacts:read");
    expect(linha).toHaveTextContent("120 por minuto");
    expect(linha.querySelector("[data-coluna='uso']")).toHaveTextContent("Nunca");
    // A revogada sai da lista e entra na conta.
    expect(within(tabela).queryByText("Antiga")).not.toBeInTheDocument();
    expect(screen.getByTestId("api-key-revogadas")).toHaveTextContent("1 chave revogada.");
    expect(screen.getByTestId("api-key-new")).toHaveTextContent("Nova chave");
  });

  it("os nomes dos escopos: conhecidos pelo nome, só o primeiro da frase com maiúscula; desconhecido aparece como veio", () => {
    expect(nomeDoEscopo("contacts:read")).toBe("Ler contatos");
    expect(nomeDoEscopo("contacts:write")).toBe("Criar e atualizar contatos");
    expect(nomesDosEscopos(["pipelines:read", "x:y"])).toBe("Ler funis e etapas; x:y");
    expect(nomesDosEscopos(["knowledge:read", "contacts:write", "contacts:read"])).toBe(
      "Ler contatos; criar e atualizar contatos; ler base de conhecimento da IA",
    );
    // O nome técnico não muda, nem no começo da frase.
    expect(nomesDosEscopos(["Custom:Read", "deals:read"])).toBe("Ler negócios; Custom:Read");
    expect(nomesDosEscopos(["Custom:Read"])).toBe("Custom:Read");
    expect(nomesDosEscopos([])).toBe("Nenhuma permissão");
  });

  it("com muitas permissões, \"Pode fazer\" quebra linha dentro da coluna (a célula da Tabela não quebra)", () => {
    h.chaves = [{ ...CHAVE, scopes: ["contacts:read", "contacts:write", "deals:read", "deals:write", "conversations:write"] }];
    montar();
    const celula = screen.getByTestId("api-key-fcrm_live_ab12cd34").querySelector("[data-coluna='pode']")!;
    const texto = celula.firstElementChild!;
    expect(texto).toHaveClass(estilos.permissoes);
    expect(texto).toHaveTextContent(
      "Ler contatos; criar e atualizar contatos; ler negócios; criar, mover e atualizar negócios; registrar, enviar mensagens e transferir conversas",
    );
    expect(bloco(lerCss("components/via/Tabela.module.css"), ".tabela td")).toContain("white-space: nowrap");
    const regra = bloco(lerCss("components/settings/api/Api.module.css"), ".permissoes");
    expect(regra).toContain("white-space: normal");
    expect(regra).toMatch(/max-width:\s*\d+rem/);
  });

  it("Revogar mora no menu da linha e pede confirmação, com o nome entre aspas; Voltar não revoga (INT-18)", async () => {
    h.chaves = [CHAVE];
    montar();
    await pedirRevogar();
    const pergunta = await screen.findByRole("alertdialog", { name: 'Revogar a chave "Zapier"?' });
    expect(pergunta).toHaveTextContent("para de acessar o CRM na hora");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(h.revogar).not.toHaveBeenCalled();

    await pedirRevogar();
    fireEvent.click(await screen.findByTestId("api-key-revogar-confirmar-sim"));
    await waitFor(() => expect(h.revogar).toHaveBeenCalledWith("k1"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    // A linha sai da lista: sem aviso de sucesso.
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("depois de revogar, o foco vai para Nova chave (o \"...\" que abriu a pergunta saiu com a linha)", async () => {
    h.chaves = [CHAVE, { ...CHAVE, id: "k2", name: "n8n", key_prefix: "fcrm_live_99999999" }];
    // Como o banco: a chave revogada some da lista relida.
    h.revogar.mockImplementation(async (id: string) => {
      h.chaves = (h.chaves as (typeof CHAVE)[]).filter((k) => k.id !== id);
    });
    montar();
    await pedirRevogar();
    fireEvent.click(await screen.findByTestId("api-key-revogar-confirmar-sim"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.queryByText("Zapier")).not.toBeInTheDocument();
    const nova = screen.getByTestId("api-key-new");
    expect(nova).toHaveTextContent("Nova chave");
    await waitFor(() => expect(nova).toHaveFocus());
  });

  it("revogada a última, o foco vai para Criar a primeira chave", async () => {
    h.chaves = [CHAVE];
    h.revogar.mockImplementation(async () => {
      h.chaves = [];
    });
    montar();
    await pedirRevogar();
    fireEvent.click(await screen.findByTestId("api-key-revogar-confirmar-sim"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const criar = screen.getByTestId("api-key-new");
    expect(criar).toHaveTextContent("Criar a primeira chave");
    await waitFor(() => expect(criar).toHaveFocus());
  });

  it("Revogar que falha avisa, a confirmação fica aberta e o foco não sai dela", async () => {
    h.chaves = [CHAVE];
    h.revogar.mockRejectedValue(new Error("Sem permissão."));
    montar();
    await pedirRevogar();
    fireEvent.click(await screen.findByTestId("api-key-revogar-confirmar-sim"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Sem permissão."));
    const pergunta = screen.getByRole("alertdialog", { name: 'Revogar a chave "Zapier"?' });
    expect(pergunta).toBeInTheDocument();
    expect(screen.getByTestId("api-key-new")).not.toHaveFocus();
  });
});

describe("ApiSettings: as datas (o dia de Brasília)", () => {
  // 24/11 ao meio-dia de Brasília: o uso de hoje mostra só a hora; o de antes, o dia curto e a hora.
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T15:00:00Z"));
  });
  afterAll(() => vi.useRealTimers());

  it("o último uso das chaves e o quando das chamadas vêm com quandoComHora", () => {
    h.chaves = [
      { ...CHAVE, last_used_at: "2026-11-20T10:00:00Z" },
      { ...CHAVE, id: "k2", name: "n8n", key_prefix: "fcrm_live_99999999", last_used_at: "2026-11-24T13:05:00Z" },
    ];
    h.logs = [LOG, { ...LOG, id: "l2", created_at: "2026-11-24T14:30:00Z", status: 200, error: null }];
    montar();
    const uso = (prefixo: string) => screen.getByTestId(`api-key-${prefixo}`).querySelector("[data-coluna='uso']");
    expect(uso("fcrm_live_ab12cd34")).toHaveTextContent(/^20 de nov\., 07:00$/);
    expect(uso("fcrm_live_99999999")).toHaveTextContent(/^10:05$/);
    const quando = screen.getAllByTestId("api-log").map((l) => l.querySelector("[data-coluna='quando']")!.textContent);
    expect(quando).toEqual(["20 de nov., 12:00", "11:30"]);
  });

  it("no celular, a chave diz o começo dela e o último uso, além das permissões", () => {
    const voltar = noCelular();
    try {
      h.chaves = [
        CHAVE,
        { ...CHAVE, id: "k2", name: "n8n", key_prefix: "fcrm_live_99999999", last_used_at: "2026-11-20T10:00:00Z" },
        { ...CHAVE, id: "k3", name: "Site", key_prefix: "fcrm_live_77777777", last_used_at: "2026-11-24T13:05:00Z" },
      ];
      montar();
      const item = (prefixo: string) => within(screen.getByRole("list", { name: "Chaves de acesso" })).getByTestId(`api-key-${prefixo}`);
      expect(item("fcrm_live_ab12cd34")).toHaveTextContent("fcrm_live_ab12cd34… · Nunca usada");
      expect(item("fcrm_live_ab12cd34")).toHaveTextContent("Ler contatos; ler negócios");
      expect(item("fcrm_live_99999999")).toHaveTextContent("fcrm_live_99999999… · Usada em 20 de nov., 07:00");
      expect(item("fcrm_live_77777777")).toHaveTextContent("fcrm_live_77777777… · Usada hoje às 10:05");
    } finally {
      voltar();
    }
  });

  it("no celular, a chamada diz o quando e o erro", () => {
    const voltar = noCelular();
    try {
      h.logs = [LOG];
      montar();
      const item = within(screen.getByRole("list", { name: "Últimas chamadas" })).getByTestId("api-log");
      expect(item).toHaveTextContent("GET /deals");
      expect(item).toHaveTextContent("20 de nov., 12:00 · Falhou");
      expect(item).toHaveTextContent("500");
    } finally {
      voltar();
    }
  });
});

describe("ApiSettings: Como usar", () => {
  it("os exemplos com curl e o endereço base têm Copiar", async () => {
    montar();
    expect(screen.getByTestId("api-exemplo-funis")).toHaveTextContent("curl https://exemplo.supabase.co/functions/v1/api/pipelines");
    fireEvent.click(screen.getByTestId("api-copiar-exemplo-negocio"));
    await waitFor(() =>
      expect(area.writeText).toHaveBeenCalledWith(expect.stringContaining("curl -X POST https://exemplo.supabase.co/functions/v1/api/deals")),
    );
    expect(h.toast.success).toHaveBeenCalledWith("Exemplo copiado.");

    fireEvent.click(screen.getByRole("button", { name: "Copiar endereço base" }));
    await waitFor(() => expect(area.writeText).toHaveBeenLastCalledWith("https://exemplo.supabase.co/functions/v1/api"));
  });

  it("quando o navegador nega a cópia, avisa", async () => {
    area.writeText.mockRejectedValue(new Error("NotAllowedError"));
    montar();
    fireEvent.click(screen.getByTestId("api-copiar-exemplo-funis"));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith("O navegador não deixou copiar. Selecione o texto e copie à mão."),
    );
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("os webhooks apontam para Integrações", () => {
    montar();
    expect(screen.getByTestId("api-link-webhooks")).toHaveAttribute("href", "/settings/integrations?integration=webhooks");
  });
});

describe("ApiSettings: a janela da nova chave", () => {
  it("os campos são os do kit, com rótulo", () => {
    montar();
    fireEvent.click(screen.getByTestId("api-key-new"));
    expect(screen.getByLabelText("Nome")).toHaveAttribute("id", "api-key-name");
    expect(screen.getByLabelText("Chamadas por minuto")).toHaveAttribute("id", "api-key-limit");
    expect(screen.getByRole("group", { name: "O que a chave pode fazer" })).toBeInTheDocument();
    expect(screen.getByTestId("api-key-name").closest("[data-campo]")).not.toBeNull();
  });

  it("sem nenhuma permissão, avisa e não cria", () => {
    montar();
    fireEvent.click(screen.getByTestId("api-key-new"));
    fireEvent.change(screen.getByTestId("api-key-name"), { target: { value: "n8n" } });
    expect(screen.getByTestId("api-key-create")).toBeEnabled();
    for (const v of ["contacts:read", "deals:read", "pipelines:read"]) fireEvent.click(screen.getByTestId(`api-key-escopo-${v}`));
    expect(screen.getByText("Escolha pelo menos uma permissão.")).toBeInTheDocument();
    expect(screen.getByTestId("api-key-create")).toBeDisabled();
  });

  it("cria com o que foi escolhido; a falha avisa e mantém o que foi digitado", async () => {
    h.criar.mockRejectedValueOnce(new Error("Nome repetido.")).mockResolvedValueOnce({ id: "k9", key: "fcrm_live_novachave" });
    montar();
    fireEvent.click(screen.getByTestId("api-key-new"));
    fireEvent.change(screen.getByTestId("api-key-name"), { target: { value: "n8n" } });
    fireEvent.change(screen.getByLabelText("Chamadas por minuto"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("api-key-create"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Nome repetido."));
    // O mesmo de antes: vazio vira 120.
    expect(h.criar).toHaveBeenCalledWith({ name: "n8n", scopes: ["contacts:read", "deals:read", "pipelines:read"], rateLimit: 120 });
    expect(screen.getByTestId("api-key-name")).toHaveValue("n8n");

    fireEvent.click(screen.getByTestId("api-key-create"));
    expect(await screen.findByTestId("api-key-value")).toHaveTextContent("fcrm_live_novachave");
    expect(screen.getByRole("button", { name: "Fechar" })).toBeInTheDocument();
  });
});

describe("ApiSettings: Últimas chamadas", () => {
  afterEach(() => {
    h.logs = [];
  });

  it("as chamadas vão na Tabela, com o resultado em texto", () => {
    h.logs = [LOG];
    montar();
    const tabela = screen.getByRole("table", { name: "Últimas chamadas" });
    const linha = within(tabela).getByTestId("api-log");
    expect(linha).toHaveTextContent("GET /deals");
    expect(linha).toHaveTextContent("500");
    expect(linha).toHaveTextContent("42 ms");
    expect(within(screen.getByTestId("api-logs")).queryByText("Nenhuma chamada ainda.")).not.toBeInTheDocument();
  });

  it("a coluna Erro só aparece a partir de 1440 px; abaixo disso, o erro vem sob a chamada", () => {
    h.logs = [LOG];
    montar();
    const tabela = screen.getByRole("table", { name: "Últimas chamadas" });
    expect(tabela.querySelector("th[data-coluna='erro']")).toHaveAttribute("data-esconder", "1440");
    const chamada = within(tabela).getByTestId("api-log").querySelector("[data-coluna='chamada']")!;
    const erro = within(chamada as HTMLElement).getByText("Falhou");
    expect(erro).toHaveClass(estilos.erroDaChamada);
    const css = lerCss("components/settings/api/Api.module.css");
    expect(bloco(css, ".erroDaChamada")).toContain("display: none");
    const abaixo = css.slice(css.indexOf("@media (max-width: 1439px)"));
    expect(bloco(abaixo, ".erroDaChamada")).toContain("display: block");
  });

  it("sem chamada: a frase", () => {
    montar();
    expect(within(screen.getByTestId("api-logs")).getByText("Nenhuma chamada ainda.")).toBeInTheDocument();
  });
});
