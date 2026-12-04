import { describe, expect, it } from "vitest";
import { linkHttp } from "@/lib/linkSeguro";

describe("linkHttp", () => {
  it("https e http absolutos passam", () => {
    expect(linkHttp("https://exemplo.com/obrigado?x=1#a")).toBe("https://exemplo.com/obrigado?x=1#a");
    expect(linkHttp("http://exemplo.com")).toBe("http://exemplo.com/");
    expect(linkHttp("  HTTPS://Meet.Google.com/abc  ")).toBe("https://meet.google.com/abc");
  });

  it.each([
    ["javascript:alert(1)"],
    ["JavaScript:alert(1)"],
    [" javascript:alert(1)"],
    ["java\tscript:alert(1)"],
    ["data:text/html,<script>alert(1)</script>"],
    ["vbscript:msgbox(1)"],
    ["/obrigado"],
    ["obrigado.html"],
    ["//golpe.com"],
    ["exemplo.com"],
    ["ftp://exemplo.com"],
    ["https://banco.com@golpe.com"],
    ["https://user:senha@exemplo.com"],
    ["http:/exemplo.com"],
    ["https://"],
    ["lixo qualquer"],
    [""],
    ["   "],
  ])("recusa %j", (url) => {
    expect(linkHttp(url)).toBeNull();
  });

  it("valores que não são texto dão null", () => {
    expect(linkHttp(null)).toBeNull();
    expect(linkHttp(undefined)).toBeNull();
    expect(linkHttp(42)).toBeNull();
    expect(linkHttp({ href: "https://x.com" })).toBeNull();
  });
});
