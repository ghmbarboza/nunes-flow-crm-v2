// Assistente do CRM (25/09/2026). Agente dentro do app que responde sobre os
// dados da empresa e sobre como usar a plataforma, com links para as telas.
//
// Segurança: as consultas usam o JWT do usuário (client com anon key + header
// Authorization), então o RLS vale e cada pessoa só vê o que já vê na tela. As
// ferramentas leem; a única que propõe mudança (otimizar_prompt_ia, só para
// administrador) cria uma proposta, e nada muda até a pessoa clicar em Aplicar
// no card (docs/spec-assistente-propostas.md). Cota por pessoa por hora.
//
// Diagnóstico primeiro (docs/spec-assistente-diagnostico.md): a reclamação
// sobre a IA nunca vira proposta sozinha. O assistente lê as respostas dela
// (respostas_da_ia), mostra a errada e só propõe depois do sim da pessoa. O
// pedido e o escopo (o ajuste de poucas linhas ou o prompt inteiro) saem das
// mensagens da pessoa, nunca do argumento do modelo. Quando o erro foi uma
// informação, o sugerir_fato prepara o Fato sem gravar nada: a pessoa o abre
// preenchido e salva. A resposta é { ok, resposta, proposta?, fato?, caso?, navegar? }.
//
// O cursor (docs/spec-assistente-cursor.md): `proposta` leva o `caminho`
// quando ele é conhecido, e `caso` aponta a conversa e a resposta errada que
// a tela abre. O caso só sai de um par que o respostas_da_ia deste pedido
// trouxe, e só para admin: texto de cliente não aponta outra conversa.
//
// Abrir a tela (docs/spec-assistente-abrir-tela.md): o abrir_tela é dos dois
// papéis e não lê nem grava. O id do modelo só vira `navegar` passando pelo
// catálogo (abrirTela, em telas.ts), que recusa a tela de administrador ao membro.
//
// O rascunho do "Seu dia" (docs/spec-assistente-seu-dia.md): o corpo
// { rascunho: { conversa_id } } devolve { rascunho } ou { janela_fechada: true }.
// Lê com o JWT da pessoa e não envia nada (_shared/assistente/rascunhoNoServidor.ts).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { chamarIA, ErroIA, type MensagemIA } from "../_shared/ai.ts";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { MAX_TOKENS_DO_AJUSTE } from "../_shared/assistente/ajuste.ts";
import { FERRAMENTA_DAS_RESPOSTAS, paresDoResultado, respostaFinal, type ParVisto } from "../_shared/assistente/casoDaResposta.ts";
import { configIA, fatosDaBase, pendenciasConhecimento, perfilEmpresa } from "../_shared/assistente/configIa.ts";
import { lerCaso } from "../_shared/assistente/leituraDasConversas.ts";
import { sugerirFato, type FatoSugerido } from "../_shared/assistente/fato.ts";
import {
  estadoDaConta, executarFerramentaAssistente, FERRAMENTA_OTIMIZAR_PROMPT, FERRAMENTA_SUGERIR_FATO, ferramentasDoAssistente,
  FERRAMENTA_ABRIR_TELA, limparLinks, rotaValida, SO_PARA_ADMINISTRADOR,
} from "../_shared/assistente/ferramentas.ts";
import { configuracaoDosFunis, produtos } from "../_shared/assistente/gestao.ts";
import { instrucoes } from "../_shared/assistente/instrucoes.ts";
import { MAX_TOKENS_DO_OTIMIZADOR } from "../_shared/assistente/otimizador.ts";
import { abrirTela, type TelaDoApp } from "../_shared/assistente/telas.ts";
import {
  iniciarOtimizacao, PRAZO_TOTAL_DO_PEDIDO_MS, type DepsOtimizacao, type RespostaCriar, type ResultadoOtimizar,
} from "../_shared/assistente/proposta.ts";
import { conversaDoRascunho, MSG_CONVERSA_INVALIDA, pedeRascunho } from "../_shared/assistente/rascunho.ts";
import { escreverRascunho, type BancoDoRascunho } from "../_shared/assistente/rascunhoNoServidor.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const COTA_POR_HORA = 60;
const MAX_HISTORICO = 16;
const MAX_MENSAGEM = 2000;
const SO_ADMINISTRADOR =
  "Só um administrador pode mudar a IA de atendimento. Diga isso à pessoa e sugira pedir a um administrador.";
const SO_ADMINISTRADOR_VE =
  "A configuração da IA de atendimento e o que ela não soube responder são da tela de administrador (/settings/ia). Diga isso à pessoa e sugira pedir a um administrador.";

/**
 * O corte de cada fala do histórico em MAX_MENSAGEM. A do assistente guarda o
 * começo e o fim (metade de cada, com "…" no meio): a pergunta do diagnóstico
 * fica no fim, e é por ela que a guarda reconhece o "sim" (lerPedido).
 */
function cortarFala(papel: string, texto: string): string {
  if (texto.length <= MAX_MENSAGEM) return texto;
  if (papel !== "assistente") return texto.slice(0, MAX_MENSAGEM);
  const metade = Math.floor((MAX_MENSAGEM - 3) / 2);
  return `${texto.slice(0, metade)}\n…\n${texto.slice(-metade)}`;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

/** Segue trabalhando depois da resposta (sem EdgeRuntime, a promessa corre solta, com catch). */
function emSegundoPlano(tarefa: Promise<unknown>) {
  const segura = tarefa.catch((e) => console.error("[assistente] segundo plano:", e instanceof Error ? e.message : e));
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(segura);
}

Deno.serve(async (req) => {
  // O prazo total do pedido conta daqui: o chat e a coleta também gastam dele.
  const inicio = Date.now();
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const auth = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL")!;
  // Service role só para conferir a conta e escolher a chave de IA da org; as
  // consultas das ferramentas seguem pelo `db`, com o JWT da pessoa (RLS vale).
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const db = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });

  try {
    // Conta ativa e aprovada de uma empresa (quem foi desativado perde na hora).
    const sessao = await usuarioAtivo(req, admin);
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);
    const { userId, orgId, ehAdmin } = sessao.usuario;

    const body = await req.json().catch(() => ({}));

    // O rascunho do "Seu dia" (docs/spec-assistente-seu-dia.md): o corpo não
    // tem pergunta, por isso vem antes dela. Gasta a cota como o chat; tudo é
    // lido com o `db` da pessoa (o RLS vale) e o `admin` só escolhe a chave de
    // IA. Nada é enviado ao cliente: só o texto volta.
    if (pedeRascunho(body)) {
      const conversaId = conversaDoRascunho(body);
      if (!conversaId) return json({ error: MSG_CONVERSA_INVALIDA }, 400);
      const { data: dentroDaCota, error: erroCota } = await db.rpc("consumir_cota_assistente", { p_limite: COTA_POR_HORA });
      if (erroCota) return json({ error: "Não foi possível verificar a cota de uso." }, 500);
      if (dentroDaCota === false) return json({ error: `Limite de ${COTA_POR_HORA} perguntas por hora atingido. Tente de novo em alguns minutos.` }, 429);
      const rascunho = await escreverRascunho({
        db: db as unknown as BancoDoRascunho,
        orgId,
        agora: Date.now(),
        chamarModelo: async ({ sistema, usuario, maxTokens }) => (await chamarIA({
          organizacao: { admin, orgId },
          tarefa: "chat",
          maxTokens,
          system: sistema,
          messages: [{ role: "user", content: usuario }],
        })).texto,
      }, conversaId);
      return json(rascunho.corpo, rascunho.status);
    }

    const pergunta = String(body.mensagem ?? "").trim().slice(0, MAX_MENSAGEM);
    if (!pergunta) return json({ error: "Escreva a pergunta." }, 400);

    const { data: dentroDaCota, error: erroCota } = await db.rpc("consumir_cota_assistente", { p_limite: COTA_POR_HORA });
    if (erroCota) return json({ error: "Não foi possível verificar a cota de uso." }, 500);
    if (dentroDaCota === false) return json({ error: `Limite de ${COTA_POR_HORA} perguntas por hora atingido. Tente de novo em alguns minutos.` }, 429);

    // O nome da pessoa e o da empresa vão no prompt do chat: o ramo do rascunho, acima, não usa esta leitura.
    const [{ data: perfil }, { data: org }] = await Promise.all([
      db.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
      db.from("organizations").select("name").eq("id", orgId).maybeSingle(),
    ]);
    // Só itens {papel, texto} válidos: daqui saem o contexto do chat e o pedido da proposta.
    const historicoBruto: { papel: string; texto: string }[] = (Array.isArray(body.historico) ? body.historico : [])
      .filter((m: { papel?: string; texto?: string }) => (m?.papel === "usuario" || m?.papel === "assistente") && typeof m.texto === "string")
      .slice(-MAX_HISTORICO)
      .map((m: { papel: string; texto: string }) => ({ papel: m.papel, texto: cortarFala(m.papel, m.texto) }));
    const historico = historicoBruto.map((m): MensagemIA => ({ role: m.papel === "usuario" ? "user" : "assistant", content: m.texto }));
    // Só tela do app entra no prompt: "//host" ou rota inventada viram null.
    const tela = typeof body.tela === "string" && rotaValida(body.tela) ? body.tela.slice(0, 120) : null;
    const hoje = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeZone: "America/Sao_Paulo" }).format(new Date());

    const ctx = { db, orgId, userId };

    // O que a ferramenta de proposta usa: o banco com o JWT de quem pediu
    // (criar e ler) e o service role só para gravar o resultado do otimizador.
    const deps: DepsOtimizacao = {
      criarProposta: async (pedido) => {
        const { data, error } = await db.rpc("criar_proposta_assistente", { _org: orgId, _pedido: pedido });
        if (error) throw new Error(`criar_proposta_assistente: ${error.message}`);
        return data as RespostaCriar;
      },
      coletarDados: async () => {
        const [configIa, perfilDaEmpresa, estado, funis, listaDeProdutos, fatos, pendencias] = await Promise.all([
          // Sem o prompt: ele vai à parte, igual ao prompt_base gravado na proposta.
          configIA(ctx, { promptCompleto: false, semPrompt: true }),
          perfilEmpresa(ctx),
          estadoDaConta(ctx),
          configuracaoDosFunis(ctx),
          produtos(ctx, {}),
          fatosDaBase(ctx),
          pendenciasConhecimento(ctx),
        ]);
        return { perfilEmpresa: perfilDaEmpresa, configIa, estadoDaConta: estado, funis, produtos: listaDeProdutos, fatos, pendencias };
      },
      chamarOtimizador: async ({ system, usuario, prazoFinalMs }) => {
        const r = await chamarIA({
          organizacao: { admin, orgId },
          tarefa: "otimizacao",
          maxTokens: MAX_TOKENS_DO_OTIMIZADOR,
          system,
          messages: [{ role: "user", content: usuario }],
          // A fila corta a IA no prazo, inclusive o último provedor.
          prazoFinalMs,
        });
        return { texto: r.texto, modelo: r.modelo };
      },
      // O ajuste pontual: o mesmo modelo, com saída pequena (só as trocas).
      chamarAjuste: async ({ system, usuario, prazoFinalMs }) => {
        const r = await chamarIA({
          organizacao: { admin, orgId },
          tarefa: "otimizacao",
          maxTokens: MAX_TOKENS_DO_AJUSTE,
          system,
          messages: [{ role: "user", content: usuario }],
          prazoFinalMs,
        });
        return { texto: r.texto, modelo: r.modelo };
      },
      // O caso confirmado, lido com o JWT de quem pediu (o RLS vale).
      lerCaso: (mensagemId) => lerCaso(ctx, mensagemId),
      gravar: async (id, campos) => {
        // Só a que ainda está gerando: a que o banco já deu como vencida não volta.
        const { error } = await admin.from("assistente_propostas").update(campos).eq("id", id).eq("org_id", orgId).eq("status", "gerando");
        if (error) throw new Error(`assistente_propostas: ${error.message}`);
      },
      emSegundoPlano,
      prazoFinalMs: inicio + PRAZO_TOTAL_DO_PEDIDO_MS,
    };

    // Uma proposta por pedido HTTP: se o modelo chamar de novo, recebe a mesma.
    let otimizacao: Promise<ResultadoOtimizar> | null = null;
    let propostaId: string | null = null;
    // O caminho da proposta que nasceu: decide a frase de reserva. Começa
    // indefinido: a proposta em andamento não diz o caminho.
    // Com "as": a atribuição mora no executarFerramenta, e o tsc não a enxerga aqui.
    let caminho = undefined as "inteiro" | "ajuste" | undefined;
    // O fato pronto que o painel mostra num card (o último que o modelo pediu).
    let fato: FatoSugerido | null = null;
    // Os pares que o respostas_da_ia devolveu neste pedido: só eles viram `caso`.
    const vistas: ParVisto[] = [];
    // A tela da última chamada de abrir_tela que deu navegar: um erro ou um jaEsta
    // depois não a apaga. Com "as", pelo mesmo motivo do caminho.
    let navegar = null as TelaDoApp | null;
    // A da última chamada que deu jaEsta: só conta sem navegar (respostaFinal).
    let jaEsta = null as TelaDoApp | null;
    const executarFerramenta = async (nome: string, args: Record<string, unknown>) => {
      // A lista do membro nem tem estas ferramentas; se vierem assim mesmo, recusa
      // com a frase de quem muda (proposta e fato) ou de quem vê (leituras).
      if (!ehAdmin && SO_PARA_ADMINISTRADOR.has(nome)) {
        const muda = nome === FERRAMENTA_OTIMIZAR_PROMPT.name || nome === FERRAMENTA_SUGERIR_FATO.name;
        return JSON.stringify({ erro: muda ? SO_ADMINISTRADOR : SO_ADMINISTRADOR_VE });
      }
      if (nome === FERRAMENTA_SUGERIR_FATO.name) {
        // Não grava nada: o pedido também sai das mensagens da pessoa.
        const r = sugerirFato(args, { pergunta, historico: historicoBruto });
        if (r.fato) fato = r.fato;
        return JSON.stringify(r.paraOModelo);
      }
      if (nome === FERRAMENTA_ABRIR_TELA.name) {
        // O papel vem da sessão e a tela atual do corpo, já conferida por rotaValida.
        const r = abrirTela({ tela: args.tela, ehAdmin, telaAtual: tela });
        if (r.navegar) navegar = r.navegar;
        if (r.jaEsta) jaEsta = r.jaEsta;
        return JSON.stringify(r.paraOModelo);
      }
      if (nome === FERRAMENTA_DAS_RESPOSTAS) {
        const resultado = await executarFerramentaAssistente(ctx, nome, args);
        vistas.push(...paresDoResultado(resultado));
        return resultado;
      }
      if (nome !== FERRAMENTA_OTIMIZAR_PROMPT.name) return executarFerramentaAssistente(ctx, nome, args);
      // O pedido e o escopo saem das mensagens da pessoa, nunca do argumento do modelo.
      // Só a proposta que nasceu fica guardada: uma recusa (mensagem_id errado)
      // deixa o modelo tentar de novo no mesmo pedido.
      const tentativa = otimizacao ?? iniciarOtimizacao(deps, { pergunta, historico: historicoBruto }, {
        mensagemId: typeof args.mensagem_id === "string" ? args.mensagem_id : null,
      });
      const r = await tentativa;
      if (r.propostaId) {
        otimizacao = tentativa;
        propostaId = r.propostaId;
        caminho = r.caminho ?? caminho;
      }
      return JSON.stringify(r.paraOModelo);
    };

    let texto = "";
    try {
      ({ texto } = await chamarIA({
        organizacao: { admin, orgId: ctx.orgId },
        tarefa: "chat",
        maxTokens: 2500,
        system: instrucoes({ nomeUsuario: (perfil?.full_name as string | null) ?? "usuário", papel: ehAdmin ? "admin" : "member", empresa: (org?.name as string | undefined) ?? "sua empresa", hoje, tela }),
        messages: [...historico, { role: "user", content: pergunta }],
        // Primeiro consulta, depois responde: sem isso o modelo às vezes inventava
        // valor, link e caminho de tela em vez de buscar (teste de 25/09/2026).
        exigirFerramenta: true,
        tools: ferramentasDoAssistente(ehAdmin),
        executarFerramenta,
      }));
    } catch (err) {
      // A proposta já nasceu e segue sendo gerada (ou o fato já está pronto, ou a
      // tela já vai abrir, ou a pessoa já está nela): a resposta sai com a frase de reserva.
      if (!propostaId && !fato && !navegar && !jaEsta) throw err;
      console.error("[assistente] chat depois da proposta, do fato ou da tela:", err);
    }
    // A montagem é pura (casoDaResposta.ts): o caso sai do texto que a pessoa vê, e membro nunca o recebe.
    const final = respostaFinal({ texto: limparLinks(texto.trim()), vistas, ehAdmin, propostaId, caminho, fato, navegar, jaEsta });
    return json(final.corpo, final.status);
  } catch (err) {
    console.error("[assistente]", err);
    const status = err instanceof ErroIA ? (err.status >= 400 && err.status < 600 ? err.status : 502) : 500;
    return json({ error: "O assistente está indisponível no momento. Tente de novo em instantes." }, status);
  }
});
