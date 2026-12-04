// Tetos de uso (_shared/limite.ts, achado S10): ordem, fechado no erro, corte
// da chave, o adaptador da RPC e o IP do pedido.
import { describe, it, expect, vi } from "vitest";
import {
  MAX_CHAVE, MSG_ENVIO_HORA, MSG_ENVIO_MINUTO, MSG_FORMULARIO, MSG_IA_EMPRESA, MSG_IA_PESADA, MSG_IA_PESSOA,
  MSG_LIMITE_INDISPONIVEL, TETOS, type Reservar, type Teto, chaveCortada, dentroDosTetos, ipDoPedido, reservarNoBanco,
} from "../../supabase/functions/_shared/limite";
import type { ClienteBanco } from "../../supabase/functions/_shared/conexao/portas";

const ORG = "11111111-1111-4111-8111-111111111111";
const USER = "aaaaaaaa-0000-4000-8000-000000000001";

describe("TETOS", () => {
  it("chaves, máximos, janelas e mensagens do contrato", () => {
    expect(TETOS.iaPessoa(ORG, USER)).toEqual({ chave: `ia:${ORG}:${USER}`, max: 60, janelaSegundos: 3600, mensagem: MSG_IA_PESSOA });
    expect(TETOS.iaEmpresa(ORG)).toEqual({ chave: `ia:${ORG}`, max: 300, janelaSegundos: 3600, mensagem: MSG_IA_EMPRESA });
    expect(TETOS.iaPesada(ORG)).toEqual({ chave: `ia-pesada:${ORG}`, max: 10, janelaSegundos: 3600, mensagem: MSG_IA_PESADA });
    expect(TETOS.envioMinuto(ORG, USER)).toEqual({ chave: `envio-min:${ORG}:${USER}`, max: 30, janelaSegundos: 60, mensagem: MSG_ENVIO_MINUTO });
    expect(TETOS.envioHora(ORG, USER)).toEqual({ chave: `envio-hora:${ORG}:${USER}`, max: 300, janelaSegundos: 3600, mensagem: MSG_ENVIO_HORA });
    expect(TETOS.formIp("form-1", "1.2.3.4")).toEqual({ chave: "form-ip:form-1:1.2.3.4", max: 10, janelaSegundos: 60, mensagem: MSG_FORMULARIO });
    expect(TETOS.formHora("form-1")).toEqual({ chave: "form:form-1", max: 300, janelaSegundos: 3600, mensagem: MSG_FORMULARIO });
    expect(MSG_IA_PESSOA).toBe("Você passou do limite de 60 pedidos de IA por hora. Tente de novo em alguns minutos.");
    expect(MSG_FORMULARIO).toBe("Recebemos muitos envios agora. Tente de novo em um minuto.");
  });

  it("todo teto cabe nos limites da RPC (max 1..1000, janela 1..3600, chave até 200)", () => {
    const todos: Teto[] = [
      TETOS.iaPessoa(ORG, USER), TETOS.iaEmpresa(ORG), TETOS.iaPesada(ORG), TETOS.envioMinuto(ORG, USER),
      TETOS.envioHora(ORG, USER), TETOS.formIp(ORG, "f".repeat(45)), TETOS.formHora(ORG),
    ];
    for (const t of todos) {
      expect(t.max).toBeGreaterThanOrEqual(1);
      expect(t.max).toBeLessThanOrEqual(1000);
      expect(t.janelaSegundos).toBeGreaterThanOrEqual(1);
      expect(t.janelaSegundos).toBeLessThanOrEqual(3600);
      expect(t.chave.length).toBeLessThanOrEqual(MAX_CHAVE);
    }
  });
});

describe("dentroDosTetos", () => {
  const tres = [TETOS.envioMinuto(ORG, USER), TETOS.envioHora(ORG, USER), TETOS.iaEmpresa(ORG)];

  it("todos com vaga: ok, um pedido por teto, na ordem e com os valores do teto", async () => {
    const reservar = vi.fn<Reservar>(async () => true);
    expect(await dentroDosTetos(tres, reservar)).toEqual({ ok: true });
    expect(reservar.mock.calls).toEqual(tres.map((t) => [t.chave, t.max, t.janelaSegundos]));
  });

  it("lista vazia: ok sem pedido", async () => {
    const reservar = vi.fn<Reservar>(async () => true);
    expect(await dentroDosTetos([], reservar)).toEqual({ ok: true });
    expect(reservar).not.toHaveBeenCalled();
  });

  it("para no 1º que recusar: 429 com a mensagem dele e não chama os seguintes", async () => {
    const reservar = vi.fn<Reservar>(async (chave) => !chave.startsWith("envio-hora:"));
    expect(await dentroDosTetos(tres, reservar)).toEqual({ ok: false, status: 429, erro: MSG_ENVIO_HORA });
    expect(reservar).toHaveBeenCalledTimes(2);
    expect(reservar.mock.calls.map((c) => c[0])).not.toContain(`ia:${ORG}`);
  });

  it("formulário [formIp, formHora]: o pedido que o teto do IP recusa não gasta a vaga do formulário", async () => {
    const reservar = vi.fn<Reservar>(async (chave) => !chave.startsWith("form-ip:"));
    expect(await dentroDosTetos([TETOS.formIp("f1", "1.2.3.4"), TETOS.formHora("f1")], reservar))
      .toEqual({ ok: false, status: 429, erro: MSG_FORMULARIO });
    expect(reservar.mock.calls.map((c) => c[0])).toEqual(["form-ip:f1:1.2.3.4"]);
  });

  it("o 1º recusa: só um pedido", async () => {
    const reservar = vi.fn<Reservar>(async () => false);
    expect(await dentroDosTetos(tres, reservar)).toEqual({ ok: false, status: 429, erro: MSG_ENVIO_MINUTO });
    expect(reservar).toHaveBeenCalledTimes(1);
  });

  it("erro da RPC: fechado, 503, e para ali", async () => {
    const reservar = vi.fn<Reservar>(async (chave) => {
      if (chave.startsWith("envio-hora:")) throw new Error("banco fora");
      return true;
    });
    expect(await dentroDosTetos(tres, reservar)).toEqual({ ok: false, status: 503, erro: MSG_LIMITE_INDISPONIVEL });
    expect(reservar).toHaveBeenCalledTimes(2);
  });

  it("resposta que não é true conta como recusa", async () => {
    const reservar = (async () => "true") as unknown as Reservar;
    expect(await dentroDosTetos([TETOS.iaPesada(ORG)], reservar)).toEqual({ ok: false, status: 429, erro: MSG_IA_PESADA });
  });

  it("chave com mais de 200 caracteres vai cortada em 200", async () => {
    const reservar = vi.fn<Reservar>(async () => true);
    const longa: Teto = { chave: `form-ip:${"x".repeat(300)}`, max: 10, janelaSegundos: 60, mensagem: MSG_FORMULARIO };
    await dentroDosTetos([longa], reservar);
    expect(reservar.mock.calls[0][0]).toHaveLength(200);
    expect(reservar.mock.calls[0][0]).toBe(longa.chave.slice(0, 200));
  });

  it("o corte conta como o banco (emoji não fica partido)", () => {
    const c = chaveCortada(`${"a".repeat(199)}😀😀`);
    expect(Array.from(c)).toHaveLength(200);
    expect(c.endsWith("😀")).toBe(true);
    expect(chaveCortada("curta")).toBe("curta");
  });
});

describe("reservarNoBanco", () => {
  function db(resposta: { data: unknown; error: unknown }) {
    const rpc = vi.fn(async () => resposta);
    return { cliente: { rpc, from: vi.fn() } as unknown as ClienteBanco, rpc };
  }

  it("chama a RPC com os nomes dos parâmetros e devolve o boolean", async () => {
    const { cliente, rpc } = db({ data: true, error: null });
    expect(await reservarNoBanco(cliente)("ia:org", 60, 3600)).toBe(true);
    expect(rpc).toHaveBeenCalledWith("reservar_pedido_de_token", { _chave: "ia:org", _max: 60, _janela_segundos: 3600 });
    expect(await reservarNoBanco(db({ data: false, error: null }).cliente)("ia:org", 60, 3600)).toBe(false);
  });

  it("erro do banco: lança, sem a mensagem (só o código), e o teto fecha em 503", async () => {
    const { cliente } = db({ data: null, error: { code: "PGRST202", message: "segredo" } });
    const erro = await reservarNoBanco(cliente)("ia:org", 60, 3600).catch((e: Error) => e);
    expect(String(erro)).toContain("PGRST202");
    expect(String(erro)).not.toContain("segredo");
    expect(await dentroDosTetos([TETOS.iaEmpresa(ORG)], reservarNoBanco(cliente)))
      .toEqual({ ok: false, status: 503, erro: MSG_LIMITE_INDISPONIVEL });
  });

  it("resposta que não é boolean: lança (fechado)", async () => {
    await expect(reservarNoBanco(db({ data: null, error: null }).cliente)("ia:org", 60, 3600)).rejects.toThrow();
    await expect(reservarNoBanco(db({ data: "true", error: null }).cliente)("ia:org", 60, 3600)).rejects.toThrow();
  });
});

describe("ipDoPedido", () => {
  const req = (headers: Record<string, string>) => new Request("https://x.supabase.co/functions/v1/f", { headers });

  it("IPv4 do x-forwarded-for", () => {
    expect(ipDoPedido(req({ "x-forwarded-for": "203.0.113.7" }))).toBe("203.0.113.7");
  });

  it("IPv6 vira o bloco /64, expandido e em minúsculas", () => {
    expect(ipDoPedido(req({ "x-forwarded-for": "2001:DB8::1" }))).toBe("2001:0db8:0000:0000::/64");
    expect(ipDoPedido(req({ "x-forwarded-for": "2001:db8:aa:bb:1:2:3:4" }))).toBe("2001:0db8:00aa:00bb::/64");
    expect(ipDoPedido(req({ "x-forwarded-for": "::1" }))).toBe("0000:0000:0000:0000::/64");
  });

  it("dois IPv6 do mesmo /64 dão a mesma chave; de outro /64, outra", () => {
    const a = ipDoPedido(req({ "x-forwarded-for": "2001:db8:1:2:aaaa::1" }));
    const b = ipDoPedido(req({ "x-forwarded-for": "2001:0DB8:0001:0002:ffff:ffff:ffff:ffff" }));
    const c = ipDoPedido(req({ "x-forwarded-for": "2001:db8:1:3::1" }));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("tira a porta do IPv4 e do IPv6 entre colchetes", () => {
    expect(ipDoPedido(req({ "x-forwarded-for": "1.2.3.4:80" }))).toBe("1.2.3.4");
    expect(ipDoPedido(req({ "x-forwarded-for": "[2001:db8::1]:443" }))).toBe("2001:0db8:0000:0000::/64");
    expect(ipDoPedido(req({ "x-forwarded-for": "[2001:db8::1]" }))).toBe("2001:0db8:0000:0000::/64");
  });

  it("IPv4 escrito como IPv6 volta a ser IPv4; zero à esquerda some", () => {
    expect(ipDoPedido(req({ "x-forwarded-for": "::ffff:203.0.113.7" }))).toBe("203.0.113.7");
    expect(ipDoPedido(req({ "x-forwarded-for": "::FFFF:cb00:7107" }))).toBe("203.0.113.7");
    expect(ipDoPedido(req({ "x-forwarded-for": "010.001.002.003" }))).toBe("10.1.2.3");
  });

  it("lista com vírgula: o 1º valor", () => {
    expect(ipDoPedido(req({ "x-forwarded-for": " 198.51.100.1 , 10.0.0.1, 10.0.0.2" }))).toBe("198.51.100.1");
  });

  it("sem x-forwarded-for: cf-connecting-ip, depois x-real-ip", () => {
    expect(ipDoPedido(req({ "cf-connecting-ip": "198.51.100.2", "x-real-ip": "198.51.100.3" }))).toBe("198.51.100.2");
    expect(ipDoPedido(req({ "x-real-ip": "198.51.100.3" }))).toBe("198.51.100.3");
  });

  it("cf-connecting-ip vence o x-forwarded-for, que o cliente pode forjar", () => {
    expect(ipDoPedido(req({ "x-forwarded-for": "1.1.1.1, 198.51.100.9", "cf-connecting-ip": "198.51.100.9" }))).toBe("198.51.100.9");
    expect(ipDoPedido(req({ "x-forwarded-for": "1.1.1.1", "cf-connecting-ip": "2001:db8:1:2::7" }))).toBe("2001:0db8:0001:0002::/64");
  });

  it("cf-connecting-ip que não é IP passa para o x-forwarded-for", () => {
    expect(ipDoPedido(req({ "x-forwarded-for": "203.0.113.7", "cf-connecting-ip": "lixo" }))).toBe("203.0.113.7");
    expect(ipDoPedido(req({ "cf-connecting-ip": "" , "x-real-ip": "198.51.100.3" }))).toBe("198.51.100.3");
  });

  it("lixo não vira chave: passa para o próximo header ou sem-ip", () => {
    expect(ipDoPedido(req({ "x-forwarded-for": "<script>alert(1)</script>", "x-real-ip": "198.51.100.3" }))).toBe("198.51.100.3");
    expect(ipDoPedido(req({ "x-forwarded-for": "ia:org:user" }))).toBe("sem-ip");
    expect(ipDoPedido(req({ "x-forwarded-for": "1".repeat(46) }))).toBe("sem-ip");
    expect(ipDoPedido(req({ "x-forwarded-for": ", 1.2.3.4" }))).toBe("sem-ip");
    for (const lixo of ["256.1.1.1", "1.2.3", "1:2:3:4:5:6:7:8:9", "1::2::3", "fe80::1%eth0", "[1.2.3.4]:80", "12345::1", "1.2.3.4:99999", "[::1"]) {
      expect(ipDoPedido(req({ "x-forwarded-for": lixo }))).toBe("sem-ip");
    }
  });

  it("sem header nenhum: sem-ip", () => {
    expect(ipDoPedido(req({}))).toBe("sem-ip");
  });
});
