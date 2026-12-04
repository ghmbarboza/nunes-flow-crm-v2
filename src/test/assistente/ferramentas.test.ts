// As ferramentas do assistente (supabase/functions/_shared/assistente/
// ferramentas.ts): a de proposta e a do fato só para administrador, e as leituras da tela de IA.
import { describe, expect, it } from "vitest";

// ferramentas.ts importa tipos do esm.sh e o ai.ts (Deno), que o tsc do app não
// resolve: o vitest carrega o módulo por um caminho em variável, que o tsc não segue.
type Ferramenta = { name: string; description: string; parameters: Record<string, unknown> };
interface ModuloFerramentas {
  FERRAMENTA_ABRIR_TELA: Ferramenta;
  FERRAMENTA_OTIMIZAR_PROMPT: Ferramenta;
  FERRAMENTA_SUGERIR_FATO: Ferramenta;
  FERRAMENTAS_DA_TELA_DE_IA: Ferramenta[];
  FERRAMENTAS_ASSISTENTE: Ferramenta[];
  ferramentasDoAssistente(ehAdmin: boolean): Ferramenta[];
  SO_PARA_ADMINISTRADOR: ReadonlySet<string>;
  executarFerramentaAssistente(ctx: unknown, nome: string, args: Record<string, unknown>): Promise<string>;
  rotaValida(caminho: string): boolean;
  limparLinks(texto: string): string;
}
const caminho = "../../../supabase/functions/_shared/assistente/ferramentas";
const {
  FERRAMENTA_ABRIR_TELA, FERRAMENTA_OTIMIZAR_PROMPT, FERRAMENTA_SUGERIR_FATO, FERRAMENTAS_ASSISTENTE, FERRAMENTAS_DA_TELA_DE_IA, SO_PARA_ADMINISTRADOR,
  executarFerramentaAssistente, ferramentasDoAssistente, rotaValida, limparLinks,
} =
  (await import(/* @vite-ignore */ caminho)) as ModuloFerramentas;

const nomes = (lista: { name: string }[]) => lista.map((f) => f.name);

describe("ferramentasDoAssistente", () => {
  it("membro não recebe otimizar_prompt_ia", () => {
    expect(nomes(ferramentasDoAssistente(false))).not.toContain("otimizar_prompt_ia");
  });

  it("administrador recebe otimizar_prompt_ia, com o pedido e o mensagem_id; o escopo não é argumento", () => {
    expect(nomes(ferramentasDoAssistente(true))).toContain("otimizar_prompt_ia");
    expect(FERRAMENTA_OTIMIZAR_PROMPT.name).toBe("otimizar_prompt_ia");
    const propriedades = Object.keys((FERRAMENTA_OTIMIZAR_PROMPT.parameters as { properties: object }).properties);
    expect(propriedades).toEqual(["pedido", "mensagem_id"]);
    // Quem decide se o prompt é revisto inteiro é o servidor (lerPedido).
    expect(propriedades).not.toContain("inteiro");
    expect((FERRAMENTA_OTIMIZAR_PROMPT.parameters as { required: string[] }).required).toEqual(["pedido"]);
  });

  it("sugerir_fato e respostas_da_ia são só do administrador", () => {
    expect(FERRAMENTA_SUGERIR_FATO.name).toBe("sugerir_fato");
    expect((FERRAMENTA_SUGERIR_FATO.parameters as { required: string[] }).required).toEqual(["titulo", "texto"]);
    expect(nomes(FERRAMENTAS_DA_TELA_DE_IA)).toContain("respostas_da_ia");
    expect(nomes(ferramentasDoAssistente(true))).toEqual(expect.arrayContaining(["sugerir_fato", "respostas_da_ia"]));
    expect(nomes(ferramentasDoAssistente(false))).not.toContain("sugerir_fato");
    expect(nomes(ferramentasDoAssistente(false))).not.toContain("respostas_da_ia");
    expect(nomes(FERRAMENTAS_ASSISTENTE)).not.toContain("respostas_da_ia");
  });

  it("a lista padrão não tem a de proposta e não cresce a cada chamada", () => {
    const antes = FERRAMENTAS_ASSISTENTE.length;
    ferramentasDoAssistente(true);
    ferramentasDoAssistente(true);
    expect(FERRAMENTAS_ASSISTENTE.length).toBe(antes);
    expect(nomes(FERRAMENTAS_ASSISTENTE)).not.toContain("otimizar_prompt_ia");
  });

  it("as leituras da tela de IA (config_ia e pendencias_conhecimento) são só do administrador", () => {
    expect(nomes(ferramentasDoAssistente(true))).toEqual(expect.arrayContaining(["config_ia", "perfil_empresa", "pendencias_conhecimento", "estado_da_conta"]));
    expect(nomes(ferramentasDoAssistente(false))).not.toContain("config_ia");
    expect(nomes(ferramentasDoAssistente(false))).not.toContain("pendencias_conhecimento");
    expect(nomes(FERRAMENTAS_ASSISTENTE)).not.toContain("config_ia");
    expect([...SO_PARA_ADMINISTRADOR].sort()).toEqual(["config_ia", "otimizar_prompt_ia", "pendencias_conhecimento", "respostas_da_ia", "sugerir_fato"]);
  });

  it("perfil_empresa e estado_da_conta valem para todos (o que a empresa vende serve a qualquer pessoa da equipe)", () => {
    expect(nomes(ferramentasDoAssistente(false))).toEqual(expect.arrayContaining(["perfil_empresa", "estado_da_conta"]));
  });

  it("o executor comum nunca cria proposta: otimizar_prompt_ia é só da function", async () => {
    const ctx = { db: {}, orgId: "org1", userId: "u1" };
    expect(JSON.parse(await executarFerramentaAssistente(ctx, "otimizar_prompt_ia", { pedido: "x" }))).toEqual({ erro: "Ferramenta desconhecida." });
  });

  it("o executor comum nunca prepara fato: sugerir_fato é só da function", async () => {
    const ctx = { db: {}, orgId: "org1", userId: "u1" };
    expect(JSON.parse(await executarFerramentaAssistente(ctx, "sugerir_fato", { titulo: "x", texto: "y" }))).toEqual({ erro: "Ferramenta desconhecida." });
  });

  it("respostas_da_ia passa pelo executor comum (leitura com o JWT da pessoa)", async () => {
    // conversa_id inválido nem chega ao banco: o db vazio não é tocado.
    const ctx = { db: {}, orgId: "org1", userId: "u1" };
    expect(JSON.parse(await executarFerramentaAssistente(ctx, "respostas_da_ia", { conversa_id: "x" }))).toMatchObject({ motivo: "sem_conversa", total: 0 });
  });
});

// Abrir a tela pedida (docs/spec-assistente-abrir-tela.md, T1).
describe("abrir_tela", () => {
  const tela = (FERRAMENTA_ABRIR_TELA.parameters as { properties: { tela: { enum: string[]; description: string } } }).properties.tela;

  it("está nas listas dos dois papéis, uma vez só", () => {
    for (const ehAdmin of [true, false]) {
      expect(nomes(ferramentasDoAssistente(ehAdmin)).filter((n) => n === "abrir_tela")).toHaveLength(1);
    }
    expect(FERRAMENTA_ABRIR_TELA.name).toBe("abrir_tela");
  });

  it("não é só de administrador: quem recusa a tela de administrador é o abrirTela", () => {
    expect(SO_PARA_ADMINISTRADOR.has("abrir_tela")).toBe(false);
  });

  it("recebe só a tela, um id do catálogo, e a descrição do argumento traz o nome de cada uma", async () => {
    const { TELAS_DO_APP } = await import("../../../supabase/functions/_shared/assistente/telas");
    expect((FERRAMENTA_ABRIR_TELA.parameters as { required: string[] }).required).toEqual(["tela"]);
    expect(Object.keys((FERRAMENTA_ABRIR_TELA.parameters as { properties: object }).properties)).toEqual(["tela"]);
    expect(tela.enum).toEqual(TELAS_DO_APP.map((t) => t.id));
    for (const t of TELAS_DO_APP) expect(tela.description).toContain(`${t.id} (${t.rotulo})`);
  });

  it("a descrição diz quando abrir, quando só explicar e o que responder em cada retorno", () => {
    const d = FERRAMENTA_ABRIR_TELA.description;
    expect(d).toMatch(/ir, abrir ou achar uma tela/);
    expect(d).toContain("onde fica");
    expect(d).toMatch(/Não use em 'como eu faço\.\.\.': aí não abra nada, explique os passos e ponha o link da tela/);
    expect(d).toContain("com abriu, uma linha só, 'Abri <nome da tela>.', sem link e sem caminho");
    expect(d).toContain("com jaEsta, 'Você já está em <nome da tela>.'");
    expect(d).toContain("com erro, explique o erro");
    expect(d).not.toMatch(/[—–]/);
  });

  it("a descrição diz para não usá-la junto com proposta, Fato ou diagnóstico (a tela não abriria)", () => {
    expect(FERRAMENTA_ABRIR_TELA.description).toContain(
      "Não use junto com uma proposta, um Fato ou o diagnóstico de uma resposta errada: nesses casos a tela não abre.",
    );
  });

  it("o executor comum não a conhece: ela só roda na function", async () => {
    const ctx = { db: {}, orgId: "org1", userId: "u1" };
    expect(JSON.parse(await executarFerramentaAssistente(ctx, "abrir_tela", { tela: "negocios" }))).toEqual({ erro: "Ferramenta desconhecida." });
  });
});

describe("os links da resposta e a pontuação", () => {
  it("a resposta nova não manda para /lead-scoring: o link vira texto", () => {
    expect(rotaValida("/lead-scoring")).toBe(false);
    expect(limparLinks("Veja [a pontuação](/lead-scoring).")).toBe("Veja a pontuação.");
  });

  it("os links de Contatos por pontuação e das regras continuam", () => {
    expect(rotaValida("/contacts?ordem=pontuacao")).toBe(true);
    expect(rotaValida("/settings/pontuacao")).toBe(true);
    const texto = "Em [Contatos](/contacts?ordem=pontuacao) e nas [regras](/settings/pontuacao).";
    expect(limparLinks(texto)).toBe(texto);
  });
});
