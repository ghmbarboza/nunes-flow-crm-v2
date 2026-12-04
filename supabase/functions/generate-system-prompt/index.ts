// Gera o system prompt da IA a partir do contexto da organização.
//
// Usada na conversa de configuração inicial e pelo botão "Regenerar prompt" em
// Configurações > IA. Devolve o prompt em blocos XML, mais FAQs e objeções
// específicas do setor.
//
// DUAS PASSADAS. A primeira escreve (gerador); a segunda é um revisor que lê
// o prompt com os CRITÉRIOS DE QUALIDADE na mão, dá nota a cada um e devolve
// o prompt reescrito onde ficou aquém — fatos inventados, mensagens longas
// demais para WhatsApp, sem próximo passo, sem regra de quando passar para
// um humano, tom diferente do pedido. O revisor nunca pode piorar: se falha
// ou devolve fora do formato, fica a primeira versão (com aviso no log).
//
// NÃO PERSISTE NADA. O usuário revisa e edita antes de salvar; gravar aqui
// tiraria dele essa chance e deixaria estado meio-salvo se ele desistir.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { NINA_REFERENCE } from "./nina-reference.ts";
import { chamarIA, ErroIA, extrairJson, type PedidoIA } from "../_shared/ai.ts";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { TETOS, dentroDosTetos, reservarNoBanco } from "../_shared/limite.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const TOM_LABEL: Record<string, string> = {
  profissional: "profissional",
  consultivo: "consultivo",
  amigavel: "amigável",
  tecnico: "técnico",
  descontraido: "descontraído",
};

const SETOR_LABEL: Record<string, string> = {
  imobiliario: "imobiliário",
  saude: "saúde",
  educacao: "educação",
  varejo: "varejo",
  servicos: "serviços",
  tecnologia: "tecnologia",
  juridico: "jurídico",
  financeiro: "financeiro",
  alimentacao: "alimentação",
  beleza: "beleza",
  outro: "outro",
};

interface OrgContexto {
  name: string;
  business_sector: string | null;
  business_description: string | null;
  target_audience: string | null;
  main_problem_solved: string | null;
  brand_tone: string | null;
  ai_prohibitions: string | null;
  good_response_example: string | null;
}

/**
 * Setor legível para o prompt. "outro:<descrição>" (setor customizado do
 * onboarding) usa a descrição do usuário — "pet shop" gera conhecimento de pet
 * shop, não o genérico de "outro".
 */
function setorLegivel(sector: string | null): string {
  if (!sector) return "outro";
  if (sector.startsWith("outro:")) {
    const descricao = sector.slice("outro:".length).trim();
    if (descricao) return descricao;
  }
  return SETOR_LABEL[sector] ?? "outro";
}

/** Teto do pedido de ajuste: é uma frase ou duas, não um prompt inteiro. */
const MAX_AJUSTES = 600;
/** Nome da agente: acima disso já não é nome, é texto livre no prompt. */
const MAX_NOME_AGENTE = 120;

/**
 * O que separa um prompt de atendente bom de um medíocre. Vale para quem
 * escreve (gerador) e para quem revisa (revisor): os dois leem a mesma lista.
 */
const CRITERIOS_DE_QUALIDADE = `CRITÉRIOS DE QUALIDADE (o prompt final precisa atender a TODOS):
1. Persona nítida: nome, papel e como se apresenta na primeira mensagem; nunca diz que é "um modelo de linguagem"; se perguntarem, diz que é a assistente virtual da empresa.
2. Só fatos do contexto: nada de inventar preço, prazo, endereço, horário, garantia, equipe ou política. O que a empresa não informou vira "vou confirmar com a equipe" — nunca um chute.
3. Objetivo comercial explícito: entender a necessidade, qualificar (quem é, o que precisa, quando, orçamento quando fizer sentido) e levar ao próximo passo concreto (agendar, orçamento, visita, pedido). Toda resposta termina com UM próximo passo ou UMA pergunta — nunca duas perguntas de uma vez.
4. Formato de WhatsApp: mensagens curtas (até 3 linhas por balão, no máximo 2 balões), sem markdown (sem asteriscos, títulos ou listas longas), sem textão; emojis só se o tom pedir, e com moderação.
5. Tom consistente com o pedido da empresa em TODAS as mensagens, inclusive nos exemplos.
6. Quando passar para um humano, com os gatilhos nomeados: pedido fora do que a empresa oferece, reclamação ou cliente irritado, negociação de preço/desconto, pedido de cancelamento ou reembolso, assunto jurídico/médico/financeiro específico, cliente que pede para falar com uma pessoa. Nesses casos, avisa que vai chamar alguém e para de tentar resolver.
7. Limites: não pede dado sensível além do necessário (nada de documento, senha, cartão); não promete o que não controla; não fala mal de concorrentes; não opina sobre política, religião ou assuntos fora do negócio; respeita a LGPD (dados só para o atendimento).
8. Conhecimento do setor concreto: vocabulário que o cliente usa, dúvidas e objeções típicas, etapas reais de compra desse setor no Brasil — nada de frase genérica que serviria para qualquer empresa.
9. Exemplos coerentes com as regras acima: 2 bons (um começo de conversa, um contorno de objeção) e 1 mau marcado com ❌, todos no tom pedido e curtos como mensagens reais.
10. Texto limpo: sem repetição entre blocos, sem jargão de IA, português brasileiro natural, instruções em segunda pessoa ("você").`;

/**
 * Monta o prompt do gerador. A Nina entra como exemplo de formato, não de conteúdo.
 *
 * `ajustes` é o que a pessoa pediu depois de ler a primeira versão ("mais
 * formal", "não falar de preço", "atendemos aos sábados"): vem da conversa de
 * configuração e manda em cima do resto do contexto.
 */
function promptDoGerador(org: OrgContexto, agentName: string, ajustes = ""): string {
  const setor = setorLegivel(org.business_sector);
  const tom = TOM_LABEL[org.brand_tone ?? "profissional"] ?? "profissional";
  const blocoDeAjustes = ajustes
    ? `\nAJUSTES PEDIDOS PELA EMPRESA (têm prioridade sobre tudo acima; aplique em todos os blocos onde fizer sentido):\n${ajustes}\n`
    : "";

  return `Você é especialista em configurar assistentes de IA para vendas e atendimento.
Com base no contexto abaixo, gere um system prompt estruturado em XML para uma IA
que vai atender clientes desta empresa via WhatsApp.

CONTEXTO DA EMPRESA
- Nome: ${org.name}
- Setor: ${setor}
- O que vende: ${org.business_description || "não informado"}
- Para quem: ${org.target_audience || "não informado"}
- Problema que resolve: ${org.main_problem_solved || "não informado"}
- Tom de comunicação: ${tom}
- Nome do agente: ${agentName}
- Proibições definidas pela empresa: ${org.ai_prohibitions || "nenhuma especificada"}
- Exemplo de boa resposta fornecido: ${org.good_response_example || "nenhum fornecido"}
${blocoDeAjustes}
ESTRUTURA OBRIGATÓRIA — use exatamente estes blocos XML, nesta ordem:
<role> persona, nome do agente, especialidade, forma de atender </role>
<company> nome, tagline, missão </company>
<core_philosophy> 5 a 7 princípios numerados, específicos do setor ${setor} </core_philosophy>
<sector_context> conhecimento concreto do setor ${setor}: vocabulário, tipos de produto/serviço, etapas típicas de negociação, particularidades do mercado brasileiro </sector_context>
<guidelines> formatação, tom, emojis, proibições e fluxo de conversa em 5 etapas </guidelines>
<cognitive_process> processo mental por mensagem, em 5 passos </cognitive_process>
<output_format> como responder </output_format>
<examples> 2 bons exemplos e 1 mau exemplo marcado com ❌ </examples>

REGRAS
- Use o tom ${tom} em todo o prompt.
- Os princípios e o contexto de setor devem ser ESPECÍFICOS de ${setor}. Nada genérico.
- As proibições da empresa entram em <guidelines>, numa seção "Proibições".
- Se houver exemplo de boa resposta, use-o em <examples>.
- Escreva em português brasileiro. Nunca use jargão técnico de IA dentro do prompt.
- Não invente fatos sobre a empresa além do contexto informado.

${CRITERIOS_DE_QUALIDADE}

EXEMPLO DE FORMATO (setor imobiliário — copie a ESTRUTURA, nunca o conteúdo):
${NINA_REFERENCE}

Além do prompt, gere para o setor ${setor}:
- 4 perguntas frequentes com resposta, no tom ${tom}
- 3 objeções comuns com a resposta para contorná-las

Responda SOMENTE com um JSON válido, sem cercas de código, neste formato:
{"system_prompt":"<system_instruction>...</system_instruction>","faqs":[{"question":"","answer":""}],"objections":[{"objection":"","response":""}]}`;
}

const BLOCOS_OBRIGATORIOS = [
  "role", "company", "core_philosophy", "sector_context",
  "guidelines", "cognitive_process", "output_format", "examples",
];

const temTodosOsBlocos = (prompt: string) => BLOCOS_OBRIGATORIOS.every((b) => prompt.includes(`<${b}>`) && prompt.includes(`</${b}>`));

/**
 * O revisor: lê o prompt gerado como um especialista em atendimento por
 * WhatsApp do setor, dá nota a cada critério e devolve a versão corrigida.
 * Recebe o mesmo contexto do gerador para poder checar fato por fato.
 */
function promptDoRevisor(org: OrgContexto, agentName: string, ajustes: string, promptGerado: string): string {
  const setor = setorLegivel(org.business_sector);
  const tom = TOM_LABEL[org.brand_tone ?? "profissional"] ?? "profissional";
  return `Você é um revisor sênior de prompts de atendentes virtuais de WhatsApp, especialista no setor ${setor} no Brasil.
Sua tarefa: avaliar o system prompt abaixo com os CRITÉRIOS DE QUALIDADE e devolvê-lo corrigido — o melhor prompt possível para esta empresa, não um prompt genérico bonito.

CONTEXTO DA EMPRESA (a única fonte de fatos permitida)
- Nome: ${org.name}
- Setor: ${setor}
- O que vende: ${org.business_description || "não informado"}
- Para quem: ${org.target_audience || "não informado"}
- Problema que resolve: ${org.main_problem_solved || "não informado"}
- Tom de comunicação: ${tom}
- Nome do agente: ${agentName}
- Proibições definidas pela empresa: ${org.ai_prohibitions || "nenhuma especificada"}
- Exemplo de boa resposta fornecido: ${org.good_response_example || "nenhum fornecido"}
${ajustes ? `- Ajustes pedidos pela empresa (mandam sobre tudo): ${ajustes}\n` : ""}
${CRITERIOS_DE_QUALIDADE}

COMO REVISAR
- Dê uma nota de 0 a 10 a cada critério; qualquer critério abaixo de 9 precisa ser corrigido no texto.
- Apague todo fato que não esteja no contexto (preço, prazo, horário, endereço, garantia, equipe) e substitua pela orientação de confirmar com a equipe.
- Encurte o que for longo demais para WhatsApp; garanta UM próximo passo por resposta nos exemplos e no <output_format>.
- Garanta a seção de passagem para humano com os gatilhos do critério 6 e as proibições da empresa em <guidelines>.
- Mantenha EXATAMENTE os mesmos blocos XML, na mesma ordem, dentro de <system_instruction>: <role>, <company>, <core_philosophy>, <sector_context>, <guidelines>, <cognitive_process>, <output_format>, <examples>. Não acrescente nem remova blocos.
- Mantenha o nome ${agentName} e o tom ${tom}. Português brasileiro.
- Se o prompt já estiver excelente, devolva-o igual, com as notas.

PROMPT A REVISAR
${promptGerado}

Responda SOMENTE com um JSON válido, sem cercas de código, neste formato:
{"notas":{"1":10,"2":10,"3":10,"4":10,"5":10,"6":10,"7":10,"8":10,"9":10,"10":10},"melhorias":["o que mudou, em uma linha cada"],"system_prompt":"<system_instruction>...</system_instruction>"}`;
}

/**
 * Segunda passada. Devolve o prompt revisado, ou null quando o revisor falhou
 * ou devolveu algo sem os blocos — nesse caso a primeira versão prevalece.
 */
async function revisar(
  alvo: PedidoIA["organizacao"],
  org: OrgContexto,
  agentName: string,
  ajustes: string,
  promptGerado: string,
): Promise<{ system_prompt: string; notas: Record<string, number>; melhorias: string[] } | null> {
  try {
    const { texto } = await chamarIA({
      organizacao: alvo,
      tarefa: "estruturado",
      maxTokens: 8000,
      messages: [{ role: "user", content: promptDoRevisor(org, agentName, ajustes, promptGerado) }],
    });
    const parsed = extrairJson(texto);
    const revisado = parsed?.system_prompt;
    if (typeof revisado !== "string" || !temTodosOsBlocos(revisado)) {
      console.warn("[generate-system-prompt] revisor fora do formato; fica a primeira versão");
      return null;
    }
    // Um revisor que encolhe o prompt pela metade apagou conteúdo, não corrigiu.
    if (revisado.length < promptGerado.length * 0.5) {
      console.warn("[generate-system-prompt] revisor encolheu demais o prompt; fica a primeira versão");
      return null;
    }
    const notas = (parsed?.notas && typeof parsed.notas === "object") ? parsed.notas as Record<string, number> : {};
    const melhorias = Array.isArray(parsed?.melhorias) ? (parsed.melhorias as unknown[]).map(String).slice(0, 12) : [];
    return { system_prompt: revisado, notas, melhorias };
  } catch (err) {
    console.warn(`[generate-system-prompt] revisor falhou: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Exige conta ativa e aprovada. A org vem do perfil, nunca do corpo da
    // requisição — aceitar org_id do cliente deixaria gerar prompt para outra org.
    const sessao = await usuarioAtivo(req, admin);
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);
    const { userId, orgId } = sessao.usuario;

    const { data: org } = await admin
      .from("organizations")
      .select("name, business_sector, business_description, target_audience, main_problem_solved, brand_tone, ai_prohibitions, good_response_example")
      .eq("id", orgId)
      .maybeSingle();
    if (!org) return json({ error: "Organização não encontrada" }, 404);

    // Sem contexto o resultado seria um prompt genérico com cara de personalizado
    // — pior que não gerar, porque o usuário confiaria nele.
    if (!org.business_description?.trim() && !org.business_sector) {
      return json({
        error: "Contexto insuficiente. Preencha setor e o que a empresa vende antes de gerar.",
      }, 400);
    }

    const { agent_name, ajustes } = await req.json().catch(() => ({}));
    const agentName = String(agent_name ?? "").trim().slice(0, MAX_NOME_AGENTE).trim() || "Assistente";
    const ajustesPedidos = typeof ajustes === "string" ? ajustes.trim().slice(0, MAX_AJUSTES) : "";

    // Geração longa (até 3 chamadas de 8000 tokens): pessoa, teto das gerações
    // longas da empresa e IA da empresa, nessa ordem. Pedido inválido não gasta vaga.
    const teto = await dentroDosTetos(
      [TETOS.iaPessoa(orgId, userId), TETOS.iaPesada(orgId), TETOS.iaEmpresa(orgId)],
      reservarNoBanco(admin),
    );
    if (!teto.ok) return json({ error: teto.erro }, teto.status);

    // O modelo às vezes devolve fora do formato (JSON quebrado ou prompt sem os
    // blocos). Na bateria de 16/09 isso apareceu em 2 de 2 rodadas do wizard e
    // o usuário caía no rascunho. Uma segunda tentativa resolve quase sempre, e
    // custa menos que o usuário refazer o passo.
    const TENTATIVAS = 2;
    let systemPrompt = "";
    let parsed: Record<string, unknown> | null = null;
    let ultimoErro: { error: string; blocos_faltando?: string[] } | null = null;
    for (let tentativa = 1; tentativa <= TENTATIVAS && !systemPrompt; tentativa++) {
      const { texto } = await chamarIA({
        organizacao: { admin, orgId },
        tarefa: "estruturado",
        maxTokens: 8000,
        messages: [{ role: "user", content: promptDoGerador(org as OrgContexto, agentName, ajustesPedidos) }],
      });

      parsed = extrairJson(texto);
      if (!parsed || typeof parsed.system_prompt !== "string") {
        ultimoErro = { error: "A IA não devolveu um prompt no formato esperado. Tente novamente." };
        console.warn(`[generate-system-prompt] tentativa ${tentativa}: resposta fora do formato`);
        continue;
      }

      // Valida a estrutura antes de devolver: prompt sem os blocos não serve, e
      // deixar passar aqui esconderia o defeito até a IA responder mal em produção.
      const candidato = parsed.system_prompt as string;
      const faltando = BLOCOS_OBRIGATORIOS.filter((b) => !candidato.includes(`<${b}>`));
      if (faltando.length > 0) {
        ultimoErro = {
          error: `O prompt gerado veio sem os blocos: ${faltando.join(", ")}. Tente novamente.`,
          blocos_faltando: faltando,
        };
        console.warn(`[generate-system-prompt] tentativa ${tentativa}: sem os blocos ${faltando.join(", ")}`);
        continue;
      }
      systemPrompt = candidato;
    }
    if (!systemPrompt || !parsed) return json(ultimoErro, 502);

    // Segunda passada: o revisor com os critérios na mão. Nunca piora (ver revisar()).
    const revisao = await revisar({ admin, orgId }, org as OrgContexto, agentName, ajustesPedidos, systemPrompt);
    if (revisao) {
      systemPrompt = revisao.system_prompt;
      console.log(`[generate-system-prompt] revisado: notas ${JSON.stringify(revisao.notas)}; ${revisao.melhorias.length} melhoria(s)`);
    }

    const faqs = Array.isArray(parsed.faqs)
      ? (parsed.faqs as { question?: string; answer?: string }[])
        .filter((f) => f?.question && f?.answer)
        .map((f) => ({ question: String(f.question), answer: String(f.answer) }))
      : [];
    const objections = Array.isArray(parsed.objections)
      ? (parsed.objections as { objection?: string; response?: string }[])
        .filter((o) => o?.objection && o?.response)
        .map((o) => ({ objection: String(o.objection), response: String(o.response) }))
      : [];

    return json({ ok: true, system_prompt: systemPrompt, faqs, objections, revisado: !!revisao, notas: revisao?.notas ?? null, melhorias: revisao?.melhorias ?? [] });
  } catch (err) {
    // ErroIA já traz status e um texto pensado para o usuário final (sem
    // créditos, rate limit, credencial recusada). Achatar tudo em 500 faria a
    // tela dizer "erro inesperado" para causas que têm ação clara.
    if (err instanceof ErroIA) return json({ error: err.publico }, err.status);
    return json({ error: err instanceof Error ? err.message : "Erro inesperado" }, 500);
  }
});
