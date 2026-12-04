// Núcleo da ensure-auth-trigger, sem nada do Deno: o index.ts liga as portas
// ao Supabase; o teste (src/lib/ensureAuthTrigger.test.ts) usa portas falsas.
//
// Qualquer visitante chama esta function (o TriggerHealthCheck do App.tsx roda
// antes do login). Por isso a resposta é só `{ ok, message }` com uma frase
// genérica (SEG-11 / ENT-11): nada de contagem de contas, do corpo do
// handle_new_user nem do erro do banco. O detalhe vai para o log.
//
// Se a infra do projeto falha, o trigger de cadastro ainda é conferido: sem
// ele, ninguém consegue criar conta na cópia.

export const MSG_PRONTO = "Tudo pronto.";
export const MSG_ATENCAO = "A configuração do projeto precisa de atenção. O detalhe está no log da função.";

export interface ResultadoRpc<T> {
  data: T | null;
  error: { message?: string; code?: string } | null;
}

export interface PortasDoTrigger {
  /** garantir_infra_do_projeto: crons, segredo interno, realtime e modelos. */
  garantirInfra(): Promise<ResultadoRpc<{ criado?: string[] }>>;
  /** ensure_auth_trigger: cria o trigger de cadastro se ele não existe. */
  garantirTrigger(): Promise<ResultadoRpc<{ ok?: boolean; created?: boolean }>>;
  /** O corpo de handle_new_user, para achar versão desatualizada. */
  corpoDoCadastro(): Promise<ResultadoRpc<string>>;
  log(nivel: "info" | "erro", mensagem: string): void;
}

export interface RespostaDoTrigger {
  ok: boolean;
  message: string;
}

const PREFIXO = "[ensure-auth-trigger]";
const resposta = (ok: boolean): RespostaDoTrigger => ({ ok, message: ok ? MSG_PRONTO : MSG_ATENCAO });

/** O cadastro atual: grava o papel, admin para o primeiro e membro para os outros, sem o legado. */
export function cadastroEmDia(def: string): boolean {
  return def.includes("public.user_roles")
    && def.includes("'admin'::app_role")
    && def.includes("'member'::app_role")
    // Versão legada usava o papel 'agent'.
    && !def.includes("'agent'::app_role");
}

export async function conferirProjeto(portas: PortasDoTrigger): Promise<RespostaDoTrigger> {
  try {
    // 0. Infra que o remix não copia. Falhar aqui não impede o passo 1.
    // Uma exceção (rede, por exemplo) vale como o erro devolvido: o passo 1 roda igual.
    let infra: ResultadoRpc<{ criado?: string[] }>;
    try {
      infra = await portas.garantirInfra();
    } catch (e) {
      infra = { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
    }
    if (infra.error) {
      portas.log("erro", `${PREFIXO} infra do projeto: ${infra.error.message ?? infra.error.code ?? "sem mensagem"}`);
    } else {
      const criado = infra.data?.criado ?? [];
      if (criado.length) portas.log("info", `${PREFIXO} infra recriada: ${criado.join(", ")}`);
    }

    // 1. O trigger de cadastro, criado se faltar.
    const trigger = await portas.garantirTrigger();
    if (trigger.error) {
      portas.log("erro", `${PREFIXO} ensure_auth_trigger: ${trigger.error.message ?? trigger.error.code ?? "sem mensagem"}`);
      return resposta(false);
    }
    if (trigger.data?.created) portas.log("info", `${PREFIXO} trigger on_auth_user_created recriado`);

    // 2. A versão do handle_new_user.
    const def = await portas.corpoDoCadastro();
    if (def.error) {
      portas.log("erro", `${PREFIXO} get_handle_new_user_def: ${def.error.message ?? def.error.code ?? "sem mensagem"}`);
      return resposta(false);
    }
    const emDia = cadastroEmDia(typeof def.data === "string" ? def.data : "");
    if (!emDia) portas.log("erro", `${PREFIXO} handle_new_user desatualizada: rode a migration mais recente`);

    return resposta(!infra.error && trigger.data?.ok === true && emDia);
  } catch (e) {
    portas.log("erro", `${PREFIXO} falhou: ${e instanceof Error ? e.message : String(e)}`);
    return resposta(false);
  }
}
