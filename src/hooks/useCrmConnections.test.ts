import { describe, expect, it } from "vitest";
import { CRM_PROVIDERS, type CrmProvider } from "@/hooks/useCrmConnections";

const chaveDe = (id: CrmProvider) => CRM_PROVIDERS.find((p) => p.id === id)?.chave;

describe("o link da chave de cada CRM", () => {
  it("Pipedrive e Agendor abrem direto a tela da chave", () => {
    expect(chaveDe("pipedrive")).toEqual({ url: "https://app.pipedrive.com/settings/api", direto: true });
    expect(chaveDe("agendor")).toEqual({ url: "https://web.agendor.com.br/sistema/integracoes/", direto: true });
  });

  it("HubSpot, RD Station CRM e Kommo abrem a ajuda oficial; HubSpot e Kommo em inglês", () => {
    expect(chaveDe("hubspot")).toEqual({
      url: "https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys", direto: false, ingles: true,
    });
    expect(chaveDe("rdstation")).toEqual({ url: "https://ajuda.rdstation.com/s/article/Gerar-e-visualizar-Token", direto: false });
    expect(chaveDe("kommo")).toEqual({ url: "https://developers.kommo.com/docs/long-lived-token", direto: false, ingles: true });
  });

  it("o Salesforce fica sem link (o app conectado do texto não se cria mais)", () => {
    expect(chaveDe("salesforce")).toBeUndefined();
  });

  it("todo link é https e de um domínio do próprio sistema", () => {
    const dominios: Partial<Record<CrmProvider, RegExp>> = {
      hubspot: /\.hubspot\.com$/, pipedrive: /\.pipedrive\.com$/, rdstation: /\.rdstation\.com$/,
      agendor: /\.agendor\.com\.br$/, kommo: /\.kommo\.com$/,
    };
    for (const p of CRM_PROVIDERS) {
      if (!p.chave) continue;
      const url = new URL(p.chave.url);
      expect(url.protocol).toBe("https:");
      expect(url.hostname).toMatch(dominios[p.id]!);
    }
  });
});
