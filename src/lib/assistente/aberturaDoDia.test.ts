import { afterEach, describe, expect, it, vi } from "vitest";
import { CELULAR_ATE } from "@/components/assistente/posicaoDoCanto";
import {
  DIAS_SEM_USO_PARA_DESLIGAR, LARGURA_MINIMA_DO_PAINEL, MARCA_VAZIA,
  aoAbrirSozinho, aoConviteNoDia, aoFechar, decidirAbertura, desligarAbertura, ehLinkDireto, gravarMarca, lerMarca,
  religarAbertura,
  type Abertura, type CtxAbertura, type MarcaDoDia, type MotivoDaAbertura,
} from "./aberturaDoDia";

const ONBOARDING = "2026-11-02";
const ONTEM = "2026-11-19";
const HOJE = "2026-11-20";
const AMANHA = "2026-11-21";
const ID = "3f2a9c1e-8b4d-4e6f-a1b2-c3d4e5f60718";
const ID2 = "9d8c7b6a-5f4e-4d3c-b2a1-0f9e8d7c6b5a";
const ID3 = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

const marca = (campos: Partial<MarcaDoDia> = {}): MarcaDoDia => ({ ...MARCA_VAZIA, ...campos });

/** O caso que abre o painel: computador, Dashboard, dia com coisa a fazer, tudo liberado. */
const ctx = (campos: Partial<CtxAbertura> = {}): CtxAbertura => ({
  hoje: HOJE, largura: 1280, rotaInicial: "/dashboard", buscaInicial: "", diaDoOnboarding: ONBOARDING,
  tourAtivo: false, tourVisto: true, conviteNaTela: false, naCasca: true, pendentes: 2, reunioesHoje: 0,
  marca: MARCA_VAZIA, ...campos,
});

const nada = (motivo: MotivoDaAbertura): Abertura => ({ modo: "nada", motivo });
const PAINEL: Abertura = { modo: "painel", motivo: "abre" };
const BALAO: Abertura = { modo: "balao", motivo: "tela_estreita" };

/** Cada regra que barra, sozinha, a partir do caso que abre. */
const REGRAS_QUE_BARRAM: [string, Partial<CtxAbertura>, MotivoDaAbertura][] = [
  ["com a abertura desligada pela pessoa", { marca: marca({ desligado: "pessoa" }) }, "desligado_pela_pessoa"],
  ["com a abertura desligada por falta de uso", { marca: marca({ desligado: "sem_uso", diasSemUso: 3 }) }, "desligado_sem_uso"],
  ["se já abriu hoje", { marca: marca({ ultimoDia: HOJE }) }, "ja_abriu_hoje"],
  ["no dia do onboarding", { diaDoOnboarding: HOJE }, "dia_do_onboarding"],
  ["com o onboarding num dia à frente (fuso ou relógio)", { diaDoOnboarding: AMANHA }, "dia_do_onboarding"],
  ["fora da casca", { naCasca: false }, "fora_da_casca"],
  ["com o tour ativo", { tourAtivo: true }, "tour"],
  ["com o tour ainda não visto", { tourVisto: false }, "tour"],
  ["com um convite do canto na tela", { conviteNaTela: true }, "convite_na_tela"],
  ["com o dia vazio", { pendentes: 0, reunioesHoje: 0 }, "dia_vazio"],
  ["com um id na rota", { rotaInicial: `/contacts/${ID}` }, "link_direto"],
  ["com uma conversa na busca", { rotaInicial: "/whatsapp", buscaInicial: `?conversa=${ID}` }, "link_direto"],
];

afterEach(() => {
  // Primeiro solta os mocks: com o localStorage barrado, o clear() lançaria.
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("constantes", () => {
  it("o painel abre de 900 px em diante: o corte do canto, um acima do celular", () => {
    expect(LARGURA_MINIMA_DO_PAINEL).toBe(CELULAR_ATE + 1);
    // A spec diz 900 px: mudou o corte do canto, alguém confere a spec.
    expect(LARGURA_MINIMA_DO_PAINEL).toBe(900);
  });

  it("desliga depois de 3 aberturas automáticas fechadas sem uso", () => {
    expect(DIAS_SEM_USO_PARA_DESLIGAR).toBe(3);
  });

  it("a MARCA_VAZIA é congelada e começa ligada, sem dia e sem conta", () => {
    expect(Object.isFrozen(MARCA_VAZIA)).toBe(true);
    expect(MARCA_VAZIA).toEqual({ ultimoDia: null, diasSemUso: 0, desligado: null });
  });
});

describe("decidirAbertura: cada regra", () => {
  it("abre o painel no caso comum", () => {
    expect(decidirAbertura(ctx())).toEqual(PAINEL);
  });

  it.each(REGRAS_QUE_BARRAM)("não abre %s", (_nome, campos, motivo) => {
    expect(decidirAbertura(ctx(campos))).toEqual(nada(motivo));
  });

  it("abre a partir do dia seguinte ao onboarding, e sem a data (conta como já passou)", () => {
    expect(decidirAbertura(ctx({ diaDoOnboarding: ONTEM }))).toEqual(PAINEL);
    expect(decidirAbertura(ctx({ diaDoOnboarding: null }))).toEqual(PAINEL);
  });

  it("uma vez por dia: abre no dia seguinte ao da última abertura", () => {
    expect(decidirAbertura(ctx({ marca: marca({ ultimoDia: ONTEM }) }))).toEqual(PAINEL);
  });

  it("dia só com reunião abre (para o Preparar), e dia só com pendência também", () => {
    expect(decidirAbertura(ctx({ pendentes: 0, reunioesHoje: 1 }))).toEqual(PAINEL);
    expect(decidirAbertura(ctx({ pendentes: 1, reunioesHoje: 0 }))).toEqual(PAINEL);
  });

  it("os filtros de Negócios trazem uuid no endereço e não são link direto: abre", () => {
    const busca = `?responsavel=${ID}&etapa=${ID2}&funil=${ID3}`;
    expect(decidirAbertura(ctx({ rotaInicial: "/deals", buscaInicial: busca }))).toEqual(PAINEL);
  });

  it("abaixo de 900 px vira o balão; de 900 px em diante, o painel", () => {
    expect(decidirAbertura(ctx({ largura: LARGURA_MINIMA_DO_PAINEL - 1 }))).toEqual(BALAO);
    expect(decidirAbertura(ctx({ largura: 390 }))).toEqual(BALAO);
    expect(decidirAbertura(ctx({ largura: LARGURA_MINIMA_DO_PAINEL }))).toEqual(PAINEL);
  });
});

describe("decidirAbertura: a primeira regra que bate decide, nesta ordem", () => {
  // Todas as regras batem. Cada degrau tira a regra que ganhou e mostra a seguinte:
  // trocar duas regras de lugar quebra um degrau.
  const TODAS = ctx({
    marca: marca({ ultimoDia: HOJE, desligado: "pessoa" }),
    diaDoOnboarding: HOJE,
    naCasca: false,
    tourAtivo: true,
    conviteNaTela: true,
    pendentes: 0,
    reunioesHoje: 0,
    rotaInicial: `/contacts/${ID}`,
    largura: 390,
  });
  const DEGRAUS: [string, Partial<CtxAbertura>, Abertura][] = [
    ["desligado ganha de todas, inclusive de já abriu hoje", {}, nada("desligado_pela_pessoa")],
    ["sem o desligado, já abriu hoje", { marca: marca({ ultimoDia: HOJE }) }, nada("ja_abriu_hoje")],
    ["sem a abertura de hoje, o dia do onboarding", { marca: marca({ ultimoDia: ONTEM }) }, nada("dia_do_onboarding")],
    ["depois do onboarding, fora da casca", { diaDoOnboarding: ONTEM }, nada("fora_da_casca")],
    ["na casca, o tour", { naCasca: true }, nada("tour")],
    ["sem o tour, o convite na tela", { tourAtivo: false }, nada("convite_na_tela")],
    ["sem o convite, o dia vazio", { conviteNaTela: false }, nada("dia_vazio")],
    ["com algo a fazer, o link direto", { pendentes: 1 }, nada("link_direto")],
    ["sem o link direto, a tela estreita vira o balão", { rotaInicial: "/dashboard" }, BALAO],
    ["na tela larga, o painel", { largura: 1280 }, PAINEL],
  ];
  let atual = TODAS;
  const casos = DEGRAUS.map(([nome, mudanca, esperado]) => {
    atual = { ...atual, ...mudanca };
    return [nome, atual, esperado] as const;
  });

  it.each(casos)("%s", (_nome, c, esperado) => {
    expect(decidirAbertura(c)).toEqual(esperado);
  });

  it("desligado por falta de uso também ganha de já abriu hoje", () => {
    const m = marca({ ultimoDia: HOJE, diasSemUso: 3, desligado: "sem_uso" });
    expect(decidirAbertura(ctx({ marca: m }))).toEqual(nada("desligado_sem_uso"));
  });

  // O balão segue as mesmas regras: a tela estreita só decide no fim.
  it.each(REGRAS_QUE_BARRAM)("na tela estreita, o balão também não abre %s", (_nome, campos, motivo) => {
    expect(decidirAbertura(ctx({ ...campos, largura: 390 }))).toEqual(nada(motivo));
  });
});

describe("ehLinkDireto", () => {
  it.each([
    ["o contato", `/contacts/${ID}`],
    ["o negócio", `/deals/${ID}`],
    ["com barra no fim", `/contacts/${ID}/`],
    ["em maiúsculas", `/contacts/${ID.toUpperCase()}`],
    ["logo no começo", `/${ID}`],
  ])("um uuid inteiro na rota é link direto: %s", (_nome, rota) => {
    expect(ehLinkDireto(rota, "")).toBe(true);
  });

  it.each(["conversa", "conversation", "mensagem", "negocio", "deal", "contato", "contact", "id"])(
    "%s na busca é link direto",
    (chave) => {
      expect(ehLinkDireto("/whatsapp", `?${chave}=${ID}`)).toBe(true);
    },
  );

  it("o alvo da busca vale com outros parâmetros junto, sem o ponto de interrogação e com qualquer valor", () => {
    expect(ehLinkDireto("/deals", `?funil=${ID2}&negocio=${ID}`)).toBe(true);
    expect(ehLinkDireto("/whatsapp", `conversa=${ID}`)).toBe(true);
    expect(ehLinkDireto("/whatsapp", "?conversa=abc")).toBe(true);
  });

  it("os filtros de Negócios não são link direto, mesmo com uuid", () => {
    expect(ehLinkDireto("/deals", `?responsavel=${ID}&etapa=${ID2}&funil=${ID3}`)).toBe(false);
    expect(ehLinkDireto("/deals", `?vista=lista&status=open&funil=${ID}`)).toBe(false);
  });

  it.each([
    ["com um nome na frente", `/f/formulario-${ID}`],
    ["com uma letra atrás", `/contacts/${ID}x`],
    ["com uma letra na frente", `/contacts/x${ID}`],
    ["com extensão", `/contacts/${ID}.json`],
  ])("um uuid dentro de um pedaço maior da rota não conta: %s", (_nome, rota) => {
    expect(ehLinkDireto(rota, "")).toBe(false);
  });

  it("sem os hífens, não é uuid", () => {
    expect(ehLinkDireto(`/contacts/${ID.replace(/-/g, "")}`, "")).toBe(false);
  });

  it("as rotas sem alvo não são link direto", () => {
    expect(ehLinkDireto("/dashboard", "")).toBe(false);
    expect(ehLinkDireto("/", "")).toBe(false);
    expect(ehLinkDireto("", "")).toBe(false);
    expect(ehLinkDireto("/settings/automations", "?secao=cadencias")).toBe(false);
  });

  it("alvo vazio não conta: a tela não abre nada com ele", () => {
    expect(ehLinkDireto("/whatsapp", "?conversa=")).toBe(false);
    expect(ehLinkDireto("/deals", `?negocio=&funil=${ID}`)).toBe(false);
  });

  it("a chave vale como a tela lê, em minúsculas", () => {
    expect(ehLinkDireto("/whatsapp", `?Conversa=${ID}`)).toBe(false);
  });
});

describe("aoAbrirSozinho e aoConviteNoDia", () => {
  it("abrir sozinho grava o dia e não mexe no resto", () => {
    expect(aoAbrirSozinho(marca({ ultimoDia: ONTEM, diasSemUso: 2 }), HOJE)).toEqual({
      ultimoDia: HOJE, diasSemUso: 2, desligado: null,
    });
  });

  it("depois de abrir sozinho, a próxima carga do mesmo dia não abre; a do dia seguinte, sim", () => {
    const m = aoAbrirSozinho(MARCA_VAZIA, HOJE);
    expect(decidirAbertura(ctx({ marca: m }))).toEqual(nada("ja_abriu_hoje"));
    expect(decidirAbertura(ctx({ hoje: AMANHA, marca: m }))).toEqual(PAINEL);
  });

  it("um convite gasta o dia sem mexer na conta nem no desligado", () => {
    expect(aoConviteNoDia(marca({ ultimoDia: ONTEM, diasSemUso: 2 }), HOJE)).toEqual({
      ultimoDia: HOJE, diasSemUso: 2, desligado: null,
    });
    expect(aoConviteNoDia(marca({ diasSemUso: 1, desligado: "pessoa" }), HOJE)).toEqual({
      ultimoDia: HOJE, diasSemUso: 1, desligado: "pessoa",
    });
    expect(aoConviteNoDia(marca({ diasSemUso: 3, desligado: "sem_uso" }), HOJE)).toEqual({
      ultimoDia: HOJE, diasSemUso: 3, desligado: "sem_uso",
    });
  });

  it("no dia gasto pelo convite, o Seu dia não abre nem mostra o balão; no dia seguinte, abre", () => {
    const m = aoConviteNoDia(MARCA_VAZIA, HOJE);
    expect(decidirAbertura(ctx({ marca: m }))).toEqual(nada("ja_abriu_hoje"));
    expect(decidirAbertura(ctx({ marca: m, largura: 390 }))).toEqual(nada("ja_abriu_hoje"));
    expect(decidirAbertura(ctx({ hoje: AMANHA, marca: m }))).toEqual(PAINEL);
  });

  it("um dia de convite no meio não zera a sequência sem uso", () => {
    let m: MarcaDoDia = MARCA_VAZIA;
    m = aoFechar(aoAbrirSozinho(m, "2026-11-16"), "2026-11-16", false);
    m = aoConviteNoDia(m, "2026-11-17");
    m = aoFechar(aoAbrirSozinho(m, "2026-11-18"), "2026-11-18", false);
    expect(m.desligado).toBeNull();
    m = aoFechar(aoAbrirSozinho(m, "2026-11-19"), "2026-11-19", false);
    expect(m).toEqual({ ultimoDia: "2026-11-19", diasSemUso: 3, desligado: "sem_uso" });
  });
});

describe("aoFechar", () => {
  it("usar zera a conta", () => {
    expect(aoFechar(marca({ diasSemUso: 2 }), HOJE, true)).toEqual(marca({ diasSemUso: 0 }));
  });

  it("fechar sem usar soma um", () => {
    expect(aoFechar(MARCA_VAZIA, HOJE, false)).toEqual(marca({ diasSemUso: 1 }));
    expect(aoFechar(marca({ diasSemUso: 1 }), HOJE, false)).toEqual(marca({ diasSemUso: 2 }));
  });

  it("3 fechamentos sem uso seguidos desligam por falta de uso, e aí não abre mais sozinho", () => {
    const dois = aoFechar(aoFechar(MARCA_VAZIA, HOJE, false), HOJE, false);
    expect(dois).toEqual({ ultimoDia: null, diasSemUso: 2, desligado: null });
    const tres = aoFechar(dois, HOJE, false);
    expect(tres).toEqual({ ultimoDia: null, diasSemUso: DIAS_SEM_USO_PARA_DESLIGAR, desligado: "sem_uso" });
    expect(decidirAbertura(ctx({ hoje: AMANHA, marca: tres }))).toEqual(nada("desligado_sem_uso"));
  });

  it("um uso no meio recomeça a conta", () => {
    let m: MarcaDoDia = MARCA_VAZIA;
    m = aoFechar(m, HOJE, false);
    m = aoFechar(m, HOJE, false);
    m = aoFechar(m, HOJE, true);
    m = aoFechar(m, HOJE, false);
    m = aoFechar(m, HOJE, false);
    expect(m).toEqual({ ultimoDia: null, diasSemUso: 2, desligado: null });
    expect(aoFechar(m, HOJE, false).desligado).toBe("sem_uso");
  });

  it("fechar não grava o dia: só a abertura automática gasta o dia", () => {
    expect(aoFechar(marca({ ultimoDia: ONTEM }), HOJE, true).ultimoDia).toBe(ONTEM);
    expect(aoFechar(marca({ ultimoDia: ONTEM }), HOJE, false).ultimoDia).toBe(ONTEM);
  });

  it("usar não religa: depois de parar por falta de uso, só o Abrir sozinho todo dia volta", () => {
    expect(aoFechar(marca({ diasSemUso: 3, desligado: "sem_uso" }), HOJE, true)).toEqual({
      ultimoDia: null, diasSemUso: 0, desligado: "sem_uso",
    });
  });

  it("quem desligou à mão continua desligado pela pessoa, sem virar falta de uso", () => {
    expect(aoFechar(marca({ diasSemUso: 2, desligado: "pessoa" }), HOJE, false)).toEqual({
      ultimoDia: null, diasSemUso: 3, desligado: "pessoa",
    });
  });

  it("conta aberturas automáticas, não dias: dia sem abertura fica fora da conta, e o balão conta", () => {
    let m: MarcaDoDia = MARCA_VAZIA;
    // Dia 1: abre o painel e fecha sem usar.
    expect(decidirAbertura(ctx({ hoje: "2026-11-16", marca: m }))).toEqual(PAINEL);
    m = aoFechar(aoAbrirSozinho(m, "2026-11-16"), "2026-11-16", false);
    // Dia 2: dia vazio, não abre, e ninguém chama o aoFechar.
    expect(decidirAbertura(ctx({ hoje: "2026-11-17", pendentes: 0, marca: m }))).toEqual(nada("dia_vazio"));
    // Dia 3: abre e fecha sem usar.
    expect(decidirAbertura(ctx({ hoje: "2026-11-18", marca: m }))).toEqual(PAINEL);
    m = aoFechar(aoAbrirSozinho(m, "2026-11-18"), "2026-11-18", false);
    expect(m.desligado).toBeNull();
    // Dia 4: no celular, o balão; o "Agora não" conta como fechar sem usar.
    expect(decidirAbertura(ctx({ hoje: "2026-11-19", largura: 390, marca: m }))).toEqual(BALAO);
    m = aoFechar(aoAbrirSozinho(m, "2026-11-19"), "2026-11-19", false);
    expect(m).toEqual({ ultimoDia: "2026-11-19", diasSemUso: 3, desligado: "sem_uso" });
    // Dia 5: fica só o número.
    expect(decidirAbertura(ctx({ hoje: HOJE, marca: m }))).toEqual(nada("desligado_sem_uso"));
  });
});

describe("desligarAbertura e religarAbertura", () => {
  it("Não abrir sozinho desliga pela pessoa e não mexe no resto", () => {
    const m = desligarAbertura(marca({ ultimoDia: ONTEM, diasSemUso: 1 }));
    expect(m).toEqual({ ultimoDia: ONTEM, diasSemUso: 1, desligado: "pessoa" });
    expect(decidirAbertura(ctx({ marca: m }))).toEqual(nada("desligado_pela_pessoa"));
  });

  it("Abrir sozinho todo dia religa e zera a conta, venha de onde vier o desligado", () => {
    expect(religarAbertura(marca({ ultimoDia: ONTEM, diasSemUso: 3, desligado: "sem_uso" }))).toEqual({
      ultimoDia: ONTEM, diasSemUso: 0, desligado: null,
    });
    expect(religarAbertura(desligarAbertura(marca({ diasSemUso: 1 })))).toEqual(MARCA_VAZIA);
  });

  it("a volta: depois de religar, abre de novo e só desliga com mais 3 fechamentos sem uso", () => {
    let m = religarAbertura(marca({ ultimoDia: ONTEM, diasSemUso: 3, desligado: "sem_uso" }));
    expect(decidirAbertura(ctx({ marca: m }))).toEqual(PAINEL);
    m = aoFechar(aoAbrirSozinho(m, HOJE), HOJE, false);
    m = aoFechar(aoAbrirSozinho(m, AMANHA), AMANHA, false);
    expect(m.desligado).toBeNull();
    m = aoFechar(aoAbrirSozinho(m, "2026-11-22"), "2026-11-22", false);
    expect(m.desligado).toBe("sem_uso");
  });
});

describe("nada muda o que recebeu", () => {
  // A congelada pega quem tenta mudar e lança; a comum pega quem muda calado. Os dois
  // estados diferem em todos os campos, para nenhuma mudança passar por coincidência.
  const ESTADOS: [string, MarcaDoDia][] = [
    ["de hoje, desligada pela pessoa", { ultimoDia: HOJE, diasSemUso: 2, desligado: "pessoa" }],
    ["de ontem, desligada por falta de uso", { ultimoDia: ONTEM, diasSemUso: 3, desligado: "sem_uso" }],
  ];
  const MARCAS: [string, () => MarcaDoDia][] = [
    ["a própria MARCA_VAZIA", () => MARCA_VAZIA],
    ...ESTADOS.flatMap(([nome, m]): [string, () => MarcaDoDia][] => [
      [`uma marca ${nome}, congelada`, () => Object.freeze({ ...m })],
      [`uma marca ${nome}, comum`, () => ({ ...m })],
    ]),
  ];
  const FUNCOES: [string, (m: MarcaDoDia) => MarcaDoDia][] = [
    ["aoAbrirSozinho", (m) => aoAbrirSozinho(m, HOJE)],
    ["aoConviteNoDia", (m) => aoConviteNoDia(m, HOJE)],
    ["aoFechar usado", (m) => aoFechar(m, HOJE, true)],
    ["aoFechar sem uso", (m) => aoFechar(m, HOJE, false)],
    ["desligarAbertura", (m) => desligarAbertura(m)],
    ["religarAbertura", (m) => religarAbertura(m)],
  ];
  const casos = FUNCOES.flatMap(([funcao, f]) => MARCAS.map(([nome, criar]) => [funcao, nome, f, criar] as const));

  it.each(casos)("%s com %s devolve um objeto novo", (_funcao, _nome, f, criar) => {
    const m = criar();
    const antes = { ...m };
    const depois = f(m);
    expect(depois).not.toBe(m);
    expect(m).toEqual(antes);
    expect(MARCA_VAZIA).toEqual({ ultimoDia: null, diasSemUso: 0, desligado: null });
  });
});

describe("lerMarca e gravarMarca", () => {
  const CHAVE = "assistente:seu-dia:u1";
  const GUARDADA: MarcaDoDia = { ultimoDia: ONTEM, diasSemUso: 2, desligado: null };

  it("sem nada guardado, a MARCA_VAZIA (a mesma, congelada)", () => {
    expect(lerMarca("u1")).toBe(MARCA_VAZIA);
  });

  it("grava e lê de volta, por pessoa, na chave do Seu dia", () => {
    gravarMarca("u1", GUARDADA);
    expect(lerMarca("u1")).toEqual(GUARDADA);
    expect(lerMarca("u2")).toBe(MARCA_VAZIA);
    expect(JSON.parse(window.localStorage.getItem(CHAVE) ?? "null")).toEqual(GUARDADA);
  });

  it.each<MarcaDoDia["desligado"]>([null, "pessoa", "sem_uso"])("lê o desligado %s", (desligado) => {
    gravarMarca("u1", { ...GUARDADA, desligado });
    expect(lerMarca("u1")).toEqual({ ...GUARDADA, desligado });
  });

  it("lê a marca sem dia", () => {
    window.localStorage.setItem(CHAVE, JSON.stringify({ ultimoDia: null, diasSemUso: 0, desligado: "pessoa" }));
    expect(lerMarca("u1")).toEqual({ ultimoDia: null, diasSemUso: 0, desligado: "pessoa" });
  });

  it("grava só os três campos", () => {
    gravarMarca("u1", { ...GUARDADA, extra: "x" } as MarcaDoDia);
    expect(JSON.parse(window.localStorage.getItem(CHAVE) ?? "null")).toEqual(GUARDADA);
  });

  it.each([
    ["JSON quebrado", "{nao"],
    ["lista", "[1,2]"],
    ["número", "3"],
    ["null", "null"],
    ["texto", '"oi"'],
    ["objeto vazio", "{}"],
  ])("valor estranho (%s) vira a MARCA_VAZIA", (_nome, bruto) => {
    window.localStorage.setItem(CHAVE, bruto);
    expect(lerMarca("u1")).toBe(MARCA_VAZIA);
  });

  it.each<[string, Record<string, unknown>]>([
    ["dia que não é dia", { ultimoDia: "ontem" }],
    ["dia com hora", { ultimoDia: "2026-11-20T10:00:00.000Z" }],
    ["dia em número", { ultimoDia: 5 }],
    ["sem o dia", { ultimoDia: undefined }],
    ["conta negativa", { diasSemUso: -1 }],
    ["conta quebrada", { diasSemUso: 1.5 }],
    ["conta em texto", { diasSemUso: "2" }],
    ["sem a conta", { diasSemUso: undefined }],
    ["desligado desconhecido", { desligado: "talvez" }],
    ["desligado em booleano", { desligado: true }],
    ["sem o desligado", { desligado: undefined }],
  ])("campo estranho (%s) vira a MARCA_VAZIA inteira", (_nome, campo) => {
    window.localStorage.setItem(CHAVE, JSON.stringify({ ultimoDia: ONTEM, diasSemUso: 1, desligado: "pessoa", ...campo }));
    expect(lerMarca("u1")).toBe(MARCA_VAZIA);
  });

  it("com o localStorage quebrado, ler dá a MARCA_VAZIA e gravar não quebra", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("cheio", "QuotaExceededError");
    });
    expect(lerMarca("u1")).toBe(MARCA_VAZIA);
    expect(() => gravarMarca("u1", GUARDADA)).not.toThrow();
  });

  it("com o navegador barrando o próprio localStorage (cookies bloqueados), também", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("negado", "SecurityError");
    });
    expect(lerMarca("u1")).toBe(MARCA_VAZIA);
    expect(() => gravarMarca("u1", GUARDADA)).not.toThrow();
  });
});
