import { describe, expect, it } from "vitest";
import type { LinhaFerramenta } from "@/lib/ferramentaExterna";
import {
  acaoDaConexao, conexoesDoCartao, daJornada, estadoDaConexao, inicialDoSistema, lerPasso, nomeDoSistema, nomeNaFrase,
  nomesDasConexoes, situacaoDaConexao,
} from "./linhas";

const ID = "00000000-0000-4000-8000-0000000000a1";

const linha = (campos: Partial<LinhaFerramenta> = {}): LinhaFerramenta => ({
  id: ID, org_id: "org-1", nome: "Bling", tipo: "erp", sistema: "bling", origem: "conversa", status: "conectada",
  webhook_endpoint_id: "ep-1", segredo: null, created_at: "2026-11-06T10:00:00.000Z", updated_at: "2026-11-06T10:00:00.000Z",
  ...campos,
});

describe("situacaoDaConexao", () => {
  it("conectando, conectada e desconectada entram; a resposta do onboarding e o “Agora não” ficam de fora", () => {
    expect(situacaoDaConexao(linha({ status: "conectando" }))).toBe("falta_terminar");
    expect(situacaoDaConexao(linha({ status: "conectada" }))).toBe("conectado");
    expect(situacaoDaConexao(linha({ status: "desconectada" }))).toBe("desconectado");
    expect(situacaoDaConexao(linha({ status: "a_conectar" }))).toBeNull();
    expect(situacaoDaConexao(linha({ status: "dispensada" }))).toBeNull();
  });
});

describe("conexoesDoCartao", () => {
  it("falta terminar primeiro, depois conectado, depois desconectado; dentro do grupo, a ordem do banco", () => {
    const linhas = [
      linha({ id: "a", status: "desconectada" }),
      linha({ id: "b", status: "conectada" }),
      linha({ id: "c", status: "conectando" }),
      linha({ id: "d", status: "a_conectar" }),
      linha({ id: "e", status: "conectando" }),
      linha({ id: "f", status: "dispensada" }),
      linha({ id: "g", status: "conectada" }),
    ];
    expect(conexoesDoCartao(linhas).map((l) => l.id)).toEqual(["c", "e", "b", "g", "a"]);
  });

  it("sem conexão nenhuma, a lista é vazia", () => {
    expect(conexoesDoCartao([linha({ status: "a_conectar" }), linha({ status: "dispensada" })])).toEqual([]);
  });
});

describe("nomeDoSistema", () => {
  it("o nome do catálogo vale sobre o que a pessoa escreveu", () => {
    expect(nomeDoSistema(linha({ sistema: "omie", nome: "omie erp" }))).toBe("Omie");
  });

  it("fora do catálogo, o nome escrito, sem espaços nas pontas; sem nome, “Seu sistema”", () => {
    expect(nomeDoSistema(linha({ sistema: null, nome: "  Gestor Pro " }))).toBe("Gestor Pro");
    expect(nomeDoSistema(linha({ sistema: null, nome: "   " }))).toBe("Seu sistema");
    expect(nomeDoSistema(linha({ sistema: null, nome: null }))).toBe("Seu sistema");
  });

  it("no meio da frase, o nome de reserva vai em minúscula; os outros ficam como são", () => {
    expect(nomeNaFrase(linha({ sistema: null, nome: null }))).toBe("seu sistema");
    expect(nomeNaFrase(linha({ sistema: null, nome: "Gestor Pro" }))).toBe("Gestor Pro");
    expect(nomeNaFrase(linha())).toBe("Bling");
  });
});

describe("nomesDasConexoes", () => {
  it("o nome de cada sistema pela chave da conexão dele no cofre (conexao_ e o começo do id)", () => {
    const nomes = nomesDasConexoes([
      linha({ id: "1a2b3c4d-0000-4000-8000-000000000001", sistema: "bling" }),
      linha({ id: "5e6f7a8b-0000-4000-8000-000000000002", sistema: null, nome: " Gestor Pro " }),
    ]);
    expect(nomes).toEqual({ conexao_1a2b3c4d: "Bling", conexao_5e6f7a8b: "Gestor Pro" });
  });

  it("o sistema sem nome fica de fora: a lista de chaves mostra o fim do id, não \"Seu sistema\"", () => {
    expect(nomesDasConexoes([linha({ id: "1a2b3c4d-0000-4000-8000-000000000001", sistema: null, nome: null })])).toEqual({});
  });

  it("dois sistemas com o mesmo nome levam o fim do id junto, para as chaves não ficarem iguais", () => {
    const nomes = nomesDasConexoes([
      linha({ id: "1a2b3c4d-0000-4000-8000-000000000001", sistema: "bling" }),
      linha({ id: "5e6f7a8b-0000-4000-8000-000000000002", sistema: null, nome: "bling" }),
      linha({ id: "9c0d1e2f-0000-4000-8000-000000000003", sistema: "omie" }),
    ]);
    expect(nomes).toEqual({
      conexao_1a2b3c4d: "Bling (1a2b3c4d)",
      conexao_5e6f7a8b: "bling (5e6f7a8b)",
      conexao_9c0d1e2f: "Omie",
    });
  });
});

describe("inicialDoSistema", () => {
  it("a primeira letra ou número, maiúscula", () => {
    expect(inicialDoSistema("Bling")).toBe("B");
    expect(inicialDoSistema("omie")).toBe("O");
    expect(inicialDoSistema("  3D Sistemas")).toBe("3");
    expect(inicialDoSistema("éxito")).toBe("É");
    expect(inicialDoSistema("(Gestor) Pro")).toBe("G");
  });

  it("sem letra nem número, “S”, de “Seu sistema”", () => {
    expect(inicialDoSistema("")).toBe("S");
    expect(inicialDoSistema("***")).toBe("S");
  });
});

describe("daJornada", () => {
  it("só a conexão ligada pela conversa, com a chave no cofre dela, desconecta daqui", () => {
    expect(daJornada(linha({ segredo: "conexao_00000000" }))).toBe(true);
    expect(daJornada(linha({ segredo: "conexao_00000000", origem: "studio" }))).toBe(false);
    expect(daJornada(linha({ segredo: "conexao_00000000", origem: "manual" }))).toBe(false);
    expect(daJornada(linha({ segredo: "conexao_ffffffff" }))).toBe(false);
    expect(daJornada(linha({ segredo: null }))).toBe(false);
    expect(daJornada(linha({ segredo: "conexao_00000000", status: "conectando" }))).toBe(false);
  });
});

describe("lerPasso", () => {
  it("aceita só os passos que a conversa conhece", () => {
    expect(lerPasso("chave")).toBe("chave");
    expect(lerPasso("fim")).toBe("fim");
    expect(lerPasso("passo_novo")).toBeNull();
    expect(lerPasso("")).toBeNull();
    expect(lerPasso(null)).toBeNull();
    expect(lerPasso(2)).toBeNull();
  });
});

describe("estadoDaConexao", () => {
  const faltaTerminar = linha({ status: "conectando" });
  /** "passo N de 3", com o espaço que não quebra. */
  const passo = (n: number) => `passo\u00a0${n}\u00a0de\u00a03`;

  it("falta terminar diz onde parou, com os nomes da barra da conversa", () => {
    expect(estadoDaConexao(faltaTerminar, "chave")).toEqual({ tom: "atencao", rotulo: `Falta terminar. Parou no ${passo(2)}: Acesso` });
    expect(estadoDaConexao(faltaTerminar, "manual")).toEqual({ tom: "atencao", rotulo: `Falta terminar. Parou no ${passo(2)}: Acesso` });
    expect(estadoDaConexao(faltaTerminar, "sistema")).toEqual({ tom: "atencao", rotulo: `Falta terminar. Parou no ${passo(1)}: Seu sistema` });
    expect(estadoDaConexao(faltaTerminar, "abertura")).toEqual({ tom: "atencao", rotulo: `Falta terminar. Parou no ${passo(1)}: Seu sistema` });
    expect(estadoDaConexao(faltaTerminar, "conferir")).toEqual({ tom: "atencao", rotulo: `Falta terminar. Parou no ${passo(3)}: Conferência` });
  });

  it("“passo 2 de 3” não quebra no meio: espaço que não quebra entre as quatro partes", () => {
    const { rotulo } = estadoDaConexao(faltaTerminar, "chave");
    expect(rotulo).toContain("passo\u00a02\u00a0de\u00a03");
    expect(rotulo).not.toMatch(/passo 2|2 de|de 3/);
  });

  it("sem o passo, só “Falta terminar”", () => {
    expect(estadoDaConexao(faltaTerminar, null)).toEqual({ tom: "atencao", rotulo: "Falta terminar" });
  });

  it("conectado e desconectado, sem detalhe; o passo não muda nada neles", () => {
    expect(estadoDaConexao(linha({ status: "conectada" }), "chave")).toEqual({ tom: "sucesso", rotulo: "Conectado" });
    expect(estadoDaConexao(linha({ status: "desconectada" }), "chave")).toEqual({ tom: "neutro", rotulo: "Desconectado" });
  });
});

describe("acaoDaConexao", () => {
  const para = `/integracoes/conectar?ferramenta_id=${ID}`;

  it("um botão por situação, sempre para a conversa da conexão da linha", () => {
    expect(acaoDaConexao(linha({ status: "conectando" }))).toEqual({
      rotulo: "Continuar", rotuloAcessivel: "Continuar a conexão do Bling", para, testId: "integration-sistema-continuar",
    });
    expect(acaoDaConexao(linha({ status: "conectada" }))).toEqual({
      rotulo: "Gerenciar", rotuloAcessivel: "Gerenciar a conexão do Bling", para, testId: "integration-sistema-gerenciar",
    });
    expect(acaoDaConexao(linha({ status: "desconectada", sistema: null, nome: "Gestor Pro" }))).toEqual({
      rotulo: "Conectar de novo", rotuloAcessivel: "Conectar de novo o Gestor Pro", para, testId: "integration-sistema-religar",
    });
  });

  it("sem nome, o leitor de tela ouve “seu sistema”, em minúscula", () => {
    const semNome = { sistema: null, nome: null };
    expect(acaoDaConexao(linha({ ...semNome, status: "conectando" })).rotuloAcessivel).toBe("Continuar a conexão do seu sistema");
    expect(acaoDaConexao(linha({ ...semNome, status: "desconectada" })).rotuloAcessivel).toBe("Conectar de novo o seu sistema");
  });

  it("o nome para o leitor de tela começa pelo que o botão mostra", () => {
    for (const status of ["conectando", "conectada", "desconectada"] as const) {
      const acao = acaoDaConexao(linha({ status }));
      expect(acao.rotuloAcessivel.startsWith(acao.rotulo)).toBe(true);
    }
  });
});
