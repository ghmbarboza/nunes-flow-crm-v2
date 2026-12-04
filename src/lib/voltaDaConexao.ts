/**
 * A ida e a volta entre os Primeiros passos e a conversa "Conectar meu sistema"
 * (o cartão "Outros" de Outro CRM, em /setup).
 *
 * Fica no sessionStorage, por aba: sobrevive à ida à tela do sistema (o login
 * do Bling sai da página e volta) e não vale em outra aba. Cada marca guarda a
 * empresa e a hora: só vale para a mesma empresa e por 30 minutos. Assim, uma
 * marca que ninguém leu (a pessoa saiu da conversa pelo botão Voltar do
 * navegador, ou trocou de conta na mesma aba) não fecha a etapa "Seus dados"
 * de outra empresa nem leva de volta ao /setup quem abriu a conversa por
 * Configurações.
 *
 * Sem storage, a conversa sai para o painel, como sempre saiu, e o guard do
 * setup traz a pessoa de volta aos Primeiros passos.
 */
const CHAVE_IDA = "via:conectar-pelos-primeiros-passos";
const CHAVE_VOLTA = "via:dados-do-sistema";
/** A ida pelo login do sistema (Bling) e a volta cabem com folga. */
const VALIDADE_MS = 30 * 60 * 1000;

type Empresa = string | null | undefined;

interface Marca { org: string; em: number; conexao?: boolean }

/** A marca, se ela vale: é desta empresa e não venceu. */
function ler(chave: string, orgId: Empresa): Marca | null {
  if (!orgId) return null;
  try {
    const marca = JSON.parse(window.sessionStorage.getItem(chave) ?? "null") as Partial<Marca> | null;
    if (!marca || marca.org !== orgId || typeof marca.em !== "number") return null;
    const idade = Date.now() - marca.em;
    return idade >= 0 && idade < VALIDADE_MS ? (marca as Marca) : null;
  } catch {
    return null;
  }
}
function gravar(chave: string, orgId: Empresa, conexao?: boolean): void {
  if (!orgId) return;
  try {
    window.sessionStorage.setItem(chave, JSON.stringify({ org: orgId, em: Date.now(), ...(conexao === undefined ? {} : { conexao }) }));
  } catch { /* sem storage, sem memória */ }
}
function apagar(chave: string): void {
  try { window.sessionStorage.removeItem(chave); } catch { /* idem */ }
}

/** O cartão "Outros" dos Primeiros passos abriu a conversa: ao sair, ela volta para /setup. */
export function abrirConexaoPelosPrimeirosPassos(orgId: Empresa): void {
  apagar(CHAVE_VOLTA);
  gravar(CHAVE_IDA, orgId);
}

/** A conversa foi aberta pelos Primeiros passos desta empresa, nesta aba (e ainda não voltou). */
export function conexaoVeioDosPrimeirosPassos(orgId: Empresa): boolean {
  return ler(CHAVE_IDA, orgId) !== null;
}

/**
 * A conversa saiu (pelo fim ou por "Continuar depois"). `comConexao`: existe uma
 * conexão começada (a linha do sistema já foi criada). Com ela, a etapa "Seus
 * dados" fecha e o onboarding segue; sem ela, a pessoa volta a escolher.
 */
export function voltarAosPrimeirosPassos(orgId: Empresa, comConexao: boolean): void {
  apagar(CHAVE_IDA);
  gravar(CHAVE_VOLTA, orgId, comConexao);
}

/**
 * A pessoa acabou de voltar da conversa, com ou sem conexão. Só olha. A etapa
 * "Seus dados" usa para não tocar a chegada do cadastro: o símbolo da conversa
 * ainda está sumindo quando ela monta, e não vem pousar no cartão.
 */
export function voltouDaConversa(orgId: Empresa): boolean {
  return ler(CHAVE_VOLTA, orgId) !== null;
}

/** A volta com conexão começada está à espera. Só olha: quem lê e apaga é `consumirVoltaDoSistema`. */
export function temVoltaDoSistema(orgId: Empresa): boolean {
  return ler(CHAVE_VOLTA, orgId)?.conexao === true;
}

/**
 * A etapa "Seus dados" abriu: true quando a pessoa acabou de voltar da conversa
 * com uma conexão começada. Vale uma vez só: lê e apaga as duas marcas (quem
 * está de volta em "Seus dados" não está mais na conversa).
 */
export function consumirVoltaDoSistema(orgId: Empresa): boolean {
  const voltou = ler(CHAVE_VOLTA, orgId)?.conexao === true;
  apagar(CHAVE_VOLTA);
  apagar(CHAVE_IDA);
  return voltou;
}

/** A conversa foi aberta por outro caminho (Configurações): uma ida antiga não vale mais. */
export function esquecerPrimeirosPassos(): void {
  apagar(CHAVE_IDA);
  apagar(CHAVE_VOLTA);
}
