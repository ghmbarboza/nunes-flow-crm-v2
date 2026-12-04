import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EtapaReceita } from "./EtapaReceita";
import { EtapaTeste } from "./EtapaTeste";
import { EtapaFerramenta } from "./EtapaFerramenta";
import { descreverAutenticacao, ESTADO_INICIAL, guardarRascunho, lerRascunho, limparRascunho, totalDePassos } from "./estado";

const RECEITA = {
  versao: 1,
  nome: "Gestor ERP · pedido",
  base_url: "https://api.gestorerp.com.br/v1",
  auth: { tipo: "api_key", em: "header", nome: "X-Api-Key", segredo: "gestor_erp" },
  eventos: { "deal.won": [{ id: "buscar_cliente", metodo: "GET", url: "/clientes" }, { id: "criar_pedido", metodo: "POST", url: "/pedidos" }] },
  teste: { evento: "deal.won", data: {} },
};

const ANALISE = {
  resumo: { "deal.won": [
    { id: "buscar_cliente", titulo: "Procurar o cliente pelo e-mail", faz: "GET /clientes" },
    { id: "criar_pedido", titulo: "Emitir o pedido", faz: "POST /pedidos" },
  ] },
  segredos: [{ servico: "gestor_erp", tipo: "api_key", o_que_colar: "A chave do painel." }],
  teste_cria: "um pedido de R$ 250.",
  suposicoes: ["dados[0].id é o id do cliente"],
  perguntas: ["Onde fica o CPF?"],
};

afterEach(() => limparRascunho());

describe("estado do Studio", () => {
  it("descreve a autenticação em uma frase", () => {
    expect(descreverAutenticacao(RECEITA)).toBe("chave de API no header X-Api-Key (segredo: gestor_erp)");
    expect(descreverAutenticacao({ auth: { tipo: "bearer", segredo: "tiny" } })).toBe("token Bearer (segredo: tiny)");
    expect(descreverAutenticacao({ auth: { tipo: "nenhuma" } })).toMatch(/sem autenticação/);
    expect(descreverAutenticacao(null)).toBe("autenticação não definida");
    expect(totalDePassos(RECEITA)).toBe(2);
  });

  it("o rascunho vive na aba e some quando a integração é ativada", () => {
    guardarRascunho({ ...ESTADO_INICIAL, etapa: "documentacao", ferramenta: "Tiny", objetivo: "pedido" });
    expect(lerRascunho()?.ferramenta).toBe("Tiny");
    guardarRascunho({ ...ESTADO_INICIAL, etapa: "pronto", ferramenta: "Tiny", ativa: true });
    expect(lerRascunho()).toBeNull();
  });
});

describe("EtapaFerramenta", () => {
  it("só deixa continuar com ferramenta, objetivo e pelo menos um evento", () => {
    const onContinuar = vi.fn();
    const { rerender } = render(<EtapaFerramenta ferramenta="" objetivo="" eventos={["deal.won"]} onMudar={vi.fn()} onContinuar={onContinuar} />);
    expect(screen.getByTestId("studio-continuar-ferramenta")).toBeDisabled();
    rerender(<EtapaFerramenta ferramenta="Tiny" objetivo="Criar o pedido no Tiny quando ganhar." eventos={["deal.won"]} onMudar={vi.fn()} onContinuar={onContinuar} />);
    expect(screen.getByTestId("studio-continuar-ferramenta")).toBeEnabled();
    expect(screen.getByTestId("studio-evento-deal.won")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("studio-evento-contact.updated")).toHaveAttribute("aria-checked", "false");
  });
});

describe("EtapaReceita", () => {
  it("mostra os passos em português, o que o teste cria, as perguntas e o JSON atrás de um clique", () => {
    render(<EtapaReceita ferramenta="Gestor ERP" cabe motivo={null} receita={RECEITA} analise={ANALISE} revisao={{ problemas: ["valor em reais"], aplicada: true }} onVoltar={vi.fn()} onContinuar={vi.fn()} onAbrirWebhooks={vi.fn()} />);
    expect(screen.getByText("Quando: Negócio ganho")).toBeInTheDocument();
    expect(screen.getByText("Procurar o cliente pelo e-mail")).toBeInTheDocument();
    expect(screen.getByTestId("studio-teste-cria")).toHaveTextContent("um pedido de R$ 250.");
    expect(screen.getByTestId("studio-perguntas")).toHaveTextContent("Onde fica o CPF?");
    expect(screen.getByTestId("studio-revisao")).toHaveTextContent("O revisor corrigiu");
    expect(screen.getByText(/chave de API no header X-Api-Key/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("studio-ver-json"));
    expect(screen.getByTestId("studio-json")).toHaveTextContent('"segredo": "gestor_erp"');
  });

  it("quando não cabe na v1, explica o motivo e aponta o webhook genérico", () => {
    const abrir = vi.fn();
    render(<EtapaReceita ferramenta="Legado" cabe={false} motivo="A API é SOAP." receita={null} analise={ANALISE} revisao={null} onVoltar={vi.fn()} onContinuar={vi.fn()} onAbrirWebhooks={abrir} />);
    expect(screen.getByTestId("studio-motivo")).toHaveTextContent("A API é SOAP.");
    fireEvent.click(screen.getByTestId("studio-abrir-webhooks"));
    expect(abrir).toHaveBeenCalled();
  });
});

describe("EtapaTeste", () => {
  const base = {
    ferramenta: "Gestor ERP", analise: ANALISE, correcao: null, correcoes: 0, testando: false, corrigindo: false, salvando: false,
    onTestar: vi.fn(), onCorrigir: vi.fn(), onVoltarSegredos: vi.fn(), onAbrirWebhooks: vi.fn(), onContinuar: vi.fn(),
  };

  it("antes de testar, diz o que o teste vai criar", () => {
    render(<EtapaTeste {...base} teste={null} />);
    expect(screen.getByText(/um pedido de R\$ 250/)).toBeInTheDocument();
    expect(screen.getByTestId("studio-testar")).toHaveTextContent("Testar agora");
  });

  it("falhou: o trace mostra o passo que quebrou, com a resposta, e oferece a correção do agente", () => {
    render(<EtapaTeste {...base} teste={{
      ok: false, status_code: 422, resposta: null, erro: "O Gestor recusou o passo criar_pedido (422).",
      trace: [
        { id: "buscar_cliente", metodo: "GET", url: "https://api/clientes", status: 200, ms: 100, captura: { cliente_id: 7001 } },
        { id: "criar_pedido", metodo: "POST", url: "https://api/pedidos", status: 422, ms: 90, resposta: '{"erro":"campos inválidos"}', erro: "O destino respondeu 422." },
      ],
    }} />);
    expect(screen.getByTestId("studio-trace-buscar_cliente")).toHaveAttribute("data-falhou", "false");
    expect(screen.getByTestId("studio-trace-criar_pedido")).toHaveAttribute("data-falhou", "true");
    expect(screen.getByTestId("studio-trace-criar_pedido-resposta")).toHaveTextContent("campos inválidos");
    expect(screen.getByText("cliente_id: 7001")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("studio-corrigir"));
    expect(base.onCorrigir).toHaveBeenCalled();
    expect(screen.getByTestId("studio-testar")).toHaveTextContent("Testar de novo");
  });

  it("depois de três correções, o caminho é o editor em Webhooks", () => {
    render(<EtapaTeste {...base} correcoes={3} teste={{ ok: false, status_code: 500, resposta: null, erro: "Falhou.", trace: [] }} />);
    expect(screen.queryByTestId("studio-corrigir")).not.toBeInTheDocument();
    expect(screen.getByTestId("studio-editar-webhooks")).toBeInTheDocument();
  });

  it("passou: passo pulado aparece como pulado e o botão é Continuar", () => {
    render(<EtapaTeste {...base} teste={{ ok: true, status_code: 201, resposta: null, erro: null, trace: [
      { id: "buscar_cliente", metodo: "GET", url: "https://api/clientes", status: 200, ms: 100, captura: { cliente_id: 7001 } },
      { id: "criar_cliente", pulado: true },
      { id: "criar_pedido", metodo: "POST", url: "https://api/pedidos", status: 201, ms: 120 },
    ] }} />);
    expect(screen.getByText("Funcionou")).toBeInTheDocument();
    expect(screen.getByText(/pulado \(não precisava\)/)).toBeInTheDocument();
    expect(screen.getByTestId("studio-continuar-teste")).toBeInTheDocument();
    expect(screen.queryByTestId("studio-testar")).not.toBeInTheDocument();
  });
});
