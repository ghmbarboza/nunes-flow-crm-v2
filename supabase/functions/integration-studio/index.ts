// Studio de integração: o agente que lê a documentação de uma ferramenta e
// escreve a receita (RECEITAS.md) que o webhook-dispatcher executa.
//
// Ações (todas com login de admin; a org vem do profile, nunca do corpo):
//   { action: "ler_documentacao", urls: [...] }
//       → baixa cada URL pela leitura segura do manual (_shared/manual.ts:
//         só https, endereço público pelo texto e pelo DNS, redirecionamento
//         conferido a cada salto, 2 MB, 15 s) e devolve o texto já limpo (HTML
//         vira texto com títulos e blocos de código).
//         Texto colado e arquivos lidos no navegador não passam por aqui.
//   { action: "gerar", ferramenta, objetivo, eventos, documentos: [{ nome, texto }] }
//       → gerador + validador (reparos) + revisor (_shared/studio.ts), e a
//         prévia das requisições do evento de teste. Nunca persiste: a tela
//         salva o destino só quando a pessoa segue para o teste.
//   { action: "corrigir", ferramenta, objetivo, eventos, documentos, receita, trace, erro }
//       → depois de um Testar que falhou: diagnóstico + receita corrigida.
//         Receita com leituras (a da conversa "conectar o sistema"): o trace é o
//         da conferência, `eventos` e `documentos` podem vir vazios, e a
//         correção mantém leituras e eventos e passa no validador com JSONata.
//         A conversa manda `ferramenta_id`; fora do catálogo, também os `hosts`
//         e a `assinatura` da receita que falhou (senão `{ ok: false, motivo:
//         "dominio_nao_aprovado" }`, sem chamar a IA), e a corrigida volta com
//         `host`, `hosts` e a assinatura nova. Sem `ferramenta_id` (o Studio
//         da equipe), corrige como antes, sem portão e sem assinatura.
//
// Jornada "conectar o sistema da empresa" (src/components/conexao):
//   { action: "analisar", sistema: id | null, sistema_nome, documentos?, ferramenta_id }
//       → { ok: true, receita, ganhos: { ver, fazer, nao_libera }, chave, host, hosts, assinatura? }
//         | { ok: false, motivo: "sem_manual" | "nao_cabe" | "outro", erro }.
//         Catálogo com receita e sem documentos: sem IA (_shared/studio.ts,
//         analisarSistema). Os hosts da receita têm de ser os do manual
//         entregue (`documentos[].url` ou o texto colado) ou os do catálogo (E-5);
//         `host` é o da base_url, para a tela mostrar; `hosts`, todos.
//         Fora do catálogo (ou catálogo sem receita), `ferramenta_id` é
//         obrigatório (uma conexão da org de quem pede) e a resposta leva a
//         `assinatura` da receita para essa org e essa conexão
//         (_shared/conexao/cartaoAssinado.ts): sem ela, a `conexao preparar`
//         recusa a receita.
//   { action: "procurar_manual", sistema_nome, url? }
//       → { ok: true, encontrado, documentos: [{ nome, texto, url }] }. Com url,
//         só lê essa página; sem url, busca na web pela Anthropic quando a fila
//         da org tem chave Anthropic (_shared/manual.ts), e só lê as páginas
//         do site do próprio sistema.
//   `analisar`, `procurar_manual`, `gerar` e `corrigir` contam no limite da org
//   (D-13): 30 por hora pela RPC `reservar_pedido_de_token` (chave
//   `studio:<org_id>`); passou → 429, sem a RPC ou com erro dela → 503
//   (fechado). `analisar`, `gerar` e `corrigir` também contam nos tetos de IA
//   da pessoa e da empresa (`_shared/limite.ts`), depois de validar o pedido.
//
// O que sai do modelo é dado: passa pelo validador do executor, pela prévia,
// pela revisão humana na tela e por um Testar explícito antes de ativar.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
// @ts-ignore: jsonata é CommonJS (export =); o esm.sh entrega a função como default em runtime.
import jsonata from "https://esm.sh/jsonata@2.0.6";
import { chamarIA, ErroIA, extrairJson, filaDeProvedores, modeloDaTarefa, SERVICOS_DE_IA } from "../_shared/ai.ts";
import { envelopeDeTeste, preverEntrega, validarReceita } from "../_shared/receita.ts";
import { criarAvaliador } from "../_shared/receitas/avaliador.ts";
import { conferirEndereco, lerPaginaDoManual, procurarManual, type ResolverDns } from "../_shared/manual.ts";
import { SISTEMAS, sistemaPorId } from "../_shared/sistemas/index.ts";
import {
  analisarSistema, corrigirReceita, gerarReceita, hostDaReceita, MAX_DOCUMENTACAO, MAX_FERRAMENTA, MAX_OBJETIVO, podeUsarOStudio, recusaDoLimite,
  sistemaPorNomeNoCatalogo, temLeituras,
  type CompilarExpressao, type DepsDoStudio, type Documento, type PedidoDeReceita, type ReservarPedido, type SistemaParaAnalise, type Validador,
} from "../_shared/studio.ts";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { TETOS, dentroDosTetos, reservarNoBanco } from "../_shared/limite.ts";
import { aprovarReceita } from "../_shared/conexao/cartaoAssinado.ts";
import { ERRO_FALTA_CONEXAO, pedeConexao, portaoDoCorrigir, sistemaDaAnalise, type ConexaoDoPedido } from "../_shared/conexao/pedidoDoStudio.ts";
import { ehUuid } from "../_shared/conexao/acoes.ts";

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

const EVENTOS_VALIDOS = new Set([
  "contact.created", "contact.updated", "deal.created", "deal.stage_changed", "deal.won", "deal.lost",
  "activity.created", "message.received", "nps.submitted",
]);

const MAX_URLS = 8;
const MAX_DOCUMENTOS = 12;

/** DNS do Deno (A e AAAA) para a leitura do manual recusar nome que aponta para rede interna; sem `Deno.resolveDns`, null (passa e registra). */
const resolverDns: ResolverDns | null = typeof Deno !== "undefined" && typeof Deno.resolveDns === "function"
  ? (host, tipo) => Deno.resolveDns(host, tipo) as Promise<string[]>
  : null;

/** O compilador do JSONata para a guarda e os endereços da receita (_shared/guarda.ts, E-5). */
const compilar: CompilarExpressao = (e) => jsonata(e);

/** Baixa uma página de documentação pela leitura segura do manual (E-6 item 4). */
async function baixarDocumentacao(url: string): Promise<{ ok: true; doc: Documento } | { ok: false; erro: string }> {
  const r = await lerPaginaDoManual(url, { fetch, resolverDns });
  if (!r.ok) return { ok: false, erro: (r as { erro: string }).erro };
  return { ok: true, doc: { nome: r.doc.nome, texto: r.doc.texto } };
}

/** Os documentos do corpo, limpos e limitados (até 12; o texto total é cortado na análise). */
function lerDocumentos(v: unknown): Documento[] {
  const brutos = Array.isArray(v) ? v : [];
  const documentos: Documento[] = [];
  for (const d of brutos.slice(0, MAX_DOCUMENTOS)) {
    if (!d || typeof d !== "object") continue;
    const nome = String((d as Record<string, unknown>).nome ?? "documento").trim().slice(0, 80) || "documento";
    const texto = String((d as Record<string, unknown>).texto ?? "").trim();
    if (!texto) continue;
    // O link de onde o documento foi lido: é o que libera o domínio dele para a receita (E-5).
    const bruto = (d as Record<string, unknown>).url;
    const conferido = typeof bruto === "string" && bruto.trim() ? conferirEndereco(bruto.slice(0, 2_000)) : null;
    documentos.push({ nome, texto: texto.slice(0, MAX_DOCUMENTACAO), ...(conferido?.ok ? { url: conferido.url.toString() } : {}) });
  }
  return documentos;
}

/**
 * O pedido de `corrigir` de uma receita com leituras (a conversa "conectar o
 * sistema"): os eventos podem vir vazios (só leitura) e os documentos também
 * (sistema do catálogo: entra o resumo do manual do catálogo).
 */
function lerPedidoDeConexao(body: Record<string, unknown>): { ok: true; pedido: PedidoDeReceita } | { ok: false; erro: string } {
  const ferramenta = String(body.ferramenta ?? "").trim().slice(0, MAX_FERRAMENTA);
  if (!ferramenta) return { ok: false, erro: "Diga o nome da ferramenta." };
  const objetivo = String(body.objetivo ?? "").trim().slice(0, MAX_OBJETIVO) || `Ler os clientes e os produtos do ${ferramenta}.`;
  const eventos = Array.isArray(body.eventos) ? body.eventos.map(String).filter((e) => EVENTOS_VALIDOS.has(e)).slice(0, 6) : [];
  const documentos = lerDocumentos(body.documentos);
  const doCatalogo = sistemaPorNomeNoCatalogo(ferramenta, SISTEMAS);
  if (doCatalogo?.manual.resumo) documentos.unshift({ nome: `Resumo do catálogo: ${doCatalogo.nome}`, texto: doCatalogo.manual.resumo });
  return { ok: true, pedido: { ferramenta, objetivo, eventos, documentos } };
}

/** Lê e limita o pedido comum às ações gerar/corrigir. */
function lerPedido(body: Record<string, unknown>): { ok: true; pedido: PedidoDeReceita } | { ok: false; erro: string } {
  const ferramenta = String(body.ferramenta ?? "").trim().slice(0, MAX_FERRAMENTA);
  const objetivo = String(body.objetivo ?? "").trim().slice(0, MAX_OBJETIVO);
  const eventos = Array.isArray(body.eventos) ? body.eventos.map(String).filter((e) => EVENTOS_VALIDOS.has(e)).slice(0, 6) : [];
  const brutos = Array.isArray(body.documentos) ? body.documentos : [];
  const documentos: Documento[] = [];
  let total = 0;
  for (const d of brutos.slice(0, MAX_DOCUMENTOS)) {
    if (!d || typeof d !== "object") continue;
    const nome = String((d as Record<string, unknown>).nome ?? "documento").trim().slice(0, 80) || "documento";
    const texto = String((d as Record<string, unknown>).texto ?? "").trim();
    if (!texto) continue;
    total += texto.length;
    documentos.push({ nome, texto });
  }
  if (!ferramenta) return { ok: false, erro: "Diga o nome da ferramenta." };
  if (!objetivo) return { ok: false, erro: "Descreva o que deve acontecer na ferramenta." };
  if (eventos.length === 0) return { ok: false, erro: "Escolha pelo menos um evento do FlowCRM." };
  if (documentos.length === 0) return { ok: false, erro: "Envie a documentação da API (URL, arquivo ou texto)." };
  if (total > MAX_DOCUMENTACAO) return { ok: false, erro: "A documentação passou de 600 mil caracteres. Envie só as partes da API que a integração usa." };
  return { ok: true, pedido: { ferramenta, objetivo, eventos, documentos } };
}

/** A chave Anthropic da fila da org (a da org primeiro, depois a do projeto); null sem nenhuma. */
async function chaveAnthropicDaFila(admin: SupabaseClient, orgId: string): Promise<string | null> {
  let daOrg: string | null = null;
  const { data, error } = await admin.rpc("get_org_ai_keys", { _org_id: orgId });
  if (error) console.error("[integration-studio] falha ao ler as chaves de IA da organização:", error.message);
  else {
    const linhas = (data ?? []) as Array<{ service_name: string; api_key: string | null }>;
    daOrg = linhas.find((l) => l.service_name === SERVICOS_DE_IA.anthropic)?.api_key ?? null;
  }
  const fila = filaDeProvedores({ anthropic: daOrg }, { anthropic: Deno.env.get("ANTHROPIC_API_KEY") });
  return fila.find((a) => a.provedor === "anthropic")?.apiKey ?? null;
}

/** A recusa da guarda do domínio (o mesmo motivo da `conexao preparar`). */
const RECUSA_DO_DOMINIO = {
  ok: false, motivo: "dominio_nao_aprovado",
  erro: "Esta receita não é a que eu conferi no manual para esta conexão. Vamos ler o manual de novo.",
} as const;

/**
 * A conexão do pedido (`ferramenta_id`), só se for da org de quem pede: é para
 * ela que a assinatura vale. `sistema` diz se o cartão do catálogo tem receita.
 */
async function conexaoDoPedido(
  admin: SupabaseClient, orgId: string, ferramentaId: unknown,
): Promise<{ ok: true; id: string; sistema: string | null } | { ok: false; status: 400 | 404; erro: string }> {
  if (!ehUuid(ferramentaId)) return { ok: false, status: 400, erro: ERRO_FALTA_CONEXAO };
  const { data, error } = await admin.from("ferramentas_da_empresa").select("id, sistema")
    .eq("id", ferramentaId).eq("org_id", orgId).maybeSingle();
  if (error) throw new Error(`conexão não lida (código ${error.code ?? "sem código"})`);
  if (!data) return { ok: false, status: 404, erro: "Não achei esta conexão." };
  return { ok: true, id: data.id as string, sistema: (data.sistema as string | null) ?? null };
}

/** O trace da conferência: até 8 chamadas e 20 mil caracteres (o modelo não precisa de mais). */
function limitarTrace(v: unknown): unknown[] {
  const lista = Array.isArray(v) ? v.slice(0, 8) : [];
  const saida: unknown[] = [];
  let total = 0;
  for (const item of lista) {
    const texto = JSON.stringify(item) ?? "";
    if (total + texto.length > 20_000) break;
    total += texto.length;
    saida.push(item);
  }
  return saida;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    // A service role também é a origem da chave da assinatura do cartão.
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);

    // Admin ativo e aprovado de uma empresa; a org vem do perfil.
    const sessao = await usuarioAtivo(req, admin);
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);
    const { orgId, userId, ehAdmin } = sessao.usuario;
    if (!ehAdmin) return json({ error: "Apenas administradores podem criar integrações." }, 403);

    const body = await req.json().catch(() => ({})) as Record<string, unknown>;

    if (body.action === "ler_documentacao") {
      const urls = Array.isArray(body.urls) ? body.urls.map(String).map((u) => u.trim()).filter(Boolean).slice(0, MAX_URLS) : [];
      if (urls.length === 0) return json({ error: "Informe pelo menos uma URL." }, 400);
      const resultados = await Promise.all(urls.map(baixarDocumentacao));
      const documentos = resultados.flatMap((r) => (r.ok ? [r.doc] : []));
      const erros = resultados.flatMap((r, i) => (r.ok ? [] : [{ url: urls[i], erro: r.erro }]));
      return json({ ok: true, documentos, erros });
    }

    const chamar: DepsDoStudio["chamar"] = async (system, usuario) => {
      const { texto } = await chamarIA({
        organizacao: { admin, orgId },
        tarefa: "estruturado",
        maxTokens: 12_000,
        system,
        messages: [{ role: "user", content: usuario }],
      });
      return texto;
    };
    // Validador com JSONata: recusa expressão que não compila (a jornada nova).
    const validarCompilando: Validador = (valor) => validarReceita(valor, { compilar: (e) => jsonata(e) });

    // D-13: analisar, procurar_manual, gerar e corrigir gastam busca na web e IA
    // (a chave do projeto quando a org não tem a sua): 30 por hora por org.
    // Sem a RPC ou com erro dela, fechado.
    const reservar: ReservarPedido = async (chave, max, janela) => {
      const { data, error } = await admin.rpc("reservar_pedido_de_token", { _chave: chave, _max: max, _janela_segundos: janela });
      if (error) throw new Error(`reserva falhou (código ${error.code ?? "sem código"})`);
      // Só um boolean vale: resposta estranha fecha, como o erro.
      if (typeof data !== "boolean") throw new Error("reserva sem resposta válida");
      return data;
    };
    // Recusa do limite do Studio: 429 (passou) ou 503 (não deu para conferir); null segue.
    const limiteDoStudio = async () =>
      recusaDoLimite(await podeUsarOStudio(orgId, reservar, (t) => console.warn(`[integration-studio] ${t}`)));
    // Os pontos que chamam a IA também contam nos tetos da pessoa e da empresa
    // (decisão 2), depois do limite do Studio. Sem o `iaPesada`: uma jornada
    // de conexão faz umas 5 chamadas, e 10 por hora na empresa travaria a 2ª.
    const recusaDeIa = async (): Promise<{ status: 429 | 503; erro: string } | null> => {
      const studio = await limiteDoStudio();
      if (studio) return studio;
      const t = await dentroDosTetos([TETOS.iaPessoa(orgId, userId), TETOS.iaEmpresa(orgId)], reservarNoBanco(admin));
      return t.ok ? null : { status: t.status, erro: t.erro };
    };

    if (body.action === "procurar_manual") {
      const sistemaNome = String(body.sistema_nome ?? "").trim().slice(0, MAX_FERRAMENTA);
      const url = typeof body.url === "string" && body.url.trim() ? body.url.trim().slice(0, 2_000) : null;
      if (!sistemaNome && !url) return json({ error: "Diga o nome do sistema." }, 400);
      const recusa = await limiteDoStudio();
      if (recusa) {
        console.warn(`[integration-studio] procurar_manual: limite da org ${orgId} (${recusa.status})`);
        // `ok: false` com `motivo`: a tela lê como dado (não achou), sem cair no cartão de rede.
        return json({ ok: false, motivo: "outro", erro: recusa.erro, encontrado: false, documentos: [], limite: true }, recusa.status);
      }
      const chaveAnthropic = url ? null : await chaveAnthropicDaFila(admin, orgId);
      const r = await procurarManual({ sistema_nome: sistemaNome, url }, {
        fetch,
        resolverDns,
        chaveAnthropic,
        // Mesmo modelo da tarefa "estruturado" da fila (env da tarefa > do provedor > padrão).
        modelo: modeloDaTarefa("anthropic", "estruturado"),
      });
      console.log(`[integration-studio] procurar_manual ${url ? "link" : "web"} ${sistemaNome}: encontrado=${r.encontrado} documentos=${r.documentos.length}${r.erro ? ` (${r.erro})` : ""}`);
      return json({ ok: true, encontrado: r.encontrado, documentos: r.documentos });
    }

    if (body.action === "analisar") {
      const sistemaNome = String(body.sistema_nome ?? "").trim().slice(0, MAX_FERRAMENTA);
      // Com a conexão no pedido, quem decide o sistema é a linha dela, mesmo
      // nulo (fora do catálogo): é o que o `preparar` vai ler. Fora do catálogo
      // (ou cartão sem receita), a receita sai assinada para a conexão de quem
      // pede: sem a conexão, nem gasta a IA (_shared/conexao/pedidoDoStudio.ts).
      let conexao: ConexaoDoPedido | null = null;
      if (pedeConexao(body.ferramenta_id)) {
        const c = await conexaoDoPedido(admin, orgId, body.ferramenta_id);
        if (!c.ok) return json({ ok: false, motivo: "outro", erro: c.erro }, c.status);
        conexao = { id: c.id, sistema: c.sistema };
      }
      const { sistema, assinar, exigeConexao } = sistemaDaAnalise({ conexao, sistemaDoPedido: body.sistema }, sistemaPorId);
      if (!sistemaNome && !sistema) return json({ error: "Diga o nome do sistema." }, 400);
      if (exigeConexao) return json({ ok: false, motivo: "outro", erro: ERRO_FALTA_CONEXAO }, 400);
      const recusa = await recusaDeIa();
      if (recusa) {
        console.warn(`[integration-studio] analisar: limite da org ${orgId} (${recusa.status})`);
        // Mesmo formato da análise que falhou (`ok: false` + `motivo`): a tela mostra o `erro`.
        return json({ ok: false, motivo: "outro", erro: recusa.erro }, recusa.status);
      }
      const documentos = lerDocumentos(body.documentos);
      // Cartão do catálogo ainda sem receita conferida e sem documentos do dono: lê o manual do catálogo.
      if (sistema && !sistema.receita && documentos.length === 0) {
        const lidos = await Promise.all(sistema.manual.urls.slice(0, 4).map((u) => lerPaginaDoManual(u, { fetch, resolverDns })));
        for (const r of lidos) if (r.ok) documentos.push({ nome: r.doc.nome, texto: r.doc.texto, ...(r.doc.url ? { url: r.doc.url } : {}) });
      }
      const { resultado, chamadas } = await analisarSistema(
        { sistema: sistema as unknown as SistemaParaAnalise | null, sistema_nome: sistemaNome, documentos },
        { chamar, validar: validarCompilando, extrairJson, compilar },
      );
      if (resultado.ok) {
        Object.assign(resultado, await aprovarReceita(resultado.receita, { segredo: serviceKey, org_id: orgId, ferramenta_id: conexao?.id ?? null, assinar }, compilar));
      }
      console.log(`[integration-studio] analisar ${sistema?.id ?? "outro"} ${sistemaNome}: ${resultado.ok ? `ok receita=${resultado.receita ? "sim" : "não"}` : resultado.motivo} chamadas=${chamadas}`);
      return json(resultado);
    }

    if (body.action === "corrigir" && temLeituras(body.receita)) {
      const lidoConexao = lerPedidoDeConexao(body);
      if (!lidoConexao.ok) return json({ error: lidoConexao.erro }, 400);
      // A correção nunca muda o host da receita que veio (E-5). Com a conexão
      // no pedido (a conversa) e fora do catálogo, essa receita tem de ser a
      // que o `analisar` (ou um `corrigir`) assinou para esta conexão: senão a
      // correção assinaria um host qualquer. Sem conexão (o Studio da equipe),
      // corrige como antes, sem assinar (_shared/conexao/pedidoDoStudio.ts).
      let conexao: ConexaoDoPedido | null = null;
      if (pedeConexao(body.ferramenta_id)) {
        const c = await conexaoDoPedido(admin, orgId, body.ferramenta_id);
        if (!c.ok) return json({ error: c.erro }, c.status);
        conexao = { id: c.id, sistema: c.sistema };
      }
      const portao = await portaoDoCorrigir(
        { segredo: serviceKey, org_id: orgId, conexao, receita: body.receita, hosts: body.hosts, assinatura: body.assinatura },
        sistemaPorId,
      );
      if (!portao.ok) {
        console.warn(`[integration-studio] corrigir (conexão) ${conexao?.id ?? "sem conexão"}: assinatura da receita não confere`);
        return json(RECUSA_DO_DOMINIO, 403);
      }
      const trace = limitarTrace(body.trace);
      const erro = typeof body.erro === "string" ? body.erro.slice(0, 600) : null;
      const recusa = await recusaDeIa();
      if (recusa) return json({ error: recusa.erro }, recusa.status);
      const r = await corrigirReceita({ pedido: lidoConexao.pedido, receita: body.receita, trace, erro }, { chamar, validar: validarCompilando, extrairJson, compilar });
      console.log(`[integration-studio] corrigir (conexão) ${lidoConexao.pedido.ferramenta}: receita=${r.receita ? "sim" : "não"} chamadas=${r.chamadas}`);
      // Sem conexão (o Studio da equipe), a resposta é a de antes da guarda.
      if (!conexao) return json({ ok: true, diagnostico: r.diagnostico, mudancas: r.mudancas, receita: r.receita, previa: null });
      const aprovada = r.receita ? await aprovarReceita(r.receita, { segredo: serviceKey, org_id: orgId, ferramenta_id: conexao.id, assinar: portao.assinar }, compilar) : {};
      const host = r.receita ? hostDaReceita(r.receita, compilar) : null;
      return json({ ok: true, diagnostico: r.diagnostico, mudancas: r.mudancas, receita: r.receita, previa: null, host, ...aprovada });
    }

    const lido = lerPedido(body);
    if (!lido.ok) return json({ error: lido.erro }, 400);
    const { pedido } = lido;

    const deps: DepsDoStudio = { chamar, validar: validarReceita, extrairJson, compilar };

    if (body.action === "gerar") {
      const recusa = await recusaDeIa();
      if (recusa) return json({ error: recusa.erro }, recusa.status);
      const r = await gerarReceita(pedido, deps);
      console.log(`[integration-studio] gerar ${pedido.ferramenta}: cabe=${r.cabe} chamadas=${r.chamadas} revisao=${r.revisao ? (r.revisao.aplicada ? "aplicada" : "descartada") : "nenhuma"}`);
      if (!r.cabe || !r.receita) return json({ ok: true, cabe: false, motivo: r.motivo, receita: r.receita, analise: r.analise, previa: null, revisao: r.revisao });
      const validada = validarReceita(r.receita);
      if (!validada.ok) return json({ ok: true, cabe: false, motivo: `Receita inválida: ${validada.erros[0]}`, receita: r.receita, analise: r.analise, previa: null, revisao: r.revisao });
      const previa = await preverEntrega(validada.receita, envelopeDeTeste(validada.receita, orgId), { avaliar: criarAvaliador() });
      return json({ ok: true, cabe: true, motivo: null, receita: r.receita, analise: r.analise, previa: previa.ok ? previa : { ok: false, erros: [previa.erro] }, revisao: r.revisao });
    }

    if (body.action === "corrigir") {
      if (!body.receita || typeof body.receita !== "object") return json({ error: "Envie a receita que falhou." }, 400);
      const trace = Array.isArray(body.trace) ? body.trace.slice(0, 8) : [];
      const erro = typeof body.erro === "string" ? body.erro.slice(0, 600) : null;
      const recusa = await recusaDeIa();
      if (recusa) return json({ error: recusa.erro }, recusa.status);
      const r = await corrigirReceita({ pedido, receita: body.receita, trace, erro }, deps);
      console.log(`[integration-studio] corrigir ${pedido.ferramenta}: receita=${r.receita ? "sim" : "não"} chamadas=${r.chamadas}`);
      let previa = null;
      if (r.receita) {
        const validada = validarReceita(r.receita);
        if (validada.ok) {
          const p = await preverEntrega(validada.receita, envelopeDeTeste(validada.receita, orgId), { avaliar: criarAvaliador() });
          previa = p.ok ? p : { ok: false, erros: [p.erro] };
        }
      }
      return json({ ok: true, diagnostico: r.diagnostico, mudancas: r.mudancas, receita: r.receita, previa });
    }

    return json({ error: "Ação desconhecida." }, 400);
  } catch (err) {
    if (err instanceof ErroIA) return json({ error: err.publico }, err.status);
    console.error("[integration-studio]", err instanceof Error ? err.message : err);
    return json({ error: "Não foi possível falar com o agente agora. Tente de novo." }, 500);
  }
});
