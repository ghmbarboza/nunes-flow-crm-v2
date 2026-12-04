import { createElement, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCheckDuplicateContact, type DuplicadoDoContato } from "./useContacts";

type Passo = [string, ...unknown[]];
interface Pedido {
  tabela: string;
  passos: Passo[];
}

const { banco } = vi.hoisted(() => ({
  banco: {
    pedidos: [] as Pedido[],
    /** O que o `ilike` do e-mail devolve (antes da igualdade final). */
    porEmail: [] as unknown[],
    /** O que o `or` do telefone devolve. */
    porTelefone: null as unknown,
    erro: null as { message: string } | null,
  },
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    const pedido: Pedido = { tabela, passos: [] };
    banco.pedidos.push(pedido);
    const elo: Record<string, unknown> = {};
    for (const metodo of ["select", "eq", "neq", "is", "or", "ilike", "limit", "maybeSingle"]) {
      elo[metodo] = (...args: unknown[]) => {
        pedido.passos.push([metodo, ...args]);
        return elo;
      };
    }
    elo.then = (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) => {
      const eTelefone = pedido.passos.some(([m]) => m === "or");
      const resposta = banco.erro
        ? { data: null, error: banco.erro }
        : { data: eTelefone ? banco.porTelefone : banco.porEmail, error: null };
      return Promise.resolve(resposta).then(ok, falha);
    };
    return elo;
  };
  return { supabase: { from } };
});

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return createElement(QueryClientProvider, { client }, children);
}

async function conferir(input: Parameters<ReturnType<typeof useCheckDuplicateContact>["mutateAsync"]>[0]) {
  const { result } = renderHook(() => useCheckDuplicateContact(), { wrapper });
  let resposta: DuplicadoDoContato | undefined;
  await act(async () => {
    resposta = await result.current.mutateAsync(input);
  });
  return resposta!;
}

const pedidoDoEmail = () => banco.pedidos.find((p) => p.passos.some(([m]) => m === "ilike"));
const pedidoDoTelefone = () => banco.pedidos.find((p) => p.passos.some(([m]) => m === "or"));

beforeEach(() => {
  banco.pedidos = [];
  banco.porEmail = [];
  banco.porTelefone = null;
  banco.erro = null;
});

describe("useCheckDuplicateContact: e-mail", () => {
  it("e-mail em outra caixa acha o contato", async () => {
    const ana = { id: "c1", first_name: "Ana", email: "Ana@Empresa.com" };
    banco.porEmail = [ana];
    const r = await conferir({ email: "  ana@empresa.COM " });
    expect(r.porEmail).toEqual(ana);
    expect(r.porTelefone).toBeNull();
    expect(pedidoDoEmail()!.passos).toContainEqual(["ilike", "email", "ana@empresa.COM"]);
  });

  it("escapa % e _ no ilike, para não virarem curinga", async () => {
    await conferir({ email: "jo_ao%1@x.com" });
    expect(pedidoDoEmail()!.passos).toContainEqual(["ilike", "email", "jo\\_ao\\%1@x.com"]);
  });

  it("escapa a barra no ilike: ela vale como o próprio caractere", async () => {
    await conferir({ email: "a\\b@x.com" });
    expect(pedidoDoEmail()!.passos).toContainEqual(["ilike", "email", "a\\\\b@x.com"]);
  });

  it("o `*`, que o PostgREST lê como `%`, vai como `_`, e a igualdade final descarta o falso positivo", async () => {
    // Com `%`, um e-mail com `*` traria muitos outros e poderia deixar o igual fora do limite.
    banco.porEmail = [{ id: "c2", email: "anaXb@x.com" }];
    const r = await conferir({ email: "ana*b@x.com" });
    expect(pedidoDoEmail()!.passos).toContainEqual(["ilike", "email", "ana_b@x.com"]);
    expect(r.porEmail).toBeNull();
  });

  it("ignora mesclado, demonstração e o próprio contato", async () => {
    await conferir({ email: "ana@x.com", excludeId: "c9" });
    const passos = pedidoDoEmail()!.passos;
    expect(passos).toContainEqual(["eq", "org_id", "org-1"]);
    expect(passos).toContainEqual(["is", "merged_into_id", null]);
    expect(passos).toContainEqual(["eq", "is_demo", false]);
    expect(passos).toContainEqual(["neq", "id", "c9"]);
  });

  it("sem e-mail não consulta o e-mail", async () => {
    await conferir({ email: "  ", phone: "11999" });
    expect(pedidoDoEmail()).toBeUndefined();
  });

  it("erro na consulta vira erro da checagem", async () => {
    banco.erro = { message: "caiu" };
    const { result } = renderHook(() => useCheckDuplicateContact(), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync({ email: "ana@x.com" })).rejects.toBeTruthy();
    });
  });
});

describe("useCheckDuplicateContact: telefone", () => {
  it("procura cada número nos dois campos, com o valor entre aspas", async () => {
    await conferir({ phone: "(11) 9999-0000", whatsapp_phone: "5511999990000" });
    const or = pedidoDoTelefone()!.passos.find(([m]) => m === "or")![1] as string;
    expect(or).toBe(
      [
        'phone.eq."(11) 9999-0000"',
        'whatsapp_phone.eq."(11) 9999-0000"',
        'phone.eq."5511999990000"',
        'whatsapp_phone.eq."5511999990000"',
      ].join(","),
    );
  });

  it("aspas e barra dentro do valor vão escapadas, sem quebrar o filtro", async () => {
    await conferir({ phone: 'ramal "2"\\3' });
    const or = pedidoDoTelefone()!.passos.find(([m]) => m === "or")![1] as string;
    expect(or).toBe('phone.eq."ramal \\"2\\"\\\\3",whatsapp_phone.eq."ramal \\"2\\"\\\\3"');
  });

  it("o mesmo número nos dois campos vai uma vez só", async () => {
    await conferir({ phone: "5511", whatsapp_phone: " 5511 " });
    const or = pedidoDoTelefone()!.passos.find(([m]) => m === "or")![1] as string;
    expect(or).toBe('phone.eq."5511",whatsapp_phone.eq."5511"');
  });

  it("devolve quem tem o telefone, sem bloquear pelo e-mail", async () => {
    const beto = { id: "c3", first_name: "Beto", phone: "5511" };
    banco.porTelefone = beto;
    const r = await conferir({ phone: "5511" });
    expect(r).toEqual({ porEmail: null, porTelefone: beto });
  });

  it("ignora mesclado, demonstração e o próprio contato", async () => {
    await conferir({ phone: "5511", excludeId: "c9" });
    const passos = pedidoDoTelefone()!.passos;
    expect(passos).toContainEqual(["is", "merged_into_id", null]);
    expect(passos).toContainEqual(["eq", "is_demo", false]);
    expect(passos).toContainEqual(["neq", "id", "c9"]);
  });

  it("sem telefone nem WhatsApp não consulta", async () => {
    await conferir({ email: "ana@x.com", phone: " ", whatsapp_phone: null });
    expect(pedidoDoTelefone()).toBeUndefined();
  });
});
