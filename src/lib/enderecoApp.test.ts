// Endereço do app (_shared/enderecoApp.ts, achado S2).
import { describe, it, expect, vi } from "vitest";
import { enderecoDaLista, enderecoDoApp, enderecoParaGravar } from "../../supabase/functions/_shared/enderecoApp";
import type { ClienteBanco } from "../../supabase/functions/_shared/conexao/portas";

const LISTA = " https://App.Exemplo.com.br/ , https://outro.exemplo.com";

describe("enderecoDaLista", () => {
  it("o 1º da lista, normalizado", () => {
    expect(enderecoDaLista(LISTA)).toBe("https://app.exemplo.com.br");
  });

  it("pula item sem https ou com lixo", () => {
    expect(enderecoDaLista("http://inseguro.com, fulano@x.com, https://bom.com")).toBe("https://bom.com");
  });

  it("sem lista, lista vazia ou só lixo: null", () => {
    expect(enderecoDaLista(undefined)).toBeNull();
    expect(enderecoDaLista(null)).toBeNull();
    expect(enderecoDaLista("")).toBeNull();
    expect(enderecoDaLista(" , ")).toBeNull();
    expect(enderecoDaLista("http://inseguro.com")).toBeNull();
  });
});

describe("enderecoParaGravar", () => {
  it("com lista: o 1º dela, ignorando a origem", () => {
    expect(enderecoParaGravar({ origem: "https://atacante.com", listaEnv: LISTA })).toBe("https://app.exemplo.com.br");
    expect(enderecoParaGravar({ origem: null, listaEnv: LISTA })).toBe("https://app.exemplo.com.br");
  });

  it("sem lista e https: a origem normalizada (sem caminho nem barra)", () => {
    expect(enderecoParaGravar({ origem: "https://Meu-App.lovable.app/painel?x=1", listaEnv: undefined })).toBe("https://meu-app.lovable.app");
    expect(enderecoParaGravar({ origem: "https://crm.empresa.com:8443", listaEnv: "" })).toBe("https://crm.empresa.com:8443");
  });

  it("sem lista: a prévia do Lovable não vira o endereço do app", () => {
    for (const origem of [
      "https://id-preview--1a2b3c4d-0000-4000-8000-000000000000.lovable.app",
      "https://ID-PREVIEW--abc.lovable.app/painel",
      "https://1a2b3c4d-0000-4000-8000-000000000000.lovableproject.com",
      "https://lovableproject.com",
    ]) {
      expect(enderecoParaGravar({ origem, listaEnv: undefined })).toBeNull();
    }
    // O app publicado no lovable.app continua valendo.
    expect(enderecoParaGravar({ origem: "https://meu-app.lovable.app", listaEnv: undefined })).toBe("https://meu-app.lovable.app");
    expect(enderecoParaGravar({ origem: "https://preview-do-cliente.com.br", listaEnv: undefined })).toBe("https://preview-do-cliente.com.br");
  });

  it("com lista, a origem de prévia é ignorada como qualquer outra", () => {
    expect(enderecoParaGravar({ origem: "https://id-preview--abc.lovable.app", listaEnv: LISTA })).toBe("https://app.exemplo.com.br");
  });

  it("sem lista e http: null", () => {
    expect(enderecoParaGravar({ origem: "http://meu-app.com", listaEnv: null })).toBeNull();
  });

  it("localhost e 127.0.0.1 (mesmo com https): null", () => {
    for (const origem of ["https://localhost:5173", "http://localhost:8080", "https://127.0.0.1", "http://127.0.0.1:3000", "https://app.localhost", "https://[::1]", "https://localhost.", "https://LOCALHOST..", "https://[::ffff:127.0.0.1]", "https://2130706433", "https://0x7f.1"]) {
      expect(enderecoParaGravar({ origem, listaEnv: undefined })).toBeNull();
    }
  });

  it("origem vazia ou ausente: null", () => {
    expect(enderecoParaGravar({ origem: "", listaEnv: undefined })).toBeNull();
    expect(enderecoParaGravar({ origem: null, listaEnv: undefined })).toBeNull();
  });

  it("lixo: null", () => {
    for (const origem of ["null", "nao-e-url", "javascript:alert(1)", "https://user@atacante.com", "https://a.com\\@b.com", "https://a .com", "https://a.com\n", `https://${"a".repeat(200)}.com`, "data:text/html,<b>"]) {
      expect(enderecoParaGravar({ origem, listaEnv: undefined })).toBeNull();
    }
  });
});

describe("enderecoDoApp", () => {
  function db(resposta: { data: unknown; error: unknown } | "lanca") {
    const rpc = vi.fn(async () => {
      if (resposta === "lanca") throw new Error("rede");
      return resposta;
    });
    return { cliente: { rpc, from: vi.fn() } as unknown as ClienteBanco, rpc };
  }

  it("com lista: o 1º, sem perguntar ao banco", async () => {
    const { cliente, rpc } = db({ data: "https://antigo.com", error: null });
    expect(await enderecoDoApp(cliente, LISTA)).toBe("https://app.exemplo.com.br");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("sem lista: o app_url gravado, sem a barra final", async () => {
    const { cliente, rpc } = db({ data: "https://meu-app.lovable.app/", error: null });
    expect(await enderecoDoApp(cliente, undefined)).toBe("https://meu-app.lovable.app");
    expect(rpc).toHaveBeenCalledWith("app_url");
  });

  it("rpc vazia, nula, com erro ou que lança: vazio", async () => {
    expect(await enderecoDoApp(db({ data: "", error: null }).cliente, undefined)).toBe("");
    expect(await enderecoDoApp(db({ data: null, error: null }).cliente, "")).toBe("");
    expect(await enderecoDoApp(db({ data: null, error: { code: "XX000" } }).cliente, undefined)).toBe("");
    expect(await enderecoDoApp(db("lanca").cliente, undefined)).toBe("");
  });

  it("valor gravado antes que não é https público: vazio", async () => {
    for (const data of ["http://meu-app.com", "javascript:alert(1)//", "https://localhost:5173", "lixo"]) {
      expect(await enderecoDoApp(db({ data, error: null }).cliente, undefined)).toBe("");
    }
  });
});
