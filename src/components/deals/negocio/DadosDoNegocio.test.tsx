import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Contact } from "@/hooks/useContacts";
import type { Deal } from "@/hooks/useDeals";
import type { DefinicaoDeCampo } from "@/hooks/useCamposPersonalizados";
import { DadosDoNegocio } from "./DadosDoNegocio";

const definicoes = vi.hoisted(() => ({ lista: [] as Partial<DefinicaoDeCampo>[] }));

vi.mock("@/hooks/useCamposPersonalizados", () => ({
  useDefinicoesDeCampos: (entidade: string) => ({ data: entidade === "deal" ? definicoes.lista : [] }),
}));

const HOJE = "2026-11-20";

function negocio(extra: Partial<Deal> = {}): Deal {
  return {
    id: "d1",
    title: "Plano anual",
    status: "open",
    contact_id: "c1",
    company_id: null,
    close_date: null,
    custom_fields: {},
    contact: {
      id: "c1",
      first_name: "Ana",
      last_name: "Souza",
      email: "ana@exemplo.com",
      phone: "(11) 99999-0000",
      whatsapp_phone: null,
    },
    company: null,
    stage: null,
    ...extra,
  } as unknown as Deal;
}

function contatoCompleto(extra: Partial<Contact> = {}): Contact {
  return {
    id: "c1",
    first_name: "Ana",
    last_name: "Souza",
    email: "ana@exemplo.com",
    phone: "(11) 99999-0000",
    whatsapp_phone: null,
    title: "Diretora comercial",
    lead_score: 82,
    avatar_url: null,
    company: null,
    contact_tags: [],
    ...extra,
  } as unknown as Contact;
}

function montar(props: Partial<Parameters<typeof DadosDoNegocio>[0]> = {}) {
  const aoEditar = vi.fn();
  const resultado = render(
    <MemoryRouter>
      <DadosDoNegocio
        deal={negocio()}
        contato={contatoCompleto()}
        responsavel="Bruno Lima"
        hoje={HOJE}
        aoEditar={aoEditar}
        {...props}
      />
    </MemoryRouter>,
  );
  return { ...resultado, aoEditar };
}

beforeEach(() => {
  definicoes.lista = [];
});

describe("DadosDoNegocio: contato", () => {
  it("o nome é um link para a ficha do contato", () => {
    montar();
    const link = screen.getByRole("link", { name: "Ana Souza" });
    expect(link).toHaveAttribute("href", "/contacts/c1");
  });

  it("mostra o cargo e a pontuação do contato completo, em pontos", () => {
    montar();
    expect(screen.getByText("Diretora comercial")).toBeInTheDocument();
    expect(screen.getByText("82 pontos")).toBeInTheDocument();
    expect(screen.queryByText(/Nota/)).not.toBeInTheDocument();
  });

  it("mostra o e-mail e o telefone", () => {
    montar();
    expect(screen.getByRole("link", { name: "ana@exemplo.com" })).toHaveAttribute("href", "mailto:ana@exemplo.com");
    expect(screen.getByText("(11) 99999-0000")).toBeInTheDocument();
  });

  it("o WhatsApp só aparece quando é diferente do telefone", () => {
    const { unmount } = montar({ contato: contatoCompleto({ whatsapp_phone: "11999990000" }) });
    expect(screen.queryByText("11999990000")).not.toBeInTheDocument();
    expect(screen.queryByText("WhatsApp:")).not.toBeInTheDocument();
    unmount();

    montar({ contato: contatoCompleto({ whatsapp_phone: "(21) 98888-7777" }) });
    expect(screen.getByText("(21) 98888-7777")).toBeInTheDocument();
    expect(screen.getByText("WhatsApp:")).toBeInTheDocument();
  });

  it("enquanto o contato completo não chega, usa o recorte do negócio, sem cargo nem pontuação", () => {
    montar({
      contato: null,
      deal: negocio({
        contact: {
          id: "c1",
          first_name: "Ana",
          last_name: "Souza",
          email: "ana@exemplo.com",
          phone: "(11) 99999-0000",
          whatsapp_phone: "(21) 98888-7777",
        },
      }),
    });
    expect(screen.getByRole("link", { name: "Ana Souza" })).toHaveAttribute("href", "/contacts/c1");
    expect(screen.getByText("ana@exemplo.com")).toBeInTheDocument();
    expect(screen.getByText("(11) 99999-0000")).toBeInTheDocument();
    expect(screen.getByText("(21) 98888-7777")).toBeInTheDocument();
    expect(screen.queryByText("Diretora comercial")).not.toBeInTheDocument();
    expect(screen.queryByText(/pontos?$/)).not.toBeInTheDocument();
  });

  it("ignora um contato completo que não é o do negócio", () => {
    montar({ contato: contatoCompleto({ id: "outro", first_name: "Carla", last_name: null }) });
    expect(screen.getByRole("link", { name: "Ana Souza" })).toBeInTheDocument();
    expect(screen.queryByText("Carla")).not.toBeInTheDocument();
  });

  it("a coluna inteira fica na única máscara: contato, empresa, responsável e previsão", () => {
    const { container } = montar({
      contato: contatoCompleto({ whatsapp_phone: "(21) 98888-7777" }),
      deal: negocio({ close_date: "2026-12-05", company: { id: "e1", name: "Padaria Sol" } } as Partial<Deal>),
    });
    const mascaras = container.querySelectorAll("[data-via-mask]");
    expect(mascaras).toHaveLength(1);
    const mascara = mascaras[0] as HTMLElement;
    expect(mascara).toBe(screen.getByTestId("negocio-dados"));
    expect(mascara.tagName).toBe("ASIDE");
    expect(within(mascara).getByText("Ana Souza")).toBeInTheDocument();
    expect(within(mascara).getByText("ana@exemplo.com")).toBeInTheDocument();
    expect(within(mascara).getByText("(11) 99999-0000")).toBeInTheDocument();
    expect(within(mascara).getByText("(21) 98888-7777")).toBeInTheDocument();
    expect(within(mascara).getByText("Padaria Sol")).toBeInTheDocument();
    expect(within(mascara).getByText("Bruno Lima")).toBeInTheDocument();
    expect(within(mascara).getByText("5 de dez.")).toBeInTheDocument();
    // Nenhum botão com nome da telemetria dentro: o clique perderia o nome.
    expect(mascara.querySelector("[data-via-event]")).toBeNull();
  });

  it("o arquivo tem exatamente um data-via-mask (a trava de telemetria conta 1)", () => {
    const fonte = readFileSync(resolve(__dirname, "DadosDoNegocio.tsx"), "utf8");
    expect(fonte.match(/data-via-mask/g)).toHaveLength(1);
  });

  it("sem contato vinculado, mostra o aviso e \"Vincular contato\" chama aoEditar", () => {
    const { aoEditar, container } = montar({ contato: null, deal: negocio({ contact_id: null, contact: null }) });
    expect(screen.getByText("Sem contato vinculado")).toBeInTheDocument();
    // A máscara é a coluna toda, com ou sem contato.
    expect(container.querySelectorAll("[data-via-mask]")).toHaveLength(1);
    expect(screen.getByTestId("negocio-dados")).toHaveAttribute("data-via-mask");
    const botao = screen.getByRole("button", { name: "Vincular contato" });
    fireEvent.click(botao);
    expect(aoEditar).toHaveBeenCalledTimes(1);
    // A edição abre com o foco no campo do contato.
    expect(aoEditar).toHaveBeenCalledWith("contact");
  });
});

describe("DadosDoNegocio: empresa e responsável", () => {
  it("mostra o nome da empresa, sem o botão de vincular", () => {
    montar({ deal: negocio({ company_id: "e1", company: { id: "e1", name: "Acme Ltda" } }) });
    expect(screen.getByText("Acme Ltda")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Vincular empresa" })).not.toBeInTheDocument();
  });

  it("sem empresa, \"Vincular empresa\" chama aoEditar", () => {
    const { aoEditar } = montar();
    expect(screen.getByText("Sem empresa vinculada")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vincular empresa" }));
    expect(aoEditar).toHaveBeenCalledTimes(1);
    // A edição abre com o foco no campo da empresa.
    expect(aoEditar).toHaveBeenCalledWith("company");
  });

  it("mostra o responsável, ou \"Sem responsável\"", () => {
    const { unmount } = montar();
    expect(screen.getByText("Bruno Lima")).toBeInTheDocument();
    unmount();
    montar({ responsavel: null });
    expect(screen.getByText("Sem responsável")).toBeInTheDocument();
  });
});

describe("DadosDoNegocio: previsão de fechamento", () => {
  it("a data só com o dia não volta um dia", () => {
    const { unmount } = montar({ deal: negocio({ close_date: "2026-11-22" }) });
    expect(screen.getByText("22 de nov.")).toBeInTheDocument();
    unmount();
    // Meia-noite UTC é só o dia: pelo fuso de Brasília viraria 21.
    montar({ deal: negocio({ close_date: "2026-11-22T00:00:00+00:00" }) });
    expect(screen.getByText("22 de nov.")).toBeInTheDocument();
  });

  it("vencida no negócio aberto: \"Venceu em\" com a data certa", () => {
    montar({ deal: negocio({ close_date: "2026-11-12" }) });
    expect(screen.getByText("Venceu em 12 de nov.")).toBeInTheDocument();
  });

  it("a de hoje ainda não venceu", () => {
    montar({ deal: negocio({ close_date: "2026-11-20" }) });
    expect(screen.getByText("20 de nov.")).toBeInTheDocument();
    expect(screen.queryByText(/Venceu/)).not.toBeInTheDocument();
  });

  it("negócio fechado não vence", () => {
    montar({ deal: negocio({ status: "won", close_date: "2026-11-12" }) });
    expect(screen.getByText("12 de nov.")).toBeInTheDocument();
    expect(screen.queryByText(/Venceu/)).not.toBeInTheDocument();
  });

  it("de outro ano, com o ano; sem data, \"Não informada\"", () => {
    const { unmount } = montar({ deal: negocio({ close_date: "2027-02-03" }) });
    expect(screen.getByText(/3 de fev\. de 2027/)).toBeInTheDocument();
    unmount();
    montar();
    expect(screen.getByText("Não informada")).toBeInTheDocument();
  });
});

describe("DadosDoNegocio: mais campos", () => {
  const defs = [
    { field_key: "segmento", field_label: "Segmento", field_order: 2 },
    { field_key: "origem", field_label: "Origem", field_order: 1 },
    { field_key: "vazio", field_label: "Vazio", field_order: 3 },
  ];

  it("sem campo preenchido, não aparece", () => {
    definicoes.lista = defs;
    montar({ deal: negocio({ custom_fields: { vazio: "" } }) });
    expect(screen.queryByTestId("negocio-mais-campos")).not.toBeInTheDocument();
  });

  it("com campo preenchido: fechado por padrão, com a contagem e na ordem das definições", () => {
    definicoes.lista = defs;
    montar({ deal: negocio({ custom_fields: { segmento: "Varejo", origem: "Indicação", vazio: "" } }) });
    const mais = screen.getByTestId("negocio-mais-campos");
    expect(mais.tagName).toBe("DETAILS");
    expect(mais).not.toHaveAttribute("open");
    expect(within(mais).getByText("Mais campos")).toBeInTheDocument();
    expect(within(mais).getByText("2")).toBeInTheDocument();
    const rotulos = Array.from(mais.querySelectorAll("dt")).map((dt) => dt.textContent);
    expect(rotulos).toEqual(["Origem", "Segmento"]);
    const valores = Array.from(mais.querySelectorAll("dd")).map((dd) => dd.textContent);
    expect(valores).toEqual(["Indicação", "Varejo"]);
  });
});
