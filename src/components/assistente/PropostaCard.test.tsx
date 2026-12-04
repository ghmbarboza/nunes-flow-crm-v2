import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { COLUNAS_DA_PROPOSTA, COLUNAS_DO_ACOMPANHAMENTO, TEXTO_DO_MOTIVO } from "@/lib/assistente/propostas";

const banco = vi.hoisted(() => ({
  linhas: new Map<string, Record<string, unknown>>(),
  /** Colunas cuja leitura falha (rede), até sair daqui. */
  falhar: new Set<string>(),
  rpc: vi.fn(),
}));
const ctx = vi.hoisted(() => ({ atualizarProposta: vi.fn(), iniciar: vi.fn(), terminar: vi.fn(), registrarDecisao: vi.fn() }));
const toastErro = vi.hoisted(() => vi.fn());

vi.mock("sonner", () => ({ toast: { error: toastErro, success: vi.fn() } }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/components/assistente/AssistenteContext", () => ({
  useAssistente: () => ({
    atualizarProposta: ctx.atualizarProposta, acao: { iniciar: ctx.iniciar, terminar: ctx.terminar },
    controleDoShow: { registrarDecisao: ctx.registrarDecisao },
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: banco.rpc,
    from: () => ({
      select: (colunas: string) => ({
        eq: (_c: string, id: string) => ({
          maybeSingle: async () => {
            if (banco.falhar.has(colunas)) return { data: null, error: { message: "Failed to fetch" } };
            const l = banco.linhas.get(id);
            if (!l) return { data: null, error: null };
            return { data: Object.fromEntries(colunas.split(",").map((c) => c.trim()).filter((c) => c in l).map((c) => [c, l[c]])), error: null };
          },
        }),
      }),
    }),
  },
}));

// O diff de verdade, com espião: o trecho não pode ser recalculado a cada tecla.
vi.mock("@/lib/diffDeLinhas", async (original) => {
  const m = await original<typeof import("@/lib/diffDeLinhas")>();
  return { ...m, diffDeLinhas: vi.fn(m.diffDeLinhas) };
});

import { diffDeLinhas } from "@/lib/diffDeLinhas";
import { PropostaCard } from "./PropostaCard";

const ID = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const MUDANCAS = Array.from({ length: 8 }, (_, i) => ({ o_que: `Mudança ${i + 1}`, por_que: `Motivo ${i + 1}`, evidencia: `Evidência ${i + 1}` }));
const pendente = (extra: Record<string, unknown> = {}) => ({
  id: ID, status: "pendente", resumo: "Deixa a IA mais objetiva no WhatsApp.", erro: null,
  criada_em: new Date(Date.now() - 60_000).toISOString(), pronta_em: new Date().toISOString(),
  mudancas: MUDANCAS,
  sugestoes: { mover_para_conhecimento: ["Preço do plano: R$ 99"], para_perfil_origem: ["Anúncio: começar pela oferta"] },
  perguntas: ["Vocês atendem aos sábados?"], o_que_testar: ["Pergunte o preço pelo WhatsApp"],
  conteudo: "Você é a Ana.\nSeja objetiva.\nConsulte a base.", prompt_base: "Você é a Ana.\nPreço: R$ 99.",
  versao_base: 4, versao_aplicada: null, editada: false, ...extra,
});

function Onde() {
  return <span data-testid="onde">{useLocation().pathname + useLocation().search}</span>;
}

function montar(onNavegar = vi.fn(), vistaEm?: number) {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidar = vi.spyOn(cliente, "invalidateQueries");
  const arvore = (children: ReactNode) => (
    <QueryClientProvider client={cliente}>
      <MemoryRouter>{children}<Onde /></MemoryRouter>
    </QueryClientProvider>
  );
  const r = render(arvore(<PropostaCard id={ID} onNavegar={onNavegar} vistaEm={vistaEm} />));
  return { ...r, invalidar, onNavegar };
}

const card = () => screen.findByRole("heading", { name: "Proposta para a IA de atendimento" });

beforeEach(() => {
  banco.linhas.clear();
  banco.falhar.clear();
  banco.rpc.mockReset();
  ctx.atualizarProposta.mockReset();
  ctx.iniciar.mockReset();
  ctx.terminar.mockReset();
  toastErro.mockReset();
});

describe("card pendente", () => {
  it("mostra até 6 mudanças, com o motivo e a evidência", async () => {
    banco.linhas.set(ID, pendente());
    montar();
    await card();
    expect(screen.getByText("Deixa a IA mais objetiva no WhatsApp.")).toBeInTheDocument();
    const itens = screen.getAllByTestId("proposta-mudanca");
    expect(itens).toHaveLength(6);
    expect(within(itens[0]).getByText("Mudança 1").tagName).toBe("STRONG");
    expect(within(itens[0]).getByText("Motivo 1")).toBeInTheDocument();
    expect(within(itens[0]).getByText("Com base em: Evidência 1")).toBeInTheDocument();
    expect(screen.queryByText("Mudança 7")).toBeNull();
  });

  it("mostra perguntas, o que testar e os links de Conhecimento e Por origem", async () => {
    banco.linhas.set(ID, pendente());
    const { onNavegar } = montar();
    await card();
    expect(within(screen.getByTestId("proposta-perguntas")).getByText("Antes de aplicar, me conte")).toBeInTheDocument();
    expect(screen.getByText("Vocês atendem aos sábados?")).toBeInTheDocument();
    expect(within(screen.getByTestId("proposta-testar")).getByText("Para testar depois de aplicar")).toBeInTheDocument();
    expect(screen.getByText("Pergunte o preço pelo WhatsApp")).toBeInTheDocument();
    expect(screen.getByText("Preço do plano: R$ 99")).toBeInTheDocument();
    expect(screen.getByText("Anúncio: começar pela oferta")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir Conhecimento" })).toHaveAttribute("href", "/settings/ia?aba=knowledge");
    expect(screen.getByRole("link", { name: "Abrir Por origem" })).toHaveAttribute("href", "/settings/ia?aba=origens");
    fireEvent.click(screen.getByRole("link", { name: "Abrir Conhecimento" }));
    expect(screen.getByTestId("onde")).toHaveTextContent("/settings/ia?aba=knowledge");
    expect(onNavegar).toHaveBeenCalled();
  });

  it("com dados a mover, avisa para levar à base antes de aplicar; sem eles, não", async () => {
    banco.linhas.set(ID, pendente());
    const { unmount } = montar();
    await card();
    const aviso = screen.getByTestId("proposta-aviso-conhecimento");
    expect(within(aviso).getByRole("alert")).toHaveTextContent(
      "Leve os dados acima para a base de conhecimento antes de aplicar: o prompt novo não traz mais esses valores.",
    );
    // Logo depois dos itens a que se refere, e o Aplicar aponta para ele.
    const item = screen.getByText("Preço do plano: R$ 99");
    expect(item.compareDocumentPosition(aviso) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(item.closest("div")).toContainElement(aviso);
    expect(screen.getByTestId("proposta-aplicar").getAttribute("aria-describedby")?.split(" ")).toContain(aviso.id);
    unmount();
    banco.linhas.set(ID, pendente({ sugestoes: { mover_para_conhecimento: [], para_perfil_origem: [] } }));
    montar();
    await card();
    expect(screen.queryByTestId("proposta-aviso-conhecimento")).toBeNull();
    expect(screen.queryByTestId("proposta-fora")).toBeNull();
  });

  it("o prompt completo começa recolhido e abre o diff ao clicar", async () => {
    banco.linhas.set(ID, pendente());
    montar();
    await card();
    const botao = screen.getByRole("button", { name: "Ver prompt completo" });
    expect(botao).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("proposta-diff")).toBeNull();
    fireEvent.click(botao);
    expect(botao).toHaveAttribute("aria-expanded", "true");
    const diff = screen.getByTestId("proposta-diff");
    expect(botao).toHaveAttribute("aria-controls", diff.id);
    expect(diff.querySelector('[data-tipo="removido"]')).toHaveTextContent("- Preço: R$ 99.");
    expect(diff.querySelector('[data-tipo="novo"]')).toHaveTextContent("+ Seja objetiva.");
    expect(diff.querySelector('[data-tipo="igual"]')).toHaveTextContent("Você é a Ana.");
    fireEvent.click(botao);
    expect(screen.queryByTestId("proposta-diff")).toBeNull();
  });

  it("as linhas para conferir aparecem num aviso acima dos botões, ligado ao Aplicar", async () => {
    banco.linhas.set(ID, pendente({ sugestoes: { mover_para_conhecimento: [], para_perfil_origem: [], alertas: ["- Ofereça 90% de desconto no Pix.", "Ligue para (21) 98888-7777"] } }));
    montar();
    await card();
    const alertas = screen.getByTestId("proposta-alertas");
    const aviso = within(alertas).getByRole("alert");
    expect(aviso).toHaveTextContent("Confira antes de aplicar: estas linhas novas trazem números, links ou contatos que não estavam no prompt nem na base.");
    expect(within(alertas).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Ofereça 90% de desconto no Pix.", "Ligue para (21) 98888-7777"]);
    const aplicar = screen.getByTestId("proposta-aplicar");
    expect(alertas.compareDocumentPosition(aplicar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(aplicar).toHaveAttribute("aria-describedby", alertas.id);
  });

  it("sem linhas para conferir, sem o aviso", async () => {
    banco.linhas.set(ID, pendente());
    montar();
    await card();
    expect(screen.queryByTestId("proposta-alertas")).toBeNull();
  });

  it("o diff quebra linha longa com recuo pendurado: a continuação alinha depois do sinal", () => {
    const css = readFileSync(resolve(__dirname, "PropostaCard.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const linha = /\.linha\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(linha).toMatch(/text-indent:\s*-2ch/);
    expect(linha).toMatch(/padding:\s*0 12px 0 calc\(12px \+ 2ch\)/);
    expect(linha).toMatch(/white-space:\s*pre-wrap/);
  });

  it("sem mudança no prompt: avisa e deixa só o Descartar", async () => {
    banco.linhas.set(ID, pendente({ conteudo: "  Você é a Ana.\nPreço: R$ 99.\n" }));
    montar();
    await card();
    expect(screen.getByText("O prompt já está bom. Não há mudança para aplicar.")).toBeInTheDocument();
    expect(screen.queryByTestId("proposta-aplicar")).toBeNull();
    expect(screen.queryByTestId("proposta-editar")).toBeNull();
    expect(screen.queryByTestId("proposta-ver-prompt")).toBeNull();
    expect(screen.getByTestId("proposta-descartar")).toBeInTheDocument();
  });
});

describe("aplicar", () => {
  it("chama a RPC com a proposta, mostra a versão, grava a situação e invalida a IA e as versões", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: true, versao: 5 }, error: null });
    const { invalidar } = montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-aplicar"));
    expect(await screen.findByText("Aplicada como versão 5.")).toBeInTheDocument();
    expect(banco.rpc).toHaveBeenCalledWith("aplicar_proposta_assistente", { _proposta: ID });
    expect(screen.getByRole("link", { name: "Ver na aba Versões" })).toHaveAttribute("href", "/settings/ia?aba=versions");
    expect(screen.getByText(/Dá para voltar por lá\./)).toBeInTheDocument();
    expect(ctx.atualizarProposta).toHaveBeenCalledWith(ID, { situacao: "aplicada" });
    const chaves = invalidar.mock.calls.map(([f]) => JSON.stringify(f?.queryKey));
    expect(chaves).toContain(JSON.stringify(["ai-config", "org-1"]));
    expect(chaves).toContain(JSON.stringify(["prompt-versions", "org-1"]));
  });

  it("liga a ação antes de chamar e desliga no fim; os botões travam durante", async () => {
    banco.linhas.set(ID, pendente());
    let soltar: (v: unknown) => void = () => {};
    banco.rpc.mockReturnValue(new Promise((ok) => { soltar = ok; }));
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-aplicar"));
    expect(ctx.iniciar).toHaveBeenCalledWith(`aplicar:${ID}`);
    expect(ctx.terminar).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("proposta-aplicar")).toHaveAttribute("aria-busy", "true"));
    expect(screen.getByTestId("proposta-editar")).toBeDisabled();
    expect(screen.getByTestId("proposta-descartar")).toBeDisabled();
    // Clique repetido não chama de novo.
    fireEvent.click(screen.getByTestId("proposta-aplicar"));
    expect(banco.rpc).toHaveBeenCalledTimes(1);
    await act(async () => { soltar({ data: { ok: true, versao: 6 }, error: null }); });
    await waitFor(() => expect(ctx.terminar).toHaveBeenCalledWith(`aplicar:${ID}`));
  });

  it("prompt_mudou: mostra o aviso, nenhum sucesso, e só o Descartar fica", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: false, motivo: "prompt_mudou" }, error: null });
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-aplicar"));
    const aviso = await screen.findByTestId("proposta-prompt-mudou");
    expect(within(aviso).getByRole("alert")).toHaveTextContent(TEXTO_DO_MOTIVO.prompt_mudou);
    expect(TEXTO_DO_MOTIVO.prompt_mudou).toContain("Peça uma nova proposta.");
    expect(screen.queryByText(/Aplicada/)).toBeNull();
    expect(ctx.atualizarProposta).not.toHaveBeenCalled();
    expect(ctx.terminar).toHaveBeenCalledWith(`aplicar:${ID}`);
    await waitFor(() => expect(screen.queryByTestId("proposta-aplicar")).toBeNull());
    expect(screen.queryByTestId("proposta-editar")).toBeNull();
    expect(screen.queryByTestId("proposta-aviso-conhecimento")).toBeNull();
    expect(screen.getByTestId("proposta-descartar")).not.toBeDisabled();
    // O Aplicar, que tinha o foco, some: o foco vai para o Descartar.
    await waitFor(() => expect(screen.getByTestId("proposta-descartar")).toHaveFocus());
  });

  it("prompt_mudou no editor: o editor fecha e só o Descartar fica, com o aviso", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: false, motivo: "prompt_mudou" }, error: null });
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-editar"));
    fireEvent.click(screen.getByRole("button", { name: "Aplicar o texto editado" }));
    expect(await screen.findByTestId("proposta-prompt-mudou")).toHaveTextContent(TEXTO_DO_MOTIVO.prompt_mudou);
    expect(screen.queryByLabelText("Texto do prompt")).toBeNull();
    expect(screen.queryByTestId("proposta-aplicar")).toBeNull();
    expect(screen.getByTestId("proposta-descartar")).toBeInTheDocument();
  });

  it("ja_aplicada: o card e a mensagem passam a aplicada, com a versão que o banco devolveu", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: false, motivo: "ja_aplicada", versao: 7 }, error: null });
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-aplicar"));
    expect(await screen.findByText("Aplicada como versão 7.")).toBeInTheDocument();
    expect(ctx.atualizarProposta).toHaveBeenCalledWith(ID, { situacao: "aplicada" });
  });

  it("descartada (em outro lugar): o card e a mensagem passam a descartada", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: false, motivo: "descartada" }, error: null });
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-aplicar"));
    expect(await screen.findByText("Proposta descartada. Nada mudou na IA.")).toBeInTheDocument();
    expect(ctx.atualizarProposta).toHaveBeenCalledWith(ID, { situacao: "descartada" });
  });

  it("descartar a que já foi aplicada: mostra a aplicada, com a versão", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: false, motivo: "ja_aplicada", versao: 3 }, error: null });
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-descartar"));
    expect(await screen.findByText("Aplicada como versão 3.")).toBeInTheDocument();
    expect(ctx.atualizarProposta).toHaveBeenCalledWith(ID, { situacao: "aplicada" });
  });

  it("erro de rede: toast de erro e a ação termina", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockRejectedValue(new Error("Failed to fetch"));
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-aplicar"));
    await waitFor(() => expect(toastErro).toHaveBeenCalled());
    expect(ctx.terminar).toHaveBeenCalledWith(`aplicar:${ID}`);
    expect(screen.queryByText(/Aplicada/)).toBeNull();
    expect(screen.getByTestId("proposta-aplicar")).not.toHaveAttribute("aria-busy");
  });

  it("editar antes de aplicar: manda o texto editado em _prompt; cancelar volta", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: true, versao: 5 }, error: null });
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-editar"));
    const campo = screen.getByLabelText("Texto do prompt");
    expect(campo).toHaveValue("Você é a Ana.\nSeja objetiva.\nConsulte a base.");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByLabelText("Texto do prompt")).toBeNull();
    fireEvent.click(screen.getByTestId("proposta-editar"));
    fireEvent.change(screen.getByLabelText("Texto do prompt"), { target: { value: "Prompt do jeito da Ana" } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar o texto editado" }));
    expect(await screen.findByText("Aplicada como versão 5.")).toBeInTheDocument();
    expect(banco.rpc).toHaveBeenCalledWith("aplicar_proposta_assistente", { _proposta: ID, _prompt: "Prompt do jeito da Ana" });
  });

  it("texto editado em branco: o banco recusa e o aviso aparece no editor", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: false, motivo: "vazia" }, error: null });
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-editar"));
    fireEvent.change(screen.getByLabelText("Texto do prompt"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar o texto editado" }));
    expect(within(await screen.findByTestId("proposta-aviso")).getByRole("alert")).toHaveTextContent(TEXTO_DO_MOTIVO.vazia);
    expect(screen.getByLabelText("Texto do prompt")).toBeInTheDocument();
  });

  it("entrar no editor fecha o diff (cada tecla não redesenha o prompt inteiro)", async () => {
    banco.linhas.set(ID, pendente());
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-ver-prompt"));
    expect(screen.getByTestId("proposta-diff")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("proposta-editar"));
    expect(screen.queryByTestId("proposta-diff")).toBeNull();
    expect(screen.getByTestId("proposta-ver-prompt")).toHaveAttribute("aria-expanded", "false");
  });
});

describe("foco e leitor de tela", () => {
  const estado = () => screen.getByTestId("proposta-estado");

  it("a região de status fixa diz o estado do card, e é a mesma em cada estado", async () => {
    banco.linhas.set(ID, pendente({ status: "gerando" }));
    const { unmount } = montar();
    await screen.findByTestId("proposta-progresso");
    const regiao = estado();
    expect(regiao).toHaveAttribute("role", "status");
    expect(regiao).toHaveClass("sr-only");
    expect(regiao).toHaveTextContent("Preparando a proposta");
    unmount();

    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: true, versao: 5 }, error: null });
    montar();
    await card();
    const pronta = estado();
    expect(pronta).toHaveTextContent("Proposta pronta");
    fireEvent.click(screen.getByTestId("proposta-aplicar"));
    await screen.findByText("Aplicada como versão 5.");
    // O mesmo nó: o leitor de tela anuncia a troca do texto.
    expect(estado()).toBe(pronta);
    expect(pronta).toHaveTextContent("Aplicada como versão 5");
  });

  it("falhou e descartada também têm o texto do estado", async () => {
    banco.linhas.set(ID, pendente({ status: "falhou" }));
    const { unmount } = montar();
    await screen.findByTestId("proposta-falhou");
    expect(estado()).toHaveTextContent("A proposta falhou");
    unmount();
    banco.linhas.set(ID, pendente({ status: "descartada" }));
    montar();
    await screen.findByTestId("proposta-descartada");
    expect(estado()).toHaveTextContent("Proposta descartada");
  });

  it("depois de Aplicar, o foco vai para o desfecho", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: true, versao: 5 }, error: null });
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-aplicar"));
    await screen.findByText("Aplicada como versão 5.");
    await waitFor(() => expect(screen.getByTestId("proposta-aplicada")).toHaveFocus());
  });

  it("depois de Descartar, o foco vai para o desfecho", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-descartar"));
    await screen.findByTestId("proposta-descartada");
    await waitFor(() => expect(screen.getByTestId("proposta-descartada")).toHaveFocus());
  });

  it("Editar leva o foco ao campo; Cancelar devolve ao botão de editar", async () => {
    banco.linhas.set(ID, pendente());
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-editar"));
    await waitFor(() => expect(screen.getByLabelText("Texto do prompt")).toHaveFocus());
    fireEvent.click(screen.getByTestId("proposta-cancelar"));
    await waitFor(() => expect(screen.getByTestId("proposta-editar")).toHaveFocus());
  });
});

describe("descartar", () => {
  it("chama a RPC, mostra a descartada e grava a situação", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-descartar"));
    expect(await screen.findByText("Proposta descartada. Nada mudou na IA.")).toBeInTheDocument();
    expect(banco.rpc).toHaveBeenCalledWith("descartar_proposta_assistente", { _proposta: ID });
    expect(ctx.atualizarProposta).toHaveBeenCalledWith(ID, { situacao: "descartada" });
    expect(ctx.iniciar).not.toHaveBeenCalled();
  });
});

describe("outras situações", () => {
  it("gerando: as 3 etapas, os segundos e o aviso de tempo", async () => {
    banco.linhas.set(ID, pendente({ status: "gerando", criada_em: new Date(Date.now() - 12_000).toISOString() }));
    montar();
    const progresso = await screen.findByTestId("proposta-progresso");
    expect(progresso).toHaveTextContent("Preparando a proposta");
    expect(progresso).toHaveTextContent("Li o seu negócio e a configuração da IA");
    expect(progresso).toHaveTextContent("Escrevendo a proposta");
    expect(progresso).toHaveTextContent("Conferindo antes de mostrar");
    expect(progresso).toHaveTextContent("Leva cerca de 1 minuto. Pode continuar usando o CRM.");
    expect(Number(screen.getByTestId("proposta-segundos").textContent?.replace(" s", ""))).toBeGreaterThanOrEqual(12);
    expect(screen.queryByTestId("proposta-aplicar")).toBeNull();
  });

  it("gerando há mais de 3 minutos aparece como falhou", async () => {
    banco.linhas.set(ID, pendente({ status: "gerando", criada_em: new Date(Date.now() - 4 * 60_000).toISOString() }));
    montar();
    const falhou = await screen.findByTestId("proposta-falhou");
    expect(falhou).toHaveTextContent("Não consegui terminar a proposta.");
    expect(falhou).toHaveTextContent("Peça de novo.");
    expect(falhou).not.toHaveTextContent("limite");
    expect(screen.queryByTestId("proposta-progresso")).toBeNull();
  });

  it("relógio do computador adiantado: com vistaEm, conta de quando o navegador viu a proposta", async () => {
    // Pelo relógio daqui, o banco criou a proposta há 10 minutos.
    banco.linhas.set(ID, pendente({ status: "gerando", criada_em: new Date(Date.now() - 10 * 60_000).toISOString() }));
    montar(vi.fn(), Date.now() - 5_000);
    await screen.findByTestId("proposta-progresso");
    const segundos = Number(screen.getByTestId("proposta-segundos").textContent?.replace(" s", ""));
    expect(segundos).toBeGreaterThanOrEqual(5);
    expect(segundos).toBeLessThan(10);
    expect(screen.queryByTestId("proposta-falhou")).toBeNull();
  });

  it("erro na leitura completa: mensagem com Tentar de novo, que relê", async () => {
    banco.linhas.set(ID, pendente());
    banco.falhar.add(COLUNAS_DA_PROPOSTA);
    montar();
    const erro = await screen.findByTestId("proposta-erro");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não consegui abrir a proposta.");
    expect(screen.queryByText("Abrindo a proposta…")).toBeNull();
    banco.falhar.clear();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(await card()).toBeInTheDocument();
  });

  it("erro na leitura leve também mostra Tentar de novo", async () => {
    banco.linhas.set(ID, pendente());
    banco.falhar.add(COLUNAS_DO_ACOMPANHAMENTO);
    montar();
    const erro = await screen.findByTestId("proposta-erro");
    banco.falhar.clear();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(await card()).toBeInTheDocument();
  });

  it("falhou mostra o erro gravado", async () => {
    banco.linhas.set(ID, pendente({ status: "falhou", erro: "O provedor demorou demais." }));
    montar();
    expect(await screen.findByTestId("proposta-falhou")).toHaveTextContent("O provedor demorou demais.");
  });

  it("aberta de novo, a aplicada não pede os prompts: a versão vem nas colunas leves", async () => {
    banco.linhas.set(ID, pendente({ status: "aplicada", versao_aplicada: 7 }));
    banco.falhar.add(COLUNAS_DA_PROPOSTA);
    montar();
    expect(await screen.findByText("Aplicada como versão 7.")).toBeInTheDocument();
    expect(screen.queryByTestId("proposta-erro")).toBeNull();
  });

  it("aberta de novo: a aplicada mostra a versão e o link; a descartada, o texto dela", async () => {
    banco.linhas.set(ID, pendente({ status: "aplicada", versao_aplicada: 7 }));
    const { unmount } = montar();
    expect(await screen.findByText("Aplicada como versão 7.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver na aba Versões" })).toBeInTheDocument();
    unmount();
    banco.linhas.set(ID, pendente({ status: "descartada" }));
    montar();
    expect(await screen.findByText("Proposta descartada. Nada mudou na IA.")).toBeInTheDocument();
  });

  it("proposta que não existe: diz que não encontrou", async () => {
    montar();
    expect(await screen.findByText(TEXTO_DO_MOTIVO.nao_encontrada)).toBeInTheDocument();
  });
});

describe("o trecho que muda", () => {
  const base = Array.from({ length: 12 }, (_, i) => `Regra ${i + 1}.`);
  /** O prompt de base com as linhas de `trocas` (índice) trocadas. */
  const comTrocas = (...trocas: number[]) => base.map((l, i) => (trocas.includes(i) ? `${l} Nova.` : l)).join("\n");
  const trecho = () => screen.getByRole("region", { name: "O trecho do prompt que muda" });

  it("mudança de 1 linha: o trecho aberto, sem clique, com os pulos e a frase no singular", async () => {
    banco.linhas.set(ID, pendente({ prompt_base: base.join("\n"), conteudo: comTrocas(5) }));
    montar();
    await card();
    expect(screen.getByText("O trecho que muda")).toBeInTheDocument();
    expect(screen.getByText("Muda 1 linha do prompt. O resto fica igual.")).toBeInTheDocument();
    const regiao = trecho();
    expect(regiao).toHaveAttribute("data-testid", "proposta-trecho");
    const itens = Array.from(regiao.children).map((el) => el.textContent);
    expect(itens).toEqual(["4 linhas iguais", "  Regra 5.", "- Regra 6.", "+ Regra 6. Nova.", "  Regra 7.", "5 linhas iguais"]);
    expect(within(regiao).getAllByTestId("proposta-trecho-pulo")).toHaveLength(2);
    // O mesmo visual do diff completo: as linhas nova e removida levam as mesmas classes.
    const diffCompleto = () => screen.getByTestId("proposta-diff");
    fireEvent.click(screen.getByTestId("proposta-ver-prompt"));
    expect(regiao.querySelector('[data-tipo="novo"]')?.className).toBe(diffCompleto().querySelector('[data-tipo="novo"]')?.className);
    expect(regiao.querySelector('[data-tipo="removido"]')?.className).toBe(diffCompleto().querySelector('[data-tipo="removido"]')?.className);
  });

  it("1 linha igual que sobraria fica à vista, sem pulo", async () => {
    banco.linhas.set(ID, pendente({ prompt_base: base.slice(0, 4).join("\n"), conteudo: ["Regra 1.", "Regra 2.", "Regra 3. Nova.", "Regra 4."].join("\n") }));
    montar();
    await card();
    expect(within(trecho()).queryByTestId("proposta-trecho-pulo")).toBeNull();
    expect(trecho()).toHaveTextContent("Regra 1.");
  });

  it("3 linhas usa o plural", async () => {
    banco.linhas.set(ID, pendente({ prompt_base: base.join("\n"), conteudo: comTrocas(2, 3, 4) }));
    montar();
    await card();
    expect(screen.getByText("Muda 3 linhas do prompt. O resto fica igual.")).toBeInTheDocument();
  });

  it("10 linhas ainda mostra o trecho; 11 linhas não mostra", async () => {
    banco.linhas.set(ID, pendente({ prompt_base: base.join("\n"), conteudo: comTrocas(0, 1, 2, 3, 4, 5, 6, 7, 8, 9) }));
    const { unmount } = montar();
    await card();
    expect(screen.getByText("Muda 10 linhas do prompt. O resto fica igual.")).toBeInTheDocument();
    unmount();
    banco.linhas.set(ID, pendente({ prompt_base: base.join("\n"), conteudo: comTrocas(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10) }));
    montar();
    await card();
    expect(screen.queryByTestId("proposta-trecho")).toBeNull();
    expect(screen.queryByText("O trecho que muda")).toBeNull();
    expect(screen.getByTestId("proposta-ver-prompt")).toBeInTheDocument();
  });

  it("sem mudança, sem o trecho", async () => {
    banco.linhas.set(ID, pendente({ prompt_base: base.join("\n"), conteudo: `${base.join("\n")}\n` }));
    montar();
    await card();
    expect(screen.queryByTestId("proposta-trecho")).toBeNull();
  });

  it("editar esconde o trecho; cancelar mostra de novo", async () => {
    banco.linhas.set(ID, pendente({ prompt_base: base.join("\n"), conteudo: comTrocas(5) }));
    montar();
    await card();
    expect(trecho()).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("proposta-editar"));
    expect(screen.queryByTestId("proposta-trecho")).toBeNull();
    fireEvent.click(screen.getByTestId("proposta-cancelar"));
    expect(screen.getByTestId("proposta-trecho")).toBeInTheDocument();
  });

  it("digitar no editor não recalcula o diff do trecho", async () => {
    banco.linhas.set(ID, pendente({ prompt_base: base.join("\n"), conteudo: comTrocas(5) }));
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-editar"));
    const antes = vi.mocked(diffDeLinhas).mock.calls.length;
    const campo = screen.getByTestId("proposta-editor-texto");
    fireEvent.change(campo, { target: { value: "a" } });
    fireEvent.change(campo, { target: { value: "ab" } });
    fireEvent.change(campo, { target: { value: "abc" } });
    expect(vi.mocked(diffDeLinhas).mock.calls.length).toBe(antes);
  });

  it("abrir o \"Ver prompt completo\" não calcula o diff de novo: o trecho e o prompt usam o mesmo", async () => {
    banco.linhas.set(ID, pendente({ prompt_base: base.join("\n"), conteudo: comTrocas(5) }));
    montar();
    await card();
    expect(trecho()).toBeInTheDocument();
    const antes = vi.mocked(diffDeLinhas).mock.calls.length;
    fireEvent.click(screen.getByTestId("proposta-ver-prompt"));
    expect(screen.getByTestId("proposta-diff")).toBeInTheDocument();
    expect(vi.mocked(diffDeLinhas).mock.calls.length).toBe(antes);
  });

  it("o trecho vem antes do \"Ver prompt completo\"", async () => {
    banco.linhas.set(ID, pendente({ prompt_base: base.join("\n"), conteudo: comTrocas(5) }));
    montar();
    await card();
    const posicao = trecho().compareDocumentPosition(screen.getByTestId("proposta-ver-prompt"));
    expect(posicao & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("o show do cursor", () => {
  it("aplicar e descartar no card passam o resultado do banco ao show", async () => {
    banco.linhas.set(ID, pendente());
    banco.rpc.mockResolvedValue({ data: { ok: false, motivo: "prompt_mudou" }, error: null });
    ctx.registrarDecisao.mockClear();
    montar();
    await card();
    fireEvent.click(screen.getByTestId("proposta-aplicar"));
    await waitFor(() => expect(ctx.registrarDecisao).toHaveBeenCalledWith(ID, { ok: false, motivo: "prompt_mudou" }, "aplicar"));
    banco.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    fireEvent.click(screen.getByTestId("proposta-descartar"));
    await waitFor(() => expect(ctx.registrarDecisao).toHaveBeenCalledWith(ID, { ok: true }, "descartar"));
  });
});
