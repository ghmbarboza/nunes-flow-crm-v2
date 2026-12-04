/**
 * Os erros do login, do cadastro e da senha nova em português, dizendo o que fazer. O `signIn` e o
 * `signUp` do AuthContext devolvem o texto do erro (do Supabase, em inglês, ou o nosso, em
 * português); o texto cru em inglês, o técnico (HTTP, função) e o que não diz o que fazer nunca
 * aparecem na tela.
 */

import { ERRO_SENHA_LONGA, SENHA_NOVA_MINIMA } from "./validacao";

export type CampoConta = "email" | "senha";

/**
 * Onde o erro aconteceu: no Entrar, no Criar conta, na senha nova (o link de redefinição) ou no
 * reenvio do link de confirmação do e-mail.
 */
export type OndeConta = "criar" | "entrar" | "redefinir" | "reenviar";

export interface ErroConta {
  mensagem: string;
  /** O campo que precisa ser corrigido (recebe aria-invalid e o foco). */
  campo?: CampoConta;
  /**
   * Saída sugerida: "entrar" (o e-mail já tem conta, então o caminho é entrar) ou "novo-link"
   * (a sessão do link de senha nova acabou: o link não vale mais e é preciso pedir outro).
   */
  acao?: "entrar" | "novo-link";
}

export const ERRO_EMAIL_JA_CADASTRADO: ErroConta = {
  mensagem: "Este e-mail já tem uma conta. Entre com ele.",
  campo: "email",
  acao: "entrar",
};

export const ERRO_SEM_INTERNET: ErroConta = {
  mensagem: "Sem conexão com a internet. Confira a sua rede e tente de novo.",
};

const MUITAS_TENTATIVAS: ErroConta = {
  mensagem: "Muitas tentativas em pouco tempo. Espere alguns minutos e tente de novo.",
};

const FALE_COM_ADMIN = "Fale com quem administra o Flow CRM.";

const GENERICO: Record<OndeConta, ErroConta> = {
  entrar: { mensagem: "Não deu para entrar agora. Tente de novo em instantes." },
  criar: { mensagem: "Não deu para criar a conta agora. Tente de novo em instantes." },
  redefinir: { mensagem: "Não deu para salvar a senha nova agora. Tente de novo em instantes." },
  reenviar: { mensagem: "Não deu para enviar um link novo agora. Tente de novo em instantes." },
};

function semInternet(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** Texto que já é nosso (português): pode ir para a tela como veio, se não for técnico. */
function emPortugues(texto: string): boolean {
  return /[áàâãéêíóôõúç]/i.test(texto) || /\b(não|conta|senha|cadastro|e-mail|aguard)/i.test(texto);
}

/** Código, HTTP, nome de função ou travessão: nunca vai para a tela. */
function tecnico(texto: string): boolean {
  return /http|function|função|edge|json|null|undefined|status|—/i.test(texto);
}

/** Traduz o erro do `signIn`/`signUp`/`updateUser` (texto) ou o que for lançado no caminho. */
export function traduzirErroConta(erro: unknown, onde: OndeConta): ErroConta {
  const bruto =
    typeof erro === "string"
      ? erro
      : typeof erro === "object" && erro !== null && typeof (erro as { message?: unknown }).message === "string"
        ? String((erro as { message: string }).message)
        : "";
  const m = bruto.toLowerCase();

  if (semInternet() || m.includes("failed to fetch") || m.includes("network") || erro instanceof TypeError) {
    return ERRO_SEM_INTERNET;
  }
  if (m.includes("falar com o servidor")) {
    return { mensagem: "Não deu para falar com o servidor. Confira a sua conexão e tente de novo." };
  }
  if (m.includes("rate limit") || m.includes("too many") || m.includes("security purposes")) {
    return MUITAS_TENTATIVAS;
  }
  // A sessão do link de senha nova acabou (o link venceu, já foi usado ou a aba ficou aberta demais).
  if (
    m.includes("session missing") ||
    m.includes("session not found") ||
    m.includes("session_not_found") ||
    m.includes("jwt expired") ||
    m.includes("invalid jwt") ||
    m.includes("refresh token")
  ) {
    if (onde === "redefinir") {
      return {
        mensagem: "Este link não vale mais. Peça outro em Entrar, na opção “Esqueceu a senha?”.",
        acao: "novo-link",
      };
    }
    return GENERICO[onde];
  }
  if (m.includes("already registered") || m.includes("already exists") || m.includes("already been registered")) {
    return ERRO_EMAIL_JA_CADASTRADO;
  }
  if (m.includes("invalid login credentials") || m.includes("invalid credentials")) {
    return { mensagem: "E-mail ou senha não conferem. Confira os dois e tente de novo.", campo: "senha" };
  }
  if (m.includes("email not confirmed")) {
    return {
      mensagem: "Confirme o seu e-mail antes de entrar: abra o link que enviamos para ele.",
      campo: "email",
    };
  }
  // "New password should be different from the old password." vem antes da senha fraca, que
  // também casa "password should".
  if (m.includes("different from the old") || m.includes("same password") || m.includes("same_password")) {
    return { mensagem: "A senha nova precisa ser diferente da atual. Escolha outra.", campo: "senha" };
  }
  // Os textos do servidor (supabase/auth, internal/api/password.go). Uma resposta pode juntar
  // dois (tamanho e vazada): vale o primeiro desta ordem. O N vem do servidor, porque a cópia
  // pode ter pedido mais que 8 no painel.
  const tamanho = /at least (\d+) characters/.exec(m);
  if (tamanho) {
    return { mensagem: `A senha precisa de pelo menos ${tamanho[1]} caracteres.`, campo: "senha" };
  }
  if (m.includes("should contain at least one character of each")) {
    return { mensagem: "A senha precisa ter letra maiúscula, letra minúscula, número e símbolo.", campo: "senha" };
  }
  if (m.includes("known to be weak") || m.includes("easy to guess") || m.includes("pwned") || m.includes("leaked")) {
    return {
      mensagem: "Esta senha aparece em vazamentos conhecidos. Escolha outra, que você não use em outro lugar.",
      campo: "senha",
    };
  }
  if (m.includes("cannot be longer than")) {
    return { mensagem: ERRO_SENHA_LONGA, campo: "senha" };
  }
  if (m.includes("password should") || m.includes("weak password") || m.includes("password is")) {
    return {
      mensagem: `Esta senha não foi aceita. Use ${SENHA_NOVA_MINIMA} caracteres ou mais, com letra maiúscula, letra minúscula, número e símbolo.`,
      campo: "senha",
    };
  }
  if (m.includes("email address") && (m.includes("invalid") || m.includes("not authorized"))) {
    return { mensagem: "Este e-mail não foi aceito. Confira se está certo ou use outro.", campo: "email" };
  }
  if (m.includes("signups not allowed") || m.includes("signup is disabled") || m.includes("signups are disabled")) {
    return { mensagem: `A criação de contas novas está fechada. ${FALE_COM_ADMIN}` };
  }
  if (m.includes("banned")) {
    return { mensagem: `Esta conta está bloqueada. ${FALE_COM_ADMIN}` };
  }

  // Os textos nossos (AuthContext e validate-signup), cada um com o remédio.
  if (m.includes("desativada")) {
    return { mensagem: `Sua conta foi desativada. ${FALE_COM_ADMIN}` };
  }
  if (m.includes("domínio") && m.includes("não é permitido")) {
    return {
      mensagem: "Este e-mail não pode criar conta aqui. Use o e-mail da empresa ou fale com quem administra o Flow CRM.",
      campo: "email",
    };
  }
  if (m.includes("email inválido") || m.includes("e-mail inválido")) {
    return { mensagem: "Este e-mail não foi aceito. Confira se está certo ou use outro.", campo: "email" };
  }
  if (m.includes("cadastro não permitido")) {
    return { mensagem: `Este cadastro não foi permitido. ${FALE_COM_ADMIN}` };
  }
  if (
    m.includes("falha ao validar cadastro") ||
    m.includes("erro de validação") ||
    m.includes("falha no login") ||
    m.includes("sessão expirou")
  ) {
    return GENERICO[onde];
  }

  // Outro texto nosso que já diz o que houve e o que fazer (sem nada técnico) vai como veio.
  if (bruto && emPortugues(bruto) && !tecnico(bruto)) return { mensagem: bruto.trim() };
  return GENERICO[onde];
}
