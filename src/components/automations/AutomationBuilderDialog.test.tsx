import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Automation } from "@/hooks/useAutomations";

/**
 * O construtor de automação (INT-24): a etapa da condição numa lista com o nome do funil
 * (gravando o mesmo id de antes) e nenhuma ação salva sem o que ela precisa, com o erro
 * no campo e o foco no primeiro campo com erro. A abordagem da IA segue opcional. Salvar
 * não avisa: a lista destaca a linha. "Criar tarefa" e as etapas de "Mover negócio" com o
 * nome do funil. (A dica do número e o foco no gatilho de verdade do Select estão em
 * AutomationBuilderDialog.leitorDeTela.test.tsx, sem o Select de teste.)
 */
const banco = vi.hoisted(() => ({ salvar: vi.fn() }));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useAutomations", async (original) => ({
  ...(await original<typeof import("@/hooks/useAutomations")>()),
  useSaveAutomation: () => ({ mutateAsync: banco.salvar, isPending: false }),
}));
vi.mock("@/hooks/useEmailTemplates", () => ({ useEmailTemplates: () => ({ data: [{ id: "tpl-1", name: "Boas-vindas" }] }) }));
vi.mock("@/hooks/useEmailSequences", () => ({ useEmailSequences: () => ({ data: [{ id: "seq-1", name: "Nutrição" }] }) }));
vi.mock("@/hooks/useTags", () => ({ useTags: () => ({ data: [{ id: "tag-1", name: "Quente" }] }) }));
// As etapas do funil padrão (o "Mover negócio de etapa" segue só com elas).
vi.mock("@/hooks/useDeals", () => ({
  useStages: () => ({
    data: [
      { id: "st-1", name: "Proposta", pipeline_id: "f-1", order: 0 },
      { id: "st-2", name: "Negociação", pipeline_id: "f-1", order: 1 },
    ],
  }),
}));
vi.mock("@/hooks/useCaptureForms", () => ({
  useCaptureFormTargets: () => ({
    data: {
      pipelines: [
        { id: "f-1", name: "Funil de vendas", is_default: true },
        { id: "f-2", name: "Pós-venda", is_default: false },
      ],
      stages: [
        { id: "st-3", name: "Contrato", pipeline_id: "f-2", order: 0 },
        { id: "st-2", name: "Negociação", pipeline_id: "f-1", order: 1 },
        { id: "st-1", name: "Proposta", pipeline_id: "f-1", order: 0 },
      ],
    },
  }),
}));
vi.mock("@/hooks/useWhatsAppConfig", () => ({ useWhatsAppSetup: () => ({ data: null }) }));
vi.mock("@/hooks/useChannelAccounts", () => ({
  podeIniciarConversa: () => true,
  rotuloDaConta: (c: { label: string }) => c.label,
  useChannelAccounts: () => ({ data: [] }),
}));
vi.mock("@/hooks/useContactSources", () => ({ rotuloOrigem: (o: string) => o, useContactSources: () => ({ data: [] }) }));

import { AutomationBuilderDialog } from "./AutomationBuilderDialog";

const aoSalvar = vi.fn();
const aoMudar = vi.fn();

function abrir(automation: Partial<Automation> | null = null) {
  return render(
    <AutomationBuilderDialog open onOpenChange={aoMudar} automation={automation as Automation | null} aoSalvar={aoSalvar} />,
  );
}

const janela = () => screen.getByRole("dialog");
const escolher = (rotulo: string, valor: string) =>
  fireEvent.change(within(janela()).getByLabelText(rotulo), { target: { value: valor } });
const criar = async () => {
  await act(async () => {
    fireEvent.click(within(janela()).getByRole("button", { name: "Criar automação" }));
  });
};
const erroDe = (id: string) => document.getElementById(`${id}-erro`)?.textContent ?? null;

beforeEach(() => {
  banco.salvar.mockReset().mockResolvedValue(undefined);
  avisos.success.mockReset();
  avisos.error.mockReset();
  aoSalvar.mockReset();
  aoMudar.mockReset();
});

describe("a condição de etapa", () => {
  it("é uma lista com o nome da etapa e do funil, por funil e por ordem, e grava o mesmo id", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Etapa de negociação" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar condição" }));
    escolher("Campo", "stage_id");
    const etapa = within(janela()).getByLabelText("Etapa") as HTMLSelectElement;
    expect(Array.from(etapa.options).map((o) => o.textContent)).toEqual([
      "Proposta · Funil de vendas",
      "Negociação · Funil de vendas",
      "Contrato · Pós-venda",
    ]);
    // Nada de digitar o id: não há campo de texto para o valor da etapa.
    expect(within(janela()).queryByLabelText("Valor")).not.toBeInTheDocument();
    escolher("Etapa", "st-2");

    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    escolher("Modelo de e-mail", "tpl-1");
    await criar();

    expect(banco.salvar).toHaveBeenCalledWith(
      expect.objectContaining({
        conditions: [{ field: "stage_id", op: "eq", value: "st-2" }],
        actions: [{ type: "send_email", params: { template_id: "tpl-1" } }],
      }),
    );
  });

  it("o campo se chama Etapa, sem o (id)", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar condição" }));
    const campo = within(janela()).getByLabelText("Campo") as HTMLSelectElement;
    const nomes = Array.from(campo.options).map((o) => o.textContent);
    expect(nomes).toContain("Etapa");
    expect(nomes.join(" ")).not.toMatch(/\(id\)/);
  });

  it("uma etapa que saiu do funil continua escolhida, com o aviso, e o id não muda ao salvar", async () => {
    abrir({
      id: "a-1",
      name: "Antiga",
      description: null,
      trigger: { type: "deal_stage_changed" },
      conditions: [{ field: "stage_id", op: "eq", value: "st-velha" }],
      actions: [{ type: "create_activity", params: { title: "Ligar" } }],
    } as unknown as Partial<Automation>);
    const etapa = within(janela()).getByLabelText("Etapa") as HTMLSelectElement;
    expect(etapa.value).toBe("st-velha");
    expect(etapa.selectedOptions[0].textContent).toBe("Etapa que não existe mais");
    await act(async () => {
      fireEvent.click(within(janela()).getByRole("button", { name: "Salvar" }));
    });
    expect(banco.salvar).toHaveBeenCalledWith(
      expect.objectContaining({ id: "a-1", conditions: [{ field: "stage_id", op: "eq", value: "st-velha" }] }),
    );
    expect(aoSalvar).toHaveBeenCalledWith({ id: "a-1", nome: "Antiga" });
  });
});

describe("não salva ação incompleta", () => {
  it.each([
    ["send_email", "acao-param-0", "Escolha o modelo de e-mail."],
    ["create_activity", "acao-param-0", "Escreva o título da tarefa."],
    ["move_deal", "acao-param-0", "Escolha a etapa."],
    ["add_tag", "acao-param-0", "Escolha a tag."],
    ["notify_agent", "acao-param-0", "Escreva a mensagem do aviso."],
    ["start_sequence", "acao-param-0", "Escolha a sequência."],
    ["send_whatsapp", "acao-param-0", "Escreva a mensagem."],
  ])("%s sem o parâmetro: o erro no campo e nada gravado", async (tipo, id, frase) => {
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Teste" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    escolher("Ação 1", tipo);
    await criar();
    expect(banco.salvar).not.toHaveBeenCalled();
    expect(erroDe(id)).toBe(frase);
    expect(document.getElementById(id)?.closest("[data-campo]")).toHaveAttribute("data-invalido");
  });

  it("o erro some quando o campo é preenchido, e aí salva", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Teste" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    escolher("Ação 1", "create_activity");
    await criar();
    const titulo = within(janela()).getByLabelText("Título da tarefa");
    expect(titulo).toHaveAttribute("aria-invalid", "true");
    expect(titulo).toHaveAttribute("aria-describedby", "acao-param-0-erro");
    fireEvent.change(titulo, { target: { value: "  Ligar para o cliente " } });
    expect(erroDe("acao-param-0")).toBeNull();
    await criar();
    expect(banco.salvar).toHaveBeenCalledWith(
      expect.objectContaining({ actions: [{ type: "create_activity", params: { title: "  Ligar para o cliente " } }] }),
    );
  });

  it("só espaços não valem como mensagem", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Teste" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    escolher("Ação 1", "send_whatsapp");
    fireEvent.change(within(janela()).getByLabelText("Mensagem"), { target: { value: "   " } });
    await criar();
    expect(banco.salvar).not.toHaveBeenCalled();
    expect(erroDe("acao-param-0")).toBe("Escreva a mensagem.");
  });

  it("a abordagem da IA salva sem instrução: ela é opcional", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Abordagem" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    escolher("Ação 1", "ai_outreach");
    await criar();
    expect(banco.salvar).toHaveBeenCalledWith(expect.objectContaining({ actions: [{ type: "ai_outreach", params: {} }] }));
  });

  it("sem nome: o erro no campo Nome; sem ação: o erro no bloco das ações", async () => {
    abrir();
    await criar();
    expect(banco.salvar).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Nome")).toHaveAttribute("aria-invalid", "true");
    expect(erroDe("auto-name")).toBe("Informe o nome da automação.");
    expect(document.getElementById("auto-acoes-erro")).toHaveTextContent("Adicione ao menos uma ação.");
    expect(avisos.error).not.toHaveBeenCalled();
  });
});

describe("o foco vai ao primeiro campo com erro (quem usa o teclado chega nele)", () => {
  /** Clica em criar com o foco no botão, como o teclado e o mouse deixam: sem a regra, ele fica lá. */
  const criarPeloBotao = async () => {
    within(janela()).getByRole("button", { name: "Criar automação" }).focus();
    await criar();
  };

  it("sem nome: o foco volta ao Nome, o primeiro da janela", async () => {
    abrir();
    await criarPeloBotao();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Nome")));
  });

  it("com nome e a ação sem o título: o foco vai ao título da tarefa", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Teste" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    escolher("Ação 1", "create_activity");
    await criarPeloBotao();
    await waitFor(() => expect(document.activeElement).toBe(within(janela()).getByLabelText("Título da tarefa")));
  });

  it("com nome e a mensagem vazia: o foco vai à mensagem (o campo de texto longo)", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Teste" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    escolher("Ação 1", "send_whatsapp");
    await criarPeloBotao();
    await waitFor(() => expect(document.activeElement).toBe(within(janela()).getByLabelText("Mensagem")));
  });

  it("com nome e sem ação: o foco vai ao 'Adicionar ação', que leva o erro do bloco", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Teste" } });
    await criarPeloBotao();
    const adicionar = within(janela()).getByRole("button", { name: "Adicionar ação" });
    await waitFor(() => expect(document.activeElement).toBe(adicionar));
    expect(adicionar).toHaveAccessibleDescription("Adicione ao menos uma ação.");
  });
});

describe("as ações: os nomes da tela", () => {
  it("'Criar tarefa' (o dispatcher cria uma tarefa), gravando o mesmo create_activity", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Tarefa" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    const acao = within(janela()).getByLabelText("Ação 1") as HTMLSelectElement;
    const opcao = Array.from(acao.options).find((o) => o.value === "create_activity");
    expect(opcao?.textContent).toBe("Criar tarefa");
    expect(janela().textContent).not.toMatch(/Criar atividade/);
    escolher("Ação 1", "create_activity");
    fireEvent.change(within(janela()).getByLabelText("Título da tarefa"), { target: { value: "Ligar" } });
    await criar();
    expect(banco.salvar).toHaveBeenCalledWith(
      expect.objectContaining({ actions: [{ type: "create_activity", params: { title: "Ligar" } }] }),
    );
  });

  it("'Mover negócio de etapa': só as etapas do funil padrão, cada uma com o nome do funil, gravando o id", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Mover" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    escolher("Ação 1", "move_deal");
    const etapa = within(janela()).getByLabelText("Etapa") as HTMLSelectElement;
    expect(Array.from(etapa.options).map((o) => o.textContent)).toEqual([
      "Proposta · Funil de vendas",
      "Negociação · Funil de vendas",
    ]);
    escolher("Etapa", "st-2");
    await criar();
    expect(banco.salvar).toHaveBeenCalledWith(
      expect.objectContaining({ actions: [{ type: "move_deal", params: { stage_id: "st-2" } }] }),
    );
  });
});

describe("salvar e os textos", () => {
  it("salvar não avisa: a lista recebe o nome para destacar a linha, e a janela fecha", async () => {
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "  Boas-vindas  " } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    escolher("Modelo de e-mail", "tpl-1");
    await criar();
    expect(aoSalvar).toHaveBeenCalledWith({ id: undefined, nome: "Boas-vindas" });
    expect(aoMudar).toHaveBeenCalledWith(false);
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("a falha ao gravar avisa e a janela fica aberta", async () => {
    banco.salvar.mockRejectedValue(new Error("Sem conexão."));
    abrir();
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Teste" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    escolher("Modelo de e-mail", "tpl-1");
    await criar();
    expect(avisos.error).toHaveBeenCalledWith("Sem conexão.");
    expect(aoMudar).not.toHaveBeenCalled();
    expect(aoSalvar).not.toHaveBeenCalled();
  });

  it("sem condições: a frase em português da tela, sem travessão; e-mail com hífen nas ações", () => {
    abrir();
    expect(janela()).toHaveTextContent("Sem condições: roda sempre que o gatilho acontecer.");
    fireEvent.click(screen.getByRole("button", { name: "Adicionar ação" }));
    const acao = within(janela()).getByLabelText("Ação 1") as HTMLSelectElement;
    const nomes = Array.from(acao.options).map((o) => o.textContent).join(" | ");
    expect(nomes).toContain("Enviar e-mail");
    expect(nomes).toContain("Notificar atendente");
    expect(nomes).not.toMatch(/\bemail\b/i);
    expect(janela().textContent).not.toMatch(/[—–]/);
  });
});
