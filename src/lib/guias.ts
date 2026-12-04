// Os guias em vídeo de cada conexão. Os arquivos ficam em `public/guias/`
// (vão no remix junto com o código). Cada CRM do importador tem duas versões,
// porque o fim da tela muda: "Sincronizar tudo" nas Configurações e "Importar
// e seguir" nos Primeiros passos. Os sistemas da conversa "Conectar meu
// sistema" têm uma só. As formas de conectar o canal (Zernio, Meta e
// Evolution) também têm uma só: o vídeo começa no formulário, que é o mesmo
// no Canal do onboarding e em Configurações › Canais.

export interface Guia {
  /** Muda quando o vídeo muda: o popup abre sozinho uma vez para cada id. */
  id: string;
  /** "Como conectar o Pipedrive". */
  titulo: string;
  video: string;
  capa: string;
}

export type OndeConecta = "configuracoes" | "primeiros-passos";

const CRMS: Record<string, string> = {
  hubspot: "o HubSpot",
  pipedrive: "o Pipedrive",
  rdstation: "o RD Station CRM",
  agendor: "o Agendor",
  kommo: "a Kommo",
};

const SISTEMAS: Record<string, string> = {
  bling: "o Bling",
  omie: "o Omie",
  tiny: "o Tiny",
};

/** As formas de conectar o canal: o nome do arquivo e o fim do título. */
const FORMAS_DO_CANAL: Record<string, { arquivo: string; nome: string }> = {
  zernio: { arquivo: "canal-zernio", nome: "o WhatsApp pela Zernio" },
  meta_official: { arquivo: "canal-meta", nome: "o WhatsApp pela API oficial da Meta" },
  evolution: { arquivo: "canal-evolution", nome: "o WhatsApp pela Evolution" },
};

function guia(id: string, nome: string): Guia {
  const base = `${import.meta.env.BASE_URL}guias/guia-${id}`;
  return { id, titulo: `Como conectar ${nome}`, video: `${base}.mp4`, capa: `${base}.jpg` };
}

/** O guia de um CRM do importador (Configurações > Importação ou Primeiros passos). null: sem vídeo. */
export function guiaDoCrm(provedor: string, onde: OndeConecta): Guia | null {
  const nome = CRMS[provedor];
  return nome ? guia(`${provedor}-${onde}`, nome) : null;
}

/** O guia de um sistema da conversa "Conectar meu sistema" (Bling, Omie, Tiny). null: sem vídeo. */
export function guiaDoSistema(sistema: string | null | undefined): Guia | null {
  const nome = sistema ? SISTEMAS[sistema] : undefined;
  return sistema && nome ? guia(sistema, nome) : null;
}

/** O guia de uma forma de conectar o canal (Zernio, Meta ou Evolution). null: sem vídeo. */
export function guiaDoCanal(provedor: string | null | undefined): Guia | null {
  // Só as chaves do próprio mapa: "toString" e afins vêm do protótipo e não são forma.
  if (!provedor || !Object.prototype.hasOwnProperty.call(FORMAS_DO_CANAL, provedor)) return null;
  const forma = FORMAS_DO_CANAL[provedor];
  return guia(forma.arquivo, forma.nome);
}
