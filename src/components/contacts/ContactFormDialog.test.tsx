import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { Contact } from "@/hooks/useContacts";
import { ContactFormDialog } from "./ContactFormDialog";

const { banco } = vi.hoisted(() => ({
  banco: {
    criar: vi.fn(),
    editar: vi.fn(),
    conferir: vi.fn(),
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useCompanies", () => ({ useCompanies: () => ({ data: [] }) }));
vi.mock("@/hooks/useContacts", async (original) => ({
  ...(await original<typeof import("@/hooks/useContacts")>()),
  useCreateContact: () => ({ mutateAsync: banco.criar, isPending: false }),
  useUpdateContact: () => ({ mutateAsync: banco.editar, isPending: false }),
  useCheckDuplicateContact: () => ({ mutateAsync: banco.conferir, isPending: false }),
}));

const contato = (parcial: Partial<Contact>): Contact =>
  ({
    id: "c1", first_name: "Ana", last_name: "Souza", email: "ana@empresa.com", phone: null,
    whatsapp_phone: null, title: null, status: "lead", company_id: null, source: null, ...parcial,
  }) as Contact;

const OUTRO = contato({ id: "c9", first_name: "Bia", last_name: "Lima", email: "Bia@Empresa.com", phone: "5511" });
const NADA = { porEmail: null, porTelefone: null };

function Ficha() {
  const { id } = useParams();
  return <p>Ficha {id}</p>;
}

function montar(props: Partial<Parameters<typeof ContactFormDialog>[0]> = {}) {
  const fechar = vi.fn();
  render(
    <MemoryRouter initialEntries={["/contacts"]}>
      <Routes>
        <Route path="/contacts" element={<ContactFormDialog open onOpenChange={fechar} {...props} />} />
        <Route path="/contacts/:id" element={<Ficha />} />
      </Routes>
    </MemoryRouter>,
  );
  return { fechar };
}

const campo = (rotulo: string, valor: string) =>
  fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
const salvar = () => fireEvent.click(screen.getByTestId("contact-submit"));
const botao = () => screen.getByTestId("contact-submit");

/** O jsdom não tem `scrollIntoView`: um espião no lugar, só durante o teste. */
async function comRolagemEspiada(teste: (rolar: ReturnType<typeof vi.fn>) => Promise<void>) {
  const original = Element.prototype.scrollIntoView;
  const rolar = vi.fn();
  Element.prototype.scrollIntoView = rolar;
  try {
    await teste(rolar);
  } finally {
    if (original) Element.prototype.scrollIntoView = original;
    else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  }
}

beforeEach(() => {
  banco.criar.mockReset().mockResolvedValue({ id: "novo" });
  banco.editar.mockReset().mockResolvedValue({});
  banco.conferir.mockReset().mockResolvedValue(NADA);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("ContactFormDialog: e-mail repetido bloqueia", () => {
  it("e-mail igual em outra caixa bloqueia, sem \"Criar mesmo assim\"", async () => {
    banco.conferir.mockResolvedValue({ porEmail: OUTRO, porTelefone: OUTRO });
    montar();
    campo("Nome", "Bia");
    campo("E-mail", " BIA@empresa.com ");
    salvar();

    const aviso = await screen.findByTestId("contact-duplicate-email");
    expect(aviso).toHaveAttribute("role", "alert");
    expect(aviso).toHaveTextContent("Já existe um contato com este e-mail: Bia Lima.");
    expect(banco.conferir).toHaveBeenCalledWith(
      expect.objectContaining({ email: "BIA@empresa.com", excludeId: undefined }),
    );
    expect(screen.queryByTestId("contact-duplicate-alert")).toBeNull();
    expect(botao()).toHaveTextContent("Criar contato");
    expect(screen.queryByText("Criar mesmo assim")).toBeNull();

    // A segunda tentativa confere de novo e continua bloqueada.
    salvar();
    await waitFor(() => expect(banco.conferir).toHaveBeenCalledTimes(2));
    expect(banco.criar).not.toHaveBeenCalled();
  });

  it("com o aviso do e-mail, a janela rola até os botões, que o aviso empurrou para baixo", async () => {
    await comRolagemEspiada(async (rolar) => {
      banco.conferir.mockResolvedValue({ porEmail: OUTRO, porTelefone: null });
      montar();
      campo("Nome", "Bia");
      campo("E-mail", "bia@empresa.com");
      salvar();
      await screen.findByTestId("contact-duplicate-email");
      await waitFor(() => expect(rolar).toHaveBeenCalledWith({ block: "nearest" }));
      // O rodapé inteiro: no celular, o "Cancelar" fica embaixo do botão de salvar.
      expect(botao().parentElement).toContainElement(screen.getByRole("button", { name: "Cancelar" }));
      expect(rolar.mock.contexts).toContain(botao().parentElement);
    });
  });

  it("\"Abrir o contato\" leva à ficha dele e fecha a janela", async () => {
    banco.conferir.mockResolvedValue({ porEmail: OUTRO, porTelefone: null });
    const { fechar } = montar();
    campo("E-mail", "bia@empresa.com");
    salvar();

    const link = await screen.findByRole("link", { name: "Abrir o contato" });
    expect(link).toHaveAttribute("href", "/contacts/c9");
    fireEvent.click(link);
    expect(fechar).toHaveBeenCalledWith(false);
    expect(await screen.findByText("Ficha c9")).toBeInTheDocument();
  });

  it("mudar o e-mail tira o aviso", async () => {
    banco.conferir.mockResolvedValue({ porEmail: OUTRO, porTelefone: null });
    montar();
    campo("E-mail", "bia@empresa.com");
    salvar();
    await screen.findByTestId("contact-duplicate-email");

    campo("E-mail", "bia2@empresa.com");
    expect(screen.queryByTestId("contact-duplicate-email")).toBeNull();
  });

  it("editar para o e-mail de outro bloqueia", async () => {
    banco.conferir.mockResolvedValue({ porEmail: OUTRO, porTelefone: null });
    montar({ contact: contato({}) });
    campo("E-mail", "bia@empresa.com");
    salvar();

    await screen.findByTestId("contact-duplicate-email");
    expect(banco.conferir).toHaveBeenCalledWith(
      expect.objectContaining({ email: "bia@empresa.com", excludeId: "c1" }),
    );
    expect(banco.editar).not.toHaveBeenCalled();
  });

  it("editar sem mudar o e-mail (só a caixa e o espaço) não confere o e-mail", async () => {
    montar({ contact: contato({ phone: "1133" }) });
    campo("E-mail", "  ANA@empresa.com ");
    campo("Telefone", "1144");
    salvar();

    await waitFor(() => expect(banco.editar).toHaveBeenCalled());
    expect(banco.conferir).toHaveBeenCalledTimes(1);
    const pedido = banco.conferir.mock.calls[0][0];
    expect(pedido.email).toBeFalsy();
    expect(pedido.phone).toBe("1144");
  });

  it("na edição, mudar só o telefone não confere o WhatsApp que ficou igual", async () => {
    montar({ contact: contato({ phone: "1133", whatsapp_phone: "5511999990000" }) });
    campo("Telefone", "1144");
    salvar();

    await waitFor(() => expect(banco.conferir).toHaveBeenCalledTimes(1));
    expect(banco.conferir).toHaveBeenCalledWith(expect.objectContaining({ phone: "1144", whatsapp_phone: null, email: null }));
  });

  it("editar só o cargo não confere nada e grava", async () => {
    montar({ contact: contato({ phone: "1133" }) });
    campo("Cargo", "Diretora");
    salvar();

    await waitFor(() => expect(banco.editar).toHaveBeenCalled());
    expect(banco.conferir).not.toHaveBeenCalled();
  });
});

describe("ContactFormDialog: telefone repetido só avisa", () => {
  it("telefone igual avisa e a segunda tentativa cria", async () => {
    banco.conferir.mockResolvedValue({ porEmail: null, porTelefone: OUTRO });
    montar();
    campo("Nome", "Caio");
    campo("Telefone", "5511");
    salvar();

    const aviso = await screen.findByTestId("contact-duplicate-alert");
    expect(aviso.textContent).not.toContain("—");
    expect(aviso).toHaveTextContent("Bia Lima");
    expect(banco.criar).not.toHaveBeenCalled();
    expect(botao()).toHaveTextContent("Criar mesmo assim");

    salvar();
    await waitFor(() => expect(banco.criar).toHaveBeenCalledTimes(1));
    expect(banco.conferir).toHaveBeenCalledTimes(1);
  });

  it("com o aviso do telefone, a janela rola até o \"Criar mesmo assim\"", async () => {
    await comRolagemEspiada(async (rolar) => {
      banco.conferir.mockResolvedValue({ porEmail: null, porTelefone: OUTRO });
      montar();
      campo("Nome", "Caio");
      campo("Telefone", "5511");
      salvar();
      await screen.findByTestId("contact-duplicate-alert");
      await waitFor(() => expect(rolar).toHaveBeenCalledWith({ block: "nearest" }));
      expect(rolar.mock.contexts).toContain(botao().parentElement);
    });
  });

  it("quando o aviso sai (o telefone mudou), a janela não rola de novo", async () => {
    await comRolagemEspiada(async (rolar) => {
      banco.conferir.mockResolvedValue({ porEmail: null, porTelefone: OUTRO });
      montar();
      campo("Nome", "Caio");
      campo("Telefone", "5511");
      salvar();
      await screen.findByTestId("contact-duplicate-alert");
      await waitFor(() => expect(rolar).toHaveBeenCalledTimes(1));
      campo("Telefone", "5512");
      expect(screen.queryByTestId("contact-duplicate-alert")).toBeNull();
      expect(rolar).toHaveBeenCalledTimes(1);
    });
  });

  it("na edição, o botão vira \"Salvar mesmo assim\"", async () => {
    banco.conferir.mockResolvedValue({ porEmail: null, porTelefone: OUTRO });
    montar({ contact: contato({}) });
    campo("WhatsApp", "5511");
    salvar();

    await screen.findByTestId("contact-duplicate-alert");
    expect(botao()).toHaveTextContent("Salvar mesmo assim");
    salvar();
    await waitFor(() => expect(banco.editar).toHaveBeenCalledTimes(1));
  });

  it("mudar e-mail, telefone ou WhatsApp tira o aviso", async () => {
    banco.conferir.mockResolvedValue({ porEmail: null, porTelefone: OUTRO });
    montar();
    campo("Nome", "Caio");
    for (const rotulo of ["E-mail", "Telefone", "WhatsApp"]) {
      campo("Telefone", "5511");
      salvar();
      await screen.findByTestId("contact-duplicate-alert");
      campo(rotulo, rotulo === "E-mail" ? "caio@x.com" : "5512");
      expect(screen.queryByTestId("contact-duplicate-alert")).toBeNull();
      expect(botao()).toHaveTextContent("Criar contato");
    }
  });
});

describe("ContactFormDialog: checagem que falha", () => {
  it("avisa e não grava", async () => {
    banco.conferir.mockRejectedValue(new Error("caiu"));
    montar();
    campo("E-mail", "ana@x.com");
    salvar();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Não deu para conferir se o contato já existe. Tente de novo."),
    );
    expect(banco.criar).not.toHaveBeenCalled();
  });
});

describe("ContactFormDialog: textos", () => {
  it("a descrição não tem travessão", () => {
    montar();
    expect(
      screen.getByText("Nome, e-mail ou WhatsApp: ao menos um é necessário para identificar o contato."),
    ).toBeInTheDocument();
  });
});

describe("ContactFormDialog: aviso de sucesso", () => {
  it("sem aoSalvar, avisa ao criar e ao salvar (quem abre de outra tela não mostra o resultado)", async () => {
    const { fechar } = montar();
    campo("Nome", "Caio");
    salvar();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Contato criado."));
    expect(fechar).toHaveBeenCalledWith(false);
  });

  it("sem aoSalvar, a edição avisa \"Contato atualizado.\"", async () => {
    montar({ contact: contato({}) });
    campo("Cargo", "Diretora");
    salvar();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Contato atualizado."));
  });

  it("com aoSalvar, criar não avisa e passa o id novo, criado e o instante de antes de gravar", async () => {
    const aoSalvar = vi.fn();
    // O relógio anda 1 s enquanto o banco grava: o `desde` tem de ser o de antes.
    let relogio = 1_000_000;
    const agora = vi.spyOn(Date, "now").mockImplementation(() => relogio);
    let gravouEm = 0;
    banco.criar.mockImplementation(async () => {
      relogio += 1000;
      gravouEm = relogio;
      return { id: "novo" };
    });
    try {
      const { fechar } = montar({ aoSalvar });
      campo("Nome", "Caio");
      salvar();

      await waitFor(() => expect(aoSalvar).toHaveBeenCalledTimes(1));
      const salvo = aoSalvar.mock.calls[0][0];
      expect(salvo).toMatchObject({ id: "novo", criado: true });
      expect(gravouEm).toBe(1_001_000);
      expect(salvo.desde).toBeLessThan(gravouEm);
      expect(toast.success).not.toHaveBeenCalled();
      expect(fechar).toHaveBeenCalledWith(false);
    } finally {
      agora.mockRestore();
    }
  });

  it("com aoSalvar, editar não avisa e passa o id do contato", async () => {
    const aoSalvar = vi.fn();
    montar({ contact: contato({}), aoSalvar });
    campo("Cargo", "Diretora");
    salvar();

    await waitFor(() => expect(aoSalvar).toHaveBeenCalledWith(expect.objectContaining({ id: "c1", criado: false })));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("com aoSalvar, o erro ao gravar continua avisando e não chama aoSalvar", async () => {
    const aoSalvar = vi.fn();
    banco.criar.mockRejectedValue(new Error("caiu"));
    montar({ aoSalvar });
    campo("Nome", "Caio");
    salvar();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não foi possível salvar: caiu"));
    expect(aoSalvar).not.toHaveBeenCalled();
  });
});
