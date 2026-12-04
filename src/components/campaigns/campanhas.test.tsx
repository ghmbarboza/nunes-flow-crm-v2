import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import { bloco, lerCss } from "@/test/css";

/**
 * As peças de Campanhas: a janela da campanha (campos do kit, o provedor em rádio, os
 * textos sem travessão, o aviso pela regra de Vendas e o que é gravado igual a antes), a
 * janela do modelo (campos do kit e a validação no campo), os modelos do WhatsApp na Tabela
 * e os rascunhos com o "Enviar para aprovação" à vista e o apagar no menu, com confirmação.
 */

const banco = vi.hoisted(() => ({
  setup: { temProvedorOficial: true } as Record<string, unknown>,
  modelos: undefined as undefined | { provider: string; templates: unknown[] },
  modelosCarregando: false,
  modelosErro: null as unknown,
  rascunhos: [] as unknown[],
  criarCampanha: vi.fn(),
  criarModelo: vi.fn(),
  enviarRascunho: vi.fn(),
  enviandoRascunho: null as null | { id: string },
  apagarRascunho: vi.fn(),
  alcance: 7 as number | undefined,
}));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useTags", () => ({ useTags: () => ({ data: [{ id: "t1", name: "Clientes" }] }) }));
vi.mock("@/hooks/useWhatsAppConfig", () => ({ useWhatsAppSetup: () => ({ data: banco.setup }) }));
vi.mock("@/hooks/useCampaigns", () => ({
  useAudiencePreview: () => ({ data: banco.alcance, isLoading: false }),
  useCreateCampaign: () => ({ mutateAsync: banco.criarCampanha, isPending: false }),
}));
vi.mock("@/hooks/useMessageTemplates", () => ({
  TEMPLATE_STATUS_LABEL: { APPROVED: "Aprovado", PENDING: "Em revisão", REJECTED: "Rejeitado" },
  TEMPLATE_CATEGORY_LABEL: { MARKETING: "Marketing", UTILITY: "Utilidade", AUTHENTICATION: "Autenticação" },
  useMessageTemplates: () => ({
    data: banco.modelos,
    isLoading: banco.modelosCarregando,
    error: banco.modelosErro,
    refetch: vi.fn(),
    isFetching: false,
  }),
  useCreateMessageTemplate: () => ({ mutateAsync: banco.criarModelo, isPending: false }),
}));
vi.mock("@/hooks/useWhatsappTemplateDrafts", () => ({
  useWhatsappTemplateDrafts: () => ({ data: banco.rascunhos }),
  useSubmitTemplateDraft: () => ({
    mutateAsync: banco.enviarRascunho,
    isPending: !!banco.enviandoRascunho,
    variables: banco.enviandoRascunho ?? undefined,
  }),
  useDeleteTemplateDraft: () => ({ mutateAsync: banco.apagarRascunho, isPending: false }),
}));

import { CampaignFormDialog } from "./CampaignFormDialog";
import { TemplateDraftsList } from "./TemplateDraftsList";
import { TemplateFormDialog } from "./TemplateFormDialog";
import { TemplatesTab } from "./TemplatesTab";

const SO_META = { meta: true, zernio: false };
const SO_ZERNIO = { meta: false, zernio: true };

const RASCUNHO = {
  id: "r1", name: "boas_vindas", category: "UTILITY", language: "pt_BR", status: "draft",
  body_text: "Olá {{1}}!", error: null, example_params: ["Ana"],
};

async function escolherNoMenu(rotuloDoMenu: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: rotuloDoMenu }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

async function itensDoMenu(rotuloDoMenu: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: rotuloDoMenu }), { key: "Enter" });
  return (await screen.findAllByRole("menuitem")).map((i) => i.textContent);
}

const comRotas = (no: JSX.Element) => <MemoryRouter>{no}</MemoryRouter>;

// A Tabela vira lista abaixo de 900 px: o celular é a consulta que casa.
const matchMediaOriginal = window.matchMedia;
function noCelular() {
  window.matchMedia = ((query: string) => ({
    matches: query === "(max-width: 899px)",
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

beforeEach(() => {
  banco.setup = { temProvedorOficial: true };
  banco.modelos = { provider: "meta_official", templates: [] };
  banco.modelosCarregando = false;
  banco.modelosErro = null;
  banco.rascunhos = [];
  banco.alcance = 7;
  banco.criarCampanha = vi.fn().mockResolvedValue({ id: "nova", total: 7 });
  banco.criarModelo = vi.fn().mockResolvedValue({ name: "confirmacao", status: "PENDING" });
  banco.enviarRascunho = vi.fn().mockResolvedValue(undefined);
  banco.enviandoRascunho = null;
  banco.apagarRascunho = vi.fn().mockResolvedValue(undefined);
  avisos.success.mockReset();
  avisos.error.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  window.matchMedia = matchMediaOriginal;
});

/** Leva a janela da campanha até a revisão, com nome e mensagem. */
function irAteARevisao() {
  fireEvent.click(screen.getByRole("button", { name: "Avançar" })); // canal → público
  fireEvent.click(screen.getByRole("button", { name: "Avançar" })); // público → mensagem
  fireEvent.change(screen.getByLabelText("Nome da campanha"), { target: { value: "  Promo  " } });
  fireEvent.change(screen.getByLabelText("Mensagem"), { target: { value: "Olá {{nome}}" } });
  fireEvent.click(screen.getByRole("button", { name: "Avançar" })); // mensagem → agendamento
  fireEvent.click(screen.getByRole("button", { name: "Avançar" })); // agendamento → revisão
}

describe("CampaignFormDialog", () => {
  it("o canal é um CampoDeEscolha do kit e o provedor, um rádio com legenda; o passo sem travessão", () => {
    render(comRotas(<CampaignFormDialog open onOpenChange={vi.fn()} activeProviders={SO_META} />));
    expect(screen.getByText("Passo 1 de 5: Canal")).toBeInTheDocument();
    const canal = screen.getByLabelText("Canal");
    expect(canal.tagName).toBe("SELECT");
    expect(canal.className).toMatch(/gatilho/);
    const grupo = screen.getByRole("group", { name: "Enviar por" });
    expect(within(grupo).getByRole("radio", { name: "API Oficial (Meta)" })).toBeChecked();
    // O Zernio não está configurado: desligado, com o porquê ligado ao rádio.
    const zernio = within(grupo).getByRole("radio", { name: "Zernio" });
    expect(zernio).toBeDisabled();
    expect(zernio).toHaveAccessibleDescription("Zernio não configurado nesta organização.");
    expect(document.body.textContent).not.toMatch(/[–—]/);
  });

  it("não avança sem o nome: o motivo aparece e o Avançar trava", () => {
    render(comRotas(<CampaignFormDialog open onOpenChange={vi.fn()} activeProviders={SO_META} />));
    fireEvent.click(screen.getByRole("button", { name: "Avançar" }));
    fireEvent.click(screen.getByRole("button", { name: "Avançar" }));
    expect(screen.getByTestId("campanha-motivo")).toHaveTextContent("Informe o nome da campanha.");
    expect(screen.getByRole("button", { name: "Avançar" })).toBeDisabled();
    expect(screen.getByLabelText("Mensagem").tagName).toBe("TEXTAREA");
    expect(screen.getByLabelText("Modelo aprovado (opcional)").tagName).toBe("SELECT");
  });

  it("no Zernio o modelo é obrigatório, com a dica ligada ao campo e sem inglês", () => {
    render(comRotas(<CampaignFormDialog open onOpenChange={vi.fn()} activeProviders={SO_ZERNIO} />));
    fireEvent.click(screen.getByRole("button", { name: "Avançar" }));
    fireEvent.click(screen.getByRole("button", { name: "Avançar" }));
    fireEvent.change(screen.getByLabelText("Nome da campanha"), { target: { value: "Promo" } });
    fireEvent.change(screen.getByLabelText("Mensagem"), { target: { value: "Oi" } });
    expect(screen.getByLabelText("Modelo aprovado")).toBeInTheDocument();
    expect(screen.getByTestId("campanha-motivo")).toHaveTextContent("Campanhas de WhatsApp pelo Zernio exigem um modelo aprovado.");
    expect(document.body.textContent).not.toMatch(/template/i);
  });

  it("criar: grava o mesmo de antes e, com aoSalvar, não avisa (a lista destaca a linha)", async () => {
    const aoSalvar = vi.fn<(s: Salvo) => void>();
    const fechar = vi.fn();
    render(comRotas(<CampaignFormDialog open onOpenChange={fechar} activeProviders={SO_META} aoSalvar={aoSalvar} />));
    irAteARevisao();
    expect(within(screen.getByTestId("campanha-revisao")).getByText("Sem modelo")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Criar campanha" }));
    });
    expect(banco.criarCampanha).toHaveBeenCalledWith({
      name: "Promo",
      message_template: "Olá {{nome}}",
      audience_type: "all",
      source_tag_id: null,
      scheduled_at: null,
      channel: "whatsapp",
      provider: "meta_official",
      template_name: null,
      template_language: null,
    });
    expect(aoSalvar).toHaveBeenCalledWith(expect.objectContaining({ id: "nova", criado: true }));
    expect(avisos.success).not.toHaveBeenCalled();
    expect(fechar).toHaveBeenCalledWith(false);
  });

  it("criar sem aoSalvar: avisa com o número de destinatários", async () => {
    render(comRotas(<CampaignFormDialog open onOpenChange={vi.fn()} activeProviders={SO_META} />));
    irAteARevisao();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Criar campanha" }));
    });
    expect(avisos.success).toHaveBeenCalledWith("Campanha criada com 7 destinatários.");
  });
});

describe("TemplateFormDialog (modelo de WhatsApp)", () => {
  it("campos do kit; criar vazio mostra o erro no campo e não envia", async () => {
    render(<TemplateFormDialog open onOpenChange={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Novo modelo" })).toBeInTheDocument();
    expect(screen.getByLabelText("Categoria").className).toMatch(/gatilho/);
    fireEvent.click(screen.getByRole("button", { name: "Criar modelo" }));
    expect(await screen.findByText("Informe o nome do modelo.")).toBeInTheDocument();
    expect(screen.getByText("Escreva o texto do modelo.")).toBeInTheDocument();
    expect(screen.getByLabelText("Nome")).toHaveAttribute("aria-invalid", "true");
    expect(banco.criarModelo).not.toHaveBeenCalled();
    expect(avisos.error).not.toHaveBeenCalled();
  });

  it("pede o exemplo de cada variável no campo dela e grava o mesmo de antes", async () => {
    render(<TemplateFormDialog open onOpenChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Confirmacao" } });
    fireEvent.change(screen.getByLabelText("Texto"), { target: { value: "Olá {{1}}" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar modelo" }));
    expect(await screen.findByText("Informe um exemplo para {{1}}.")).toBeInTheDocument();
    expect(banco.criarModelo).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Exemplo para {{1}}"), { target: { value: " Maria " } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Criar modelo" }));
    });
    expect(banco.criarModelo).toHaveBeenCalledWith({
      name: "confirmacao",
      category: "UTILITY",
      language: "pt_BR",
      body_text: "Olá {{1}}",
      footer_text: undefined,
      example_params: ["Maria"],
    });
    // Fica: a revisão da Meta não aparece na lista na hora.
    expect(avisos.success).toHaveBeenCalledWith(
      'Modelo "confirmacao" enviado para a revisão da Meta, que pode levar até 24 horas.',
    );
  });

  it("nome inválido avisa no campo enquanto se digita", () => {
    render(<TemplateFormDialog open onOpenChange={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "1abc" } });
    expect(screen.getByLabelText("Nome")).toHaveAttribute("aria-invalid", "true");
  });
});

describe("TemplatesTab: os modelos do WhatsApp", () => {
  it("lista na Tabela, com a revisão em texto e a categoria em português", () => {
    banco.modelos = {
      provider: "meta_official",
      templates: [{ id: "1", name: "retomada", status: "APPROVED", category: "UTILITY", language: "pt_BR", body_text: "Oi", param_count: 0 }],
    };
    render(comRotas(<TemplatesTab />));
    const tabela = screen.getByRole("table", { name: "Modelos do WhatsApp" });
    expect(within(tabela).getByText("retomada")).toBeInTheDocument();
    expect(within(tabela).getByText("Aprovado")).toBeInTheDocument();
    expect(within(tabela).getByText("Utilidade")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Modelos do WhatsApp" })).toBeInTheDocument();
  });

  it("o título não diz 'aprovados': a lista traz também os em revisão e os rejeitados", () => {
    banco.modelos = {
      provider: "meta_official",
      templates: [
        { id: "1", name: "retomada", status: "APPROVED", category: "UTILITY", language: "pt_BR", body_text: "Oi", param_count: 0 },
        { id: "2", name: "oferta", status: "PENDING", category: "MARKETING", language: "pt_BR", body_text: "Oi", param_count: 0 },
        { id: "3", name: "cobranca", status: "REJECTED", category: "UTILITY", language: "pt_BR", body_text: "Oi", param_count: 0 },
      ],
    };
    render(comRotas(<TemplatesTab />));
    const tabela = screen.getByRole("table", { name: "Modelos do WhatsApp" });
    expect(within(tabela).getByText("Em revisão")).toBeInTheDocument();
    expect(within(tabela).getByText("Rejeitado")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /aprovados/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: /aprovados/i })).not.toBeInTheDocument();
  });

  it("o texto do modelo usa a classe dele (duas linhas, de 220 a 420 px), com o texto inteiro no title", () => {
    banco.modelos = {
      provider: "meta_official",
      templates: [{ id: "1", name: "retomada", status: "APPROVED", category: "UTILITY", language: "pt_BR", body_text: "Oi, tudo bem?", param_count: 0 }],
    };
    render(comRotas(<TemplatesTab />));
    const texto = within(screen.getByRole("table", { name: "Modelos do WhatsApp" })).getByText("Oi, tudo bem?");
    expect(texto.className).toMatch(/textoDoModelo/);
    expect(texto).toHaveAttribute("title", "Oi, tudo bem?");
  });

  it("'Novo modelo' abre a janela", () => {
    render(comRotas(<TemplatesTab />));
    fireEvent.click(screen.getByTestId("modelo-novo"));
    expect(screen.getByTestId("modelo-janela")).toBeInTheDocument();
  });

  it("erro ao ler da Meta: o Aviso com o motivo e o tentar de novo, dentro do error-state", () => {
    banco.modelos = undefined;
    banco.modelosErro = new Error("Token da Meta expirou.");
    render(comRotas(<TemplatesTab />));
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Token da Meta expirou.");
    expect(within(erro).getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });

  it("canal sem modelos: diz o porquê, sem 'Templates', compacto e sem o esboço de lista carregando", () => {
    banco.modelos = undefined;
    render(comRotas(<TemplatesTab />));
    const bloqueio = screen.getByTestId("modelos-sem-provedor");
    expect(bloqueio).toHaveTextContent("Modelos não valem para o seu canal");
    expect(document.body.textContent).not.toMatch(/template/i);
    expect(bloqueio.querySelector("[data-forma]")).toBeNull();
    expect(bloqueio.firstElementChild?.className).toMatch(/compacto/);
  });
});

describe("TemplateDraftsList: os rascunhos do kit", () => {
  it("na Tabela, com a categoria legível, o 'Enviar para aprovação' à vista e o menu da linha", async () => {
    banco.rascunhos = [RASCUNHO];
    render(<TemplateDraftsList />);
    expect(screen.getByTestId("template-drafts")).toBeInTheDocument();
    const linha = screen.getAllByTestId("template-draft-boas_vindas")[0];
    expect(within(linha).getByText("Utilidade")).toBeInTheDocument();
    expect(within(linha).queryByText("UTILITY")).not.toBeInTheDocument();
    const enviar = within(linha).getByRole("button", { name: "Enviar para aprovação o modelo boas_vindas" });
    expect(enviar).toHaveTextContent("Enviar para aprovação");
    expect(enviar.closest("td")).toHaveAttribute("data-coluna", "enviar");
    // No "..." fica só o apagar: a ação principal saiu dele.
    expect(await itensDoMenu("Ações para boas_vindas")).toEqual(["Apagar rascunho"]);
  });

  it("o texto do modelo sob o nome usa a classe do texto do modelo", () => {
    banco.rascunhos = [RASCUNHO];
    render(<TemplateDraftsList />);
    expect(screen.getByText("Olá {{1}}!").className).toMatch(/textoDoModelo/);
  });

  it("enviar para aprovação pelo botão da linha, sem aviso de sucesso (a situação muda na linha)", async () => {
    banco.rascunhos = [RASCUNHO];
    render(<TemplateDraftsList />);
    await act(async () => {
      fireEvent.click(screen.getByTestId("template-draft-enviar-boas_vindas"));
    });
    expect(banco.enviarRascunho).toHaveBeenCalledWith(RASCUNHO);
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("a falha ao enviar avisa", async () => {
    banco.rascunhos = [RASCUNHO];
    banco.enviarRascunho = vi.fn().mockRejectedValue(new Error("A Meta recusou o nome."));
    render(<TemplateDraftsList />);
    await act(async () => {
      fireEvent.click(screen.getByTestId("template-draft-enviar-boas_vindas"));
    });
    expect(avisos.error).toHaveBeenCalledWith("A Meta recusou o nome.");
  });

  it("sem provedor oficial, o botão trava (o topo diz o porquê); já enviado, não tem botão", () => {
    banco.setup = { temProvedorOficial: false };
    banco.rascunhos = [RASCUNHO, { ...RASCUNHO, id: "r2", name: "enviado", status: "submitted" }];
    render(<TemplateDraftsList />);
    expect(screen.getByTestId("template-draft-enviar-boas_vindas")).toBeDisabled();
    expect(screen.getByTestId("template-drafts")).toHaveTextContent("Para enviar para aprovação, conecte a API Oficial da Meta ou o Zernio.");
    expect(screen.queryByTestId("template-draft-enviar-enviado")).not.toBeInTheDocument();
  });

  it("enquanto um vai, ele gira e as outras linhas esperam", () => {
    banco.rascunhos = [RASCUNHO, { ...RASCUNHO, id: "r2", name: "lembrete" }];
    banco.enviandoRascunho = { id: "r1" };
    render(<TemplateDraftsList />);
    expect(screen.getByTestId("template-draft-enviar-boas_vindas")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("template-draft-enviar-boas_vindas")).not.toBeDisabled();
    expect(screen.getByTestId("template-draft-enviar-lembrete")).toBeDisabled();
  });

  it("no celular, o 'Enviar' fica no lado do item, sob a situação, com o mesmo nome para o leitor de tela", async () => {
    noCelular();
    banco.rascunhos = [RASCUNHO];
    render(<TemplateDraftsList />);
    const item = screen.getByRole("list", { name: "Rascunhos do kit inicial" });
    const enviar = within(item).getByRole("button", { name: "Enviar para aprovação o modelo boas_vindas" });
    expect(enviar).toHaveTextContent(/^Enviar$/);
    const lado = enviar.closest("[class*='ladoDaLinha']") as HTMLElement;
    expect(lado).not.toBeNull();
    expect(within(lado).getByText("Rascunho")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(enviar);
    });
    expect(banco.enviarRascunho).toHaveBeenCalledWith(RASCUNHO);
  });

  it("apagar pede confirmação: Voltar não apaga; confirmar apaga sem aviso de sucesso", async () => {
    banco.rascunhos = [RASCUNHO];
    render(<TemplateDraftsList />);
    await escolherNoMenu("Ações para boas_vindas", "Apagar rascunho");
    const pergunta = await screen.findByTestId("template-draft-apagar-confirmar");
    expect(within(pergunta).getByText("Apagar o rascunho boas_vindas?")).toBeInTheDocument();
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByTestId("template-draft-apagar-confirmar")).not.toBeInTheDocument());
    expect(banco.apagarRascunho).not.toHaveBeenCalled();

    await escolherNoMenu("Ações para boas_vindas", "Apagar rascunho");
    await act(async () => {
      fireEvent.click(await screen.findByTestId("template-draft-apagar-confirmar-sim"));
    });
    expect(banco.apagarRascunho).toHaveBeenCalledWith("r1");
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("apagar que falha: avisa e a pergunta fica aberta", async () => {
    banco.rascunhos = [RASCUNHO];
    banco.apagarRascunho = vi.fn().mockRejectedValue(new Error("Sem permissão."));
    render(<TemplateDraftsList />);
    await escolherNoMenu("Ações para boas_vindas", "Apagar rascunho");
    await act(async () => {
      fireEvent.click(await screen.findByTestId("template-draft-apagar-confirmar-sim"));
    });
    expect(avisos.error).toHaveBeenCalledWith("Sem permissão.");
    expect(screen.getByTestId("template-draft-apagar-confirmar")).toBeInTheDocument();
  });

});

describe("Campanhas.module.css", () => {
  const css = lerCss("components/campaigns/Campanhas.module.css");

  it("o texto do modelo quebra em até duas linhas, de 220 a 420 px (não empurra a tabela)", () => {
    const regra = bloco(css, ".textoDoModelo");
    expect(regra).toMatch(/white-space: normal;/);
    expect(regra).toMatch(/min-width: 220px;/);
    expect(regra).toMatch(/max-width: 420px;/);
    expect(regra).toMatch(/-webkit-line-clamp: 2;/);
  });

  it("a linha de apoio (o provedor sob o canal) não tem largura mínima: não alarga a coluna Canal", () => {
    const regra = bloco(css, ".celulaApoio");
    expect(regra).not.toMatch(/min-width/);
    expect(regra).not.toMatch(/line-clamp/);
  });

  it("o erro do rascunho quebra linha em vez de vazar por cima das outras colunas", () => {
    const regra = bloco(css, ".celulaErro");
    expect(regra).toMatch(/white-space: normal;/);
    expect(regra).toMatch(/overflow-wrap: anywhere;/);
  });

  it("no celular, a situação e a ação principal empilhadas no lado do item", () => {
    expect(bloco(css, ".ladoDaLinha")).toMatch(/justify-items: end;/);
  });
});
