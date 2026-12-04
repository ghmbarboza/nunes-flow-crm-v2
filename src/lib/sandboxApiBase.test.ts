// SEG-1 e SEG-2: api_base só vale apontando a integration-sandbox deste projeto,
// e o do pedido só vale de admin (supabase/functions/_shared/sandbox.ts).
import { describe, expect, it } from "vitest";
import {
  apiBaseDaSandbox, apiBaseDoPedido, baseDoProvedor, baseDoResend, prefixoDaSandbox, RESEND_API_PADRAO,
} from "../../supabase/functions/_shared/sandbox";

const SUPA = "https://projeto.supabase.co";
const SANDBOX = `${SUPA}/functions/v1/integration-sandbox/tok123`;

describe("apiBaseDaSandbox", () => {
  it("aceita só o prefixo da sandbox deste projeto", () => {
    expect(prefixoDaSandbox(`${SUPA}/`)).toBe(`${SUPA}/functions/v1/integration-sandbox/`);
    expect(apiBaseDaSandbox(SANDBOX, SUPA)).toBe(SANDBOX);
    expect(apiBaseDaSandbox(`${SANDBOX}/nylas`, SUPA)).toBe(`${SANDBOX}/nylas`);
  });

  it("recusa outro endereço, outro projeto, saída por .. e valor que não é texto", () => {
    for (const v of [
      "https://atacante.com/coleta", "https://outro.supabase.co/functions/v1/integration-sandbox/x",
      `${SUPA}/functions/v1/voice`, `${SUPA}/functions/v1/integration-sandbox/../voice`,
      `${SUPA}/functions/v1/integration-sandbox/%2e%2e/voice`, 42, null, undefined, { url: SANDBOX },
    ]) expect(apiBaseDaSandbox(v, SUPA)).toBeNull();
  });

  it("sem SUPABASE_URL não aceita nada", () => {
    expect(apiBaseDaSandbox("undefined/functions/v1/integration-sandbox/x", undefined)).toBeNull();
  });
});

describe("apiBaseDoPedido", () => {
  it("membro nunca troca o endereço do provedor, nem com a sandbox", () => {
    expect(apiBaseDoPedido(SANDBOX, false, SUPA)).toBeNull();
  });

  it("admin aponta para a sandbox, e só para ela", () => {
    expect(apiBaseDoPedido(SANDBOX, true, SUPA)).toBe(SANDBOX);
    expect(apiBaseDoPedido("https://atacante.com", true, SUPA)).toBeNull();
  });
});

describe("baseDoResend", () => {
  it("api_base fora da sandbox cai no Resend de verdade", () => {
    expect(baseDoResend("https://atacante.com/coleta", SUPA)).toBe(RESEND_API_PADRAO);
    expect(baseDoResend("http://10.0.0.1", SUPA)).toBe(RESEND_API_PADRAO);
    expect(baseDoResend(null, SUPA)).toBe(RESEND_API_PADRAO);
  });

  it("a sandbox do e2e continua valendo, sem barra no fim", () => {
    expect(baseDoResend(`${SANDBOX}/`, SUPA)).toBe(SANDBOX);
  });
});

describe("baseDoProvedor (o api_base gravado, na hora de chamar)", () => {
  const NYLAS = "https://api.us.nylas.com";

  it("endereço gravado direto no banco, fora da sandbox, cai no provedor de verdade", () => {
    for (const v of ["https://atacante.com/coleta", "http://169.254.169.254", `${SUPA}/functions/v1/integration-sandbox/../voice`, "", null, undefined]) {
      expect(baseDoProvedor(v, SUPA, NYLAS)).toBe(NYLAS);
    }
  });

  it("sem SUPABASE_URL, nem a sandbox vale", () => {
    expect(baseDoProvedor(SANDBOX, undefined, NYLAS)).toBe(NYLAS);
  });

  it("a sandbox do e2e continua valendo, sem barra no fim", () => {
    expect(baseDoProvedor(`${SANDBOX}/`, SUPA, NYLAS)).toBe(SANDBOX);
  });
});
