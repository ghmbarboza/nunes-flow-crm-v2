// Leituras da IA de atendimento para o assistente do CRM: como ela está
// configurada (config_ia), as respostas do onboarding (perfil_empresa), o que
// ela não soube responder (pendencias_conhecimento) e os fatos da base.
// O banco chega pelo ctx.db, com o JWT de quem pergunta (o RLS vale). A
// leitura é fina; a formatação é pura, para o vitest testar sem banco.

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

export interface CtxLeitura {
  db: SupabaseClient;
  orgId: string;
}

type Json = Record<string, unknown>;

export const LINK_DA_IA = "/settings/ia";
export const LINK_POR_ORIGEM = "/settings/ia?aba=origens";
export const LINK_DO_CONHECIMENTO = "/settings/ia?aba=knowledge";
/** Configurações › Empresa: o que a IA sabe da empresa (as respostas do onboarding). */
export const LINK_DA_EMPRESA = "/settings/empresa";
/** O prompt que vai ao chat: o bastante para responder sobre ele sem ocupar a conversa. */
export const MAX_PROMPT_NO_CHAT = 3_000;
export const AVISO_DO_PROMPT = "o prompt completo está em /settings/ia";
export const MAX_PERGUNTA = 300;
export const MAX_FATO = 200;
export const PENDENCIAS_PADRAO = 20;
export const PENDENCIAS_MAX = 50;
export const FATOS_PADRAO = 80;
/** Texto livre da configuração (objetivo, instrução de origem, onboarding). */
const MAX_TEXTO = 1_500;
const MAX_PALAVRAS_CHAVE = 20;

const DIAS: [string, string][] = [
  ["mon", "Segunda"], ["tue", "Terça"], ["wed", "Quarta"], ["thu", "Quinta"], ["fri", "Sexta"], ["sat", "Sábado"], ["sun", "Domingo"],
];

const texto = (v: unknown, max = MAX_TEXTO): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};
const objeto = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const textos = (v: unknown, max = MAX_PALAVRAS_CHAVE): string[] =>
  (Array.isArray(v) ? v : []).map((x) => texto(x, 100)).filter((x): x is string => !!x).slice(0, max);

// --- config_ia -------------------------------------------------------------------------------

/** O que a leitura de config_ia traz do banco, sem formatar. */
export interface BrutoConfigIA {
  config: Json | null;
  perfis: Json[];
  agendaLigadaParaIA: boolean | null;
  linkDeAgendamento: string | null;
}

export interface OpcoesConfigIA {
  /** true: o prompt inteiro. false (chat): até MAX_PROMPT_NO_CHAT, com o aviso. */
  promptCompleto: boolean;
  /** Para o otimizador: sem o texto do prompt (ele vai à parte, em promptAtual). */
  semPrompt?: boolean;
}

/**
 * Horário de atendimento em palavras, lido como a IA lê (_shared/horario.ts):
 * - o formato por dia ({"mon": {enabled, start, end}}) vence o antigo
 *   ({"days": [1..5], start, end}) quando os dois estão gravados juntos;
 * - no formato por dia, dia ausente é "sem horário definido" (a IA responde
 *   o dia todo), não fechado; enabled false é fechado;
 * - no formato antigo, o dia fora de `days` é fechado e fica de fora.
 */
export function resumoDoHorario(workingHours: unknown): string[] | "sempre" {
  const wh = objeto(workingHours);
  if (!Object.keys(wh).length) return "sempre";
  const temPorDia = DIAS.some(([k]) => wh[k] && typeof wh[k] === "object");
  if (!temPorDia && Array.isArray(wh.days)) {
    const dias = (wh.days as unknown[]).map((d) => DIAS[Number(d) - 1]?.[1]).filter(Boolean);
    return dias.map((d) => `${d} ${wh.start ?? "00:00"} às ${wh.end ?? "23:59"}`);
  }
  return DIAS.map(([k, rotulo]) => {
    if (!wh[k] || typeof wh[k] !== "object") return `${rotulo} sem horário definido`;
    const dia = objeto(wh[k]);
    if (dia.enabled === false) return `${rotulo} fechado`;
    return `${rotulo} ${dia.start ?? "00:00"} às ${dia.end ?? "23:59"}`;
  });
}

export function formatarConfigIA(b: BrutoConfigIA, opcoes: OpcoesConfigIA) {
  if (!b.config) {
    return { link: LINK_DA_IA, configurada: false, observacao: "A IA de atendimento ainda não foi configurada nesta conta." };
  }
  const c = b.config;
  const prompt = typeof c.system_prompt === "string" ? c.system_prompt : "";
  const cortado = !opcoes.promptCompleto && prompt.length > MAX_PROMPT_NO_CHAT;
  const regras = objeto(c.human_trigger_rules);
  const compra = regras.purchase_intent ? objeto(regras.purchase_intent) : null;
  const funil = objeto(c.funnel_actions);
  return {
    link: LINK_DA_IA,
    configurada: true,
    ligada: c.is_active === true,
    personalidade: { nome: texto(c.agent_name, 200), tom: texto(c.agent_tone, 200), objetivo: texto(c.agent_objective) },
    prompt: {
      versao: Number(c.prompt_version) || 0,
      tamanho: prompt.length,
      ...(opcoes.semPrompt ? {} : { texto: cortado ? prompt.slice(0, MAX_PROMPT_NO_CHAT) : prompt }),
      ...(cortado && !opcoes.semPrompt ? { aviso: AVISO_DO_PROMPT } : {}),
    },
    comportamento: {
      passar_para_humano: {
        palavras_chave: textos(regras.keywords),
        sentimento_negativo: regras.negative_sentiment === true,
        intencao_de_compra: compra
          ? { palavras_chave: textos(compra.keywords), avisa_a_equipe: compra.notify === true, passa_para_humano: compra.take_over === true, move_de_etapa: !!compra.move_to_stage_id }
          : null,
      },
      max_turnos_antes_do_humano: Number(c.max_ai_turns_before_human) || null,
      horario: resumoDoHorario(c.working_hours),
      voz: { ligada: c.voice_enabled === true, modo: texto(c.voice_response_mode, 50) },
      mensagem_quando_falha: texto(c.fallback_message, 500),
    },
    perfis_por_origem: {
      link: LINK_POR_ORIGEM,
      perfis: b.perfis.map((p) => ({
        origem: texto(p.source, 100),
        nome: texto(p.label, 100),
        instrucao: texto(p.instruction),
        modo_no_funil: texto(p.funnel_mode, 50),
        ativo: p.is_active !== false,
      })),
    },
    no_funil: { pode_mover: funil.enabled !== false, modo: funil.mode === "suggest" ? "só sugere" : "move sozinha" },
    agenda: { ligada_para_a_ia: b.agendaLigadaParaIA === true, link_de_agendamento: b.linkDeAgendamento },
  };
}

export async function configIA(ctx: CtxLeitura, opcoes: OpcoesConfigIA) {
  const [cfg, perfis, agenda, calcom] = await Promise.all([
    ctx.db.from("ai_messaging_config")
      .select("agent_name, agent_tone, agent_objective, system_prompt, prompt_version, is_active, human_trigger_rules, max_ai_turns_before_human, working_hours, voice_enabled, voice_response_mode, fallback_message, funnel_actions")
      .eq("org_id", ctx.orgId).maybeSingle(),
    ctx.db.from("ai_source_profiles").select("source, label, instruction, funnel_mode, is_active").eq("org_id", ctx.orgId).order("source"),
    ctx.db.from("scheduling_policies").select("ai_enabled").eq("org_id", ctx.orgId).maybeSingle(),
    ctx.db.from("integration_configs").select("config").eq("org_id", ctx.orgId).eq("provider", "calcom").eq("is_active", true).maybeSingle(),
  ]);
  // Sem a configuração não há o que mostrar; o resto é complemento e pode faltar.
  if (cfg.error) throw new Error(`ai_messaging_config: ${cfg.error.message}`);
  return formatarConfigIA({
    config: (cfg.data as Json | null) ?? null,
    perfis: (perfis.data as Json[] | null) ?? [],
    agendaLigadaParaIA: (agenda.data as { ai_enabled?: boolean } | null)?.ai_enabled ?? null,
    linkDeAgendamento: texto(objeto((calcom.data as { config?: unknown } | null)?.config).scheduling_link, 300),
  }, opcoes);
}

// --- perfil_empresa --------------------------------------------------------------------------

export function formatarPerfilEmpresa(org: Json | null) {
  if (!org) return { link: LINK_DA_EMPRESA, erro: "Empresa não encontrada." };
  const crm = org.crm_model ? objeto(org.crm_model) : null;
  const campos = {
    setor: texto(org.business_sector, 200),
    modelo_de_negocio: texto(org.business_model, 100),
    descricao: texto(org.business_description),
    publico_alvo: texto(org.target_audience),
    problema_que_resolve: texto(org.main_problem_solved),
    tom_da_marca: texto(org.brand_tone, 300),
    o_que_a_ia_nao_pode: texto(org.ai_prohibitions),
    exemplo_de_boa_resposta: texto(org.good_response_example),
  };
  return {
    link: LINK_DA_EMPRESA,
    nome: texto(org.name, 200),
    ...campos,
    modelo_do_crm: crm
      ? { objetivos: textos(crm.objetivos, 10), principal: texto(crm.principal, 50), o_que_escreveu: texto(crm.texto_livre, 500) }
      : null,
    // Sem nenhuma resposta, o onboarding não foi feito (ou foi pulado).
    onboarding_respondido: Object.entries(campos).some(([k, v]) => k !== "modelo_de_negocio" && v !== null),
  };
}

export async function perfilEmpresa(ctx: CtxLeitura) {
  const { data, error } = await ctx.db.from("organizations")
    .select("name, business_sector, business_model, business_description, target_audience, main_problem_solved, brand_tone, ai_prohibitions, good_response_example, crm_model")
    .eq("id", ctx.orgId).maybeSingle();
  if (error) throw new Error(`organizations: ${error.message}`);
  return formatarPerfilEmpresa((data as Json | null) ?? null);
}

// --- pendencias_conhecimento -----------------------------------------------------------------

const limiteEntre = (v: unknown, padrao: number, max: number) => Math.min(max, Math.max(1, Math.floor(Number(v)) || padrao));

/** Mais recentes primeiro, pergunta cortada em MAX_PERGUNTA. */
export function formatarPendencias(linhas: Json[], limite = PENDENCIAS_PADRAO) {
  const quando = (l: Json) => Date.parse(String(l.created_at ?? "")) || 0;
  const pendencias = [...linhas]
    .sort((a, b) => quando(b) - quando(a))
    .slice(0, limiteEntre(limite, PENDENCIAS_PADRAO, PENDENCIAS_MAX))
    .map((l) => ({ pergunta: texto(l.question, MAX_PERGUNTA) ?? "", tipo: texto(l.kind, 50), quando: l.created_at ?? null }))
    .filter((p) => p.pergunta);
  return { link: LINK_DO_CONHECIMENTO, total: pendencias.length, pendencias };
}

export async function pendenciasConhecimento(ctx: CtxLeitura, limite = PENDENCIAS_PADRAO) {
  const { data, error } = await ctx.db.from("unanswered_questions")
    .select("question, kind, created_at")
    .eq("org_id", ctx.orgId).eq("status", "open")
    .order("created_at", { ascending: false })
    .limit(limiteEntre(limite, PENDENCIAS_PADRAO, PENDENCIAS_MAX));
  if (error) throw new Error(`unanswered_questions: ${error.message}`);
  return formatarPendencias((data as Json[] | null) ?? [], limite);
}

// --- fatos da base ---------------------------------------------------------------------------

/** Os fatos que não foram arquivados, com o texto cortado em MAX_FATO (a leitura já tira os inativos e vencidos). */
export function formatarFatos(linhas: Json[], limite = FATOS_PADRAO) {
  const fatos = linhas
    .filter((l) => l.status !== "archived")
    .slice(0, Math.max(1, Math.floor(Number(limite)) || FATOS_PADRAO))
    .map((l) => ({ titulo: texto(l.title, 200), fato: texto(l.fact, MAX_FATO), categoria: texto(l.category, 50), status: texto(l.status, 30) }));
  return { link: LINK_DO_CONHECIMENTO, total: fatos.length, fatos };
}

export async function fatosDaBase(ctx: CtxLeitura, limite = FATOS_PADRAO) {
  const agora = new Date().toISOString();
  // Só o que a IA de atendimento usa hoje (como conhecimento.ts): ativo e não vencido.
  const { data, error } = await ctx.db.from("knowledge_facts")
    .select("title, fact, category, status")
    .eq("org_id", ctx.orgId).neq("status", "archived")
    .eq("is_active", true)
    .or(`expires_at.is.null,expires_at.gt.${agora}`)
    .order("updated_at", { ascending: false })
    .limit(Math.max(1, Math.floor(Number(limite)) || FATOS_PADRAO));
  if (error) throw new Error(`knowledge_facts: ${error.message}`);
  return formatarFatos((data as Json[] | null) ?? [], limite);
}
