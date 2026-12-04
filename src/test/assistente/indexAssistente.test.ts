// Regressão da function assistente (supabase/functions/assistente/index.ts),
// lida pelo código-fonte: ela é Deno e não roda no vitest.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(resolve(__dirname, "../../../supabase/functions/assistente/index.ts"), "utf8");

describe("function assistente", () => {
  it("continua com cota, consulta obrigatória e links internos", () => {
    expect(codigo).toContain('db.rpc("consumir_cota_assistente"');
    expect(codigo).toContain("exigirFerramenta: true");
    expect(codigo).toContain("limparLinks(");
    expect(codigo).toContain("rotaValida(");
  });

  it("usa as ferramentas do papel e o prompt de instrucoes.ts", () => {
    expect(codigo).toContain("tools: ferramentasDoAssistente(ehAdmin)");
    expect(codigo).toContain('from "../_shared/assistente/instrucoes.ts"');
    expect(codigo).not.toContain("Você só consulta");
    expect(codigo).not.toMatch(/tools:\s*FERRAMENTAS_ASSISTENTE/);
  });

  it("o otimizador roda na tarefa otimizacao, com o limite dele", () => {
    expect(codigo).toContain('tarefa: "otimizacao"');
    expect(codigo).toContain("maxTokens: MAX_TOKENS_DO_OTIMIZADOR");
    expect(codigo).toContain('db.rpc("criar_proposta_assistente", { _org: orgId, _pedido: pedido })');
  });

  it("o otimizador tem o prazo total do pedido, contado da chegada dele", () => {
    expect(codigo).toMatch(/Deno\.serve\(async \(req\) => \{\s*(\/\/[^\n]*\n\s*)*const inicio = Date\.now\(\);/);
    expect(codigo).toContain("prazoFinalMs: inicio + PRAZO_TOTAL_DO_PEDIDO_MS");
    // A fila recebe o prazo: ela corta o fetch, inclusive o do último provedor.
    expect(codigo).toMatch(/tarefa: "otimizacao",[\s\S]*?prazoFinalMs,/);
  });

  it("membro é recusado nas ferramentas de administrador, com a frase certa para cada uma", () => {
    expect(codigo).toMatch(/if \(!ehAdmin && SO_PARA_ADMINISTRADOR\.has\(nome\)\) \{/);
    // Proposta e fato: a frase de quem muda; as leituras: a de quem vê.
    expect(codigo).toContain("const muda = nome === FERRAMENTA_OTIMIZAR_PROMPT.name || nome === FERRAMENTA_SUGERIR_FATO.name;");
    expect(codigo).toContain("return JSON.stringify({ erro: muda ? SO_ADMINISTRADOR : SO_ADMINISTRADOR_VE });");
    // A recusa vem antes de qualquer ferramenta rodar.
    const recusa = codigo.indexOf("if (!ehAdmin && SO_PARA_ADMINISTRADOR.has(nome))");
    expect(recusa).toBeGreaterThan(-1);
    expect(recusa).toBeLessThan(codigo.indexOf("if (nome === FERRAMENTA_SUGERIR_FATO.name)"));
    expect(recusa).toBeLessThan(codigo.indexOf("executarFerramentaAssistente(ctx, nome, args)"));
  });

  it("uma proposta por pedido, guardada só quando nasce; o pedido sai da conversa (nunca do argumento)", () => {
    expect(codigo).toContain("const tentativa = otimizacao ?? iniciarOtimizacao(deps, { pergunta, historico: historicoBruto }, {");
    expect(codigo).toMatch(/if \(r\.propostaId\) \{\s*otimizacao = tentativa;\s*propostaId = r\.propostaId;\s*caminho = r\.caminho \?\? caminho;/);
    expect(codigo).not.toContain("otimizacao ??=");
    expect(codigo).not.toMatch(/args\.pedido|args\[["']pedido["']\]/);
  });

  it("das opções do otimizar, só o mensagem_id vai; o escopo não vem do modelo", () => {
    expect(codigo).toContain('mensagemId: typeof args.mensagem_id === "string" ? args.mensagem_id : null,');
    expect(codigo).not.toMatch(/inteiro:\s*args|args\.inteiro|args\[["']inteiro["']\]/);
  });

  it("o ajuste chama a IA com o teto dele e o prazo final; o caso é lido com o JWT da pessoa", () => {
    expect(codigo).toMatch(/chamarAjuste: async \(\{ system, usuario, prazoFinalMs \}\) => \{[\s\S]*?tarefa: "otimizacao",\s*maxTokens: MAX_TOKENS_DO_AJUSTE,[\s\S]*?prazoFinalMs,\s*\}\);/);
    expect(codigo).toContain("lerCaso: (mensagemId) => lerCaso(ctx, mensagemId),");
    expect(codigo).toContain('import { MAX_TOKENS_DO_AJUSTE } from "../_shared/assistente/ajuste.ts";');
  });

  it("sugerir_fato roda na function, antes do roteamento comum, com o pedido das mensagens da pessoa", () => {
    const fato = codigo.indexOf("if (nome === FERRAMENTA_SUGERIR_FATO.name)");
    expect(fato).toBeGreaterThan(-1);
    expect(fato).toBeLessThan(codigo.indexOf("if (nome !== FERRAMENTA_OTIMIZAR_PROMPT.name) return executarFerramentaAssistente(ctx, nome, args);"));
    expect(codigo).toContain("const r = sugerirFato(args, { pergunta, historico: historicoBruto });");
    expect(codigo).toContain("if (r.fato) fato = r.fato;");
  });

  it("o corte do histórico guarda o começo e o fim da fala do assistente (a pergunta do diagnóstico fica no fim)", () => {
    expect(codigo).toContain("texto: cortarFala(m.papel, m.texto)");
    expect(codigo).toMatch(/if \(papel !== "assistente"\) return texto\.slice\(0, MAX_MENSAGEM\);/);
    expect(codigo).toContain("return `${texto.slice(0, metade)}\\n…\\n${texto.slice(-metade)}`;");
  });

  it("o caminho começa indefinido, e o chat que falha depois da proposta ou do fato não derruba a resposta", () => {
    expect(codigo).toContain('let caminho = undefined as "inteiro" | "ajuste" | undefined;');
    // A tela pedida (e o "já está") também segura a resposta (docs/spec-assistente-abrir-tela.md).
    expect(codigo).toContain("if (!propostaId && !fato && !navegar && !jaEsta) throw err;");
  });

  it("grava só a proposta que ainda está gerando, com o service role, e segue em segundo plano", () => {
    expect(codigo).toMatch(/admin\.from\("assistente_propostas"\)\.update\(campos\)[^;]*\.eq\("status", "gerando"\)/);
    expect(codigo).toContain("runtime.waitUntil(");
  });

  it("a resposta final sai de respostaFinal (casoDaResposta.ts), com o texto de links limpos, e vai inteira para o json", () => {
    // Os ramos (frase de reserva, fato, 502, caso) são testados em casoDaResposta.test.ts.
    expect(codigo).toContain("const final = respostaFinal({ texto: limparLinks(texto.trim()), vistas, ehAdmin, propostaId, caminho, fato, navegar, jaEsta });");
    expect(codigo).toContain("return json(final.corpo, final.status);");
    // Nenhum outro retorno ok depois do chat: a montagem mora só lá.
    expect(codigo).not.toMatch(/return json\(\{ ok: true, resposta/);
  });

  it("o caso sai do texto que a pessoa vê, só dos pares do respostas_da_ia deste pedido e só para admin (critério 7)", () => {
    // O papel vem da sessão, nunca do corpo do pedido.
    expect(codigo).toContain("const { userId, orgId, ehAdmin } = sessao.usuario;");
    expect(codigo).toContain("respostaFinal({ texto: limparLinks(texto.trim()), vistas, ehAdmin,");
    // As vistas nascem vazias a cada pedido, dentro do Deno.serve.
    expect(codigo).toMatch(/Deno\.serve\(async \(req\) => \{[\s\S]*const vistas: ParVisto\[\] = \[\];/);
    // Só o resultado do respostas_da_ia entra nas vistas.
    expect(codigo).toMatch(
      /if \(nome === FERRAMENTA_DAS_RESPOSTAS\) \{\s*const resultado = await executarFerramentaAssistente\(ctx, nome, args\);\s*vistas\.push\(\.\.\.paresDoResultado\(resultado\)\);\s*return resultado;\s*\}/,
    );
    expect(codigo.match(/vistas\.push\(/g)).toHaveLength(1);
    // A recusa do membro vem antes da leitura: membro nunca enche as vistas.
    expect(codigo.indexOf("if (!ehAdmin && SO_PARA_ADMINISTRADOR.has(nome))")).toBeLessThan(codigo.indexOf("if (nome === FERRAMENTA_DAS_RESPOSTAS)"));
  });

  // Abrir a tela pedida (docs/spec-assistente-abrir-tela.md, T1).
  describe("abrir_tela", () => {
    it("roda na function pelo abrirTela, com o papel da sessão e a tela já conferida", () => {
      expect(codigo).toContain('import { abrirTela, type TelaDoApp } from "../_shared/assistente/telas.ts";');
      expect(codigo).toMatch(
        /if \(nome === FERRAMENTA_ABRIR_TELA\.name\) \{[\s\S]*?const r = abrirTela\(\{ tela: args\.tela, ehAdmin, telaAtual: tela \}\);[\s\S]*?return JSON\.stringify\(r\.paraOModelo\);\s*\}/,
      );
      // A tela atual é a do corpo, só depois do rotaValida.
      expect(codigo).toContain('const tela = typeof body.tela === "string" && rotaValida(body.tela) ? body.tela.slice(0, 120) : null;');
      // Antes do roteamento comum, que não conhece a ferramenta.
      expect(codigo.indexOf("if (nome === FERRAMENTA_ABRIR_TELA.name)")).toBeLessThan(
        codigo.indexOf("if (nome !== FERRAMENTA_OTIMIZAR_PROMPT.name) return executarFerramentaAssistente(ctx, nome, args);"),
      );
    });

    it("vale a tela da última chamada que deu navegar: um erro ou um jaEsta depois não a apaga", () => {
      // Só troca quando há tela; nunca volta a null.
      expect(codigo).toContain("if (r.navegar) navegar = r.navegar;");
      expect(codigo).toContain("if (r.jaEsta) jaEsta = r.jaEsta;");
      // Fora a declaração, nenhuma outra atribuição (nem a que trocaria por null).
      expect(codigo.match(/(?<!let )\bnavegar = /g)).toHaveLength(1);
      expect(codigo.match(/(?<!let )\bjaEsta = /g)).toHaveLength(1);
      // As duas nascem vazias a cada pedido, dentro do Deno.serve.
      expect(codigo).toMatch(/Deno\.serve\(async \(req\) => \{[\s\S]*let navegar = null as TelaDoApp \| null;[\s\S]*let jaEsta = null as TelaDoApp \| null;/);
    });

    it("o chat que falha depois do abrir_tela não perde a tela nem o \"já está\"", () => {
      expect(codigo).toContain("if (!propostaId && !fato && !navegar && !jaEsta) throw err;");
      // Um relançamento só, o de cima: nenhuma versão velha que perderia a tela ou o já está.
      expect(codigo.match(/throw err;/g)).toHaveLength(1);
      expect(codigo).not.toContain("if (!propostaId && !fato) throw err;");
      expect(codigo).not.toContain("if (!propostaId && !fato && !navegar) throw err;");
    });

    it("a resposta final recebe navegar e jaEsta", () => {
      expect(codigo).toMatch(/respostaFinal\(\{[^}]*\bnavegar, jaEsta \}\)/);
    });
  });
});
