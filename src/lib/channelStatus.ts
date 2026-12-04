import type { ContaDeCanal } from "@/hooks/useChannelAccounts";

/**
 * Fonte ÚNICA de verdade do status de conexão de canal.
 *
 * Existia lógica duplicada (card de Integrações, checklist do onboarding) e as
 * duas mentiam: uma instância Evolution em "connecting" (QR nunca pareado)
 * aparecia como "Conectado". Desde 19/10/2026 a entrada é a lista de contas de
 * canal (RPC contas_de_canal), que já traz o estado real de cada número:
 * Evolution pareada, Meta com webhook verificado, Zernio conectado. Só é
 * "conectado" quem realmente conversa; conta desligada não conta.
 *
 * Desde 26/11/2026 o status diz também O QUE FALTA (`pendencia`), em cada jeito
 * de conectar: o webhook na Meta, o QR Code da Evolution, o celular que
 * desconectou, o canal da Zernio que falta ou o login que a Zernio pediu de
 * novo. "Aguardando pareamento · Termine a conexão em Contas conectadas" deixava
 * a pessoa sem saber o que fazer (na API oficial não existe pareamento).
 */
export type EstadoDoCanal = "conectado" | "aguardando_pareamento" | "nao_conectado";

/** O que falta para o canal conversar, com a conta a que se refere. */
export type PendenciaDoCanal =
  | { tipo: "webhook_meta"; contaId?: string }
  | { tipo: "qr_evolution"; contaId?: string; configId?: string | null }
  | { tipo: "evolution_caiu"; contaId?: string; configId?: string | null }
  | { tipo: "zernio_login"; contaId?: string; plataforma: string }
  | { tipo: "zernio_sem_canal" };

export type TipoDePendencia = PendenciaDoCanal["tipo"];

export interface StatusDoCanal {
  estado: EstadoDoCanal;
  /** Rótulo curto para badge. */
  label: string;
  /** Explicação com o próximo passo, quando há algo a fazer. */
  detalhe?: string;
  /** O que falta, quando dá para dizer (a tela de Canais mostra o botão que resolve). */
  pendencia?: PendenciaDoCanal;
}

const AGUARDANDO =
  "Canal configurado, aguardando pareamento. Finalize em Configurações > Canais.";

/** Nome da plataforma como a pessoa conhece (as contas da Zernio usam o nome técnico). */
const NOME_DA_PLATAFORMA: Record<string, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  facebook: "Facebook Messenger",
  twitter: "X",
  tiktok: "TikTok",
  reddit: "Reddit",
  telegram: "Telegram",
  bluesky: "Bluesky",
};

function nomeDaPlataforma(plataforma: string): string {
  return NOME_DA_PLATAFORMA[plataforma] ?? plataforma;
}

/**
 * Os textos de cada pendência, num lugar só: o topo de Canais (`rotulo` +
 * `detalhe`), a linha da conta (`linha`) e o botão que resolve (`acao`).
 */
export function textosDaPendencia(p: PendenciaDoCanal): { rotulo: string; detalhe: string; linha: string; acao: string } {
  switch (p.tipo) {
    case "webhook_meta":
      return {
        rotulo: "Falta 1 passo: o webhook na Meta",
        detalhe: "A conta foi verificada, mas a Meta ainda não confirmou o webhook. Até lá, as mensagens não chegam.",
        linha: "Falta o webhook na Meta",
        acao: "Terminar a conexão",
      };
    case "qr_evolution":
      return {
        rotulo: "Falta ler o QR Code",
        detalhe: "A instância já foi criada no servidor, mas o celular ainda não leu o código.",
        linha: "Falta ler o QR Code",
        acao: "Mostrar o QR Code",
      };
    case "evolution_caiu":
      return {
        rotulo: "O WhatsApp desconectou",
        detalhe: "O celular saiu da conexão. Leia um QR Code novo para voltar a receber mensagens.",
        linha: "Desconectada",
        acao: "Reconectar pelo QR Code",
      };
    case "zernio_login": {
      const nome = nomeDaPlataforma(p.plataforma);
      return {
        rotulo: `O ${nome} precisa entrar de novo`,
        detalhe: "A Zernio pediu um novo login nesta conta. Até lá, as mensagens dela podem não chegar.",
        linha: "Precisa entrar de novo",
        acao: "Entrar de novo",
      };
    }
    case "zernio_sem_canal":
      return {
        rotulo: "Falta conectar um canal",
        detalhe: "A chave da Zernio está salva, mas nenhuma conta foi conectada. Até lá, nenhuma mensagem chega.",
        linha: "Falta conectar um canal",
        acao: "Conectar um canal",
      };
  }
}

/** Só o que o helper lê: a tela e os testes não precisam da conta inteira. */
export type ContaParaStatus = Pick<ContaDeCanal, "estado" | "is_active" | "channel"> &
  Partial<Pick<ContaDeCanal, "id" | "provider" | "zernio_account_id" | "evolution_config_id">>;

type EntradaDeContas = ContaParaStatus[] | null | undefined;

/** O que vem de fora das contas: a Zernio configurada e as contas dela que pedem login de novo. */
export interface ExtraDoStatus {
  /** Há chave da Zernio salva (zernio_configs). */
  zernioConfigurada?: boolean;
  /** `zernio_account_id` das contas que a Zernio marcou com `needsReconnection`. */
  zernioPedeLogin?: ReadonlySet<string>;
}

function ativas(contas: EntradaDeContas): ContaParaStatus[] {
  return (contas ?? []).filter((c) => c.is_active);
}

function pedeLogin(conta: ContaParaStatus, extra: ExtraDoStatus): boolean {
  return conta.provider === "zernio" && !!conta.zernio_account_id && !!extra.zernioPedeLogin?.has(conta.zernio_account_id);
}

/**
 * O que falta nesta conta, ou `null` quando ela está conversando (ou desligada,
 * ou é de um jeito que a tela não sabe explicar).
 */
export function pendenciaDaConta(conta: ContaParaStatus, extra: ExtraDoStatus = {}): PendenciaDoCanal | null {
  if (!conta.is_active) return null;
  if (pedeLogin(conta, extra)) return { tipo: "zernio_login", contaId: conta.id, plataforma: conta.channel };
  if (conta.estado === "conectada") return null;
  if (conta.provider === "meta_official") return { tipo: "webhook_meta", contaId: conta.id };
  if (conta.provider === "evolution") {
    const configId = conta.evolution_config_id ?? null;
    return conta.estado === "desconectada"
      ? { tipo: "evolution_caiu", contaId: conta.id, configId }
      : { tipo: "qr_evolution", contaId: conta.id, configId };
  }
  return null;
}

export function statusDoCanal(contas: EntradaDeContas, extra: ExtraDoStatus = {}): StatusDoCanal {
  const lista = ativas(contas);
  if (lista.some((c) => c.estado === "conectada" && !pedeLogin(c, extra))) {
    return { estado: "conectado", label: "Conectado" };
  }
  if (lista.length > 0) {
    const pendencia = lista.map((c) => pendenciaDaConta(c, extra)).find((p): p is PendenciaDoCanal => !!p);
    if (pendencia) {
      const t = textosDaPendencia(pendencia);
      return { estado: "aguardando_pareamento", label: t.rotulo, detalhe: t.detalhe, pendencia };
    }
    return { estado: "aguardando_pareamento", label: "Aguardando pareamento", detalhe: AGUARDANDO };
  }
  if (extra.zernioConfigurada) {
    const pendencia: PendenciaDoCanal = { tipo: "zernio_sem_canal" };
    const t = textosDaPendencia(pendencia);
    return { estado: "nao_conectado", label: t.rotulo, detalhe: t.detalhe, pendencia };
  }
  return { estado: "nao_conectado", label: "Não conectado" };
}

/** O jeito de conectar que o guia de Configurações › Canais abre. */
export type GuiaDoCanal = "escolher" | "meta_official" | "evolution" | "zernio";

export const ROTA_DOS_CANAIS = "/settings/canais";

/** Qual guia resolve a pendência (sem pendência: a escolha do jeito de conectar). */
export function guiaDaPendencia(p: PendenciaDoCanal | null | undefined): GuiaDoCanal {
  if (!p) return "escolher";
  switch (p.tipo) {
    case "webhook_meta":
      return "meta_official";
    case "qr_evolution":
    case "evolution_caiu":
      return "evolution";
    case "zernio_login":
    case "zernio_sem_canal":
      return "zernio";
  }
}

/**
 * O endereço que abre Configurações › Canais já no guia certo (o tour, o convite
 * do canto e o topo da tela levam para cá). A instância da Evolution vai junto,
 * para o guia abrir o QR Code dela.
 */
export function caminhoDoGuia(p: PendenciaDoCanal | null | undefined): string {
  const busca = new URLSearchParams({ guia: guiaDaPendencia(p) });
  if (p && (p.tipo === "qr_evolution" || p.tipo === "evolution_caiu") && p.configId) busca.set("instancia", p.configId);
  return `${ROTA_DOS_CANAIS}?${busca.toString()}`;
}

/** Lê o guia do endereço (`?guia=`). Valor desconhecido ou ausente: nenhum guia. */
export function guiaDoEndereco(busca: string): { guia: GuiaDoCanal; instancia: string | null } | null {
  const params = new URLSearchParams(busca);
  const guia = params.get("guia");
  if (guia !== "escolher" && guia !== "meta_official" && guia !== "evolution" && guia !== "zernio") return null;
  return { guia, instancia: params.get("instancia") };
}

/**
 * Canais que a organização realmente atende hoje: o canal de cada conta ativa
 * e conectada (Evolution e Meta só falam WhatsApp; cada plataforma do Zernio é
 * uma conta própria).
 */
export function canaisAtivos(contas: EntradaDeContas): string[] {
  const canais = new Set<string>();
  for (const conta of ativas(contas)) {
    if (conta.estado === "conectada") canais.add(conta.channel);
  }
  return [...canais];
}
