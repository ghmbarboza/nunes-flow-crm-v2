import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CRM_PROVIDERS } from "@/hooks/useCrmConnections";
import { guiaDoCanal, guiaDoCrm, guiaDoSistema } from "./guias";

/** O arquivo do guia existe em `public/` (o endereço começa na raiz do site). */
const noDisco = (endereco: string) => existsSync(`public/${endereco.replace(/^\//, "")}`);

describe("guias", () => {
  it("todo CRM que conecta por token tem os dois vídeos no projeto", () => {
    for (const p of CRM_PROVIDERS.filter((x) => x.auth === "token")) {
      for (const onde of ["configuracoes", "primeiros-passos"] as const) {
        const g = guiaDoCrm(p.id, onde);
        expect(g, `${p.id} ${onde}`).not.toBeNull();
        expect(noDisco(g!.video), g!.video).toBe(true);
        expect(noDisco(g!.capa), g!.capa).toBe(true);
      }
    }
  });

  it("Bling, Omie e Tiny têm vídeo; o Salesforce e um sistema de fora não", () => {
    for (const s of ["bling", "omie", "tiny"]) {
      const g = guiaDoSistema(s);
      expect(noDisco(g!.video), s).toBe(true);
      expect(noDisco(g!.capa), s).toBe(true);
    }
    expect(guiaDoSistema("outro")).toBeNull();
    expect(guiaDoSistema(null)).toBeNull();
    expect(guiaDoCrm("salesforce", "configuracoes")).toBeNull();
  });

  it("o título usa o artigo certo", () => {
    expect(guiaDoCrm("kommo", "configuracoes")!.titulo).toBe("Como conectar a Kommo");
    expect(guiaDoSistema("bling")!.titulo).toBe("Como conectar o Bling");
  });

  it("cada forma de conectar o canal tem o seu guia", () => {
    const esperado = {
      zernio: ["canal-zernio", "Como conectar o WhatsApp pela Zernio"],
      meta_official: ["canal-meta", "Como conectar o WhatsApp pela API oficial da Meta"],
      evolution: ["canal-evolution", "Como conectar o WhatsApp pela Evolution"],
    } as const;
    for (const [forma, [id, titulo]] of Object.entries(esperado)) {
      const g = guiaDoCanal(forma);
      expect(g, forma).toEqual({ id, titulo, video: `/guias/guia-${id}.mp4`, capa: `/guias/guia-${id}.jpg` });
    }
  });

  it("outra forma, nada e nome do protótipo não têm guia do canal", () => {
    for (const x of ["whatsapp_cloud", "meta", "", null, undefined, "toString", "__proto__"]) {
      expect(guiaDoCanal(x), String(x)).toBeNull();
    }
  });

  it("as três formas do canal têm o vídeo e a capa no projeto", () => {
    for (const forma of ["zernio", "meta_official", "evolution"]) {
      const g = guiaDoCanal(forma)!;
      expect(noDisco(g.video), g.video).toBe(true);
      expect(noDisco(g.capa), g.capa).toBe(true);
    }
  });
});
