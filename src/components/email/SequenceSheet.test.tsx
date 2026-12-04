import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SequenceWithCounts } from "@/hooks/useEmailSequences";

/**
 * A gaveta das etapas de uma sequência de e-mail, no acabamento: "Remover etapa" pergunta
 * no `Confirmar`; a falha ao salvar e ao remover avisa; os textos sem "(s)", sem inglês e sem
 * jargão; os campos do kit. O que é gravado é o mesmo de antes.
 */
type Etapa = { id: string; sequence_id: string; delay_days: number; template_id: string | null; order: number; template: null };
const banco = vi.hoisted(() => ({
  etapas: [] as Etapa[] | undefined,
  carregando: false,
  salvar: vi.fn(),
  remover: vi.fn(),
  inscrever: null as null | string,
}));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useEmailSequences", () => ({
  useSequenceSteps: () => ({ data: banco.etapas, isLoading: banco.carregando }),
  useSaveSequenceStep: () => ({ mutateAsync: banco.salvar, isPending: false }),
  useDeleteSequenceStep: () => ({ mutateAsync: banco.remover, isPending: false }),
}));
vi.mock("@/hooks/useEmailTemplates", () => ({
  useEmailTemplates: () => ({ data: [{ id: "tpl-1", name: "Boas-vindas" }, { id: "tpl-2", name: "Lembrete" }] }),
}));
// A janela de inscrever tem a dela: aqui só se ela abre para a sequência certa.
vi.mock("@/components/email/EnrollDialog", () => ({
  EnrollDialog: ({ sequenceId }: { sequenceId: string | null }) => {
    banco.inscrever = sequenceId;
    return null;
  },
}));

import { SequenceSheet } from "./SequenceSheet";

const SEQUENCIA = { id: "seq-1", name: "Nutrição", enrolledCount: 3, stepCount: 2, is_active: true } as unknown as SequenceWithCounts;
const etapa = (id: string, order: number, delay_days: number, template_id: string | null = null): Etapa => ({
  id, sequence_id: "seq-1", delay_days, template_id, order, template: null,
});

function abrir(sequencia: SequenceWithCounts = SEQUENCIA) {
  return render(<SequenceSheet sequence={sequencia} onOpenChange={vi.fn()} />);
}

beforeEach(() => {
  banco.etapas = [etapa("p-1", 0, 0, "tpl-1"), etapa("p-2", 1, 3)];
  banco.carregando = false;
  banco.salvar = vi.fn().mockResolvedValue(undefined);
  banco.remover = vi.fn().mockResolvedValue(undefined);
  banco.inscrever = null;
  avisos.success.mockReset();
  avisos.error.mockReset();
});

describe("SequenceSheet: os textos", () => {
  it("sem '(s)', sem inglês e sem jargão, com o plural certo", () => {
    abrir();
    const gaveta = screen.getByTestId("sequencia-gaveta");
    expect(gaveta).toHaveTextContent("3 contatos inscritos.");
    expect(gaveta).toHaveTextContent("Os e-mails saem em ordem, cada um depois dos dias marcados na etapa.");
    expect(gaveta.textContent).not.toMatch(/\(s\)|delay|template|\bemail\b|[—–]/i);
    expect(within(gaveta).getAllByLabelText("Enviar após (dias)")).toHaveLength(2);
    const modelo = within(gaveta).getAllByLabelText("Modelo de e-mail")[0] as HTMLSelectElement;
    expect(Array.from(modelo.options).map((o) => o.textContent)).toEqual(["Sem modelo", "Boas-vindas", "Lembrete"]);
  });

  it("um contato só: 'contato inscrito', no singular", () => {
    abrir({ ...SEQUENCIA, enrolledCount: 1 } as SequenceWithCounts);
    expect(screen.getByTestId("sequencia-gaveta")).toHaveTextContent("1 contato inscrito.");
  });

  it("o prazo diz de onde conta: a primeira, da inscrição; as outras, do e-mail anterior", () => {
    abrir();
    const [primeira, segunda] = screen.getAllByLabelText("Enviar após (dias)");
    expect(primeira).toHaveAccessibleDescription("Dias depois da inscrição. Com 0, sai na hora.");
    expect(segunda).toHaveAccessibleDescription("Dias depois do e-mail anterior.");
  });

  it("sem etapas: o vazio do kit, com o primeiro e-mail", () => {
    banco.etapas = [];
    abrir();
    expect(screen.getByRole("heading", { level: 4, name: "Nenhuma etapa ainda" })).toBeInTheDocument();
    expect(screen.getByText("Adicione o primeiro e-mail da sequência em Nova etapa.")).toBeInTheDocument();
  });

  it("carregando: o esqueleto do kit, anunciado", () => {
    banco.etapas = undefined;
    banco.carregando = true;
    abrir();
    expect(screen.getByRole("status")).toHaveTextContent("Carregando as etapas");
  });
});

describe("SequenceSheet: os campos do kit", () => {
  it("o prazo é o Campo, o modelo é o CampoDeEscolha (sem aria-label no gatilho) e os botões são do kit", () => {
    abrir();
    const [etapa1] = screen.getAllByTestId("sequencia-etapa");
    const dias = within(etapa1).getByLabelText("Enviar após (dias)");
    expect(dias.closest("[data-campo]")).not.toBeNull();
    expect(dias).toHaveValue(0);
    const modelo = within(etapa1).getByLabelText("Modelo de e-mail");
    expect(modelo.className).toMatch(/gatilho/);
    expect(modelo).not.toHaveAttribute("aria-label");
    expect(modelo).toHaveValue("tpl-1");
    expect(within(etapa1).getByRole("heading", { level: 4, name: "1ª etapa" })).toBeInTheDocument();
    expect(screen.getByTestId("sequencia-inscrever")).toHaveAttribute("data-variante", "contorno");
    expect(screen.getByTestId("sequencia-nova-etapa")).toHaveAttribute("data-tamanho", "compacto");
  });

  it("'Inscrever contatos' abre a janela de inscrever da sequência", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Inscrever contatos" }));
    expect(banco.inscrever).toBe("seq-1");
  });
});

describe("SequenceSheet: grava o mesmo de antes", () => {
  it("Nova etapa depois das que existem: 3 dias depois, no fim da ordem", async () => {
    abrir();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Nova etapa" }));
    });
    expect(banco.salvar).toHaveBeenCalledWith({ sequence_id: "seq-1", delay_days: 3, template_id: null, order: 2 });
  });

  it("Nova etapa numa sequência vazia: a primeira sai na hora", async () => {
    banco.etapas = [];
    abrir();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Nova etapa" }));
    });
    expect(banco.salvar).toHaveBeenCalledWith({ sequence_id: "seq-1", delay_days: 0, template_id: null, order: 0 });
  });

  it("a falha ao criar a etapa avisa", async () => {
    banco.salvar = vi.fn().mockRejectedValue(new Error("Sem conexão."));
    abrir();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Nova etapa" }));
    });
    expect(avisos.error).toHaveBeenCalledWith("Sem conexão.");
  });

  it("o prazo grava ao sair do campo, só se mudou", async () => {
    abrir();
    const [, dias] = screen.getAllByLabelText("Enviar após (dias)");
    fireEvent.blur(dias);
    expect(banco.salvar).not.toHaveBeenCalled();
    fireEvent.change(dias, { target: { value: "5" } });
    await act(async () => {
      fireEvent.blur(dias);
    });
    expect(banco.salvar).toHaveBeenCalledWith({ id: "p-2", sequence_id: "seq-1", delay_days: 5, template_id: null, order: 1 });
  });

  it("o modelo grava na hora; 'Sem modelo' grava vazio", async () => {
    abrir();
    const [modelo1, modelo2] = screen.getAllByLabelText("Modelo de e-mail");
    await act(async () => {
      fireEvent.change(modelo2, { target: { value: "tpl-2" } });
    });
    expect(banco.salvar).toHaveBeenLastCalledWith({ id: "p-2", sequence_id: "seq-1", delay_days: 3, template_id: "tpl-2", order: 1 });
    await act(async () => {
      fireEvent.change(modelo1, { target: { value: "__none__" } });
    });
    expect(banco.salvar).toHaveBeenLastCalledWith({ id: "p-1", sequence_id: "seq-1", delay_days: 0, template_id: null, order: 0 });
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("a falha ao salvar avisa (antes passava em silêncio)", async () => {
    banco.salvar = vi.fn().mockRejectedValue(new Error("Sem conexão."));
    abrir();
    const [, modelo2] = screen.getAllByLabelText("Modelo de e-mail");
    await act(async () => {
      fireEvent.change(modelo2, { target: { value: "tpl-2" } });
    });
    await waitFor(() => expect(avisos.error).toHaveBeenCalledWith("Sem conexão."));
  });
});

describe("SequenceSheet: remover etapa pede confirmação", () => {
  it("Voltar não remove; Remover etapa remove, sem aviso de sucesso", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Remover a 2ª etapa" }));
    const pergunta = await screen.findByTestId("sequencia-etapa-remover-confirmar");
    expect(pergunta).toHaveTextContent("Remover esta etapa?");
    expect(pergunta).toHaveTextContent("O e-mail da 2ª etapa deixa de sair para os contatos inscritos.");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByTestId("sequencia-etapa-remover-confirmar")).not.toBeInTheDocument());
    expect(banco.remover).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Remover a 2ª etapa" }));
    await act(async () => {
      fireEvent.click(await screen.findByTestId("sequencia-etapa-remover-confirmar-sim"));
    });
    expect(banco.remover).toHaveBeenCalledWith({ id: "p-2", sequence_id: "seq-1" });
    await waitFor(() => expect(screen.queryByTestId("sequencia-etapa-remover-confirmar")).not.toBeInTheDocument());
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("a falha ao remover avisa e a pergunta fica aberta", async () => {
    banco.remover = vi.fn().mockRejectedValue(new Error("Sem permissão."));
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Remover a 1ª etapa" }));
    await act(async () => {
      fireEvent.click(await screen.findByTestId("sequencia-etapa-remover-confirmar-sim"));
    });
    expect(avisos.error).toHaveBeenCalledWith("Sem permissão.");
    expect(screen.getByTestId("sequencia-etapa-remover-confirmar")).toBeInTheDocument();
  });
});
