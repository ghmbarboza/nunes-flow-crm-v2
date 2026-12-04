import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import type { Contact } from "@/hooks/useContacts";
import type { Deal } from "@/hooks/useDeals";
import { TopoDoNegocio, type PropsTopoDoNegocio } from "./TopoDoNegocio";

const recorte: NonNullable<Deal["contact"]> = {
  id: "c1",
  first_name: "Marina",
  last_name: "Souza",
  email: "marina@recorte.com",
  phone: "11 3333-0000",
  whatsapp_phone: null,
};

const negocio = {
  id: "d1",
  title: "Contrato Acme",
  value: 12500,
  currency: "BRL",
  status: "open",
  stage_id: "s1",
  contact_id: "c1",
  company_id: "e1",
  created_at: "2026-11-07T15:00:00Z",
  stage: null,
  contact: recorte,
  company: { id: "e1", name: "Acme Ltda" },
} as unknown as Deal;

const contatoCompleto = {
  id: "c1",
  first_name: "Marina",
  last_name: "Souza Lima",
  email: "marina@acme.com",
  phone: "11 3333-0000",
  whatsapp_phone: "11 99999-0000",
  avatar_url: "https://fotos.exemplo/marina.png",
  company: { id: "e1", name: "Acme Ltda" },
  contact_tags: [],
} as unknown as Contact;

function desenhar(props: Partial<PropsTopoDoNegocio> = {}) {
  return render(
    <TopoDoNegocio
      deal={negocio}
      contato={null}
      atrasadas={0}
      naJanela={false}
      acoes={<button type="button">Ganho</button>}
      {...props}
    />,
  );
}

const linhaDoContato = () => screen.getByTestId("negocio-topo-contato");

describe("TopoDoNegocio: título, status e valor", () => {
  it("não é a região banner (na janela, o portal fica fora do main)", () => {
    desenhar();
    expect(screen.getByTestId("negocio-topo").tagName).toBe("DIV");
    expect(screen.queryByRole("banner")).toBeNull();
  });

  it("o h1 é o título do negócio", () => {
    desenhar();
    expect(screen.getByRole("heading", { level: 1, name: "Contrato Acme" })).toBeInTheDocument();
  });

  it("na janela, o h1 dá nome ao Dialog", () => {
    render(
      <Dialog open>
        <DialogContent aria-describedby={undefined}>
          <TopoDoNegocio deal={negocio} contato={null} atrasadas={0} naJanela acoes={null} />
        </DialogContent>
      </Dialog>,
    );
    expect(screen.getByRole("dialog", { name: "Contrato Acme" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Contrato Acme" })).toBeInTheDocument();
  });

  it("mostra o status pelo ESTADO_DO_NEGOCIO", () => {
    const { rerender } = desenhar();
    const topo = screen.getByTestId("negocio-topo");
    expect(within(topo).getByText("Em aberto")).toBeInTheDocument();
    rerender(<TopoDoNegocio deal={{ ...negocio, status: "won" }} contato={null} atrasadas={0} naJanela={false} acoes={null} />);
    expect(within(topo).getByText("Ganho")).toBeInTheDocument();
    rerender(<TopoDoNegocio deal={{ ...negocio, status: "lost" }} contato={null} atrasadas={0} naJanela={false} acoes={null} />);
    expect(within(topo).getByText("Perdido")).toBeInTheDocument();
  });

  it("mostra o valor na moeda do negócio", () => {
    desenhar();
    expect(screen.getByTestId("deal-value")).toHaveTextContent(/R\$\s*12\.500,00/);
  });
});

describe("TopoDoNegocio: o alerta de tarefas atrasadas", () => {
  it("uma: no singular", () => {
    desenhar({ atrasadas: 1 });
    expect(screen.getByText("1 tarefa atrasada")).toBeInTheDocument();
  });

  it("várias: no plural", () => {
    desenhar({ atrasadas: 3 });
    expect(screen.getByText("3 tarefas atrasadas")).toBeInTheDocument();
  });

  it("nenhuma: sem alerta", () => {
    desenhar({ atrasadas: 0 });
    expect(screen.queryByText(/atrasada/)).toBeNull();
  });

  it("negócio fechado: sem alerta, mesmo com atrasada", () => {
    desenhar({ deal: { ...negocio, status: "won" }, atrasadas: 2 });
    expect(screen.queryByText(/atrasada/)).toBeNull();
  });
});

describe("TopoDoNegocio: a linha do contato", () => {
  it("com o contato completo: nome, e-mail, WhatsApp, empresa e criado em", () => {
    desenhar({ contato: contatoCompleto });
    const linha = linhaDoContato();
    expect(linha).toHaveTextContent("Marina Souza Lima");
    expect(linha).toHaveTextContent("marina@acme.com");
    expect(linha).toHaveTextContent("11 99999-0000");
    expect(linha).not.toHaveTextContent("11 3333-0000");
    expect(linha).toHaveTextContent("Acme Ltda");
    expect(linha).toHaveTextContent("Criado em 7 de nov.");
    // O avatar usa a foto do contato completo.
    expect(screen.getByTestId("negocio-topo").querySelector("img")).toHaveAttribute("src", "https://fotos.exemplo/marina.png");
  });

  it("sem o contato completo: usa o recorte do negócio (telefone quando não há WhatsApp)", () => {
    desenhar({ contato: null });
    const linha = linhaDoContato();
    expect(linha).toHaveTextContent("Marina Souza");
    expect(linha).toHaveTextContent("marina@recorte.com");
    expect(linha).toHaveTextContent("11 3333-0000");
    expect(linha).toHaveTextContent("Acme Ltda");
    // Sem foto: o avatar com as iniciais.
    expect(screen.getByTestId("negocio-topo").querySelector('[data-tom="navy"]')).toHaveTextContent("MS");
  });

  it("sem contato: só a empresa e o criado em, sem avatar", () => {
    desenhar({ deal: { ...negocio, contact_id: null, contact: null } });
    const linha = linhaDoContato();
    expect(within(linha).getAllByRole("listitem")).toHaveLength(2);
    expect(linha).toHaveTextContent("Acme Ltda");
    expect(linha).toHaveTextContent("Criado em 7 de nov.");
    expect(screen.getByTestId("negocio-topo").querySelector('[data-tom="navy"]')).toBeNull();
  });

  it("sem contato e sem empresa: só o criado em", () => {
    desenhar({ deal: { ...negocio, contact_id: null, contact: null, company_id: null, company: null } });
    expect(within(linhaDoContato()).getAllByRole("listitem")).toHaveLength(1);
  });

  it("o criado em é o dia de Brasília: 01:00 UTC ainda é a véspera", () => {
    desenhar({ deal: { ...negocio, created_at: "2026-11-08T01:00:00Z" } });
    expect(linhaDoContato()).toHaveTextContent("Criado em 7 de nov.");
  });

  it("a máscara envolve a linha do contato, e as ações ficam fora dela", () => {
    const { container } = desenhar({
      contato: contatoCompleto,
      acoes: (
        <>
          <button type="button">Ganho</button>
          <button type="button">Perdido</button>
        </>
      ),
    });
    const mascaras = container.querySelectorAll("[data-via-mask]");
    expect(mascaras).toHaveLength(1);
    expect(mascaras[0]).toBe(linhaDoContato());
    expect(mascaras[0]).toHaveTextContent("marina@acme.com");
    expect(document.querySelectorAll("[data-via-mask] button")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Ganho" }).closest("[data-via-mask]")).toBeNull();
    expect(screen.getByRole("button", { name: "Perdido" }).closest("[data-via-mask]")).toBeNull();
  });
});
