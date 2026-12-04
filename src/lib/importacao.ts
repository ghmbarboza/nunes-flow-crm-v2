/**
 * Importação universal (Sprint 12 B8): catálogo de campos por entidade, presets
 * de cabeçalho dos CRMs de origem, adivinhação de coluna e normalização de valores.
 * O servidor (function import-run) refaz a validação; aqui é o que a tela precisa.
 */

export type ImportKind = "contacts" | "companies" | "deals" | "activities";
export type ImportSource = "csv" | "hubspot" | "pipedrive" | "rdstation" | "agendor" | "kommo" | "salesforce" | "ploomes" | "bitrix";

export const IMPORT_KIND_LABELS: Record<ImportKind, string> = {
  contacts: "Contatos",
  companies: "Empresas",
  deals: "Negócios",
  activities: "Atividades",
};

export const IMPORT_SOURCE_LABELS: Record<ImportSource, string> = {
  csv: "CSV genérico (planilha)",
  hubspot: "HubSpot",
  pipedrive: "Pipedrive",
  rdstation: "RD Station CRM",
  agendor: "Agendor",
  kommo: "Kommo",
  salesforce: "Salesforce",
  ploomes: "Ploomes",
  bitrix: "Bitrix24",
};

export interface CampoImportacao {
  key: string;
  label: string;
  /** Chave de identificação para atualizar em vez de criar. */
  chave?: boolean;
}

export const IGNORAR = "__ignore__";
export const CUSTOM_PREFIX = "custom:";

export const CAMPOS_POR_ENTIDADE: Record<ImportKind, CampoImportacao[]> = {
  contacts: [
    { key: "external_id", label: "ID no sistema de origem", chave: true },
    { key: "name", label: "Nome completo" },
    { key: "first_name", label: "Primeiro nome" },
    { key: "last_name", label: "Sobrenome" },
    { key: "email", label: "E-mail", chave: true },
    { key: "phone", label: "Telefone", chave: true },
    { key: "whatsapp_phone", label: "WhatsApp", chave: true },
    { key: "title", label: "Cargo" },
    { key: "status", label: "Status (lead, prospect, customer, churned)" },
    { key: "source", label: "Origem" },
    { key: "company", label: "Empresa (nome)" },
    { key: "owner_email", label: "Responsável (e-mail do usuário)" },
    { key: "tags", label: "Tags (separadas por vírgula)" },
    { key: "created_at", label: "Data de criação" },
  ],
  companies: [
    { key: "external_id", label: "ID no sistema de origem", chave: true },
    { key: "name", label: "Nome", chave: true },
    { key: "domain", label: "Domínio", chave: true },
    { key: "industry", label: "Segmento" },
    { key: "size", label: "Porte" },
    { key: "website", label: "Site" },
    { key: "owner_email", label: "Responsável (e-mail do usuário)" },
  ],
  deals: [
    { key: "external_id", label: "ID no sistema de origem", chave: true },
    { key: "title", label: "Título" },
    { key: "value", label: "Valor" },
    { key: "currency", label: "Moeda" },
    { key: "status", label: "Status (open, won, lost)" },
    { key: "stage", label: "Etapa (nome no sistema de origem)" },
    { key: "pipeline", label: "Funil (nome)" },
    { key: "contact_email", label: "Contato (e-mail)" },
    { key: "contact_phone", label: "Contato (telefone)" },
    { key: "contact_name", label: "Contato (nome)" },
    { key: "company", label: "Empresa (nome)" },
    { key: "owner_email", label: "Responsável (e-mail do usuário)" },
    { key: "close_date", label: "Data de fechamento" },
    { key: "created_at", label: "Data de criação" },
    { key: "loss_reason", label: "Motivo da perda" },
  ],
  activities: [
    { key: "type", label: "Tipo (task, call, meeting, note, email)" },
    { key: "title", label: "Título" },
    { key: "body", label: "Descrição" },
    { key: "due_date", label: "Data" },
    { key: "completed", label: "Concluída (sim/não)" },
    { key: "contact_email", label: "Contato (e-mail)" },
    { key: "contact_phone", label: "Contato (telefone)" },
    { key: "deal_external_id", label: "Negócio (ID de origem)" },
    { key: "deal_title", label: "Negócio (título)" },
    { key: "owner_email", label: "Responsável (e-mail do usuário)" },
  ],
};

function normalizar(texto: string): string {
  return texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Cabeçalhos conhecidos (já normalizados) para cada campo, por entidade. Genéricos + exportações dos CRMs. */
const SINONIMOS: Record<ImportKind, Record<string, string[]>> = {
  contacts: {
    external_id: ["id", "record id", "contact id", "id do contato", "person id", "lead id", "identificador"],
    name: ["nome", "nome completo", "name", "full name", "contato", "person", "lead"],
    first_name: ["primeiro nome", "first name", "firstname", "nome proprio"],
    last_name: ["sobrenome", "last name", "lastname"],
    email: ["email", "e mail", "email address", "e mail principal", "emails"],
    phone: ["telefone", "fone", "phone", "phone number", "telefone principal", "telefone comercial", "phones"],
    whatsapp_phone: ["celular", "whatsapp", "mobile", "mobile phone", "telefone celular"],
    title: ["cargo", "title", "job title", "position", "funcao"],
    status: ["status", "situacao", "lifecycle stage", "estagio do ciclo de vida", "lead status"],
    source: ["origem", "source", "fonte", "lead source", "original source", "canal"],
    company: ["empresa", "company", "organization", "organizacao", "company name", "nome da empresa", "conta"],
    owner_email: ["responsavel", "owner", "contact owner", "dono", "proprietario", "owner email", "vendedor"],
    tags: ["tags", "etiquetas", "marcadores", "labels"],
    created_at: ["criado em", "data de criacao", "create date", "created at", "created", "data de cadastro"],
  },
  companies: {
    external_id: ["id", "record id", "company id", "id da empresa", "org id", "organization id"],
    name: ["nome", "name", "empresa", "company", "company name", "razao social", "organization", "organizacao"],
    domain: ["dominio", "domain", "company domain name", "website domain"],
    industry: ["segmento", "industry", "setor", "ramo", "area"],
    size: ["porte", "size", "tamanho", "number of employees", "funcionarios"],
    website: ["site", "website", "url", "web"],
    owner_email: ["responsavel", "owner", "company owner", "dono", "owner email"],
  },
  deals: {
    external_id: ["id", "record id", "deal id", "id do negocio", "opportunity id", "id da oportunidade"],
    title: ["titulo", "title", "deal name", "nome do negocio", "negocio", "oportunidade", "opportunity name", "name", "nome"],
    value: ["valor", "value", "amount", "deal value", "montante", "valor do negocio"],
    currency: ["moeda", "currency"],
    status: ["status", "situacao", "deal status", "is won", "resultado"],
    stage: ["etapa", "stage", "deal stage", "estagio", "fase", "pipeline stage", "stage name"],
    pipeline: ["funil", "pipeline", "pipeline name"],
    contact_email: ["email do contato", "e mail do contato", "contact email", "email", "e mail", "person email"],
    contact_phone: ["telefone do contato", "contact phone", "telefone", "phone", "person phone", "celular", "whatsapp", "mobile", "mobile phone", "telefone celular", "fone"],
    contact_name: ["contato", "contact", "person", "pessoa", "contact name", "nome do contato"],
    company: ["empresa", "company", "organization", "organizacao", "company name", "conta"],
    owner_email: ["responsavel", "owner", "deal owner", "dono", "vendedor", "owner email"],
    close_date: ["data de fechamento", "close date", "expected close date", "fechamento", "previsao de fechamento", "won time"],
    created_at: ["criado em", "data de criacao", "create date", "created at", "add time"],
    loss_reason: ["motivo da perda", "lost reason", "loss reason", "motivo"],
  },
  activities: {
    type: ["tipo", "type", "activity type", "tipo de atividade"],
    title: ["titulo", "title", "subject", "assunto", "atividade", "activity"],
    body: ["descricao", "description", "notes", "note", "observacoes", "body", "conteudo"],
    due_date: ["data", "date", "due date", "vencimento", "data de vencimento", "when", "quando", "start time"],
    completed: ["concluida", "done", "completed", "status", "marked as done"],
    contact_email: ["email do contato", "e mail do contato", "contact email", "email", "e mail"],
    contact_phone: ["telefone do contato", "contact phone", "telefone", "phone", "celular", "whatsapp", "mobile", "telefone celular", "fone"],
    deal_external_id: ["deal id", "id do negocio", "negocio id"],
    deal_title: ["negocio", "deal", "deal name", "nome do negocio", "oportunidade"],
    owner_email: ["responsavel", "owner", "assigned to", "atribuido a", "owner email"],
  },
};

/**
 * Nomes que só valem quando o cabeçalho é igual a eles. Ficam fora do passo
 * "em qualquer lugar": "Cliente" é o nome de alguém, "Cliente desde" não é.
 */
const SO_EXATOS: Record<ImportKind, Record<string, string[]>> = {
  contacts: {
    external_id: ["id externo", "external id", "id de origem"],
    name: ["cliente", "pessoa", "customer", "client", "customer name", "client name", "person name", "lead name"],
    last_name: ["ultimo nome"],
    status: ["estagio no funil", "estagio do lead", "fase do lead"],
    source: ["funil de origem"],
    company: ["razao social", "nome fantasia", "account name", "organization name"],
    tags: ["label"],
    created_at: ["add time"],
  },
  companies: {
    external_id: ["id externo", "external id", "id de origem", "account id"],
    name: ["cliente", "nome fantasia", "account name"],
    size: ["employees"],
    owner_email: ["proprietario"],
  },
  deals: {
    external_id: ["id externo", "external id", "id de origem"],
    value: ["orcamento"],
    contact_name: ["cliente", "lead", "primeiro nome", "first name", "customer", "client", "customer name", "client name", "person name"],
    company: ["razao social", "nome fantasia", "account name", "organization name"],
    owner_email: ["proprietario"],
  },
  activities: {},
};

/** Cabeçalhos específicos das exportações de cada CRM (normalizados), quando fogem dos sinônimos gerais. */
export const PRESETS: Partial<Record<ImportSource, Partial<Record<ImportKind, Record<string, string>>>>> = {
  hubspot: {
    contacts: { "record id": "external_id", "first name": "first_name", "last name": "last_name", "phone number": "phone", "mobile phone number": "whatsapp_phone", "job title": "title", "lifecycle stage": "status", "original source": "source", "associated company": "company", "contact owner": "owner_email", "create date": "created_at" },
    companies: { "record id": "external_id", "company name": "name", "company domain name": "domain", "industry": "industry", "number of employees": "size", "website url": "website", "company owner": "owner_email" },
    deals: { "record id": "external_id", "deal name": "title", "amount": "value", "deal stage": "stage", "pipeline": "pipeline", "deal owner": "owner_email", "close date": "close_date", "create date": "created_at", "associated contact": "contact_name", "associated company": "company" },
  },
  pipedrive: {
    contacts: { "id": "external_id", "name": "name", "email": "email", "phone": "phone", "organization": "company", "owner": "owner_email", "label": "tags", "add time": "created_at" },
    companies: { "id": "external_id", "name": "name", "owner": "owner_email" },
    deals: { "id": "external_id", "title": "title", "value": "value", "currency": "currency", "status": "status", "stage": "stage", "pipeline": "pipeline", "person": "contact_name", "organization": "company", "owner": "owner_email", "expected close date": "close_date", "add time": "created_at", "lost reason": "loss_reason" },
  },
  rdstation: {
    contacts: { "nome": "name", "email": "email", "telefone": "phone", "celular": "whatsapp_phone", "cargo": "title", "empresa": "company", "responsavel": "owner_email", "origem": "source", "criado em": "created_at" },
    deals: { "nome": "title", "valor": "value", "etapa": "stage", "funil": "pipeline", "empresa": "company", "responsavel": "owner_email", "data de fechamento": "close_date", "motivo de perda": "loss_reason", "email do contato": "contact_email" },
  },
  agendor: {
    contacts: { "nome": "name", "email": "email", "telefone": "phone", "celular": "whatsapp_phone", "cargo": "title", "empresa": "company", "responsavel": "owner_email", "origem": "source" },
    companies: { "nome": "name", "site": "website", "segmento": "industry", "responsavel": "owner_email" },
    deals: { "titulo": "title", "valor": "value", "etapa": "stage", "funil": "pipeline", "pessoa": "contact_name", "empresa": "company", "responsavel": "owner_email", "data de fechamento": "close_date", "motivo de perda": "loss_reason" },
  },
  kommo: {
    contacts: { "id": "external_id", "nome completo": "name", "email": "email", "telefone": "phone", "empresa": "company", "responsavel": "owner_email", "tags": "tags" },
    deals: { "id": "external_id", "nome do lead": "title", "orcamento": "value", "etapa": "stage", "funil": "pipeline", "contato principal": "contact_name", "empresa": "company", "responsavel": "owner_email" },
  },
  salesforce: {
    contacts: { "contact id": "external_id", "first name": "first_name", "last name": "last_name", "email": "email", "phone": "phone", "mobile": "whatsapp_phone", "title": "title", "account name": "company", "contact owner": "owner_email", "lead source": "source" },
    companies: { "account id": "external_id", "account name": "name", "website": "website", "industry": "industry", "employees": "size", "account owner": "owner_email" },
    deals: { "opportunity id": "external_id", "opportunity name": "title", "amount": "value", "stage": "stage", "close date": "close_date", "account name": "company", "opportunity owner": "owner_email", "loss reason": "loss_reason" },
  },
  ploomes: {
    contacts: { "nome": "name", "email": "email", "telefone": "phone", "celular": "whatsapp_phone", "cargo": "title", "empresa": "company", "responsavel": "owner_email", "origem": "source" },
    deals: { "titulo": "title", "valor": "value", "estagio": "stage", "funil": "pipeline", "contato": "contact_name", "empresa": "company", "responsavel": "owner_email", "previsao de fechamento": "close_date" },
  },
  bitrix: {
    contacts: { "id": "external_id", "nome": "first_name", "sobrenome": "last_name", "e mail": "email", "telefone": "phone", "cargo": "title", "empresa": "company", "responsavel": "owner_email", "fonte": "source" },
    deals: { "id": "external_id", "nome": "title", "valor": "value", "fase": "stage", "funil": "pipeline", "contato": "contact_name", "empresa": "company", "responsavel": "owner_email", "data de fechamento": "close_date" },
  },
};

/** Palavras que ligam o nome de um campo ao dono dele: "E-mail do contato", "Número de funcionários". */
const PREPOSICOES: ReadonlySet<string> = new Set([
  "de", "do", "da", "dos", "das", "no", "na", "nos", "nas", "em", "para", "pra", "por", "pelo", "pela", "pelos", "pelas", "com", "sem", "ao", "aos", "of",
]);
/** "Nome de…": o que vem depois diz de quem é o nome ("Nome da empresa" é a empresa). */
const CABECAS_DE_NOME: ReadonlySet<string> = new Set(["nome", "name"]);
/** "Número de…", "Endereço de…": o campo é o que vem depois ("Número de funcionários"). */
const CABECAS_GENERICAS: ReadonlySet<string> = new Set(["numero", "n", "nro", "num", "endereco", "link", "url", "quantidade", "qtd", "qtde", "total"]);
/** Campos que dão nome a um registro: um palpite errado aqui cria contato, empresa ou negócio com o nome errado. */
const CAMPOS_DE_NOME: Record<ImportKind, readonly string[]> = {
  contacts: ["name", "first_name", "last_name", "company"],
  companies: ["name"],
  deals: ["title", "contact_name", "company"],
  activities: ["title", "deal_title"],
};
const CAMPOS_DE_DATA: readonly string[] = ["created_at", "close_date", "due_date"];
/** "ID do contato", "Company ID": a referência a outro registro, e não o ID desta linha. */
const CITA_ID = /(^| )id( |$)/;
/** "Data do primeiro contato", "Último contato", "Last activity date": é uma data, e não o nome que aparece nela. */
const EH_DATA = /^(data|date|hora|dt|ultimo|ultima|proximo|proxima|primeiro|primeira|last|next|first)( |$)| (date|time)$/;

/** "Negócio - Título", "Pessoa - Nome": a exportação que põe o dono antes de cada coluna (Pipedrive em português). */
const DONO_E_CAMPO = /^(.+?)\s+[-\u2013\u2014]\s+(.+)$/;
const DONOS: Record<string, ImportKind> = {
  negocio: "deals", deal: "deals", oportunidade: "deals", opportunity: "deals",
  pessoa: "contacts", person: "contacts", contato: "contacts", contact: "contacts", lead: "contacts",
  organizacao: "companies", organization: "companies", empresa: "companies", company: "companies",
  atividade: "activities", activity: "activities",
};
/** O campo de outro tipo, visto deste: numa planilha de negócios, o nome da pessoa é o contato. */
const DE_OUTRO_TIPO: Partial<Record<ImportKind, Partial<Record<ImportKind, Record<string, string>>>>> = {
  contacts: { companies: { name: "company" } },
  deals: {
    contacts: { name: "contact_name", first_name: "contact_name", email: "contact_email", phone: "contact_phone", whatsapp_phone: "contact_phone" },
    companies: { name: "company" },
  },
  activities: {
    contacts: { email: "contact_email", phone: "contact_phone", whatsapp_phone: "contact_phone" },
    deals: { title: "deal_title", external_id: "deal_external_id" },
  },
};

/** "E-mail 1 - Label" (Google Contatos) diz o tipo do e-mail; o e-mail está em "E-mail 1 - Value". */
const ROTULO_DO_VALOR: ReadonlySet<string> = new Set(["label", "type", "tipo", "rotulo"]);
const O_VALOR: ReadonlySet<string> = new Set(["value", "valor"]);
/** Quem cuida do registro dentro da empresa: "E-mail do responsável", "Nome do vendedor". */
const DONOS_DO_REGISTRO: ReadonlySet<string> = new Set(["responsavel", "vendedor", "vendedora", "dono", "proprietario", "owner"]);
const EH_EMAIL = /^(e mail|email)( |$)/;
/** O nome de uma campanha, de um anúncio ou de um formulário não é o nome de ninguém (exportação de leads do Meta). */
const NOME_DE_OUTRA_COISA =
  /^(ad|adset|ad set|ad group|campaign|form|page|product) name$|^nome d[oa]s? (campanha|anuncio|conjunto de anuncios|grupo de anuncios|formulario|pagina|produto)( |$)/;
/** "Lead score", "Pontuação do lead": um número, e não o nome do lead. */
const PONTUACAO = /(^| )(score|scoring|pontuacao)( |$)/;

/** O palpite para um cabeçalho. `forte`: o cabeçalho é um nome conhecido inteiro (ou do preset da origem). */
interface Palpite {
  campo: string;
  forte: boolean;
}
const FORA: Palpite = { campo: IGNORAR, forte: false };
const fraco = (campo: string | null): Palpite => ({ campo: campo ?? IGNORAR, forte: false });

const tem = (objeto: object, chave: string) => Object.prototype.hasOwnProperty.call(objeto, chave);

/** O campo cujo nome conhecido é igual ao cabeçalho. */
function campoIgual(h: string, kind: ImportKind): string | null {
  for (const catalogo of [SINONIMOS[kind], SO_EXATOS[kind]]) {
    for (const [campo, nomes] of Object.entries(catalogo)) {
      if (nomes.includes(h)) return campo;
    }
  }
  return null;
}

/** O nome conhecido mais longo, de mais de uma palavra, que abre o cabeçalho ("Data de fechamento prevista"). */
function campoPeloComeco(h: string, kind: ImportKind): string | null {
  let achado: string | null = null;
  let tamanho = 0;
  for (const [campo, nomes] of Object.entries(SINONIMOS[kind])) {
    for (const n of nomes) {
      if (n.includes(" ") && n.length > tamanho && h.startsWith(`${n} `)) {
        achado = campo;
        tamanho = n.length;
      }
    }
  }
  return achado;
}

/** O cabeçalho traz a palavra "nome" (ou "name") inteira. */
const citaNome = (h: string) => h.split(" ").some((p) => CABECAS_DE_NOME.has(p));

/**
 * O primeiro campo (na ordem do catálogo) com um nome conhecido em qualquer
 * lugar do cabeçalho. Primeiro os campos que não dão nome a um registro:
 * "Contato/Telefone" é um telefone, e não o nome do contato. Com a palavra
 * "nome" é o contrário: "Nome/Telefone" e "Nome e e-mail" trazem o nome junto,
 * e lidos como telefone ou e-mail a linha seria recusada. `so` limita os campos.
 */
function campoEmQualquerLugar(h: string, kind: ImportKind, so?: readonly string[]): string | null {
  const acha = (nomes: string[]) => nomes.some((n) => n.length > 3 && h.includes(n));
  const campos = Object.entries(SINONIMOS[kind]).filter(([campo]) => !so || so.includes(campo));
  const deNome = (campo: string) => CAMPOS_DE_NOME[kind].includes(campo);
  const nomePrimeiro = citaNome(h);
  const primeiro = campos.find(([campo, nomes]) => deNome(campo) === nomePrimeiro && acha(nomes));
  return (primeiro ?? campos.find(([campo, nomes]) => deNome(campo) !== nomePrimeiro && acha(nomes)))?.[0] ?? null;
}

/** O palpite para um cabeçalho já normalizado, sem olhar o preset da origem. */
function palpite(h: string, kind: ImportKind): Palpite {
  const igual = campoIgual(h, kind);
  if (igual) return { campo: igual, forte: true };
  // O ID de outro registro ("ID da empresa" numa lista de contatos) não é o ID desta linha:
  // usado como tal, juntaria num registro só todas as linhas da mesma empresa.
  if (CITA_ID.test(h) || NOME_DE_OUTRA_COISA.test(h) || PONTUACAO.test(h)) return FORA;
  const palavras = h.split(" ");
  const iPreposicao = palavras.findIndex((p, i) => i > 0 && i < palavras.length - 1 && PREPOSICOES.has(p));
  const cabeca = iPreposicao > 0 ? palavras.slice(0, iPreposicao).join(" ") : "";
  const resto = iPreposicao > 0 ? palavras.slice(iPreposicao + 1).join(" ") : "";
  // "E-mail do responsável", "Nome do vendedor": é de quem cuida do registro. Só o e-mail
  // serve (o responsável é achado por ele). Numa lista de contatos fica como sempre foi:
  // lá "responsável" pode ser o próprio contato (o responsável pelo aluno, pelo paciente).
  if (kind !== "contacts" && iPreposicao > 0 && DONOS_DO_REGISTRO.has(resto.split(" ")[0])) {
    return fraco(EH_EMAIL.test(cabeca) ? "owner_email" : null);
  }
  const peloComeco = campoPeloComeco(h, kind);
  if (peloComeco) return fraco(peloComeco);
  if (EH_DATA.test(h)) return fraco(campoEmQualquerLugar(h, kind, CAMPOS_DE_DATA));
  if (iPreposicao < 0) {
    // "Owner name", "Nome vendedor": o nome de quem cuida do registro não é o nome do registro.
    if (kind !== "contacts" && citaNome(h) && palavras.some((p) => DONOS_DO_REGISTRO.has(p))) return FORA;
    return fraco(campoEmQualquerLugar(h, kind));
  }
  // "X de Y": quem manda é o X ("Telefone da empresa" é um telefone, e não o nome da empresa).
  if (CABECAS_DE_NOME.has(cabeca)) {
    const doResto = palpite(resto, kind).campo;
    return fraco(CAMPOS_DE_NOME[kind].includes(doResto) ? doResto : campoIgual(cabeca, kind));
  }
  if (CABECAS_GENERICAS.has(cabeca)) {
    const doResto = palpite(resto, kind).campo;
    return fraco(doResto !== IGNORAR && !CAMPOS_DE_NOME[kind].includes(doResto) ? doResto : null);
  }
  return fraco(palpite(cabeca, kind).campo);
}

/** O palpite para um cabeçalho como veio no arquivo: o preset da origem, "Dono - Campo" e, por fim, o nome. */
function palpiteDoCabecalho(header: string, kind: ImportKind, source: ImportSource): Palpite {
  const h = normalizar(header);
  if (!h) return FORA;
  const preset = PRESETS[source]?.[kind];
  if (preset && tem(preset, h)) return { campo: preset[h], forte: true };
  const partes = DONO_E_CAMPO.exec(header);
  // "Owner - Email" inteiro já é um nome conhecido ("owner email"): aí não se separa o dono do campo.
  if (partes && !campoIgual(h, kind)) {
    // "E-mail 1", "Organization 1" (Google Contatos): o número só conta as repetições.
    const esquerda = normalizar(partes[1]);
    const numerado = / \d+$/.test(esquerda);
    const dono = esquerda.replace(/ \d+$/, "");
    const campo = normalizar(partes[2]);
    if (campo && tem(DONOS, dono)) {
      const tipoDoDono = DONOS[dono];
      if (tipoDoDono === kind) return palpite(campo, kind);
      const noDono = palpite(campo, tipoDoDono);
      const daqui = DE_OUTRO_TIPO[kind]?.[tipoDoDono];
      if (daqui && tem(daqui, noDono.campo)) return { campo: daqui[noDono.campo], forte: noDono.forte };
      // "Organization 1 - Title", "Empresa - Cargo": o cargo da pessoa naquela empresa é do contato.
      if (kind === "contacts" && tipoDoDono === "companies" && palpite(campo, kind).campo === "title") return fraco("title");
      return FORA;
    }
    // Só no formato do Google, com o número: "Venda - Valor" é o valor da venda, e "Tarefa - Tipo", o tipo.
    if (numerado && ROTULO_DO_VALOR.has(campo)) return FORA;
    if (numerado && dono && O_VALOR.has(campo)) return palpite(dono, kind);
    if (campo && DONOS_DO_REGISTRO.has(dono)) {
      // Fora de Contatos, de quem cuida do registro só o e-mail serve. Em Contatos vale o campo
      // ("Responsável - Nome" é um nome): lá o responsável pode ser o próprio contato.
      return fraco(kind !== "contacts" ? (EH_EMAIL.test(campo) ? "owner_email" : null) : palpite(campo, kind).campo);
    }
  }
  return palpite(h, kind);
}

/**
 * Campo mais provável para um cabeçalho, ou IGNORAR. Preset da origem tem
 * prioridade. Em "Dono - Campo" ("Negócio - Valor", "Pessoa - Nome") vale o
 * campo, lido como o tipo do dono; em "E-mail 1 - Value" (com o número, o
 * formato do Google Contatos) vale o e-mail, e "E-mail 1 - Label" fica de fora.
 * Isso quando o cabeçalho inteiro não é um nome conhecido ("Owner - Email").
 * Depois, nesta ordem:
 * - o cabeçalho igual a um nome conhecido;
 * - o que cita o ID de outro registro, o nome de uma campanha ou uma pontuação fica de fora;
 * - "E-mail do responsável" é de quem cuida do registro (fora de Contatos);
 * - o que começa com um nome conhecido de mais de uma palavra ("Data de fechamento prevista");
 * - data ("Data do primeiro contato", "Último contato") só vai para campo de data;
 * - "X de Y" vale pelo X ("E-mail do contato" é e-mail, "Telefone da empresa" não é
 *   o nome da empresa); em "Nome de Y" e "Número de Y", o Y diz o campo;
 * - sem preposição, o nome conhecido em qualquer lugar do cabeçalho, primeiro
 *   nos campos que não dão nome a um registro ("Contato/Telefone" é telefone);
 *   com a palavra "nome", primeiro nos que dão ("Nome/Telefone" é o nome).
 */
export function adivinharCampo(header: string, kind: ImportKind, source: ImportSource = "csv"): string {
  return palpiteDoCabecalho(header, kind, source).campo;
}

/**
 * Mapeamento inicial de todas as colunas, um campo por coluna. Primeiro levam o
 * campo os cabeçalhos que são um nome conhecido inteiro, depois os parecidos:
 * com "ad_name" e "full_name" na mesma planilha, o nome é o "full_name".
 */
export function mapearColunas(headers: string[], kind: ImportKind, source: ImportSource = "csv"): Record<number, string> {
  const palpites = headers.map((h) => palpiteDoCabecalho(h, kind, source));
  const usado = new Set<string>();
  const mapa: Record<number, string> = {};
  for (const forte of [true, false]) {
    palpites.forEach((p, i) => {
      if (p.forte !== forte) return;
      if (p.campo === IGNORAR || usado.has(p.campo)) {
        mapa[i] = IGNORAR;
        return;
      }
      usado.add(p.campo);
      mapa[i] = p.campo;
    });
  }
  return mapa;
}

/* ---------- reconhecer a planilha pelas colunas ---------- */

/**
 * O que a plataforma entendeu de uma planilha só pelos nomes das colunas: o
 * tipo de registro e para onde vai cada coluna (IGNORAR = não reconhecida).
 * `source` vai no plano da importação e é sempre "csv" (ver `mapearComo`).
 */
export interface PlanilhaIdentificada {
  kind: ImportKind;
  source: ImportSource;
  mapping: Record<number, string>;
}

const TODOS_OS_TIPOS: readonly ImportKind[] = ["contacts", "companies", "deals", "activities"];
/** Colunas que fazem de uma planilha uma planilha de negócios. */
const SINAIS_DE_NEGOCIO: readonly string[] = ["stage", "value", "pipeline", "close_date"];
/** Colunas que pedem um contato para guardar (telefone fixo e nome não bastam: empresa também tem). */
const SINAIS_DE_PESSOA: readonly string[] = ["email", "whatsapp_phone", "first_name", "last_name", "title"];
const SINAIS_DE_EMPRESA: readonly string[] = ["domain", "industry", "size", "website"];
/** O cadastro de uma empresa: com ele a linha é uma empresa, mesmo com telefone ou e-mail. */
const CADASTRO_DE_EMPRESA = /(^| )(cnpj|inscricao estadual)( |$)/;
const CADASTRO_DE_PESSOA = /(^| )cpf( |$)/;
/** Cabeçalhos que só podem ser o nome de uma empresa. */
const NOME_SO_DE_EMPRESA = /^(razao social|nome fantasia)( |$)/;
/** Cabeçalhos que tanto podem ser o nome de uma pessoa quanto o título de um negócio. */
const NOMES_AMBIGUOS: readonly string[] = ["nome", "name", "nome completo", "full name"];
/** "Lead" e "Nome do lead": o contato, ou o título do negócio quando outra coluna já é o contato (Kommo). */
const NOMES_DE_LEAD: readonly string[] = ["lead", "nome do lead"];
/** Cabeçalhos que só podem ser o título do negócio. */
const TITULOS_DE_NEGOCIO: readonly string[] = [
  "titulo", "title", "deal name", "deal", "nome do negocio", "negocio", "oportunidade", "opportunity name", "nome da oportunidade", "titulo do negocio",
];
/** Cabeçalhos que citam um contato sem ser o nome de quem está na linha (planilha de atividades). */
const REFERENCIAS_A_CONTATO: readonly string[] = ["contato", "contact", "person", "lead"];
/** O que cada tipo precisa para a linha entrar (o servidor recusa a linha sem isso). */
const IDENTIFICADORES: Record<ImportKind, readonly string[]> = {
  contacts: ["name", "first_name", "email", "phone", "whatsapp_phone"],
  companies: ["name", "domain"],
  deals: ["title", "external_id", "contact_name"],
  activities: ["title"],
};
const TEXTO_SEM_IDENTIFICADOR: Record<ImportKind, string> = {
  contacts: "Marque pelo menos o nome, o e-mail ou o telefone.",
  companies: "Marque pelo menos o nome ou o domínio da empresa.",
  deals: "Marque pelo menos o título do negócio ou o nome do contato.",
  activities: "Marque pelo menos o título da atividade.",
};
/** O cabeçalho da coluna criada por `comTituloDoContato`. */
export const CABECALHO_TITULO_DO_CONTATO = "Título (nome do contato)";
/** Chaves que o sistema já usa dentro dos campos extras: a coluna com um desses nomes ganha `_2`. */
const CHAVES_RESERVADAS: readonly string[] = ["external_id", "channel", "channel_contact_id"];

const reconhecidas = (mapping: Record<number, string>) => Object.values(mapping).filter((c) => c !== IGNORAR).length;
const temCampo = (mapping: Record<number, string>, campos: readonly string[]) => Object.values(mapping).some((c) => campos.includes(c));
const colunaDe = (mapping: Record<number, string>, campo: string): number | null => {
  const achada = Object.entries(mapping).find(([, c]) => c === campo);
  return achada ? Number(achada[0]) : null;
};
/**
 * "Nome" ao lado de "Sobrenome" é o primeiro nome (lido como nome completo, o
 * segundo nome de "Ana Maria" se perderia). Vale também para o "Nome" que ficou
 * sem destino porque outra coluna pegou o nome completo antes.
 */
function ajustarContatos(headers: string[], mapping: Record<number, string>): Record<number, string> {
  if (colunaDe(mapping, "last_name") === null || colunaDe(mapping, "first_name") !== null) return mapping;
  const iNome = headers.findIndex((h, i) => ["nome", "name"].includes(normalizar(h)) && (mapping[i] === "name" || mapping[i] === IGNORAR));
  return iNome < 0 ? mapping : { ...mapping, [iNome]: "first_name" };
}

/**
 * Numa planilha de negócios, "Nome" pode ser o título do negócio ou o nome do
 * contato. É o contato quando há outra coluna que só pode ser o título, ou
 * quando a linha traz e-mail ou telefone (é uma lista de pessoas com etapa ou
 * valor). Nesse segundo caso o título sai do nome do contato (`comTituloDoContato`).
 * E o "Nome" que sobrou sem destino (o título veio antes) é o contato: a ordem
 * das colunas não muda o resultado. Com "Nome do lead" é o contrário: ele é o
 * contato, a não ser que outra coluna já seja o contato; aí ele é o título.
 */
function ajustarNegocios(headers: string[], mapping: Record<number, string>, source: ImportSource): Record<number, string> {
  const novo = { ...mapping };
  const cabecalho = (i: number) => normalizar(headers[i] ?? "");
  const ambiguo = (i: number) => NOMES_AMBIGUOS.includes(cabecalho(i));
  const lead = (i: number) => NOMES_DE_LEAD.includes(cabecalho(i));
  const iTitulo = colunaDe(novo, "title");
  if (iTitulo !== null && ambiguo(iTitulo)) {
    const temContato = colunaDe(novo, "contact_name") !== null;
    const iTituloForte = headers.findIndex((h, i) => i !== iTitulo && novo[i] === IGNORAR && TITULOS_DE_NEGOCIO.includes(normalizar(h)));
    if (iTituloForte >= 0) {
      novo[iTituloForte] = "title";
      novo[iTitulo] = temContato ? IGNORAR : "contact_name";
    } else if (!temContato && temCampo(novo, ["contact_email", "contact_phone"])) {
      novo[iTitulo] = "contact_name";
    }
  }
  if (colunaDe(novo, "contact_name") === null) {
    const iPessoa = headers.findIndex((_, i) => novo[i] === IGNORAR && ambiguo(i));
    if (iPessoa >= 0) novo[iPessoa] = "contact_name";
  }
  const iContato = colunaDe(novo, "contact_name");
  if (iContato !== null && colunaDe(novo, "title") === null) {
    if (lead(iContato)) {
      const iOutro = headers.findIndex((h, i) => i !== iContato && novo[i] === IGNORAR && adivinharCampo(h, "deals", source) === "contact_name");
      if (iOutro >= 0) {
        novo[iContato] = "title";
        novo[iOutro] = "contact_name";
      }
    } else {
      const iLead = headers.findIndex((_, i) => novo[i] === IGNORAR && lead(i));
      if (iLead >= 0) novo[iLead] = "title";
    }
  }
  return novo;
}

/**
 * A planilha lida como um tipo escolhido: o destino de cada coluna. A origem é
 * sempre "csv": ela não é mais perguntada, e os cabeçalhos próprios de cada CRM
 * (o "Orçamento" do Kommo, o "Label" do Pipedrive) já estão nos nomes gerais.
 * Uma origem deduzida de "Nome", "E-mail" e "Telefone" apontaria um CRM de onde
 * a planilha não veio.
 */
export function mapearComo(headers: string[], kind: ImportKind): PlanilhaIdentificada {
  const source: ImportSource = "csv";
  const mapping = mapearColunas(headers, kind, source);
  if (kind === "deals") return { kind, source, mapping: ajustarNegocios(headers, mapping, source) };
  if (kind === "contacts") return { kind, source, mapping: ajustarContatos(headers, mapping) };
  return { kind, source, mapping };
}

/**
 * O tipo da planilha, pelas colunas:
 * - com etapa, valor, funil ou data de fechamento, é Negócios (o contato e a
 *   empresa de cada linha entram junto). Não conta a coluna que também é de um
 *   contato ("Lifecycle stage", "Estágio no funil": o status dele);
 * - com tipo, título e data (ou "concluída"), sem o nome de uma pessoa, é Atividades;
 * - com CNPJ ou inscrição estadual, sem uma pessoa na linha (nome e sobrenome,
 *   cargo, CPF, ou nome ao lado da empresa), é Empresas;
 * - sem coluna que pede um contato (e-mail, celular, cargo, sobrenome) e com
 *   coluna de empresa (domínio, segmento, porte, site), ou só com o nome da
 *   empresa, ou reconhecendo mais colunas como empresa, é Empresas;
 * - senão, Contatos.
 * Se o tipo escolhido não tem a coluna que identifica a linha, vale o primeiro
 * que tem. `tipos` são os oferecidos na tela (no onboarding, sem Atividades).
 */
export function identificarPlanilha(headers: string[], tipos: readonly ImportKind[] = TODOS_OS_TIPOS): PlanilhaIdentificada {
  const oferecidos = tipos.length ? tipos : TODOS_OS_TIPOS;
  const pode = (k: ImportKind) => oferecidos.includes(k);
  const lida: Record<ImportKind, PlanilhaIdentificada> = {
    contacts: mapearComo(headers, "contacts"),
    companies: mapearComo(headers, "companies"),
    deals: mapearComo(headers, "deals"),
    activities: mapearComo(headers, "activities"),
  };
  const contatos = lida.contacts.mapping;
  const empresas = lida.companies.mapping;
  const h = headers.map(normalizar);
  // O palpite de Contatos para uma coluna, sem a regra de um campo por coluna.
  const comoContato = (i: number) => adivinharCampo(headers[i] ?? "", "contacts", lida.contacts.source);

  const sinalDeNegocio = Object.entries(lida.deals.mapping).some(
    ([i, campo]) => SINAIS_DE_NEGOCIO.includes(campo) && comoContato(Number(i)) === IGNORAR,
  );

  const iNome = colunaDe(contatos, "name");
  const nomeProprio = temCampo(contatos, ["first_name", "last_name"]);
  // Numa planilha de tarefas, "Contato" cita o contato e "Responsável - Nome" é de quem cuida da tarefa:
  // nenhum dos dois é o nome da pessoa da linha.
  const citaDono = (x: string) => x.split(" ").some((p) => DONOS_DO_REGISTRO.has(p));
  const nomeDePessoa = nomeProprio || (iNome !== null && !REFERENCIAS_A_CONTATO.includes(h[iNome] ?? "") && !citaDono(h[iNome] ?? ""));
  const atividades = lida.activities.mapping;
  const ehAtividade = temCampo(atividades, ["type"]) && temCampo(atividades, ["title"]) && temCampo(atividades, ["due_date", "completed"]) && !nomeDePessoa;

  const soDeEmpresa = (i: number) => NOME_SO_DE_EMPRESA.test(h[i] ?? "");
  const iEmpresaDoContato = colunaDe(contatos, "company");
  // "Nome" ao lado de "Empresa": uma pessoa numa empresa. "Nome" ao lado de "Razão social": os dois nomes da empresa.
  const pessoaNaEmpresa = iNome !== null && iEmpresaDoContato !== null && !soDeEmpresa(iEmpresaDoContato);
  const pessoaCerta = nomeProprio || temCampo(contatos, ["title"]) || h.some((x) => CADASTRO_DE_PESSOA.test(x)) || pessoaNaEmpresa;
  const cadastroDeEmpresa = h.some((x) => CADASTRO_DE_EMPRESA.test(x));
  const iNomeDaEmpresa = colunaDe(empresas, "name");
  const soONomeDaEmpresa = iNomeDaEmpresa !== null && iNome === null && !nomeProprio
    && (soDeEmpresa(iNomeDaEmpresa) || comoContato(iNomeDaEmpresa) === "company");
  const ehEmpresa = (cadastroDeEmpresa && !pessoaCerta)
    || (!temCampo(contatos, SINAIS_DE_PESSOA)
      && (temCampo(empresas, SINAIS_DE_EMPRESA) || soONomeDaEmpresa || reconhecidas(empresas) > reconhecidas(contatos)));

  let escolhido: ImportKind = pode("contacts") ? "contacts" : oferecidos[0];
  if (pode("deals") && sinalDeNegocio) escolhido = "deals";
  else if (pode("activities") && ehAtividade) escolhido = "activities";
  else if (pode("companies") && ehEmpresa) escolhido = "companies";

  const identifica = (k: ImportKind) => faltaIdentificador(k, lida[k].mapping) === null;
  if (!identifica(escolhido)) {
    const outro = TODOS_OS_TIPOS.find((k) => pode(k) && identifica(k));
    if (outro) escolhido = outro;
  }
  return lida[escolhido];
}

/**
 * O que falta para as linhas entrarem: a frase que a tela mostra no lugar do
 * botão, ou null quando alguma coluna que identifica o registro está marcada.
 * `mapping` é o que vai ser importado (coluna desmarcada = IGNORAR).
 */
export function faltaIdentificador(kind: ImportKind, mapping: Record<number, string>): string | null {
  return temCampo(mapping, IDENTIFICADORES[kind]) ? null : TEXTO_SEM_IDENTIFICADOR[kind];
}

/** A chave do campo extra de uma coluna: minúsculas, sem acento, com `_` no lugar do resto. */
export function chaveDoCampoExtra(header: string): string {
  return normalizar(header).replace(/ /g, "_") || "coluna";
}

/** O nome da coluna na tela: o cabeçalho, ou "Coluna 3" quando ele veio vazio. */
export function rotuloDaColuna(header: string, indice: number): string {
  return header.trim() || `Coluna ${indice + 1}`;
}

/**
 * O destino de cada coluna na tela das colunas: o campo reconhecido, ou o campo
 * extra com o nome da coluna (chaves repetidas, e as que o sistema já usa,
 * ganham `_2`, `_3`…). Atividades não têm campo extra: a coluna não
 * reconhecida fica IGNORAR.
 */
export function destinosDasColunas(headers: string[], kind: ImportKind, mapping: Record<number, string>): Record<number, string> {
  const usadas = new Set<string>(CHAVES_RESERVADAS);
  const destinos: Record<number, string> = {};
  headers.forEach((h, i) => {
    const campo = mapping[i] ?? IGNORAR;
    if (campo !== IGNORAR || kind === "activities") {
      destinos[i] = campo;
      return;
    }
    // Sem cabeçalho (ou só com símbolos), a chave sai do nome que a tela mostra: "Coluna 5" é `coluna_5`.
    const base = normalizar(h) ? chaveDoCampoExtra(h) : chaveDoCampoExtra(`Coluna ${i + 1}`);
    let chave = base;
    for (let n = 2; usadas.has(chave); n++) chave = `${base}_${n}`;
    usadas.add(chave);
    destinos[i] = `${CUSTOM_PREFIX}${chave}`;
  });
  return destinos;
}

/** O primeiro valor preenchido da coluna (entre as primeiras linhas), cortado para caber na lista. */
export function amostraDaColuna(rows: string[][], coluna: number, max = 40): string {
  for (const r of rows.slice(0, 50)) {
    const v = (r[coluna] ?? "").replace(/\s+/g, " ").trim();
    if (v) return v.length > max ? `${v.slice(0, max - 1).trimEnd()}…` : v;
  }
  return "";
}

/**
 * Negócios sem coluna de título, mas com o nome do contato: o título de cada
 * negócio passa a ser o nome do contato, numa coluna a mais no fim. Com título
 * (ou sem o nome do contato), devolve o que recebeu.
 */
export function comTituloDoContato(
  headers: string[], rows: string[][], mapping: Record<number, string>,
): { headers: string[]; rows: string[][]; mapping: Record<number, string> } {
  const iContato = colunaDe(mapping, "contact_name");
  if (iContato === null || colunaDe(mapping, "title") !== null) return { headers, rows, mapping };
  const nova = headers.length;
  return {
    headers: [...headers, CABECALHO_TITULO_DO_CONTATO],
    rows: rows.map((r) => {
      const linha = [...r];
      while (linha.length < nova) linha.push("");
      linha[nova] = r[iContato] ?? "";
      return linha;
    }),
    mapping: { ...mapping, [nova]: "title" },
  };
}

/** Linha do arquivo como objeto {campo: valor}. Colunas ignoradas ficam de fora; custom:<chave> vira custom_fields. */
export function linhaParaRegistro(headers: string[], mapping: Record<number, string>, row: string[]): Record<string, string> {
  const r: Record<string, string> = {};
  headers.forEach((_, i) => {
    const campo = mapping[i];
    if (!campo || campo === IGNORAR) return;
    const v = (row[i] ?? "").trim();
    if (v === "") return;
    r[campo] = v;
  });
  return r;
}

export function normalizarValor(v: string): number | null {
  const limpo = v.replace(/[^\d,.-]/g, "");
  if (!limpo) return null;
  // "1.234,56" (BR) vs "1,234.56" (EN): a última pontuação é o separador decimal.
  const ultimaVirgula = limpo.lastIndexOf(",");
  const ultimoPonto = limpo.lastIndexOf(".");
  let normalizado = limpo;
  if (ultimaVirgula > ultimoPonto) normalizado = limpo.replace(/\./g, "").replace(",", ".");
  else normalizado = limpo.replace(/,/g, "");
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : null;
}

/** dd/mm/aaaa, aaaa-mm-dd, ISO e "dd/mm/aaaa hh:mm" viram ISO. */
export function normalizarData(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  const br = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (br) {
    const ano = br[3].length === 2 ? `20${br[3]}` : br[3];
    const d = new Date(Date.UTC(Number(ano), Number(br[2]) - 1, Number(br[1]), Number(br[4] ?? 12), Number(br[5] ?? 0)));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function normalizarBooleano(v: string): boolean {
  return ["sim", "s", "yes", "y", "true", "1", "concluida", "concluído", "concluida", "done", "x"].includes(v.trim().toLowerCase());
}

/** Valores distintos de uma coluna (para o de/para de etapas). */
export function valoresDistintos(rows: string[][], coluna: number, limite = 50): string[] {
  const set = new Set<string>();
  for (const r of rows) {
    const v = (r[coluna] ?? "").trim();
    if (v) set.add(v);
    if (set.size >= limite) break;
  }
  return [...set];
}

/** Sugere a etapa do CRM para um nome vindo de fora: igual, contém, ou palavras-chave. */
export function sugerirEtapa(nomeOrigem: string, etapas: { id: string; name: string }[]): string | null {
  const n = normalizar(nomeOrigem);
  const exata = etapas.find((e) => normalizar(e.name) === n);
  if (exata) return exata.id;
  const contem = etapas.find((e) => n.includes(normalizar(e.name)) || normalizar(e.name).includes(n));
  if (contem) return contem.id;
  const grupos: [RegExp, string[]][] = [
    [/ganh|won|fech|closed won|venc/, ["fechamento", "ganho", "fechado"]],
    [/perd|lost|closed lost/, ["perdido", "perda"]],
    [/propost|proposal|orcament|quote/, ["proposta", "orcamento"]],
    [/negoc|negotiat/, ["negociacao"]],
    [/qualif|sql|mql|contato|contact/, ["qualificacao", "contato"]],
    [/lead|prospec|novo|new|inbox/, ["prospeccao", "lead", "novo"]],
  ];
  for (const [re, palavras] of grupos) {
    if (re.test(n)) {
      const alvo = etapas.find((e) => palavras.some((p) => normalizar(e.name).includes(p)));
      if (alvo) return alvo.id;
    }
  }
  return null;
}
