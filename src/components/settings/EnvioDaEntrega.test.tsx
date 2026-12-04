import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { useRef, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EnvioDaEntrega, type EntregaParaVer } from "./EnvioDaEntrega";
import {
  AVISO_RECEITA_ANTIGA, DESCRICAO_EVENTO, DESCRICAO_RECEITA, ERRO_ENVIO, ROTULO_CORPO_DA_FALHA, formatarCorpo,
} from "./EnvioDaEntrega.textos";

const { invocar } = vi.hoisted(() => ({ invocar: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: invocar } } }));

const ENTREGA: EntregaParaVer = {
  id: "d-1", event: "deal.won", formato: "receita", last_status_code: 422, last_error: "O destino respondeu 422.",
  last_response: '{"erro":"campos inválidos"}', updated_at: "2026-11-06T12:00:05.000Z", attempts: 1,
};

/** O que a lista de entregas faz: o estado aberto fica fora da linha; o foco volta ao botão. */
function Lista({ entrega }: { entrega: EntregaParaVer }) {
  const [aberta, setAberta] = useState<EntregaParaVer | null>(null);
  const botao = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={botao} type="button" onClick={() => setAberta(entrega)}>Ver o que foi enviado</button>
      <EnvioDaEntrega entrega={aberta} onFechar={() => setAberta(null)} devolverFoco={() => botao.current?.focus()} />
    </>
  );
}

function montar(entrega: EntregaParaVer = ENTREGA) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const r = render(<QueryClientProvider client={cliente}><Lista entrega={entrega} /></QueryClientProvider>);
  return {
    ...r,
    trocar: (nova: EntregaParaVer) => r.rerender(<QueryClientProvider client={cliente}><Lista entrega={nova} /></QueryClientProvider>),
  };
}

const abrir = () => fireEvent.click(screen.getByRole("button", { name: "Ver o que foi enviado" }));
const fechar = async () => {
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};

const RECEITA_EXATA = {
  ok: true, exato: true, formato: "receita", evento: "deal.won",
  autenticacao: "chave de API no parâmetro token (segredo: tiny)",
  passos: [
    {
      id: "buscar_cliente", metodo: "GET", url: "https://api.tiny.com.br/api2/contatos.pesquisa.php?cpf=•••.•••.•••-01",
      headers: { Accept: "application/json" }, corpo: null, quando: null, situacao: "enviado",
    },
    { id: "criar_cliente", metodo: "", url: "", headers: {}, corpo: null, quando: "não achou o cliente", situacao: "pulado" },
    {
      id: "incluir_pedido", metodo: "POST", url: "https://api.tiny.com.br/api2/pedido.incluir.php",
      headers: { "Content-Type": "application/json" }, corpo: '{"pedido":{"cliente_id":7001,"valor":1250.9}}', quando: null, situacao: "enviado",
    },
    { id: "avisar_financeiro", metodo: "POST", url: "", headers: {}, corpo: null, quando: null, situacao: "nao_enviado", observacao: "O passo anterior falhou." },
  ],
  trace: [
    { id: "buscar_cliente", metodo: "GET", url: "https://api.tiny.com.br/…", status: 200, ms: 120, captura: { cliente_id: 7001 }, agora: "2026-11-06T12:00:00.000Z" },
    { id: "criar_cliente", pulado: true, agora: "2026-11-06T12:00:00.000Z" },
    {
      id: "incluir_pedido", metodo: "POST", url: "https://api.tiny.com.br/…", status: 422, ms: 300, resposta: '{"erro":"campos inválidos"}',
      erro: "O destino respondeu 422.", corpo: '{"pedido":{"cliente":"m***@empresa.com"}}', agora: "2026-11-06T12:00:00.000Z",
    },
  ],
};

const FLOWCRM = {
  ok: true, exato: true, formato: "flowcrm", evento: "deal.won", autenticacao: "assinatura HMAC (X-FlowCRM-Signature)",
  passos: [{
    id: "envio", metodo: "POST", url: "https://n8n.empresa.com/webhook/crm",
    headers: { "Content-Type": "application/json", "User-Agent": "FlowCRM-Webhooks/1.0", "X-FlowCRM-Event": "deal.won" },
    corpo: '{"event":"deal.won","data":{"id":"x"}}', quando: null, situacao: "enviado",
    observacao: "A assinatura, o horário e os headers do cadastro não aparecem aqui.",
  }],
  trace: [],
};

/** Erro HTTP da edge function como o supabase-js entrega (o corpo fica na Response). */
const erroHttp = (status: number, corpo: unknown) => new FunctionsHttpError(new Response(JSON.stringify(corpo), { status }));

beforeEach(() => invocar.mockReset());

describe("EnvioDaEntrega", () => {
  it("só busca ao abrir, com a action reconstruir, e mostra cada passo da receita exata", async () => {
    invocar.mockResolvedValue({ data: RECEITA_EXATA, error: null });
    montar();
    expect(invocar).not.toHaveBeenCalled();
    abrir();
    const dialogo = await screen.findByRole("dialog", { name: "O que foi enviado" });
    expect(invocar).toHaveBeenCalledWith("webhook-dispatcher", { body: { action: "reconstruir", delivery_id: "d-1" } });
    expect(dialogo).toHaveTextContent(DESCRICAO_RECEITA);
    await within(dialogo).findByTestId("envio-reconstruido");

    expect(screen.queryByTestId("envio-receita-antiga")).toBeNull();
    expect(screen.getByTestId("envio-autenticacao")).toHaveTextContent("A autenticação não aparece aqui: chave de API no parâmetro token (segredo: tiny).");
    expect(screen.getByTestId("envio-passo-buscar_cliente")).toHaveAttribute("data-situacao", "enviado");
    expect(screen.getByTestId("envio-passo-buscar_cliente")).toHaveTextContent("GET https://api.tiny.com.br/api2/contatos.pesquisa.php");
    expect(screen.getByTestId("envio-passo-buscar_cliente-resultado")).toHaveTextContent("Resposta: HTTP 200 em 120 ms");
    expect(screen.getByTestId("envio-passo-buscar_cliente-headers")).toHaveTextContent("Accept: application/json");
    // Os rótulos da tela em português ("Cabeçalhos", não "Headers").
    expect(dialogo).toHaveTextContent("Cabeçalhos");
    expect(dialogo.textContent).not.toMatch(/Headers/);

    expect(screen.getByTestId("envio-passo-criar_cliente")).toHaveAttribute("data-situacao", "pulado");
    expect(screen.getByTestId("envio-passo-criar_cliente")).toHaveTextContent("Pulado (não precisava)");

    // O corpo JSON sai indentado; o passo que falhou mostra a resposta, o erro e o corpo guardado na falha.
    expect(screen.getByTestId("envio-passo-incluir_pedido-corpo").textContent).toBe(formatarCorpo('{"pedido":{"cliente_id":7001,"valor":1250.9}}'));
    expect(screen.getByTestId("envio-passo-incluir_pedido-corpo").textContent).toContain('\n    "cliente_id": 7001');
    expect(screen.getByTestId("envio-passo-incluir_pedido-resultado")).toHaveTextContent("HTTP 422 em 300 ms");
    expect(screen.getByTestId("envio-passo-incluir_pedido-erro")).toHaveTextContent("O destino respondeu 422.");
    expect(screen.getByTestId("envio-passo-incluir_pedido-resposta")).toHaveTextContent("campos inválidos");
    expect(screen.getByText(ROTULO_CORPO_DA_FALHA)).toBeInTheDocument();
    expect(screen.getByTestId("envio-passo-incluir_pedido-corpo-falha")).toHaveTextContent("m***@empresa.com");

    expect(screen.getByTestId("envio-passo-avisar_financeiro")).toHaveAttribute("data-situacao", "nao_enviado");
    expect(screen.getByTestId("envio-passo-avisar_financeiro")).toHaveTextContent("Não enviado");
    expect(screen.getByTestId("envio-passo-avisar_financeiro")).toHaveTextContent("O passo anterior falhou.");
    // Com trace, a última resposta da linha não se repete.
    expect(screen.queryByTestId("envio-ultima-resposta")).toBeNull();
    expect(dialogo.textContent).not.toMatch(/—/);
  });

  it("receita antiga (exato: false): avisa que mostra com a receita de hoje", async () => {
    invocar.mockResolvedValue({ data: { ...RECEITA_EXATA, exato: false }, error: null });
    montar();
    abrir();
    expect(await screen.findByTestId("envio-receita-antiga")).toHaveTextContent(AVISO_RECEITA_ANTIGA);
  });

  it("formato flowcrm: um passo com o corpo do evento, a assinatura fora da tela e a descrição do formato", async () => {
    invocar.mockResolvedValue({ data: FLOWCRM, error: null });
    montar({ ...ENTREGA, formato: "flowcrm" });
    abrir();
    const passo = await screen.findByTestId("envio-passo-envio");
    expect(passo).toHaveTextContent("POST https://n8n.empresa.com/webhook/crm");
    expect(passo).toHaveTextContent("A assinatura, o horário e os headers do cadastro não aparecem aqui.");
    expect(screen.getByTestId("envio-passo-envio-headers")).toHaveTextContent("X-FlowCRM-Event: deal.won");
    expect(screen.getByTestId("envio-autenticacao")).toHaveTextContent("assinatura HMAC (X-FlowCRM-Signature)");
    const dialogo = screen.getByRole("dialog");
    expect(dialogo).toHaveTextContent(DESCRICAO_EVENTO);
    expect(dialogo).not.toHaveTextContent("respostas guardadas");
  });

  it("3. trace vazio (flowcrm, painel): mostra o status, o erro e a resposta guardados na entrega", async () => {
    invocar.mockResolvedValue({ data: { ...FLOWCRM, formato: "painel_preditivo", autenticacao: "secret no header x-webhook-secret" }, error: null });
    montar({ ...ENTREGA, formato: "painel_preditivo", last_status_code: 500, last_error: "O destino respondeu 500.", last_response: '{"detail":"fora do ar"}' });
    abrir();
    const ultima = await screen.findByTestId("envio-ultima-resposta");
    expect(ultima).toHaveTextContent("Resposta: HTTP 500");
    expect(ultima).toHaveTextContent("O destino respondeu 500.");
    expect(within(ultima).getByLabelText("Trecho da resposta da entrega")).toHaveTextContent('"detail": "fora do ar"');
    expect(screen.getByRole("dialog")).toHaveTextContent(DESCRICAO_EVENTO);
  });

  it("3. sem resposta nenhuma guardada: diz que não houve resposta", async () => {
    invocar.mockResolvedValue({ data: FLOWCRM, error: null });
    montar({ ...ENTREGA, formato: "flowcrm", last_status_code: null, last_error: "Tempo esgotado (10 s).", last_response: null });
    abrir();
    const ultima = await screen.findByTestId("envio-ultima-resposta");
    expect(ultima).toHaveTextContent("Resposta: sem resposta");
    expect(ultima).toHaveTextContent("Tempo esgotado (10 s).");
  });

  it("4. headers quebram a linha, sem rolagem horizontal", async () => {
    invocar.mockResolvedValue({ data: FLOWCRM, error: null });
    montar({ ...ENTREGA, formato: "flowcrm" });
    abrir();
    const headers = await screen.findByTestId("envio-passo-envio-headers");
    expect(headers.className).toMatch(/\bwhitespace-pre-wrap\b/);
    expect(headers.className).toMatch(/\bbreak-all\b/);
    expect(headers.className).not.toMatch(/overflow-(auto|x-auto|scroll|x-scroll)/);
  });

  it("11a. passo não enviado com erro: a mensagem aparece uma vez só", async () => {
    invocar.mockResolvedValue({
      data: {
        ...RECEITA_EXATA,
        passos: [{ id: "criar_cliente", metodo: "POST", url: "", headers: {}, corpo: null, quando: null, situacao: "nao_enviado", observacao: "Não deu para montar a URL: falta cliente.cpf." }],
        trace: [{ id: "criar_cliente", erro: "Não deu para montar a URL: falta cliente.cpf.", agora: "2026-11-06T12:00:00.000Z" }],
      },
      error: null,
    });
    montar();
    abrir();
    const passo = await screen.findByTestId("envio-passo-criar_cliente");
    expect(passo.textContent!.split("Não deu para montar a URL").length - 1).toBe(1);
  });

  it("{ ok: false }: mostra o motivo que o dispatcher deu, sem “Tentar de novo”", async () => {
    invocar.mockResolvedValue({ data: { ok: false, erro: "A receita gravada não é válida: falta base_url." }, error: null });
    montar();
    abrir();
    expect(await screen.findByTestId("envio-erro")).toHaveTextContent("A receita gravada não é válida: falta base_url.");
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).toBeNull();
  });

  it.each([
    [403, "Apenas administradores."],
    [404, "Entrega não encontrada."],
  ])("11b. HTTP %i: mostra a mensagem que veio, sem “Tentar de novo”", async (status, mensagem) => {
    invocar.mockResolvedValue({ data: null, error: erroHttp(status, { error: mensagem }) });
    montar();
    abrir();
    expect(await screen.findByTestId("envio-erro")).toHaveTextContent(mensagem);
    expect(screen.queryByText(ERRO_ENVIO)).toBeNull();
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).toBeNull();
  });

  it("11b. sessão vencida (401): pede para entrar de novo, sem travessão e sem “Tentar de novo”", async () => {
    invocar.mockResolvedValue({ data: null, error: erroHttp(401, { error: "Não autorizado" }) });
    montar();
    abrir();
    const erro = await screen.findByTestId("envio-erro");
    expect(erro).toHaveTextContent(/sessão expirou/i);
    expect(erro.textContent).not.toMatch(/—/);
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).toBeNull();
  });

  it("erro de rede: “Não deu para montar o envio. Tente de novo.” e tentar de novo funciona", async () => {
    invocar.mockResolvedValueOnce({ data: null, error: new Error("Failed to fetch") });
    montar();
    abrir();
    expect(await screen.findByTestId("envio-erro")).toHaveTextContent(ERRO_ENVIO);
    invocar.mockResolvedValueOnce({ data: RECEITA_EXATA, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByTestId("envio-reconstruido")).toBeInTheDocument();
    expect(invocar).toHaveBeenCalledTimes(2);
  });

  it("erro do servidor (500): “Tentar de novo”", async () => {
    invocar.mockResolvedValue({ data: null, error: erroHttp(500, { error: "boom" }) });
    montar();
    abrir();
    expect(await screen.findByTestId("envio-erro")).toHaveTextContent(ERRO_ENVIO);
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeInTheDocument();
  });

  it("11c. a região viva nasce vazia e é preenchida depois (carregando e pronto)", async () => {
    let responder: (v: unknown) => void = () => {};
    invocar.mockReturnValue(new Promise((r) => { responder = r; }));
    montar();
    abrir();
    const regiao = within(await screen.findByRole("dialog")).getByRole("status");
    expect(regiao).toHaveTextContent(/^$/);
    await waitFor(() => expect(regiao).toHaveTextContent("Montando o envio…"));
    await act(async () => { responder({ data: RECEITA_EXATA, error: null }); });
    await waitFor(() => expect(regiao).toHaveTextContent("Envio montado, com 4 passos."));
    expect(within(screen.getByRole("dialog")).getAllByRole("status")).toHaveLength(1);
  });

  it("12. depois de uma nova tentativa (updated_at mudou), reabrir monta de novo", async () => {
    invocar.mockResolvedValue({ data: RECEITA_EXATA, error: null });
    const { trocar } = montar();
    abrir();
    await screen.findByTestId("envio-reconstruido");
    await fechar();
    abrir();
    await screen.findByTestId("envio-reconstruido");
    expect(invocar).toHaveBeenCalledTimes(1);
    await fechar();
    trocar({ ...ENTREGA, updated_at: "2026-11-06T12:05:00.000Z", attempts: 2 });
    abrir();
    await screen.findByTestId("envio-reconstruido");
    await waitFor(() => expect(invocar).toHaveBeenCalledTimes(2));
  });

  it("Esc fecha e o foco volta ao botão", async () => {
    invocar.mockResolvedValue({ data: RECEITA_EXATA, error: null });
    montar();
    const botao = screen.getByRole("button", { name: "Ver o que foi enviado" });
    botao.focus();
    fireEvent.click(botao);
    const dialogo = await screen.findByRole("dialog");
    fireEvent.keyDown(dialogo, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(botao));
  });
});
