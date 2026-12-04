// Regras de rede (supabase/functions/_shared/rede.ts): endereço interno pelo
// texto do host, pela URL e pelo DNS (achado E-6 e D-4 da revisão final de edge).
import { describe, it, expect, vi } from "vitest";
import { conferirDns, conferirEndereco, enderecoBloqueado, ipInterno, type ResolverDns } from "../../supabase/functions/_shared/rede";

describe("enderecoBloqueado", () => {
  it("recusa os endereços internos do harness do revisor e os de sempre", () => {
    for (const h of [
      "169.254.169.254.nip.io", "[::ffff:a9fe:a9fe]", "::ffff:169.254.169.254", "100.64.0.1", "100.127.255.254",
      "[::]", "::1", "localhost", "api.localhost", "metadata.google.internal", "metadata", "intranet", "servidor.local",
      "10.0.0.1", "127.0.0.1", "127.1", "2130706433", "0x7f000001", "0177.0.0.1", "0.0.0.0", "172.16.5.4", "192.168.1.1",
      "198.18.0.1", "224.0.0.1", "255.255.255.255", "fc00::1", "fd12:3456::1", "fe80::1", "fe80::1%eth0", "64:ff9b::a9fe:a9fe",
      "2002:a9fe:a9fe::1", "2001:0:4136:e378::1", "10-0-0-1.sslip.io", "10-0-0-1.exemplo.com", "1.10.0.0.1.exemplo.com",
      "app.192.168.0.1.exemplo.com", "", "a:b", "x.com@10.0.0.1",
    ]) expect(enderecoBloqueado(h), h).toBe(true);
  });

  it("deixa passar domínio público, inclusive o que começa com fc ou fd (D-4)", () => {
    for (const h of [
      "api.bling.com.br", "fcm.googleapis.com", "fdc.com.br", "fd.com", "app.omie.com.br", "api.tiny.com.br",
      "8.8.8.8", "2001:4860:4860::8888", "[2606:4700:4700::1111]", "api-v2.exemplo.com", "1.2.exemplo.com", "api.bling.com.br.",
    ]) expect(enderecoBloqueado(h), h).toBe(false);
  });
});

describe("ipInterno (resultado do DNS)", () => {
  it("v4 e v6", () => {
    expect(ipInterno("169.254.169.254")).toBe(true);
    expect(ipInterno("::ffff:a9fe:a9fe")).toBe(true);
    expect(ipInterno("100.64.0.1")).toBe(true);
    expect(ipInterno("200.147.3.157")).toBe(false);
    expect(ipInterno("2804:14c::1")).toBe(false);
  });
});

describe("conferirEndereco", () => {
  it("só https, sem usuário e senha, porta padrão, host público", () => {
    expect(conferirEndereco("https://api.bling.com.br/Api/v3")).toMatchObject({ ok: true });
    for (const u of [
      "http://api.bling.com.br", "https://user:senha@api.bling.com.br", "https://api.bling.com.br:8443/x",
      "https://169.254.169.254.nip.io/latest", "https://[::ffff:a9fe:a9fe]/", "https://100.64.0.1/", "https://0x7f.1/", "nada",
    ]) expect(conferirEndereco(u), u).toMatchObject({ ok: false });
  });
});

describe("conferirDns", () => {
  const resolver = (mapa: Record<string, { A?: string[] | Error; AAAA?: string[] | Error }>): ResolverDns =>
    vi.fn(async (host: string, tipo: "A" | "AAAA") => {
      const r = mapa[host]?.[tipo];
      if (r instanceof Error) throw r;
      if (!r) throw new Error("no record found");
      return r;
    });

  it("recusa nome que resolve para IP interno (A ou AAAA)", async () => {
    const r = resolver({
      "rebind.exemplo.com": { A: ["169.254.169.254"] },
      "v6.exemplo.com": { A: ["200.1.2.3"], AAAA: ["::ffff:a9fe:a9fe"] },
      "cgnat.exemplo.com": { A: ["100.64.0.1"] },
    });
    expect(await conferirDns("rebind.exemplo.com", r)).toMatchObject({ ok: false });
    expect(await conferirDns("v6.exemplo.com", r)).toMatchObject({ ok: false });
    expect(await conferirDns("cgnat.exemplo.com", r)).toMatchObject({ ok: false });
  });

  it("passa nome público; consulta A e AAAA", async () => {
    const r = resolver({ "api.bling.com.br": { A: ["177.71.248.10"], AAAA: new Error("no record found") } });
    expect(await conferirDns("api.bling.com.br", r)).toEqual({ ok: true, conferido: true, ips: ["177.71.248.10"] });
    expect(r).toHaveBeenCalledWith("api.bling.com.br", "A");
    expect(r).toHaveBeenCalledWith("api.bling.com.br", "AAAA");
  });

  it("sem resolvedor, ou com as duas consultas falhando, passa sem conferir; host bloqueado pelo texto nem consulta", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await conferirDns("api.bling.com.br", undefined)).toEqual({ ok: true, conferido: false, ips: [] });
    const quebrado: ResolverDns = vi.fn(async () => { throw new Error("PermissionDenied"); });
    expect(await conferirDns("api.bling.com.br", quebrado)).toMatchObject({ ok: true, conferido: false });
    const nunca: ResolverDns = vi.fn(() => new Promise<string[]>(() => {}));
    expect(await conferirDns("api.bling.com.br", nunca, 20)).toMatchObject({ ok: true, conferido: false });
    const r: ResolverDns = vi.fn(async () => ["8.8.8.8"]);
    expect(await conferirDns("169.254.169.254.nip.io", r)).toMatchObject({ ok: false });
    expect(await conferirDns("[::ffff:a9fe:a9fe]", r)).toMatchObject({ ok: false });
    expect(await conferirDns("8.8.8.8", r)).toMatchObject({ ok: true, conferido: true });
    expect(r).not.toHaveBeenCalled();
    aviso.mockRestore();
  });
});
