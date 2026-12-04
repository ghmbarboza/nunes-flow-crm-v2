import { describe, expect, it } from "vitest";
import { MASCARA_DO_SEGREDO } from "@/lib/segredo";
import { detalheDoErro, ehPergunta, lerEntrada, lerJornada, numeroVisivel, passoVisivel, type PassoDaJornada } from "./jornada";
import { ondeParou, TEXTOS } from "./textos";
import { mascararSegredos as mascarar, pareceEnderecoOuEmail, segredosDoTexto as segredos } from "@/lib/segredo";

// Chaves de mentira, só para os testes.
const CHAVE = "a1b2c3d4e5f6g7h8i9j0";
const APP_KEY = "2948573629481";
const AGORA = new Date("2026-11-06T15:00:00Z");

/** A chave nunca fica no resto nem num link. */
function semChaveVisivel(texto: string, chave: string) {
  const lida = lerEntrada(texto);
  expect(lida.resto).not.toContain(chave);
  for (const l of lida.links) expect(l).not.toContain(chave);
  return lida;
}

describe("lerEntrada", () => {
  it("nome, manual e chave de uma vez", () => {
    const lida = semChaveVisivel(`Nuvem Gestão, o manual é https://nuvemgestao.com.br/api/docs e a chave é ${CHAVE}`, CHAVE);
    expect(lida).toEqual({ resto: "Nuvem Gestão", links: ["https://nuvemgestao.com.br/api/docs"], chaves: [CHAVE], pergunta: false });
  });

  it("\"Doc Manager\" fica: só sai a palavra colada antes do link", () => {
    const lida = lerEntrada("Doc Manager, o manual é https://docmanager.com.br/api");
    expect(lida.resto).toBe("Doc Manager");
    expect(lida.links).toEqual(["https://docmanager.com.br/api"]);
    expect(lida.chaves).toEqual([]);
  });

  it("\"o manual do X é …\" dá o nome X", () => {
    const lida = lerEntrada("o manual do Nuvem Gestão é https://nuvemgestao.com.br/api/docs");
    expect(lida.resto).toBe("Nuvem Gestão");
    expect(lida.links).toEqual(["https://nuvemgestao.com.br/api/docs"]);
  });

  it("chave na consulta do link: o link fica sem ela e ela vira chave", () => {
    const lida = semChaveVisivel(`https://api.nuvem.com.br/docs?token=${CHAVE}`, CHAVE);
    expect(lida.links).toEqual(["https://api.nuvem.com.br/docs"]);
    expect(lida.chaves).toEqual([CHAVE]);
    expect(lida.resto).toBe("");
  });

  it("o resto da consulta que não é segredo fica no link", () => {
    const lida = semChaveVisivel(`https://api.nuvem.com.br/docs?secao=clientes&token=${CHAVE}`, CHAVE);
    expect(lida.links).toEqual(["https://api.nuvem.com.br/docs?secao=clientes"]);
  });

  it("chave num trecho do caminho do link não fica no link", () => {
    semChaveVisivel(`https://api.nuvem.com.br/v1/${CHAVE}/clientes`, CHAVE);
  });

  it("OMIE_APP_KEY=… dá resto vazio e a chave", () => {
    const lida = semChaveVisivel(`OMIE_APP_KEY=${APP_KEY}`, APP_KEY);
    expect(lida).toEqual({ resto: "", links: [], chaves: [APP_KEY], pergunta: false });
  });

  it("\"chave: …\" sai inteiro", () => {
    const lida = semChaveVisivel(`chave: ${CHAVE}`, CHAVE);
    expect(lida.resto).toBe("");
    expect(lida.chaves).toEqual([CHAVE]);
  });

  it("\"Bling.\" com ponto dá o nome sem o ponto", () => {
    expect(lerEntrada("Bling.")).toEqual({ resto: "Bling", links: [], chaves: [], pergunta: false });
  });

  it("link grudado na chave por vírgula: os dois saem separados", () => {
    const lida = semChaveVisivel(`https://api.nuvem.com.br/docs,${CHAVE}`, CHAVE);
    expect(lida.links).toEqual(["https://api.nuvem.com.br/docs"]);
    expect(lida.chaves).toEqual([CHAVE]);
  });

  it("pergunta é verdadeira para dúvidas", () => {
    for (const t of ["o que é isso?", "não entendi", "como assim", "?"]) expect(lerEntrada(t).pergunta).toBe(true);
  });

  it("pergunta é falsa para um nome", () => {
    expect(lerEntrada("Omie").pergunta).toBe(false);
    expect(lerEntrada("Nuvem Gestão").pergunta).toBe(false);
  });
});

describe("ehPergunta", () => {
  it("termina em \"?\"", () => {
    expect(ehPergunta("é a chave?")).toBe(true);
    expect(ehPergunta("?")).toBe(true);
  });

  it("os jeitos comuns de não ter entendido", () => {
    for (const t of ["o que é", "não entendi", "como assim", "como faço", "onde fica", "cadê", "pra que serve"]) {
      expect(ehPergunta(t)).toBe(true);
    }
  });

  it("sem acento também", () => {
    for (const t of ["o que e isso", "nao entendi", "como faco", "cade a chave"]) expect(ehPergunta(t)).toBe(true);
  });

  it("nome de sistema e vazio não são pergunta", () => {
    for (const t of ["Omie", "Bling", "Nuvem Gestão", "Conta Azul", "", "   "]) expect(ehPergunta(t)).toBe(false);
  });
});

describe("detalheDoErro", () => {
  it("o último passo que falhou, sem a consulta, com a hora de Brasília", () => {
    const trace = [
      { metodo: "GET", url: "https://app.omie.com.br/api/v1/geral/empresas/", status: 500, resposta: "Erro interno" },
      { metodo: "POST", url: "https://app.omie.com.br/api/v1/geral/clientes/?pagina=1", status: 401, resposta: "Unauthorized" },
      { metodo: "GET", url: "https://app.omie.com.br/api/v1/geral/produtos/", status: 200, resposta: "ok" },
    ];
    expect(detalheDoErro({ trace, agora: AGORA })).toBe("O sistema respondeu 401 em app.omie.com.br/api/v1/geral/clientes/ · Unauthorized · Hora: 12:00");
  });

  it("passo que falhou sem status usa o erro", () => {
    const trace = [{ metodo: "GET", url: "https://api.nuvem.com.br/v1", erro: "fetch failed" }];
    expect(detalheDoErro({ trace, agora: AGORA })).toBe("O sistema respondeu em api.nuvem.com.br/v1 · fetch failed · Hora: 12:00");
  });

  it("o começo da resposta, até 200, com \"…\"", () => {
    const trace = [{ url: "https://api.nuvem.com.br/v1", status: 500, resposta: "x".repeat(300) }];
    const detalhe = detalheDoErro({ trace, agora: AGORA }) ?? "";
    const corpo = detalhe.split(" · ")[1];
    expect(corpo).toHaveLength(200);
    expect(corpo.endsWith("…")).toBe(true);
  });

  it("resposta curta fica inteira", () => {
    const trace = [{ url: "https://api.nuvem.com.br/v1", status: 500, resposta: "y".repeat(200) }];
    expect((detalheDoErro({ trace, agora: AGORA }) ?? "").split(" · ")[1]).toBe("y".repeat(200));
  });

  it("a chave sai mascarada do endereço e da resposta", () => {
    const trace = [{ url: `https://api.nuvem.com.br/v1/${CHAVE}/clientes?token=${CHAVE}`, status: 401, resposta: `token ${CHAVE} inválido` }];
    const detalhe = detalheDoErro({ trace, agora: AGORA }) ?? "";
    expect(detalhe).not.toContain(CHAVE);
    expect(detalhe).toBe(`O sistema respondeu 401 em api.nuvem.com.br/v1/${MASCARA_DO_SEGREDO}/clientes · token ${MASCARA_DO_SEGREDO} inválido · Hora: 12:00`);
  });

  it("as chaves da memória saem mascaradas, mesmo curtas", () => {
    const trace = [{ url: "https://api.nuvem.com.br/v1/xyz9/clientes", status: 403, resposta: "chave xyz9 sem permissão" }];
    const detalhe = detalheDoErro({ trace, agora: AGORA, chaves: ["xyz9"] }) ?? "";
    expect(detalhe).not.toContain("xyz9");
    expect(detalhe).toBe(`O sistema respondeu 403 em api.nuvem.com.br/v1/${MASCARA_DO_SEGREDO}/clientes · chave ${MASCARA_DO_SEGREDO} sem permissão · Hora: 12:00`);
  });

  it("sem registro usa o erro e o status, com a chave mascarada", () => {
    expect(detalheDoErro({ erro: `tempo esgotado com ${CHAVE}`, status: 504, agora: AGORA }))
      .toBe(`O servidor respondeu 504 · tempo esgotado com ${MASCARA_DO_SEGREDO} · Hora: 12:00`);
    expect(detalheDoErro({ erro: "sem resposta", agora: AGORA })).toBe("sem resposta · Hora: 12:00");
    expect(detalheDoErro({ status: 502, agora: AGORA })).toBe("O servidor respondeu 502 · Hora: 12:00");
  });

  it("registro só com passos que deram certo usa o erro e o status", () => {
    const trace = [{ url: "https://api.nuvem.com.br/v1", status: 200 }];
    expect(detalheDoErro({ trace, status: 500, agora: AGORA })).toBe("O servidor respondeu 500 · Hora: 12:00");
  });

  it("null quando não há nada", () => {
    expect(detalheDoErro({ agora: AGORA })).toBeNull();
    expect(detalheDoErro({ trace: [], erro: "  ", agora: AGORA })).toBeNull();
    expect(detalheDoErro({ trace: [{ url: "https://api.nuvem.com.br/v1", status: 200 }], agora: AGORA })).toBeNull();
  });
});

describe("passoVisivel e numeroVisivel", () => {
  const casos: [PassoDaJornada, string, number][] = [
    ["abertura", "sistema", 1],
    ["sistema", "sistema", 1],
    ["manual", "acesso", 2],
    ["ganhos", "acesso", 2],
    ["chave", "acesso", 2],
    ["conferir", "conferencia", 3],
    ["fim", "conferencia", 3],
  ];

  it("os 7 passos internos caem nos 3 visíveis", () => {
    for (const [passo, visivel, numero] of casos) {
      expect(passoVisivel(passo)).toBe(visivel);
      expect(numeroVisivel(passo)).toBe(numero);
    }
  });
});

describe("lerJornada e a parte", () => {
  it("parte inválida some", () => {
    for (const parte of [-1, 1.5, "2", null, Number.NaN]) {
      expect(lerJornada({ v: 1, passo: "chave", parte })).not.toHaveProperty("parte");
    }
  });

  it("parte válida fica", () => {
    expect(lerJornada({ v: 1, passo: "chave", parte: 0 }).parte).toBe(0);
    expect(lerJornada({ v: 1, passo: "chave", parte: 2 }).parte).toBe(2);
  });
});

describe("ondeParou", () => {
  it("sistema e abertura: na escolha do sistema", () => {
    expect(ondeParou("sistema", "Omie")).toBe("na escolha do sistema");
    expect(ondeParou("abertura", "Omie")).toBe("na escolha do sistema");
  });

  it("manual, ganhos e chave: no acesso do sistema", () => {
    for (const passo of ["manual", "ganhos", "chave"] as const) expect(ondeParou(passo, "Omie")).toBe("no acesso do Omie");
  });

  it("com parte e total válidos, diz a parte", () => {
    expect(ondeParou("chave", "Omie", 2, 4)).toBe("no acesso do Omie, na parte 3 de 4");
    expect(ondeParou("chave", "Omie", 0, 4)).toBe("no acesso do Omie, na parte 1 de 4");
  });

  it("parte fora do total, negativa ou não inteira fica sem a parte", () => {
    expect(ondeParou("chave", "Omie", 4, 4)).toBe("no acesso do Omie");
    expect(ondeParou("chave", "Omie", -1, 4)).toBe("no acesso do Omie");
    expect(ondeParou("chave", "Omie", 1.5, 4)).toBe("no acesso do Omie");
    expect(ondeParou("chave", "Omie", 1, null)).toBe("no acesso do Omie");
    expect(ondeParou("chave", "Omie", null, 4)).toBe("no acesso do Omie");
  });

  it("conferir e fim: na conferência", () => {
    expect(ondeParou("conferir", "Omie")).toBe("na conferência");
    expect(ondeParou("fim", "Omie", 2, 4)).toBe("na conferência");
  });
});

describe("TEXTOS.coleAParte", () => {
  it("a primeira parte", () => {
    expect(TEXTOS.coleAParte("App Key", 0)).toBe("Cole a “App Key”, a primeira parte da chave, aqui embaixo.");
  });

  it("a segunda parte", () => {
    expect(TEXTOS.coleAParte("App Secret", 1)).toBe("Agora a “App Secret”, a segunda parte da chave.");
  });

  // Item 7 da correção: o artigo e o "inteiro/inteira" concordam com o termo.
  it("o termo masculino leva o artigo “o”", () => {
    expect(TEXTOS.coleAParte("Token", 0)).toBe("Cole o “Token”, a primeira parte da chave, aqui embaixo.");
    expect(TEXTOS.coleAParte("Client Secret", 1)).toBe("Agora o “Client Secret”, a segunda parte da chave.");
    expect(TEXTOS.coleQuandoTiverAParte("Client ID")).toBe("Quando tiver o “Client ID”, cole aqui embaixo.");
    expect(TEXTOS.parteIncompleta("Bling", "Client ID")).toBe("Esse valor parece incompleto. No Bling, copie o “Client ID” inteiro e cole aqui embaixo.");
  });

  it("o termo feminino continua como no doc", () => {
    expect(TEXTOS.coleQuandoTiverAParte("App Secret")).toBe("Quando tiver a “App Secret”, cole aqui embaixo.");
    expect(TEXTOS.parteIncompleta("Omie", "App Key")).toBe("Essa parte parece incompleta. No Omie, copie a “App Key” inteira e cole aqui embaixo.");
    expect(TEXTOS.parteIncompleta("Tiny", null)).toBe("Essa chave parece incompleta. No Tiny, copie a chave inteira e cole aqui embaixo.");
  });

  it("a linha embaixo do campo: a chave, ou o que ele cola no aplicativo do Bling", () => {
    expect(TEXTOS.ajudaDoCampo("Omie")).toBe("Fica guardada com segurança e só vai para o Omie.");
    expect(TEXTOS.ajudaDoCampoDoAplicativo("Bling")).toBe("O que você colar aqui fica guardado com segurança e só vai para o Bling.");
  });
});

/** A revisão de 15/11: a chave no fragmento, na consulta sem "=", no usuário do link, depois de "chave" e com o "$" do Asaas; telefone e endereço nunca viram chave. */
describe("lerEntrada: os cantos achados na revisão", () => {
  const K = "a1B2c3D4e5F6g7H8i9J0k";
  it("fragmento, consulta sem =, usuario", () => {
    const a = lerEntrada(`Nuvem Gestão, o manual é https://docs.nuvemgestao.com.br/api#access_token=${K}`);
    expect(a.chaves).toEqual([K]); expect(a.links).toEqual(["https://docs.nuvemgestao.com.br/api"]); expect(a.resto).toBe("Nuvem Gestão");
    const b = lerEntrada(`https://docs.x.com.br/#/api?token=${K}`);
    expect(b.chaves).toEqual([K]); expect(JSON.stringify(b.links)).not.toContain(K);
    const c = lerEntrada(`https://x.com.br/api?${K}`);
    expect(c.chaves).toEqual([K]); expect(JSON.stringify(c.links)).not.toContain(K);
    const d = lerEntrada(`https://user:${K}@x.com.br/api`);
    expect(d.chaves).toEqual([K]); expect(JSON.stringify(d.links)).not.toContain(K);
    expect(mascarar(`https://docs.x.com.br/api#access_token=${K}`)).not.toContain(K);
  });
  it("telefone e endereço sem https não viram chave", () => {
    expect(lerEntrada("Nuvem Gestão, meu whatsapp 11987654321").chaves).toEqual([]);
    expect(mascarar("meu whatsapp 11987654321")).not.toContain("11987654321");
    expect(lerEntrada("Vnda, o manual é developers.vnda.com.br/api/operations/get-api-v2-clients-id/").chaves).toEqual([]);
    expect(pareceEnderecoOuEmail("erp.tiny.com.br")).toBe(true);
    expect(pareceEnderecoOuEmail("almir@empresa.com.br")).toBe(true);
    expect(pareceEnderecoOuEmail("abc123def456")).toBe(false);
  });
  it("Asaas com $ e chave curta depois de chave", () => {
    const a = lerEntrada("Asaas, a chave é $aact_YTU5YTE0M2M2N2I4MTliNzk0YTI5N2U5MzdjNWZmNDQ6OjAwMDAwMDAwMDAwMDAwMDAwMDA");
    expect(a.chaves[0].startsWith("$aact_")).toBe(true); expect(a.resto).toBe("Asaas");
    const b = lerEntrada("Nuvem Gestão, chave: ab12cd34ef");
    expect(b.chaves).toEqual(["ab12cd34ef"]); expect(b.resto).toBe("Nuvem Gestão");
    expect(lerEntrada("minha chave é Ab12Cd34Ef").chaves).toEqual(["Ab12Cd34Ef"]);
    expect(lerEntrada("não achei a chave de acesso do Omie").chaves).toEqual([]);
    expect(lerEntrada("a chave inteira").chaves).toEqual([]);
    expect(segredos(`app key 1234567890123 e app secret abcdef0123456789abcdef0123456789`)).toEqual(["1234567890123", "abcdef0123456789abcdef0123456789"]);
  });
  it("rodada 2: o fragmento com barra, o $ sem \"a chave é\" e a ordem com a chave curta", () => {
    // "#/<chave>": a chave sai sem a barra da frente.
    expect(lerEntrada(`https://docs.x.com.br/#/${K}`).chaves).toEqual([K]);
    // O "$" do Asaas fica na chave, mesmo sem "a chave é" na frente.
    const asaas = "$aact_YTU5YTE0M2M2N2I4MTliNzk0YTI5N2U5MzdjNWZmNDQ6OjAwMDAwMDAwMDAwMDAwMDAwMDA";
    expect(lerEntrada(`Asaas ${asaas}`).chaves).toEqual([asaas]);
    // A chave curta (achada depois de "key") vem antes da comprida que aparece depois dela.
    expect(segredos("app key ab12cd34ef e app secret abcdef0123456789abcdef0123456789")).toEqual(["ab12cd34ef", "abcdef0123456789abcdef0123456789"]);
  });
  it("rodada 2: a data e a hora depois de \"chave\" falam da chave, mas não são ela", () => {
    expect(segredos("validade da chave: 12/10/2026")).toEqual([]);
    expect(segredos("chave: 2026-10-12")).toEqual([]);
    expect(segredos("token: 2026-10-12T13:43")).toEqual([]);
    expect(segredos("token: 13:43:10")).toEqual([]);
    expect(mascarar("validade da chave: 12/10/2026")).toBe("validade da chave: 12/10/2026");
    // A chave de verdade depois de "chave:" continua valendo.
    expect(segredos("chave: Ab12Cd34Ef")).toEqual(["Ab12Cd34Ef"]);
  });
  it("letras só, com cara de sorteio", () => {
    expect(lerEntrada("Nuvem abcdefghijKLMNOPQRstuvwxyzABCD").chaves).toEqual(["abcdefghijKLMNOPQRstuvwxyzABCD"]);
    expect(lerEntrada("Configurações").chaves).toEqual([]);
    expect(lerEntrada("InternacionalizacaoDoSistema").chaves).toEqual([]);
  });
});
