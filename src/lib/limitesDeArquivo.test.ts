// Os limites da tela são os mesmos dos buckets da migration 20261120180000.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LIMITE_ANEXO_DO_WHATSAPP, LIMITE_FOTO_DE_PERFIL, LIMITE_GRAVACAO_DE_VOZ, MSG_ANEXO_GRANDE, MSG_ARQUIVO_GRANDE_DEMAIS,
  MSG_FOTO_INVALIDA, TIPOS_FOTO_DE_PERFIL, arquivoGrandeDemais, conferirAnexoDoWhatsapp, conferirFotoDePerfil,
} from "./limitesDeArquivo";

const MB = 1024 * 1024;

describe("conferirFotoDePerfil", () => {
  it("aceita PNG, JPG, WebP e GIF de até 5 MB", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp", "image/gif"]) {
      expect(conferirFotoDePerfil({ type, size: 5 * MB })).toBeNull();
    }
  });

  it("recusa foto acima de 5 MB", () => {
    expect(conferirFotoDePerfil({ type: "image/png", size: 5 * MB + 1 })).toBe(MSG_FOTO_INVALIDA);
  });

  it("recusa outro tipo, mesmo pequeno", () => {
    for (const type of ["image/svg+xml", "image/heic", "application/pdf", "text/html", ""]) {
      expect(conferirFotoDePerfil({ type, size: 10 })).toBe(MSG_FOTO_INVALIDA);
    }
  });

  it("a frase é a da spec", () => {
    expect(MSG_FOTO_INVALIDA).toBe("A foto precisa ser PNG, JPG, WebP ou GIF, de até 5 MB.");
  });
});

describe("conferirAnexoDoWhatsapp", () => {
  it("aceita qualquer tipo até 100 MB", () => {
    expect(conferirAnexoDoWhatsapp({ type: "video/mp4", size: 100 * MB })).toBeNull();
    expect(conferirAnexoDoWhatsapp({ type: "", size: 1 })).toBeNull();
  });

  it("recusa acima de 100 MB, com a frase da spec", () => {
    expect(conferirAnexoDoWhatsapp({ type: "video/mp4", size: 100 * MB + 1 })).toBe(MSG_ANEXO_GRANDE);
    expect(MSG_ANEXO_GRANDE).toBe("O arquivo passa de 100 MB, o limite do WhatsApp.");
  });
});

// O limite global do Storage pode ser menor que o da pasta: o envio cai por tamanho.
describe("arquivoGrandeDemais", () => {
  it("reconhece a recusa por tamanho do Storage", () => {
    expect(arquivoGrandeDemais({ status: 413, message: "Payload too large" })).toBe(true);
    expect(arquivoGrandeDemais({ status: 400, statusCode: "413", message: "x" })).toBe(true);
    expect(arquivoGrandeDemais(new Error("The object exceeded the maximum allowed size"))).toBe(true);
  });

  it("não confunde com outro erro", () => {
    expect(arquivoGrandeDemais({ status: 403, statusCode: "403", message: "new row violates row-level security policy" })).toBe(false);
    expect(arquivoGrandeDemais(new Error("Failed to fetch"))).toBe(false);
    expect(arquivoGrandeDemais(null)).toBe(false);
    expect(arquivoGrandeDemais("413")).toBe(false);
  });

  it("a frase é curta e em português", () => {
    expect(MSG_ARQUIVO_GRANDE_DEMAIS).toBe("O arquivo é grande demais para enviar.");
  });
});

describe("limites iguais aos da migration", () => {
  const sql = readFileSync(resolve(__dirname, "../../supabase/migrations/20261120180000_seguranca_do_banco.sql"), "utf8");

  it("avatars, whatsapp-media e voice-recordings", () => {
    expect(LIMITE_FOTO_DE_PERFIL).toBe(5242880);
    expect(LIMITE_ANEXO_DO_WHATSAPP).toBe(104857600);
    expect(LIMITE_GRAVACAO_DE_VOZ).toBe(52428800);
    const tipos = TIPOS_FOTO_DE_PERFIL.map((t) => `'${t}'`).join(",");
    expect(sql).toContain(`('avatars', 'avatars', true, ${LIMITE_FOTO_DE_PERFIL}, array[${tipos}])`);
    expect(sql).toContain(`('whatsapp-media', 'whatsapp-media', false, ${LIMITE_ANEXO_DO_WHATSAPP}, null)`);
    expect(sql).toContain(`('voice-recordings', 'voice-recordings', false, ${LIMITE_GRAVACAO_DE_VOZ}, array[`);
  });
});
