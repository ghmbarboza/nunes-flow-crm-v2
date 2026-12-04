import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BLOCOS, etapaDeRetomada, turnoVale, interpretarResposta, patchDaResposta, primeiroTurnoDaEtapa, proximoTurno, resumoDaResposta, rotuloDoSetor, TURNOS, valorInicial,
  type ContextoConversa,
} from "./roteiro";

// A situação do sistema vem do que já foi lido de ferramentas_da_empresa: aqui, à mão.
// Guardar a resposta também: aqui só interessa se o roteiro guarda (sem banco nem rede).
const { situacao, guardar } = vi.hoisted(() => ({ situacao: vi.fn(), guardar: vi.fn() }));
vi.mock("@/lib/ferramentaExterna", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ferramentaExterna")>()),
  situacaoDoSistema: situacao,
  guardarFerramenta: guardar,
}));
beforeEach(() => {
  situacao.mockReset();
  situacao.mockReturnValue(null);
  guardar.mockReset();
});

const ctx = (extra: Partial<ContextoConversa> = {}): ContextoConversa => ({
  parte: "negocio", perfil: null, org: null, agente: null, respostas: {}, concluidas: [], retomarEm: "voce", ...extra,
});
/** A visita da atendente, depois dos dados (o negócio já fechado). */
const atend = (extra: Partial<ContextoConversa> = {}): ContextoConversa =>
  ctx({ parte: "atendente", concluidas: ["voce", "empresa", "publico"], retomarEm: "ia", perfil: { full_name: "Ana Souza" }, ...extra });

/** Percorre a conversa respondendo com `respostas` (ou "" para o que não estiver lá). */
function caminho(respostas: Record<string, string>, c = ctx()): string[] {
  const ids: string[] = [];
  let atual = proximoTurno("inicio", { ...c, respostas }, "");
  while (atual) {
    ids.push(atual.id);
    atual = proximoTurno(atual.id, { ...c, respostas }, respostas[atual.id] ?? "");
  }
  return ids;
}

describe("roteiro da conversa", () => {
  it("todo turno tem id único, pertence a uma etapa do assistente e se responde escrevendo", () => {
    const ids = TURNOS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of TURNOS) {
      expect(["voce", "empresa", "publico", "ia", "pipeline", "canal", "voz", "email", "kit", "concluido"]).toContain(t.etapa);
      expect(["fala", "texto", "escolha", "acao"]).toContain(t.tipo);
    }
    // Toda pergunta de escolha sabe perguntar de novo com as alternativas na frase.
    for (const t of TURNOS.filter((x) => x.tipo === "escolha")) expect(t.reformular?.(ctx())).toBeTruthy();
  });

  it("cada turno vale numa visita: o nome, o negócio e a passagem na do negócio; a atendente, o funil, o sistema e a despedida na da atendente; a abertura nas duas", () => {
    const partes = Object.fromEntries(TURNOS.map((t) => [t.id, t.parte ?? "ambas"]));
    expect(partes).toEqual({
      inicio: "ambas", "voce.nome": "negocio", "negocio.acao": "negocio", "negocio.fim": "negocio",
      "ia.acao": "atendente", "pipeline.acao": "atendente", "sistema.pergunta": "atendente", "sistema.nome": "atendente", fim: "atendente",
    });
    // Fora da parte, o turno não entra, mesmo com o `quando` valendo.
    expect(turnoVale(TURNOS.find((t) => t.id === "ia.acao")!, ctx())).toBe(false);
    expect(turnoVale(TURNOS.find((t) => t.id === "negocio.acao")!, atend({ concluidas: [] }))).toBe(false);
  });

  it("parte do negócio: com nome no cadastro, o negócio e a fala de passagem, e a conversa da parte termina sem tocar na atendente nem no funil", () => {
    const c = ctx({ perfil: { full_name: "Ana Souza" } });
    expect(caminho({}, c)).toEqual(["negocio.acao", "negocio.fim"]);
    // Só o nome falta pedir quando o cadastro não trouxe.
    expect(caminho({})).toEqual(["voce.nome", "negocio.acao", "negocio.fim"]);
    const passagem = TURNOS.find((t) => t.id === "negocio.fim")!;
    expect(passagem).toMatchObject({ tipo: "fala", etapa: "publico" });
    expect(passagem.fala(c)).toBe("Agora quero entender para que você vai usar o CRM, para montar tudo do seu jeito.");
    expect(proximoTurno("negocio.fim", c, "")).toBeNull();
    // Nenhum turno pergunta por canal (é tela, com validação da chave), voz, e-mail ou kit.
    expect(TURNOS.some((t) => ["canal", "voz", "email", "kit", "concluido"].includes(t.etapa))).toBe(false);
  });

  it("parte da atendente: a atendente, o funil só com a etapa aberta, a pergunta do sistema e a despedida", () => {
    // Quem aprovou o modelo do CRM já fechou o funil.
    expect(caminho({}, atend({ concluidas: ["voce", "empresa", "publico", "modelo", "pipeline", "dados"] }))).toEqual(["ia.acao", "sistema.pergunta", "fim"]);
    expect(caminho({}, atend({ concluidas: ["voce", "empresa", "publico", "pulado:pipeline"] }))).toEqual(["ia.acao", "sistema.pergunta", "fim"]);
    // Quem seguiu sem guardar o modelo: o funil roda depois da atendente, como antes.
    expect(caminho({}, atend())).toEqual(["ia.acao", "pipeline.acao", "sistema.pergunta", "fim"]);
    // Retomada com a atendente já fechada.
    expect(caminho({}, atend({ concluidas: ["voce", "empresa", "publico", "pulado:ia"] }))).toEqual(["pipeline.acao", "sistema.pergunta", "fim"]);
    expect(primeiroTurnoDaEtapa("pipeline")?.id).toBe("pipeline.acao");
  });

  it("a abertura da parte da atendente: vindo dos dados, a volta; reaberta, onde paramos", () => {
    const inicio = TURNOS[0];
    expect(inicio.id).toBe("inicio");
    expect(inicio.tipo).toBe("fala");
    expect(inicio.fala(atend())).toBe("Voltei, Ana. Falta pouco.");
    expect(inicio.fala(atend({ perfil: null }))).toBe("Voltei. Falta pouco.");
    expect(inicio.fala(atend({ retomada: true }))).toBe("Bem-vindo de volta, Ana! Paramos em “Atendente”; vamos continuar de lá.");
    expect(inicio.fala(atend({ retomada: true, perfil: null }))).toBe("Bem-vindo de volta! Paramos em “Atendente”; vamos continuar de lá.");
    expect(inicio.fala(atend({ retomada: true, concluidas: ["voce", "empresa", "publico", "ia"] }))).toContain("“Funil”");
    for (const c of [atend(), atend({ retomada: true })]) expect(String(inicio.fala(c))).not.toMatch(/—/);
  });

  it("a abertura da parte do negócio: o oi, ou o bem-vindo de volta com o negócio pela metade", () => {
    const c = ctx({ concluidas: ["voce"], perfil: { full_name: "Ana Souza" } });
    expect(TURNOS[0].fala(c)).toBe("Bem-vindo de volta, Ana! Paramos em “Seu negócio”; vamos continuar de lá.");
    // Etapa pulada também conta como começada.
    expect(TURNOS[0].fala(ctx({ concluidas: ["pulado:voce"] }))).toContain("Bem-vindo de volta!");
    // Começo do zero: oi curto, com o nome da empresa quando já se sabe.
    expect(TURNOS[0].fala(ctx({ perfil: { full_name: "Ana" }, org: { name: "Loja X" } }))).toBe("Oi, Ana! Vou deixar o Flow CRM da Loja X pronto com você. São poucas perguntas, e você pode responder do seu jeito.");
    expect(TURNOS[0].fala(ctx())).toContain("Oi!");
    // A abertura não fala da conexão: o canal vem depois.
    expect(TURNOS[0].fala(ctx())).not.toMatch(/WhatsApp|conex/);
    // A reabertura vale só na visita da atendente: no negócio, quem decide é o que já fechou.
    expect(TURNOS[0].fala(ctx({ retomada: true, perfil: { full_name: "Ana" } }))).toMatch(/^Oi, Ana!/);
  });

  it("conta nova que acabou de passar pelo canal ouve o oi, nunca o “bem-vindo de volta”", () => {
    // Gravar ou pular o canal deixa current_step="voz": nada disso é retomada da conversa.
    for (const concluidas of [["canal"], ["pulado:canal"], ["canal", "pulado:voz"]]) {
      const c = ctx({ concluidas, retomarEm: "voz", perfil: { full_name: "Marina Alves" } });
      expect(TURNOS[0].fala(c)).toBe("Oi, Marina! Vou deixar o Flow CRM pronto com você. São poucas perguntas, e você pode responder do seu jeito.");
    }
  });

  it("a etapa de retomada é a primeira da conversa ainda aberta, não o current_step", () => {
    expect(TURNOS[0].fala(ctx({ concluidas: ["canal", "voce"], retomarEm: "voz" }))).toContain("“Seu negócio”");
    expect(etapaDeRetomada(["canal", "voce", "empresa", "publico", "pulado:ia"])).toBe("pipeline");
    expect(etapaDeRetomada(["canal"])).toBe("voce");
    expect(etapaDeRetomada(null)).toBe("voce");
  });

  it("o nome de quem fala: valor inicial do cadastro e gravação no perfil", () => {
    const t = TURNOS.find((x) => x.id === "voce.nome")!;
    expect(valorInicial(t, ctx({ perfil: { full_name: "Ana Souza", phone: null } }))).toBe("Ana Souza");
    expect(patchDaResposta(t, " Ana Souza ", ctx())).toEqual({ alvo: "perfil", patch: { full_name: "Ana Souza" } });
    expect(interpretarResposta(t, "Bia", ctx())).toEqual({ valor: "Bia" });
    expect(resumoDaResposta(t, "Bia", ctx())).toBe("Bia");
  });

  it("rótulo do setor e os marcos da conversa (sem o canal)", () => {
    expect(rotuloDoSetor(ctx({ org: { business_sector: "saude" } }))).toBe("saúde");
    expect(rotuloDoSetor(ctx({ org: { business_sector: "outro:energia solar" } }))).toBe("energia solar");
    expect(rotuloDoSetor(ctx())).toBe("o seu setor");
    expect(BLOCOS.map((b) => b.rotulo)).toEqual(["Seu negócio", "Atendente", "Funil"]);
  });

  it("a despedida conforme o canal: aberto, fala do canal; fechado (feito ou pulado), do preparo; a chave de IA não entra", () => {
    const fim = TURNOS.find((t) => t.id === "fim")!;
    expect(fim.fala(atend({ concluidas: ["dados"] }))).toBe("Pronto, aprendi o essencial. Agora falta o canal por onde os clientes vão falar com a atendente.");
    expect(fim.fala(atend())).toBe("Pronto, aprendi o essencial. Agora falta o canal por onde os clientes vão falar com a atendente.");
    for (const concluidas of [["canal"], ["pulado:canal"]]) {
      expect(fim.fala(atend({ concluidas }))).toBe("Pronto, aprendi o essencial. Vou preparar tudo agora.");
    }
    for (const c of [atend(), atend({ concluidas: ["canal"] })]) expect(String(fim.fala(c))).not.toMatch(/—|chave|liga/);
  });

  it("a pergunta do sistema é para todos: quem trouxe os dados também ouve, e “sim” sem nome pergunta o nome", () => {
    const perfil = { full_name: "Ana" };
    const negocio = ["voce", "empresa", "publico"];
    expect(caminho({}, atend({ perfil, concluidas: [...negocio, "dados"] }))).toEqual(["ia.acao", "pipeline.acao", "sistema.pergunta", "fim"]);
    expect(caminho({ "sistema.pergunta": "Sim" }, atend({ perfil, concluidas: [...negocio, "dados", "funil:planilha"] }))).toEqual(["ia.acao", "pipeline.acao", "sistema.pergunta", "sistema.nome", "fim"]);
    expect(caminho({}, atend({ perfil, concluidas: [...negocio, "pulado:dados", "dados"] }))).toContain("sistema.pergunta");
    expect(caminho({}, atend({ perfil, concluidas: [...negocio, "pulado:dados"] }))).toEqual(["ia.acao", "pipeline.acao", "sistema.pergunta", "fim"]);
    expect(caminho({}, atend({ perfil }))).toContain("sistema.pergunta");
    // Na visita do negócio, a pergunta do sistema não entra.
    expect(caminho({}, ctx({ perfil }))).not.toContain("sistema.pergunta");
  });

  it("com o sistema de onde os dados vêm, a pergunta é “além do …”; sem ele (ou só espaços), o texto de sempre", () => {
    const p = TURNOS.find((t) => t.id === "sistema.pergunta")!;
    expect(p.fala(ctx({ sistemaDeOrigem: "Pipedrive" }))).toBe("Uma última pergunta: além do Pipedrive, você usa algum sistema para cadastrar produtos ou pedidos? Por exemplo, Bling, Omie ou Tiny.");
    // Os exemplos não citam a origem (achado 3 da revisão final).
    expect(p.fala(ctx({ sistemaDeOrigem: "  Bling  " }))).toBe("Uma última pergunta: além do Bling, você usa algum sistema para cadastrar produtos ou pedidos? Por exemplo, Omie ou Tiny.");
    expect(p.fala(ctx({ sistemaDeOrigem: "planilha" }))).toContain("além da planilha,");
    const geral = "Uma última pergunta: você usa algum sistema para cadastrar clientes, produtos ou pedidos? Por exemplo, Bling, Omie ou Tiny.";
    for (const sistemaDeOrigem of [null, undefined, "   "]) expect(p.fala(ctx({ sistemaDeOrigem }))).toBe(geral);
    expect(String(p.fala(ctx({ sistemaDeOrigem: "Pipedrive" })))).not.toMatch(/—/);
  });

  it.each([
    ["conectada", "A conexão com o Bling já está pronta."],
    ["conectando", "A conexão com o Bling já começou. Ela continua em Configurações › Integrações."],
    ["desconectada", "A conexão com o Bling foi desligada. Dá para ligar de novo em Configurações › Integrações."],
    ["a_conectar", "Anotado: Bling. Depois do tour, eu te guio para conectar. Leva uns 10 minutos."],
    ["dispensada", "Anotado: Bling. Depois do tour, eu te guio para conectar. Leva uns 10 minutos."],
    [null, "Anotado: Bling. Depois do tour, eu te guio para conectar. Leva uns 10 minutos."],
  ])("a reação ao nome pela situação do sistema (%s), nas duas perguntas", (status, esperado) => {
    situacao.mockReturnValue(status);
    const c = ctx({ org: { id: "org-1" } });
    const p = TURNOS.find((t) => t.id === "sistema.pergunta")!;
    const n = TURNOS.find((t) => t.id === "sistema.nome")!;
    expect(p.reacao!("Sim, o Bling", c)).toBe(esperado);
    expect(situacao).toHaveBeenLastCalledWith("org-1", "Bling");
    expect(n.reacao!(" Bling ", c)).toBe(esperado);
    expect(situacao).toHaveBeenLastCalledWith("org-1", "Bling");
    expect(esperado).not.toMatch(/—/);
    // "Não" não consulta a situação.
    situacao.mockClear();
    expect(p.reacao!("Não", c)).toBe("Combinado. Se um dia precisar, as integrações ficam em Configurações.");
    expect(situacao).not.toHaveBeenCalled();
  });

  it("a pergunta do sistema: com nome segue para o fim; “sim” sem nome pergunta o nome; “não” encerra", () => {
    const c = atend({ perfil: { full_name: "Ana" } });
    expect(caminho({ "sistema.pergunta": "Sim, o Bling" }, c).slice(-2)).toEqual(["sistema.pergunta", "fim"]);
    expect(caminho({ "sistema.pergunta": "Sim" }, c).slice(-3)).toEqual(["sistema.pergunta", "sistema.nome", "fim"]);
    expect(caminho({ "sistema.pergunta": "não usamos" }, c).slice(-2)).toEqual(["sistema.pergunta", "fim"]);
    expect(caminho({ "sistema.pergunta": "não sei" }, c).slice(-2)).toEqual(["sistema.pergunta", "fim"]);

    const p = TURNOS.find((t) => t.id === "sistema.pergunta")!;
    expect(p.etapa).toBe("pipeline");
    expect(p.max).toBe(120);
    expect(p.testid).toBe("setup-sistema");
    expect(p.fala(c)).toBe("Uma última pergunta: você usa algum sistema para cadastrar clientes, produtos ou pedidos? Por exemplo, Bling, Omie ou Tiny.");
    expect(p.reacao!("Sim, o Bling", c)).toBe("Anotado: Bling. Depois do tour, eu te guio para conectar. Leva uns 10 minutos.");
    expect(p.reacao!("Não", c)).toBe("Combinado. Se um dia precisar, as integrações ficam em Configurações.");
    expect(p.reacao!("talvez", c)).toBe("Combinado. Se um dia precisar, as integrações ficam em Configurações.");
    expect(p.reacao!("Sim", c)).toBeUndefined();

    const n = TURNOS.find((t) => t.id === "sistema.nome")!;
    expect(n).toMatchObject({ etapa: "pipeline", max: 60, testid: "setup-sistema-nome", pular: "Fica para depois" });
    expect(n.fala(c)).toBe("Qual é o nome dele?");
    expect(n.reacao!(" Omie ", c)).toBe("Anotado: Omie. Depois do tour, eu te guio para conectar. Leva uns 10 minutos.");
    // Nenhum texto novo com travessão.
    for (const t of [p, n]) expect([t.fala(c), t.exemplo!(c)].join(" ")).not.toMatch(/—/);
  });

  it.each([
    ["Bling", "Por exemplo, Omie ou Tiny."],
    ["Omie", "Por exemplo, Bling ou Tiny."],
    ["Tiny", "Por exemplo, Bling ou Omie."],
    ["bling erp", "Por exemplo, Omie ou Tiny."],
    ["Pipedrive", "Por exemplo, Bling, Omie ou Tiny."],
  ])("com origem %s, os exemplos não citam o sistema de origem: “%s”", (origem, exemplos) => {
    const p = TURNOS.find((t) => t.id === "sistema.pergunta")!;
    const fala = String(p.fala(ctx({ sistemaDeOrigem: origem })));
    expect(fala).toBe(`Uma última pergunta: além do ${origem}, você usa algum sistema para cadastrar produtos ou pedidos? ${exemplos}`);
    expect(fala).not.toMatch(/—/);
  });

  describe("responder o próprio sistema de origem (achado 10 da revisão final)", () => {
    const c = (sistemaDeOrigem: string) => ctx({ org: { id: "org-1" }, sistemaDeOrigem });
    const p = () => TURNOS.find((t) => t.id === "sistema.pergunta")!;
    const n = () => TURNOS.find((t) => t.id === "sistema.nome")!;

    it("a reação é a de conectada e nada é guardado, nas duas perguntas", () => {
      expect(p().reacao!("sim, o Pipedrive", c("Pipedrive"))).toBe("A conexão com o Pipedrive já está pronta.");
      p().guardarLocal!("sim, o Pipedrive", c("Pipedrive"));
      expect(n().reacao!(" pipedrive ", c("Pipedrive"))).toBe("A conexão com o pipedrive já está pronta.");
      n().guardarLocal!(" pipedrive ", c("Pipedrive"));
      // Pelo catálogo: a origem "Bling ERP" e a resposta "Bling".
      expect(p().reacao!("uso o Bling", c("Bling ERP"))).toBe("A conexão com o Bling já está pronta.");
      p().guardarLocal!("uso o Bling", c("Bling ERP"));
      expect(guardar).not.toHaveBeenCalled();
    });

    it("outro sistema é guardado e promete o guia; “não” é guardado", () => {
      expect(p().reacao!("sim, o Omie", c("Pipedrive"))).toBe("Anotado: Omie. Depois do tour, eu te guio para conectar. Leva uns 10 minutos.");
      p().guardarLocal!("sim, o Omie", c("Pipedrive"));
      expect(guardar).toHaveBeenLastCalledWith("org-1", { usa: true, nome: "Omie" });
      p().guardarLocal!("não usamos", c("Pipedrive"));
      expect(guardar).toHaveBeenLastCalledWith("org-1", { usa: false, nome: null });
      n().guardarLocal!("Tiny", c("Pipedrive"));
      expect(guardar).toHaveBeenLastCalledWith("org-1", { usa: true, nome: "Tiny" });
    });

    it("“sim” sem nome não guarda nada: a resposta inteira é guardada com o nome, ou ao pular o nome", () => {
      // Em dois passos tem que dar o mesmo que "sim, o Pipedrive" de uma vez:
      // gravado no "sim", o convite voltaria antes de se saber que o sistema já está ligado.
      p().guardarLocal!("Sim", c("Pipedrive"));
      expect(guardar).not.toHaveBeenCalled();
      n().guardarLocal!("Pipedrive", c("Pipedrive"));
      expect(guardar).not.toHaveBeenCalled();
      // Com outro sistema, o nome guarda a resposta inteira.
      p().guardarLocal!("usamos sim", c("Pipedrive"));
      n().guardarLocal!("Omie", c("Pipedrive"));
      expect(guardar).toHaveBeenCalledTimes(1);
      expect(guardar).toHaveBeenLastCalledWith("org-1", { usa: true, nome: "Omie" });
      // "Fica para depois" no nome: usa um sistema, sem nome.
      n().aoPular!(c("Pipedrive"));
      expect(guardar).toHaveBeenLastCalledWith("org-1", { usa: true, nome: null });
      expect(p().aoPular).toBeUndefined();
    });

    it("a origem que é uma conexão ainda começando (ou desligada) diz em que pé está", () => {
      situacao.mockReturnValue("conectando");
      expect(p().reacao!("sim, o Bling", c("Bling"))).toBe("A conexão com o Bling já começou. Ela continua em Configurações › Integrações.");
      situacao.mockReturnValue("desconectada");
      expect(p().reacao!("sim, o Bling", c("Bling"))).toBe("A conexão com o Bling foi desligada. Dá para ligar de novo em Configurações › Integrações.");
      situacao.mockReturnValue("a_conectar");
      expect(p().reacao!("sim, o Bling", c("Bling"))).toBe("A conexão com o Bling já está pronta.");
    });
  });
});

describe("revisão (o “Voltar” da barra)", () => {
  const NEGOCIO_FECHADO = ["voce", "empresa", "publico"];
  const fala = (id: string, c: ContextoConversa) => {
    const t = TURNOS.find((x) => x.id === id)!;
    return ([] as string[]).concat(t.fala(c)).join(" ");
  };

  it("negócio fechado: sem revisão, nada a perguntar; na revisão, a pergunta do negócio volta, sem a passagem para o CRM", () => {
    const perfil = { full_name: "Ana Souza" };
    expect(caminho({}, ctx({ perfil, concluidas: NEGOCIO_FECHADO }))).toEqual(["negocio.fim"]);
    expect(caminho({}, ctx({ perfil, concluidas: NEGOCIO_FECHADO, revisao: true }))).toEqual(["negocio.acao"]);
  });

  it("atendente fechada: na revisão, a atendente e a pergunta do sistema voltam; o funil fechado, não", () => {
    const fechada = [...NEGOCIO_FECHADO, "modelo", "pipeline", "dados", "ia"];
    expect(caminho({}, atend({ concluidas: fechada }))).toEqual(["sistema.pergunta", "fim"]);
    expect(caminho({}, atend({ concluidas: fechada, revisao: true }))).toEqual(["ia.acao", "sistema.pergunta", "fim"]);
  });

  it("as falas da revisão: o começo diz o que vai rever, o sistema avisa que Enter mantém, e o fim volta ao canal", () => {
    const perfil = { full_name: "Ana Souza" };
    expect(fala("inicio", ctx({ perfil, concluidas: NEGOCIO_FECHADO, revisao: true }))).toBe("Claro, Ana. Vamos rever o seu negócio.");
    expect(fala("inicio", atend({ revisao: true, retomada: true }))).toBe("Claro, Ana. Vamos rever a sua atendente.");
    expect(fala("sistema.pergunta", atend({ revisao: true }))).toContain("Se nada mudou, é só apertar Enter.");
    expect(fala("fim", atend({ revisao: true }))).toBe("Pronto. Agora voltamos ao canal.");
    expect(fala("fim", atend({ revisao: true, concluidas: [...NEGOCIO_FECHADO, "canal"] }))).toBe("Pronto. Vou preparar tudo agora.");
    // Fora da revisão, as falas de sempre.
    expect(fala("fim", atend())).toBe("Pronto, aprendi o essencial. Agora falta o canal por onde os clientes vão falar com a atendente.");
  });

  it("na revisão, o campo do sistema diz que Enter mantém a resposta (e não “Enter para pular”)", () => {
    const sistema = TURNOS.find((t) => t.id === "sistema.pergunta")!;
    expect(sistema.exemplo!(atend({ revisao: true }))).toContain("Enter mantém a resposta");
    expect(sistema.exemplo!(atend())).toBe("Ex.: sim, o Bling. Ou: não usamos");
  });
});
