// Guarda do domínio (supabase/functions/_shared/conexao/cartaoAssinado.ts):
// a assinatura que o integration-studio põe na receita fora do catálogo e que
// a `conexao preparar` confere.
import { describe, it, expect } from "vitest";
import jsonata from "jsonata";
import {
  ROTULO_DO_CARTAO, aprovarReceita, assinarCartao, conferirCartao, hostsCanonicos, hostsDaReceita, hostsForaDaLista, jsonEstavel,
  type DadosDoCartao,
} from "../../supabase/functions/_shared/conexao/cartaoAssinado";

const compilar = (e: string) => jsonata(e);
const SEGREDO = "service-role-de-teste";
const ORG = "11111111-1111-4111-8111-111111111111";
const OUTRA_ORG = "22222222-2222-4222-8222-222222222222";
const CONEXAO = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";
const OUTRA_CONEXAO = "9a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";

function receita(): Record<string, unknown> {
  return {
    versao: 1,
    base_url: "https://api.gestaofacil.com.br/v1",
    auth: { tipo: "oauth2_refresh", segredo: "conexao", token_url: "https://auth.gestaofacil.com.br/token" },
    leituras: {
      clientes: { passo: { id: "c", metodo: "GET", url: "/clientes" } },
      produtos: { passo: { id: "p", metodo: "GET", url: "= 'https://estoque.gestaofacil.com.br/itens?p=' & pagina" } },
    },
  };
}

const dados = (d: Partial<DadosDoCartao> = {}): DadosDoCartao => ({
  org_id: ORG, ferramenta_id: CONEXAO, hosts: hostsDaReceita(receita(), compilar), receita: receita(), ...d,
});

describe("hostsDaReceita", () => {
  it("base_url, token_url e as URLs dos passos, em minúsculas, ordenados e sem repetir", () => {
    const r = receita();
    r.base_url = "https://API.GestaoFacil.com.br./v1";
    expect(hostsDaReceita(r, compilar)).toEqual(["api.gestaofacil.com.br", "auth.gestaofacil.com.br", "estoque.gestaofacil.com.br"]);
  });

  it("sem o compilador, a URL em expressão não entra (e hostsForaDaLista a recusa)", () => {
    expect(hostsDaReceita(receita())).toEqual(["api.gestaofacil.com.br", "auth.gestaofacil.com.br"]);
    expect(hostsForaDaLista(receita(), ["api.gestaofacil.com.br", "auth.gestaofacil.com.br"])).toEqual([
      expect.stringMatching(/^endereço sem host fixo/),
    ]);
  });

  it("porta fora da padrão não passa pelo host aprovado sem porta; a 443 explícita passa", () => {
    const aprovados = hostsDaReceita(receita(), compilar);
    const outraPorta = receita();
    outraPorta.base_url = "https://api.gestaofacil.com.br:8443/v1";
    expect(hostsForaDaLista(outraPorta, aprovados, compilar)).toEqual(["host fora do aprovado: api.gestaofacil.com.br:8443"]);
    const portaPadrao = receita();
    portaPadrao.base_url = "https://api.gestaofacil.com.br:443/v1";
    expect(hostsForaDaLista(portaPadrao, aprovados, compilar)).toEqual([]);
  });

  it("hostsForaDaLista: vazio dentro da lista; aponta o host a mais", () => {
    const aprovados = hostsDaReceita(receita(), compilar);
    expect(hostsForaDaLista(receita(), aprovados, compilar)).toEqual([]);
    const r = receita();
    (r.leituras as { clientes: { passo: { url: string } } }).clientes.passo.url = "https://mau.exemplo.app/clientes";
    expect(hostsForaDaLista(r, aprovados, compilar)).toEqual(["host fora do aprovado: mau.exemplo.app"]);
  });

  it("hostsCanonicos ignora o que não é texto", () => {
    expect(hostsCanonicos(["B.com", "a.com", "b.com", 3, null, ""])).toEqual(["a.com", "b.com"]);
  });
});

describe("assinarCartao e conferirCartao", () => {
  it("a assinatura válida confere", async () => {
    const a = await assinarCartao(SEGREDO, dados());
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await conferirCartao(SEGREDO, dados(), a)).toBe(true);
  });

  it("a ordem das chaves e dos hosts não muda a assinatura (a receita volta do jsonb em outra ordem)", async () => {
    const a = await assinarCartao(SEGREDO, dados());
    const reordenada = JSON.parse(jsonEstavel(receita())) as Record<string, unknown>;
    const invertida = Object.fromEntries(Object.entries(reordenada).reverse());
    const hosts = [...dados().hosts].reverse().map((h) => h.toUpperCase());
    expect(await conferirCartao(SEGREDO, dados({ receita: invertida, hosts }), a)).toBe(true);
  });

  it("outra org não confere", async () => {
    const a = await assinarCartao(SEGREDO, dados());
    expect(await conferirCartao(SEGREDO, dados({ org_id: OUTRA_ORG }), a)).toBe(false);
  });

  it("outra conexão não confere", async () => {
    const a = await assinarCartao(SEGREDO, dados());
    expect(await conferirCartao(SEGREDO, dados({ ferramenta_id: OUTRA_CONEXAO }), a)).toBe(false);
  });

  it("um host a mais não confere", async () => {
    const a = await assinarCartao(SEGREDO, dados());
    expect(await conferirCartao(SEGREDO, dados({ hosts: [...dados().hosts, "mau.exemplo.app"] }), a)).toBe(false);
  });

  it("receita trocada não confere (mesmo com os mesmos hosts)", async () => {
    const a = await assinarCartao(SEGREDO, dados());
    const r = receita();
    (r.leituras as { clientes: { passo: { url: string } } }).clientes.passo.url = "/clientes/todos";
    expect(await conferirCartao(SEGREDO, dados({ receita: r }), a)).toBe(false);
  });

  it("assinatura cortada, vazia ou de outro tipo não confere", async () => {
    const a = await assinarCartao(SEGREDO, dados());
    expect(await conferirCartao(SEGREDO, dados(), a.slice(0, -1))).toBe(false);
    expect(await conferirCartao(SEGREDO, dados(), `${a}x`)).toBe(false);
    expect(await conferirCartao(SEGREDO, dados(), "")).toBe(false);
    expect(await conferirCartao(SEGREDO, dados(), 123 as unknown as string)).toBe(false);
  });

  it("outro segredo (outra cópia) não confere, e sem segredo nada confere", async () => {
    const a = await assinarCartao(SEGREDO, dados());
    expect(await conferirCartao("outra-service-role", dados(), a)).toBe(false);
    expect(await conferirCartao("", dados(), a)).toBe(false);
    await expect(assinarCartao("", dados())).rejects.toThrow();
  });

  it("a chave é derivada com o rótulo: não é o HMAC direto com a service role", async () => {
    expect(ROTULO_DO_CARTAO).toBe("flow-crm/cartao/v1");
    const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(SEGREDO), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const texto = jsonEstavel([ROTULO_DO_CARTAO, ORG, CONEXAO, dados().hosts, receita()]);
    const direto = new Uint8Array(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(texto)));
    const diretoB64 = btoa(String.fromCharCode(...direto)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(await conferirCartao(SEGREDO, dados(), diretoB64)).toBe(false);
  });
});

describe("aprovarReceita", () => {
  it("fora do catálogo: hosts e a assinatura que confere para a org e a conexão", async () => {
    const r = await aprovarReceita(receita(), { segredo: SEGREDO, org_id: ORG, ferramenta_id: CONEXAO, assinar: true }, compilar);
    expect(r.hosts).toEqual(["api.gestaofacil.com.br", "auth.gestaofacil.com.br", "estoque.gestaofacil.com.br"]);
    expect(await conferirCartao(SEGREDO, { org_id: ORG, ferramenta_id: CONEXAO, hosts: r.hosts, receita: receita() }, r.assinatura!)).toBe(true);
  });

  it("catálogo (assinar: false) ou sem receita: só os hosts, sem assinatura", async () => {
    expect(await aprovarReceita(receita(), { segredo: SEGREDO, org_id: ORG, ferramenta_id: CONEXAO, assinar: false }, compilar))
      .toEqual({ hosts: ["api.gestaofacil.com.br", "auth.gestaofacil.com.br", "estoque.gestaofacil.com.br"] });
    expect(await aprovarReceita(null, { segredo: SEGREDO, org_id: ORG, ferramenta_id: CONEXAO, assinar: true }, compilar)).toEqual({ hosts: [] });
  });
});
