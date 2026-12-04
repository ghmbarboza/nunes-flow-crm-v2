// Escape de HTML do servidor (_shared/html.ts, achado S1).
import { describe, it, expect } from "vitest";
import { escaparHtml, linkHttp, textoEmHtml } from "../../supabase/functions/_shared/html";

describe("escaparHtml", () => {
  it("escapa os 5 caracteres", () => {
    expect(escaparHtml(`& < > " '`)).toBe("&amp; &lt; &gt; &quot; &#39;");
  });

  it("& primeiro: nada é escapado duas vezes nem fica entidade solta", () => {
    expect(escaparHtml("&lt;")).toBe("&amp;lt;");
    expect(escaparHtml(`<img src=x onerror="alert('1')">`)).toBe("&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;");
  });

  it("número vira texto", () => {
    expect(escaparHtml(42)).toBe("42");
    expect(escaparHtml(0)).toBe("0");
    expect(escaparHtml(1.5)).toBe("1.5");
  });

  it("null e undefined viram vazio", () => {
    expect(escaparHtml(null)).toBe("");
    expect(escaparHtml(undefined)).toBe("");
  });

  it("texto comum fica igual", () => {
    expect(escaparHtml("Olá, João! Pedido nº 12.")).toBe("Olá, João! Pedido nº 12.");
  });
});

describe("textoEmHtml", () => {
  it("quebra de linha vira <br> dentro de um <p>", () => {
    expect(textoEmHtml("linha 1\nlinha 2\r\nlinha 3")).toBe("<p>linha 1<br>linha 2<br>linha 3</p>");
  });

  it("<script> sai escapado", () => {
    expect(textoEmHtml("oi\n<script>alert(1)</script>")).toBe("<p>oi<br>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
  });

  it("vazio: parágrafo vazio", () => {
    expect(textoEmHtml("")).toBe("<p></p>");
  });
});

describe("linkHttp", () => {
  it("recusa as formas que o parser aceitaria mas a tela recusa (a mesma regra dos dois lados)", () => {
    for (const v of ["ht\ttps://a.com", "https:a.com", "https:/a.com", "https:\\\\a.com", "\x01https://a.com"]) {
      expect(linkHttp(v)).toBeNull();
    }
  });

  it("http e https absolutos: o endereço normalizado", () => {
    expect(linkHttp("https://meet.google.com/abc-defg-hij")).toBe("https://meet.google.com/abc-defg-hij");
    expect(linkHttp("  HTTPS://Exemplo.com.br  ")).toBe("https://exemplo.com.br/");
    expect(linkHttp("http://exemplo.com/obrigado?x=1#topo")).toBe("http://exemplo.com/obrigado?x=1#topo");
  });

  it("outros esquemas: null", () => {
    for (const url of ["javascript:alert(1)", " JaVaScRiPt:alert(1)", "java\tscript:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:msgbox(1)", "ftp://exemplo.com", "mailto:a@b.com", "file:///etc/passwd"]) {
      expect(linkHttp(url)).toBeNull();
    }
  });

  it("relativo, sem domínio ou lixo: null", () => {
    for (const url of ["/obrigado", "//exemplo.com", "exemplo.com", "https://", "http:///", "", "   "]) {
      expect(linkHttp(url)).toBeNull();
    }
  });

  it("com usuário ou senha: null", () => {
    expect(linkHttp("https://banco.com@golpe.com")).toBeNull();
    expect(linkHttp("https://user:senha@exemplo.com")).toBeNull();
    expect(linkHttp("https://:senha@exemplo.com")).toBeNull();
  });

  it("o que não é texto: null", () => {
    for (const url of [null, undefined, 42, {}, ["https://a.com"]]) {
      expect(linkHttp(url)).toBeNull();
    }
  });
});
