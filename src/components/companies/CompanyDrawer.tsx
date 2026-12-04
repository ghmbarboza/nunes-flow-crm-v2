import {
  Briefcase, Building2, Globe, Layers, Pencil, User, Users,
} from "lucide-react";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import { Botao, Esqueleto, EstadoVazio } from "@/components/via";
import { ContactStatusBadge } from "@/components/contacts/ContactStatusBadge";
import {
  useCompany, useCompanyContacts, useCompanyDeals,
  type Company, type CompanyDeal,
} from "@/hooks/useCompanies";
import { useOrgMemberNames } from "@/hooks/useOrgMembers";

const DEAL_STATUS_LABEL: Record<CompanyDeal["status"], string> = {
  open: "Em aberto",
  won: "Ganho",
  lost: "Perdido",
};

function formatMoney(value: number, currency: string) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: currency || "BRL",
    maximumFractionDigits: 0,
  }).format(value);
}

function Field({ icon: Icon, label, value }: { icon: typeof User; label: string; value: string | null }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} style={{ color: "var(--via-tinta-3)" }} aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-xs" style={{ color: "var(--via-tinta-3)" }}>{label}</p>
        <p className="truncate text-sm" style={{ color: value ? "var(--via-tinta)" : "var(--via-tinta-3)" }}>
          {value || "Não informado"}
        </p>
      </div>
    </div>
  );
}

/** O título de cada bloco da gaveta, com a contagem ao lado. */
function TituloDoBloco({ icone: Icone, texto, total }: { icone: typeof User; texto: string; total: number }) {
  return (
    <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--via-tinta)" }}>
      <Icone className="h-4 w-4" strokeWidth={1.5} style={{ color: "var(--via-tinta-3)" }} aria-hidden="true" />
      {texto}
      {total > 0 && (
        <span className="text-xs font-normal tabular-nums" style={{ color: "var(--via-tinta-3)" }}>
          {total}
        </span>
      )}
    </h3>
  );
}

function Carregando() {
  return (
    <div className="space-y-2">
      <Esqueleto forma="bloco" altura={56} raio="item" />
      <Esqueleto forma="bloco" altura={56} raio="item" />
    </div>
  );
}

/**
 * A linha de cada item da gaveta: fundo claro, canto do controle, sem sombra. O fundo é
 * classe, não estilo: estilo inline venceria o hover do contato.
 */
const ITEM = "flex w-full items-center justify-between gap-3 rounded-[10px] bg-[color:var(--via-canvas)] p-3 text-left";
/** O contato abre: hover e o anel de foco do kit. */
const ITEM_QUE_ABRE = `${ITEM} transition-colors hover:bg-accent focus-visible:outline-none focus-visible:[box-shadow:var(--via-anel)]`;

interface Props {
  companyId: string | null;
  onOpenChange: (open: boolean) => void;
  onEdit: (company: Company) => void;
  /** Abre o contato no drawer de contatos, sem sair da página de empresas. */
  onSelectContact: (contactId: string) => void;
}

export function CompanyDrawer({ companyId, onOpenChange, onEdit, onSelectContact }: Props) {
  const { data: company, isLoading } = useCompany(companyId);
  const { data: contacts, isLoading: loadingContacts } = useCompanyContacts(companyId);
  const { data: deals, isLoading: loadingDeals } = useCompanyDeals(companyId);
  const memberNames = useOrgMemberNames();

  const ownerName = company?.owner_id ? memberNames.get(company.owner_id) ?? null : null;

  return (
    <Sheet open={!!companyId} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg" data-testid="company-drawer">
        {/* A gaveta abre fora da página: marca a identidade aqui para a fonte e a tinta valerem. */}
        <div data-identidade="via">
          {isLoading || !company ? (
            <>
              {/* O título existe mesmo carregando: sem ele o leitor de tela abre um painel anônimo. */}
              <SheetHeader className="text-left">
                <SheetTitle>Carregando empresa…</SheetTitle>
                <SheetDescription>Buscando os dados, contatos e negócios.</SheetDescription>
              </SheetHeader>
              <div className="space-y-4 pt-6">
                <Esqueleto forma="bloco" largura="12rem" altura={28} raio="mini" />
                <Esqueleto forma="bloco" largura="8rem" altura={16} raio="mini" />
                <Esqueleto forma="bloco" altura={96} raio="item" />
              </div>
            </>
          ) : (
            <>
              <SheetHeader className="space-y-1 pr-8 text-left">
                <SheetTitle className="text-xl font-semibold" style={{ color: "var(--via-tinta)" }}>
                  {company.name}
                </SheetTitle>
                <SheetDescription style={{ color: "var(--via-tinta-3)" }}>
                  {company.domain ?? "Sem domínio cadastrado"}
                </SheetDescription>
              </SheetHeader>
              <div className="pt-4">
                <Botao
                  variante="contorno"
                  tamanho="compacto"
                  icone={<Pencil size={16} strokeWidth={1.5} />}
                  onClick={() => onEdit(company)}
                >
                  Editar
                </Botao>
              </div>

              <div className="space-y-6 py-6">
                <section className="grid grid-cols-2 gap-4" aria-label="Dados da empresa">
                  <Field icon={Globe} label="Domínio" value={company.domain} />
                  <Field icon={Building2} label="Site" value={company.website} />
                  <Field icon={Layers} label="Setor" value={company.industry} />
                  <Field icon={Users} label="Tamanho" value={company.size ? `${company.size} funcionários` : null} />
                  <Field icon={User} label="Responsável" value={ownerName} />
                </section>

                <section className="space-y-3 border-t pt-6" style={{ borderColor: "var(--via-linha)" }}>
                  <TituloDoBloco icone={Users} texto="Contatos" total={(contacts ?? []).length} />
                  {loadingContacts ? (
                    <Carregando />
                  ) : (contacts ?? []).length === 0 ? (
                    <EstadoVazio
                      compacto
                      nivelTitulo={4}
                      oQueFalta="Nenhum contato ligado"
                      porQueImporta="Ligue contatos a esta empresa pelo campo Empresa do contato."
                      acao={null}
                    />
                  ) : (
                    <ul className="space-y-2" data-via-mask>
                      {(contacts ?? []).map((contact) => {
                        const name =
                          [contact.first_name, contact.last_name].filter(Boolean).join(" ").trim() ||
                          "(sem nome)";
                        const detalhe = [contact.title, contact.email].filter(Boolean).join(" · ");
                        return (
                          <li key={contact.id}>
                            <button
                              type="button"
                              onClick={() => onSelectContact(contact.id)}
                              className={ITEM_QUE_ABRE}
                            >
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium" style={{ color: "var(--via-tinta)" }}>
                                  {name}
                                </p>
                                {detalhe ? (
                                  <p className="truncate text-xs" style={{ color: "var(--via-tinta-3)" }}>
                                    {detalhe}
                                  </p>
                                ) : null}
                              </div>
                              <ContactStatusBadge status={contact.status} />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section className="space-y-3 border-t pt-6" style={{ borderColor: "var(--via-linha)" }}>
                  <TituloDoBloco icone={Briefcase} texto="Negócios" total={(deals ?? []).length} />
                  {loadingDeals ? (
                    <Carregando />
                  ) : (deals ?? []).length === 0 ? (
                    <EstadoVazio
                      compacto
                      nivelTitulo={4}
                      oQueFalta="Nenhum negócio ligado"
                      porQueImporta="Os negócios desta empresa aparecem aqui, com etapa e valor."
                      acao={null}
                    />
                  ) : (
                    <ul className="space-y-2" data-via-mask>
                      {(deals ?? []).map((deal) => (
                        <li key={deal.id} className={ITEM}>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium" style={{ color: "var(--via-tinta)" }}>
                              {deal.title}
                            </p>
                            <p className="flex items-center gap-1.5 text-xs" style={{ color: "var(--via-tinta-3)" }}>
                              {deal.stage && (
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ background: deal.stage.color }}
                                  aria-hidden="true"
                                />
                              )}
                              {deal.stage?.name ?? DEAL_STATUS_LABEL[deal.status]}
                            </p>
                          </div>
                          <span className="shrink-0 text-sm tabular-nums" style={{ color: "var(--via-tinta)" }}>
                            {formatMoney(deal.value, deal.currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
