import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, ArrowUpDown, Copy, Download, Plus, Tags, Upload, UsersRound } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Botao, CabecalhoDaTela, Pagina, Segmentado } from "@/components/via";
import { BuscaDaLista } from "@/components/listas/BuscaDaLista";
import { FILTRO, ICONE_DO_FILTRO } from "@/components/listas/filtros";
import { MaisAcoes } from "@/components/listas/MaisAcoes";
import { ErrorState } from "@/components/ErrorState";
import { ContactsTable } from "@/components/contacts/ContactsTable";
import { ContactDrawer } from "@/components/contacts/ContactDrawer";
import { ContactFormDialog } from "@/components/contacts/ContactFormDialog";
import { ContactImportDialog } from "@/components/contacts/ContactImportDialog";
import { DuplicatesDialog } from "@/components/contacts/DuplicatesDialog";
import { TagsPanel } from "@/components/contacts/TagsPanel";
import { GroupsPanel } from "@/components/contacts/GroupsPanel";
import { contagemDeContatos, ordenarPorPontuacao } from "@/components/contacts/contato";
import { CONTACT_STATUS_LABEL, useContacts, type Contact, type ContactStatus } from "@/hooks/useContacts";
import { useFiltrosNaUrl } from "@/hooks/useFiltrosNaUrl";
import { useResultadoNaLista, type Salvo } from "@/hooks/useResultadoNaLista";
import { downloadCsv, toCsv } from "@/lib/csv";
import { ORDEM_POR_PONTUACAO } from "@/lib/pontuacao";

const TODOS = "todos";
type FiltroDeStatus = typeof TODOS | ContactStatus;
const STATUSES = Object.keys(CONTACT_STATUS_LABEL) as ContactStatus[];

/**
 * Grupos e Tags saíram das abas: são gestão, não filtro. Abrem pelo "Mais ações" no
 * lugar da lista, e a vista fica no endereço (`?vista=grupos`) para o "voltar" do
 * navegador voltar à lista.
 */
type Vista = "lista" | "grupos" | "tags";
/**
 * A ordem da lista também fica no endereço: o antigo /lead-scoring abre
 * `?ordem=pontuacao`. "Mais recentes" é a ordem em que os contatos chegam do banco.
 */
type OrdemDaLista = "recentes" | typeof ORDEM_POR_PONTUACAO;
const PADROES = { vista: "lista", ordem: "recentes" } as const satisfies { vista: Vista; ordem: OrdemDaLista };
const OPCOES = {
  validos: {
    vista: ["lista", "grupos", "tags"] as const,
    ordem: ["recentes", ORDEM_POR_PONTUACAO] as const,
  },
};
const OPCOES_DE_ORDEM: readonly { valor: OrdemDaLista; rotulo: string }[] = [
  { valor: "recentes", rotulo: "Mais recentes" },
  { valor: ORDEM_POR_PONTUACAO, rotulo: "Maior pontuação" },
];
const TITULO: Record<Vista, string> = { lista: "Contatos", grupos: "Grupos de contatos", tags: "Tags" };

/** A ordem da animação de entrada (não confundir com a ordem da lista). */
const entrada = (n: number) => ({ "--via-ordem": n }) as CSSProperties;
const ID_DA_BUSCA = "busca-contatos";
const chave = (c: Contact) => c.id;

/** Quem saiu da lista pelo menu volta com o "voltar" do navegador; quem chegou pelo link, não. */
function veioDaLista(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as { daLista?: unknown }).daLista === true;
}

function avisoSeEscondido(registro: Contact | null, salvo: Salvo): string {
  if (!registro) return salvo.criado ? "Contato criado." : "Contato salvo.";
  return salvo.criado
    ? "Contato criado. Ele não aparece com o filtro de agora."
    : "Contato salvo. Ele saiu do filtro de agora.";
}

export default function ContactsPage() {
  const { data: contacts, isLoading, error, dataUpdatedAt } = useContacts();
  const [{ vista: vistaNaUrl, ordem: ordemNaUrl }, mudar] = useFiltrosNaUrl(PADROES, OPCOES);
  const vista = vistaNaUrl as Vista;
  const ordem = ordemNaUrl as OrdemDaLista;
  const location = useLocation();
  const navigate = useNavigate();

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<FiltroDeStatus>(TODOS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);
  const [novoGrupo, setNovoGrupo] = useState(false);
  // Quem volta para a lista pelo botão continua de onde parou: na busca.
  const focarBusca = useRef(false);

  useEffect(() => {
    if (vista !== "lista" || !focarBusca.current) return;
    focarBusca.current = false;
    document.getElementById(ID_DA_BUSCA)?.focus();
  }, [vista]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (contacts ?? []).filter((contact) => {
      if (status !== TODOS && contact.status !== status) return false;
      if (!term) return true;

      const haystack = [
        contact.first_name,
        contact.last_name,
        contact.email,
        contact.phone,
        contact.whatsapp_phone,
        contact.company?.name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [contacts, search, status]);

  // A lista na ordem escolhida. O useContacts lê os 1.000 mais recentes: a pontuação ordena só esses.
  const ordenados = useMemo(
    () => (ordem === ORDEM_POR_PONTUACAO ? ordenarPorPontuacao(filtered) : filtered),
    [filtered, ordem],
  );

  // A contagem de cada status é sobre todos os contatos: a busca não muda os números do seletor.
  const porStatus = useMemo(() => {
    const total = Object.fromEntries(STATUSES.map((st) => [st, 0])) as Record<ContactStatus, number>;
    for (const c of contacts ?? []) total[c.status] += 1;
    return total;
  }, [contacts]);
  const total = contacts?.length ?? 0;

  const opcoesDeStatus = useMemo(
    () => [
      { valor: TODOS as FiltroDeStatus, rotulo: "Todos", total },
      ...STATUSES.map((st) => ({ valor: st as FiltroDeStatus, rotulo: CONTACT_STATUS_LABEL[st], total: porStatus[st] })),
    ],
    [porStatus, total],
  );

  const { marcar, destaque } = useResultadoNaLista({
    todos: contacts,
    versao: dataUpdatedAt,
    visiveis: ordenados,
    chave,
    avisoSeEscondido,
  });

  const filtrado = search.trim() !== "" || status !== TODOS;
  const limparFiltros = useCallback(() => {
    setSearch("");
    setStatus(TODOS);
  }, []);

  const abrirVista = (destino: Exclude<Vista, "lista">) => {
    // Da lista, um passo novo no histórico; de Grupos para Tags, troca no lugar: o "voltar" segue indo para a lista.
    if (vista === "lista") mudar({ vista: destino }, { historico: "push", state: { daLista: true } });
    else mudar({ vista: destino });
  };

  const voltarParaLista = () => {
    focarBusca.current = true;
    if (veioDaLista(location.state)) navigate(-1);
    else mudar({ vista: "lista" });
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (contact: Contact) => {
    setEditing(contact);
    setFormOpen(true);
    setSelectedId(null);
  };

  const handleExport = () => {
    if (ordenados.length === 0) {
      toast.error("Não há contatos para exportar com o filtro atual.");
      return;
    }
    downloadCsv(
      "contatos.csv",
      toCsv(
        ["Nome", "Sobrenome", "E-mail", "Telefone", "WhatsApp", "Cargo", "Empresa", "Status", "Pontuação", "Origem", "Tags"],
        ordenados.map((c) => [
          c.first_name,
          c.last_name,
          c.email,
          c.phone,
          c.whatsapp_phone,
          c.title,
          c.company?.name,
          CONTACT_STATUS_LABEL[c.status],
          c.lead_score,
          c.source,
          c.contact_tags.map((ct) => ct.tag?.name).filter(Boolean).join(", "),
        ]),
      ),
    );
    // O arquivo vai para a pasta de downloads, fora da tela: aqui o aviso fica.
    toast.success(ordenados.length === 1 ? "1 contato exportado." : `${ordenados.length.toLocaleString("pt-BR")} contatos exportados.`);
  };

  return (
    <AppShell>
      <Pagina>
        {/* Acima do título, como o "Contatos" da ficha. A margem negativa igual ao recuo do
            botão alinha o ícone com o título. */}
        {vista !== "lista" ? (
          <Botao
            variante="discreto"
            tamanho="compacto"
            icone={<ArrowLeft size={18} strokeWidth={1.5} />}
            onClick={voltarParaLista}
            className="-ml-[var(--via-esp-4)] justify-self-start"
            data-testid="contacts-voltar"
          >
            Voltar para os contatos
          </Botao>
        ) : null}
        <CabecalhoDaTela
          titulo={TITULO[vista]}
          resumo={vista === "lista" && contacts ? contagemDeContatos(total) : undefined}
          acoes={
            <>
              <MaisAcoes testId="contacts-mais">
                <DropdownMenuItem onSelect={() => setImportOpen(true)}>
                  <Upload className="mr-2 h-4 w-4" strokeWidth={1.5} />
                  Importar contatos
                </DropdownMenuItem>
                {/* Só na lista: em Grupos e Tags a busca e o status não estão à vista, e o
                    arquivo sairia com um filtro que a pessoa não vê. */}
                {vista === "lista" ? (
                  <DropdownMenuItem onSelect={handleExport}>
                    <Download className="mr-2 h-4 w-4" strokeWidth={1.5} />
                    Exportar a lista
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onSelect={() => setDuplicatesOpen(true)} data-testid="contacts-check-duplicates">
                  <Copy className="mr-2 h-4 w-4" strokeWidth={1.5} />
                  Verificar duplicatas
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {/* A vista aberta não aparece no menu: levaria para onde a pessoa já está. */}
                {vista !== "grupos" ? (
                  <DropdownMenuItem onSelect={() => abrirVista("grupos")} data-testid="contacts-grupos">
                    <UsersRound className="mr-2 h-4 w-4" strokeWidth={1.5} />
                    Grupos
                  </DropdownMenuItem>
                ) : null}
                {vista !== "tags" ? (
                  <DropdownMenuItem onSelect={() => abrirVista("tags")} data-testid="contacts-tags">
                    <Tags className="mr-2 h-4 w-4" strokeWidth={1.5} />
                    Tags
                  </DropdownMenuItem>
                ) : null}
              </MaisAcoes>
              {/* A ação principal é a da vista: o contato novo aparece destacado na lista, e o
                  grupo novo, em Grupos. */}
              {vista === "lista" ? (
                <Botao icone={<Plus size={18} strokeWidth={1.75} />} onClick={openCreate} data-testid="contact-new">
                  Novo contato
                </Botao>
              ) : vista === "grupos" ? (
                <Botao icone={<Plus size={18} strokeWidth={1.75} />} onClick={() => setNovoGrupo(true)} data-testid="group-new">
                  Novo grupo
                </Botao>
              ) : null}
            </>
          }
        >
          {vista === "lista" ? (
            <>
              <BuscaDaLista
                id={ID_DA_BUSCA}
                rotulo="Buscar contatos"
                placeholder="Nome, e-mail, telefone ou empresa"
                valor={search}
                aoMudar={setSearch}
                testId="contact-search"
              />
              <Segmentado<FiltroDeStatus>
                rotulo="Filtrar por status"
                opcoes={opcoesDeStatus}
                valor={status}
                aoMudar={setStatus}
                testId="contact-status"
              />
              {/* Trocar a ordem não cria passo no "voltar": o useFiltrosNaUrl troca no lugar.
                  aria-label porque o combobox do Radix não tira nome do valor (axe: button-name). */}
              <Select value={ordem} onValueChange={(v) => mudar({ ordem: v })}>
                <SelectTrigger className={FILTRO} aria-label="Ordenar contatos" data-testid="contact-ordem">
                  <ArrowUpDown className={ICONE_DO_FILTRO} strokeWidth={1.75} aria-hidden="true" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {OPCOES_DE_ORDEM.map((o) => (
                    <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          ) : null}
        </CabecalhoDaTela>

        {error && <ErrorState title="Não foi possível carregar os contatos" error={error} />}

        <div data-entrada style={entrada(2)}>
          {vista === "grupos" ? (
            <GroupsPanel novoAberto={novoGrupo} aoMudarNovo={setNovoGrupo} />
          ) : vista === "tags" ? (
            <TagsPanel />
          ) : (
            <ContactsTable
              contacts={ordenados}
              isLoading={isLoading}
              isFiltered={filtrado}
              onClearFilters={limparFiltros}
              onSelect={setSelectedId}
              onEdit={openEdit}
              onCreate={openCreate}
              destaque={destaque}
              porPontuacao={ordem === ORDEM_POR_PONTUACAO}
            />
          )}
        </div>
      </Pagina>

      <ContactDrawer
        contactId={selectedId}
        onOpenChange={(open) => !open && setSelectedId(null)}
        onEdit={openEdit}
      />
      <ContactFormDialog open={formOpen} onOpenChange={setFormOpen} contact={editing} aoSalvar={marcar} />
      <ContactImportDialog open={importOpen} onOpenChange={setImportOpen} />
      <DuplicatesDialog open={duplicatesOpen} onOpenChange={setDuplicatesOpen} contacts={contacts ?? []} />
    </AppShell>
  );
}
