// As leituras da IA de atendimento (supabase/functions/_shared/assistente/
// configIa.ts): os formatadores puros e o que a leitura pede ao banco.
import { describe, expect, it } from "vitest";

// configIa.ts importa o tipo do client do esm.sh, que o tsc do app não resolve:
// o vitest carrega o módulo por um caminho em variável, que o tsc não segue.
type Json = Record<string, unknown>;
type BrutoConfigIA = { config: Json | null; perfis: Json[]; agendaLigadaParaIA: boolean | null; linkDeAgendamento: string | null };
type CtxLeitura = { db: unknown; orgId: string };
type Lista<K extends string> = { link: string; total: number } & Record<K, Json[]>;
interface ModuloConfigIa {
  AVISO_DO_PROMPT: string; MAX_FATO: number; MAX_PERGUNTA: number; MAX_PROMPT_NO_CHAT: number;
  configIA(ctx: CtxLeitura, o: { promptCompleto: boolean; semPrompt?: boolean }): Promise<Json>;
  fatosDaBase(ctx: CtxLeitura, limite?: number): Promise<Lista<"fatos">>;
  pendenciasConhecimento(ctx: CtxLeitura, limite?: number): Promise<Lista<"pendencias">>;
  perfilEmpresa(ctx: CtxLeitura): Promise<Json>;
  formatarConfigIA(b: BrutoConfigIA, o: { promptCompleto: boolean; semPrompt?: boolean }): Json;
  formatarFatos(linhas: Json[], limite?: number): Lista<"fatos">;
  formatarPendencias(linhas: Json[], limite?: number): Lista<"pendencias">;
  formatarPerfilEmpresa(org: Json | null): Json;
  resumoDoHorario(wh: unknown): string[] | "sempre";
}
const caminho = "../../../supabase/functions/_shared/assistente/configIa";
const {
  AVISO_DO_PROMPT, MAX_FATO, MAX_PERGUNTA, MAX_PROMPT_NO_CHAT, configIA, fatosDaBase, formatarConfigIA, formatarFatos,
  formatarPendencias, formatarPerfilEmpresa, pendenciasConhecimento, perfilEmpresa, resumoDoHorario,
} = (await import(/* @vite-ignore */ caminho)) as ModuloConfigIa;

const CONFIG = {
  agent_name: "Ana",
  agent_tone: "amigável",
  agent_objective: "Marcar a visita",
  system_prompt: "P".repeat(5_000),
  prompt_version: 4,
  is_active: true,
  human_trigger_rules: { keywords: ["gerente"], negative_sentiment: true, purchase_intent: { keywords: ["comprar"], notify: true, take_over: false, move_to_stage_id: "s1" } },
  max_ai_turns_before_human: 8,
  working_hours: { mon: { enabled: true, start: "08:00", end: "18:00" }, tue: { enabled: false, start: "08:00", end: "18:00" } },
  voice_enabled: true,
  voice_response_mode: "mirror",
  fallback_message: "Já te respondo.",
  funnel_actions: { enabled: true, mode: "suggest", allowed_stage_ids: [] },
};
const BRUTO: BrutoConfigIA = {
  config: CONFIG,
  perfis: [{ source: "meta_ads", label: "Anúncio", instruction: "Comece pelo produto do anúncio.", funnel_mode: "auto", is_active: true }],
  agendaLigadaParaIA: true,
  linkDeAgendamento: "https://cal.com/loja",
};

describe("formatarConfigIA", () => {
  it(`no chat, corta o prompt em ${MAX_PROMPT_NO_CHAT} com o aviso`, () => {
    const r = formatarConfigIA(BRUTO, { promptCompleto: false }) as { prompt: { texto: string; aviso?: string; versao: number; tamanho: number } };
    expect(r.prompt.texto).toHaveLength(MAX_PROMPT_NO_CHAT);
    expect(r.prompt.aviso).toBe(AVISO_DO_PROMPT);
    expect(AVISO_DO_PROMPT).toBe("o prompt completo está em /settings/ia");
    expect(r.prompt.versao).toBe(4);
    expect(r.prompt.tamanho).toBe(5_000);
  });

  it("prompt curto vai inteiro, sem aviso", () => {
    const r = formatarConfigIA({ ...BRUTO, config: { ...CONFIG, system_prompt: "Curto." } }, { promptCompleto: false }) as { prompt: Record<string, unknown> };
    expect(r.prompt.texto).toBe("Curto.");
    expect("aviso" in r.prompt).toBe(false);
  });

  it("para o otimizador sai sem o prompt", () => {
    const r = formatarConfigIA(BRUTO, { promptCompleto: false, semPrompt: true }) as { prompt: Record<string, unknown> };
    expect(r.prompt).toEqual({ versao: 4, tamanho: 5_000 });
    expect(JSON.stringify(r)).not.toContain("PPPP");
  });

  it("o resto da configuração: personalidade, comportamento, origens, funil e agenda", () => {
    const r = formatarConfigIA(BRUTO, { promptCompleto: true });
    expect(r).toMatchObject({
      link: "/settings/ia",
      ligada: true,
      personalidade: { nome: "Ana", tom: "amigável", objetivo: "Marcar a visita" },
      prompt: { texto: CONFIG.system_prompt },
      comportamento: {
        passar_para_humano: { palavras_chave: ["gerente"], sentimento_negativo: true, intencao_de_compra: { palavras_chave: ["comprar"], avisa_a_equipe: true, passa_para_humano: false, move_de_etapa: true } },
        max_turnos_antes_do_humano: 8,
        horario: ["Segunda 08:00 às 18:00", "Terça fechado", "Quarta sem horário definido", "Quinta sem horário definido", "Sexta sem horário definido", "Sábado sem horário definido", "Domingo sem horário definido"],
        voz: { ligada: true, modo: "mirror" },
        mensagem_quando_falha: "Já te respondo.",
      },
      perfis_por_origem: { link: "/settings/ia?aba=origens", perfis: [{ origem: "meta_ads", nome: "Anúncio", instrucao: "Comece pelo produto do anúncio.", modo_no_funil: "auto", ativo: true }] },
      no_funil: { pode_mover: true, modo: "só sugere" },
      agenda: { ligada_para_a_ia: true, link_de_agendamento: "https://cal.com/loja" },
    });
  });

  it("sem configuração: diz que a IA não foi configurada", () => {
    expect(formatarConfigIA({ ...BRUTO, config: null }, { promptCompleto: false })).toMatchObject({ link: "/settings/ia", configurada: false });
  });

  it("horário: vazio é sempre; o formato legado também é lido", () => {
    expect(resumoDoHorario({})).toBe("sempre");
    expect(resumoDoHorario(null)).toBe("sempre");
    expect(resumoDoHorario({ days: [1, 5], start: "09:00", end: "17:00" })).toEqual(["Segunda 09:00 às 17:00", "Sexta 09:00 às 17:00"]);
  });

  it("horário misto (o achado de 14/09): o formato por dia vence o antigo, e dia ausente não é fechado", () => {
    const misto = { days: [1, 2, 3, 4, 5], start: "08:00", end: "18:00", mon: { enabled: true, start: "09:00", end: "18:00" }, sat: { enabled: false, start: "09:00", end: "12:00" } };
    expect(resumoDoHorario(misto)).toEqual([
      "Segunda 09:00 às 18:00",
      "Terça sem horário definido",
      "Quarta sem horário definido",
      "Quinta sem horário definido",
      "Sexta sem horário definido",
      "Sábado fechado",
      "Domingo sem horário definido",
    ]);
  });

  it("horário por dia sem enabled conta como aberto, como a IA lê (horario.ts)", () => {
    expect(resumoDoHorario({ mon: { start: "10:00", end: "16:00" } })[0]).toBe("Segunda 10:00 às 16:00");
  });
});

describe("formatarPerfilEmpresa", () => {
  it("as respostas do onboarding, com o link de /settings/empresa", () => {
    const r = formatarPerfilEmpresa({
      name: "Loja da Ana", business_sector: "Varejo", business_model: "b2c", business_description: "Roupas", target_audience: "Jovens",
      main_problem_solved: "Vestir bem", brand_tone: "leve", ai_prohibitions: "Não dar desconto", good_response_example: "Oi!",
      crm_model: { objetivos: ["vender"], principal: "vender", texto_livre: "Quero vender mais", areas: ["dashboard"] },
    });
    expect(r).toEqual({
      link: "/settings/empresa", nome: "Loja da Ana", setor: "Varejo", modelo_de_negocio: "b2c", descricao: "Roupas", publico_alvo: "Jovens",
      problema_que_resolve: "Vestir bem", tom_da_marca: "leve", o_que_a_ia_nao_pode: "Não dar desconto", exemplo_de_boa_resposta: "Oi!",
      modelo_do_crm: { objetivos: ["vender"], principal: "vender", o_que_escreveu: "Quero vender mais" },
      onboarding_respondido: true,
    });
  });

  it("onboarding em branco aparece como não respondido", () => {
    expect(formatarPerfilEmpresa({ name: "X", business_model: "b2b" })).toMatchObject({ onboarding_respondido: false, modelo_do_crm: null });
  });
});

describe("formatarPendencias", () => {
  it(`mais recentes primeiro, pergunta cortada em ${MAX_PERGUNTA}`, () => {
    const r = formatarPendencias([
      { question: "antiga", kind: "knowledge", created_at: "2026-11-01T10:00:00Z" },
      { question: "q".repeat(400), kind: "knowledge", created_at: "2026-11-18T10:00:00Z" },
      { question: "meio", kind: "knowledge", created_at: "2026-11-10T10:00:00Z" },
    ]);
    expect(r.link).toBe("/settings/ia?aba=knowledge");
    expect(r.pendencias.map((p) => String(p.pergunta).slice(0, 6))).toEqual(["qqqqqq", "meio", "antiga"]);
    expect(r.pendencias[0].pergunta).toHaveLength(MAX_PERGUNTA);
  });

  it("respeita o limite", () => {
    const linhas = Array.from({ length: 30 }, (_, i) => ({ question: `p${i}`, created_at: `2026-11-${String(i % 28 + 1).padStart(2, "0")}T00:00:00Z` }));
    expect(formatarPendencias(linhas).pendencias).toHaveLength(20);
    expect(formatarPendencias(linhas, 5).pendencias).toHaveLength(5);
  });
});

describe("formatarFatos", () => {
  it(`fato cortado em ${MAX_FATO}, sem os arquivados`, () => {
    const r = formatarFatos([
      { title: "Preço", fact: "f".repeat(300), category: "preco", status: "active" },
      { title: "Velho", fact: "x", category: "geral", status: "archived" },
    ]);
    expect(r.fatos).toEqual([{ titulo: "Preço", fato: "f".repeat(MAX_FATO), categoria: "preco", status: "active" }]);
    expect(r.link).toBe("/settings/ia?aba=knowledge");
  });
});

/** Banco falso: anota cada filtro e devolve a resposta combinada por tabela. */
function dbFalso(respostas: Record<string, { data: unknown; error: { message: string } | null }>) {
  const chamadas: unknown[][] = [];
  const db = {
    from(tabela: string) {
      const q: Record<string, unknown> = {};
      for (const metodo of ["select", "eq", "neq", "or", "order", "limit", "maybeSingle"]) {
        q[metodo] = (...args: unknown[]) => { chamadas.push([tabela, metodo, ...args]); return q; };
      }
      q.then = (ok: (v: unknown) => unknown, erro: (e: unknown) => unknown) => Promise.resolve(respostas[tabela] ?? { data: null, error: null }).then(ok, erro);
      return q;
    },
  };
  return { ctx: { db, orgId: "org1" } as unknown as CtxLeitura, chamadas };
}

describe("leituras no banco", () => {
  it("pendências: só as abertas da empresa, mais recentes primeiro", async () => {
    const { ctx, chamadas } = dbFalso({ unanswered_questions: { data: [{ question: "Tem estacionamento?", created_at: "2026-11-18T00:00:00Z" }], error: null } });
    const r = await pendenciasConhecimento(ctx);
    expect(r.pendencias[0].pergunta).toBe("Tem estacionamento?");
    expect(chamadas).toContainEqual(["unanswered_questions", "eq", "org_id", "org1"]);
    expect(chamadas).toContainEqual(["unanswered_questions", "eq", "status", "open"]);
    expect(chamadas).toContainEqual(["unanswered_questions", "order", "created_at", { ascending: false }]);
    expect(chamadas).toContainEqual(["unanswered_questions", "limit", 20]);
  });

  it("fatos: sem os arquivados, só os ativos e não vencidos, até 80", async () => {
    const { ctx, chamadas } = dbFalso({ knowledge_facts: { data: [], error: null } });
    const antes = Date.now();
    await fatosDaBase(ctx);
    expect(chamadas).toContainEqual(["knowledge_facts", "neq", "status", "archived"]);
    expect(chamadas).toContainEqual(["knowledge_facts", "eq", "is_active", true]);
    const filtro = chamadas.find((c) => c[0] === "knowledge_facts" && c[1] === "or")?.[2] as string;
    const [, quando] = /^expires_at\.is\.null,expires_at\.gt\.(.+)$/.exec(filtro) ?? [];
    expect(Date.parse(quando)).toBeGreaterThanOrEqual(antes - 1000);
    expect(Date.parse(quando)).toBeLessThanOrEqual(Date.now());
    expect(chamadas).toContainEqual(["knowledge_facts", "limit", 80]);
  });

  it("config_ia: lê a configuração, as origens, a agenda e o Cal.com ativo", async () => {
    const { ctx, chamadas } = dbFalso({
      ai_messaging_config: { data: CONFIG, error: null },
      ai_source_profiles: { data: BRUTO.perfis, error: null },
      scheduling_policies: { data: { ai_enabled: true }, error: null },
      integration_configs: { data: { config: { scheduling_link: " https://cal.com/loja " } }, error: null },
    });
    const r = await configIA(ctx, { promptCompleto: false });
    expect(r).toMatchObject({ agenda: { ligada_para_a_ia: true, link_de_agendamento: "https://cal.com/loja" } });
    expect(chamadas).toContainEqual(["integration_configs", "eq", "provider", "calcom"]);
    expect(chamadas).toContainEqual(["integration_configs", "eq", "is_active", true]);
  });

  it("erro na leitura principal sobe (a coleta do otimizador falha e grava falhou)", async () => {
    const { ctx } = dbFalso({ organizations: { data: null, error: { message: "sem permissão" } } });
    await expect(perfilEmpresa(ctx)).rejects.toThrow("sem permissão");
  });
});
