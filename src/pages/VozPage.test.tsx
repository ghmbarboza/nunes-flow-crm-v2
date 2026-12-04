import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { RouterProvider, createMemoryRouter, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Call, PhoneNumber, VoiceCampaign, VoiceStatus } from "@/hooks/useVoz";
import {
  andamentoDaCampanha, dataEHora, duracaoLegivel, resumoDaVoz, secaoDoEndereco, numeroLegivel,
} from "@/components/voz/formato";
import VozPage from "./VozPage";

const { toast, estado, acao, criar, mudarCampanha, salvarAgente } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
  estado: {
    admin: true,
    status: null as unknown,
    ligacoes: [] as unknown[],
    campanhas: [] as unknown[],
    contatos: [] as unknown[],
  },
  acao: vi.fn(),
  criar: vi.fn(),
  mudarCampanha: vi.fn(),
  salvarAgente: vi.fn(),
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAdmin: estado.admin }) }));
vi.mock("@/hooks/useElevenLabsVoices", () => ({ useElevenLabsVoices: () => ({ data: [] }) }));
vi.mock("@/hooks/useAgenda", () => ({ useContactOptions: () => ({ data: estado.contatos }) }));
vi.mock("@/hooks/useVoz", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useVoz")>()),
  useVoiceStatus: () => ({ data: estado.status, isLoading: false, error: null }),
  useVoiceAction: () => ({ mutateAsync: acao, isPending: false }),
  useCalls: () => ({ data: estado.ligacoes, isLoading: false }),
  useRecordingUrl: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useVoiceCampaigns: () => ({ data: estado.campanhas, isLoading: false }),
  useCreateVoiceCampaign: () => ({ mutateAsync: criar, isPending: false }),
  useSetCampaignStatus: () => ({ mutateAsync: mudarCampanha, isPending: false }),
  useSaveVoiceAgent: () => ({ mutateAsync: salvarAgente, isPending: false }),
}));

function numero(extra: Partial<PhoneNumber>): PhoneNumber {
  return {
    id: "n1", e164: "+554830000001", label: "Comercial", status: "active", elevenlabs_phone_number_id: "el1",
    inbound_behavior: "ai_answer", outbound_enabled: true, metadata: {}, capabilities: {}, created_at: "2026-11-01T12:00:00Z",
    forward_to: null, org_id: "o1", provider: "twilio", twilio_sid: "PN1", updated_at: "2026-11-01T12:00:00Z",
    ...extra,
  };
}

const PRONTO = numero({});
const SEM_AGENTE = numero({
  id: "n2", e164: "+554830000002", label: null, status: "error", elevenlabs_phone_number_id: null, metadata: { error: "Falhou no ElevenLabs" },
});

function status(extra: Partial<VoiceStatus> = {}): VoiceStatus {
  return {
    agent: {
      org_id: "o1", elevenlabs_agent_id: "ag1", voice_id: null, first_message: "Oi", language: "pt", max_duration_seconds: 600,
      prompt_extra: null, synced_at: "2026-11-12T17:05:00Z", last_error: null, updated_at: "2026-11-12T17:05:00Z",
    },
    numbers: [PRONTO, SEM_AGENTE],
    credentials: { ok: true },
    webhook_url: "https://exemplo",
    ...extra,
  };
}

const LIGACAO = {
  id: "c1", contact_id: "ct1", contacts: { first_name: "Ana", last_name: "Souza" }, direction: "outbound", status: "completed",
  created_at: "2026-11-12T17:05:00Z", duration_seconds: 130, summary: "Marcou reunião para terça.",
  classification: { category: "scheduled" }, recording_path: "o1/c1.mp3",
  transcript: [{ role: "agent", message: "Oi, Ana!" }, { role: "user", message: "Oi, pode falar." }],
  from_number: "+554830000001", to_number: "+5548999990000",
} as unknown as Call;

const CAMPANHA = {
  id: "cp1", name: "Evento de sábado", instruction: null, status: "running", total: 40, placed: 12, completed: 10, failed: 2,
  created_at: "2026-11-12T17:05:00Z",
} as unknown as VoiceCampaign;

function Endereco() {
  const { search } = useLocation();
  return <p data-testid="endereco">{search}</p>;
}

function montar(busca = "") {
  const router = createMemoryRouter(
    [{ path: "/voz", element: <><VozPage /><Endereco /></> }, { path: "*", element: <Endereco /> }],
    { initialEntries: [`/voz${busca}`] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  vi.clearAllMocks();
  estado.admin = true;
  estado.status = status();
  estado.ligacoes = [];
  estado.campanhas = [];
  estado.contatos = [];
  acao.mockResolvedValue({ ok: true });
});

describe("formato da Voz", () => {
  it("o número como se lê, do Brasil; os de fora ficam como vieram", () => {
    expect(numeroLegivel("+551140028922")).toBe("+55 11 4002-8922");
    expect(numeroLegivel("+5548999990000")).toBe("+55 48 99999-0000");
    expect(numeroLegivel("+14155550100")).toBe("+14155550100");
  });

  it("duração legível", () => {
    expect(duracaoLegivel(45)).toBe("45 s");
    expect(duracaoLegivel(130)).toBe("2 min 10 s");
    expect(duracaoLegivel(180)).toBe("3 min");
    expect(duracaoLegivel(3900)).toBe("1 h 5 min");
    expect(duracaoLegivel(null)).toBe("");
    expect(duracaoLegivel(0)).toBe("");
  });

  it("data curta e hora de Brasília", () => {
    expect(dataEHora("2026-11-12T17:05:00Z", "2026-11-20")).toBe("12 de nov. às 14:05");
    expect(dataEHora("2025-01-15T12:00:00Z", "2026-11-20")).toBe("15 de jan. de 2025 às 09:00");
  });

  it("seção do endereço: valor estranho cai nas ligações", () => {
    expect(secaoDoEndereco("numeros")).toBe("numeros");
    expect(secaoDoEndereco("xyz")).toBe("ligacoes");
    expect(secaoDoEndereco(null)).toBe("ligacoes");
  });

  it("resumo do cabeçalho: estado, nunca instrução", () => {
    expect(resumoDaVoz(status())).toBe("1 número pronto · agente pronto");
    expect(resumoDaVoz(status({ numbers: [PRONTO, numero({ id: "n3" })] }))).toBe("2 números prontos · agente pronto");
    expect(resumoDaVoz(status({ numbers: [SEM_AGENTE] }))).toBe("Falta conectar um número");
    expect(resumoDaVoz(status({ credentials: { ok: false } }))).toBe("Faltam as credenciais");
    const semSync = status();
    semSync.agent = { ...semSync.agent, elevenlabs_agent_id: null };
    expect(resumoDaVoz(semSync)).toBe("1 número pronto · agente não sincronizado");
  });

  it("andamento da campanha", () => {
    expect(andamentoDaCampanha(CAMPANHA)).toBe("12 de 40 ligadas · 10 concluídas · 2 falhas");
    expect(andamentoDaCampanha({ ...CAMPANHA, placed: 0, completed: 0, failed: 0 })).toBe("40 contatos · começa em até um minuto");
  });
});

describe("Voz: cabeçalho e seções", () => {
  it("título Voz com o resumo de estado, sem o parágrafo longo de antes", () => {
    montar();
    expect(screen.getByRole("heading", { level: 1, name: "Voz" })).toBeInTheDocument();
    expect(screen.getByText("1 número pronto · agente pronto")).toBeInTheDocument();
    expect(screen.queryByText(/com o mesmo perfil, base de conhecimento/)).toBeNull();
  });

  it("as 4 seções no seletor, com os testids nos itens; ligações é o padrão", () => {
    montar();
    const grupo = screen.getByRole("radiogroup", { name: "Seções da voz" });
    const opcoes = within(grupo).getAllByRole("radio");
    expect(opcoes.map((o) => o.textContent)).toEqual(["Ligações", "Números", "Agente de voz", "Campanhas"]);
    expect(opcoes.map((o) => o.getAttribute("data-testid"))).toEqual([
      "voz-tab-ligacoes", "voz-tab-numeros", "voz-tab-agente", "voz-tab-campanhas",
    ]);
    expect(screen.getByTestId("voz-tab-ligacoes")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("voz-ligacoes")).toBeInTheDocument();
  });

  it("abre na seção do endereço, e valor estranho cai nas ligações", () => {
    montar("?secao=numeros");
    expect(screen.getByTestId("voz-tab-numeros")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("voz-numeros")).toBeInTheDocument();
  });

  it("valor estranho no endereço mostra as ligações", () => {
    montar("?secao=xyz");
    expect(screen.getByTestId("voz-tab-ligacoes")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("voz-ligacoes")).toBeInTheDocument();
  });

  it("trocar de seção grava no endereço sem criar passo no histórico", async () => {
    const router = montar("?x=1");
    act(() => {
      fireEvent.click(screen.getByTestId("voz-tab-campanhas"));
    });
    await waitFor(() => expect(screen.getByTestId("endereco")).toHaveTextContent("?x=1&secao=campanhas"));
    expect(router.state.historyAction).toBe("REPLACE");
    expect(screen.getByTestId("voz-campanhas")).toBeInTheDocument();
  });
});

describe("Voz: antes de estar pronta", () => {
  it("sem credencial: o estado vazio leva às integrações, sem o seletor", () => {
    estado.status = status({ credentials: { ok: false }, numbers: [] });
    montar();
    expect(screen.getByText("Faltam as credenciais")).toBeInTheDocument();
    expect(screen.getByTestId("voz-abrir-integracoes")).toHaveAttribute("href", "/settings/integrations?integration=twilio");
    expect(screen.queryByTestId("voz-tab-ligacoes")).toBeNull();
  });

  it("sem número: importar e comprar, com o Conectar travado sem número digitado", () => {
    estado.status = status({ numbers: [SEM_AGENTE] });
    montar();
    expect(screen.getByText("Falta conectar um número", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByTestId("voz-conectar-numero")).toBeInTheDocument();
    expect(screen.queryByTestId("voz-tab-ligacoes")).toBeNull();
    expect(screen.getByTestId("voz-importar")).toBeDisabled();
    expect(screen.getByRole("link", { name: /Rever credenciais/ })).toBeInTheDocument();
    expect(screen.getByLabelText("DDD")).toBeInTheDocument();
    expect(screen.getByLabelText("Contém")).toBeInTheDocument();
  });

  it("importar não avisa sucesso (a tela completa abre) e o erro diz o que falhou", async () => {
    estado.status = status({ numbers: [SEM_AGENTE] });
    montar();
    fireEvent.change(screen.getByTestId("voz-importar-numero"), { target: { value: "+5548999990000" } });
    fireEvent.click(screen.getByTestId("voz-importar"));
    await waitFor(() => expect(acao).toHaveBeenCalledWith({ action: "numbers_import", phone_number: "+5548999990000" }));
    expect(toast.success).not.toHaveBeenCalled();

    acao.mockRejectedValueOnce(new Error("Esse número não está na sua conta Twilio."));
    fireEvent.change(screen.getByTestId("voz-importar-numero"), { target: { value: "+5548999990001" } });
    fireEvent.click(screen.getByTestId("voz-importar"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Não foi possível importar o número.", {
        description: "Esse número não está na sua conta Twilio.",
      }),
    );
  });
});

describe("Voz: comprar número pede confirmação", () => {
  async function buscar() {
    acao.mockImplementation(async (body: { action: string }) =>
      body.action === "numbers_search"
        ? { ok: true, numbers: [{ phone_number: "+554830009999", friendly_name: "(48) 3000-9999", locality: "Florianópolis" }] }
        : { ok: true, phone_number_id: "n9" },
    );
    montar("?secao=numeros");
    fireEvent.click(screen.getByTestId("voz-buscar-numeros"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Comprar (48) 3000-9999" })).toBeInTheDocument());
    expect(acao).toHaveBeenCalledWith({ action: "numbers_search", country: "BR", area_code: "48", contains: "" });
    // A busca mostra o resultado: sem aviso.
    expect(toast.success).not.toHaveBeenCalled();
  }

  it("sem confirmar, a compra não é chamada", async () => {
    await buscar();
    fireEvent.click(screen.getByRole("button", { name: "Comprar (48) 3000-9999" }));
    const janela = await screen.findByRole("alertdialog");
    expect(within(janela).getByText("Comprar este número?")).toBeInTheDocument();
    expect(janela).toHaveTextContent("(48) 3000-9999, Florianópolis. A compra é cobrada na sua conta do Twilio.");
    fireEvent.click(within(janela).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(acao).not.toHaveBeenCalledWith(expect.objectContaining({ action: "numbers_buy" }));
  });

  it("confirmando, compra o número certo, sem aviso de sucesso", async () => {
    await buscar();
    fireEvent.click(screen.getByRole("button", { name: "Comprar (48) 3000-9999" }));
    const janela = await screen.findByRole("alertdialog");
    fireEvent.click(within(janela).getByRole("button", { name: "Comprar número" }));
    await waitFor(() => expect(acao).toHaveBeenCalledWith({ action: "numbers_buy", phone_number: "+554830009999" }));
    // Comprado sai da lista de números livres.
    await waitFor(() => expect(screen.queryByRole("button", { name: "Comprar (48) 3000-9999" })).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("Voz: números", () => {
  function abrirMenu(e164: string) {
    const linha = screen.getByTestId(`voz-numero-${e164}`);
    fireEvent.keyDown(within(linha).getByTestId("voz-numero-acoes"), { key: "Enter" });
  }

  it("a tabela mostra o estado de cada número", () => {
    montar("?secao=numeros");
    expect(within(screen.getByTestId("voz-numero-+554830000001")).getByText("Pronto")).toBeInTheDocument();
    const outra = screen.getByTestId("voz-numero-+554830000002");
    expect(within(outra).getByText("Não conectado ao agente")).toBeInTheDocument();
    expect(within(outra).getByText("Falhou no ElevenLabs")).toBeInTheDocument();
    expect(screen.getByTestId("voz-gerenciar-credenciais")).toHaveAttribute("href", "/settings/integrations?integration=twilio");
  });

  it("remover: sem confirmar não chama; confirmando, remove o número certo sem aviso", async () => {
    montar("?secao=numeros");
    abrirMenu("+554830000002");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remover número" }));
    const janela = await screen.findByRole("alertdialog");
    expect(within(janela).getByText("Remover este número?")).toBeInTheDocument();
    expect(janela).toHaveTextContent("Ele sai do agente de voz e do CRM. Continua na sua conta do Twilio.");
    fireEvent.click(within(janela).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(acao).not.toHaveBeenCalled();

    abrirMenu("+554830000002");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remover número" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remover número" }));
    await waitFor(() => expect(acao).toHaveBeenCalledWith({ action: "number_release", phone_number_id: "n2" }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("conectar ao agente só aparece no número que falta", async () => {
    montar("?secao=numeros");
    abrirMenu("+554830000001");
    await screen.findByRole("menuitem", { name: "Remover número" });
    expect(screen.queryByRole("menuitem", { name: "Conectar ao agente" })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    abrirMenu("+554830000002");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Conectar ao agente" }));
    await waitFor(() => expect(acao).toHaveBeenCalledWith({ action: "number_update", phone_number_id: "n2", reconnect: true }));
  });

  it("ligações recebidas e faz ligações salvam sem aviso; o erro diz o que falhou", async () => {
    montar("?secao=numeros");
    fireEvent.change(screen.getByLabelText("Ligações recebidas em +55 48 3000-0001"), { target: { value: "voicemail" } });
    await waitFor(() =>
      expect(acao).toHaveBeenCalledWith({ action: "number_update", phone_number_id: "n1", inbound_behavior: "voicemail" }),
    );
    fireEvent.click(screen.getByRole("switch", { name: "Faz ligações por +55 48 3000-0001" }));
    await waitFor(() =>
      expect(acao).toHaveBeenCalledWith({ action: "number_update", phone_number_id: "n1", outbound_enabled: false }),
    );
    expect(toast.success).not.toHaveBeenCalled();

    acao.mockRejectedValueOnce(new Error("Não deu para salvar o número agora."));
    fireEvent.click(screen.getByRole("switch", { name: "Faz ligações por +55 48 3000-0001" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Não foi possível mudar as ligações feitas.", {
        description: "Não deu para salvar o número agora.",
      }),
    );
  });

  it("quem não é admin vê os números sem controles nem menu", () => {
    estado.admin = false;
    montar("?secao=numeros");
    expect(screen.queryByTestId("voz-numero-acoes")).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByTestId("voz-importar")).toBeNull();
  });
});

describe("Voz: agente", () => {
  it("sincronizar mantém o aviso: nada muda à vista", async () => {
    montar("?secao=agente");
    expect(screen.getByTestId("voz-agente-status")).toHaveTextContent(/Sincronizado em 12 de nov\..* às 14:05/);
    fireEvent.click(screen.getByTestId("voz-agente-sync"));
    await waitFor(() => expect(acao).toHaveBeenCalledWith({ action: "agent_sync" }));
    expect(toast.success).toHaveBeenCalledWith("Agente sincronizado no ElevenLabs.");
  });

  it("salvar manda o formulário e avisa que falta sincronizar", async () => {
    salvarAgente.mockResolvedValue(undefined);
    montar("?secao=agente");
    fireEvent.change(screen.getByTestId("voz-agente-abertura"), { target: { value: "Olá!" } });
    fireEvent.click(screen.getByTestId("voz-agente-salvar"));
    await waitFor(() =>
      expect(salvarAgente).toHaveBeenCalledWith({ voice_id: null, first_message: "Olá!", max_duration_seconds: 600, prompt_extra: null }),
    );
    expect(toast.success).toHaveBeenCalledWith("Agente salvo. Sincronize para valer nas ligações.");
  });
});

describe("Voz: ligações", () => {
  it("a linha mostra data com hora, duração legível, situação e resultado", () => {
    estado.ligacoes = [LIGACAO];
    montar();
    const linha = screen.getByTestId("voz-ligacao-c1");
    expect(linha).toHaveTextContent(/12 de nov\..* às 14:05/);
    expect(linha).toHaveTextContent("2 min 10 s");
    expect(within(linha).getByText("Concluída")).toBeInTheDocument();
    expect(within(linha).getByText("Reunião marcada")).toBeInTheDocument();
  });

  it("abrir a linha mostra resumo, transcrição e gravação", async () => {
    estado.ligacoes = [LIGACAO];
    montar();
    fireEvent.click(within(screen.getByTestId("voz-ligacao-c1")).getByRole("button", { name: /^Ana Souza/ }));
    const janela = await screen.findByRole("dialog");
    expect(within(janela).getByText("Marcou reunião para terça.")).toBeInTheDocument();
    expect(within(janela).getByTestId("voz-transcricao")).toHaveTextContent("IA: Oi, Ana!");
    expect(within(janela).getByRole("button", { name: "Ouvir gravação" })).toBeInTheDocument();
    expect(within(janela).getByRole("link", { name: /Abrir a ficha/ })).toHaveAttribute("href", "/contacts/ct1");
  });

  it("ligar chama a IA com o contato, sem aviso de sucesso (a ligação aparece na lista)", async () => {
    estado.contatos = [{ id: "ct1", first_name: "Ana", last_name: "Souza", email: null }];
    acao.mockResolvedValue({ ok: true, call_id: "c9" });
    montar();
    expect(screen.getByTestId("voz-ligar")).toBeDisabled();
    fireEvent.change(screen.getByTestId("voz-ligar-contato"), { target: { value: "ct1" } });
    fireEvent.change(screen.getByLabelText("Motivo da ligação (opcional)"), { target: { value: "Confirmar a reunião" } });
    fireEvent.click(screen.getByTestId("voz-ligar"));
    await waitFor(() =>
      expect(acao).toHaveBeenCalledWith({ action: "call_outbound", contact_id: "ct1", instruction: "Confirmar a reunião" }),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("encerrar a ligação em andamento pelo menu", async () => {
    estado.ligacoes = [{ ...LIGACAO, id: "c2", status: "in_progress" } as Call];
    montar();
    fireEvent.keyDown(within(screen.getByTestId("voz-ligacao-c2")).getByTestId("voz-ligacao-acoes"), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Encerrar ligação" }));
    await waitFor(() => expect(acao).toHaveBeenCalledWith({ action: "call_cancel", call_id: "c2" }));
  });
});

describe("Voz: campanhas", () => {
  it("criar manda os contatos escolhidos, sem aviso de sucesso", async () => {
    estado.contatos = [{ id: "ct1", first_name: "Ana", last_name: "Souza", email: null }];
    criar.mockResolvedValue("cp9");
    montar("?secao=campanhas");
    fireEvent.change(screen.getByTestId("voz-campanha-nome"), { target: { value: "Evento" } });
    expect(screen.getByTestId("voz-campanha-criar")).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Ana Souza" }));
    expect(screen.getByText("(1 escolhido)")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("voz-campanha-criar"));
    await waitFor(() =>
      expect(criar).toHaveBeenCalledWith({ name: "Evento", instruction: "", phone_number_id: null, contact_ids: ["ct1"], max_concurrent: 2 }),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("pausar pelo menu; cancelar pede confirmação", async () => {
    estado.campanhas = [CAMPANHA];
    montar("?secao=campanhas");
    const linha = screen.getByTestId("voz-campanha-cp1");
    expect(linha).toHaveTextContent("12 de 40 ligadas · 10 concluídas · 2 falhas");
    expect(within(linha).getByText("Em andamento")).toBeInTheDocument();

    fireEvent.keyDown(within(linha).getByTestId("voz-campanha-acoes"), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Pausar campanha" }));
    await waitFor(() => expect(mudarCampanha).toHaveBeenCalledWith({ id: "cp1", status: "paused" }));

    fireEvent.keyDown(within(linha).getByTestId("voz-campanha-acoes"), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Cancelar campanha" }));
    const janela = await screen.findByRole("alertdialog");
    expect(mudarCampanha).not.toHaveBeenCalledWith({ id: "cp1", status: "canceled" });
    fireEvent.click(within(janela).getByRole("button", { name: "Cancelar campanha" }));
    await waitFor(() => expect(mudarCampanha).toHaveBeenCalledWith({ id: "cp1", status: "canceled" }));
  });

  it("campanha pausada oferece retomar", async () => {
    estado.campanhas = [{ ...CAMPANHA, status: "paused" } as VoiceCampaign];
    montar("?secao=campanhas");
    const linha = screen.getByTestId("voz-campanha-cp1");
    expect(within(linha).getByText("Pausada")).toBeInTheDocument();
    fireEvent.keyDown(within(linha).getByTestId("voz-campanha-acoes"), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Retomar campanha" }));
    await waitFor(() => expect(mudarCampanha).toHaveBeenCalledWith({ id: "cp1", status: "running" }));
  });
});
