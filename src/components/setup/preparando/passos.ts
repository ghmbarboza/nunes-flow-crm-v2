import { BUSINESS_SECTORS } from "@/hooks/useSetup";
import type { WhatsAppProvider } from "@/hooks/useWhatsAppConfig";
import { comArtigo } from "@/lib/ferramentaExterna";
import { deOndeVeio, type OrigemDoFunil } from "@/components/setup/dados/marcas";

/**
 * Os passos do preparo: cada um amarra um nó do fio, e o detalhe vem do que
 * já está gravado (a empresa, a atendente, o canal). Onde não há dado, o texto
 * padrão.
 */
export interface DadosDoPreparo {
  /** Nome da empresa (organizations.name). */
  empresa?: string | null;
  /** Setor (organizations.business_sector), o valor gravado. */
  setor?: string | null;
  /** Nome da atendente de IA (ai_messaging_config.agent_name). */
  atendente?: string | null;
  /** O canal está conectado de verdade (useSetupChecklist().canal.ok). */
  canalConectado: boolean;
  /** O provedor do canal conectado, quando se sabe. */
  provedor?: WhatsAppProvider | null;
  /** A empresa disse na conversa que usa um sistema (src/lib/ferramentaExterna.ts). */
  sistema?: { usa: boolean; nome: string | null } | null;
  /** De onde veio o funil (`funilDasMarcas` do progresso); sem marca, o do setor. */
  funil?: OrigemDoFunil | null;
  /** A empresa aprovou o modelo do CRM no onboarding (marca `modelo`): o funil é o que ela viu na prévia. */
  modeloAprovado?: boolean;
}

export interface PassoPreparo {
  titulo: string;
  detalhe: (d: DadosDoPreparo) => string;
}

export const NOME_DO_PROVEDOR: Record<WhatsAppProvider, string> = {
  zernio: "Zernio",
  meta_official: "WhatsApp oficial",
  evolution: "WhatsApp por QR Code",
};

/** Corta no limite de letras, sem deixar espaço nem pontuação pendurados. */
export function curto(texto: string, limite: number): string {
  const t = texto.trim();
  if (t.length <= limite) return t;
  return t.slice(0, limite).replace(/[\s.,;:!?]+$/, "") + "…";
}

/** O rótulo do setor, pelo valor gravado; um valor que não está na lista vale como escrito. */
export function rotuloDoSetor(setor: string | null | undefined): string | null {
  const v = setor?.trim();
  if (!v) return null;
  return BUSINESS_SECTORS.find((s) => s.value === v)?.label ?? v;
}

export const PREPARO: readonly PassoPreparo[] = [
  {
    titulo: "Guardando o perfil da empresa",
    detalhe: (d) => {
      const setor = rotuloDoSetor(d.setor);
      return setor ? `Setor: ${curto(setor, 40)}` : "Com base na nossa conversa";
    },
  },
  {
    titulo: "Ajustando a atendente",
    detalhe: (d) => {
      const nome = d.atendente?.trim();
      return nome ? `${curto(nome, 28)}, com o jeito da sua marca` : "Com o jeito da sua marca";
    },
  },
  {
    titulo: "Montando o funil de vendas",
    detalhe: (d) => {
      if (d.funil === "mantido") return "O funil que você já tinha";
      if (d.funil) return `As etapas que vieram ${deOndeVeio(d.funil)}`;
      if (d.modeloAprovado) return "As etapas que você aprovou";
      return "As etapas do seu setor";
    },
  },
  {
    titulo: "Ligando o canal",
    detalhe: (d) => {
      if (!d.canalConectado) return "Assim que você conectar, em Configurações";
      return d.provedor ? `${NOME_DO_PROVEDOR[d.provedor]} conectado` : "Canal conectado";
    },
  },
  {
    titulo: "Abrindo a sua plataforma",
    detalhe: (d) => {
      if (!d.sistema?.usa) return "Quase lá";
      const nome = d.sistema.nome?.trim();
      return `Depois do tour: conectar ${comArtigo(nome ? curto(nome, 24) : null)}`;
    },
  },
];

/** O título antes e depois do preparo. */
export const TITULO_ABERTURA = "Preparando a sua plataforma";
export const TITULO_PRONTO = "Sua plataforma está pronta";

/** O texto de apoio, com a empresa quando há nome. */
export function textoDeApoio(empresa: string | null | undefined): string {
  const nome = empresa?.trim().replace(/[.!?]+$/, "");
  return nome
    ? `Estou montando tudo para ${curto(nome, 28)}. Leva poucos segundos.`
    : "Estou juntando tudo o que você me contou. Leva poucos segundos.";
}

/** A fala dela no fim do preparo, depois de as contas do fio voltarem para ela. */
export const FALA_FINAL = "Tudo pronto, agora vou te mostrar como a plataforma funciona.";
