import { describe, expect, it } from "vitest";
import {
  caminhoDoGuia, canaisAtivos, guiaDoEndereco, pendenciaDaConta, statusDoCanal, textosDaPendencia, type ContaParaStatus,
} from "./channelStatus";

/** Só os campos que o helper lê — o resto da conta não interessa ao status. */
const conta = (estado: string, extra: Partial<ContaParaStatus> = {}): ContaParaStatus => ({
  estado,
  is_active: true,
  channel: "whatsapp",
  ...extra,
});

describe("statusDoCanal", () => {
  it("é 'conectado' com uma conta conectada", () => {
    expect(statusDoCanal([conta("conectada")]).estado).toBe("conectado");
  });

  it("é 'aguardando_pareamento' com a Evolution em connecting (o bug do print)", () => {
    const status = statusDoCanal([conta("aguardando")]);

    expect(status.estado).toBe("aguardando_pareamento");
    expect(status.label).toBe("Aguardando pareamento");
    expect(status.detalhe).toContain("Configurações > Canais");
    expect(status.detalhe).not.toContain("Integrações");
  });

  it("basta um número conectado entre vários", () => {
    expect(statusDoCanal([conta("aguardando"), conta("conectada"), conta("desconectada")]).estado).toBe("conectado");
  });

  it("conta desligada não conta, nem quando o provedor diz conectada", () => {
    expect(statusDoCanal([conta("conectada", { is_active: false })]).estado).toBe("nao_conectado");
    expect(statusDoCanal([conta("conectada", { is_active: false }), conta("aguardando")]).estado).toBe(
      "aguardando_pareamento",
    );
  });

  it("é 'nao_conectado' quando nada foi configurado", () => {
    expect(statusDoCanal(null).estado).toBe("nao_conectado");
    expect(statusDoCanal([]).label).toBe("Não conectado");
  });
});

describe("canaisAtivos", () => {
  it("retorna só whatsapp com Evolution pareada", () => {
    expect(canaisAtivos([conta("conectada")])).toEqual(["whatsapp"]);
  });

  it("não retorna nada com Evolution em connecting", () => {
    expect(canaisAtivos([conta("aguardando")])).toEqual([]);
  });

  it("retorna os canais das contas Zernio efetivamente conectadas, sem repetir", () => {
    const canais = canaisAtivos([
      conta("conectada", { channel: "instagram" }),
      conta("aguardando", { channel: "reddit" }),
      conta("conectada", { channel: "whatsapp" }),
      conta("conectada", { channel: "whatsapp" }),
    ]);
    expect(canais.sort()).toEqual(["instagram", "whatsapp"]);
  });

  it("ignora contas desligadas", () => {
    expect(canaisAtivos([conta("conectada", { channel: "instagram", is_active: false })])).toEqual([]);
  });
});

describe("o que falta em cada jeito de conectar (pendência)", () => {
  it("API oficial sem o webhook confirmado: o topo diz o passo que falta, não 'pareamento'", () => {
    const status = statusDoCanal([conta("aguardando", { id: "c1", provider: "meta_official" })]);
    expect(status.estado).toBe("aguardando_pareamento");
    expect(status.label).toBe("Falta 1 passo: o webhook na Meta");
    expect(status.detalhe).toContain("a Meta ainda não confirmou o webhook");
    expect(status.pendencia).toEqual({ tipo: "webhook_meta", contaId: "c1" });
  });

  it("Evolution: sem ler o QR é 'Falta ler o QR Code'; o celular que desconectou é 'O WhatsApp desconectou'", () => {
    expect(statusDoCanal([conta("aguardando", { provider: "evolution", evolution_config_id: "e1" })]).pendencia).toMatchObject({
      tipo: "qr_evolution",
      configId: "e1",
    });
    const caiu = statusDoCanal([conta("desconectada", { provider: "evolution", evolution_config_id: "e1" })]);
    expect(caiu.label).toBe("O WhatsApp desconectou");
    expect(caiu.pendencia?.tipo).toBe("evolution_caiu");
  });

  it("Zernio com a chave salva e nenhuma conta: 'Falta conectar um canal'", () => {
    const status = statusDoCanal([], { zernioConfigurada: true });
    expect(status.estado).toBe("nao_conectado");
    expect(status.label).toBe("Falta conectar um canal");
    expect(status.pendencia).toEqual({ tipo: "zernio_sem_canal" });
  });

  it("conta da Zernio que pede login de novo não conta como conectada", () => {
    const contas = [conta("conectada", { provider: "zernio", zernio_account_id: "z1", channel: "whatsapp" })];
    const status = statusDoCanal(contas, { zernioPedeLogin: new Set(["z1"]) });
    expect(status.estado).toBe("aguardando_pareamento");
    expect(status.label).toBe("O WhatsApp precisa entrar de novo");
    expect(status.pendencia).toMatchObject({ tipo: "zernio_login", plataforma: "whatsapp" });
    // Sem o pedido da Zernio, a mesma conta segue conectada.
    expect(statusDoCanal(contas).estado).toBe("conectado");
  });

  it("um número conectado basta: a pendência de outro número fica na linha dele, não no topo", () => {
    const status = statusDoCanal([conta("conectada", { provider: "evolution" }), conta("aguardando", { provider: "meta_official" })]);
    expect(status.estado).toBe("conectado");
    expect(status.pendencia).toBeUndefined();
  });

  it("pendenciaDaConta: conta desligada ou conectada não tem pendência", () => {
    expect(pendenciaDaConta(conta("aguardando", { provider: "meta_official", is_active: false }))).toBeNull();
    expect(pendenciaDaConta(conta("conectada", { provider: "meta_official" }))).toBeNull();
  });

  it("cada pendência tem o texto da linha e o do botão que resolve", () => {
    expect(textosDaPendencia({ tipo: "webhook_meta" })).toMatchObject({ linha: "Falta o webhook na Meta", acao: "Terminar a conexão" });
    expect(textosDaPendencia({ tipo: "qr_evolution" }).acao).toBe("Mostrar o QR Code");
    expect(textosDaPendencia({ tipo: "evolution_caiu" }).acao).toBe("Reconectar pelo QR Code");
    expect(textosDaPendencia({ tipo: "zernio_login", plataforma: "instagram" }).rotulo).toBe("O Instagram precisa entrar de novo");
    expect(textosDaPendencia({ tipo: "zernio_sem_canal" }).acao).toBe("Conectar um canal");
  });
});

describe("o endereço do guia", () => {
  it("leva a Configurações › Canais no guia que resolve a pendência", () => {
    expect(caminhoDoGuia(undefined)).toBe("/settings/canais?guia=escolher");
    expect(caminhoDoGuia({ tipo: "webhook_meta" })).toBe("/settings/canais?guia=meta_official");
    expect(caminhoDoGuia({ tipo: "evolution_caiu", configId: "e1" })).toBe("/settings/canais?guia=evolution&instancia=e1");
    expect(caminhoDoGuia({ tipo: "zernio_sem_canal" })).toBe("/settings/canais?guia=zernio");
  });

  it("lê de volta o guia do endereço; valor desconhecido é nenhum guia", () => {
    expect(guiaDoEndereco("?guia=evolution&instancia=e1")).toEqual({ guia: "evolution", instancia: "e1" });
    expect(guiaDoEndereco("guia=meta_official")).toEqual({ guia: "meta_official", instancia: null });
    expect(guiaDoEndereco("?guia=outro")).toBeNull();
    expect(guiaDoEndereco("")).toBeNull();
  });
});
