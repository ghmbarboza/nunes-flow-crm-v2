import { test, expect, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import fs from "node:fs";
import { credencial as env } from "./helpers";

/**
 * Cópia local do estado da empresa antes do spec. Se uma execução cair no meio
 * (rede, timeout) sem restaurar, a próxima restaura daqui antes de começar.
 */
const COPIA = "e2e/.auth/setup-wizard-estado.json";

/**
 * O onboarding da plataforma (/setup): página inteira, sem a casca do app, com
 * a barra de etapas em cima (`setup-barra`). Admin com `setup_completed = false`
 * é levado para cá ao entrar; "Continuar depois" (`setup-depois`) libera o app
 * só na aba e leva ao Dashboard, onde o aviso do onboarding (`aviso-onboarding`)
 * mostra o passo onde a pessoa parou.
 *
 * A ordem da jornada, em sete passos na barra ("Assistente · Seu negócio · Seu
 * CRM · Seus dados · Atendente · Canal · Plataforma"):
 * 1. ASSISTENTE: só o despertar (`despertar`, a assistente se apresenta;
 *    `despertar-continuar` segue direto à conversa, com ou sem a chave da
 *    Anthropic: a chave não tem tela própria no começo).
 * 2. SEU NEGÓCIO: a conversa até o negócio (uma resposta livre que a IA
 *    transforma em nome, setor, público e tom). Fecha `voce`, `empresa` e
 *    `publico`.
 * 3. SEU CRM (`tela-modelo`): para que a empresa usa o CRM, a prévia ("O seu
 *    CRM vai ficar assim"), os ajustes e "Aprovar". Aprovar grava
 *    `organizations.crm_model`, fecha a etapa `pipeline` e põe a marca `modelo`.
 * 4. SEUS DADOS (`dados-tela`: "Trazer meus dados", `dados-trazer`, ou "Começar
 *    do zero", `dados-zero`).
 * 5. ATENDENTE: a conversa de novo, para escrever a atendente, aplicar o funil
 *    (só para quem seguiu sem guardar o modelo), ouvir a pergunta do sistema e
 *    se despedir.
 * 6. CANAL (`tela-canal`, direto na lista de canais, com "Fazer depois"; a chave
 *    da Anthropic não é pedida aqui).
 * 7. PLATAFORMA: o preparo (`preparando`), que conclui o setup sozinho e abre
 *    a plataforma na tela inicial do modelo (a chegada e o tour). Não há tela
 *    de conclusão nem botão de concluir.
 *
 * A escolha dos dados fica em `completed_steps`: `dados` (trouxe), `pulado:dados`
 * (começou do zero) e, quando o funil veio com os dados, `funil:<origem>`. A
 * importação em si não é coberta aqui: ela gravaria contatos e negócios de
 * verdade na única organização. O "já importou" é simulado respondendo a
 * leitura de `imports` com uma linha fictícia; nada é gravado.
 *
 * A chave da Anthropic: o `beforeAll` lê se a organização tem uma (a mesma
 * leitura do app), e o spec funciona nos dois casos. Depois do despertar vem a
 * conversa, com ou sem a chave. Quando a IA falha na hora da atendente, a
 * conversa oferece a chave só se a empresa não tem uma. A chave nunca é
 * guardada nem apagada aqui (seria mexer numa chave de verdade da única
 * organização).
 *
 * O canal é formulário: chave de API em campo mascarado e "Testar conexão"
 * obrigatório antes de qualquer instância. A conversa se responde ESCREVENDO:
 * Enter (ou o botão redondo, `conversa-enviar`) envia e não há outro botão;
 * `setup-step-<etapa>` fica na área de resposta da pergunta ativa.
 *
 * Este spec é a exceção da suíte: todos os outros rodam com a organização já
 * configurada (ver e2e/global-setup.ts), enquanto este precisa do estado
 * oposto. Por isso ele reverte `setup_completed` no início e restaura no fim,
 * junto com todo o contexto da empresa (inclusive o `crm_model`), as etapas do
 * pipeline, os motivos de perda e o progresso do onboarding (`setup_progress`,
 * com as marcas `dados`, `funil:` e `modelo`).
 *
 * A restauração não é cortesia: a suíte roda contra o backend real e há uma
 * única organização. Sem restaurar, um run deste spec deixaria a empresa do
 * usuário com dados de teste, o pipeline substituído e o menu do teste.
 *
 * DEPENDÊNCIA EXTERNA NA IA: entender o negócio (extract-business-profile) e
 * escrever a atendente (generate-system-prompt) chamam a IA. O spec detecta
 * uma vez em beforeAll se ela responde e escolhe entre cobrir o caminho feliz
 * ou só o caminho sem IA, em vez de falhar por uma dependência de ambiente.
 * Nos testes que só passam pela atendente, a IA é barrada (`barrarIA`): o
 * teste fica determinístico e não gasta crédito.
 *
 * Cada parte é alcançada gravando `setup_progress` (`completed_steps`) e
 * reabrindo /setup. Isso não é atalho de teste: é o mecanismo de retomada do
 * próprio setup (`faseInicial`): vale a primeira fase aberta da ordem nova,
 * também na conta antiga que começou na ordem de antes (ela passa uma vez pelo
 * "Seu CRM" e segue de onde estava). Assim a cobertura do funil, do canal e da
 * conclusão não fica refém da IA.
 */

/** As etapas que a parte do negócio fecha. */
const NEGOCIO = ["voce", "empresa", "publico"];
/** Aprovar o CRM planejado: fecha o funil e põe a marca `modelo`. */
const MODELO = ["modelo", "pipeline"];
/** As etapas de `setup_progress` que a conversa fecha, nas duas partes. */
const CONVERSA = [...NEGOCIO, "ia", "pipeline"];

/** Os passos da barra, na ordem. */
const PASSOS = ["Assistente", "Seu negócio", "Seu CRM", "Seus dados", "Atendente", "Canal", "Plataforma"];

const ORG_FIELDS = [
  "name", "business_sector", "business_description", "target_audience",
  "main_problem_solved", "brand_tone", "ai_prohibitions",
  "good_response_example", "setup_completed", "setup_completed_at", "crm_model",
] as const;

/** O caminho de cada área do modelo (`src/components/casca/areas.ts`). */
const CAMINHO: Record<string, string> = {
  dashboard: "/dashboard", metas: "/sales-goals", contatos: "/contacts",
  empresas: "/companies", negocios: "/deals", tarefas: "/tasks", agenda: "/agenda", produtos: "/products",
  whatsapp: "/whatsapp", email: "/inbox", voz: "/voz",
};

type OrgSnapshot = Record<string, unknown>;
type StageSnapshot = Record<string, unknown>;
/** O progresso do onboarding como estava; null quando a empresa não tinha linha. */
type ProgressoSnapshot = { completed_steps: string[]; current_step: string | null } | null;
type Tabela = "ai_knowledge_faqs" | "ai_knowledge_objections" | "loss_reasons";

let db: SupabaseClient;
let orgId: string;
let orgAntes: OrgSnapshot;
let etapasAntes: StageSnapshot[];
let pipelineId: string | undefined;
// As marcas `dados` e `funil:` dizem de onde veio o funil da empresa real: apagar
// a linha faria a próxima conversa aplicar o funil do setor por cima dele.
let progressoAntes: ProgressoSnapshot = null;
let iaDisponivel = false;
// A organização tem a chave da Anthropic? Decide se a conversa oferece a chave quando a IA falha.
let temChaveDeIA = false;
// A atendente grava a configuração de IA e importa FAQs/objeções. Sem snapshot,
// cada run sobrescrevia o agente da organização e acumulava base de
// conhecimento: medido em 2026-07-29, 16 FAQs e 12 objeções deixadas para trás.
let configAntes: Record<string, unknown> | null = null;
let faqIdsAntes = new Set<string>();
let objecaoIdsAntes = new Set<string>();
// Aprovar o CRM planejado (e o funil da conversa) acrescenta os motivos de perda
// do setor que faltam. Os que este run criou saem no fim.
let motivoIdsAntes = new Set<string>();
// A tela do canal grava o provedor escolhido em messaging_config ao abrir o
// cartão (inbox e campanhas dependem dele). Volta ao que era no fim.
let provedorAntes: { existia: boolean; provider: string | null } = { existia: false, provider: null };

async function idsDe(tabela: Tabela): Promise<Set<string>> {
  const { data } = await db.from(tabela).select("id").eq("org_id", orgId);
  return new Set((data ?? []).map((r) => r.id as string));
}

/** Devolve `setup_progress` ao que era: a mesma linha, ou nenhuma. */
async function restaurarProgresso(antes: ProgressoSnapshot) {
  if (antes) {
    await db.from("setup_progress").upsert({ org_id: orgId, ...antes }, { onConflict: "org_id" });
  } else {
    await db.from("setup_progress").delete().eq("org_id", orgId);
  }
}

/** Apaga só o que este run criou, comparando com o snapshot inicial. */
async function apagarNovos(tabela: Tabela, antes: Set<string>) {
  const agora = await idsDe(tabela);
  const novos = [...agora].filter((id) => !antes.has(id));
  if (novos.length) await db.from(tabela).delete().in("id", novos);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const url = env("SUPABASE_URL", "VITE_SUPABASE_URL");
  const anonKey = env("VITE_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY");
  const email = env("E2E_EMAIL") ?? "sabrina@viverdeia.ai";
  const password = env("E2E_PASSWORD");

  // Sem credenciais o spec não tem como restaurar o estado depois. Falhar aqui é
  // melhor que rodar e deixar a organização suja.
  expect(url, "SUPABASE_URL ausente").toBeTruthy();
  expect(anonKey, "chave publishable ausente").toBeTruthy();
  expect(password, "E2E_PASSWORD ausente").toBeTruthy();

  db = createClient(url!, anonKey!, { auth: { persistSession: false } });
  const { data: auth, error: authErr } = await db.auth.signInWithPassword({
    email, password: password!,
  });
  expect(authErr, `login falhou: ${authErr?.message}`).toBeNull();

  const { data: profile } = await db
    .from("profiles").select("org_id").eq("id", auth!.user!.id).maybeSingle();
  orgId = profile!.org_id as string;

  // Execução anterior interrompida: restaura a empresa e as etapas pela cópia local.
  if (fs.existsSync(COPIA)) {
    const copia = JSON.parse(fs.readFileSync(COPIA, "utf-8")) as {
      org: Record<string, unknown>; etapas: Record<string, unknown>[]; progresso?: ProgressoSnapshot;
    };
    await db.from("organizations").update(copia.org).eq("id", orgId);
    if (copia.etapas.length) await db.from("pipeline_stages").upsert(copia.etapas, { onConflict: "id" });
    await restaurarProgresso(copia.progresso ?? null);
    fs.rmSync(COPIA);
  }

  // O `crm_model` vem junto: um run que caísse no meio deixaria a empresa com o menu do teste.
  const { data: org, error: orgErr } = await db
    .from("organizations").select(ORG_FIELDS.join(",")).eq("id", orgId).single();
  expect(orgErr, `leitura da empresa falhou (a coluna crm_model existe?): ${orgErr?.message}`).toBeNull();
  orgAntes = org as unknown as OrgSnapshot;

  const { data: pipe } = await db
    .from("pipelines").select("id").eq("org_id", orgId).limit(1).maybeSingle();
  pipelineId = pipe?.id as string | undefined;
  if (pipelineId) {
    const { data: stages } = await db
      .from("pipeline_stages")
      .select("id, org_id, pipeline_id, name, order, color, win_probability")
      .eq("pipeline_id", pipelineId);
    etapasAntes = (stages ?? []) as StageSnapshot[];
  } else {
    etapasAntes = [];
  }
  const { data: prog } = await db
    .from("setup_progress").select("completed_steps, current_step").eq("org_id", orgId).maybeSingle();
  progressoAntes = prog ? { completed_steps: prog.completed_steps ?? [], current_step: prog.current_step } : null;
  fs.writeFileSync(COPIA, JSON.stringify({ org: orgAntes, etapas: etapasAntes, progresso: progressoAntes }));

  const { data: cfg } = await db
    .from("ai_messaging_config").select("*").eq("org_id", orgId).maybeSingle();
  configAntes = (cfg as Record<string, unknown> | null) ?? null;
  faqIdsAntes = await idsDe("ai_knowledge_faqs");
  objecaoIdsAntes = await idsDe("ai_knowledge_objections");
  motivoIdsAntes = await idsDe("loss_reasons");
  const { data: msg } = await db.from("messaging_config").select("provider").eq("org_id", orgId).maybeSingle();
  provedorAntes = { existia: !!msg, provider: (msg?.provider as string | null) ?? null };

  // A mesma leitura do app (useOrgApiKey): tem chave se alguma linha não está
  // desligada. Erro na leitura conta como sem chave, como no app.
  const { data: chaves, error: chavesErr } = await db
    .from("api_keys_registry").select("service_name, is_active")
    .eq("org_id", orgId).eq("service_name", "anthropic");
  temChaveDeIA = !chavesErr && (chaves ?? []).some((r) => r.is_active !== false);

  // Descobre uma vez se a IA responde, para escolher qual cobertura da
  // atendente faz sentido neste ambiente.
  const { data: sess } = await db.auth.getSession();
  const resp = await fetch(`${url}/functions/v1/generate-system-prompt`, {
    method: "POST",
    headers: {
      apikey: anonKey!,
      Authorization: `Bearer ${sess.session!.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ agent_name: "Sonda" }),
  });
  const corpo = await resp.json().catch(() => ({}));
  // 400 de "contexto insuficiente" significa que a função está viva e só falta
  // preencher a empresa, o que a própria conversa faz na primeira pergunta.
  iaDisponivel = resp.ok || resp.status === 400;
  if (!iaDisponivel) {
    console.warn(`[setup-wizard] IA indisponível (${resp.status}): ${corpo?.error ?? ""}`);
  }

  // Estado inicial do wizard: pendente, do começo e sem modelo.
  await db.from("organizations")
    .update({ setup_completed: false, setup_completed_at: null, crm_model: null }).eq("id", orgId);
  await db.from("setup_progress")
    .upsert({ org_id: orgId, current_step: "voce", completed_steps: [] }, { onConflict: "org_id" });
});

test.afterAll(async () => {
  if (!db || !orgId) return;

  // Inclui o `crm_model`: a empresa volta ao menu (e à tela inicial) que tinha.
  await db.from("organizations").update(orgAntes).eq("id", orgId);

  // Restaura as etapas PELO ID, sem apagar etapa com negócio. A versão antiga
  // apagava todas e reinseria: o ON DELETE SET NULL deixava os negócios reais sem
  // etapa e o Kanban vazio (25/09/2026). Agora o banco também recusa esse delete.
  if (pipelineId && etapasAntes.length > 0) {
    await db.from("pipeline_stages").upsert(etapasAntes, { onConflict: "id" });
    const idsAntes = new Set(etapasAntes.map((e) => e.id));
    const { data: atuais } = await db.from("pipeline_stages").select("id").eq("pipeline_id", pipelineId);
    for (const e of atuais ?? []) {
      if (idsAntes.has(e.id)) continue;
      const { count } = await db.from("deals").select("id", { count: "exact", head: true }).eq("stage_id", e.id);
      if (!count) await db.from("pipeline_stages").delete().eq("id", e.id);
    }
  }

  await restaurarProgresso(progressoAntes);
  if (fs.existsSync(COPIA)) fs.rmSync(COPIA);
  if (provedorAntes.existia) {
    await db.from("messaging_config").update({ provider: provedorAntes.provider }).eq("org_id", orgId);
  } else {
    await db.from("messaging_config").delete().eq("org_id", orgId);
  }

  // Base de conhecimento, motivos de perda e configuração de IA: devolve ao estado de antes.
  await apagarNovos("ai_knowledge_faqs", faqIdsAntes);
  await apagarNovos("ai_knowledge_objections", objecaoIdsAntes);
  await apagarNovos("loss_reasons", motivoIdsAntes);
  if (configAntes) {
    await db.from("ai_messaging_config").update(configAntes).eq("org_id", orgId);
    // As versões que o run gerou ficariam no histórico como se fossem do usuário.
    const versaoAntes = configAntes.prompt_version as number | undefined;
    if (typeof versaoAntes === "number") {
      await db.from("ai_prompt_versions").delete().eq("org_id", orgId).gt("version", versaoAntes);
    }
  }

  // Escopo local de propósito: o signOut padrão do Supabase é GLOBAL e revoga
  // todas as sessões do usuário, inclusive a que o navegador carrega de
  // e2e/.auth/user.json. As chamadas REST seguem funcionando (JWT é verificado
  // stateless), mas as edge functions validam o token com getUser contra o
  // servidor de auth e passam a responder 401, quebrando specs posteriores por
  // um motivo que não tem nada a ver com eles.
  await db.auth.signOut({ scope: "local" });
});

/**
 * Grava o ponto da jornada como a própria tela grava: as etapas fechadas e a
 * etapa atual. O setup volta a ficar pendente (o preparo de um teste anterior
 * pode tê-lo concluído).
 */
async function gravarProgresso(completed_steps: string[], current_step: string) {
  await db.from("organizations")
    .update({ setup_completed: false, setup_completed_at: null }).eq("id", orgId);
  await db.from("setup_progress")
    .upsert({ org_id: orgId, current_step, completed_steps }, { onConflict: "org_id" });
}

/** Um modelo aprovado, como o app grava em `organizations.crm_model`. */
function modeloDeTeste(areas: string[], abre_em: string) {
  return {
    versao: 1, objetivos: ["vender"], principal: "vender", texto_livre: "TESTE E2E",
    areas, abre_em, aprovado_em: new Date().toISOString(), aprovado_por: null,
  };
}

/** Grava (ou tira) o modelo da empresa: o ponto de partida de cada teste que depende dele. */
async function definirModelo(modelo: ReturnType<typeof modeloDeTeste> | null) {
  const { error } = await db.from("organizations").update({ crm_model: modelo }).eq("id", orgId);
  expect(error, `não foi possível gravar o crm_model: ${error?.message}`).toBeNull();
}

async function lerModelo(): Promise<Record<string, unknown> | null> {
  const { data } = await db.from("organizations").select("crm_model").eq("id", orgId).single();
  return (data?.crm_model as Record<string, unknown> | null) ?? null;
}

/** "Começar do zero": a escolha que não importa nada. É o padrão dos testes. */
const ZERO = ["pulado:dados"];

/**
 * Reabre no canal: o negócio, o modelo, os dados e a atendente feitos, o canal
 * ainda aberto (nem feito, nem pulado).
 */
async function abrirNoCanal(page: Page, escolha: string[] = ZERO) {
  await gravarProgresso([...NEGOCIO, ...MODELO, ...escolha, "ia"], "canal");
  await page.goto("/setup");
  await expect(page.getByTestId("tela-canal")).toBeVisible();
}

/** Do despertar até a conversa: "Continuar" leva direto a ela, com ou sem a chave da Anthropic. */
async function passarPeloDespertar(page: Page) {
  await expect(page.getByTestId("despertar")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("despertar-continuar").click({ timeout: 15_000 });
  await expect(page.getByTestId("conversa-chat")).toBeVisible({ timeout: 15_000 });
}

/**
 * Reabre na atendente: o negócio, o modelo aprovado (que fecha o funil) e a
 * escolha dos dados feitos. A conversa abre com o "bem-vindo de volta". O canal
 * fica aberto, como na ordem nova: a conversa se despede entregando para ele.
 * `canalPulado` simula quem já tinha pulado o canal: a despedida leva ao preparo.
 */
async function abrirNaAtendente(page: Page, opcoes: { escolha?: string[]; canalPulado?: boolean } = {}) {
  const canal = opcoes.canalPulado ? ["pulado:canal"] : [];
  await gravarProgresso([...NEGOCIO, ...MODELO, ...(opcoes.escolha ?? ZERO), ...canal], "ia");
  await page.goto("/setup");
  await expect(page.getByTestId("conversa-chat")).toBeVisible({ timeout: 15_000 });
}

/**
 * A IA da atendente fora do ar, de propósito: determinístico e sem gastar
 * crédito, nos testes que só passam pela atendente.
 */
async function barrarIA(page: Page) {
  await page.route("**/functions/v1/generate-system-prompt", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "A IA não respondeu como esperado. Tente de novo." }),
    }),
  );
}

/**
 * A atendente deixada para depois. Com a IA barrada, a pergunta é a da falha
 * (`setup-ia-sem-ia`); com um perfil já salvo na empresa, a IA nem é chamada e a
 * pergunta é a da aprovação (`setup-ia-aprovar`). As duas aceitam "deixar para
 * depois".
 */
async function deixarAtendenteParaDepois(page: Page) {
  const campo = page.getByTestId("setup-ia-sem-ia").or(page.getByTestId("setup-ia-aprovar"));
  await expect(campo).toBeVisible({ timeout: 30_000 });
  await campo.fill("deixar para depois");
  await campo.press("Enter");
}

/** Escreve a resposta no campo ativo e dá Enter: a única forma de responder. */
async function responder(page: Page, testid: string, texto: string) {
  const campo = page.getByTestId(testid);
  await expect(campo).toBeVisible();
  await campo.fill(texto);
  await campo.press("Enter");
}

/** Com o canal aberto, a conversa se despede entregando para ele, e a tela do canal entra. */
async function despedidaAteOCanal(page: Page) {
  await expect(page.getByTestId("conversa-atual")).toContainText(
    "Pronto, aprendi o essencial. Agora falta o canal por onde os clientes vão falar com a atendente.",
    { timeout: 30_000 },
  );
  await expect(page.getByTestId("tela-canal")).toBeVisible({ timeout: 30_000 });
}

/**
 * Do "Seu CRM" à atendente SEM guardar o modelo: a gravação falha (a escrita na
 * organização cai nesta página, como numa queda de rede), a tela diz, e "Seguir
 * e ajustar depois" segue sem a marca `modelo` e sem fechar o funil. É o único
 * caminho de verdade em que a atendente chega com o funil aberto (e a conversa
 * o aplica). A tela grava o funil antes do modelo: numa empresa sem negócios,
 * o funil do setor pode já ter entrado aqui; a conversa o aplica de novo.
 */
async function seguirSemGuardarOModelo(page: Page, escolha: string[]) {
  await definirModelo(null);
  await gravarProgresso([...escolha, ...NEGOCIO], "pipeline");
  const barrar = "**/rest/v1/organizations*";
  // Queda de rede, não erro do banco: só ela manda conferir a internet.
  await page.route(barrar, (route) => (route.request().method() === "PATCH" ? route.abort("failed") : route.continue()));
  await page.goto("/setup");
  await expect(page.getByTestId("tela-modelo")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("modelo-objetivo-vender").check();
  await page.getByTestId("modelo-montar").click();
  await page.getByTestId("modelo-aprovar").click();
  await expect(page.getByTestId("modelo-erro")).toContainText(
    "Não consegui guardar o seu CRM agora. Confira a sua internet e tente de novo.",
    { timeout: 15_000 },
  );
  // Nada avançou: a prévia continua na tela, para tentar de novo.
  await expect(page.getByTestId("planejador-do-crm")).toHaveAttribute("data-vista", "previa");
  await page.getByTestId("modelo-seguir-sem-guardar").click();
  await page.unroute(barrar);
  await expect(page.getByTestId("conversa-chat")).toBeVisible({ timeout: 15_000 });
  const feitos = await passosFeitos();
  expect(feitos).not.toContain("modelo");
  expect(feitos).not.toContain("pipeline");
  expect(await lerModelo(), "seguir sem guardar não grava o modelo").toBeNull();
}

/** Uma importação concluída, fictícia: 3 contatos de uma planilha. Nunca vai ao banco. */
function importacaoFicticia() {
  const agora = new Date().toISOString();
  return {
    id: "00000000-0000-4000-8000-00000000e2e1", org_id: orgId, kind: "contacts", source: "csv",
    file_name: "TESTE-e2e.csv", status: "completed", stats: { total: 3, created: 3, updated: 0, error: 0 },
    mapping: {}, error_report: null, connection_id: null, created_by: null,
    created_at: agora, completed_at: agora, undone_at: null,
  };
}

/**
 * Vigia a importação nesta página: qualquer escrita em `imports` e qualquer
 * chamada a import-run ou crm-connect é BARRADA (nunca chega ao banco) e
 * anotada, para o teste provar que nada foi importado. A leitura de `imports`
 * também é respondida aqui, para não depender do histórico da empresa real:
 * vazia (nunca importou) ou, com `jaImportou`, com a linha fictícia.
 */
async function vigiarImportacao(page: Page, opcoes: { jaImportou?: boolean } = {}): Promise<string[]> {
  const tentativas: string[] = [];
  await page.route("**/rest/v1/imports*", (route) => {
    const req = route.request();
    if (req.method() !== "GET" && req.method() !== "HEAD") {
      tentativas.push(`${req.method()} imports`);
      return route.abort();
    }
    const linhas = opcoes.jaImportou ? [importacaoFicticia()] : [];
    // `.maybeSingle()` pede um objeto (ou null); a lista pede um array.
    const umaSo = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "content-range": linhas.length ? "0-0/1" : "*/0" },
      body: JSON.stringify(umaSo ? (linhas[0] ?? null) : linhas),
    });
  });
  for (const fn of ["import-run", "crm-connect"]) {
    await page.route(`**/functions/v1/${fn}*`, (route) => {
      tentativas.push(fn);
      return route.abort();
    });
  }
  return tentativas;
}

async function passosFeitos(): Promise<string[]> {
  const { data } = await db.from("setup_progress").select("completed_steps").eq("org_id", orgId).single();
  return (data?.completed_steps as string[] | null) ?? [];
}

async function etapasDoFunil() {
  const { data } = await db.from("pipeline_stages").select("id, name, order").eq("pipeline_id", pipelineId!).order("order");
  return data ?? [];
}

/** Os ids das áreas de um grupo da prévia, na ordem em que aparecem. */
async function areasDoGrupo(page: Page, grupo: "seu-crm" | "mais"): Promise<string[]> {
  return page
    .getByTestId("modelo-previa")
    .locator(`[data-grupo="${grupo}"] [data-previa-area]`)
    .evaluateAll((els) => els.map((el) => (el.getAttribute("data-testid") ?? "").replace("previa-area-", "")));
}

test("a barra mostra os sete passos, e cada fase acende o seu", async ({ page }) => {
  await barrarIA(page);
  await vigiarImportacao(page);
  await definirModelo(null);
  const barra = page.getByTestId("setup-barra");
  const contador = page.getByTestId("setup-barra-contador");

  await gravarProgresso([], "voce");
  await page.goto("/setup");
  await expect(page.getByTestId("despertar")).toBeVisible({ timeout: 15_000 });
  for (const passo of PASSOS) await expect(barra).toContainText(passo);
  await expect(contador).toHaveText("Passo 1 de 7");

  // Cada parte da jornada é um passo: a fase aberta pelo progresso acende o dela.
  for (const caso of [
    { feitos: NEGOCIO, testid: "tela-modelo", passo: 3 },
    { feitos: [...NEGOCIO, ...MODELO], testid: "dados-tela", passo: 4 },
    { feitos: [...NEGOCIO, ...MODELO, ...ZERO], testid: "conversa-chat", passo: 5 },
    { feitos: [...NEGOCIO, ...MODELO, ...ZERO, "ia"], testid: "tela-canal", passo: 6 },
  ]) {
    await gravarProgresso(caso.feitos, "voce");
    await page.goto("/setup");
    await expect(page.getByTestId(caso.testid)).toBeVisible({ timeout: 15_000 });
    await expect(contador).toHaveText(`Passo ${caso.passo} de 7`);
    await expect(barra.locator("[aria-current='step']")).toContainText(PASSOS[caso.passo - 1]);
  }
});

test("reabrir no meio cai na fase certa, também na conta antiga que ainda não planejou o CRM", async ({ page }) => {
  await barrarIA(page);
  await vigiarImportacao(page);
  await definirModelo(null);
  for (const caso of [
    { nome: "conta nova", feitos: [] as string[], testid: "despertar" },
    { nome: "negócio começado", feitos: ["voce"], testid: "conversa-chat", fala: "“Seu negócio”" },
    { nome: "negócio contado", feitos: NEGOCIO, testid: "tela-modelo" },
    { nome: "modelo aprovado", feitos: [...NEGOCIO, ...MODELO], testid: "dados-tela" },
    { nome: "dados escolhidos", feitos: [...NEGOCIO, ...MODELO, ...ZERO], testid: "conversa-chat", fala: "“Atendente”" },
    { nome: "atendente feita", feitos: [...NEGOCIO, ...MODELO, ...ZERO, "ia"], testid: "tela-canal" },
    // A conta que começou na ordem antiga (dados primeiro, conversa inteira) e não tem a marca `modelo`.
    { nome: "conta antiga sem modelo", feitos: ["dados", ...CONVERSA], testid: "tela-modelo" },
  ]) {
    await gravarProgresso(caso.feitos, "voce");
    await page.goto("/setup");
    await expect(page.getByTestId(caso.testid), caso.nome).toBeVisible({ timeout: 15_000 });
    if (caso.fala) {
      await expect(page.getByTestId("conversa-fala").first(), caso.nome).toContainText("Bem-vindo de volta", { timeout: 15_000 });
      await expect(page.getByTestId("conversa-fala").first(), caso.nome).toContainText(caso.fala);
    }
  }
});

test("conta nova: a assistente se apresenta, e a conversa abre com o oi pelo nome do cadastro, sem lista", async ({ page }) => {
  await gravarProgresso([], "voce");
  await page.goto("/setup");

  // Sem importação nesta aba, ela não fala de dados chegando.
  const despertar = page.getByTestId("despertar");
  await expect(despertar).toBeVisible({ timeout: 15_000 });
  await expect(despertar).toContainText("conhecer o seu negócio e montar o CRM do seu jeito", { timeout: 15_000 });
  await expect(despertar).not.toContainText("Enquanto os seus dados chegam");
  await expect(page.getByTestId("setup-barra-importacao")).toHaveCount(0);

  await passarPeloDespertar(page);
  await expect(page.getByTestId("conversa-fala").first()).toContainText(/Oi, .+! Vou deixar o Flow CRM/, { timeout: 15_000 });
  await expect(page.getByTestId("conversa-fala").first()).not.toContainText("Bem-vindo de volta");
  await expect(page.getByTestId("setup-step-empresa")).toBeVisible();
  await expect(page.getByTestId("setup-negocio")).toBeVisible();
  await expect(page.getByTestId("setup-barra-contador")).toHaveText("Passo 2 de 7");
  // Sem lista de opções, sem ícone na conversa, e um botão só: o de enviar.
  await expect(page.getByTestId("setup-conversa").locator("ol, ul")).toHaveCount(0);
  await expect(page.getByTestId("setup-conversa").getByRole("button")).toHaveCount(1);
  await expect(page.getByText("Configuração guiada")).toHaveCount(0);
});

test("com ou sem a chave da Anthropic: depois da apresentação vem direto à conversa, e a tela da chave não aparece", async ({ page }) => {
  await gravarProgresso([], "voce");
  await page.goto("/setup");
  await expect(page.getByTestId("despertar")).toBeVisible({ timeout: 15_000 });
  // O passo 1 da barra é só a apresentação.
  await expect(page.getByTestId("setup-barra-contador")).toHaveText("Passo 1 de 7");
  await page.getByTestId("despertar-continuar").click({ timeout: 15_000 });

  // Da apresentação, direto ao passo 2: nenhuma fase no meio.
  await expect(page.getByTestId("conversa-chat")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("setup-barra-contador")).toHaveText("Passo 2 de 7");
  await expect(page.locator("[data-fase='chave']")).toHaveCount(0);
  await expect(page.getByTestId("tela-chave")).toHaveCount(0);
  await expect(page.getByTestId("setup-chave")).toHaveCount(0);
  await expect(page.getByTestId("setup-chave-depois")).toHaveCount(0);
  await expect(page.getByText("Ligue a IA da sua atendente")).toHaveCount(0);
});

test("o negócio numa resposta só: vira nome, setor e descrição na organização, fecha você, empresa e público, e leva ao “Seu CRM”", async ({ page }) => {
  test.setTimeout(120_000);
  await definirModelo(null);
  await gravarProgresso([], "voce");
  await page.goto("/setup");
  await passarPeloDespertar(page);
  await responder(page, "setup-negocio", "Somos a Empresa E2E Wizard, uma imobiliária em Campinas: vendemos e alugamos imóveis residenciais para famílias que procuram o primeiro imóvel E2E.");

  // Com IA o nome sai do texto; sem IA a conversa pergunta só o nome.
  const nome = page.getByTestId("setup-org-name");
  // A passagem é a última fala da parte do negócio: logo depois a conversa sai e entra o "Seu CRM".
  const fim = page.getByTestId("setup-conversa").getByText("Agora quero entender para que você vai usar o CRM, para montar tudo do seu jeito.");
  await expect(nome.or(fim)).toBeVisible({ timeout: 90_000 });
  if (await nome.isVisible()) await responder(page, "setup-org-name", "Empresa E2E Wizard");

  // Nada do que foi entendido volta para a tela: só "Perfeito." e a passagem para o CRM.
  await expect(fim).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("setup-conversa")).toContainText("Perfeito.");
  await expect(page.getByTestId("tela-modelo")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("planejador-do-crm")).toHaveAttribute("data-vista", "objetivos");
  await expect(page.getByTestId("setup-barra-contador")).toHaveText("Passo 3 de 7");
  // A atendente não entra nesta parte.
  await expect(page.getByTestId("setup-step-ia")).toHaveCount(0);

  await expect(async () => {
    const { data } = await db
      .from("organizations")
      .select("name, business_sector, business_description")
      .eq("id", orgId).single();
    expect(data!.name).toBe("Empresa E2E Wizard");
    expect(data!.business_sector).toBe("imobiliario");
    expect(data!.business_description).toContain("E2E");
  }).toPass({ timeout: 10_000 });
  const feitos = await passosFeitos();
  expect(feitos).toEqual(expect.arrayContaining(NEGOCIO));
  expect(feitos).not.toContain("ia");
});

test("Seu CRM: sem opção, o erro; com um objetivo, a prévia do menu dele; ajustar muda a prévia; aprovar grava o modelo e leva aos dados", async ({ page }) => {
  test.setTimeout(90_000);
  const tentativas = await vigiarImportacao(page);
  await definirModelo(null);
  await gravarProgresso(NEGOCIO, "pipeline");
  await page.goto("/setup");

  const planejador = page.getByTestId("planejador-do-crm");
  await expect(page.getByTestId("tela-modelo")).toBeVisible({ timeout: 15_000 });
  await expect(planejador).toHaveAttribute("data-vista", "objetivos", { timeout: 15_000 });
  await expect(planejador.getByRole("heading", { level: 1 })).toHaveText("Para que você vai usar o CRM?");
  await expect(planejador).toContainText("Pode marcar mais de uma opção.");

  // Sem opção marcada: o erro, e a tela fica nos objetivos.
  await page.getByTestId("modelo-montar").click();
  await expect(page.getByTestId("modelo-erro-objetivos")).toHaveText("Marque pelo menos uma opção.");
  await expect(planejador).toHaveAttribute("data-vista", "objetivos");

  // Duas marcadas: aparece a escolha do principal; uma só, ela some.
  await page.getByTestId("modelo-objetivo-vender").check();
  await expect(page.getByTestId("modelo-erro-objetivos")).toHaveCount(0);
  await page.getByTestId("modelo-objetivo-atender").check();
  await expect(planejador).toContainText("Qual é o principal?");
  await expect(page.getByTestId("modelo-principal-vender")).toBeVisible();
  await expect(page.getByTestId("modelo-principal-atender")).toBeVisible();
  await page.getByTestId("modelo-objetivo-vender").uncheck();
  await expect(page.getByTestId("modelo-principal-atender")).toHaveCount(0);
  await page.getByTestId("modelo-texto-livre").fill("TESTE E2E: responder rápido no WhatsApp.");

  // Montar: a prévia com o menu do objetivo "Atender clientes com a IA".
  await page.getByTestId("modelo-montar").click();
  await expect(planejador).toHaveAttribute("data-vista", "previa");
  await expect(planejador.getByRole("heading", { level: 1 })).toHaveText("O seu CRM vai ficar assim");
  await expect(page.getByTestId("modelo-previa")).toHaveAttribute("data-variante", "computador");
  // O Dashboard vem sempre em primeiro no "Seu CRM".
  expect(await areasDoGrupo(page, "seu-crm")).toEqual(["dashboard", "whatsapp", "contatos", "tarefas", "agenda"]);
  await expect(page.getByTestId("previa-area-whatsapp").getByTestId("previa-abre-aqui")).toHaveText("Abre aqui");
  const tela = page.getByTestId("previa-tela");
  await expect(tela).toHaveAttribute("data-area", "whatsapp");
  await expect(tela).toContainText("Exemplo com dados fictícios");
  await expect(page.getByTestId("previa-funil")).toContainText("Seu funil:");
  await expect(page.getByTestId("previa-aviso-funil")).toBeVisible();

  // Clicar numa área troca a tela de exemplo.
  await page.getByTestId("previa-area-contatos").click();
  await expect(tela).toHaveAttribute("data-area", "contatos");

  // "Não é isso" volta aos objetivos com as escolhas; montar de novo devolve a mesma prévia.
  await page.getByTestId("modelo-nao-e-isso").click();
  await expect(planejador).toHaveAttribute("data-vista", "objetivos");
  await expect(page.getByTestId("modelo-objetivo-atender")).toBeChecked();
  await expect(page.getByTestId("modelo-texto-livre")).toHaveValue("TESTE E2E: responder rápido no WhatsApp.");
  await page.getByTestId("modelo-montar").click();
  await expect(planejador).toHaveAttribute("data-vista", "previa");

  // O painel já está ao lado da prévia: desligar a Agenda a leva para o grupo "Mais" na hora.
  await expect(planejador.getByRole("button", { name: "Ajustar" })).toHaveCount(0);
  await expect(planejador.getByRole("heading", { level: 2, name: "Áreas do menu" })).toBeVisible();
  // O Dashboard aparece ligado, sem como desligar.
  await expect(page.getByTestId("ajuste-area-dashboard")).toBeChecked();
  await expect(page.getByTestId("ajuste-area-dashboard")).toHaveAttribute("aria-disabled", "true");
  await expect(planejador).toContainText("Sempre no menu");
  await expect(page.getByTestId("ajuste-area-agenda")).toBeChecked();
  await page.getByTestId("ajuste-area-agenda").uncheck();
  await expect(planejador).toHaveAttribute("data-vista", "previa");
  expect(await areasDoGrupo(page, "seu-crm")).toEqual(["dashboard", "whatsapp", "contatos", "tarefas"]);
  expect(await areasDoGrupo(page, "mais")).toContain("agenda");
  expect(await areasDoGrupo(page, "mais")).not.toContain("dashboard");

  // Aprovar: o modelo vai para a empresa, o funil fica fechado com a marca `modelo`, e a jornada segue para os dados.
  await page.getByTestId("modelo-aprovar").click();
  await expect(page.getByTestId("dados-tela")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("setup-barra-contador")).toHaveText("Passo 4 de 7");
  await expect(async () => {
    const modelo = await lerModelo();
    expect(modelo).toMatchObject({
      versao: 1,
      objetivos: ["atender"],
      principal: "atender",
      areas: ["dashboard", "whatsapp", "contatos", "tarefas"],
      abre_em: "whatsapp",
    });
    expect(modelo!.texto_livre).toBe("TESTE E2E: responder rápido no WhatsApp.");
  }).toPass({ timeout: 10_000 });
  expect(await passosFeitos()).toEqual(expect.arrayContaining(["pipeline", "modelo"]));
  expect(tentativas).toEqual([]);
});

test("Seus dados, depois do CRM: as duas escolhas, e olhar não grava nada", async ({ page }) => {
  const tentativas = await vigiarImportacao(page);
  await gravarProgresso([...NEGOCIO, ...MODELO], "dados");
  await page.goto("/setup");

  const tela = page.getByTestId("dados-tela");
  await expect(tela).toBeVisible({ timeout: 15_000 });
  await expect(tela).toContainText("Você já tem clientes em outro lugar?");
  await expect(page.getByTestId("dados-trazer")).toContainText("Trazer meus dados");
  await expect(page.getByTestId("dados-zero")).toContainText("Começar do zero");

  // "Trazer meus dados" abre o importador (planilha ou outro CRM); "Voltar" devolve às escolhas.
  await page.getByTestId("dados-trazer").click();
  await expect(page.getByTestId("dados-aba-planilha")).toBeVisible();
  await expect(page.getByTestId("dados-aba-crm")).toBeVisible();
  await page.getByTestId("dados-voltar").click();
  await expect(page.getByTestId("dados-zero")).toBeVisible();

  // Olhar não grava nada: a escolha continua por fazer e nada foi importado.
  const feitos = await passosFeitos();
  expect(feitos).not.toContain("dados");
  expect(feitos).not.toContain("pulado:dados");
  expect(tentativas).toEqual([]);
});

test("“Começar do zero” grava pulado:dados e a conversa volta na atendente, sem aplicar o funil de novo", async ({ page }) => {
  test.setTimeout(90_000);
  const tentativas = await vigiarImportacao(page);
  await barrarIA(page);
  const antes = await etapasDoFunil();
  await gravarProgresso([...NEGOCIO, ...MODELO], "dados");
  await page.goto("/setup");
  await page.getByTestId("dados-zero").click({ timeout: 15_000 });

  // Vindo dos dados, na mesma visita: "Voltei", nunca "bem-vindo de volta".
  await expect(page.getByTestId("conversa-chat")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("conversa-fala").first()).toContainText(/^Voltei(, .+)?\. Falta pouco\.$/, { timeout: 15_000 });
  await expect(page.getByTestId("conversa-fala").first()).not.toContainText("Bem-vindo de volta");
  await expect(page.getByTestId("setup-barra-contador")).toHaveText("Passo 5 de 7");
  await expect(async () => {
    const feitos = await passosFeitos();
    expect(feitos).toContain("pulado:dados");
    expect(feitos).not.toContain("dados");
  }).toPass({ timeout: 10_000 });

  // A atendente fica para depois; o funil, que o modelo aprovado já fechou, não volta.
  await deixarAtendenteParaDepois(page);
  await expect(page.getByTestId("setup-sistema")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("setup-conversa")).not.toContainText("funil de vendas");
  await expect(page.getByTestId("setup-conversa")).not.toContainText("Renomeei as etapas");
  await responder(page, "setup-sistema", "não usamos");
  await despedidaAteOCanal(page);
  expect(await etapasDoFunil(), "o funil aprovado no modelo fica como está").toEqual(antes);
  expect(tentativas).toEqual([]);
});

test("já importou (o Refazer): “Seus dados já estão aqui”, e “Seguir” grava dados sem importar de novo nem perder o funil", async ({ page }) => {
  // O Refazer guarda só a marca do funil; o negócio e o CRM refeitos levam aos dados.
  const tentativas = await vigiarImportacao(page, { jaImportou: true });
  await barrarIA(page);
  await gravarProgresso(["funil:planilha", ...NEGOCIO, ...MODELO], "dados");
  await page.goto("/setup");

  // O testid fica nos botões; o título e a contagem ficam no cabeçalho da tela.
  await expect(page.getByTestId("dados-ja-importou")).toBeVisible({ timeout: 15_000 });
  const tela = page.getByTestId("dados-tela");
  await expect(tela.getByRole("heading", { level: 1 })).toHaveText("Seus dados já estão aqui");
  await expect(page.getByTestId("dados-ja-importou-sub")).toHaveText("Entraram 3 contatos.");
  await expect(page.getByTestId("dados-trazer-mais")).toBeVisible();
  await expect(page.getByTestId("dados-zero")).toHaveCount(0);

  await page.getByTestId("dados-seguir").click();
  await expect(page.getByTestId("conversa-chat")).toBeVisible({ timeout: 15_000 });
  await expect(async () => {
    const feitos = await passosFeitos();
    expect(feitos).toEqual(expect.arrayContaining(["dados", "funil:planilha"]));
  }).toPass({ timeout: 10_000 });
  expect(tentativas, "nada é importado de novo").toEqual([]);
});

test("com o negócio, o modelo, os dados e a atendente feitos e o canal aberto, reabre no canal", async ({ page }) => {
  await abrirNoCanal(page, ["dados"]);
  await expect(page.getByTestId("dados-tela")).toHaveCount(0);
  await expect(page.getByTestId("setup-conversa")).toHaveCount(0);
  await expect(page.getByTestId("tela-modelo")).toHaveCount(0);
});

test("com tudo fechado, reabre no preparo, que conclui sozinho; sem modelo, a plataforma abre no Dashboard", async ({ page }) => {
  await definirModelo(null);
  await gravarProgresso(["dados", ...CONVERSA, "modelo", "pulado:canal"], "voz");
  await page.goto("/setup");
  await expect(page.getByTestId("preparando")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("tela-canal")).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 45_000 });
});

test("conta antiga no meio do onboarding (canal fechado, negócio contado, sem a marca do modelo): vê “Seu CRM” uma vez, numa página inteira", async ({ page }) => {
  const tentativas = await vigiarImportacao(page);
  await barrarIA(page);
  await definirModelo(null);
  await gravarProgresso(["pulado:canal", ...NEGOCIO], "ia");
  await page.goto("/setup");
  await expect(page.getByTestId("tela-modelo")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("dados-tela")).toHaveCount(0);
  await expect(page.getByTestId("tela-canal")).toHaveCount(0);
  // Página inteira: a barra de etapas (a marca, os passos e "Continuar depois") e a tela, sem caixa, título ou X.
  await expect(page.getByTestId("setup-page")).toBeVisible();
  await expect(page.getByTestId("setup-barra")).toBeVisible();
  await expect(page.getByTestId("setup-barra").locator("[aria-current='step']")).toContainText("Seu CRM");
  await expect(page.getByTestId("setup-depois")).toBeVisible();
  await expect(page.getByText("Configuração guiada")).toHaveCount(0);
  await expect(page.locator('[data-sidebar="sidebar"]')).toHaveCount(0);

  // Com o modelo aprovado e os dados escolhidos, reabrir volta para a atendente, de onde parou.
  await gravarProgresso(["pulado:canal", ...NEGOCIO, ...MODELO, ...ZERO], "ia");
  await page.goto("/setup");
  await expect(page.getByTestId("conversa-fala").first()).toContainText("Bem-vindo de volta", { timeout: 15_000 });
  await expect(page.getByTestId("conversa-fala").first()).toContainText("Paramos em “Atendente”; vamos continuar de lá.");
  expect(tentativas).toEqual([]);
});

test("a atendente é escrita com IA, resumida na conversa e aprovada escrevendo “parece bom”; sem funil de novo, a conversa entrega para o canal", async ({ page }) => {
  test.skip(!iaDisponivel, "generate-system-prompt indisponível neste ambiente");

  // Medido em produção pelo AI Gateway: ~60s só na chamada. O timeout do config
  // (60s por teste) venceria antes do expect de 90s.
  test.setTimeout(180_000);

  // A etapa começa sozinha: sem pergunta de nome, a atendente nasce "Sofia".
  await abrirNaAtendente(page);
  await expect(page.getByTestId("setup-step-ia")).toBeVisible();
  await expect(page.getByTestId("conversa-atual")).toContainText("Vou chamá-la de Sofia");
  await expect(page.getByTestId("setup-ia-aprovar")).toBeVisible({ timeout: 90_000 });
  // Uma frase sobre a atendente, nunca o prompt.
  await expect(page.getByTestId("conversa-atual")).toContainText("A Sofia está pronta:");
  await expect(page.getByTestId("conversa-atual")).not.toContainText("<role>");

  await responder(page, "setup-ia-aprovar", "parece bom");
  // Aprovada: o funil já veio aprovado no "Seu CRM" e não é aplicado de novo;
  // todos ouvem a pergunta do sistema; a conversa se despede e entrega para o canal.
  await expect(page.getByTestId("setup-sistema")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("setup-conversa")).not.toContainText("funil de vendas");
  await responder(page, "setup-sistema", "não usamos");
  await despedidaAteOCanal(page);
  await expect(async () => {
    const { data } = await db.from("ai_messaging_config").select("agent_name, system_prompt").eq("org_id", orgId).maybeSingle();
    expect(data!.agent_name).toBe("Sofia");
    expect(data!.system_prompt).toContain("<role>");
  }).toPass({ timeout: 10_000 });
});

/**
 * Falha da IA: o caminho que antes travava o onboarding. A falha é forçada
 * interceptando a chamada: determinístico, roda sempre, não gasta crédito.
 * Sem a chave na empresa, a conversa oferece colocá-la ali mesmo.
 */
test("IA fora do ar: sem a chave, a conversa a oferece; depois, o rascunho, e o onboarding não trava (canal já pulado: segue ao preparo)", async ({ page }) => {
  // A atendente abre com o prompt salvo quando ele existe (fonte única com
  // Configurações > IA), e o teste anterior pode ter salvo um. Zerar o prompt
  // reproduz o cenário real: primeira configuração com o provedor fora do ar.
  // String vazia, não null: a coluna é NOT NULL.
  const { error: limparErr } = await db
    .from("ai_messaging_config")
    .update({ system_prompt: "" })
    .eq("org_id", orgId);
  expect(limparErr, `não foi possível zerar o prompt: ${limparErr?.message}`).toBeNull();

  await barrarIA(page);
  await abrirNaAtendente(page, { canalPulado: true });

  // O erro aparece com a causa real vinda da function, não a genérica do client,
  // e a pergunta seguinte oferece o rascunho (e a chave, se a empresa não tem).
  await expect(page.getByTestId("setup-ia-sem-ia")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("conversa-atual")).toContainText("A IA não respondeu como esperado");

  if (!temChaveDeIA) {
    await expect(page.getByTestId("conversa-atual")).toContainText(
      "Quer colocar a chave da Anthropic agora, que eu tente de novo, ou monto um rascunho para você revisar depois?",
    );
    // A chave é formulário: abre num diálogo fora dos balões. Sair sem guardar pergunta de novo.
    await responder(page, "setup-ia-sem-ia", "coloco a chave");
    const dialogo = page.getByTestId("conversa-chave");
    await expect(dialogo).toBeVisible();
    await expect(dialogo).toContainText("Ligue a IA da sua atendente");
    await expect(dialogo.getByTestId("setup-chave-campo")).toBeVisible();
    await page.getByTestId("conversa-chave-depois").click();
    await expect(dialogo).toHaveCount(0);
    await expect(page.getByTestId("setup-conversa")).toContainText("Sem problema.");
    await expect(page.getByTestId("setup-ia-sem-ia")).toBeVisible({ timeout: 15_000 });
  } else {
    await expect(page.getByTestId("conversa-atual")).toContainText("Quer que eu tente de novo, ou monto um rascunho");
  }

  await responder(page, "setup-ia-sem-ia", "monta o rascunho");
  // Rascunho montado localmente, avisado como rascunho; o que importa: dá para sair
  // da etapa, e a conversa segue (sistema, despedida) até o preparo,
  // porque o canal já estava fechado.
  await responder(page, "setup-sistema", "não usamos");
  await expect(page.getByTestId("preparando")).toBeVisible({ timeout: 30_000 });

  // E a IA não pode ter sido ativada por um prompt que ela não escreveu.
  await expect(async () => {
    const { data } = await db
      .from("ai_messaging_config")
      .select("is_active, system_prompt")
      .eq("org_id", orgId).maybeSingle();
    expect(data!.is_active).toBe(false);
    expect(data!.system_prompt).toContain("<role>");
  }).toPass({ timeout: 10_000 });
});

test("funil de quem começou do zero e seguiu sem guardar o modelo: a sugestão do setor é aplicada sozinha, vem a pergunta do sistema, e nenhum negócio perde a etapa", async ({ page }) => {
  test.setTimeout(90_000);
  const semEtapaAntes = (await db.from("deals").select("id", { count: "exact", head: true }).eq("org_id", orgId).is("stage_id", null)).count ?? 0;

  await barrarIA(page);
  await seguirSemGuardarOModelo(page, ZERO);
  await deixarAtendenteParaDepois(page);
  // As etapas vêm numa frase, com setas (ou, com negócios no funil, renomeadas); depois vem a pergunta do sistema.
  await expect(page.getByTestId("setup-conversa")).toContainText(/funil de vendas para .+: .+ → .+|Renomeei as etapas do seu funil/, { timeout: 30_000 });
  await responder(page, "setup-sistema", "não usamos");
  await despedidaAteOCanal(page);

  // Aplicar o funil nunca pode tirar negócio da etapa (o Kanban some).
  const semEtapaDepois = (await db.from("deals").select("id", { count: "exact", head: true }).eq("org_id", orgId).is("stage_id", null)).count ?? 0;
  expect(semEtapaDepois, "nenhum negócio perde a etapa").toBe(semEtapaAntes);
  await expect(async () => {
    const { data } = await db
      .from("pipeline_stages").select("name").eq("pipeline_id", pipelineId!);
    expect((data ?? []).length).toBeGreaterThan(0);
  }).toPass({ timeout: 10_000 });
  expect(await passosFeitos()).toContain("pipeline");
});

/**
 * O funil que veio com os dados: a conversa não aplica nada e só conta. As
 * marcas são gravadas direto (nada é importado); as etapas da empresa servem
 * de "funil importado" e não podem mudar.
 */
for (const caso of [
  { marca: "funil:planilha", frase: /Mantive o funil que veio da sua planilha: .+/ },
  { marca: "funil:mantido", frase: "Mantive o funil como está, para não mexer nos negócios que vieram com os seus dados." },
]) {
  test(`funil de quem trouxe os dados (${caso.marca}) e seguiu sem guardar o modelo: nada é aplicado, a conversa conta e depois pergunta o sistema`, async ({ page }) => {
    test.setTimeout(90_000);
    const antes = await etapasDoFunil();

    await barrarIA(page);
    await seguirSemGuardarOModelo(page, ["dados", caso.marca]);
    await deixarAtendenteParaDepois(page);
    await expect(page.getByTestId("setup-conversa")).toContainText(caso.frase, { timeout: 30_000 });
    // A pergunta do sistema vale para quem trouxe os dados também.
    await responder(page, "setup-sistema", "não usamos");
    await despedidaAteOCanal(page);

    expect(await etapasDoFunil(), "o funil que veio com os dados fica como está").toEqual(antes);
    await expect(async () => {
      expect(await passosFeitos()).toEqual(expect.arrayContaining(["pipeline", caso.marca]));
    }).toPass({ timeout: 10_000 });
  });
}

test("o canal não pede a chave da Anthropic: a lista de canais abre direto, com ou sem a chave", async ({ page }) => {
  await abrirNoCanal(page);
  await expect(page.getByTestId("setup-canal-zernio")).toBeVisible();
  await expect(page.getByTestId("setup-chave")).toHaveCount(0);
  await expect(page.getByTestId("tela-canal")).not.toContainText("Ligue a IA da sua atendente");
  await expect(page.getByTestId("setup-barra-contador")).toHaveText("Passo 6 de 7");
});

test("canal pelo meu número: a chave fica mascarada e é testada no servidor antes de qualquer instância", async ({ page }) => {
  await abrirNoCanal(page);
  // A tela, não a conversa: o título e um cartão só, com as três formas de conectar numa lista de botões.
  await expect(page.getByTestId("tela-canal")).toContainText("Conecte o canal de atendimento");
  const painel = page.getByTestId("setup-canal-painel");
  for (const p of ["zernio", "meta_official", "evolution"]) await expect(painel.getByTestId(`setup-canal-${p}`)).toBeVisible();
  await expect(page.getByTestId("setup-conversa")).toHaveCount(0);

  await page.getByTestId("setup-canal-evolution").click();
  await expect(page.getByTestId("setup-canal-cartao")).toBeVisible();
  // O guia em vídeo abre sozinho depois da marca do provedor (atrasado): espera e fecha.
  await expect(page.getByTestId("guia-popup")).toBeVisible();
  await page.getByTestId("guia-fechar").click();
  await expect(page.getByTestId("guia-popup")).toHaveCount(0);
  const chave = page.getByTestId("evolution-api-key");
  await expect(chave).toHaveAttribute("type", "password");
  await expect(chave).toHaveAttribute("autocomplete", "off");
  // Sem teste aprovado, criar ou usar instância está travado.
  await expect(page.getByTestId("evolution-modo-create")).toBeDisabled();
  await expect(page.getByTestId("evolution-modo-existing")).toBeDisabled();

  // Chave recusada pelo servidor: a listagem (o teste) falha e nada destrava.
  // Interceptado para ser determinístico e não depender de um servidor Evolution.
  await page.route("**/functions/v1/evolution-list-instances", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "Unauthorized: API key inválida" }) }),
  );
  await page.getByPlaceholder("https://evolution.suaempresa.com").fill("https://evolution.e2e.exemplo");
  await chave.fill("chave-errada-e2e");
  await page.getByTestId("evolution-test").click();
  await expect(page.getByTestId("evolution-erro-servidor")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("evolution-modo-create")).toBeDisabled();
  // A chave digitada não aparece em lugar nenhum da tela.
  await expect(page.getByTestId("tela-canal")).not.toContainText("chave-errada-e2e");

  // Chave aceita: a tela confirma com a contagem e os modos destravam.
  await page.unroute("**/functions/v1/evolution-list-instances");
  await page.route("**/functions/v1/evolution-list-instances", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ instances: [{ instance_name: "loja-e2e", state: "close", profile_name: null, phone_number: null }] }) }),
  );
  await chave.fill("chave-certa-e2e");
  await expect(page.getByTestId("evolution-modo-create")).toBeDisabled();
  await page.getByTestId("evolution-test").click();
  await expect(page.getByTestId("evolution-servidor-ok")).toContainText("Chave aceita · 1 instância(s)", { timeout: 15_000 });
  await expect(page.getByTestId("evolution-modo-create")).toBeEnabled();
  await expect(page.getByTestId("evolution-modo-existing")).toBeEnabled();
  await expect(page.getByTestId("tela-canal")).not.toContainText("chave-certa-e2e");

  // Mexer na chave invalida o teste: tem que testar de novo.
  await chave.fill("chave-certa-e2e-2");
  await expect(page.getByTestId("evolution-modo-create")).toBeDisabled();
});

test("canal pela Zernio: a chave é testada no Zernio antes de ser guardada", async ({ page }) => {
  await abrirNoCanal(page);
  await page.getByTestId("setup-canal-zernio").click();
  await expect(page.getByTestId("setup-canal-cartao")).toBeVisible();
  // O guia em vídeo abre sozinho depois da marca do provedor (atrasado): espera e fecha.
  await expect(page.getByTestId("guia-popup")).toBeVisible();
  await page.getByTestId("guia-fechar").click();
  await expect(page.getByTestId("guia-popup")).toHaveCount(0);
  const chave = page.getByTestId("zernio-api-key");
  await expect(chave).toHaveAttribute("type", "password");
  await expect(chave).toHaveAttribute("autocomplete", "off");

  // Chave recusada: zernio-verify devolve a causa e nada é gravado (é a function quem grava).
  await page.route("**/functions/v1/zernio-verify", (route) =>
    route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "O Zernio recusou a API Key. Confira a chave no painel do Zernio (Dashboard › API Keys)." }) }),
  );
  await chave.fill("zk_errada_e2e");
  await page.getByTestId("zernio-profile-id").fill("perfil-e2e");
  await page.getByTestId("zernio-verify").click();
  await expect(page.getByTestId("zernio-erro")).toContainText("recusou a API Key", { timeout: 15_000 });
  await expect(page.getByTestId("zernio-verify")).toBeVisible();
  await expect(page.getByTestId("tela-canal")).not.toContainText("zk_errada_e2e");

  // Chave aceita: a tela passa aos canais.
  await page.unroute("**/functions/v1/zernio-verify");
  await page.route("**/functions/v1/zernio-verify", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, contas: 1, webhook: { url: "https://x/functions/v1/zernio-webhook", atualizado: false } }) }),
  );
  await page.route("**/functions/v1/zernio-list-accounts", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, accounts: [] }) }),
  );
  await chave.fill("zk_live_certa_e2e");
  const listou = page.waitForResponse("**/functions/v1/zernio-list-accounts");
  await page.getByTestId("zernio-verify").click();
  await expect(page.getByText("Selecione os canais que deseja ativar")).toBeVisible({ timeout: 15_000 });
  // Só a chave aceita não conecta canal: com a lista vazia já lida, não dá para seguir como conectado.
  await listou;
  await expect(page.getByTestId("zernio-falta-canal")).toBeVisible();
  await expect(page.getByTestId("zernio-continuar")).toBeDisabled();
});

test("canal para depois: a tela explica o impacto, e o preparo conclui o setup e abre a plataforma na tela inicial do modelo, com o menu do modelo", async ({ page }) => {
  // Um modelo conhecido: abre em Contatos, com três áreas no "Seu CRM" e o resto no "Mais".
  await definirModelo(modeloDeTeste(["contatos", "negocios", "tarefas"], "contatos"));
  await abrirNoCanal(page);
  await expect(page.getByTestId("tela-canal")).toContainText("Até conectar, a atendente não recebe nem responde mensagens.");

  const erros: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") erros.push(m.text()); });
  await page.getByTestId("setup-skip-channel").click();

  // O preparo conta o que está fazendo e conclui sozinho: não há botão de concluir.
  await expect(page.getByTestId("preparando")).toBeVisible({ timeout: 30_000 });

  // Ordem proposital: o banco primeiro. Se a conclusão gravou mas a URL não
  // mudou, o defeito é de navegação; se não gravou, é da mutation.
  await expect(async () => {
    const { data } = await db
      .from("organizations").select("setup_completed").eq("id", orgId).single();
    expect(data!.setup_completed, `erros no console: ${erros.join(" | ")}`).toBe(true);
  }).toPass({ timeout: 20_000 });
  await expect(async () => {
    const { data } = await db.from("setup_progress").select("completed_steps").eq("org_id", orgId).single();
    expect(data!.completed_steps).toEqual(expect.arrayContaining(["pulado:dados", "pulado:canal", "pulado:voz", "pulado:email", "pulado:kit", "concluido"]));
  }).toPass({ timeout: 10_000 });

  // Depois de dizer a frase final, a plataforma abre na tela que o modelo escolheu.
  await expect(page.getByTestId("preparando-frase")).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(new RegExp(`${CAMINHO.contatos}$`), { timeout: 30_000 });

  // O menu segue o modelo: "Seu CRM" com o Dashboard e as áreas dele, na ordem, e "Mais" com o resto.
  await expect(page.locator("#menu-grupo-seu-crm")).toHaveText("Seu CRM");
  await expect(page.locator("#menu-grupo-mais")).toHaveText("Mais");
  const doGrupo = (id: string) =>
    page.locator(`[aria-labelledby="menu-grupo-${id}"] [data-menu-item]`).evaluateAll((els) => els.map((el) => el.id));
  // O modelo gravado não tem o Dashboard: o menu o põe em primeiro, e ele não fica no "Mais".
  expect(await doGrupo("seu-crm")).toEqual(["menu-dashboard", "menu-contatos", "menu-negocios", "menu-tarefas"]);
  expect(await doGrupo("mais")).toEqual(expect.arrayContaining(["menu-whatsapp"]));
  expect(await doGrupo("mais")).not.toContain("menu-dashboard");
  // Configurações continua no rodapé.
  await expect(page.locator("#menu-configuracoes")).toHaveCount(1);
});

test("é a entrada da plataforma: com o setup pendente, abrir o app leva ao onboarding; “Continuar depois” libera o app nesta aba, no Dashboard com o aviso do onboarding", async ({ page }) => {
  await definirModelo(modeloDeTeste(["negocios", "contatos"], "negocios"));
  await db.from("organizations").update({ setup_completed: false }).eq("id", orgId);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/setup$/, { timeout: 20_000 });
  await expect(page.getByTestId("setup-page")).toBeVisible();

  // "Continuar depois" vai ao Dashboard, mesmo com um modelo que abre em Negócios: lá fica o aviso do onboarding.
  await page.getByTestId("setup-depois").click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 20_000 });
  await expect(page.getByTestId("aviso-onboarding")).toBeVisible({ timeout: 20_000 });
  // Na mesma aba o app segue livre; o onboarding volta a ser a entrada ao abrir /setup ou numa aba nova.
  await page.goto("/contacts");
  await expect(page).toHaveURL(/\/contacts/);
  await page.goto("/setup");
  await expect(page.getByTestId("setup-page")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/setup$/, { timeout: 20_000 });
  await definirModelo(null);
});
