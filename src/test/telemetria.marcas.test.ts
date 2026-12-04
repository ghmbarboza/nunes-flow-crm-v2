import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import * as ts from "typescript";
import { describe, expect, it } from "vitest";

/* As marcas da telemetria da Viver de IA nas telas: `data-via-event` dá nome aos botões das
   ações principais, e `data-via-mask` tira o rótulo dos cliques nas listas de pessoas. Lê o
   JSX de verdade (com o compilador do TypeScript), para conferir também quem está dentro de quem. */

const raiz = resolve(__dirname, "../..");

/** Cada nome, no arquivo do botão que faz a ação. */
const EVENTOS: Record<string, string> = {
  salvar_negocio: "src/components/deals/DealFormDialog.tsx",
  marcar_ganho: "src/components/deals/NegocioCompleto.tsx",
  marcar_perdido: "src/components/deals/NegocioCompleto.tsx",
  enviar_mensagem: "src/components/whatsapp/MessagePanel.tsx",
  anotar: "src/components/whatsapp/MessagePanel.tsx",
  assumir_conversa: "src/components/whatsapp/MessagePanel.tsx",
  devolver_para_ia: "src/components/whatsapp/MessagePanel.tsx",
  enviar_modelo: "src/components/whatsapp/SendTemplateDialog.tsx",
  agendar_mensagem: "src/components/contacts/ScheduleMessageDialog.tsx",
  salvar_contato: "src/components/contacts/ContactFormDialog.tsx",
  salvar_atividade: "src/components/activities/ActivityFormDialog.tsx",
  salvar_compromisso: "src/pages/AgendaPage.tsx",
  importar_planilha: "src/components/importacao/ImportadorPlanilha.tsx",
  importar_produtos: "src/components/products/ProductImportDialog.tsx",
};

/** As telas com nome, telefone ou e-mail de pessoas, com quantas listas mascaradas cada uma tem. */
const MASCARAS: Record<string, number> = {
  "src/components/activities/ActivitiesTable.tsx": 1,
  // O Seu dia do assistente: as linhas (clientes e negócios) e o vínculo do cartão de tarefa.
  "src/components/assistente/seuDia/CartaoTarefa.tsx": 1,
  "src/components/assistente/seuDia/SecaoSeuDia.tsx": 1,
  "src/components/companies/CompaniesTable.tsx": 1,
  "src/components/companies/CompanyDrawer.tsx": 2,
  "src/components/contacts/ContactDrawer.tsx": 2,
  "src/components/contacts/ContactsTable.tsx": 1,
  "src/components/contacts/DuplicatesDialog.tsx": 1,
  "src/components/contacts/MergeContactsDialog.tsx": 1,
  // O motivo da pontuação pode trazer o nome que a empresa deu à regra.
  "src/components/contacts/PontuacaoDoContato.tsx": 1,
  "src/components/dashboard/NpsCard.tsx": 1,
  "src/components/dashboard/SlaCard.tsx": 2,
  "src/components/deals/DealsKanban.tsx": 1,
  "src/components/deals/DealsList.tsx": 1,
  // O negócio completo: a linha do contato no topo, a coluna de dados e, na Visão geral,
  // as sugestões e as próximas tarefas (os títulos podem ter nome de gente).
  "src/components/deals/negocio/DadosDoNegocio.tsx": 1,
  "src/components/deals/negocio/TopoDoNegocio.tsx": 1,
  "src/components/deals/negocio/VisaoGeral.tsx": 2,
  "src/components/email/EnrollDialog.tsx": 1,
  // O cartão da meta: a linha do responsável (nome de pessoa) e do período.
  "src/components/metas/CartaoDaMeta.tsx": 1,
  // As conversas no follow-up (Configurações > Automações > Cadências): nomes de contatos.
  "src/components/settings/FollowupExecucoes.tsx": 1,
  "src/components/settings/TeamSettings.tsx": 1,
  // A Tabela do "Atendimento agora" (nomes da equipe) e a lista de conversas da janela.
  "src/components/team/AgentLoadPanel.tsx": 2,
  // A Tabela do kit repassa a máscara de quem a usa ao corpo da tabela e à lista do celular.
  "src/components/via/Tabela.tsx": 2,
  "src/components/whatsapp/ConversationList.tsx": 1,
  "src/components/whatsapp/LinkContactDialog.tsx": 1,
  "src/components/whatsapp/MessagePanel.tsx": 2,
  "src/pages/AgendaPage.tsx": 1,
  "src/pages/ContactDetailPage.tsx": 2,
  "src/pages/InboxPage.tsx": 2,
  "src/pages/VozPage.tsx": 2,
};

interface Evento {
  arquivo: string;
  nomes: string[];
  /** O valor não é texto fixo (nem a escolha entre dois textos fixos). */
  variavel: boolean;
  dentroDeMascara: boolean;
}

function arquivosTsx(pasta: string): string[] {
  return readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) return arquivosTsx(caminho);
    return item.name.endsWith(".tsx") && !item.name.includes(".test.") ? [caminho] : [];
  });
}

function atributo(elemento: ts.JsxOpeningLikeElement, nome: string): ts.JsxAttribute | undefined {
  return elemento.attributes.properties.find(
    (a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === nome,
  );
}

/** Os textos fixos do atributo, ou `null` se o valor puder ser qualquer coisa. */
function textosFixos(a: ts.JsxAttribute): string[] | null {
  const valor = a.initializer;
  if (valor && ts.isStringLiteral(valor)) return [valor.text];
  const expr = valor && ts.isJsxExpression(valor) ? valor.expression : undefined;
  if (expr && ts.isConditionalExpression(expr) && ts.isStringLiteral(expr.whenTrue) && ts.isStringLiteral(expr.whenFalse)) {
    return [expr.whenTrue.text, expr.whenFalse.text];
  }
  return null;
}

function lerMarcas() {
  const eventos: Evento[] = [];
  const mascaras = new Map<string, number>();
  for (const caminho of arquivosTsx(resolve(raiz, "src"))) {
    const texto = readFileSync(caminho, "utf8");
    if (!texto.includes("data-via-")) continue;
    const arquivo = relative(raiz, caminho);
    const fonte = ts.createSourceFile(caminho, texto, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visitar = (no: ts.Node, dentroDeMascara: boolean): void => {
      const abertura = ts.isJsxElement(no) ? no.openingElement : ts.isJsxSelfClosingElement(no) ? no : null;
      let mascarado = dentroDeMascara;
      if (abertura) {
        const evento = atributo(abertura, "data-via-event");
        if (evento) {
          const nomes = textosFixos(evento);
          eventos.push({ arquivo, nomes: nomes ?? [], variavel: nomes === null, dentroDeMascara });
        }
        if (atributo(abertura, "data-via-mask")) {
          mascaras.set(arquivo, (mascaras.get(arquivo) ?? 0) + 1);
          mascarado = true;
        }
      }
      ts.forEachChild(no, (filho) => visitar(filho, mascarado));
    };
    visitar(fonte, false);
  }
  return { eventos, mascaras };
}

const { eventos, mascaras } = lerMarcas();

describe("telemetria: as marcas nas telas", () => {
  it("todo data-via-event é texto fixo, em minúsculas e _", () => {
    expect(eventos.filter((e) => e.variavel)).toEqual([]);
    for (const nome of eventos.flatMap((e) => e.nomes)) expect(nome).toMatch(/^[a-z]+(?:_[a-z]+)*$/);
  });

  it("os 14 nomes estão nos botões das ações principais, uma vez cada", () => {
    const achados = eventos.flatMap((e) => e.nomes.map((nome) => [nome, e.arquivo] as const));
    expect(achados.map(([nome]) => nome).sort()).toEqual(Object.keys(EVENTOS).sort());
    for (const [nome, arquivo] of achados) expect(arquivo).toBe(EVENTOS[nome]);
  });

  it("nenhum data-via-mask envolve um botão com data-via-event: o nome do clique sumiria", () => {
    expect(eventos.filter((e) => e.dentroDeMascara)).toEqual([]);
  });

  it("as listas, cards e tabelas com pessoas continuam mascarados, cada um no seu lugar", () => {
    // Máscara nova entra aqui também, para a conta continuar fechando.
    expect(Object.fromEntries(mascaras)).toEqual(MASCARAS);
  });
});
