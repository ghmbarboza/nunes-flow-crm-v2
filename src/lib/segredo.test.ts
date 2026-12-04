import { describe, expect, it } from "vitest";
import { cortarLink, deveEsconder, MASCARA_DO_SEGREDO, mascararSegredos, pareceSegredo, segredosDoTexto, segredosNoLink } from "./segredo";

// Chaves de mentira, só para os testes.
const APP_KEY = "2948573629481";
const TOKEN = "a1b2c3d4e5f6g7h8i9j0";
const BASE64 = "dGVzdGVjaGF2ZTEyMzQ1Ng==";

describe("pareceSegredo", () => {
  it("10 ou mais dígitos seguidos é segredo (a App Key do Omie)", () => {
    expect(pareceSegredo(APP_KEY)).toBe(true);
    expect(pareceSegredo("1234567890")).toBe(true);
    expect(pareceSegredo("123456789")).toBe(false);
  });

  it("16 ou mais caracteres com letra e número é segredo", () => {
    expect(pareceSegredo(TOKEN)).toBe(true);
    expect(pareceSegredo("abc123def456ghi7")).toBe(true);
    expect(pareceSegredo("abc123def456ghi")).toBe(false);
  });

  it("só letras, ou só números com traço, não é segredo", () => {
    expect(pareceSegredo("abcdefghijklmnopqrstu")).toBe(false);
    expect(pareceSegredo("1234-5678-9012-3456")).toBe(false);
  });

  it("link e domínio não são segredo", () => {
    expect(pareceSegredo("https://api.omie.com.br/v1/abc123def456ghi7")).toBe(false);
    expect(pareceSegredo("www.bling.com.br/abc123def456ghi7")).toBe(false);
    expect(pareceSegredo("api.bling.com.br/Api/v3")).toBe(false);
    expect(pareceSegredo("nuvemgestao2024.com.br")).toBe(false);
  });

  it("palavra comum e nome de sistema não são segredo", () => {
    expect(pareceSegredo("Bling")).toBe(false);
    expect(pareceSegredo("Sankhya")).toBe(false);
    expect(pareceSegredo("ERP 2024")).toBe(false);
    expect(pareceSegredo("")).toBe(false);
  });
});

describe("segredosDoTexto", () => {
  it("acha a chave sozinha", () => {
    expect(segredosDoTexto(TOKEN)).toEqual([TOKEN]);
  });

  it("acha a chave no meio da frase", () => {
    expect(segredosDoTexto(`minha chave é ${TOKEN} e pronto`)).toEqual([TOKEN]);
  });

  it("nome=valor vale pelo valor", () => {
    expect(segredosDoTexto(`OMIE_APP_KEY=${APP_KEY}`)).toEqual([APP_KEY]);
    expect(segredosDoTexto(`token=${TOKEN}`)).toEqual([TOKEN]);
  });

  it("token: valor vale pelo valor", () => {
    expect(segredosDoTexto(`token: ${TOKEN}`)).toEqual([TOKEN]);
  });

  it("o ponto do fim de frase sai", () => {
    expect(segredosDoTexto(`A chave é ${TOKEN}.`)).toEqual([TOKEN]);
  });

  it("a ponta da chave fica (== do fim, - e _ nas pontas)", () => {
    expect(segredosDoTexto(`a chave é ${BASE64}`)).toEqual([BASE64]);
    expect(segredosDoTexto(`a chave é -${TOKEN}_`)).toEqual([`-${TOKEN}_`]);
  });

  it("várias chaves, na ordem, sem repetir", () => {
    expect(segredosDoTexto(`${APP_KEY} e ${TOKEN}, de novo ${APP_KEY}`)).toEqual([APP_KEY, TOKEN]);
  });

  it("acha a chave dentro de aspas e chaves", () => {
    expect(segredosDoTexto(`{"token":"${TOKEN}"}`)).toEqual([TOKEN]);
  });

  it("acha a chave na consulta de um link", () => {
    expect(segredosDoTexto(`o manual é https://api.nuvem.com.br/docs?token=${TOKEN}`)).toEqual([TOKEN]);
  });

  it("acha a chave num trecho do caminho de um endereço sem https", () => {
    expect(segredosDoTexto(`api.nuvem.com.br/v1/${TOKEN}/clientes`)).toEqual([TOKEN]);
  });

  it("acha a chave num trecho do caminho de um link com https", () => {
    expect(segredosDoTexto(`https://api.nuvem.com.br/v1/${TOKEN}/clientes`)).toEqual([TOKEN]);
  });

  it("acha a chave grudada depois de um link", () => {
    expect(segredosDoTexto(`https://api.nuvem.com.br/docs,${TOKEN}`)).toEqual([TOKEN]);
  });

  it("frase sem chave não tem segredo", () => {
    expect(segredosDoTexto("Nuvem Gestão, o manual é https://nuvemgestao.com.br/api/docs")).toEqual([]);
  });
});

describe("segredosNoLink", () => {
  it("acha a chave na consulta (?token=)", () => {
    expect(segredosNoLink(`https://api.nuvem.com.br/docs?token=${TOKEN}`)).toEqual([TOKEN]);
    expect(segredosNoLink(`https://api.nuvem.com.br/docs?secao=clientes&app_key=${APP_KEY}`)).toEqual([APP_KEY]);
  });

  it("valor comum da consulta não é segredo", () => {
    expect(segredosNoLink("https://api.nuvem.com.br/docs?secao=clientes&pagina=2")).toEqual([]);
  });

  it("sem consulta não há nada", () => {
    expect(segredosNoLink("https://api.nuvem.com.br/docs")).toEqual([]);
  });

  it("devolve como veio no link; o texto devolve decodificado", () => {
    const codificado = "abc%2B123def456ghi7jk";
    expect(segredosNoLink(`https://x.com.br/d?token=${codificado}`)).toEqual([codificado]);
    expect(segredosDoTexto(`https://x.com.br/d?token=${codificado}`)).toEqual(["abc+123def456ghi7jk"]);
  });

  it("acha a chave num trecho do caminho; trecho com cara de nome (palavras curtas, UUID) não é chave", () => {
    expect(segredosNoLink(`https://api.nuvem.com.br/v1/${TOKEN}/clientes`)).toEqual([TOKEN]);
    expect(segredosNoLink("https://developers.vnda.com.br/api/operations/get-api-v2-clients-id/")).toEqual([]);
    expect(segredosNoLink("https://docs.x.com.br/w/3f2a9c1e-7b4d-4e8a-9f1c-2d3e4f5a6b7c/api")).toEqual([]);
  });
});

describe("cortarLink", () => {
  it("para na vírgula", () => {
    expect(cortarLink("https://x.com.br/doc,abc")).toEqual({ link: "https://x.com.br/doc", resto: "abc" });
  });

  it("para no |", () => {
    expect(cortarLink("https://x.com.br/doc|abc")).toEqual({ link: "https://x.com.br/doc", resto: "abc" });
  });

  it("para no ;", () => {
    expect(cortarLink("https://x.com.br/doc;abc")).toEqual({ link: "https://x.com.br/doc", resto: "abc" });
  });

  it("sem separador, o link inteiro", () => {
    expect(cortarLink("https://x.com.br/doc?a=1")).toEqual({ link: "https://x.com.br/doc?a=1", resto: "" });
  });
});

describe("mascararSegredos", () => {
  it("troca a chave e deixa o resto do texto igual", () => {
    expect(mascararSegredos(`Bling, a chave é ${TOKEN}.`)).toBe(`Bling, a chave é ${MASCARA_DO_SEGREDO}.`);
  });

  it("texto sem segredo fica igual", () => {
    const t = "Nuvem Gestão, o manual é https://nuvemgestao.com.br/api/docs";
    expect(mascararSegredos(t)).toBe(t);
  });

  it("as mais compridas primeiro: a curta não corta a comprida", () => {
    const comprida = "abcd1234efgh5678ijkl";
    expect(mascararSegredos(`chave ${comprida}`, ["abcd"])).toBe(`chave ${MASCARA_DO_SEGREDO}`);
  });

  it("as chaves da memória com 4 ou mais caracteres, mesmo curtas", () => {
    expect(mascararSegredos("a chave é xyz9 mesmo", ["xyz9"])).toBe(`a chave é ${MASCARA_DO_SEGREDO} mesmo`);
  });

  it("chave da memória com menos de 4 caracteres não entra", () => {
    expect(mascararSegredos("a chave é ab1 mesmo", ["ab1"])).toBe("a chave é ab1 mesmo");
  });

  it("mascara a chave na consulta de um link", () => {
    expect(mascararSegredos(`https://x.com.br/doc?token=${TOKEN}`)).toBe(`https://x.com.br/doc?token=${MASCARA_DO_SEGREDO}`);
  });

  it("mascara a chave num trecho do caminho de um link com https", () => {
    expect(mascararSegredos(`https://api.nuvem.com.br/v1/${TOKEN}/clientes`)).not.toContain(TOKEN);
  });

  it("mascara cada vez que a chave aparece", () => {
    expect(mascararSegredos(`${APP_KEY} ${APP_KEY}`)).toBe(`${MASCARA_DO_SEGREDO} ${MASCARA_DO_SEGREDO}`);
  });
});

describe("deveEsconder", () => {
  it("vazio não esconde", () => {
    expect(deveEsconder("")).toBe(false);
    expect(deveEsconder("   ", { campoDaChave: true })).toBe(false);
  });

  it("com segredo esconde, em qualquer campo", () => {
    expect(deveEsconder(`a chave é ${TOKEN}`)).toBe(true);
    expect(deveEsconder(APP_KEY)).toBe(true);
  });

  it("no campo da chave: bloco de 8 ou mais sem espaço que não é só letras esconde", () => {
    expect(deveEsconder("P@ssw0rd!", { campoDaChave: true })).toBe(true);
    expect(deveEsconder("abc12345", { campoDaChave: true })).toBe(true);
  });

  it("no campo da chave: curto, só letras ou com espaço fica à vista", () => {
    expect(deveEsconder("abc1234", { campoDaChave: true })).toBe(false);
    expect(deveEsconder("senhaforte", { campoDaChave: true })).toBe(false);
    expect(deveEsconder("ação123 abc", { campoDaChave: true })).toBe(false);
  });

  it("fora do campo da chave, a senha curta com símbolo fica à vista", () => {
    expect(deveEsconder("P@ssw0rd!")).toBe(false);
  });

  it("palavras e frases ficam à vista, mesmo no campo da chave", () => {
    for (const t of ["o que é isso?", "não achei", "Bling", "tentar de novo"]) {
      expect(deveEsconder(t, { campoDaChave: true })).toBe(false);
      expect(deveEsconder(t)).toBe(false);
    }
  });
});
