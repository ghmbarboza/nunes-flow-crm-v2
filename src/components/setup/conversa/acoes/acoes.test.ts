import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConteudoRico, Dialogo, OpcoesDaPergunta, Resposta } from "../dialogo";
import { interpretarEscolha } from "../interpretar";
import type { ContextoConversa } from "../roteiro";
import type { Servicos } from "../servicos";
import { ACOES } from "./index";
import { novoNomePedido } from "./atendente";
import { entenderSemIA, resumoDoEntendido } from "./negocio";
import { etapasEmTexto } from "./funil";
import { fecharModelo } from "@/lib/modeloDoCRM";

/**
 * Cada roteiro de ação é testado como uma conversa: a pessoa "responde" na
 * ordem da lista, os serviços são de mentira, e o que se confere é o que a
 * plataforma falou, mostrou e gravou. Nenhum React aqui.
 */

const PROMPT = "<role>Você é a Lia, atendente da Clínica Sorriso.</role>\n<company>Clínica odontológica.</company>\n<core_philosophy>Acolher.</core_philosophy>\n<sector_context>Implantes.</sector_context>\n<guidelines>Nunca prometer.</guidelines>\n<cognitive_process>Perguntar.</cognitive_process>\n<output_format>Curto.</output_format>\n<examples>Oi!</examples>";

const ctx = (respostas: Record<string, string> = {}): ContextoConversa => ({
  parte: "atendente", perfil: null, org: { name: "Clínica Sorriso", business_sector: "saude" }, agente: null, respostas: { "ia.nome": "Lia", ...respostas }, concluidas: [], retomarEm: "voce",
});

/** Serviços de mentira com respostas felizes; cada teste sobrescreve o que precisa. */
function servicosFalsos(): Servicos {
  return {
    org: () => ({ name: "Clínica Sorriso", business_sector: "saude", brand_tone: "consultivo", main_problem_solved: "Dor e estética" }),
    negocio: {
      extrair: vi.fn(async () => ({
        name: "Clínica Sorriso", business_sector: "saude", business_model: "b2c", business_description: "Clínica odontológica com implantes e ortodontia para adultos.",
        target_audience: "Adultos que adiaram o tratamento.", main_problem_solved: "Resolver dor e estética dental.", brand_tone: "consultivo",
      })),
      gravar: vi.fn(async () => undefined),
    },
    atendente: {
      configExistente: vi.fn(async () => null),
      gerar: vi.fn(async () => ({ system_prompt: PROMPT, faqs: [{ question: "Dói?", answer: "Não." }], objections: [] })),
      salvar: vi.fn(async () => undefined),
      importarFaqs: vi.fn(async () => undefined),
      importarObjecoes: vi.fn(async () => undefined),
    },
    funil: {
      aplicar: vi.fn(async ({ stages }) => ({ substituiu: true, etapas: stages.length })),
      contarNegocios: vi.fn(async () => 0),
      etapasAtuais: vi.fn(async () => ["Prospecção", "Proposta", "Fechamento"]),
      acrescentarMotivos: vi.fn(async () => 0),
    },
    // Com a chave da Anthropic, por padrão: os testes do pedido de chave tiram.
    chave: {
      tem: vi.fn(() => true as boolean | null),
      pedir: vi.fn(async () => "depois" as const),
    },
  };
}

/** A conversa de mentira: responde na ordem da lista; "<aguardar>" espera a pergunta ser cancelada pelo roteiro. */
function dialogoFalso(respostas: string[], servicos: Servicos, c: ContextoConversa = ctx()) {
  const falas: string[] = [];
  const conteudos: Record<string, ConteudoRico | null> = {};
  const ordem: ConteudoRico[] = [];
  let n = 0;
  const d: Dialogo = {
    ctx: c,
    falar: async (t) => { falas.push(...(Array.isArray(t) ? t : [t])); },
    mostrar: async (conteudo) => { const id = `c${ordem.length + 1}`; conteudos[id] = conteudo; ordem.push(conteudo); return id; },
    atualizar: (id, conteudo) => { conteudos[id] = conteudo; },
    esperar: async () => undefined,
    encerrado: () => false,
    servicos,
    perguntar: async (p, o: OpcoesDaPergunta = {}): Promise<Resposta> => {
      falas.push(...(Array.isArray(p) ? p : [p]));
      for (;;) {
        if (n >= respostas.length) throw new Error(`a conversa de teste acabou sem resposta para: ${Array.isArray(p) ? p.join(" ") : p}`);
        const texto = respostas[n++];
        if (texto === "<aguardar>") {
          return new Promise((res) => o.sinal?.addEventListener("abort", () => res({ texto: "", vazio: true, cancelada: true })));
        }
        if (texto === "") {
          if (o.obrigatorio === false) return { texto: "", vazio: true };
          continue;
        }
        if (!o.opcoes) return { texto, vazio: false };
        const op = (o.interpretar ?? interpretarEscolha)(texto, o.opcoes);
        if (op) return { texto, opcao: op.valor, vazio: false };
        falas.push("NÃO ENTENDI");
      }
    },
  };
  return { d, falas, conteudos, ordem, respondidas: () => n };
}

let s: Servicos;
beforeEach(() => { s = servicosFalsos(); });

describe("negócio", () => {
  it("uma resposta livre vira nome, setor, modelo, descrição, público, problema e tom, gravados e contados", async () => {
    const { d, falas, ordem } = dialogoFalso(["Somos a Clínica Sorriso, fazemos implantes e ortodontia para adultos que adiaram o tratamento."], s, ctx({}));
    const r = await ACOES.negocio(d);
    expect(falas[0]).toContain("Me conta da Clínica Sorriso");
    expect(ordem[0]).toEqual({ tipo: "andamento", texto: "Deixa eu entender…" });
    expect(s.negocio.extrair).toHaveBeenCalledWith("Somos a Clínica Sorriso, fazemos implantes e ortodontia para adultos que adiaram o tratamento.");
    expect(s.negocio.gravar).toHaveBeenCalledWith({
      name: "Clínica Sorriso", business_sector: "saude", business_model: "b2c", business_description: "Clínica odontológica com implantes e ortodontia para adultos.",
      target_audience: "Adultos que adiaram o tratamento.", main_problem_solved: "Resolver dor e estética dental.", brand_tone: "consultivo",
    });
    // Nada do que foi entendido volta para a tela: só o sinal de que seguimos.
    expect(falas.at(-1)).toBe("Perfeito.");
    expect(falas.some((f) => f.includes("Entendi"))).toBe(false);
    expect(r).toEqual({ etapasTambem: ["voce", "publico"] });
  });

  it("sem nome no cadastro nem no texto, pergunta só o nome; sem IA, segue com o que dá para entender do texto", async () => {
    (s.negocio.extrair as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("IA fora"));
    const c: ContextoConversa = { ...ctx(), org: { name: "", business_sector: null } };
    const { d, falas } = dialogoFalso(["Temos uma imobiliária em Campinas, vendemos apartamentos para famílias. Somos bem informais e brincamos com o cliente.", "Casa Nova Imóveis"], s, c);
    await ACOES.negocio(d);
    expect(falas[0]).toContain("o nome da empresa");
    expect(falas).toContain("E o nome da empresa, como vocês chamam?");
    expect(s.negocio.gravar).toHaveBeenCalledWith(expect.objectContaining({ name: "Casa Nova Imóveis", business_sector: "imobiliario", business_model: "b2c", brand_tone: "descontraido" }));
    expect(falas.at(-1)).toBe("Perfeito. Guardei o que você escreveu; o que faltar eu pergunto na hora certa.");
  });

  it("entender sem IA: setor e tom pelas palavras, nada inventado", () => {
    const p = entenderSemIA("Escritório de advocacia trabalhista para empresas. Atendimento formal.", "Silva & Souza");
    expect(p).toMatchObject({ name: "Silva & Souza", business_sector: "juridico", business_model: "b2b", brand_tone: "profissional", target_audience: "", main_problem_solved: "" });
    expect(resumoDoEntendido(p)).toBe("Entendi: Silva & Souza, jurídico, vende para empresas.");
    expect(resumoDoEntendido({ ...p, name: "", business_sector: "", business_model: "" })).toBe("Entendi.");
    expect(resumoDoEntendido({ ...p, business_sector: "outro:pet shop" })).toContain("pet shop");
  });
});

describe("atendente", () => {
  it("sem pergunta de nome: apresenta a Sofia, escreve com IA, descreve numa frase (nunca o prompt), e “parece bom” salva o prompt e a base de conhecimento", async () => {
    const { d, falas, ordem } = dialogoFalso(["parece bom"], s);
    const r = await ACOES.atendente(d);
    expect(falas[0]).toBe("Agora a sua atendente. Vou chamá-la de Sofia por enquanto. Dá para trocar o nome daqui a pouco.");
    expect(s.atendente.gerar).toHaveBeenCalledWith("Sofia", undefined);
    expect(ordem[0]).toEqual({ tipo: "andamento", texto: expect.stringContaining("Escrevendo o perfil da Sofia") });
    expect(falas).toContain("A Sofia está pronta: atende pela Clínica Sorriso num tom consultivo, e já chega sabendo responder 1 dúvida frequente do seu setor.");
    // O texto do prompt não aparece na conversa.
    expect(falas.some((f) => f.includes("Você é a Lia") || f.includes("<role>"))).toBe(false);
    expect(s.atendente.salvar).toHaveBeenCalledWith(expect.objectContaining({ agent_name: "Sofia", system_prompt: expect.stringContaining("<role>"), versionNote: "Gerado no setup inicial" }));
    expect(s.atendente.salvar).not.toHaveBeenCalledWith(expect.objectContaining({ is_active: false }));
    expect(s.atendente.importarFaqs).toHaveBeenCalledWith([{ question: "Dói?", answer: "Não." }]);
    expect(r.pulou).toBeFalsy();
    expect(r.resumo).toContain("Sofia está pronta");
    expect(r.resumo).toContain("1 pergunta frequente");
  });

  it("qualquer outra resposta é o pedido de ajuste, inclusive outro nome, e mesmo com “deixa” no meio: reescreve e pergunta de novo", async () => {
    const { d, falas } = dialogoFalso(["chama ela de Lia e deixa mais formal, sem emojis", "sim"], s);
    await ACOES.atendente(d);
    expect(s.atendente.gerar).toHaveBeenNthCalledWith(2, "Lia", "chama ela de Lia e deixa mais formal, sem emojis");
    expect(falas.some((f) => f.startsWith("Reescrevi com o seu pedido: a Lia atende pela"))).toBe(true);
    expect(s.atendente.salvar).toHaveBeenCalledWith(expect.objectContaining({ agent_name: "Lia" }));
    expect(s.atendente.salvar).toHaveBeenCalledTimes(1);
  });

  it("pedidos de nome em português do dia a dia", () => {
    expect(novoNomePedido("chama ela de Lia")).toBe("Lia");
    expect(novoNomePedido("o nome dela é bia")).toBe("Bia");
    expect(novoNomePedido("troca o nome para Helena, por favor")).toBe("Helena");
    expect(novoNomePedido("Júlia em vez de Sofia")).toBe("Júlia");
    expect(novoNomePedido("mais formal, sem emojis")).toBeNull();
  });

  it("IA fora do ar: conta o motivo e o rascunho sai do beco, salvo desativado", async () => {
    (s.atendente.gerar as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("Sem créditos"));
    const { d, falas } = dialogoFalso(["monta o rascunho"], s);
    const r = await ACOES.atendente(d);
    expect(falas).toContain("Não consegui escrever a atendente agora: Sem créditos");
    expect(s.atendente.salvar).toHaveBeenCalledWith(expect.objectContaining({ is_active: false, system_prompt: expect.stringContaining("<role>") }));
    expect(r.resumo).toContain("rascunho");
    expect(r.pulou).toBeFalsy();
  });

  describe("a IA falha e a empresa não tem a chave (achado da ordem nova)", () => {
    const PERGUNTA = "Quer colocar a chave da Anthropic agora, que eu tente de novo, ou monto um rascunho para você revisar depois?";
    const DE_HOJE = "Quer que eu tente de novo, ou monto um rascunho com o que você contou, para você revisar depois?";
    const semChave = (tem: boolean | null = false) => {
      (s.chave.tem as ReturnType<typeof vi.fn>).mockReturnValue(tem);
      (s.atendente.gerar as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("Sem créditos"));
    };

    it.each([false, null])("sem chave (%s): a pergunta nova, com a opção de colocar a chave", async (tem) => {
      semChave(tem);
      const { d, falas } = dialogoFalso(["monta o rascunho"], s);
      await ACOES.atendente(d);
      expect(falas).toContain("Não consegui escrever a atendente agora: Sem créditos");
      expect(falas).toContain(PERGUNTA);
      expect(falas).not.toContain(DE_HOJE);
      expect(s.chave.pedir).not.toHaveBeenCalled();
      expect(String(falas)).not.toMatch(/—/);
    });

    it("“colocar a chave” abre o diálogo; guardada, avisa e tenta gerar de novo", async () => {
      semChave();
      (s.chave.pedir as ReturnType<typeof vi.fn>).mockResolvedValueOnce("guardada");
      const { d, falas } = dialogoFalso(["vou colocar a chave", "parece bom"], s);
      const r = await ACOES.atendente(d);
      expect(s.chave.pedir).toHaveBeenCalledTimes(1);
      expect(falas).toContain("Chave guardada. Vou tentar de novo.");
      expect(s.atendente.gerar).toHaveBeenCalledTimes(2);
      expect(s.atendente.salvar).toHaveBeenCalledWith(expect.objectContaining({ versionNote: "Gerado no setup inicial" }));
      expect(r.pulou).toBeFalsy();
    });

    it("guardada e a IA falha de novo: a pergunta de hoje, sem oferecer a chave outra vez", async () => {
      semChave();
      (s.atendente.gerar as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("Fora do ar"));
      (s.chave.pedir as ReturnType<typeof vi.fn>).mockResolvedValueOnce("guardada");
      const { d, falas } = dialogoFalso(["colocar a chave", "deixa pra depois"], s);
      const r = await ACOES.atendente(d);
      expect(falas.filter((f) => f === PERGUNTA)).toHaveLength(1);
      expect(falas.at(-1)).toBe(DE_HOJE);
      expect(r.pulou).toBe(true);
    });

    it("sai do diálogo sem guardar: “Sem problema.” e a mesma pergunta volta, com as 4 opções", async () => {
      semChave();
      const { d, falas } = dialogoFalso(["pôr a chave", "tenho a chave", "rascunho"], s);
      const r = await ACOES.atendente(d);
      expect(s.chave.pedir).toHaveBeenCalledTimes(2);
      expect(falas.filter((f) => f === "Sem problema.")).toHaveLength(2);
      expect(falas.filter((f) => f === PERGUNTA)).toHaveLength(3);
      expect(s.atendente.gerar).toHaveBeenCalledTimes(1);
      expect(s.atendente.salvar).toHaveBeenCalledWith(expect.objectContaining({ is_active: false }));
      expect(r.resumo).toContain("rascunho");
    });

    it("“tentar”, “rascunho” e “depois” continuam valendo na pergunta nova", async () => {
      semChave();
      let t = dialogoFalso(["tenta de novo", "parece bom"], s);
      await ACOES.atendente(t.d);
      expect(s.atendente.gerar).toHaveBeenCalledTimes(2);
      expect(s.chave.pedir).not.toHaveBeenCalled();

      s = servicosFalsos();
      semChave();
      t = dialogoFalso(["monto o rascunho"], s);
      expect((await ACOES.atendente(t.d)).resumo).toContain("rascunho");

      s = servicosFalsos();
      semChave();
      t = dialogoFalso(["deixa pra depois"], s);
      expect(await ACOES.atendente(t.d)).toMatchObject({ pulou: true });
      expect(s.chave.pedir).not.toHaveBeenCalled();
    });

    it("as palavras da chave: “chave”, “anthropic”, “cadastrar a chave”, “1”", async () => {
      for (const resposta of ["chave", "anthropic", "cadastrar a chave", "1", "Colocar a chave agora"]) {
        s = servicosFalsos();
        semChave();
        const { d } = dialogoFalso([resposta, "depois"], s);
        await ACOES.atendente(d);
        expect(s.chave.pedir).toHaveBeenCalledTimes(1);
      }
    });

    it("a resposta não entendida reformula com as 4 saídas", async () => {
      semChave();
      const { d, falas } = dialogoFalso(["hmm", "depois"], s);
      const conversa: string[] = [];
      const perguntar = d.perguntar;
      d.perguntar = async (p, o) => { conversa.push(String(o?.reformular)); return perguntar(p, o); };
      await ACOES.atendente(d);
      expect(conversa[0]).toBe("Coloco a chave, tento de novo, monto o rascunho, ou deixo para depois?");
      expect(falas).toContain("NÃO ENTENDI");
    });

    it("com a chave: a pergunta de hoje, sem a opção (“chave” não é entendida)", async () => {
      semChave(true);
      const { d, falas } = dialogoFalso(["colocar a chave", "rascunho"], s);
      const opcoes: string[][] = [];
      const perguntar = d.perguntar;
      d.perguntar = async (p, o) => { opcoes.push((o?.opcoes ?? []).map((x) => x.valor)); return perguntar(p, o); };
      await ACOES.atendente(d);
      expect(falas).toContain(DE_HOJE);
      expect(falas).not.toContain(PERGUNTA);
      expect(opcoes[0]).toEqual(["tentar", "rascunho", "depois"]);
      expect(s.chave.pedir).not.toHaveBeenCalled();
    });

    /** A opção que a pergunta nova escolhe para a frase (null: não entendeu), lida como a conversa lê. */
    const escolhaDa = async (frase: string): Promise<string | null> => {
      semChave();
      let escolha: string | null | undefined;
      const { d } = dialogoFalso([], s);
      d.perguntar = async (_p, o: OpcoesDaPergunta = {}) => {
        if (o.testid === "setup-ia-sem-ia" && escolha === undefined && o.opcoes) {
          escolha = (o.interpretar ?? interpretarEscolha)(frase, o.opcoes)?.valor ?? null;
        }
        return { texto: "", vazio: true, cancelada: true };
      };
      await ACOES.atendente(d);
      return escolha ?? null;
    };

    it.each([
      ["tenta de novo", "tentar"],
      ["pode montar o rascunho", "rascunho"],
      ["deixa pra depois", "depois"],
      ["não tenho chave", null],
      ["eu não tenho a chave", null],
      ["não tenho a chave", null],
      ["qual chave?", "chave"],
      ["quero colocar a chave", "chave"],
      ["colocar a chave agora", "chave"],
      ["monta o rascunho, não tenho a chave", "rascunho"],
      ["faz o rascunho que eu não tenho a chave", "rascunho"],
      ["coloco a chave depois", "depois"],
      ["vou colocar a chave depois", "depois"],
      ["depois eu coloco a chave", "depois"],
      ["sim", "tentar"],
      // Quem conta que não tem (ou que não sabe) não escolheu nada: pergunta de novo.
      ["tô sem chave", null],
      ["tô sem", null],
      ["estou sem a chave", null],
      ["não tenho", null],
      ["não tenho isso", null],
      ["não tenho uma chave", null],
      ["eu não tenho a chave da anthropic", null],
      ["não sei", null],
      ["nao sei o que é chave", null],
      ["não quero colocar a chave", null],
      // Do jeito que se escreve com pressa: "n", "num", "nem", o "não" no fim, "nunca", "perdi".
      ["n tenho", null],
      ["nem tenho", null],
      ["tenho não", null],
      ["eu n tenho chave", null],
      ["eu num tenho chave", null],
      ["tenho chave nao", null],
      ["a gente nao tem chave", null],
      ["nunca tive chave", null],
      ["perdi a chave", null],
      ["chave nenhuma", null],
      ["n sei", null],
      ["nem sei", null],
      ["sei não", null],
      ["não faço ideia", null],
      ["nem ideia", null],
      ["não entendi", null],
      // O "não" de quem conta o motivo não nega a saída pedida.
      ["não tenho a chave, tenta de novo", "tentar"],
      ["não tenho, monta o rascunho", "rascunho"],
      ["não vou colocar chave nenhuma, monta o rascunho", "rascunho"],
      ["não sei, deixa pra depois", "depois"],
      // Quem cita "depois" quer deixar para depois, com ou sem um "não" antes.
      ["agora não, depois", "depois"],
      // "Não," com pausa responde à pergunta; o resto diz o que fazer.
      ["não, monta o rascunho", "rascunho"],
      ["não, tenta de novo", "tentar"],
      ["Não. Pode tentar", "tentar"],
      ["não, deixa pra depois", "depois"],
      ["não, obrigado", "depois"],
      ["não, não tenho a chave", null],
      // Sem a pausa, a negação em cima da saída não se adivinha.
      ["não monta o rascunho", null],
      ["não quero rascunho", null],
      ["não quero tentar de novo", null],
      ["não precisa tentar de novo", null],
      // Duas saídas na mesma frase: pergunta de novo.
      ["tenta, senão monta o rascunho", null],
      // Só a recusa é "depois".
      ["não", "depois"],
      ["agora não", "depois"],
      ["não quero", "depois"],
      ["por enquanto não", "depois"],
      // Quem diz que tem a chave pode colocá-la agora.
      ["tenho", "chave"],
      ["tenho sim", "chave"],
      ["já tenho a chave", "chave"],
      // Sem negar nada e sem citar outra saída, vale a leitura de sempre.
      ["ok", "tentar"],
      ["como eu faço a chave?", "chave"],
      ["sem problema, coloco a chave", "chave"],
      ["quero a chave mas depois", "depois"],
      ["faz o rascunho", "rascunho"],
      ["sem a ia mesmo", "rascunho"],
      ["tenta aí", "tentar"],
      ["tenta mais uma vez por favor", "tentar"],
      ["depois eu vejo", "depois"],
      ["tanto faz", null],
    ])("as frases da pergunta nova: “%s” → %s", async (frase, esperado) => {
      expect(await escolhaDa(frase)).toBe(esperado);
    });

    it("“não tenho chave” não pula a atendente nem abre o diálogo: pergunta de novo, com as saídas", async () => {
      semChave();
      const { d, falas } = dialogoFalso(["não tenho chave", "rascunho"], s);
      const r = await ACOES.atendente(d);
      expect(falas).toContain("NÃO ENTENDI");
      expect(s.chave.pedir).not.toHaveBeenCalled();
      expect(r.pulou).toBeFalsy();
      expect(r.resumo).toContain("rascunho");
    });

    it("as outras perguntas não mudam: com a chave, “não tenho chave” ainda é depois", async () => {
      semChave(true);
      const { d } = dialogoFalso(["não tenho chave"], s);
      expect(await ACOES.atendente(d)).toMatchObject({ pulou: true });
    });

    it("a tela fecha com o diálogo aberto: para sem efeitos", async () => {
      semChave();
      let fechada = false;
      (s.chave.pedir as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => { fechada = true; return "depois"; });
      const { d, falas } = dialogoFalso(["chave"], s);
      d.encerrado = () => fechada;
      expect(await ACOES.atendente(d)).toEqual({});
      expect(falas).not.toContain("Sem problema.");
      expect(s.atendente.salvar).not.toHaveBeenCalled();
    });
  });

  it("perfil já salvo abre em vez de gerar outro, com o nome salvo; “deixar para depois” pula a etapa", async () => {
    (s.atendente.configExistente as ReturnType<typeof vi.fn>).mockResolvedValue({ system_prompt: PROMPT, agent_name: "Lia" });
    const { d, falas } = dialogoFalso(["deixa pra depois"], s);
    const r = await ACOES.atendente(d);
    expect(s.atendente.gerar).not.toHaveBeenCalled();
    expect(falas[0]).toBe("A Lia já tinha um perfil salvo; vou seguir com ele.");
    expect(r.pulou).toBe(true);
    expect(s.atendente.salvar).not.toHaveBeenCalled();
  });
});

describe("funil", () => {
  it("aplica o funil do setor sem perguntar e conta onde ajustar", async () => {
    const { d, falas, ordem } = dialogoFalso([], s);
    const r = await ACOES.funil(d);
    expect(falas).toEqual([]);
    expect(ordem).toEqual([]);
    expect(s.funil.aplicar).toHaveBeenCalledWith({ stages: ["Contato inicial", "Consulta agendada", "Avaliação", "Proposta de tratamento", "Em tratamento", "Alta"], lossReasons: expect.any(Array) });
    expect(r.resumo).toBe("Deixei também um funil de vendas para saúde: Contato inicial → Consulta agendada → Avaliação → Proposta de tratamento → Em tratamento → Alta. Se quiser outras etapas, é em Configurações › Funil.");
  });

  it("com negócios no funil renomeia em vez de recriar, e diz isso", async () => {
    (s.funil.contarNegocios as ReturnType<typeof vi.fn>).mockResolvedValue(3);
    (s.funil.aplicar as ReturnType<typeof vi.fn>).mockResolvedValue({ substituiu: false, etapas: 6 });
    const { d } = dialogoFalso([], s);
    const r = await ACOES.funil(d);
    expect(r.resumo).toContain("seus 3 negócios ficaram onde estavam");
  });

  describe("com o funil que veio com os dados (marca funil:)", () => {
    const comMarca = (marca: string) => ({ ...ctx(), concluidas: ["dados", marca] });

    it("da planilha: não aplica nada e conta o funil que manteve, com as etapas", async () => {
      const { d, falas } = dialogoFalso([], s, comMarca("funil:planilha"));
      const r = await ACOES.funil(d);
      expect(s.funil.aplicar).not.toHaveBeenCalled();
      expect(falas).toEqual([]);
      expect(r).toEqual({ resumo: "Mantive o funil que veio da sua planilha: Prospecção, Proposta e Fechamento." });
    });

    it("de um CRM: o nome dele na frase", async () => {
      const { d } = dialogoFalso([], s, comMarca("funil:pipedrive"));
      const r = await ACOES.funil(d);
      expect(s.funil.aplicar).not.toHaveBeenCalled();
      expect(r.resumo).toBe("Mantive o funil que veio do Pipedrive: Prospecção, Proposta e Fechamento.");
    });

    it("mais de 6 etapas: as 5 primeiras e “e mais N”", async () => {
      (s.funil.etapasAtuais as ReturnType<typeof vi.fn>).mockResolvedValue(["A", "B", "C", "D", "E", "F", "G", "H"]);
      const { d } = dialogoFalso([], s, comMarca("funil:planilha"));
      const r = await ACOES.funil(d);
      expect(r.resumo).toBe("Mantive o funil que veio da sua planilha: A, B, C, D, E e mais 3.");
    });

    it("sem conseguir ler as etapas: a frase sai sem a lista, e a etapa não fica pulada", async () => {
      (s.funil.etapasAtuais as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("rede"));
      const { d } = dialogoFalso([], s, comMarca("funil:planilha"));
      const r = await ACOES.funil(d);
      expect(r).toEqual({ resumo: "Mantive o funil que veio da sua planilha." });
    });

    it("da planilha ou do CRM: acrescenta os motivos de perda do setor, sem mexer nas etapas", async () => {
      const { d } = dialogoFalso([], s, comMarca("funil:planilha"));
      await ACOES.funil(d);
      expect(s.funil.acrescentarMotivos).toHaveBeenCalledWith(["Preço", "Escolheu outro profissional", "Não tinha disponibilidade", "Plano de saúde não cobre"]);
      expect(s.funil.aplicar).not.toHaveBeenCalled();
    });

    it("o setor da conversa vale antes do da organização", async () => {
      const c = { ...comMarca("funil:pipedrive"), respostas: { "ia.nome": "Lia", "empresa.setor": "imobiliario" } };
      const { d } = dialogoFalso([], s, c);
      await ACOES.funil(d);
      expect(s.funil.acrescentarMotivos).toHaveBeenCalledWith(expect.arrayContaining(["Escolheu outra imobiliária"]));
    });

    it("os motivos não entram: a frase do funil sai igual", async () => {
      (s.funil.acrescentarMotivos as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("rede"));
      const { d } = dialogoFalso([], s, comMarca("funil:planilha"));
      const r = await ACOES.funil(d);
      expect(r).toEqual({ resumo: "Mantive o funil que veio da sua planilha: Prospecção, Proposta e Fechamento." });
    });

    it("mantido: a frase própria, sem ler nem aplicar o funil", async () => {
      const { d } = dialogoFalso([], s, comMarca("funil:mantido"));
      const r = await ACOES.funil(d);
      expect(s.funil.aplicar).not.toHaveBeenCalled();
      expect(s.funil.acrescentarMotivos).not.toHaveBeenCalled();
      expect(s.funil.etapasAtuais).not.toHaveBeenCalled();
      expect(r).toEqual({ resumo: "Mantive o funil como está, para não mexer nos negócios que vieram com os seus dados." });
    });

    it("marca desconhecida vale como sem marca: o funil do setor", async () => {
      const { d } = dialogoFalso([], s, comMarca("funil:outra-coisa"));
      await ACOES.funil(d);
      expect(s.funil.aplicar).toHaveBeenCalled();
    });

    it("etapasEmTexto: uma, duas, seis e sete", () => {
      expect(etapasEmTexto(["A"])).toBe("A");
      expect(etapasEmTexto(["A", "B"])).toBe("A e B");
      expect(etapasEmTexto(["A", "B", "C", "D", "E", "F"])).toBe("A, B, C, D, E e F");
      expect(etapasEmTexto(["A", "B", "C", "D", "E", "F", "G"])).toBe("A, B, C, D, E e mais 2");
    });
  });

  describe("com o CRM guardado (crm_model): o funil aprovado não é trocado", () => {
    const MODELO = fecharModelo({ objetivos: ["vender"], principal: "vender", texto_livre: "", areas: ["negocios", "contatos"], abre_em: "negocios" }, "user-1");
    let org: Record<string, unknown>;
    beforeEach(() => {
      org = { name: "Clínica Sorriso", business_sector: "saude", crm_model: MODELO };
      s.org = () => org;
    });

    it("com etapas: não aplica, acrescenta os motivos do setor e diz o funil que manteve", async () => {
      const { d } = dialogoFalso([], s);
      const r = await ACOES.funil(d);
      expect(s.funil.aplicar).not.toHaveBeenCalled();
      expect(s.funil.acrescentarMotivos).toHaveBeenCalledWith(["Preço", "Escolheu outro profissional", "Não tinha disponibilidade", "Plano de saúde não cobre"]);
      expect(r).toEqual({ resumo: "Mantive o funil do seu CRM: Prospecção, Proposta e Fechamento. Se quiser outras etapas, é em Configurações › Funil." });
    });

    it("os motivos não entram: a frase sai igual e a conversa segue", async () => {
      (s.funil.acrescentarMotivos as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("rede"));
      const { d } = dialogoFalso([], s);
      const r = await ACOES.funil(d);
      expect(r.pulou).toBeFalsy();
      expect(r.resumo).toBe("Mantive o funil do seu CRM: Prospecção, Proposta e Fechamento. Se quiser outras etapas, é em Configurações › Funil.");
    });

    it("sem conseguir ler as etapas: não aplica nada, e a frase sai sem a lista", async () => {
      (s.funil.etapasAtuais as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("rede"));
      const { d } = dialogoFalso([], s);
      const r = await ACOES.funil(d);
      expect(s.funil.aplicar).not.toHaveBeenCalled();
      expect(r).toEqual({ resumo: "Mantive o funil do seu CRM. Se quiser outras etapas, é em Configurações › Funil." });
    });

    it("funil vazio (sem etapa nenhuma): aplica o do setor, como sempre", async () => {
      (s.funil.etapasAtuais as ReturnType<typeof vi.fn>).mockResolvedValue([" "]);
      const { d } = dialogoFalso([], s);
      const r = await ACOES.funil(d);
      expect(s.funil.aplicar).toHaveBeenCalledWith(expect.objectContaining({ stages: ["Contato inicial", "Consulta agendada", "Avaliação", "Proposta de tratamento", "Em tratamento", "Alta"] }));
      expect(r.resumo).toContain("Deixei também um funil de vendas para saúde");
    });

    it("a marca funil: continua na frente", async () => {
      const { d } = dialogoFalso([], s, { ...ctx(), concluidas: ["dados", "funil:planilha"] });
      const r = await ACOES.funil(d);
      expect(s.funil.aplicar).not.toHaveBeenCalled();
      expect(r).toEqual({ resumo: "Mantive o funil que veio da sua planilha: Prospecção, Proposta e Fechamento." });
    });

    it("lê a organização de agora: o modelo que chegou depois de a conversa montar vale", async () => {
      org = { name: "Clínica Sorriso", business_sector: "saude" };
      const { d } = dialogoFalso([], s);
      org = { ...org, crm_model: MODELO };
      await ACOES.funil(d);
      expect(s.funil.aplicar).not.toHaveBeenCalled();
    });

    it.each([
      ["sem modelo", undefined],
      ["modelo que esta versão não conhece", { versao: 99 }],
    ])("%s: o funil do setor, como hoje", async (_nome, cru) => {
      org = { name: "Clínica Sorriso", business_sector: "saude", crm_model: cru };
      const { d } = dialogoFalso([], s);
      await ACOES.funil(d);
      expect(s.funil.aplicar).toHaveBeenCalledTimes(1);
      expect(s.funil.etapasAtuais).not.toHaveBeenCalled();
    });
  });

  it("falha ao aplicar: conta, e “depois” deixa o funil como estava", async () => {
    (s.funil.aplicar as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("sem permissão"));
    const { d, falas } = dialogoFalso(["deixa pra depois"], s);
    const r = await ACOES.funil(d);
    expect(falas).toContain("Não deu certo: sem permissão");
    expect(r.pulou).toBe(true);
  });
});

describe("revisão (o “Voltar” da barra)", () => {
  const DESCRICAO = "Clínica odontológica com implantes e ortodontia para adultos.";
  const revisaoDoNegocio = (org: Record<string, unknown>): ContextoConversa => ({ ...ctx(), parte: "negocio", revisao: true, org });
  /** O diálogo de mentira, guardando também as opções de cada pergunta. */
  function comOpcoes(respostas: string[], c: ContextoConversa) {
    const t = dialogoFalso(respostas, s, c);
    const opcoes: OpcoesDaPergunta[] = [];
    const perguntar = t.d.perguntar;
    t.d.perguntar = async (p, o = {}) => {
      opcoes.push(o);
      return perguntar(p, o);
    };
    return { ...t, opcoes };
  }

  it("negócio: o campo vem com o resumo guardado; enviar igual mantém, sem IA e sem gravar", async () => {
    const { d, falas, opcoes } = comOpcoes([`  ${DESCRICAO}\n`], revisaoDoNegocio({ name: "Clínica Sorriso", business_description: DESCRICAO }));
    const r = await ACOES.negocio(d);
    expect(falas.slice(0, 2)).toEqual([
      "Este é o resumo que eu guardei do seu negócio.",
      "Se algo mudou, edite e envie. Se está certo, é só enviar.",
    ]);
    expect(opcoes[0].valorInicial).toBe(DESCRICAO);
    expect(s.negocio.extrair).not.toHaveBeenCalled();
    expect(s.negocio.gravar).not.toHaveBeenCalled();
    expect(r).toEqual({ resumo: "Combinado, fica como está." });
  });

  it("negócio: o resumo editado é entendido de novo e gravado, e a fala diz que atualizou", async () => {
    const editado = `${DESCRICAO} Agora também atendemos crianças.`;
    const { d, falas } = comOpcoes([editado], revisaoDoNegocio({ name: "Clínica Sorriso", business_description: DESCRICAO }));
    const r = await ACOES.negocio(d);
    expect(s.negocio.extrair).toHaveBeenCalledWith(editado);
    expect(s.negocio.gravar).toHaveBeenCalledTimes(1);
    expect(falas.at(-1)).toBe("Pronto, atualizei.");
    expect(r).toEqual({ etapasTambem: ["voce", "publico"] });
  });

  it("negócio: sem resumo guardado, a revisão faz a pergunta de sempre, sem campo preenchido", async () => {
    const { d, falas, opcoes } = comOpcoes(["Somos a Clínica Sorriso, fazemos implantes."], revisaoDoNegocio({ name: "Clínica Sorriso", business_description: "  " }));
    await ACOES.negocio(d);
    expect(falas[0]).toContain("Me conta da Clínica Sorriso");
    expect(opcoes[0].valorInicial).toBeUndefined();
    expect(s.negocio.extrair).toHaveBeenCalled();
  });

  it("atendente: abre a guardada; aprovar sem mudar não grava versão nova nem gera outra", async () => {
    (s.atendente.configExistente as ReturnType<typeof vi.fn>).mockResolvedValue({ system_prompt: PROMPT, agent_name: "Lia" });
    const { d, falas } = dialogoFalso(["parece bom"], s, { ...ctx(), revisao: true });
    const r = await ACOES.atendente(d);
    expect(falas[0]).toBe("Esta é a Lia, como está hoje.");
    expect(s.atendente.gerar).not.toHaveBeenCalled();
    expect(s.atendente.salvar).not.toHaveBeenCalled();
    expect(r).toEqual({ resumo: "A Lia continua como estava." });
  });

  it("atendente: “deixar para depois” mantém a que existe, sem marcar a etapa como pulada", async () => {
    (s.atendente.configExistente as ReturnType<typeof vi.fn>).mockResolvedValue({ system_prompt: PROMPT, agent_name: "Lia" });
    const { d } = dialogoFalso(["deixa pra depois"], s, { ...ctx(), revisao: true });
    const r = await ACOES.atendente(d);
    expect(r.pulou).toBeUndefined();
    expect(r).toEqual({ resumo: "A Lia continua como estava." });
    expect(s.atendente.salvar).not.toHaveBeenCalled();
  });

  it("atendente: um pedido de mudança reescreve e grava, como fora da revisão", async () => {
    (s.atendente.configExistente as ReturnType<typeof vi.fn>).mockResolvedValue({ system_prompt: PROMPT, agent_name: "Lia" });
    const { d } = dialogoFalso(["deixa mais formal e sem emojis, por favor", "parece bom"], s, { ...ctx(), revisao: true });
    await ACOES.atendente(d);
    expect(s.atendente.gerar).toHaveBeenCalledWith("Lia", "deixa mais formal e sem emojis, por favor");
    expect(s.atendente.salvar).toHaveBeenCalledTimes(1);
  });

  it("atendente: sem atendente guardada (ela tinha ficado para depois), a revisão escreve uma como da primeira vez", async () => {
    const { d, falas } = dialogoFalso(["parece bom"], s, { ...ctx(), revisao: true });
    await ACOES.atendente(d);
    expect(falas[0]).toContain("Agora a sua atendente.");
    expect(s.atendente.gerar).toHaveBeenCalled();
    expect(s.atendente.salvar).toHaveBeenCalledTimes(1);
  });
});

describe("revisão da atendente, quando algo falha", () => {
  const revisao = (): ContextoConversa => ({ ...ctx(), revisao: true });
  beforeEach(() => {
    (s.atendente.configExistente as ReturnType<typeof vi.fn>).mockResolvedValue({ system_prompt: PROMPT, agent_name: "Lia" });
  });

  it("a IA falha ao reescrever: “deixo como está” mantém a guardada, sem rascunho e sem desativar", async () => {
    (s.atendente.gerar as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("IA fora"));
    const { d, falas } = dialogoFalso(["deixa mais formal, por favor", "deixa como está"], s, revisao());
    const r = await ACOES.atendente(d);
    expect(falas).toContain("Não consegui reescrever a Lia agora: IA fora");
    expect(falas).toContain("Quer que eu tente de novo, ou deixo como está?");
    expect(s.atendente.salvar).not.toHaveBeenCalled();
    expect(r).toEqual({ resumo: "A Lia continua como estava." });
    expect(falas.some((f) => f.includes("desativada"))).toBe(false);
  });

  it("a IA falha ao reescrever: “tenta de novo” reescreve e grava", async () => {
    (s.atendente.gerar as ReturnType<typeof vi.fn>)
      .mockRejectedValueOnce(new Error("IA fora"))
      .mockResolvedValueOnce({ system_prompt: PROMPT, faqs: [], objections: [] });
    const { d } = dialogoFalso(["deixa mais formal, por favor", "tenta de novo", "parece bom"], s, revisao());
    await ACOES.atendente(d);
    expect(s.atendente.gerar).toHaveBeenCalledTimes(2);
    expect(s.atendente.salvar).toHaveBeenCalledTimes(1);
  });

  it("pediu outro nome e depois desistiu: continua a do nome guardado", async () => {
    const { d } = dialogoFalso(["chama ela de Bia", "deixa pra depois"], s, revisao());
    const r = await ACOES.atendente(d);
    expect(r).toEqual({ resumo: "A Lia continua como estava." });
  });

  it("a gravação da mudança falha: a guardada continua valendo e a etapa não vira pulada", async () => {
    (s.atendente.salvar as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("banco fora"));
    const { d } = dialogoFalso(["deixa mais formal, por favor", "parece bom", "deixa pra depois"], s, revisao());
    const r = await ACOES.atendente(d);
    expect(r.pulou).toBeUndefined();
    expect(r.resumo).toBe("Não consegui gravar a mudança agora. A atendente de antes continua valendo.");
  });

  it("a mudança grava, mas a base de conhecimento falha: não diz que a de antes continua valendo", async () => {
    (s.atendente.importarFaqs as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("banco fora"));
    const { d } = dialogoFalso(["deixa mais formal, por favor", "parece bom", "deixa pra depois"], s, revisao());
    const r = await ACOES.atendente(d);
    expect(s.atendente.salvar).toHaveBeenCalledTimes(1);
    expect(r.pulou).toBeUndefined();
    expect(r.resumo).toBe(
      "A mudança na Lia ficou gravada. As perguntas frequentes e as objeções do seu setor não entraram na base de conhecimento.",
    );
  });
});

describe("mensagemDe", () => {
  it("lê o texto do erro do banco, que chega como objeto comum", async () => {
    const { mensagemDe } = await import("./comum");
    expect(mensagemDe({ message: "duplicate key value", code: "23505" })).toBe("duplicate key value");
    expect(mensagemDe(new Error("caiu"))).toBe("caiu");
    expect(mensagemDe("texto")).toBe("texto");
    expect(mensagemDe({})).toBe("[object Object]");
  });
});
