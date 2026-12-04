import { describe, expect, it } from "vitest";
import {
  CABECALHO_TITULO_DO_CONTATO, CUSTOM_PREFIX, IGNORAR, adivinharCampo, amostraDaColuna, chaveDoCampoExtra, comTituloDoContato, destinosDasColunas,
  faltaIdentificador, identificarPlanilha, mapearColunas, mapearComo, rotuloDaColuna, type ImportKind,
} from "./importacao";

const ONBOARDING: ImportKind[] = ["contacts", "companies", "deals"];
const campos = (headers: string[], tipos?: ImportKind[]) => {
  const r = identificarPlanilha(headers, tipos);
  return { kind: r.kind, source: r.source, destino: Object.fromEntries(headers.map((h, i) => [h, r.mapping[i]])) };
};

describe("identificarPlanilha: o tipo pelas colunas", () => {
  it("lista de pessoas é Contatos", () => {
    const r = campos(["Nome", "E-mail", "Celular", "Empresa", "Cargo", "Observações"]);
    expect(r.kind).toBe("contacts");
    expect(r.source).toBe("csv");
    expect(r.destino).toEqual({ Nome: "name", "E-mail": "email", Celular: "whatsapp_phone", Empresa: "company", Cargo: "title", "Observações": IGNORAR });
  });

  it("com etapa ou valor é Negócios, e o nome da pessoa vira o contato", () => {
    const r = campos(["Nome", "E-mail", "Telefone", "Empresa", "Etapa", "Valor"], ONBOARDING);
    expect(r.kind).toBe("deals");
    expect(r.destino).toEqual({ Nome: "contact_name", "E-mail": "contact_email", Telefone: "contact_phone", Empresa: "company", Etapa: "stage", Valor: "value" });
  });

  it("só o valor já basta para ser Negócios", () => {
    expect(campos(["Nome", "E-mail", "Valor do contrato"], ONBOARDING).kind).toBe("deals");
  });

  it("negócio com título próprio: Nome é o contato e Título é o título", () => {
    const r = campos(["Nome", "Título", "Valor", "Etapa do funil"], ONBOARDING);
    expect(r.kind).toBe("deals");
    expect(r.destino).toEqual({ Nome: "contact_name", "Título": "title", Valor: "value", "Etapa do funil": "stage" });
  });

  it("negócio sem dado de pessoa: Nome continua sendo o título", () => {
    const r = campos(["Nome", "Valor", "Etapa"], ONBOARDING);
    expect(r.kind).toBe("deals");
    expect(r.destino.Nome).toBe("title");
  });

  it("o status do contato do HubSpot (Lifecycle Stage) não faz a planilha virar Negócios", () => {
    const r = campos(["Record ID", "First Name", "Last Name", "Email", "Phone Number", "Mobile Phone Number", "Lifecycle Stage", "Contact owner"], ONBOARDING);
    expect(r.kind).toBe("contacts");
    // Os nomes gerais já reconhecem tudo: a origem fica genérica.
    expect(r.source).toBe("csv");
    expect(r.destino["Lifecycle Stage"]).toBe("status");
    expect(r.destino["Phone Number"]).toBe("phone");
    expect(r.destino["Mobile Phone Number"]).toBe("whatsapp_phone");
  });

  it("a exportação padrão de contatos do HubSpot, com Lead Status e Lifecycle Stage, é Contatos", () => {
    const r = campos(["Record ID", "First Name", "Last Name", "Email", "Phone Number", "Contact owner", "Lead Status", "Lifecycle Stage", "Create Date"], ONBOARDING);
    expect(r.kind).toBe("contacts");
    expect(r.destino).toEqual({
      "Record ID": "external_id", "First Name": "first_name", "Last Name": "last_name", Email: "email", "Phone Number": "phone",
      "Contact owner": "owner_email", "Lead Status": "status", "Lifecycle Stage": IGNORAR, "Create Date": "created_at",
    });
  });

  it("o estágio do lead (RD Station Marketing) é o status do contato, e não uma etapa de venda", () => {
    const r = campos(["Email", "Nome", "Cargo", "Empresa", "Telefone", "Celular", "Estágio no funil", "Lead Scoring", "Data da última conversão"], ONBOARDING);
    expect(r.kind).toBe("contacts");
    expect(r.destino["Estágio no funil"]).toBe("status");
    expect(r.destino["Data da última conversão"]).toBe(IGNORAR);
    expect(campos(["Nome", "Email", "Fase do lead"], ONBOARDING).kind).toBe("contacts");
  });

  it("lista de leads só com celular e etapa é Negócios, com o contato de cada linha", () => {
    const r = campos(["Nome", "Celular", "Etapa"], ONBOARDING);
    expect(r.kind).toBe("deals");
    expect(r.destino).toEqual({ Nome: "contact_name", Celular: "contact_phone", Etapa: "stage" });
    expect(campos(["Nome", "WhatsApp", "Valor"], ONBOARDING).destino.WhatsApp).toBe("contact_phone");
  });

  it("em Negócios a ordem das colunas não muda quem é o contato", () => {
    const a = campos(["Nome", "Título", "E-mail", "Valor"], ONBOARDING);
    const b = campos(["Título", "Nome", "E-mail", "Valor"], ONBOARDING);
    expect(a.destino).toEqual({ Nome: "contact_name", "Título": "title", "E-mail": "contact_email", Valor: "value" });
    expect(b.destino).toEqual(a.destino);
    expect(campos(["Título", "Nome", "Valor"], ONBOARDING).destino.Nome).toBe("contact_name");
    expect(campos(["Negócio", "Cliente", "Telefone", "Valor"], ONBOARDING).destino).toEqual({ "Negócio": "title", Cliente: "contact_name", Telefone: "contact_phone", Valor: "value" });
    // Com "Nome" e "Contato", cada um fica no seu lugar.
    expect(campos(["Nome", "Contato", "Valor", "Etapa"], ONBOARDING).destino).toEqual({ Nome: "title", Contato: "contact_name", Valor: "value", Etapa: "stage" });
  });

  it("\"Nome do lead\" é o contato, ou o título quando outra coluna já é o contato", () => {
    expect(campos(["Nome do lead", "Etapa", "Valor"], ONBOARDING).destino).toEqual({ "Nome do lead": "contact_name", Etapa: "stage", Valor: "value" });
    // Exportação do Kommo sem a coluna de orçamento (a origem fica genérica): o lead é o negócio.
    const kommo = campos(["Nome do lead", "Etapa", "Contato principal"], ONBOARDING);
    expect(kommo.source).toBe("csv");
    expect(kommo.destino).toEqual({ "Nome do lead": "title", Etapa: "stage", "Contato principal": "contact_name" });
    expect(campos(["Contato", "Lead", "Valor"], ONBOARDING).destino).toEqual({ Contato: "contact_name", Lead: "title", Valor: "value" });
    // Primeiro nome e sobrenome numa planilha de negócios: o contato é o primeiro nome.
    expect(campos(["Primeiro nome", "Sobrenome", "Etapa"], ONBOARDING).destino["Primeiro nome"]).toBe("contact_name");
  });

  it("exportação do Pipedrive em português (Negócio - Título, Pessoa - Nome) é lida pelo campo", () => {
    const negocios = campos(
      ["Negócio - ID", "Negócio - Título", "Negócio - Valor", "Negócio - Etapa", "Negócio - Funil", "Negócio - Pessoa de contato", "Negócio - Organização", "Pessoa - ID", "Pessoa - E-mail"],
      ONBOARDING,
    );
    expect(negocios.kind).toBe("deals");
    expect(negocios.destino).toEqual({
      "Negócio - ID": "external_id", "Negócio - Título": "title", "Negócio - Valor": "value", "Negócio - Etapa": "stage", "Negócio - Funil": "pipeline",
      "Negócio - Pessoa de contato": "contact_name", "Negócio - Organização": "company", "Pessoa - ID": IGNORAR, "Pessoa - E-mail": "contact_email",
    });
    const pessoas = campos(["Pessoa - ID", "Pessoa - Nome", "Pessoa - Organização", "Pessoa - E-mail", "Pessoa - Telefone"], ONBOARDING);
    expect(pessoas.kind).toBe("contacts");
    expect(pessoas.destino).toEqual({
      "Pessoa - ID": "external_id", "Pessoa - Nome": "name", "Pessoa - Organização": "company", "Pessoa - E-mail": "email", "Pessoa - Telefone": "phone",
    });
    expect(campos(["Deal - Title", "Deal - Value", "Person - Name", "Organization - Name"], ONBOARDING).destino).toEqual({
      "Deal - Title": "title", "Deal - Value": "value", "Person - Name": "contact_name", "Organization - Name": "company",
    });
  });

  it("exportação de negócios do Pipedrive é Negócios", () => {
    const r = campos(["ID", "Title", "Value", "Currency", "Status", "Stage", "Pipeline", "Person", "Organization", "Owner", "Expected close date"], ONBOARDING);
    expect(r.kind).toBe("deals");
    expect(r.destino.Title).toBe("title");
    expect(r.destino.Person).toBe("contact_name");
    expect(r.destino["Expected close date"]).toBe("close_date");
  });

  it("sem coluna de pessoa e com coluna de empresa é Empresas", () => {
    expect(campos(["Empresa", "Telefone", "Site"], ONBOARDING).kind).toBe("companies");
    expect(campos(["Nome", "Telefone", "Site", "Segmento"], ONBOARDING).kind).toBe("companies");
    expect(campos(["Razão social", "CNPJ", "Cidade"], ONBOARDING).kind).toBe("companies");
    expect(campos(["Empresa"], ONBOARDING).kind).toBe("companies");
    // Só o nome da empresa e um telefone: sem isso, cada linha viraria um contato chamado "Contato".
    expect(campos(["Empresa", "Telefone"], ONBOARDING).kind).toBe("companies");
  });

  it("com CNPJ a linha é uma empresa, mesmo com telefone ou e-mail", () => {
    const a = campos(["Razão social", "CNPJ", "Telefone"], ONBOARDING);
    expect(a.kind).toBe("companies");
    expect(a.destino).toEqual({ "Razão social": "name", CNPJ: IGNORAR, Telefone: IGNORAR });
    const b = campos(["Nome fantasia", "CNPJ", "E-mail", "Site"], ONBOARDING);
    expect(b.kind).toBe("companies");
    expect(b.destino["Nome fantasia"]).toBe("name");
    expect(campos(["CNPJ", "Razão Social", "Nome Fantasia", "Telefone", "Município", "UF", "CNAE"], ONBOARDING).kind).toBe("companies");
    // "Nome" ao lado de "Razão social" são os dois nomes da empresa (exportação do Agendor).
    expect(campos(["Nome", "Razão social", "CNPJ", "Telefone"], ONBOARDING).kind).toBe("companies");
  });

  it("com CNPJ e uma pessoa na linha, continua sendo Contatos", () => {
    // Nome ao lado de Empresa: uma pessoa numa empresa.
    const r = campos(["Nome", "E-mail", "Telefone", "Empresa", "CNPJ"], ONBOARDING);
    expect(r.kind).toBe("contacts");
    expect(r.destino.Empresa).toBe("company");
    expect(campos(["Empresa", "CNPJ", "Contato", "Telefone", "E-mail"], ONBOARDING).kind).toBe("contacts");
    // Lista de pessoas e empresas juntas (CPF/CNPJ) e lista com cargo.
    expect(campos(["Nome", "CPF/CNPJ", "Telefone"], ONBOARDING).kind).toBe("contacts");
    expect(campos(["Nome", "Cargo", "CNPJ", "E-mail"], ONBOARDING).kind).toBe("contacts");
    // Sem CNPJ, a razão social ao lado do nome e do e-mail é a empresa do contato.
    const c = campos(["Nome", "E-mail", "Razão social"], ONBOARDING);
    expect(c.kind).toBe("contacts");
    expect(c.destino["Razão social"]).toBe("company");
  });

  it("nome com telefone, e-mail ou celular é Contatos, mesmo com site", () => {
    expect(campos(["Nome", "Telefone"], ONBOARDING).kind).toBe("contacts");
    expect(campos(["Nome", "Celular"], ONBOARDING).kind).toBe("contacts");
    expect(campos(["Nome", "E-mail", "Site"], ONBOARDING).kind).toBe("contacts");
    expect(campos(["Nome"], ONBOARDING).kind).toBe("contacts");
  });

  it("Atividades só quando o tipo é oferecido e a planilha não é de pessoas", () => {
    const atividade = ["Tipo", "Assunto", "Data", "Concluída", "E-mail do contato"];
    expect(campos(atividade).kind).toBe("activities");
    expect(campos(atividade, ONBOARDING).kind).toBe("contacts");
    // "Tipo" e "Data de cadastro" numa lista de pessoas não fazem dela uma lista de atividades.
    expect(campos(["Nome", "E-mail", "Tipo", "Título", "Data de cadastro"]).kind).toBe("contacts");
    // O nome de quem cuida da tarefa não é a pessoa da linha.
    for (const responsavel of ["Responsável - Nome", "Nome do responsável", "Responsável"]) {
      const tarefas = campos(["Tipo", "Assunto", "Data", responsavel, "E-mail do contato"]);
      expect(tarefas.kind).toBe("activities");
      expect(tarefas.destino).toMatchObject({ Tipo: "type", Assunto: "title", Data: "due_date", "E-mail do contato": "contact_email" });
    }
  });

  it("planilha sem nada reconhecido cai em Contatos, com tudo ignorado", () => {
    const r = campos(["Coluna A", "Coluna B"], ONBOARDING);
    expect(r.kind).toBe("contacts");
    expect(Object.values(r.destino)).toEqual([IGNORAR, IGNORAR]);
    expect(identificarPlanilha(["", "  "], ONBOARDING).kind).toBe("contacts");
  });

  it("sem tipos oferecidos, valem todos", () => {
    expect(identificarPlanilha(["Tipo", "Assunto", "Data", "Concluída"], []).kind).toBe("activities");
    expect(identificarPlanilha(["Nome", "E-mail"], []).kind).toBe("contacts");
  });

  it("\"Nome\" ao lado de \"Sobrenome\" é o primeiro nome", () => {
    const r = campos(["ID", "Nome", "Sobrenome", "E-mail", "Telefone"], ONBOARDING);
    expect(r.source).toBe("csv");
    expect(r.destino).toEqual({ ID: "external_id", Nome: "first_name", Sobrenome: "last_name", "E-mail": "email", Telefone: "phone" });
    // Com outra coluna de nome ao lado (o título do lead, no Bitrix), o "Nome" continua sendo o primeiro nome.
    expect(campos(["Nome do lead", "Nome", "Sobrenome"], ONBOARDING).destino).toEqual({ "Nome do lead": IGNORAR, Nome: "first_name", Sobrenome: "last_name" });
    expect(campos(["Nome completo", "Nome", "Sobrenome"], ONBOARDING).destino).toEqual({ "Nome completo": "name", Nome: "first_name", Sobrenome: "last_name" });
    expect(campos(["Nome", "E-mail"], ONBOARDING).destino.Nome).toBe("name");
  });
});

describe("mapearComo: a origem não é mais perguntada", () => {
  it("toda planilha entra como CSV, e os cabeçalhos próprios de cada CRM estão nos nomes gerais", () => {
    // "Nome", "E-mail" e "Telefone" estão em vários presets: a planilha mais comum não é de CRM nenhum.
    const comum = mapearComo(["Nome", "E-mail", "Telefone"], "contacts");
    expect(comum.source).toBe("csv");
    expect(comum.mapping).toEqual({ 0: "name", 1: "email", 2: "phone" });
    // Pipedrive (pessoas): "Label" e "Add time".
    const pipedrive = mapearComo(["ID", "Name", "Email", "Phone", "Organization", "Owner", "Label", "Add time"], "contacts");
    expect(pipedrive.source).toBe("csv");
    expect(pipedrive.mapping).toEqual({ 0: "external_id", 1: "name", 2: "email", 3: "phone", 4: "company", 5: "owner_email", 6: "tags", 7: "created_at" });
    // Salesforce (contas): "Account ID" e "Employees".
    expect(mapearComo(["Account ID", "Account Name", "Website", "Industry", "Employees"], "companies").mapping).toEqual({
      0: "external_id", 1: "name", 2: "website", 3: "industry", 4: "size",
    });
    // Uma coluna mal reconhecida não muda o resto.
    expect(mapearComo(["Nome", "Email", "Fase do lead"], "contacts").mapping).toEqual({ 0: "name", 1: "email", 2: "status" });
    expect(mapearComo(["Name", "Address", "Owner"], "companies").mapping).toEqual({ 0: "name", 1: IGNORAR, 2: "owner_email" });
  });

  it("cabeçalho com nome de propriedade do JavaScript não quebra a leitura", () => {
    expect(adivinharCampo("constructor", "contacts", "hubspot")).toBe(IGNORAR);
    expect(adivinharCampo("constructor - toString", "deals")).toBe(IGNORAR);
    expect(identificarPlanilha(["constructor", "toString", "Nome"], ONBOARDING).mapping).toEqual({ 0: IGNORAR, 1: IGNORAR, 2: "name" });
  });

  it("exportação do Kommo: o orçamento é o valor, o lead é o negócio e o contato principal é o contato", () => {
    const headers = ["ID", "Nome do lead", "Orçamento", "Etapa", "Funil", "Contato principal", "Empresa", "Responsável"];
    const r = identificarPlanilha(headers, ["contacts", "companies", "deals"]);
    expect(r.kind).toBe("deals");
    expect(r.source).toBe("csv");
    expect(r.mapping).toEqual({ 0: "external_id", 1: "title", 2: "value", 3: "stage", 4: "pipeline", 5: "contact_name", 6: "company", 7: "owner_email" });
    // Sem a coluna "Nome do lead", o orçamento continua sendo o valor.
    expect(mapearComo(["ID", "Título", "Empresa", "Contato principal", "Orçamento", "Etapa"], "deals").mapping[4]).toBe("value");
  });

  it("mapearComo lê a mesma planilha como o tipo que a pessoa escolheu", () => {
    const headers = ["Nome", "E-mail", "Telefone", "Empresa", "Etapa", "Valor"];
    const comoContatos = mapearComo(headers, "contacts");
    expect(comoContatos.kind).toBe("contacts");
    expect(comoContatos.mapping).toEqual({ 0: "name", 1: "email", 2: "phone", 3: "company", 4: IGNORAR, 5: IGNORAR });
    expect(mapearComo(headers, "companies").mapping[3]).toBe(IGNORAR);
  });
});

describe("mapearColunas: primeiro o cabeçalho que é o nome do campo, depois o parecido", () => {
  it("leads do Meta: o nome é o full_name, e não o nome do anúncio", () => {
    const headers = ["id", "created_time", "ad_id", "ad_name", "adset_id", "adset_name", "campaign_id", "campaign_name", "form_id", "form_name", "is_organic", "platform", "full_name", "phone_number", "email", "city"];
    const r = identificarPlanilha(headers, ONBOARDING);
    expect(r.kind).toBe("contacts");
    const destino = Object.fromEntries(headers.map((h, i) => [h, r.mapping[i]]));
    expect(destino).toMatchObject({ id: "external_id", created_time: "created_at", full_name: "name", phone_number: "phone", email: "email" });
    for (const h of ["ad_id", "ad_name", "adset_id", "adset_name", "campaign_id", "campaign_name", "form_id", "form_name", "is_organic", "platform", "city"]) {
      expect(destino[h]).toBe(IGNORAR);
    }
    // Sem a coluna do nome, o nome do anúncio continua de fora.
    expect(mapearColunas(["ad_name", "campaign_name", "phone_number"], "contacts")).toEqual({ 0: IGNORAR, 1: IGNORAR, 2: "phone" });
    expect(mapearColunas(["Nome da campanha", "Nome do anúncio", "Nome do formulário", "nome_completo"], "contacts")).toEqual({ 0: IGNORAR, 1: IGNORAR, 2: IGNORAR, 3: "name" });
  });

  it("a coluna parecida não toma o campo da coluna com o nome certo, venha antes ou depois", () => {
    expect(mapearColunas(["Nome social", "Nome"], "contacts")).toEqual({ 0: IGNORAR, 1: "name" });
    expect(mapearColunas(["Melhor e-mail", "E-mail"], "contacts")).toEqual({ 0: IGNORAR, 1: "email" });
    expect(mapearColunas(["E-mail", "Melhor e-mail"], "contacts")).toEqual({ 0: "email", 1: IGNORAR });
    // Dois cabeçalhos certos para o mesmo campo: vale o primeiro.
    expect(mapearColunas(["Name", "Nome"], "contacts")).toEqual({ 0: "name", 1: IGNORAR });
  });

  it("Google Contatos: o e-mail e o telefone estão em \"- Value\", e \"- Label\" fica de fora", () => {
    const headers = ["First Name", "Middle Name", "Last Name", "Organization Name", "Organization Title", "Labels", "E-mail 1 - Label", "E-mail 1 - Value", "Phone 1 - Label", "Phone 1 - Value"];
    const r = identificarPlanilha(headers, ONBOARDING);
    expect(r.kind).toBe("contacts");
    const destino = Object.fromEntries(headers.map((h, i) => [h, r.mapping[i]]));
    expect(destino).toMatchObject({
      "First Name": "first_name", "Last Name": "last_name", "Organization Name": "company", "Organization Title": "title", Labels: "tags",
      "E-mail 1 - Label": IGNORAR, "E-mail 1 - Value": "email", "Phone 1 - Label": IGNORAR, "Phone 1 - Value": "phone",
    });
    // O formato antigo, com "- Type" e a empresa em "Organization 1 - Name".
    expect(mapearColunas(["Name", "E-mail 1 - Type", "E-mail 1 - Value", "Phone 1 - Type", "Phone 1 - Value", "Organization 1 - Name"], "contacts")).toEqual({
      0: "name", 1: IGNORAR, 2: "email", 3: IGNORAR, 4: "phone", 5: "company",
    });
    // "Negócio - Valor" do Pipedrive continua sendo o valor do negócio.
    expect(adivinharCampo("Negócio - Valor", "deals")).toBe("value");
    // No formato antigo, o cargo vem em "Organization 1 - Title".
    expect(adivinharCampo("Organization 1 - Title", "contacts")).toBe("title");
    expect(adivinharCampo("Organization 1 - Title", "deals")).toBe(IGNORAR);
  });

  it("\"- Valor\" e \"- Tipo\" só são do Google Contatos quando o nome antes deles tem número", () => {
    for (const h of ["Venda - Valor", "Negociação - Valor", "Proposta - Valor", "Cliente - Valor"]) {
      expect(adivinharCampo(h, "deals")).toBe("value");
    }
    const negocios = ["Negociação - Nome", "Negociação - Valor", "Negociação - Etapa", "Contato - Nome"];
    expect(identificarPlanilha(negocios, ONBOARDING)).toMatchObject({ kind: "deals", mapping: { 1: "value", 2: "stage", 3: "contact_name" } });
    expect(adivinharCampo("Tarefa - Tipo", "activities")).toBe("type");
    expect(identificarPlanilha(["Tarefa - Tipo", "Tarefa - Assunto", "Tarefa - Data", "E-mail do contato"]).kind).toBe("activities");
    // Com o número, continua sendo o formato do Google.
    expect(adivinharCampo("E-mail 2 - Type", "contacts")).toBe(IGNORAR);
    expect(adivinharCampo("Phone 2 - Value", "contacts")).toBe("phone");
  });
});

describe("o que a tela das colunas usa", () => {
  it("faltaIdentificador diz o que marcar, por tipo", () => {
    expect(faltaIdentificador("contacts", { 0: "company", 1: IGNORAR })).toBe("Marque pelo menos o nome, o e-mail ou o telefone.");
    expect(faltaIdentificador("contacts", { 0: "phone" })).toBeNull();
    expect(faltaIdentificador("companies", { 0: "industry" })).toBe("Marque pelo menos o nome ou o domínio da empresa.");
    expect(faltaIdentificador("deals", { 0: "value", 1: "stage" })).toBe("Marque pelo menos o título do negócio ou o nome do contato.");
    expect(faltaIdentificador("deals", { 0: "contact_name" })).toBeNull();
    expect(faltaIdentificador("activities", { 0: "type" })).toBe("Marque pelo menos o título da atividade.");
  });

  it("coluna não reconhecida vira campo extra com o nome dela, sem acento e sem repetir a chave", () => {
    expect(chaveDoCampoExtra("Observações do cliente")).toBe("observacoes_do_cliente");
    expect(chaveDoCampoExtra("***")).toBe("coluna");
    const headers = ["Nome", "Observações", "observacoes", "Outra"];
    const destinos = destinosDasColunas(headers, "contacts", { 0: "name", 1: IGNORAR, 2: IGNORAR, 3: IGNORAR });
    expect(destinos).toEqual({ 0: "name", 1: `${CUSTOM_PREFIX}observacoes`, 2: `${CUSTOM_PREFIX}observacoes_2`, 3: `${CUSTOM_PREFIX}outra` });
  });

  it("a chave do campo extra não cai nas que o sistema já usa", () => {
    const destinos = destinosDasColunas(["Channel", "Código externo", "channel"], "contacts", { 0: IGNORAR, 1: IGNORAR, 2: IGNORAR });
    expect(destinos).toEqual({ 0: `${CUSTOM_PREFIX}channel_2`, 1: `${CUSTOM_PREFIX}codigo_externo`, 2: `${CUSTOM_PREFIX}channel_3` });
    // O ID de origem escrito de outro jeito é reconhecido, e não vira campo extra.
    expect(adivinharCampo("External ID", "contacts")).toBe("external_id");
    expect(adivinharCampo("ID externo", "deals")).toBe("external_id");
  });

  it("coluna sem cabeçalho aparece como \"Coluna N\"", () => {
    expect(rotuloDaColuna("  Nome ", 0)).toBe("Nome");
    expect(rotuloDaColuna("", 2)).toBe("Coluna 3");
    expect(rotuloDaColuna("   ", 0)).toBe("Coluna 1");
    // A chave sai do nome que a tela mostra: a "Coluna 5" não vira o campo "coluna 2".
    expect(destinosDasColunas(["Nome", "", "E-mail", "Tel", " ", "***"], "contacts", { 0: "name", 1: IGNORAR, 2: "email", 3: "phone", 4: IGNORAR, 5: IGNORAR })).toEqual({
      0: "name", 1: `${CUSTOM_PREFIX}coluna_2`, 2: "email", 3: "phone", 4: `${CUSTOM_PREFIX}coluna_5`, 5: `${CUSTOM_PREFIX}coluna_6`,
    });
  });

  it("atividades não têm campo extra", () => {
    expect(destinosDasColunas(["Título", "Sala"], "activities", { 0: "title", 1: IGNORAR })).toEqual({ 0: "title", 1: IGNORAR });
  });

  it("amostraDaColuna traz o primeiro valor preenchido, cortado", () => {
    const rows = [["", "x"], ["  Ana   Souza  ", "y"], ["Bia", "z"]];
    expect(amostraDaColuna(rows, 0)).toBe("Ana Souza");
    expect(amostraDaColuna([["a".repeat(60)]], 0, 10)).toBe(`${"a".repeat(9)}…`);
    expect(amostraDaColuna([[""], [""]], 0)).toBe("");
  });

  it("comTituloDoContato dá ao negócio sem título o nome do contato", () => {
    const headers = ["Nome", "Valor"];
    const rows = [["Ana Souza", "100"], ["Bia", "200"], ["", "300"]];
    const r = comTituloDoContato(headers, rows, { 0: "contact_name", 1: "value" });
    expect(r.headers).toEqual(["Nome", "Valor", CABECALHO_TITULO_DO_CONTATO]);
    expect(r.rows).toEqual([["Ana Souza", "100", "Ana Souza"], ["Bia", "200", "Bia"], ["", "300", ""]]);
    expect(r.mapping).toEqual({ 0: "contact_name", 1: "value", 2: "title" });
    // A entrada não muda.
    expect(headers).toEqual(["Nome", "Valor"]);
    expect(rows[0]).toEqual(["Ana Souza", "100"]);
  });

  it("comTituloDoContato não mexe quando já há título, ou quando não há contato", () => {
    const entrada = { headers: ["Título", "Contato"], rows: [["Venda", "Ana"]], mapping: { 0: "title", 1: "contact_name" } };
    expect(comTituloDoContato(entrada.headers, entrada.rows, entrada.mapping)).toEqual(entrada);
    const semContato = { headers: ["Valor"], rows: [["1"]], mapping: { 0: "value" } };
    expect(comTituloDoContato(semContato.headers, semContato.rows, semContato.mapping)).toEqual(semContato);
    // Linha mais curta que o cabeçalho: completa antes de pôr a coluna nova.
    const curta = comTituloDoContato(["Nome", "Valor"], [["Ana"]], { 0: "contact_name", 1: "value" });
    expect(curta.rows).toEqual([["Ana", "", "Ana"]]);
  });
});

describe("adivinharCampo: o que o cabeçalho diz", () => {
  it("em \"X de Y\" vale o X, e não uma palavra solta no fim", () => {
    expect(adivinharCampo("E-mail do contato", "contacts")).toBe("email");
    expect(adivinharCampo("Origem do lead", "contacts")).toBe("source");
    expect(adivinharCampo("Status do lead", "contacts")).toBe("status");
    expect(adivinharCampo("Empresa do contato", "contacts")).toBe("company");
    expect(adivinharCampo("Etapa do funil", "deals")).toBe("stage");
    expect(adivinharCampo("Valor do contrato", "deals")).toBe("value");
    expect(adivinharCampo("Responsável pelo negócio", "deals")).toBe("owner_email");
    expect(adivinharCampo("E-mail do contato", "activities")).toBe("contact_email");
    // O X que este tipo não tem fica de fora: nada de empresa chamada "(11) 3333-0000".
    expect(adivinharCampo("Telefone da empresa", "companies")).toBe(IGNORAR);
    expect(adivinharCampo("CNPJ da empresa", "contacts")).toBe(IGNORAR);
    expect(adivinharCampo("Cargo do contato", "deals")).toBe(IGNORAR);
    expect(adivinharCampo("Tipo de contato", "contacts")).toBe(IGNORAR);
    expect(adivinharCampo("Código do cliente", "contacts")).toBe(IGNORAR);
  });

  it("em \"Nome de Y\" e \"Número de Y\", o Y diz o campo", () => {
    expect(adivinharCampo("Nome do lead", "contacts")).toBe("name");
    expect(adivinharCampo("Nome do cliente", "contacts")).toBe("name");
    expect(adivinharCampo("Nome do cliente", "deals")).toBe("contact_name");
    expect(adivinharCampo("Nome da empresa", "deals")).toBe("company");
    expect(adivinharCampo("Nome da conta", "contacts")).toBe("company");
    expect(adivinharCampo("Nome da oportunidade", "deals")).toBe("title");
    // Sem saber de quem é o nome, continua sendo o nome do registro.
    expect(adivinharCampo("Nome do aluno", "contacts")).toBe("name");
    expect(adivinharCampo("Número de telefone", "contacts")).toBe("phone");
    expect(adivinharCampo("Endereço de e-mail", "contacts")).toBe("email");
    expect(adivinharCampo("Número de funcionários", "companies")).toBe("size");
    expect(adivinharCampo("Link do site", "companies")).toBe("website");
    // "Número do contato" não é o nome de ninguém.
    expect(adivinharCampo("Número do contato", "contacts")).toBe(IGNORAR);
    expect(adivinharCampo("Número do pedido", "deals")).toBe(IGNORAR);
  });

  it("o ID de outro registro não vira o ID da linha", () => {
    expect(adivinharCampo("ID", "contacts")).toBe("external_id");
    expect(adivinharCampo("ID do contato", "contacts")).toBe("external_id");
    expect(adivinharCampo("ID da empresa", "contacts")).toBe(IGNORAR);
    expect(adivinharCampo("ID do contato", "deals")).toBe(IGNORAR);
    expect(adivinharCampo("ID do negócio", "companies")).toBe(IGNORAR);
    expect(adivinharCampo("Company ID", "contacts")).toBe(IGNORAR);
    expect(adivinharCampo("Pipeline ID", "deals")).toBe(IGNORAR);
    const r = identificarPlanilha(["ID do contato", "ID", "Título", "Valor"], ONBOARDING);
    expect(r.mapping).toEqual({ 0: IGNORAR, 1: "external_id", 2: "title", 3: "value" });
  });

  it("data só vai para campo de data", () => {
    expect(adivinharCampo("Data do primeiro contato", "deals")).toBe(IGNORAR);
    expect(adivinharCampo("Data do último contato", "contacts")).toBe(IGNORAR);
    expect(adivinharCampo("Último contato", "deals")).toBe(IGNORAR);
    expect(adivinharCampo("Last activity date", "contacts")).toBe(IGNORAR);
    expect(adivinharCampo("Data de criação", "contacts")).toBe("created_at");
    expect(adivinharCampo("Data de fechamento prevista", "deals")).toBe("close_date");
    expect(adivinharCampo("Data prevista de fechamento", "deals")).toBe("close_date");
    expect(adivinharCampo("Data da atividade", "activities")).toBe("due_date");
    // "Primeiro nome" e "Último nome" são nomes, não datas.
    expect(adivinharCampo("Primeiro nome", "contacts")).toBe("first_name");
    expect(adivinharCampo("Último nome", "contacts")).toBe("last_name");
    expect(adivinharCampo("Last Name", "contacts")).toBe("last_name");
  });

  it("nome conhecido de mais de uma palavra no começo, e só palavra inteira conta", () => {
    expect(adivinharCampo("Telefone celular 2", "contacts")).toBe("whatsapp_phone");
    expect(adivinharCampo("Mobile Phone Number", "contacts")).toBe("whatsapp_phone");
    expect(adivinharCampo("Identidade", "contacts")).toBe(IGNORAR);
    expect(adivinharCampo("Cliente desde", "contacts")).toBe(IGNORAR);
  });

  it("o e-mail de quem cuida do registro não é o e-mail do contato", () => {
    expect(adivinharCampo("E-mail do responsável", "companies")).toBe("owner_email");
    expect(adivinharCampo("Responsável - E-mail", "companies")).toBe("owner_email");
    expect(adivinharCampo("E-mail do vendedor", "deals")).toBe("owner_email");
    expect(adivinharCampo("Nome do responsável", "deals")).toBe(IGNORAR);
    expect(adivinharCampo("Nome do vendedor", "companies")).toBe(IGNORAR);
    expect(adivinharCampo("Telefone do vendedor", "deals")).toBe(IGNORAR);
    // Atividades: o responsável não toma o lugar do e-mail do contato.
    expect(mapearColunas(["Tipo", "Assunto", "Data", "E-mail do responsável", "E-mail do contato"], "activities")).toEqual({
      0: "type", 1: "title", 2: "due_date", 3: "owner_email", 4: "contact_email",
    });
    // Numa lista de contatos, "responsável" pode ser o próprio contato: fica como sempre foi.
    expect(adivinharCampo("E-mail do responsável", "contacts")).toBe("email");
    expect(adivinharCampo("Nome do responsável", "contacts")).toBe("name");
    const escola = ["Aluno", "Responsável - Nome", "Responsável - Telefone", "Responsável - E-mail"];
    expect(identificarPlanilha(escola, ONBOARDING)).toMatchObject({ kind: "contacts", mapping: { 0: IGNORAR, 1: "name", 2: "phone", 3: "email" } });
    // Com a coluna do nome na planilha, vale ela, venha antes ou depois.
    expect(mapearColunas(["Vendedor - Nome", "Nome", "E-mail"], "contacts")).toEqual({ 0: IGNORAR, 1: "name", 2: "email" });
    // "Owner - Email" inteiro é um nome conhecido do responsável, em todos os tipos.
    for (const k of ["contacts", "companies", "deals", "activities"] as const) expect(adivinharCampo("Owner - Email", k)).toBe("owner_email");
    // Fora de Contatos, o nome de quem cuida do registro fica de fora, com ou sem "do".
    expect(adivinharCampo("Responsável - Nome", "deals")).toBe(IGNORAR);
    expect(adivinharCampo("Owner name", "deals")).toBe(IGNORAR);
    expect(adivinharCampo("Nome vendedor", "companies")).toBe(IGNORAR);
    // "Responsável pelo negócio" continua sendo o responsável.
    expect(adivinharCampo("Responsável pelo negócio", "deals")).toBe("owner_email");
  });

  it("sem preposição, um telefone ou um e-mail no cabeçalho vence o nome", () => {
    expect(adivinharCampo("Contato/Telefone", "contacts")).toBe("phone");
    expect(adivinharCampo("Contato (WhatsApp)", "contacts")).toBe("whatsapp_phone");
    expect(adivinharCampo("Email contato", "contacts")).toBe("email");
    expect(adivinharCampo("Lead owner", "contacts")).toBe("owner_email");
    expect(adivinharCampo("Company size", "companies")).toBe("size");
    // Uma pontuação não é o nome de ninguém.
    expect(adivinharCampo("Lead score", "contacts")).toBe(IGNORAR);
    expect(adivinharCampo("Lead Scoring", "contacts")).toBe(IGNORAR);
    // O funil de onde o lead veio é a origem dele, e não faz da lista uma lista de negócios.
    expect(identificarPlanilha(["Nome", "Email", "Funil de origem"], ONBOARDING)).toMatchObject({ kind: "contacts", mapping: { 2: "source" } });
  });

  it("com a palavra \"nome\", a coluna que junta o nome e o contato continua sendo o nome", () => {
    // Lida como e-mail ou telefone, "Ana ana@x.com" faria o servidor recusar a linha.
    for (const h of ["Nome e e-mail", "Nome/Telefone", "Telefone/Nome", "Nome e telefone", "Nome + WhatsApp"]) {
      expect(adivinharCampo(h, "contacts")).toBe("name");
    }
    expect(adivinharCampo("Nome social", "contacts")).toBe("name");
  });

  it("sem preposição, continua valendo o nome em qualquer lugar", () => {
    expect(adivinharCampo("Melhor e-mail", "contacts")).toBe("email");
    expect(adivinharCampo("Email pessoal", "contacts")).toBe("email");
    expect(adivinharCampo("Valor total", "deals")).toBe("value");
    expect(adivinharCampo("Contatos", "deals")).toBe("contact_name");
    // Como antes deste ajuste: "Deal status" numa planilha de atividades.
    expect(adivinharCampo("Deal status", "activities")).toBe("completed");
  });
});
