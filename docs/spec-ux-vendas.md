# Spec: banho de UX, PR 2: Vendas

Perguntas mandadas ao Pedro em 19/11, às 16:55; "ok" às 19:25, com as 4 recomendações. Branch `feat/ux-vendas`. Só front: sem function e sem migration. A PR 1 (moldura e Dashboard, #53) fez o kit que esta usa.

## Decisões

1. **Contatos:** Grupos e Tags saem das abas e vão para o "Mais ações", com Importar, Exportar e Verificar duplicatas. A tela abre na lista, com o status à vista e quantos contatos tem cada um. Grupos e Tags abrem no lugar da lista, com "Voltar para os contatos"; a vista fica no endereço (`?vista=grupos`), e o "voltar" do navegador volta para a lista.
2. **Negócios:** o filtro de responsável vale no Kanban e na Lista; etapa e status seguem só na Lista. A vista e os filtros ficam no endereço (`?vista=lista&responsavel=<id>&etapa=<id>&status=won`): recarregar mantém, e mudar filtro não cria passo no "voltar".
3. **Agenda:** a reunião mostra só a próxima ação (Confirmar; depois de confirmada, Realizada). O resto vai no "...", e Cancelar pede confirmação. **Tarefas:** seletor à vista com Pendentes, Concluídas e Todas, com a contagem, abrindo em Pendentes.
4. **Avisos de sucesso:** sai quando o resultado aparece na hora; fica quando não aparece. Erro fica sempre. Depois de salvar numa janela, a lista destaca a linha nova ou mudada e rola até ela; se o filtro esconde, aí sim avisa (tabela no fim).

## Premissas

- 6 telas (Negócios, Contatos, Empresas, Tarefas, Agenda e Produtos), a ficha do contato e as janelas delas.
- Cabeçalho novo (`Pagina` + `CabecalhoDaTela`), seletor à vista no lugar das abas, controles de 40 px.
- Uma tabela só (`Tabela`, do kit) para Contatos, Empresas, Produtos, Tarefas e a Lista de negócios; abaixo de 900 px ela vira lista.
- Telemetria: os `data-via-event` ficam nos mesmos botões, e toda lista de pessoas segue com `data-via-mask`, também no celular. O `<Tabela data-via-mask>` conta como a máscara do arquivo: a conta de `src/test/telemetria.marcas.test.ts` não muda por tela.
- O "+" das colunas do Kanban fica com 3:1 ou mais no ícone.
- Textos: pt-BR, curtos, sem travessão, sem jargão ("Owner" vira "Responsável"; "Email" vira "E-mail").

## Contratos (fundação)

```ts
// src/components/via/useMidia.ts: true quando a consulta casa; sem matchMedia, false.
export function useMidia(consulta: string): boolean;
// src/components/via/Tabela.tsx
export const CONSULTA_DO_CELULAR = "(max-width: 899px)";
export type ColunaDaTabela<T> = {
  id: string; titulo: string; tituloOculto?: boolean;
  celula: (linha: T) => ReactNode;
  numero?: boolean;                  // à direita, algarismos de mesma largura
  principal?: boolean;               // a do nome: vira o botão que abre a linha
  esconderAbaixoDe?: 1280 | 1440;    // a informação continua na ficha
  interativa?: boolean;              // clique na célula não abre a linha
};
export type PropsTabela<T> = {
  rotulo: string; linhas: readonly T[]; chave: (linha: T) => string;
  colunas: readonly ColunaDaTabela<T>[];
  carregando?: boolean; vazio: ReactNode;
  aoAbrir?: (linha: T) => void;
  acoes?: (linha: T) => ReactNode;   // o MenuDaLinha; no mouse aparece no hover e no foco
  celular: { inicio?: (l: T) => ReactNode; titulo: (l: T) => ReactNode; detalhe?: (l: T) => ReactNode; lado?: (l: T) => ReactNode };
  atributosDaLinha?: (linha: T) => Record<string, string | undefined>;  // data-testid etc., no <tr> e no <li>
  apagada?: (linha: T) => boolean;   // tarefa concluída
  destaque?: string | null;          // chave da linha que acabou de ser salva
  "data-via-mask"?: boolean; testId?: string;
};
export function Tabela<T>(p: PropsTabela<T>): JSX.Element;
// src/components/via/destaque.ts (exportados pelo kit)
export const CLASSE_DE_DESTAQUE: string;               // o mesmo brilho para cartão e item fora da Tabela; vai em elemento sem animação própria
export function rolarAteDestaque(el: Element | null): void;  // sem animação quando a pessoa pede menos movimento
// src/components/listas/
export function MenuDaLinha(p: { rotulo: string; testId?: string; children: ReactNode }): JSX.Element;
export function MaisAcoes(p: { children: ReactNode; testId?: string }): JSX.Element;
export function BuscaDaLista(p: { id: string; rotulo: string; placeholder: string; valor: string; aoMudar: (v: string) => void; testId?: string }): JSX.Element; // "/" foca; Esc limpa
export const FILTRO: string; export const ICONE_DO_FILTRO: string;  // filtros.ts (o Dashboard passa a usar)
// src/components/via/CabecalhoDaTela.tsx: prop nova
testIdTitulo?: string;                                  // data-testid do h1 (a ficha do contato)
// src/hooks/useFiltrosNaUrl.ts: o padrão não aparece no endereço; preserva os outros parâmetros e o state.
export function useFiltrosNaUrl<K extends string>(
  padroes: Readonly<Record<K, string>>,
  opcoes?: { historico?: "push" | "replace"; validos?: Partial<Record<K, readonly string[]>> },  // fora dos válidos vale o padrão
): [Record<K, string>, (parcial: Partial<Record<K, string>>, daVez?: { historico?: "push" | "replace"; state?: unknown }) => void];
// src/hooks/useResultadoNaLista.ts: decide quando a consulta recarrega depois do `desde` (ou em 4 s):
// visível, destaque por 2,4 s; escondido, toast.success(aviso). Dois salvos seguidos: os dois são decididos.
export type Salvo = { id: string; criado: boolean; desde: number };   // desde = Date.now() de antes de gravar
export function useResultadoNaLista<T>(o: {
  todos: readonly T[] | undefined;          // sem os filtros da tela
  versao: number;                           // o dataUpdatedAt da consulta de `todos`
  visiveis: readonly T[];
  chave: (r: T) => string;
  avisoSeEscondido: (r: T | null, s: Salvo) => string;   // null: o salvo nem está em `todos`
}): { marcar: (s: Salvo) => void; destaque: string | null };
// Janelas de formulário (prop nova, opcional): com ela, a janela não dá aviso de sucesso; quem abriu decide.
aoSalvar?: (salvo: Salvo) => void;
// src/lib/reunioes.ts
export type AcaoDaReuniao = "confirmar" | "realizada" | "remarcar" | "nao_veio" | "cancelar";
export const ROTULO_DA_ACAO: Record<AcaoDaReuniao, string>;
export const ESTADO_DA_ACAO: Record<Exclude<AcaoDaReuniao, "remarcar">, AppointmentStatus>;
export function jaPassou(fim: string, agora?: Date): boolean;
export function acaoPrincipal(status: AppointmentStatus, passou: boolean): "confirmar" | "realizada" | null;  // agendada que já passou: Realizada
export function outrasAcoes(status: AppointmentStatus, passou: boolean): AcaoDaReuniao[];
```

## Regras de tela (valem para as 4 partes)

- Raiz: `<AppShell><Pagina>` (Negócios com `largura="ampla"`). `CabecalhoDaTela` com `titulo`, `resumo` (contagem, nunca instrução), no máximo 2 botões em `acoes` (`MaisAcoes` e a principal, `Botao` com `Plus`) e os filtros como filhos. Conteúdo em `<div data-entrada style={{ "--via-ordem": 2 }}>`.
- Filtros: `BuscaDaLista`; `Segmentado` com `total`; `Select` com `FILTRO` e ícone `ICONE_DO_FILTRO`. Rótulos de filtro dizem a escolha ("Toda a equipe", "Todos os tipos").
- Lista: `Tabela`, vazio com `EstadoVazio` (`filtrado` com "Limpar filtros" quando há filtro), ações da linha em `MenuDaLinha`, status com `Estado` (a cor reforça o texto), data curta ("12 de nov."), valor com `numero`.
- Excluir: a confirmação de hoje continua, sem aviso de sucesso.
- Janelas: a comprida rola por dentro no celular (`max-h-[90dvh] overflow-y-auto`), e o botão de salvar fica alcançável em 390×844. O que é gravado não muda.
- Os testids que a e2e e os testes usam continuam. Teste que dependia de aviso tirado passa a conferir o resultado na tela.
- Cada comportamento novo tem teste que falha sem ele.

## Avisos de sucesso (36)

Sai: `DealsList` (excluído), `DealActivitiesSection` (atividade excluída), `NegocioCompleto` (ganho, perdido e reaberto, se a janela segue aberta mostrando o estado), `TagsPanel` (criada; removida, com o "os contatos ficam" na confirmação), `GroupsPanel` (criado; excluído, idem), `ContactsTable`, `ContactTimeline` (atualizada, excluída), `ScheduledMessagesCard`, `ContactDetailPage` (anotação salva), `ContactMemoryCard` (se o estado confirmado aparece), `ActivitiesTable`, `CompaniesTable`, `ProductsTable`, `AgendaPage` (mudança de estado).
Sai pelo `aoSalvar` (a lista destaca; escondido, avisa): `DealFormDialog`, `ContactFormDialog`, `CompanyFormDialog`, `ProductFormDialog`, `ActivityFormDialog`, quando abertas pelas telas de lista. Abertas de outro lugar, seguem avisando.
Fica: exportação de contatos, importação de contatos e de produtos, `ScheduleMessageDialog` (mensagem agendada), `MergeContactsDialog`, `DealQualification` (nada muda na tela). Agenda: "Reunião marcada para <dia>." só quando a data cai fora da semana na tela; dentro, a linha é destacada.

## Partes (rodam em paralelo; nenhum arquivo em duas partes)

**A. Contatos.** `src/pages/ContactsPage.tsx`, `ContactDetailPage.tsx`, `src/components/contacts/**`, `e2e/contacts.spec.ts` (e `e2e/analise.spec.ts` só se o aviso do `ContactMemoryCard` sair).
- [x] Cabeçalho "Contatos", resumo "N contatos", "Mais ações" com os 5 itens da decisão 1 e "Novo contato" (`contact-new`).
- [x] Busca (`contact-search`) e status à vista com a contagem; "Limpar filtros" no vazio filtrado.
- [x] Tabela: pessoa (avatar, nome e e-mail), telefone, empresa, status, score com barra, tags (ponto e nome, até 2 e "+N"), criado (some abaixo de 1440); `contact-row`, `data-contact-name`, `contact-row-actions`, `contact-action-edit`, `contact-action-delete`.
- [x] Grupos e Tags pelo menu, com "Voltar para os contatos" e `?vista=`; o "voltar" do navegador volta para a lista.
- [x] Ficha do contato e gaveta no padrão novo (cabeçalho, 4 ações em botões de contorno que quebram linha no celular); `contact-ver-ficha`, `contact-detail-nome`, `contact-nova-*` continuam.

**B. Negócios.** `src/pages/DealsPage.tsx`, `DealDetailPage.tsx`, `src/components/deals/**`, `e2e/deals.spec.ts`.
- [x] Cabeçalho "Negócios", resumo "N em aberto · R$ X" (do funil e do filtro), seletor de funil (`deals-funil`) e "Novo negócio" (`deal-new`).
- [x] Seletor à vista Kanban e Lista; filtro de responsável nas duas ("Toda a equipe" primeiro, a pessoa logada logo depois, com "(você)"); etapa e status só na Lista; tudo no endereço pelo `useFiltrosNaUrl`. Etapa que não é do funil aberto vale como "todas".
- [x] Kanban: "+" de cada coluna com 3:1; cartão novo ou mudado destacado e à vista; no celular, uma coluna por vez, com encaixe ao rolar. `kanban-column`, `deal-card` continuam.
- [x] Lista na `Tabela` (`deal-row`), com "Responsável" no lugar de "Owner".

**C. Empresas e Produtos.** `src/pages/CompaniesPage.tsx`, `ProductsPage.tsx`, `src/components/companies/**`, `src/components/products/**`, `e2e/produtos-servicos.spec.ts`.
- [x] Empresas: cabeçalho, resumo "N empresas", busca com "/", "Nova empresa" (`company-new`), tabela (`company-row`) com nome e domínio, setor, tamanho e responsável.
- [x] Produtos: cabeçalho "Produtos e serviços", "Mais ações" com Importar, "Novo item" (`product-new`), busca, status à vista, tipo em `Select` (`product-kind-filter`), tabela com preço, estoque, em negociação e vendidos (`product-kind-cell`, `product-stock`).

**D. Tarefas e Agenda.** `src/pages/TasksPage.tsx`, `AgendaPage.tsx`, `src/components/activities/**`, `e2e/agenda.spec.ts`, `e2e/atividades-demo.spec.ts`.
- [x] Tarefas: resumo "N pendentes · M atrasadas"; seletor Pendentes, Concluídas e Todas com contagem, abrindo em Pendentes; tipo e ordem em `Select`; tabela com a caixa de concluir (interativa), título, vínculo, prazo (atrasada em `Estado` de atenção) e tipo quando "Todos os tipos". `task-new` continua.
- [x] Agenda: cabeçalho com "Nova reunião" (`agenda-new`) e "Configurar agenda"; semana com ‹ › e Hoje (`agenda-week`); cada reunião com `Estado`, a próxima ação e o "..." (`agenda-mais`) com o resto; Cancelar (`agenda-cancel`) abre a confirmação (`agenda-cancel-confirmar`). `salvar_compromisso` continua no botão de salvar.

**Fundação (sessão principal, antes das partes):** os contratos acima, com testes; `MASCARAS` ganha `src/components/via/Tabela.tsx: 2`; `e2e/_auditoria.spec.ts` trata `aria-checked="true"` como já ativo; `DashboardPage` importa `FILTRO` de `listas/filtros.ts`.

## Ajustes depois da revisão (19/11)

Quatro revisores, um por parte, e um corretor. O que mudou em relação ao texto acima:
- Agenda: reunião "Marcada" que já terminou mostra "Realizada" à vista, e "Não veio" sobe no menu (`acaoPrincipal(status, passou)`). A janela lê e grava o início no horário de Brasília, como a lista; quem está em outro fuso vê a dica "No horário de Brasília.". Um relógio de 1 minuto vira a ação quando a reunião termina com a tela aberta.
- Negócios: o resumo descreve o que está na tela (Kanban: os em aberto dos cartões; Lista: "N em aberto", "N ganhos" ou "N perdidos" das linhas). O "Editar" de dentro do negócio completo também não avisa (o resultado aparece ali). Criar com o filtro de responsável já vem com esse responsável (`defaultOwnerId`).
- Tarefas: o tipo é filtrado no servidor, como antes; a situação, na tela. O `aoSalvar` da janela de atividade passa também o tipo gravado (`(salvo, tipo)`), para o aviso dizer "Tarefa" ou "Atividade".
- Data curta única em `src/lib/format.ts` (`dataCurta`): "12 de nov." no ano de hoje e "15 de jan. de 2027" em outro ano, pelo dia de Brasília.
- Produtos: "Em negociação" e "Vendidos" sempre à vista; quem sai abaixo de 1280 é o "Tipo". A janela diz "item".

## Fora do escopo

Paginação das listas; arrastar cartão no celular; redesenho da janela do negócio; Atendimento, Análises e Configurações (próximas PRs).
