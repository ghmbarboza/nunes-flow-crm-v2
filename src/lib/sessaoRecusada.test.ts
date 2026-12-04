import { describe, expect, it } from "vitest";
import { sessaoRecusada } from "./sessaoRecusada";

describe("sessaoRecusada", () => {
  it("sessão que acabou de vez", () => {
    expect(sessaoRecusada({ name: "AuthSessionMissingError", status: 400 })).toBe(true);
    expect(sessaoRecusada({ name: "AuthApiError", status: 403, code: "session_not_found" })).toBe(true);
    expect(sessaoRecusada({ name: "AuthApiError", status: 403, code: "user_banned" })).toBe(true);
    expect(sessaoRecusada({ name: "AuthApiError", status: 404, code: "user_not_found" })).toBe(true);
    expect(sessaoRecusada({ name: "AuthApiError", status: 401, code: "bad_jwt" })).toBe(true);
    expect(sessaoRecusada({ name: "AuthApiError", status: 403 })).toBe(true);
  });

  it("rede, servidor fora do ar ou sem erro: a sessão fica", () => {
    expect(sessaoRecusada(null)).toBe(false);
    expect(sessaoRecusada(undefined)).toBe(false);
    expect(sessaoRecusada({ name: "AuthRetryableFetchError", status: 0 })).toBe(false);
    expect(sessaoRecusada({ name: "AuthRetryableFetchError", status: 503 })).toBe(false);
    expect(sessaoRecusada({ name: "AuthApiError", status: 500 })).toBe(false);
    expect(sessaoRecusada({ name: "AuthUnknownError", status: 403 })).toBe(false);
  });
});
