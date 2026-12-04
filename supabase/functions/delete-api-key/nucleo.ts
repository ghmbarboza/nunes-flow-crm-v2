// Núcleo da delete-api-key, sem nada do Deno: quem remove, o que desliga e
// qual segredo do cofre é sobrescrito. O index.ts liga as portas ao Supabase;
// o teste (src/lib/deleteApiKey.test.ts) usa portas falsas.
//
// A chave vale para a org inteira (a leitura é por org, em get_org_api_key),
// então (achado OAUTH-2):
// - só administrador ativo remove;
// - todo registro da org para o serviço é desligado, não só o de quem chama;
// - cada segredo no cofre é sobrescrito uma vez (o `from("vault.secrets")
//   .delete()` antigo não apagava nada).
//
// Segredo compartilhado (edge-b 2): um membro consegue gravar uma linha sua
// apontando para o id do cofre de outra chave (a policy só confere o
// user_id). Por isso o segredo só é sobrescrito quando não aparece em mais
// nenhum lugar: nem em linha de outro serviço ou de outra org no
// api_keys_registry, nem em crm_connections.vault_secret_id. Compartilhado:
// só desliga e registra no log. Se não der para conferir, não sobrescreve.
//
// Repetir é seguro: a leitura pega também os registros já desligados.

import type { UsuarioAtivo } from "../_shared/usuario.ts";

export const MSG_SO_ADMIN_REMOVER = "Só administradores removem as chaves da empresa.";
export const MSG_FALHA_REMOVER = "Não deu para remover a chave. Tente de novo.";
export const MSG_FALHA_COFRE = "A chave foi desligada, mas não deu para apagá-la do cofre. Tente de novo.";

/** O que fica no lugar da chave: nenhum leitor confunde com uma chave de verdade. */
export const SEGREDO_APAGADO = JSON.stringify({ apagada: true });

/** Onde mais um id do cofre aparece. */
export interface UsoDoSegredo {
  /** Linhas do api_keys_registry com esse id (de qualquer org e serviço). */
  registros: { org_id: string; service_name: string }[];
  /** Quantas linhas de crm_connections usam esse id. */
  conexoesCrm: number;
}

export interface PortasApagar {
  /** Ids do cofre dos registros da org para o serviço, ativos ou não. Lança no erro. */
  segredosDoServico(orgId: string, servico: string): Promise<string[]>;
  /** Desliga todos os registros da org para o serviço. Lança no erro. */
  desligar(orgId: string, servico: string): Promise<void>;
  /** Onde o id aparece. Lança no erro. */
  usoDoSegredo(secretId: string): Promise<UsoDoSegredo>;
  /** Sobrescreve o segredo com SEGREDO_APAGADO. Lança no erro. */
  sobrescrever(secretId: string): Promise<void>;
  /** Log sem dado da chave. */
  registrar?(texto: string): void;
}

export interface RespostaApagar {
  status: number;
  corpo: Record<string, unknown>;
}

const erro = (status: number, mensagem: string): RespostaApagar => ({ status, corpo: { error: mensagem } });

/** true quando o id aparece fora dos registros desta org e serviço. */
export function segredoCompartilhado(uso: UsoDoSegredo, orgId: string, servico: string): boolean {
  if (uso.conexoesCrm > 0) return true;
  return uso.registros.some((r) => r.org_id !== orgId || r.service_name !== servico);
}

export async function apagarChave(
  usuario: UsuarioAtivo | null,
  entrada: { service_name?: unknown } | null,
  portas: PortasApagar,
): Promise<RespostaApagar> {
  if (!usuario?.userId || !usuario.orgId) return erro(401, "Não autorizado");
  const registrar = portas.registrar ?? (() => {});

  const servico = entrada?.service_name;
  if (typeof servico !== "string" || !servico || servico.length > 200) return erro(400, "service_name requerido");
  if (usuario.ehAdmin !== true) return erro(403, MSG_SO_ADMIN_REMOVER);
  const org = usuario.orgId;

  let ids: string[];
  try {
    ids = await portas.segredosDoServico(org, servico);
  } catch {
    registrar("delete-api-key: falha ao ler os registros");
    return erro(500, MSG_FALHA_REMOVER);
  }

  // Primeiro desliga: a chave para de valer na hora, mesmo que o cofre falhe depois.
  try {
    await portas.desligar(org, servico);
  } catch {
    registrar("delete-api-key: falha ao desligar os registros");
    return erro(500, MSG_FALHA_REMOVER);
  }

  let falhas = 0;
  for (const secretId of new Set(ids.filter((id) => typeof id === "string" && id))) {
    let uso: UsoDoSegredo;
    try {
      uso = await portas.usoDoSegredo(secretId);
    } catch {
      // Sem conferir, não destrói: pode ser a chave de outro serviço.
      falhas++;
      registrar("delete-api-key: falha ao conferir se o segredo é compartilhado; não sobrescrito");
      continue;
    }
    if (segredoCompartilhado(uso, org, servico)) {
      registrar(`delete-api-key: segredo compartilhado com outro registro (${servico}); só desligado`);
      continue;
    }
    try {
      await portas.sobrescrever(secretId);
    } catch {
      falhas++;
      registrar("delete-api-key: falha ao sobrescrever um segredo");
    }
  }
  if (falhas > 0) return erro(500, MSG_FALHA_COFRE);

  return { status: 200, corpo: { success: true } };
}
