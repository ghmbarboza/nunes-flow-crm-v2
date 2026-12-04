// Núcleo da function equipe (achado S11), sem Deno e sem import remoto: as
// regras de quem o admin pode aprovar, rejeitar, desativar, reativar, mudar de
// papel e de canais. O index.ts liga as portas ao banco e ao Auth; o teste
// (src/lib/equipe.test.ts) usa portas falsas.
//
// Antes a tela gravava direto em profiles e user_roles: desativar não tirava
// a sessão nem bloqueava o login. Agora:
// - só admin ativo chama (o index.ts confere com usuarioAtivo + exigirAdmin);
// - o alvo precisa ser da mesma empresa (senão 404, sem dizer se existe);
// - ninguém desativa nem rejeita a si mesmo, e o único admin não se rebaixa;
// - o perfil é gravado antes do Auth: se o bloqueio falhar, repetir é seguro.

import type { UsuarioAtivo } from "../_shared/usuario.ts";

export const ACOES = ["aprovar", "rejeitar", "desativar", "reativar", "trocar_papel", "canais"] as const;
export type AcaoEquipe = (typeof ACOES)[number];
export type Papel = "admin" | "member";

export const MAX_CANAIS = 20;
export const MAX_TAMANHO_CANAL = 40;
/** ~100 anos: o Auth não tem "para sempre". */
export const BAN_BLOQUEIO = "876000h";
export const BAN_LIBERA = "none";

export const MSG_ENTRADA = "Pedido inválido.";
export const MSG_ACAO = "Ação desconhecida.";
export const MSG_PAPEL = "Escolha o papel: administrador ou membro.";
export const MSG_CANAIS = `Escolha até ${MAX_CANAIS} canais, cada um com até ${MAX_TAMANHO_CANAL} caracteres.`;
export const MSG_OUTRA_ORG = "Não achei essa pessoa na sua empresa.";
export const MSG_SI_DESATIVAR = "Você não pode desativar a sua própria conta.";
export const MSG_SI_REJEITAR = "Você não pode rejeitar a sua própria conta.";
export const MSG_UNICO_ADMIN = "Você é o único administrador. Promova outra pessoa antes de mudar o seu papel.";
export const MSG_BANCO = "Não deu para atualizar a conta agora. Tente de novo em instantes.";
export const MSG_AUTH_BLOQUEAR = "A conta foi atualizada, mas não deu para bloquear o login. Tente de novo.";
export const MSG_AUTH_LIBERAR = "A conta foi atualizada, mas não deu para liberar o login. Tente de novo.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CamposPerfil {
  is_active?: boolean;
  is_approved?: boolean;
  assigned_channels?: string[];
}

export interface PortasEquipe {
  /** Empresa do alvo; null se não há perfil. Lança no erro do banco. */
  orgDoAlvo(userId: string): Promise<string | null>;
  /** Quantos admins ativos a empresa tem. Lança no erro do banco. */
  adminsAtivos(orgId: string): Promise<number>;
  /** Grava no perfil do alvo (filtrado pela empresa). false se nenhuma linha mudou. Lança no erro do banco. */
  atualizarPerfil(userId: string, orgId: string, campos: CamposPerfil): Promise<boolean>;
  /** Apaga os papéis do alvo e grava o novo. Lança no erro do banco. */
  trocarPapel(userId: string, papel: Papel): Promise<void>;
  /** ban_duration no Auth. "sumiu" quando o usuário não existe mais lá. Lança se o Auth falhou. */
  banir(userId: string, duracao: string): Promise<"ok" | "sumiu">;
}

export interface RespostaEquipe {
  status: number;
  corpo: Record<string, unknown>;
}

const erro = (status: number, mensagem: string): RespostaEquipe => ({ status, corpo: { error: mensagem } });
const OK: RespostaEquipe = { status: 200, corpo: { ok: true } };

interface Pedido {
  acao: AcaoEquipe;
  userId: string;
  papel?: Papel;
  canais?: string[];
}

/** Confere o corpo do pedido; devolve o pedido ou a resposta de erro (400). */
export function lerPedido(entrada: unknown): Pedido | RespostaEquipe {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) return erro(400, MSG_ENTRADA);
  const e = entrada as Record<string, unknown>;
  if (typeof e.acao !== "string" || !(ACOES as readonly string[]).includes(e.acao)) return erro(400, MSG_ACAO);
  const acao = e.acao as AcaoEquipe;
  if (typeof e.user_id !== "string" || !UUID.test(e.user_id)) return erro(400, MSG_ENTRADA);
  const userId = e.user_id.toLowerCase();

  if (acao === "trocar_papel") {
    if (e.papel !== "admin" && e.papel !== "member") return erro(400, MSG_PAPEL);
    return { acao, userId, papel: e.papel };
  }
  if (acao === "canais") {
    const c = e.canais;
    if (!Array.isArray(c) || c.length > MAX_CANAIS) return erro(400, MSG_CANAIS);
    if (!c.every((x) => typeof x === "string" && x.length > 0 && x.length <= MAX_TAMANHO_CANAL)) {
      return erro(400, MSG_CANAIS);
    }
    // Repetido não muda nada: grava uma vez só.
    return { acao, userId, canais: [...new Set(c as string[])] };
  }
  return { acao, userId };
}

/** Bloqueia ou libera o login; usuário que sumiu do Auth conta como feito. */
async function mexerNoLogin(portas: PortasEquipe, userId: string, bloquear: boolean): Promise<RespostaEquipe> {
  try {
    await portas.banir(userId, bloquear ? BAN_BLOQUEIO : BAN_LIBERA);
    return OK;
  } catch {
    return erro(500, bloquear ? MSG_AUTH_BLOQUEAR : MSG_AUTH_LIBERAR);
  }
}

/** Executa a ação do admin `ator` (já conferido como admin ativo) sobre o alvo. */
export async function executarEquipe(
  ator: UsuarioAtivo,
  entrada: unknown,
  portas: PortasEquipe,
): Promise<RespostaEquipe> {
  if (!ator.ehAdmin) return erro(403, "Só administradores podem fazer isso.");
  const lido = lerPedido(entrada);
  if ("status" in lido) return lido;
  const { acao, userId } = lido;
  const ehEle = userId === ator.userId.toLowerCase();

  if (ehEle && acao === "desativar") return erro(403, MSG_SI_DESATIVAR);
  if (ehEle && acao === "rejeitar") return erro(403, MSG_SI_REJEITAR);

  try {
    const orgAlvo = await portas.orgDoAlvo(userId);
    if (!orgAlvo || orgAlvo !== ator.orgId) return erro(404, MSG_OUTRA_ORG);

    const gravar = async (campos: CamposPerfil): Promise<RespostaEquipe | null> =>
      (await portas.atualizarPerfil(userId, ator.orgId, campos)) ? null : erro(404, MSG_OUTRA_ORG);

    switch (acao) {
      case "aprovar":
        return (await gravar({ is_approved: true })) ?? OK;
      case "canais":
        return (await gravar({ assigned_channels: lido.canais ?? [] })) ?? OK;
      case "trocar_papel": {
        if (ehEle && lido.papel === "member" && (await portas.adminsAtivos(ator.orgId)) <= 1) {
          return erro(403, MSG_UNICO_ADMIN);
        }
        await portas.trocarPapel(userId, lido.papel as Papel);
        return OK;
      }
      case "rejeitar":
      case "desativar": {
        const campos: CamposPerfil = acao === "rejeitar" ? { is_active: false, is_approved: false } : { is_active: false };
        const falha = await gravar(campos);
        if (falha) return falha;
        return await mexerNoLogin(portas, userId, true);
      }
      case "reativar": {
        const falha = await gravar({ is_active: true });
        if (falha) return falha;
        return await mexerNoLogin(portas, userId, false);
      }
    }
  } catch {
    return erro(500, MSG_BANCO);
  }
  return erro(400, MSG_ACAO);
}
