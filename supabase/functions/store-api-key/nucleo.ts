// Núcleo da store-api-key, sem nada do Deno: as regras de quem guarda qual
// chave e a ordem das gravações. O index.ts liga as portas ao Supabase; o
// teste (src/lib/storeApiKey.test.ts) usa portas falsas.
//
// Toda chave guardada aqui vale para a empresa inteira (a leitura é por org,
// em get_org_api_key): IA, e-mail (Resend), agenda (Nylas, Google), CRM,
// telefonia, voz e os segredos das receitas. Por isso (achado OAUTH-2):
// - só administrador ativo guarda, em qualquer serviço;
// - depois de gravar, os registros de outros usuários da org para o mesmo
//   serviço deixam de valer (um só registro ativo por org e serviço).
// Quem chama já passou pelo usuarioAtivo (_shared/usuario.ts): ativo,
// aprovado e com org.
//
// Chave de conexão (serviço "conexao_<8 hex do id da conexão>", a chave do
// sistema da empresa guardada pela conversa "Conectar meu sistema"):
// - vale para todo nome que, em minúsculas, começa com conexao_ (CONEXAO_…
//   também), e o nome é gravado sempre em minúsculas;
// - o nome precisa ser exatamente conexao_ seguido de 8 caracteres de 0 a 9 e a a f;
// - precisa existir, na org de quem guarda, a conexão (ferramentas_da_empresa)
//   com esse segredo ou cujo id começa com esses 8 caracteres;
// - antes de gravar, o conferida_em dessa conexão volta a nulo: a conferência
//   era da chave anterior, e a `conexao ativar` só liga depois de conferir a nova.
//   Sem conseguir zerar, nada é gravado.
//
// Chave da Anthropic (serviço "anthropic", a IA das respostas): conferida no
// provedor antes de ir ao cofre (_shared/chaveAnthropic.ts). A chave que a
// Anthropic recusa, ou que não deu para conferir, não é guardada: ela entraria
// na frente da fila de IA e toda resposta pagaria uma tentativa perdida, sem
// ninguém perceber. A que funciona com ressalva (conta sem crédito, sem acesso
// ao modelo, no limite) é guardada, e a resposta leva o aviso. O nome vale sem
// diferença de maiúsculas nem espaço nas pontas e é gravado sempre "anthropic":
// é só esse nome que a fila de IA lê, e "Anthropic", digitado no cadastro
// livre de chaves, ficaria guardado sem conferência e sem uso.

import { MSG_ANTHROPIC_INDISPONIVEL, SERVICO_DA_ANTHROPIC, type ConferenciaDaChave } from "../_shared/chaveAnthropic.ts";
import type { UsuarioAtivo } from "../_shared/usuario.ts";

export const MSG_SO_ADMIN_CHAVES = "Só administradores guardam as chaves da empresa.";

export const PREFIXO_CONEXAO = "conexao_";
export const FORMATO_CONEXAO = /^conexao_[0-9a-f]{8}$/;

/** Sem diferença de maiúsculas: "CONEXAO_1a2b3c4d" também é chave de conexão. */
export function ehServicoDeConexao(servico: string): boolean {
  return servico.toLowerCase().startsWith(PREFIXO_CONEXAO);
}

/**
 * Faixa de ids (uuid) que começam com os 8 caracteres do serviço. O uuid é
 * comparado byte a byte no banco, então "id entre de e ate" é o mesmo que "o
 * id começa com esses 8 caracteres". Nulo quando o nome não é de conexão.
 */
export function faixaDoId(servico: string): { de: string; ate: string } | null {
  if (!FORMATO_CONEXAO.test(servico)) return null;
  const hex = servico.slice(PREFIXO_CONEXAO.length);
  return { de: `${hex}-0000-0000-0000-000000000000`, ate: `${hex}-ffff-ffff-ffff-ffffffffffff` };
}

export interface EntradaGuardar {
  service_name?: unknown;
  api_key?: unknown;
  label?: unknown;
}

export interface RegistroDaChave {
  user_id: string;
  org_id: string;
  service_name: string;
  vault_secret_id: string;
  label: string | null;
}

export interface PortasGuardar {
  /** Existe conexão da org com esse segredo, ou cujo id começa com os 8 caracteres? Lança se não deu para ler. */
  conexaoDaOrg(orgId: string, servico: string): Promise<boolean>;
  /** Confere a chave da Anthropic no provedor, com um pedido mínimo ao modelo das respostas. */
  conferirChaveDeIA(valor: string): Promise<ConferenciaDaChave>;
  gravarNoCofre(p: { nome: string; valor: string; descricao: string }): Promise<{ id: string | null; erro?: string | null }>;
  /** Upsert por (user_id, service_name), ativo. true quando gravou. */
  registrar(r: RegistroDaChave): Promise<boolean>;
  /** Desativa os registros da org e do serviço que não são deste usuário. true quando gravou. */
  desativarOutros(p: { org_id: string; service_name: string; user_id: string }): Promise<boolean>;
  /** conferida_em = null na conexão da org desse serviço (como em `conexaoDaOrg`). true quando gravou ao menos uma linha. */
  zerarConferencia(orgId: string, servico: string): Promise<boolean>;
}

export interface RespostaGuardar {
  status: number;
  corpo: Record<string, unknown>;
}

const erro = (status: number, mensagem: string, extra: Record<string, unknown> = {}): RespostaGuardar =>
  ({ status, corpo: { error: mensagem, ...extra } });

export async function guardarChave(
  usuario: UsuarioAtivo | null,
  entrada: EntradaGuardar | null,
  portas: PortasGuardar,
): Promise<RespostaGuardar> {
  if (!usuario?.userId || !usuario.orgId) return erro(401, "Não autorizado");

  const nomeRecebido = entrada?.service_name;
  const valor = entrada?.api_key;
  const rotulo = typeof entrada?.label === "string" ? entrada.label : null;
  if (typeof nomeRecebido !== "string" || !nomeRecebido || typeof valor !== "string" || !valor) {
    return erro(400, "Parâmetros inválidos");
  }

  // Qualquer chave daqui vale para a empresa toda: membro comum não guarda
  // nenhuma (nem com outro nome, nem em maiúsculas).
  if (usuario.ehAdmin !== true) return erro(403, MSG_SO_ADMIN_CHAVES);

  const deConexao = ehServicoDeConexao(nomeRecebido);
  const daAnthropic = nomeRecebido.trim().toLowerCase() === SERVICO_DA_ANTHROPIC;
  // Chave de conexão: o nome vai sempre em minúsculas (a leitura pode não
  // diferenciar maiúsculas). A da Anthropic vai com o nome que a fila de IA
  // lê. Os outros serviços ficam com o nome recebido.
  const servico = deConexao ? nomeRecebido.toLowerCase() : daAnthropic ? SERVICO_DA_ANTHROPIC : nomeRecebido;
  const org = usuario.orgId;

  if (deConexao) {
    if (!FORMATO_CONEXAO.test(servico)) return erro(400, "Nome de serviço de conexão inválido.");
    let existe: boolean;
    try {
      existe = await portas.conexaoDaOrg(org, servico);
    } catch {
      return erro(500, "Não deu para conferir a conexão. Tente de novo.");
    }
    if (!existe) return erro(404, "Não achei esta conexão na sua organização.");
  }

  // Chave da Anthropic: conferida antes do cofre, depois de saber que quem
  // pede é admin (ninguém mais usa o servidor para testar chave). A chave
  // guardada é a conferida, sem os espaços que vêm junto ao colar.
  let guardado = valor;
  let conferencia: ConferenciaDaChave | null = null;
  if (daAnthropic) {
    guardado = valor.trim();
    if (!guardado) return erro(400, "Parâmetros inválidos");
    try {
      conferencia = await portas.conferirChaveDeIA(guardado);
    } catch {
      return erro(503, MSG_ANTHROPIC_INDISPONIVEL, { motivo: "anthropic_indisponivel" });
    }
    if (!conferencia.guardar) {
      const recusada = conferencia.situacao === "recusada";
      return erro(recusada ? 422 : 503, conferencia.texto, { motivo: recusada ? "chave_recusada" : "anthropic_indisponivel" });
    }
  }

  // Chave nova de conexão: a conferência anterior não vale para ela. Zera
  // ANTES de gravar: se zerar falha, nada mudou (a chave velha e a conferência
  // dela continuam juntas); se gravar falha depois, a conexão só fica pedindo
  // conferir de novo. Zerar depois deixaria, numa falha do meio, a chave nova
  // ativa com a conferência da velha, e o `ativar` ligaria sem testar.
  if (deConexao && !(await portas.zerarConferencia(org, servico))) {
    return erro(500, "Não deu para marcar que a chave nova precisa ser conferida. Nada mudou; tente de novo.");
  }

  // `public.create_secret` é idempotente: se já existe um segredo com esse
  // nome, ele atualiza o valor e devolve o MESMO id. Um único caminho cobre
  // cadastro e troca de chave.
  const cofre = await portas.gravarNoCofre({ nome: `${servico}_${usuario.userId}`, valor: guardado, descricao: rotulo ?? servico });
  if (!cofre.id) return erro(500, "Falha ao salvar no Vault", { details: cofre.erro ?? null });

  const registrou = await portas.registrar({
    user_id: usuario.userId,
    org_id: org,
    service_name: servico,
    vault_secret_id: cofre.id,
    label: rotulo,
  });
  // Sem o registro a leitura não acha a chave nova: o erro aparece, e a
  // anterior continua valendo (não desliga nada).
  if (!registrou) return erro(500, "Falha ao registrar a chave. Tente de novo.");

  // Um só registro ativo por org e serviço: o de outra pessoa deixa de valer
  // (a leitura é por org). Só depois de o novo estar ativo.
  const desativou = await portas.desativarOutros({ org_id: org, service_name: servico, user_id: usuario.userId });
  if (!desativou) return erro(500, "A chave foi guardada, mas não deu para desligar a anterior. Tente de novo.");

  if (!conferencia) return { status: 200, corpo: { success: true } };
  // Chave conferida: a tela sabe em que pé ela ficou e, se houver ressalva, o que dizer.
  return {
    status: 200,
    corpo: { success: true, conferencia: conferencia.situacao, ...(conferencia.texto ? { aviso: conferencia.texto } : {}) },
  };
}
