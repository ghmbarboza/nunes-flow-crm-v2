import { afterEach, describe, expect, it } from "vitest";
import {
  ALVOS, alvoDaAba, alvoDaConversa, alvoDaMensagem, alvoDoDock, alvoDoMenu, roteiroDeIrParaTela, seletorDoAlvo,
} from "@/lib/assistente/roteiro";
import type { Passo, PassoIr, Roteiro, RoteiroDeIrParaTela } from "@/lib/assistente/roteiro";
import { TELAS_DO_APP, telaPorId } from "../../../../supabase/functions/_shared/assistente/telas.ts";
import { ATRIBUTO_DO_ALVO, acharAlvoDoPasso, alvosConhecidos, conferirRoteiro, ehAlvoPermitido, eventoDaPessoa } from "./alvos";

/** Um elemento com tamanho (o jsdom não tem layout: sem isso, nada é visível). */
function noDom(tag: string, attrs: Record<string, string>, visivel = true): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  const lado = visivel ? 40 : 0;
  el.getBoundingClientRect = () =>
    ({ left: 10, top: 10, right: 10 + lado, bottom: 10 + lado, width: lado, height: lado, x: 10, y: 10, toJSON() {} }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

const sel = seletorDoAlvo;
const roteiro = (passos: Passo[]): Roteiro => ({ caminho: "fato", fato: { titulo: "t", texto: "x", pergunta: null, aviso: null }, passos });

afterEach(() => {
  document.body.innerHTML = "";
});

describe("ehAlvoPermitido", () => {
  it("aceita só nome de ALVOS ou prefixo conhecido com id", () => {
    expect(ehAlvoPermitido(noDom("button", { [ATRIBUTO_DO_ALVO]: ALVOS.abaIa }))).toBe(true);
    expect(ehAlvoPermitido(noDom("button", { [ATRIBUTO_DO_ALVO]: alvoDaConversa("c-1_a") }))).toBe(true);
    expect(ehAlvoPermitido(noDom("button", { [ATRIBUTO_DO_ALVO]: "whatsapp-conversa-" }))).toBe(false);
    expect(ehAlvoPermitido(noDom("button", { [ATRIBUTO_DO_ALVO]: 'whatsapp-conversa-"x' }))).toBe(false);
    expect(ehAlvoPermitido(noDom("button", { [ATRIBUTO_DO_ALVO]: "botao-de-apagar" }))).toBe(false);
    expect(ehAlvoPermitido(noDom("button", { [ATRIBUTO_DO_ALVO]: "" }))).toBe(false);
    expect(ehAlvoPermitido(noDom("button", { id: "menu-configuracoes" }))).toBe(false);
    expect(ehAlvoPermitido(null)).toBe(false);
  });

  it("menu, dock e aba: só com o sufixo do catálogo", () => {
    const permitido = (nome: string) => ehAlvoPermitido(noDom("a", { [ATRIBUTO_DO_ALVO]: nome }));
    for (const tela of TELAS_DO_APP) {
      if (tela.aba) expect(permitido(alvoDaAba(tela.aba)), tela.id).toBe(true);
      else {
        expect(permitido(alvoDoMenu(tela.id)), tela.id).toBe(true);
        expect(permitido(alvoDoDock(tela.id)), tela.id).toBe(true);
      }
    }
    for (const nome of [
      "menu-sair", "dock-sair", "menu-", "dock-", "config-aba-", "config-aba-seguranca", "config-aba-contatos",
      "menu-ia", "menu-config-ia", "dock-general", "menu-Contatos", "menu-contatos-x",
    ]) {
      expect(permitido(nome), nome).toBe(false);
    }
    // Os nomes de ALVOS continuam valendo (o "Mais" do dock e as abas da tela de IA, por exemplo).
    for (const nome of Object.values(ALVOS)) expect(permitido(nome), nome).toBe(true);
  });

  it("não olha os pais", () => {
    const pai = noDom("div", { [ATRIBUTO_DO_ALVO]: ALVOS.abaIa });
    const filho = document.createElement("span");
    pai.appendChild(filho);
    expect(ehAlvoPermitido(filho)).toBe(false);
  });
});

describe("alvosConhecidos", () => {
  it("só seletores de seletorDoAlvo com nome conhecido, e a lista não pode ser vazia", () => {
    expect(alvosConhecidos([sel(ALVOS.menuConfiguracoes), sel(ALVOS.dockConfiguracoes)])).toBe(true);
    expect(alvosConhecidos([sel(alvoDaMensagem("m1"))])).toBe(true);
    expect(alvosConhecidos([])).toBe(false);
    expect(alvosConhecidos(["dock-mais"])).toBe(false);
    expect(alvosConhecidos(["#menu-configuracoes"])).toBe(false);
    expect(alvosConhecidos([sel("apagar-tudo")])).toBe(false);
    expect(alvosConhecidos([sel(ALVOS.abaIa), "button"])).toBe(false);
  });
});

describe("conferirRoteiro", () => {
  it("recusa um alvo desconhecido no passo em que ele está", () => {
    const r = conferirRoteiro(
      roteiro([
        { tipo: "clicar", alvos: [sel(ALVOS.abaIa)] },
        { tipo: "legenda", texto: "oi", pausaMs: 10 },
        { tipo: "clicar", alvos: [sel("botao-de-apagar")] },
      ]),
      "admin",
    );
    expect(r).toEqual({ ok: false, passo: 2, alvos: [sel("botao-de-apagar")] });
  });

  it.each([
    ["clicar", ALVOS.aplicarNoCampo],
    ["clicar", ALVOS.salvarFato],
    ["passar", ALVOS.aplicarNoCampo],
    ["ir", ALVOS.salvarFato],
  ])("recusa o roteiro inteiro com um %s em %s (alvo que grava)", (tipo, nome) => {
    const passo = (tipo === "ir"
      ? { tipo, rota: "/settings", alvos: [sel(nome)] }
      : tipo === "passar"
        ? { tipo, alvos: [sel(nome)], pausaMs: 10 }
        : { tipo, alvos: [sel(nome)] }) as Passo;
    const r = conferirRoteiro(roteiro([{ tipo: "clicar", alvos: [sel(ALVOS.abaIa)] }, passo]), "admin");
    expect(r).toEqual({ ok: false, passo: 1, alvos: [sel(nome)] });
  });

  it("aceita o que grava só no pararNoAplicar", () => {
    const r = conferirRoteiro(
      roteiro([
        { tipo: "clicar", alvos: [sel(ALVOS.abaIa)] },
        { tipo: "pararNoAplicar", alvos: [sel(ALVOS.salvarFato)], propostaId: null },
      ]),
      "admin",
    );
    expect(r).toEqual({ ok: true });
  });

  it("recusa o roteiro de membro que não é irParaTela, antes do primeiro passo", () => {
    const r = conferirRoteiro(roteiro([{ tipo: "clicar", alvos: [sel(ALVOS.abaIa)] }]), "membro");
    expect(r).toEqual({ ok: false, passo: 0, alvos: [] });
  });
});

describe("conferirRoteiro: o irParaTela do membro", () => {
  const irPara = (tela: string, passos: Passo[]) => ({ caminho: "irParaTela", tela, passos }) as RoteiroDeIrParaTela;
  const ir = (rota: string, ...nomes: string[]): PassoIr => ({ tipo: "ir", rota, alvos: nomes.map(sel) });

  it("aceita o roteiro de toda área que o membro vê", () => {
    for (const tela of TELAS_DO_APP.filter((t) => !t.soAdmin)) {
      expect(conferirRoteiro(roteiroDeIrParaTela(tela), "membro"), tela.id).toEqual({ ok: true });
    }
  });

  it("recusa tela só de administrador, tela fora do catálogo e outro caminho", () => {
    expect(conferirRoteiro(roteiroDeIrParaTela(telaPorId("config-ia")!), "membro")).toEqual({ ok: false, passo: 0, alvos: [] });
    expect(conferirRoteiro(roteiroDeIrParaTela(telaPorId("configuracoes")!), "membro")).toEqual({ ok: false, passo: 0, alvos: [] });
    expect(conferirRoteiro(irPara("sair", [ir("/contacts", alvoDoMenu("contatos"))]), "membro")).toEqual({ ok: false, passo: 0, alvos: [] });
    const comoFato = { ...roteiroDeIrParaTela(telaPorId("contatos")!), caminho: "fato" } as unknown as Roteiro;
    expect(conferirRoteiro(comoFato, "membro")).toEqual({ ok: false, passo: 0, alvos: [] });
  });

  it("todo passo é ir", () => {
    // Com a rota e o alvo certos, para só o tipo decidir.
    const clicar = { tipo: "clicar", rota: "/contacts", alvos: [sel(alvoDoMenu("contatos"))] } as unknown as Passo;
    const r = irPara("contatos", [ir("/contacts", alvoDoMenu("contatos")), clicar]);
    expect(conferirRoteiro(r, "membro")).toEqual({ ok: false, passo: 1, alvos: [sel(alvoDoMenu("contatos"))] });
    for (const tipo of ["passar", "selecionar", "marcarMensagem", "pararNoAplicar"]) {
      const outro = { tipo, rota: "/contacts", alvos: [sel(alvoDoMenu("contatos"))], pausaMs: 10 } as unknown as Passo;
      expect(conferirRoteiro(irPara("contatos", [outro]), "membro"), tipo).toMatchObject({ ok: false, passo: 0 });
    }
    expect(conferirRoteiro(irPara("contatos", [{ tipo: "legenda", texto: "oi", pausaMs: 10 }]), "membro")).toMatchObject({ ok: false, passo: 0 });
    // O administrador segue como hoje: o mesmo roteiro passa.
    expect(conferirRoteiro(r, "admin")).toEqual({ ok: true });
  });

  it("os alvos são só de menu, dock e aba do catálogo", () => {
    for (const nome of [ALVOS.dockMais, ALVOS.abaPersonalidade, ALVOS.campoPrompt, alvoDaConversa("c1")]) {
      const r = irPara("contatos", [ir("/contacts", alvoDoMenu("contatos")), ir("/contacts", nome)]);
      expect(conferirRoteiro(r, "membro"), nome).toEqual({ ok: false, passo: 1, alvos: [sel(nome)] });
    }
    expect(conferirRoteiro(irPara("contatos", [ir("/contacts", "menu-sair")]), "membro")).toMatchObject({ ok: false, passo: 0 });
    expect(conferirRoteiro(irPara("contatos", [ir("/contacts")]), "membro")).toMatchObject({ ok: false, passo: 0 });
  });

  it("a rota de cada passo é a da tela; /settings só vale quando a tela é uma aba", () => {
    // Mudou de propósito: numa área, um passo por /settings levaria o membro a Configurações.
    expect(conferirRoteiro(irPara("contatos", [ir("/settings", alvoDoMenu("contatos")), ir("/contacts", alvoDoMenu("contatos"))]), "membro"))
      .toEqual({ ok: false, passo: 0, alvos: [sel(alvoDoMenu("contatos"))] });
    expect(conferirRoteiro(irPara("contatos", [ir("/contacts", alvoDoMenu("contatos"))]), "membro")).toEqual({ ok: true });
    for (const rota of ["/deals", "/contacts/1", "/contacts?apagar=1", "/settings", "/settings/ia", "https://fora.com/contacts"]) {
      const r = irPara("contatos", [ir(rota, alvoDoMenu("contatos"))]);
      expect(conferirRoteiro(r, "membro"), rota).toEqual({ ok: false, passo: 0, alvos: [sel(alvoDoMenu("contatos"))] });
    }
  });
});

describe("acharAlvoDoPasso", () => {
  it("vale o primeiro visível, na ordem de preferência", () => {
    noDom("a", { [ATRIBUTO_DO_ALVO]: ALVOS.menuConfiguracoes }, false);
    const dock = noDom("a", { [ATRIBUTO_DO_ALVO]: ALVOS.dockConfiguracoes });
    expect(acharAlvoDoPasso([sel(ALVOS.menuConfiguracoes), sel(ALVOS.dockConfiguracoes)])).toBe(dock);
  });

  it("achado sem o atributo conta como se não existisse", () => {
    noDom("a", { id: "menu-configuracoes" });
    expect(acharAlvoDoPasso(["menu-configuracoes"])).toBeNull();
    const certo = noDom("a", { [ATRIBUTO_DO_ALVO]: ALVOS.dockConfiguracoes });
    expect(acharAlvoDoPasso(["menu-configuracoes", sel(ALVOS.dockConfiguracoes)])).toBe(certo);
  });

  it("com dois elementos iguais, vale o primeiro visível (no celular, a cópia do computador fica escondida antes)", () => {
    const nome = alvoDaMensagem("m1");
    noDom("div", { [ATRIBUTO_DO_ALVO]: nome }, false);
    const doCelular = noDom("div", { [ATRIBUTO_DO_ALVO]: nome });
    expect(acharAlvoDoPasso([sel(nome)])).toBe(doCelular);
  });

  it("com dois elementos iguais e nenhum visível, dá null", () => {
    const nome = alvoDaMensagem("m1");
    noDom("div", { [ATRIBUTO_DO_ALVO]: nome }, false);
    noDom("div", { [ATRIBUTO_DO_ALVO]: nome }, false);
    expect(acharAlvoDoPasso([sel(nome)])).toBeNull();
  });

  it("lista vazia ou nada na tela dá null", () => {
    expect(acharAlvoDoPasso([])).toBeNull();
    expect(acharAlvoDoPasso([sel(ALVOS.abaIa)])).toBeNull();
  });
});

describe("eventoDaPessoa", () => {
  it("evento de script não é da pessoa", () => {
    expect(eventoDaPessoa(new MouseEvent("pointerdown"))).toBe(false);
  });
});
