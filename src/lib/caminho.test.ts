// Um id dentro do caminho de uma API de fora (supabase/functions/_shared/caminho.ts).
// O grant_id e os ids de evento e de ligação vêm de linhas que a pessoa grava pelo
// banco: nenhum deles pode tirar o pedido do segmento dele.
import { describe, expect, it } from "vitest";
import { segmento } from "../../supabase/functions/_shared/caminho";

const NYLAS = "https://api.us.nylas.com";

describe("segmento", () => {
  it("os ids de verdade e os do e2e passam iguais", () => {
    for (const id of ["grant-e2e-0001", "evt-0b8f6a7e-1c2d-4e5f-8a9b-0c1d2e3f4a5b", "conv_abc123", "PN1234"]) {
      expect(segmento(id)).toBe(id);
    }
  });

  it('"." e ".." (que o URL resolve) e valor vazio ou que não é texto não viram segmento', () => {
    for (const id of [".", "..", "", null, undefined, 42, { id: "x" }]) expect(segmento(id)).toBeNull();
  });

  it("nenhum id aceito sai do segmento dele no caminho", () => {
    const tentativas = [
      "x/../../connectors/google", "../webhooks/123", "a/b", "%2e%2e", ".%2e", "..%2f..", "a?b=c", "a#b", "...", " .. ",
    ];
    for (const id of tentativas) {
      const s = segmento(id);
      expect(s, id).not.toBeNull();
      const url = new URL(`${NYLAS}/v3/grants/${s}/events`);
      expect(url.pathname.startsWith("/v3/grants/"), id).toBe(true);
      expect(url.pathname.endsWith("/events"), id).toBe(true);
      expect(url.pathname.split("/").length, id).toBe(5);
      expect(url.search, id).toBe("");
    }
  });
});
