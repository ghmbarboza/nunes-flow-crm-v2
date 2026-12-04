import { describe, expect, it } from "vitest";

import * as validacao from "./validacao";
import {
  conferirSenha,
  ERRO_SENHA_NOVA,
  esquemaCriar,
  esquemaEntrar,
  primeiroProblema,
  SENHA_MINIMA,
  SENHA_NOVA_MINIMA,
  senhaLongaDemais,
} from "./validacao";

/** Os ids dos itens marcados, na ordem da tela. */
const marcados = (senha: string) =>
  conferirSenha(senha)
    .itens.filter((i) => i.ok)
    .map((i) => i.id);

const texto = (senha: string, id: string) => conferirSenha(senha).itens.find((i) => i.id === id)?.texto;

describe("conferirSenha: a lista da senha nova", () => {
  it("vazia: os 5 itens na ordem da tela, nenhum marcado", () => {
    const { itens, ok } = conferirSenha("");
    expect(itens.map((i) => [i.id, i.texto])).toEqual([
      ["tamanho", "8 caracteres ou mais"],
      ["maiuscula", "letra maiúscula"],
      ["minuscula", "letra minúscula"],
      ["numero", "número"],
      ["simbolo", "símbolo, como ! @ # ?"],
    ]);
    expect(itens.every((i) => !i.ok)).toBe(true);
    expect(ok).toBe(false);
  });

  it("cada regra marca sozinha", () => {
    expect(marcados("A")).toEqual(["maiuscula"]);
    expect(marcados("a")).toEqual(["minuscula"]);
    expect(marcados("7")).toEqual(["numero"]);
    expect(marcados("#")).toEqual(["simbolo"]);
    expect(marcados("        ")).toEqual(["tamanho"]);
  });

  it("só passa com as cinco", () => {
    expect(conferirSenha("Segredo1!").ok).toBe(true);
    expect(conferirSenha("Segredo1").ok).toBe(false);
    expect(conferirSenha("segredo1!").ok).toBe(false);
    expect(conferirSenha("SEGREDO1!").ok).toBe(false);
    expect(conferirSenha("Segredo!!").ok).toBe(false);
    expect(conferirSenha("Sgr1!").ok).toBe(false);
  });

  it("toda a pontuação ASCII conta como símbolo", () => {
    for (const c of "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~") expect(marcados(c), c).toEqual(["simbolo"]);
  });

  it("espaço, letra com acento e sinais fora do teclado (€, §, º) não contam como símbolo", () => {
    for (const c of [" ", "é", "€", "§", "º", "ç"]) expect(marcados(`Segredo1${c}`), c).not.toContain("simbolo");
  });

  it("letra com acento não conta como maiúscula nem minúscula, e o texto explica", () => {
    expect(marcados("Á")).toEqual([]);
    expect(texto("Á", "maiuscula")).toBe("letra maiúscula sem acento");
    expect(texto("é", "minuscula")).toBe("letra minúscula sem acento");
    // Com uma letra de A a Z, o item marca e o texto volta ao normal.
    expect(texto("ÁB", "maiuscula")).toBe("letra maiúscula");
    expect(marcados("ÁB")).toEqual(["maiuscula"]);
    // Sem nada digitado, o texto é o normal.
    expect(texto("", "maiuscula")).toBe("letra maiúscula");
  });

  it("o tamanho conta caracteres, como o servidor, inclusive emoji", () => {
    expect(marcados("abcdefg")).not.toContain("tamanho");
    expect(marcados("abcdefgh")).toContain("tamanho");
    // 7 caracteres, 10 unidades de UTF-16: ainda não chega a 8.
    expect(marcados("Ab1!😀😀😀")).not.toContain("tamanho");
    expect(conferirSenha("Ab1!😀😀😀😀").ok).toBe(true);
    expect(SENHA_NOVA_MINIMA).toBe(8);
  });
});

describe("senhaLongaDemais: o limite de 72 do servidor é em bytes", () => {
  it("72 bytes passa, 73 não", () => {
    expect(senhaLongaDemais("a".repeat(72))).toBe(false);
    expect(senhaLongaDemais("a".repeat(73))).toBe(true);
  });

  it("letra com acento ocupa 2 bytes", () => {
    expect(senhaLongaDemais("é".repeat(36))).toBe(false);
    expect(senhaLongaDemais("é".repeat(37))).toBe(true);
  });
});

describe("esquemas", () => {
  const criar = (password: string, confirmPassword = password) =>
    esquemaCriar.safeParse({ fullName: "Ana Souza", email: "ana@empresa.com.br", password, confirmPassword });

  it("Criar conta recusa a senha fora da lista, no campo senha, com a regra inteira", () => {
    const r = criar("segredo1");
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(primeiroProblema(r.error)).toEqual({ campo: "senha", mensagem: ERRO_SENHA_NOVA });
    }
    expect(ERRO_SENHA_NOVA).toBe(
      "A senha precisa ter 8 caracteres ou mais, letra maiúscula, letra minúscula, número e símbolo.",
    );
  });

  it("Criar conta aceita a senha forte e recusa a que passa de 72 bytes", () => {
    expect(criar("Segredo1!").success).toBe(true);
    const r = criar(`Aa1!${"é".repeat(35)}`);
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(primeiroProblema(r.error)).toEqual({ campo: "senha", mensagem: "Use no máximo 72 caracteres na senha." });
    }
  });

  it("Entrar continua aceitando a senha antiga de 6 caracteres", () => {
    expect(SENHA_MINIMA).toBe(6);
    expect(esquemaEntrar.safeParse({ email: "ana@empresa.com.br", password: "abcdef" }).success).toBe(true);
    expect(esquemaEntrar.safeParse({ email: "ana@empresa.com.br", password: "segredo1" }).success).toBe(true);
    expect(esquemaEntrar.safeParse({ email: "ana@empresa.com.br", password: "abcde" }).success).toBe(false);
  });

  it("a medida antiga e o mínimo provisório da redefinição saíram", () => {
    expect("medidaSenha" in validacao).toBe(false);
    expect("SENHA_MINIMA_REDEFINIR" in validacao).toBe(false);
  });
});
