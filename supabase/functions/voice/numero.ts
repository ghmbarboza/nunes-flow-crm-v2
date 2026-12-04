// Gravação do número de voz (achado S15), sem Deno e sem import remoto: o
// index.ts passa as portas do banco, e o vitest testa as regras em
// src/lib/vozNumero.test.ts.
//
// O `e164` é único na tabela. O upsert antigo (onConflict e164) trocava o
// org_id da linha: quem importasse o número de outra empresa ficava com ele
// (e com as ligações que chegam nele). Aqui a linha existente nunca muda de
// dono: é da própria org → atualiza; é de outra → 409, sem gravar nada.

export const MSG_NUMERO_DE_OUTRA = "Este número já está em outra empresa.";
export const MSG_FALHA_GRAVAR = "Falha ao gravar o número.";

export interface LinhaNumero {
  id: string;
  org_id: string;
}

export interface PortasNumero {
  /** A linha com esse e164 (de qualquer org); null se não há. Lança no erro do banco. */
  buscar(e164: string): Promise<LinhaNumero | null>;
  /** Atualiza só a linha da própria org; devolve quantas linhas mudou. Lança no erro do banco. */
  atualizar(id: string, orgId: string, campos: Record<string, unknown>): Promise<number>;
  /** Insere e devolve o id; "conflito" quando outro pedido gravou o e164 antes. Lança nos outros erros. */
  inserir(linha: Record<string, unknown>): Promise<{ id: string } | "conflito">;
}

export type ResultadoNumero =
  | { ok: true; id: string }
  | { ok: false; status: 409 | 500; erro: string };

const deOutra = (): ResultadoNumero => ({ ok: false, status: 409, erro: MSG_NUMERO_DE_OUTRA });
const falha = (): ResultadoNumero => ({ ok: false, status: 500, erro: MSG_FALHA_GRAVAR });

/**
 * Antes de comprar ou importar: o número já é de outra empresa? Feito antes
 * do Twilio para não comprar um número que a org não vai poder usar.
 */
export async function numeroDeOutraOrg(e164: string, orgId: string, portas: PortasNumero): Promise<boolean> {
  const linha = await portas.buscar(e164);
  return !!linha && linha.org_id !== orgId;
}

/** Atualiza a linha da org ou insere uma nova; nunca muda o org_id de uma linha que existe. */
export async function gravarNumero(
  orgId: string,
  e164: string,
  campos: Record<string, unknown>,
  portas: PortasNumero,
): Promise<ResultadoNumero> {
  // org_id e e164 não entram nos campos do update, venha o que vier.
  const { org_id: _o, e164: _e, id: _i, ...resto } = campos;

  const atualizarDaOrg = async (id: string): Promise<ResultadoNumero> => {
    const n = await portas.atualizar(id, orgId, resto);
    // 0 linhas: a linha mudou de dono ou sumiu entre a leitura e o update.
    return n > 0 ? { ok: true, id } : falha();
  };

  try {
    const existente = await portas.buscar(e164);
    if (existente) {
      if (existente.org_id !== orgId) return deOutra();
      return await atualizarDaOrg(existente.id);
    }

    const novo = await portas.inserir({ ...resto, org_id: orgId, e164 });
    if (novo !== "conflito") return { ok: true, id: novo.id };

    // Corrida: outro pedido gravou o mesmo número entre a leitura e o insert.
    const agora = await portas.buscar(e164);
    if (!agora) return falha();
    if (agora.org_id !== orgId) return deOutra();
    return await atualizarDaOrg(agora.id);
  } catch {
    return falha();
  }
}
