import { describe, expect, it } from "vitest";

import { ehEmailNaoConfirmado, ESPERA_REENVIO_S, segundosParaReenviar } from "./confirmacaoEmail";

describe("ehEmailNaoConfirmado", () => {
  it("o código do Auth basta, com qualquer mensagem", () => {
    expect(ehEmailNaoConfirmado({ code: "email_not_confirmed", message: "qualquer coisa" })).toBe(true);
  });

  it("a mensagem antiga, como objeto ou como texto, sem o código", () => {
    expect(ehEmailNaoConfirmado({ message: "Email not confirmed" })).toBe(true);
    expect(ehEmailNaoConfirmado("Email not confirmed")).toBe(true);
  });

  it("os outros erros do login não contam", () => {
    expect(ehEmailNaoConfirmado({ code: "invalid_credentials", message: "Invalid login credentials" })).toBe(false);
    expect(ehEmailNaoConfirmado("Invalid login credentials")).toBe(false);
    expect(ehEmailNaoConfirmado(null)).toBe(false);
    expect(ehEmailNaoConfirmado(undefined)).toBe(false);
    expect(ehEmailNaoConfirmado({ code: 42 })).toBe(false);
  });
});

describe("segundosParaReenviar", () => {
  it("lê os segundos da recusa por pressa", () => {
    expect(segundosParaReenviar({ message: "For security purposes, you can only request this after 37 seconds." })).toBe(37);
    expect(segundosParaReenviar("you can only request this after 1 second")).toBe(1);
  });

  it("sem número, ou com zero, devolve null", () => {
    expect(segundosParaReenviar({ message: "Email rate limit exceeded" })).toBeNull();
    expect(segundosParaReenviar("after 0 seconds")).toBeNull();
    expect(segundosParaReenviar(null)).toBeNull();
  });

  it("a espera padrão entre dois envios é de 60 segundos", () => {
    expect(ESPERA_REENVIO_S).toBe(60);
  });
});
