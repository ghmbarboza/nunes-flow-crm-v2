import { afterEach, describe, expect, it, vi } from "vitest";
import { ERRO_EMAIL_JA_CADASTRADO, ERRO_SEM_INTERNET, traduzirErroConta, type OndeConta } from "./erros";

const FALE = "Fale com quem administra o Flow CRM.";

afterEach(() => vi.unstubAllGlobals());

describe("traduzirErroConta: os textos reais do Supabase", () => {
  it("credenciais erradas apontam para a senha", () => {
    expect(traduzirErroConta("Invalid login credentials", "entrar")).toEqual({
      mensagem: "E-mail ou senha não conferem. Confira os dois e tente de novo.",
      campo: "senha",
    });
  });

  it("e-mail não confirmado aponta para o e-mail", () => {
    expect(traduzirErroConta("Email not confirmed", "entrar")).toMatchObject({ campo: "email" });
  });

  it("e-mail já cadastrado sugere entrar", () => {
    expect(traduzirErroConta("User already registered", "criar")).toBe(ERRO_EMAIL_JA_CADASTRADO);
  });

  it("no reenvio do link, o erro sem tradução fala do link, não de entrar", () => {
    expect(traduzirErroConta("Internal server error", "reenviar").mensagem).toBe(
      "Não deu para enviar um link novo agora. Tente de novo em instantes.",
    );
  });

  it("tamanho curto usa o número que o servidor mandou, nas duas telas", () => {
    for (const onde of ["criar", "redefinir"] as const) {
      expect(traduzirErroConta("Password should be at least 8 characters.", onde)).toEqual({
        mensagem: "A senha precisa de pelo menos 8 caracteres.",
        campo: "senha",
      });
    }
    // A cópia pode pedir mais que 8 no painel.
    expect(traduzirErroConta("Password should be at least 12 characters.", "criar").mensagem).toBe(
      "A senha precisa de pelo menos 12 caracteres.",
    );
  });

  it("faltando tipo de caractere, diz os quatro que a senha precisa ter", () => {
    const servidor =
      "Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz, ABCDEFGHIJKLMNOPQRSTUVWXYZ, 0123456789, !@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~";
    expect(traduzirErroConta(servidor, "criar")).toEqual({
      mensagem: "A senha precisa ter letra maiúscula, letra minúscula, número e símbolo.",
      campo: "senha",
    });
  });

  it("senha vazada (o texto real do servidor) diz vazamento, e não 'use 6 caracteres'", () => {
    const vazada = {
      mensagem: "Esta senha aparece em vazamentos conhecidos. Escolha outra, que você não use em outro lugar.",
      campo: "senha",
    };
    expect(
      traduzirErroConta("Password is known to be weak and easy to guess, please choose a different one.", "criar"),
    ).toEqual(vazada);
    expect(
      traduzirErroConta("Password is known to be weak and easy to guess, please choose a different one.", "redefinir"),
    ).toEqual(vazada);
    // Cada pedaço sozinho também casa.
    expect(traduzirErroConta("Password is known to be weak", "criar")).toEqual(vazada);
    expect(traduzirErroConta("This password is easy to guess", "criar")).toEqual(vazada);
    expect(traduzirErroConta("Password is in a list of pwned passwords", "criar")).toEqual(vazada);
    expect(traduzirErroConta("Password was leaked", "criar")).toEqual(vazada);
  });

  it("senha longa demais pede no máximo 72", () => {
    expect(traduzirErroConta("Password cannot be longer than 72 characters", "criar")).toEqual({
      mensagem: "Use no máximo 72 caracteres na senha.",
      campo: "senha",
    });
  });

  it("duas regras na mesma resposta: vale a primeira da ordem (tamanho, tipos, vazada)", () => {
    const vazada = "Password is known to be weak and easy to guess, please choose a different one.";
    expect(traduzirErroConta(`Password should be at least 8 characters. ${vazada}`, "criar").mensagem).toBe(
      "A senha precisa de pelo menos 8 caracteres.",
    );
    expect(
      traduzirErroConta(`Password should contain at least one character of each: abc, 123. ${vazada}`, "criar").mensagem,
    ).toBe("A senha precisa ter letra maiúscula, letra minúscula, número e símbolo.");
  });

  it("senha fraca sem motivo conhecido diz a regra de 8 com os quatro tipos, nunca 6", () => {
    const generico = {
      mensagem: "Esta senha não foi aceita. Use 8 caracteres ou mais, com letra maiúscula, letra minúscula, número e símbolo.",
      campo: "senha",
    };
    for (const texto of ["Weak password", "Password should be stronger", "Password is too simple"]) {
      expect(traduzirErroConta(texto, "criar")).toEqual(generico);
      expect(traduzirErroConta(texto, "redefinir")).toEqual(generico);
      expect(traduzirErroConta(texto, "criar").mensagem).not.toMatch(/\b6\b/);
    }
  });

  it("senha nova igual à atual não vira 'senha fraca'", () => {
    expect(traduzirErroConta("New password should be different from the old password.", "redefinir")).toEqual({
      mensagem: "A senha nova precisa ser diferente da atual. Escolha outra.",
      campo: "senha",
    });
  });

  it("sessão ausente na senha nova: o link não vale mais", () => {
    expect(traduzirErroConta("Auth session missing!", "redefinir")).toMatchObject({ acao: "novo-link" });
    expect(traduzirErroConta({ message: "Session not found" }, "redefinir")).toMatchObject({ acao: "novo-link" });
    // Fora da senha nova, é o genérico da tela.
    expect(traduzirErroConta("Auth session missing!", "entrar").mensagem).toBe(
      "Não deu para entrar agora. Tente de novo em instantes.",
    );
  });

  it("vazamento conhecido, limite de tentativas, cadastro fechado, e-mail inválido e conta bloqueada", () => {
    expect(traduzirErroConta("Email rate limit exceeded", "criar").mensagem).toMatch(/Muitas tentativas/);
    expect(traduzirErroConta("For security purposes, you can only request this after 60 seconds.", "entrar").mensagem).toMatch(
      /Muitas tentativas/,
    );
    expect(traduzirErroConta("Signups not allowed for this instance", "criar").mensagem).toBe(
      `A criação de contas novas está fechada. ${FALE}`,
    );
    expect(traduzirErroConta("Unable to validate email address: invalid format", "criar")).toMatchObject({ campo: "email" });
    expect(traduzirErroConta("User is banned", "entrar").mensagem).toBe(`Esta conta está bloqueada. ${FALE}`);
  });

  it("falha de rede vira 'sem conexão'", () => {
    expect(traduzirErroConta(new TypeError("Failed to fetch"), "entrar")).toBe(ERRO_SEM_INTERNET);
    vi.stubGlobal("navigator", { onLine: false });
    expect(traduzirErroConta("qualquer coisa", "criar")).toBe(ERRO_SEM_INTERNET);
  });

  it("texto em inglês desconhecido cai no genérico de cada tela", () => {
    expect(traduzirErroConta("Something odd happened", "entrar").mensagem).toBe(
      "Não deu para entrar agora. Tente de novo em instantes.",
    );
    expect(traduzirErroConta("Something odd happened", "criar").mensagem).toBe(
      "Não deu para criar a conta agora. Tente de novo em instantes.",
    );
    expect(traduzirErroConta(undefined, "redefinir").mensagem).toBe(
      "Não deu para salvar a senha nova agora. Tente de novo em instantes.",
    );
  });
});

describe("traduzirErroConta: os textos nossos (AuthContext e validate-signup)", () => {
  it("conta desativada diz com quem falar", () => {
    expect(traduzirErroConta("Sua conta foi desativada.", "entrar").mensagem).toBe(`Sua conta foi desativada. ${FALE}`);
  });

  it("a validação do cadastro fora do ar nunca mostra HTTP, função ou travessão", () => {
    const tecnicos = [
      "Falha ao validar cadastro. (HTTP 500)",
      "Erro de validação.",
      "Falha ao validar cadastro. Esta função ainda não foi publicada neste projeto — publique as edge functions e tente de novo.",
      "Falha ao validar cadastro. O servidor não conseguiu executar a função.",
      "Sua sessão expirou. Recarregue a página e entre de novo para continuar — nada do que você preencheu foi perdido.",
      "Algo deu errado (HTTP 502)",
    ];
    for (const texto of tecnicos) {
      expect(traduzirErroConta(texto, "criar").mensagem).toBe(
        "Não deu para criar a conta agora. Tente de novo em instantes.",
      );
    }
  });

  it("domínio não permitido e e-mail inválido apontam para o e-mail", () => {
    expect(
      traduzirErroConta("O domínio do seu email não é permitido para cadastro nesta plataforma.", "criar"),
    ).toEqual({
      mensagem: "Este e-mail não pode criar conta aqui. Use o e-mail da empresa ou fale com quem administra o Flow CRM.",
      campo: "email",
    });
    expect(traduzirErroConta("Email inválido.", "criar")).toMatchObject({ campo: "email" });
    expect(traduzirErroConta("Cadastro não permitido.", "criar").mensagem).toBe(`Este cadastro não foi permitido. ${FALE}`);
  });

  it("falha no login e servidor fora de alcance dizem o que fazer", () => {
    expect(traduzirErroConta("Falha no login.", "entrar").mensagem).toBe(
      "Não deu para entrar agora. Tente de novo em instantes.",
    );
    expect(
      traduzirErroConta("Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.", "criar").mensagem,
    ).toBe("Não deu para falar com o servidor. Confira a sua conexão e tente de novo.");
  });

  it("nenhuma saída tem travessão", () => {
    const entradas = [
      "Invalid login credentials",
      "Auth session missing!",
      "New password should be different from the old password.",
      "Falha ao validar cadastro. Esta função ainda não foi publicada neste projeto — publique as edge functions e tente de novo.",
      "Texto nosso em português — com travessão",
      "Sua conta foi desativada.",
    ];
    const ondes: OndeConta[] = ["entrar", "criar", "redefinir"];
    for (const e of entradas) for (const o of ondes) expect(traduzirErroConta(e, o).mensagem).not.toMatch(/—/);
  });
});
