import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LinhaFerramenta } from "@/lib/ferramentaExterna";
import { criarBancoFalso } from "@/lib/ferramentaExterna.falso";
import { lerPassosDasConexoes, usePassosDasConexoes } from "./usePassosDasConexoes";

const { falso } = vi.hoisted(() => ({ falso: { atual: null as ReturnType<typeof criarBancoFalso> | null } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => falso.atual!.from(t) } }));
falso.atual = criarBancoFalso();
const banco = falso.atual;

const assentar = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

/** A linha como o cartão recebe (`LinhaFerramenta`), mais a `jornada`, que só o banco falso guarda. */
type LinhaComJornada = LinhaFerramenta & { jornada: unknown };
const linha = (campos: Partial<LinhaComJornada>): LinhaComJornada => ({
  id: "00000000-0000-4000-8000-0000000000a1", org_id: "org-1", nome: "Bling", tipo: "erp", sistema: "bling", origem: "conversa",
  status: "conectando", webhook_endpoint_id: null, segredo: null, created_at: "2026-11-06T10:00:00.000Z",
  updated_at: "2026-11-06T10:00:00.000Z", jornada: {}, ...campos,
});
/** A jornada como a conversa grava: a versão 1 e o passo. */
const jornada = (passo: string, extra: Record<string, unknown> = {}) => ({ v: 1, passo, ...extra });
/** Grava no banco falso (que guarda qualquer coluna). */
const gravar = (...linhas: LinhaComJornada[]) => banco.linhas.push(...(linhas as unknown as typeof banco.linhas));

beforeEach(() => banco.limpar());
afterEach(() => vi.restoreAllMocks());

describe("lerPassosDasConexoes", () => {
  it("lê só o passo e a versão das conexões que faltam terminar, da org", async () => {
    gravar(
      linha({ id: "a", jornada: jornada("chave", { manual: { texto: "um texto comprido" } }) }),
      linha({ id: "b", jornada: jornada("passo_novo") }),
      linha({ id: "c", jornada: {} }),
      linha({ id: "d", status: "conectada", webhook_endpoint_id: "ep-1", jornada: jornada("fim") }),
      linha({ id: "e", org_id: "org-2", jornada: jornada("sistema") }),
    );
    expect(await lerPassosDasConexoes("org-1")).toEqual({ a: "chave" });
    // Nunca a jornada inteira: ela pesa até 220 KB por linha.
    expect(banco.chamadas.at(-1)).toMatchObject({
      op: "select",
      colunas: "id, passo:jornada->>passo, v:jornada->>v",
      filtros: { org_id: "org-1", status: "conectando" },
    });
  });

  it("jornada de outra versão (ou sem versão) fica de fora: a conversa recomeçaria do passo 1", async () => {
    gravar(
      linha({ id: "a", jornada: jornada("chave") }),
      linha({ id: "b", jornada: { v: 2, passo: "chave" } }),
      linha({ id: "c", jornada: { passo: "chave" } }),
    );
    expect(await lerPassosDasConexoes("org-1")).toEqual({ a: "chave" });
  });

  it("falha do banco: lança", async () => {
    banco.erroNaLeitura = { code: "42501", message: "sem permissão" };
    await expect(lerPassosDasConexoes("org-1")).rejects.toMatchObject({ code: "42501" });
  });
});

describe("usePassosDasConexoes", () => {
  it("devolve o passo de cada conexão que falta terminar", async () => {
    const bling = linha({ jornada: jornada("chave") });
    gravar(bling);
    const { result } = renderHook(() => usePassosDasConexoes("org-1", [bling]));
    await assentar();
    expect(result.current).toEqual({ [bling.id]: "chave" });
  });

  it("sem conexão por terminar, ou sem org, não lê nada", async () => {
    const ligada = linha({ status: "conectada", webhook_endpoint_id: "ep-1" });
    renderHook(() => usePassosDasConexoes("org-1", [ligada]));
    renderHook(() => usePassosDasConexoes(null, [linha({ jornada: jornada("chave") })]));
    await assentar();
    expect(banco.chamadas).toHaveLength(0);
  });

  it("lê de novo quando a conversa salva outro passo (o updated_at muda)", async () => {
    const antes = linha({ jornada: jornada("sistema") });
    gravar(antes);
    const { result, rerender } = renderHook(({ linhas }) => usePassosDasConexoes("org-1", linhas), { initialProps: { linhas: [antes] } });
    await assentar();
    expect(result.current).toEqual({ [antes.id]: "sistema" });

    banco.linhas[0].jornada = jornada("conferir");
    rerender({ linhas: [{ ...antes, updated_at: "2026-11-06T11:00:00.000Z" }] });
    await assentar();
    expect(result.current).toEqual({ [antes.id]: "conferir" });
  });

  it("lê de novo ao montar, mesmo com a lista velha (quem volta da conversa pelo voltar do navegador)", async () => {
    const bling = linha({ jornada: jornada("sistema") });
    gravar(bling);
    const primeira = renderHook(() => usePassosDasConexoes("org-1", [bling]));
    await assentar();
    expect(primeira.result.current).toEqual({ [bling.id]: "sistema" });
    primeira.unmount();

    // A conversa andou, mas a lista da tela ainda tem o updated_at de antes.
    banco.linhas[0].jornada = jornada("chave");
    const segunda = renderHook(() => usePassosDasConexoes("org-1", [bling]));
    await assentar();
    expect(segunda.result.current).toEqual({ [bling.id]: "chave" });
  });

  it("quando nada mais falta terminar, o passo lido some (não volta velho depois)", async () => {
    const bling = linha({ jornada: jornada("conferir") });
    gravar(bling);
    const { result, rerender } = renderHook(({ linhas }) => usePassosDasConexoes("org-1", linhas), { initialProps: { linhas: [bling] } });
    await assentar();
    expect(result.current).toEqual({ [bling.id]: "conferir" });

    rerender({ linhas: [{ ...bling, status: "conectada" as const, updated_at: "2026-11-06T11:00:00.000Z" }] });
    await assentar();
    expect(result.current).toEqual({});
  });

  it("na falha, nenhum passo (o cartão diz só “Falta terminar”) e um aviso no console", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const bling = linha({ jornada: jornada("chave") });
    gravar(bling);
    const { result, rerender } = renderHook(({ linhas }) => usePassosDasConexoes("org-1", linhas), { initialProps: { linhas: [bling] } });
    await assentar();
    expect(result.current).toEqual({ [bling.id]: "chave" });

    banco.erroNaLeitura = { message: "rede" };
    rerender({ linhas: [{ ...bling, updated_at: "2026-11-06T11:00:00.000Z" }] });
    await assentar();
    expect(result.current).toEqual({});
    expect(aviso).toHaveBeenCalledWith("Não deu para ler onde as conexões pararam.", { message: "rede" });
  });

  it("a resposta de uma leitura velha não vence a da nova", async () => {
    const bling = linha({ jornada: jornada("sistema") });
    gravar(bling);
    let soltar = () => {};
    banco.segurarProximaLeitura = new Promise<void>((r) => { soltar = r; });
    const { result, rerender } = renderHook(({ linhas }) => usePassosDasConexoes("org-1", linhas), { initialProps: { linhas: [bling] } });
    await assentar();
    expect(result.current).toEqual({});

    banco.linhas[0].jornada = jornada("chave");
    rerender({ linhas: [{ ...bling, updated_at: "2026-11-06T11:00:00.000Z" }] });
    await assentar();
    expect(result.current).toEqual({ [bling.id]: "chave" });

    // A primeira leitura (a foto com "sistema") só responde agora: não vale mais.
    soltar();
    await assentar();
    expect(result.current).toEqual({ [bling.id]: "chave" });
  });
});
