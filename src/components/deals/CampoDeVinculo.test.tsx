import { useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpcaoDeVinculo } from "@/hooks/useBuscaDeVinculos";
import { prepararCombobox } from "@/test/combobox";
import { CampoDeVinculo } from "./CampoDeVinculo";

beforeAll(prepararCombobox);

const BASE: OpcaoDeVinculo[] = [
  { id: "c1", nome: "Ana Souza", detalhe: "ana@x.com" },
  { id: "c2", nome: "Ana Lima", detalhe: null },
  { id: "c3", nome: "João Prado", detalhe: null },
];

const estado = { opcoes: BASE, buscas: [] as string[], erro: false, buscando: false };

/** Busca falsa: filtra a lista como o servidor faria, sem rede. */
function usarBuscaFalsa(texto: string): UseQueryResult<OpcaoDeVinculo[]> {
  estado.buscas.push(texto);
  // Sem acento e espaço sobrando, para provar só a regra do "Criar".
  const limpo = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const t = limpo(texto);
  const data = estado.opcoes.filter((o) => !t || limpo(o.nome).includes(t));
  return {
    data: estado.erro ? undefined : data,
    isFetching: estado.buscando,
    isError: estado.erro,
  } as UseQueryResult<OpcaoDeVinculo[]>;
}

function Montado(props: {
  criar?: (nome: string) => Promise<OpcaoDeVinculo>;
  aoEscolher?: (v: OpcaoDeVinculo | null) => void;
  erro?: string | null;
  inicial?: { id: string; nome: string } | null;
  marca?: string;
}) {
  const [valor, setValor] = useState(props.inicial ?? null);
  return (
    <CampoDeVinculo
      id="contato"
      rotulo="Contato"
      testId="deal-contact"
      valor={valor}
      aoEscolher={(v) => {
        setValor(v ? { id: v.id, nome: v.nome } : null);
        props.aoEscolher?.(v);
      }}
      usarBusca={usarBuscaFalsa}
      criar={props.criar ?? (async (nome) => ({ id: "novo", nome }))}
      rotuloDeCriar={(t) => `Criar contato “${t}”`}
      erro={props.erro}
      marca={props.marca}
      vazio="Escolha o contato"
    />
  );
}

function abrir() {
  fireEvent.click(screen.getByRole("combobox", { name: "Contato" }));
  return screen.getByLabelText("Buscar contato");
}

function digitar(campo: HTMLElement, texto: string) {
  fireEvent.change(campo, { target: { value: texto } });
}

beforeEach(() => {
  estado.opcoes = BASE;
  estado.buscas = [];
  estado.erro = false;
  estado.buscando = false;
});

describe("CampoDeVinculo", () => {
  it("abre com os mais recentes e a busca mostra os resultados do texto", async () => {
    render(<Montado />);
    abrir();
    expect(screen.getByText("Ana Souza")).toBeInTheDocument();
    expect(screen.getByText("João Prado")).toBeInTheDocument();
    expect(screen.getByText("ana@x.com")).toBeInTheDocument();

    digitar(screen.getByLabelText("Buscar contato"), "ana");
    await waitFor(() => expect(screen.queryByText("João Prado")).not.toBeInTheDocument());
    expect(screen.getByText("Ana Souza")).toBeInTheDocument();
    expect(screen.getByText("Ana Lima")).toBeInTheDocument();
    expect(estado.buscas).toContain("ana");
  });

  it("espera a pausa na digitação antes de buscar", async () => {
    render(<Montado />);
    const busca = abrir();
    digitar(busca, "a");
    digitar(busca, "an");
    expect(estado.buscas).not.toContain("a");
    await waitFor(() => expect(estado.buscas).toContain("an"));
    expect(estado.buscas).not.toContain("a");
  });

  it("texto sem nome igual mostra Criar; com nome igual (sem acento e maiúscula), não", async () => {
    render(<Montado />);
    const busca = abrir();
    digitar(busca, "Ana");
    await waitFor(() => expect(screen.getByText("Criar contato “Ana”")).toBeInTheDocument());

    digitar(busca, "  joao   prado ");
    await waitFor(() => expect(screen.getByText("João Prado")).toBeInTheDocument());
    // Espera a busca deste texto voltar antes de conferir que o Criar sumiu.
    await waitFor(() => expect(estado.buscas).toContain("  joao   prado "));
    expect(screen.queryByText(/Criar contato/)).not.toBeInTheDocument();
  });

  it("texto que não acha nada mostra só o Criar", async () => {
    render(<Montado />);
    digitar(abrir(), "Zeca Tatu");
    await waitFor(() => expect(screen.getByText("Criar contato “Zeca Tatu”")).toBeInTheDocument());
    expect(screen.queryByText("Ana Souza")).not.toBeInTheDocument();
  });

  it("criar chama criar com o nome limpo e escolhe o criado", async () => {
    const criar = vi.fn(async (nome: string) => ({ id: "c9", nome }));
    const aoEscolher = vi.fn();
    render(<Montado criar={criar} aoEscolher={aoEscolher} />);
    digitar(abrir(), "  Zeca   Tatu ");
    fireEvent.click(await screen.findByText("Criar contato “Zeca Tatu”"));

    await waitFor(() => expect(aoEscolher).toHaveBeenCalledWith({ id: "c9", nome: "Zeca Tatu" }));
    expect(criar).toHaveBeenCalledWith("Zeca Tatu");
    expect(screen.getByRole("combobox", { name: "Contato" })).toHaveTextContent("Zeca Tatu");
    expect(screen.queryByLabelText("Buscar contato")).not.toBeInTheDocument();
  });

  it("falha ao criar avisa e não escolhe nada", async () => {
    const aoEscolher = vi.fn();
    render(<Montado criar={async () => { throw new Error("rede"); }} aoEscolher={aoEscolher} />);
    digitar(abrir(), "Zeca");
    fireEvent.click(await screen.findByText("Criar contato “Zeca”"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível criar. Tente de novo.");
    expect(aoEscolher).not.toHaveBeenCalled();
  });

  it("clicar numa opção escolhe e fecha", async () => {
    const aoEscolher = vi.fn();
    render(<Montado aoEscolher={aoEscolher} />);
    abrir();
    fireEvent.click(screen.getByText("Ana Lima"));
    expect(aoEscolher).toHaveBeenCalledWith(BASE[1]);
    expect(screen.getByRole("combobox", { name: "Contato" })).toHaveTextContent("Ana Lima");
    expect(screen.queryByLabelText("Buscar contato")).not.toBeInTheDocument();
  });

  it("teclado: setas andam, Enter escolhe", async () => {
    const aoEscolher = vi.fn();
    render(<Montado aoEscolher={aoEscolher} />);
    const busca = abrir();
    fireEvent.keyDown(busca, { key: "ArrowDown" });
    fireEvent.keyDown(busca, { key: "ArrowDown" });
    fireEvent.keyDown(busca, { key: "ArrowUp" });
    fireEvent.keyDown(busca, { key: "Enter" });
    expect(aoEscolher).toHaveBeenCalledWith(BASE[1]);
  });

  it("teclado: Esc fecha sem escolher", async () => {
    const aoEscolher = vi.fn();
    render(<Montado aoEscolher={aoEscolher} />);
    const busca = abrir();
    fireEvent.keyDown(busca, { key: "Escape" });
    await waitFor(() => expect(screen.queryByLabelText("Buscar contato")).not.toBeInTheDocument());
    expect(aoEscolher).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox", { name: "Contato" })).toHaveAttribute("aria-expanded", "false");
  });

  it("leitor de tela lê o rótulo, o escolhido e o erro", () => {
    render(<Montado erro="Escolha o contato do negócio." inicial={{ id: "c1", nome: "Ana Souza" }} />);
    const campo = screen.getByRole("combobox", { name: "Contato" });
    expect(campo).toHaveTextContent("Ana Souza");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(campo).toHaveAccessibleDescription("Escolha o contato do negócio.");
  });

  it("sem erro, não marca o campo como inválido", () => {
    render(<Montado />);
    const campo = screen.getByRole("combobox", { name: "Contato" });
    expect(campo).not.toHaveAttribute("aria-invalid");
    expect(campo).not.toHaveAttribute("aria-describedby");
    expect(campo).toHaveTextContent("Escolha o contato");
  });

  it("erro da busca aparece na lista", () => {
    estado.erro = true;
    render(<Montado />);
    abrir();
    expect(screen.getByText("Não foi possível buscar. Tente de novo.")).toBeInTheDocument();
  });

  it("dois cliques seguidos em Criar, com o criar pendente, criam uma vez só", async () => {
    let terminar: (v: OpcaoDeVinculo) => void = () => {};
    const criar = vi.fn(() => new Promise<OpcaoDeVinculo>((ok) => { terminar = ok; }));
    render(<Montado criar={criar} />);
    digitar(abrir(), "Zeca");
    const item = await screen.findByText("Criar contato “Zeca”");
    fireEvent.click(item);
    fireEvent.click(item);
    expect(criar).toHaveBeenCalledTimes(1);
    terminar({ id: "c9", nome: "Zeca" });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Contato" })).toHaveTextContent("Zeca"));
  });

  it("antes dos 250 ms o Criar não aparece", async () => {
    render(<Montado />);
    digitar(abrir(), "Zeca");
    expect(screen.queryByText(/Criar contato/)).not.toBeInTheDocument();
    // Depois da espera ele aparece: o que segurava era só o tempo.
    expect(await screen.findByText("Criar contato “Zeca”")).toBeInTheDocument();
  });

  it("enquanto a busca do texto atual não voltou, o Criar não aparece", async () => {
    estado.buscando = true;
    render(<Montado />);
    digitar(abrir(), "Zeca");
    await waitFor(() => expect(estado.buscas).toContain("Zeca"));
    expect(screen.queryByText(/Criar contato/)).not.toBeInTheDocument();
  });

  it("com a busca em erro não oferece Criar", async () => {
    estado.erro = true;
    render(<Montado />);
    digitar(abrir(), "Zeca");
    await waitFor(() => expect(estado.buscas).toContain("Zeca"));
    expect(screen.getByText("Não foi possível buscar. Tente de novo.")).toBeInTheDocument();
    expect(screen.queryByText(/Criar contato/)).not.toBeInTheDocument();
  });

  it("o hover não escurece o fundo do botão (o texto de espera continua legível)", () => {
    render(<Montado />);
    const campo = screen.getByRole("combobox", { name: "Contato" });
    expect(campo.className).toContain("hover:bg-background");
    expect(campo.className).not.toMatch(/hover:bg-accent(\s|$)/);
    expect(campo.className).not.toMatch(/hover:text-accent-foreground/);
  });

  it("o aria-controls aponta para a lista aberta, e a lista se chama Resultados", () => {
    render(<Montado />);
    abrir();
    const campo = screen.getByRole("combobox", { name: "Contato" });
    const alvo = campo.getAttribute("aria-controls");
    expect(alvo).toBeTruthy();
    expect(document.getElementById(alvo!)).toBeInTheDocument();
    expect(screen.getByRole("listbox", { name: "Resultados" })).toBeInTheDocument();
  });

  it("escolhido com nome vazio mostra (sem nome), não o texto de espera", () => {
    render(<Montado inicial={{ id: "c1", nome: "" }} />);
    const campo = screen.getByRole("combobox", { name: "Contato" });
    expect(campo).toHaveTextContent("(sem nome)");
    expect(campo).not.toHaveTextContent("Escolha o contato");
  });

  it("campo obrigatório leva a marca no rótulo e aria-required", () => {
    render(<Montado marca="(obrigatório)" />);
    const campo = screen.getByRole("combobox", { name: "Contato (obrigatório)" });
    expect(campo).toHaveAttribute("aria-required", "true");
  });
});
