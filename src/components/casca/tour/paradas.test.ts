import { afterEach, describe, expect, it } from "vitest";
import {
  PARADAS, acaoDoCanalNoFim, paradaDoElemento, paradasDoTour, primeiroAlvoVisivel, textoDaParada, textoDoFimComCanal,
} from "./paradas";
import type { PendenciaDoCanal } from "@/lib/channelStatus";
import { AREAS } from "../areas";
import { montarModelo, OBJETIVOS, type AreaDoModelo, type MenuDoModelo } from "@/lib/modeloDoCRM";

function caixa(id: string, largura: number) {
  const el = document.createElement("a");
  el.id = id;
  el.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: largura, bottom: largura ? 40 : 0, width: largura, height: largura ? 40 : 0, x: 0, y: 0, toJSON() {} }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("paradas do tour", () => {
  it("o admin vê 10 paradas, com Configurações e Integrações", () => {
    const admin = paradasDoTour("admin");
    expect(admin).toHaveLength(10);
    expect(admin.map((p) => p.rotulo)).toEqual([
      "O menu",
      "Dashboard",
      "Negócios",
      "Contatos",
      "Tarefas",
      "WhatsApp",
      "Configurações",
      "Integrações",
      "Sua conta",
      "Pronto",
    ]);
  });

  it("quem é da equipe vê 8, sem Configurações", () => {
    const membro = paradasDoTour("membro");
    expect(membro).toHaveLength(8);
    expect(membro.some((p) => p.id === "configuracoes")).toBe(false);
    expect(membro.some((p) => p.id === "integracoes")).toBe(false);
    expect(membro.at(-1)?.fim).toBe(true);
  });

  it("o texto do WhatsApp leva o nome da atendente sem supor o gênero (sem nome, fala da IA)", () => {
    const whatsapp = PARADAS.find((p) => p.id === "whatsapp")!;
    expect(textoDaParada(whatsapp, "Bia")).toContain("Bia responde por você");
    expect(textoDaParada(whatsapp, "Bia")).not.toMatch(/\b(da|do) Bia\b/);
    expect(textoDaParada(whatsapp, null)).toContain("A IA responde por você");
    expect(textoDaParada(whatsapp, "  ")).toContain("A IA responde por você");
  });

  it("a parada Sua conta não manda clicar num botão que ainda não existe", () => {
    const conta = PARADAS.find((p) => p.id === "conta")!;
    expect(textoDaParada(conta, null)).toContain("é no menu da sua conta que você vê o tour de novo.");
    // No computador, a conta e o sino moram no pé do menu; no celular, no topo.
    expect(conta.alvos).toEqual(["lado-conta", "topo"]);
  });

  it("nenhum texto tem travessão", () => {
    for (const p of PARADAS) expect(textoDaParada(p, "Bia")).not.toMatch(/—/);
  });

  it("as áreas abrem a rota delas e apontam para menu, dock e Mais", () => {
    const contatos = PARADAS.find((p) => p.id === "contatos")!;
    expect(contatos.rota).toBe("/contacts");
    expect(contatos.alvos).toEqual(["menu-contatos", "dock-contatos", "dock-mais"]);
    expect(PARADAS.find((p) => p.id === "dashboard")!.rota).toBe("/dashboard");
  });

  it("o alvo é o primeiro visível da lista", () => {
    caixa("menu-tarefas", 0); // escondido (o menu no celular)
    caixa("dock-tarefas", 0); // não existe no dock
    const mais = caixa("dock-mais", 60);
    expect(primeiroAlvoVisivel(["menu-tarefas", "dock-tarefas", "dock-mais"])).toBe(mais);

    const menu = caixa("menu-contatos", 224);
    caixa("dock-contatos", 60);
    expect(primeiroAlvoVisivel(["menu-contatos", "dock-contatos", "dock-mais"])).toBe(menu);
    expect(primeiroAlvoVisivel(["nao-existe"])).toBeNull();
  });

  it("clicar dentro de um item leva à parada dele", () => {
    const item = caixa("menu-negocios", 224);
    const dentro = document.createElement("span");
    item.appendChild(dentro);
    const lista = paradasDoTour("admin");
    expect(paradaDoElemento(dentro, lista)).toBe(lista.findIndex((p) => p.id === "negocios"));
    expect(paradaDoElemento(caixa("dock-mais", 60), lista)).toBe(-1);
    expect(paradaDoElemento(caixa("menu-configuracoes", 224), paradasDoTour("membro"))).toBe(-1);
  });

  describe("a parada Integrações e o sistema da empresa (resposta do onboarding)", () => {
    it("todo admin vê Integrações logo depois de Configurações (10 paradas)", () => {
      const lista = paradasDoTour("admin");
      expect(lista).toHaveLength(10);
      const ids = lista.map((p) => p.id);
      expect(ids.indexOf("integracoes")).toBe(ids.indexOf("configuracoes") + 1);
      const integracoes = lista.find((p) => p.id === "integracoes")!;
      expect(integracoes.rota).toBe("/settings/integrations");
      expect(integracoes.alvos[0]).toBe("integracoes-ferramentas");
      expect(integracoes.alvos).toEqual(expect.arrayContaining(["menu-configuracoes", "dock-configuracoes", "dock-mais"]));
    });

    it("sem sistema a conectar, Integrações tem o texto geral e o fim não fala de convite", () => {
      const integracoes = PARADAS.find((p) => p.id === "integracoes")!;
      const pronto = PARADAS.find((p) => p.id === "pronto")!;
      expect(textoDaParada(integracoes, null)).toBe("Aqui você conecta o WhatsApp, o e-mail, a agenda e os sistemas da empresa.");
      expect(textoDaParada(integracoes, "Bia", null)).toBe("Aqui você conecta o WhatsApp, o e-mail, a agenda e os sistemas da empresa.");
      expect(textoDaParada(pronto, null)).toBe("Tudo pronto. Se precisar de mim, estou aqui no canto, embaixo.");
    });

    it("o membro nunca vê Integrações (8 paradas)", () => {
      expect(paradasDoTour("membro")).toHaveLength(8);
      expect(paradasDoTour("membro").some((p) => p.id === "integracoes")).toBe(false);
    });

    it("os textos falam do sistema pelo nome (ou dos sistemas da empresa), sem travessão", () => {
      const integracoes = PARADAS.find((p) => p.id === "integracoes")!;
      const pronto = PARADAS.find((p) => p.id === "pronto")!;
      expect(textoDaParada(integracoes, null, { nome: "Bling" })).toBe("É aqui que o Bling se conecta ao Flow CRM. Quando o passeio acabar, eu te mostro como.");
      expect(textoDaParada(integracoes, null, { nome: null })).toBe("É aqui que os sistemas da empresa se conectam ao Flow CRM. Quando o passeio acabar, eu te mostro como.");
      expect(textoDaParada(pronto, null, { nome: "Bling" })).toBe("Tudo pronto. Agora vamos conectar o Bling: o convite está aqui no canto.");
      expect(textoDaParada(pronto, null, { nome: null })).toBe("Tudo pronto. Agora vamos conectar o sistema da empresa: o convite está aqui no canto.");
      expect(textoDaParada(pronto, null)).toBe("Tudo pronto. Se precisar de mim, estou aqui no canto, embaixo.");
      for (const p of PARADAS) expect(textoDaParada(p, "Bia", { nome: "Omie" })).not.toMatch(/—/);
    });
  });

  describe("o fim com o WhatsApp por conectar (só admin, com o status lido)", () => {
    const pronto = () => PARADAS.find((p) => p.id === "pronto")!;
    const SEM_NADA =
      "Tudo pronto. Falta só conectar o WhatsApp: sem ele, a sua atendente não recebe mensagens. Eu te levo lá e te guio em cada passo.";

    it("sem nada começado: falta conectar, e o botão é Conectar o WhatsApp", () => {
      expect(textoDaParada(pronto(), "Bia", null, { pendencia: null })).toBe(SEM_NADA);
      expect(textoDoFimComCanal(null)).toBe(SEM_NADA);
      expect(acaoDoCanalNoFim(null)).toBe("Conectar o WhatsApp");
    });

    it.each<[PendenciaDoCanal, string]>([
      [{ tipo: "webhook_meta" }, "Tudo pronto. O WhatsApp está quase lá: falta cadastrar o webhook na Meta. Leva uns 3 minutos, e eu te guio."],
      [{ tipo: "qr_evolution", configId: "cfg-1" }, "Tudo pronto. O número já está no servidor: falta ler o QR Code com o celular. Eu te levo lá."],
      [{ tipo: "evolution_caiu" }, "Tudo pronto. O número já está no servidor: falta ler o QR Code com o celular. Eu te levo lá."],
      [{ tipo: "zernio_login", plataforma: "whatsapp" }, "Tudo pronto. A chave da Zernio já está salva: falta entrar na conta do WhatsApp. Eu te levo lá."],
      [{ tipo: "zernio_sem_canal" }, "Tudo pronto. A chave da Zernio já está salva: falta entrar na conta do WhatsApp. Eu te levo lá."],
    ])("com a conexão no meio (%o): diz o que falta, e o botão é Terminar a conexão", (pendencia, texto) => {
      expect(textoDaParada(pronto(), "Bia", null, { pendencia })).toBe(texto);
      expect(acaoDoCanalNoFim(pendencia)).toBe("Terminar a conexão");
      expect(texto).not.toMatch(/—/);
    });

    it("o canal vem antes do convite do sistema", () => {
      expect(textoDaParada(pronto(), null, { nome: "Bling" }, { pendencia: null })).toBe(SEM_NADA);
    });

    it("sem o canal (conectado, membro ou o status chegando), o fim de sempre, com a variante do sistema", () => {
      expect(textoDaParada(pronto(), null, null, null)).toBe("Tudo pronto. Se precisar de mim, estou aqui no canto, embaixo.");
      expect(textoDaParada(pronto(), null, { nome: "Bling" }, null)).toBe(
        "Tudo pronto. Agora vamos conectar o Bling: o convite está aqui no canto.",
      );
    });

    it("as outras paradas não mudam com o canal", () => {
      for (const p of PARADAS.filter((x) => !x.fim)) {
        expect(textoDaParada(p, "Bia", null, { pendencia: null })).toBe(textoDaParada(p, "Bia"));
      }
    });
  });

  describe("com o modelo do CRM", () => {
    const produtos = montarModelo(["produtos"], "produtos");

    it("sem modelo, as paradas de hoje (o mesmo que sem passar nada)", () => {
      expect(paradasDoTour("admin", null)).toEqual(paradasDoTour("admin"));
      expect(paradasDoTour("membro", null)).toEqual(paradasDoTour("membro"));
      expect(paradasDoTour("admin", null)).toHaveLength(10);
      expect(paradasDoTour("membro", null)).toHaveLength(8);
      expect(paradasDoTour("admin", null).at(-1)?.rota).toBe("/dashboard");
    });

    it("o modelo de produtos (4 áreas e o Dashboard): 10 paradas para o admin, na ordem do Seu CRM", () => {
      expect(produtos.areas).toEqual(["dashboard", "produtos", "contatos", "negocios", "whatsapp"]);
      const admin = paradasDoTour("admin", produtos);
      expect(admin.map((p) => p.id)).toEqual([
        "menu",
        "dashboard",
        "produtos",
        "contatos",
        "negocios",
        "whatsapp",
        "configuracoes",
        "integracoes",
        "conta",
        "pronto",
      ]);
      expect(admin.map((p) => p.rotulo)).toEqual([
        "O menu",
        "Dashboard",
        "Produtos/Serviços",
        "Contatos",
        "Negócios",
        "WhatsApp",
        "Configurações",
        "Integrações",
        "Sua conta",
        "Pronto",
      ]);
    });

    it("o modelo de produtos: 8 paradas para quem é da equipe, sem Configurações nem Integrações", () => {
      const membro = paradasDoTour("membro", produtos);
      expect(membro.map((p) => p.id)).toEqual(["menu", "dashboard", "produtos", "contatos", "negocios", "whatsapp", "conta", "pronto"]);
    });

    it("o Dashboard e, além dele, as 5 primeiras áreas do modelo, na ordem (o Dashboard não ocupa vaga)", () => {
      const vender = montarModelo(["vender", "atender"], "vender");
      // O Dashboard e mais 6 áreas: entram ele e as 5 primeiras do modelo (a Agenda, sexta, fica de fora).
      expect(vender.areas).toHaveLength(7);
      expect(vender.areas.at(-1)).toBe("agenda");
      const ids = paradasDoTour("admin", vender).map((p) => p.id);
      expect(ids).toEqual([
        "menu",
        "dashboard",
        "negocios",
        "contatos",
        "empresas",
        "tarefas",
        "whatsapp",
        "configuracoes",
        "integracoes",
        "conta",
        "pronto",
      ]);
      expect(ids).toContain("whatsapp");
      expect(ids).not.toContain("agenda");
    });

    it("modelo gravado com a área que saiu do menu (lead-scoring): o tour pula a área", () => {
      const antigo = { areas: ["dashboard", "negocios", "lead-scoring", "contatos"], abre_em: "negocios" } as unknown as MenuDoModelo;
      const ids = paradasDoTour("membro", antigo).map((p) => p.id);
      expect(ids).toEqual(["menu", "dashboard", "negocios", "contatos", "conta", "pronto"]);
    });

    it("modelo gravado sem o Dashboard, com 6 áreas: o Dashboard e as 5 primeiras delas", () => {
      const seis = { areas: ["negocios", "contatos", "empresas", "tarefas", "whatsapp", "agenda"], abre_em: "negocios" } as MenuDoModelo;
      const ids = paradasDoTour("membro", seis).map((p) => p.id);
      expect(ids).toEqual(["menu", "dashboard", "negocios", "contatos", "empresas", "tarefas", "whatsapp", "conta", "pronto"]);
    });

    it("modelo gravado sem o Dashboard, ou com ele no fim: o tour começa pelo Dashboard, como o menu", () => {
      const sem = { areas: ["produtos", "contatos"], abre_em: "produtos" } as MenuDoModelo;
      expect(paradasDoTour("membro", sem).map((p) => p.id)).toEqual(["menu", "dashboard", "produtos", "contatos", "conta", "pronto"]);
      const noFim = { areas: ["negocios", "contatos", "dashboard"], abre_em: "negocios" } as MenuDoModelo;
      expect(paradasDoTour("membro", noFim).map((p) => p.id)).toEqual(["menu", "dashboard", "negocios", "contatos", "conta", "pronto"]);
    });

    it("a última parada leva à tela inicial do modelo", () => {
      const ultima = paradasDoTour("admin", produtos).at(-1)!;
      expect(ultima.fim).toBe(true);
      expect(ultima.rota).toBe("/products");
      expect(paradasDoTour("membro", montarModelo(["atender"], "atender")).at(-1)!.rota).toBe("/whatsapp");
      // O "Pronto" de sempre não muda.
      expect(PARADAS.find((p) => p.id === "pronto")!.rota).toBe("/dashboard");
    });

    it("área com texto próprio usa o de hoje; a sem texto usa a descrição da área", () => {
      const lista = paradasDoTour("admin", produtos);
      const doProduto = lista.find((p) => p.id === "produtos")!;
      expect(textoDaParada(doProduto, "Bia")).toBe(AREAS.find((a) => a.id === "produtos")!.descricao);
      expect(doProduto.rota).toBe("/products");
      expect(doProduto.alvos).toEqual(["menu-produtos", "dock-produtos", "dock-mais"]);
      expect(lista.find((p) => p.id === "contatos")).toBe(PARADAS.find((p) => p.id === "contatos"));
      expect(textoDaParada(lista.find((p) => p.id === "whatsapp")!, "Bia")).toContain("Bia responde por você");
    });

    it("todas as áreas do modelo têm parada, sem travessão", () => {
      const todas = OBJETIVOS.flatMap((o) => o.areas);
      for (const area of new Set<AreaDoModelo>(todas)) {
        const modelo: MenuDoModelo = { areas: [area], abre_em: area };
        const lista = paradasDoTour("admin", modelo);
        const parada = lista.find((p) => p.id === area)!;
        expect(parada).toBeDefined();
        expect(textoDaParada(parada, "Bia")).not.toMatch(/—/);
        expect(textoDaParada(parada, "Bia").length).toBeGreaterThan(0);
      }
    });

    it("área que o menu não reconhece fica de fora; sem nenhuma reconhecida, as paradas de hoje", () => {
      const estranho = { areas: ["nao-existe", "tarefas"], abre_em: "tarefas" } as unknown as MenuDoModelo;
      expect(paradasDoTour("membro", estranho).map((p) => p.id)).toEqual(["menu", "dashboard", "tarefas", "conta", "pronto"]);
      const vazio = { areas: ["nao-existe"], abre_em: "nao-existe" } as unknown as MenuDoModelo;
      expect(paradasDoTour("admin", vazio)).toEqual(paradasDoTour("admin"));
    });
  });
});
