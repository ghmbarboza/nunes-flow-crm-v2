import { z } from "zod";

/** Entrar: a senha de quem já tem conta. Conta antiga pode ter 6 caracteres, então o Entrar não pede mais. */
export const SENHA_MINIMA = 6;
/**
 * Senha nova (Criar conta e Redefinir senha): a regra mais exigente que o painel de login do
 * Supabase oferece. Assim o servidor de qualquer cópia aceita a senha que a tela aprovou.
 */
export const SENHA_NOVA_MINIMA = 8;
/** O servidor recusa senha com mais de 72 bytes (o limite do bcrypt). */
export const SENHA_MAXIMA = 72;

/**
 * Os símbolos que o Supabase conta: a pontuação do teclado (ASCII). Espaço, letra com acento e
 * outros sinais (€, §, º) não contam, e a lista não pode marcar o que o servidor recusa.
 */
const SIMBOLO = /[!-/:-@[-`{-~]/;

export type RegraSenha = "tamanho" | "maiuscula" | "minuscula" | "numero" | "simbolo";

export interface ItemDaSenha {
  id: RegraSenha;
  texto: string;
  ok: boolean;
}

/**
 * A lista da senha nova, item por item, na ordem da tela. Maiúscula e minúscula são as de A a Z,
 * como no servidor: quem digitou só "Á" vê "letra maiúscula sem acento", para entender por que
 * o item não marcou. O tamanho conta caracteres, como o servidor.
 */
export function conferirSenha(senha: string): { itens: ItemDaSenha[]; ok: boolean } {
  const maiuscula = /[A-Z]/.test(senha);
  const minuscula = /[a-z]/.test(senha);
  const itens: ItemDaSenha[] = [
    { id: "tamanho", texto: `${SENHA_NOVA_MINIMA} caracteres ou mais`, ok: Array.from(senha).length >= SENHA_NOVA_MINIMA },
    {
      id: "maiuscula",
      texto: !maiuscula && /\p{Lu}/u.test(senha) ? "letra maiúscula sem acento" : "letra maiúscula",
      ok: maiuscula,
    },
    {
      id: "minuscula",
      texto: !minuscula && /\p{Ll}/u.test(senha) ? "letra minúscula sem acento" : "letra minúscula",
      ok: minuscula,
    },
    { id: "numero", texto: "número", ok: /[0-9]/.test(senha) },
    { id: "simbolo", texto: "símbolo, como ! @ # ?", ok: SIMBOLO.test(senha) },
  ];
  return { itens, ok: itens.every((i) => i.ok) };
}

/** Mensagem da senha nova que não cumpre a lista (defesa: o botão já não deixa enviar). */
export const ERRO_SENHA_NOVA = `A senha precisa ter ${SENHA_NOVA_MINIMA} caracteres ou mais, letra maiúscula, letra minúscula, número e símbolo.`;
export const ERRO_SENHA_LONGA = `Use no máximo ${SENHA_MAXIMA} caracteres na senha.`;

/** O servidor mede o limite de 72 em bytes (letra com acento ocupa 2, emoji 4), não em caracteres. */
export function senhaLongaDemais(senha: string): boolean {
  return new TextEncoder().encode(senha).length > SENHA_MAXIMA;
}

export const ERRO_EMAIL_FORMATO = "Confira o e-mail. Falta algo como @empresa.com.br.";

export function emailValido(email: string): boolean {
  return z.string().trim().email().max(255).safeParse(email).success;
}

/** Corta um texto longo com reticências. */
export function curto(texto: string, limite: number): string {
  const limpo = String(texto || "")
    .trim()
    .replace(/\s+/g, " ");
  return limpo.length > limite ? `${limpo.slice(0, limite - 1).trimEnd()}…` : limpo;
}

/** "Conta de {primeiro nome} criada", a legenda da passagem. */
export function detalheContaCriada(nome: string): string {
  const primeiro = nome.trim().split(/\s+/)[0] || "você";
  return `Conta de ${curto(primeiro, 24)} criada`;
}

/* Os esquemas de hoje (zod), com as mensagens no tom da tela: o que houve e o que fazer. */

export const esquemaEntrar = z.object({
  email: z.string().trim().email({ message: ERRO_EMAIL_FORMATO }).max(255, { message: ERRO_EMAIL_FORMATO }),
  password: z
    .string()
    .min(SENHA_MINIMA, { message: `A senha tem pelo menos ${SENHA_MINIMA} caracteres. Confira e tente de novo.` })
    .max(SENHA_MAXIMA, { message: `A senha tem no máximo ${SENHA_MAXIMA} caracteres. Confira e tente de novo.` }),
});

export const esquemaCriar = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(3, { message: "Escreva o seu nome, com pelo menos 3 letras." })
      .max(100, { message: "Use um nome mais curto, com até 100 letras." }),
    email: z.string().trim().email({ message: ERRO_EMAIL_FORMATO }).max(255, { message: ERRO_EMAIL_FORMATO }),
    password: z
      .string()
      .refine((senha) => conferirSenha(senha).ok, { message: ERRO_SENHA_NOVA })
      .refine((senha) => !senhaLongaDemais(senha), { message: ERRO_SENHA_LONGA }),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "As senhas não são iguais. Digite a mesma senha nos dois campos.",
    path: ["confirmPassword"],
  });

export type CampoFormulario = "nome" | "email" | "senha" | "confirmar";

const CAMPO_DO_CAMINHO: Record<string, CampoFormulario> = {
  fullName: "nome",
  email: "email",
  password: "senha",
  confirmPassword: "confirmar",
};

/** O primeiro problema do zod, com o campo da tela que precisa ser corrigido. */
export function primeiroProblema(erro: z.ZodError): { campo: CampoFormulario; mensagem: string } {
  const problema = erro.issues[0];
  const campo = CAMPO_DO_CAMINHO[String(problema?.path[0] ?? "email")] ?? "email";
  return { campo, mensagem: problema?.message ?? ERRO_EMAIL_FORMATO };
}
