import { describe, expect, it } from "vitest";
import { linkDoWhatsAppDaAjuda } from "@/lib/ajuda";
import {
  bytesDe, coladoPerdido, extrairLinks, lerCampoSecreto, fraseDaConferencia, juntarJornada, lerJornada, LIMITE_JORNADA_BYTES, pareceLink, pareceSegredo, paraGravar, quando,
  resumoDaEscolha, servicoDoCofre, type EstadoJornada,
} from "./jornada";
import { ErroDeLeitura, lerTextoDoManual, MAX_BYTES_MANUAL } from "./lerArquivo";
import { TEXTOS, erroPorMotivo, explicarDeNovo, mensagemParaAEquipe } from "./textos";

const AGORA = new Date("2026-11-06T15:00:00Z");

describe("jornada", () => {
  it("lê só a forma conhecida; o resto vira jornada nova", () => {
    expect(lerJornada(null).passo).toBe("abertura");
    expect(lerJornada({ v: 2, passo: "chave" }).passo).toBe("abertura");
    expect(lerJornada({ v: 1, passo: "xyz" }).passo).toBe("abertura");
    expect(lerJornada({ v: 1, passo: "chave" }).passo).toBe("chave");
  });

  it("C3: guarda as chaves do servidor e, ao gravar, as do banco valem sobre as da conversa", () => {
    // Linha ligada pelo Studio: a jornada só tem a marca do dispatcher.
    const lida = lerJornada({ primeira_venda_avisada_em: "2026-11-05T10:00:00Z" });
    expect(lida.passo).toBe("abertura");
    expect((lida as unknown as Record<string, unknown>).primeira_venda_avisada_em).toBe("2026-11-05T10:00:00Z");
    // O dispatcher gravou depois de a página abrir: a releitura do banco manda nas chaves de fora.
    const junta = juntarJornada(
      { v: 1, passo: "chave", sistema: { id: "tiny", nome: "Tiny" }, outra: "velha" },
      { v: 1, passo: "manual", primeira_venda_avisada_em: "2026-11-06T09:00:00Z" },
    );
    expect(junta).toEqual({ v: 1, passo: "chave", sistema: { id: "tiny", nome: "Tiny" }, primeira_venda_avisada_em: "2026-11-06T09:00:00Z" });
  });

  it("guarda do domínio: os hosts e a assinatura da receita são da conversa e vão para o banco", () => {
    const junta = juntarJornada({ v: 1, passo: "ganhos", receita: { versao: 1 }, hosts: ["api.x.com"], assinatura: "abc" }, {});
    expect(junta).toMatchObject({ hosts: ["api.x.com"], assinatura: "abc" });
    // Grande demais, a receita sai; a assinatura dela sai junto.
    const g = paraGravar({ v: 1, passo: "ganhos", receita: { texto: "x".repeat(300_000) }, hosts: ["api.x.com"], assinatura: "abc" });
    expect(g.receita).toBeNull();
    expect(g.assinatura).toBeUndefined();
    expect(g.hosts).toBeUndefined();
  });

  it("B4: tira os links de dentro da frase (até 3), sem a pontuação do fim", () => {
    expect(extrairLinks("Olá Almir, segue o link da nossa documentação: https://developers.sankhya.com.br/reference")).toEqual([
      "https://developers.sankhya.com.br/reference",
    ]);
    expect(extrairLinks("Veja (http://a.com/x), www.b.com.br/api. e https://c.io/d!, https://e.io e https://a.com/x"))
      .toEqual(["https://a.com/x", "https://www.b.com.br/api", "https://c.io/d"]);
    expect(extrairLinks("o suporte disse que vai mandar amanhã")).toEqual([]);
  });

  it("C6: reconhece uma chave colada (sem mostrar em claro)", () => {
    // O `pareceChave` saiu (código morto): quem reconhece a chave colada é o `pareceSegredo`.
    expect(pareceSegredo("abc123-NOVA-CHAVE-SECRETA")).toBe(true);
    expect(pareceSegredo("tentar de novo")).toBe(false);
    expect(pareceSegredo("https://x.com/abc1234567890")).toBe(false);
    expect(pareceSegredo("curta1")).toBe(false);
  });

  it("corta o manual para ficar abaixo de 220 KB e nunca grava um campo de chave", () => {
    const j = { v: 1 as const, passo: "manual" as const, manual: { fonte: "colado" as const, documentos: [{ nome: "a", texto: "á".repeat(300_000) }, { nome: "b", texto: "b".repeat(10_000) }] } };
    const g = paraGravar({ ...j, chave: "segredo" } as never);
    expect(bytesDe(g)).toBeLessThanOrEqual(LIMITE_JORNADA_BYTES);
    expect(JSON.stringify(g)).not.toContain("segredo");
    expect(g.manual?.documentos[1].texto).toHaveLength(10_000);
  });

  it("D-16: o texto colado nunca é gravado; fica só que ele colou e o tamanho", () => {
    const j = {
      v: 1 as const, passo: "manual" as const,
      manual: { fonte: "link" as const, documentos: [{ nome: "Texto colado", texto: "o token é TOKEN-123" }, { nome: "API", texto: "manual do link" }] },
    };
    const g = paraGravar(j);
    expect(JSON.stringify(g)).not.toContain("TOKEN-123");
    expect(g.manual).toEqual({ fonte: "link", documentos: [{ nome: "API", texto: "manual do link" }], colado: { tamanho: 19 } });
    // Na memória, o texto continua (a leitura desta visita o usa).
    expect(j.manual.documentos).toHaveLength(2);
    expect(coladoPerdido(j)).toBe(false);
    expect(coladoPerdido(g)).toBe(true);
  });

  it("N1: no campo da chave, palavra comum faz o que diz; curta demais não é chave", () => {
    for (const t of ["ajuda", "Ajuda!", "preciso de ajuda", "socorro", "suporte"]) expect(lerCampoSecreto(t)).toBe("ajuda");
    for (const t of ["tentar", "tentar de novo", "ok", "OK.", "sim", "pode", "colar"]) expect(lerCampoSecreto(t)).toBe("tentar");
    for (const t of ["não", "nao", "voltar", "sair", "depois", "agora não"]) expect(lerCampoSecreto(t)).toBe("nao");
    for (const t of ["não sei", "não achei a chave", "onde fica"]) expect(lerCampoSecreto(t)).toBe("nao_achei");
    expect(lerCampoSecreto("é aquela que começa com letras")).toBe("frase");
    for (const t of ["abc", "abc12", "1234567", "xyzw"]) expect(lerCampoSecreto(t)).toBe("curta");
    for (const t of ["abc123-NOVA-CHAVE-SECRETA", "chave-123", "12345678", "sim-a1b2c3d4e5", "abc-def-ghi-jkl"]) expect(lerCampoSecreto(t)).toBe("chave");
  });

  it("o serviço do cofre é conexao_ + 8 hex do id", () => {
    expect(servicoDoCofre("ABCDEF12-3456-7890-abcd-ef1234567890")).toBe("conexao_abcdef12");
  });

  it("reconhece link", () => {
    expect(pareceLink("https://docs.x.com/api")).toBe("https://docs.x.com/api");
    expect(pareceLink("http://docs.x.com")).toBe("https://docs.x.com");
    expect(pareceLink("www.x.com.br/api")).toBe("https://www.x.com.br/api");
    expect(pareceLink("veja https://x.com")).toBeNull();
  });

  it("quando: hoje, ontem ou a data, pelo dia de São Paulo", () => {
    expect(quando("2026-11-06T13:00:00Z", AGORA)).toBe("hoje");
    expect(quando("2026-11-06T02:00:00Z", AGORA)).toBe("ontem"); // 23h do dia 5 em São Paulo
    expect(quando("2026-10-12T15:00:00Z", AGORA)).toBe("em 12/10/2026");
  });

  it("a frase da conferência (C1: o mais recente só com mais_recente; C2: estoque só com com_estoque)", () => {
    expect(fraseDaConferencia("Bling", {
      clientes: { total: 1240, amostra: { nome: "Maria Souza", criado_em: "2026-11-05T15:00:00Z", mais_recente: true } },
      produtos: { total: 312, amostra: null, com_estoque: true },
    }, AGORA)).toBe("Encontrei 1.240 clientes no seu Bling. O cadastro mais recente é de Maria Souza, feito ontem. Também encontrei 312 produtos com estoque.");
    // Sem a garantia do servidor: nem "o mais recente", nem "com estoque".
    expect(fraseDaConferencia("Tiny", {
      clientes: { total: 1240, amostra: { nome: "Maria Souza", criado_em: "2026-11-05T15:00:00Z" } },
      produtos: { total: 312, amostra: null },
    }, AGORA)).toBe("Encontrei 1.240 clientes no seu Tiny. Um deles é Maria Souza. Também encontrei 312 produtos.");
    expect(fraseDaConferencia("Bling", { clientes: { total: null, pelo_menos: 1000, amostra: { nome: "Maria", criado_em: null } } }))
      .toBe("Encontrei mais de 1.000 clientes no seu Bling. Um deles é Maria.");
    expect(fraseDaConferencia("Tiny", { produtos: { total: 1, amostra: null } })).toBe("Encontrei 1 produto no seu Tiny.");
    expect(fraseDaConferencia("Tiny", { clientes: { total: 0, amostra: null } })).toBe("Ainda não há clientes cadastrados no seu Tiny.");
    expect(fraseDaConferencia("Tiny", {})).toBe("O Tiny respondeu, e a chave está funcionando.");
  });

  it("o resumo da escolha", () => {
    expect(resumoDaEscolha({ ver: ["clientes", "produtos"], fazer: ["lancar_venda"] })).toBe("2 áreas e 1 ação");
    expect(resumoDaEscolha({ ver: [], fazer: ["a", "b"] })).toBe("2 ações");
  });
});

describe("textos", () => {
  it("nenhuma fala tem travessão", () => {
    const motivos = [
      "chave_recusada", "sem_permissao", "nao_encontrado", "demorou", "pediu_espera", "recusou_dados", "rede", "receita_invalida", "outro", "manual_ilegivel",
      "sistema_nao_deixa", "autorizacao_negada", "nao_guardou", "nao_ligou", "nao_leu", "nao_gravou", "recusou", "expirou",
      "sem_aplicativo", "sem_endereco", "credenciais_recusadas", "dominio_nao_aprovado", "falta_conferir",
    ] as const;
    for (const m of motivos) {
      for (const opcoes of [{}, { autorizacao: true }, { temPessoa: true, catalogo: true }, { temPessoa: true }]) {
        const e = erroPorMotivo(m, "Bling", opcoes);
        expect(e.mensagem).not.toMatch(/—|–/);
        // O suporte, nunca "uma pessoa da Viver de IA"; nada de termo técnico na fala.
        expect(e.mensagem).not.toMatch(/Viver de IA|uma pessoa|OAuth|token/i);
        expect(e.acao).not.toMatch(/uma pessoa/i);
      }
    }
    for (const p of ["abertura", "sistema", "manual", "ganhos", "chave", "conferir", "fim"] as const) {
      expect(explicarDeNovo(p, "Bling")).not.toMatch(/—|–/);
      expect(explicarDeNovo(p, null)).not.toMatch(/—|–|API|token|OAuth/i);
      expect(explicarDeNovo(p, null, true)).not.toMatch(/—|–|API|token|OAuth/i);
    }
    // No aplicativo próprio, a explicação do passo 4 fala do aplicativo, do link de volta e dos dois campos.
    const app = explicarDeNovo("chave", "Bling", true);
    expect(app).toContain("aplicativo");
    expect(app).toContain("link de volta");
    expect(app).toContain("Client ID");
    expect(app).toContain("Client Secret");
  });

  // Item 24 da correção: no fim, antes de ligar, só promete a pergunta do que a IA faz quando ela vem.
  it("\"Me explica de novo\" no fim: a pergunta só quando ela vem", () => {
    expect(explicarDeNovo("fim", "Omie")).toContain("Antes, eu pergunto se a IA também pode fazer algo no Omie");
    expect(explicarDeNovo("fim", "Omie", false, false, false)).toBe("A leitura do Omie deu certo. Falta só ligar a conexão.");
    expect(explicarDeNovo("fim", "Omie", false, true, false)).toContain("Está tudo ligado.");
  });

  it("cada motivo novo tem a sua fala e o seu remédio", () => {
    expect(erroPorMotivo("sem_aplicativo", "Bling")).toMatchObject({ acao: "Colar de novo", remedio: "outra_chave" });
    expect(erroPorMotivo("sem_aplicativo", "Bling").mensagem).toContain("o “Client ID”, o nome do aplicativo do Bling, e o “Client Secret”, a senha do aplicativo");
    expect(erroPorMotivo("sem_endereco", "Bling")).toMatchObject({ acao: "Tentar de novo", remedio: "tentar" });
    expect(erroPorMotivo("sem_endereco", "Bling").mensagem).toContain("endereço publicado");
    expect(erroPorMotivo("credenciais_recusadas", "Bling")).toMatchObject({ acao: "Colar de novo", remedio: "outra_chave" });
    expect(erroPorMotivo("credenciais_recusadas", "Bling").mensagem).toContain("link de volta");
    expect(erroPorMotivo("dominio_nao_aprovado", "Sankhya")).toMatchObject({ acao: "Enviar outro manual", remedio: "outro_manual" });
    expect(erroPorMotivo("falta_conferir", "Omie")).toMatchObject({ acao: "Conferir de novo", remedio: "tentar" });
    expect(erroPorMotivo("falta_conferir", "Bling", { autorizacao: true })).toMatchObject({ acao: "Entrar com o Bling", remedio: "outra_chave" });
    expect(erroPorMotivo("expirou", "Bling")).toMatchObject({ acao: "Entrar de novo" });
    // Planilha só onde a conexão não serve.
    expect(erroPorMotivo("sem_permissao", "Omie").planilha).toBe(true);
    expect(erroPorMotivo("sistema_nao_deixa", "Omie").planilha).toBe(true);
    expect(erroPorMotivo("demorou", "Omie").planilha).toBeUndefined();
  });

  it("a jornada guarda a marca do aplicativo e o host, nunca valores", () => {
    const j = paraGravar({ v: 1, passo: "chave", appGuardado: true, host: "api.bling.com.br", ...({ chave: "segredo" } as object) } as EstadoJornada);
    expect(j).toMatchObject({ appGuardado: true, host: "api.bling.com.br" });
    expect(JSON.stringify(j)).not.toContain("segredo");
    expect(juntarJornada({ appGuardado: true, host: "h" }, {})).toEqual({ appGuardado: true, host: "h" });
  });

  it("o aplicativo próprio: o “Client ID” e o “Client Secret” sempre com a tradução", () => {
    expect(TEXTOS.quandoTiverOClientId).toContain("o nome do aplicativo");
    expect(TEXTOS.quandoTiverOClientSecret).toContain("a senha do aplicativo");
  });

  it("a mensagem para a equipe e o WhatsApp só com número", () => {
    const m = mensagemParaAEquipe({ nome: "Almir", empresa: "Loja", sistema: "Bling", passo: "chave", erro: null });
    expect(m).toContain("Sou Almir, da empresa Loja");
    expect(m).toContain("Parei no passo 2 de 3 (Acesso).");
    expect(linkDoWhatsAppDaAjuda(m)).toBeNull();
    expect(linkDoWhatsAppDaAjuda("oi", { whatsapp: "+55 (11) 9999", horario: "" })).toBe("https://wa.me/55119999?text=oi");
  });
});

describe("lerTextoDoManual", () => {
  it("recusa arquivo acima de 2 MB e texto vazio; lê texto e PDF", async () => {
    const grande = new File(["x"], "g.pdf", { type: "application/pdf" });
    Object.defineProperty(grande, "size", { value: MAX_BYTES_MANUAL + 1 });
    await expect(lerTextoDoManual(grande)).rejects.toBeInstanceOf(ErroDeLeitura);
    await expect(lerTextoDoManual(new File(["  "], "v.txt", { type: "text/plain" }))).rejects.toBeInstanceOf(ErroDeLeitura);
    const texto = "Manual da API. ".repeat(10);
    await expect(lerTextoDoManual(new File([texto], "m.txt", { type: "text/plain" }))).resolves.toBe(texto.trim());
    const pdf = new File(["%PDF"], "m.pdf", { type: "application/pdf" });
    await expect(lerTextoDoManual(pdf, async () => "Texto do PDF com mais de quarenta caracteres, lido."))
      .resolves.toBe("Texto do PDF com mais de quarenta caracteres, lido.");
  });
});
