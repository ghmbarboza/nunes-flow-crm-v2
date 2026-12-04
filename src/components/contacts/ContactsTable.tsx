import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Pencil, Trash2, Users } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, Botao, EstadoVazio, Tabela, type ColunaDaTabela } from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { StatusDoContato } from "./StatusDoContato";
import { dataCurta } from "@/lib/format";
import { pontosPorExtenso } from "@/lib/pontuacao";
import { nomeDoContato } from "./contato";
import { useDeleteContact, type Contact } from "@/hooks/useContacts";
import s from "./ContactsTable.module.css";

/** Até duas tags à vista; o resto vira "+N". */
const TAGS_A_VISTA = 2;

/** A barra da pontuação vai de 0 a 100: com valor fora da faixa, ela não passa da trilha. */
function pontuacaoNaFaixa(pontos: number) {
  return Math.max(0, Math.min(100, pontos));
}

const COLUNAS: readonly ColunaDaTabela<Contact>[] = [
  {
    id: "pessoa",
    titulo: "Contato",
    principal: true,
    celula: (c) => (
      <span className={s.pessoa}>
        <Avatar nome={nomeDoContato(c)} tamanho="p" tom="neutro" />
        <span className={s.pessoaTexto}>
          <span className={s.nome}>{nomeDoContato(c)}</span>
          {c.email ? <span className={s.email}>{c.email}</span> : null}
        </span>
      </span>
    ),
  },
  { id: "telefone", titulo: "Telefone", celula: (c) => c.phone ?? c.whatsapp_phone ?? null },
  { id: "empresa", titulo: "Empresa", celula: (c) => c.company?.name ?? null },
  { id: "status", titulo: "Status", celula: (c) => <StatusDoContato status={c.status} ponto /> },
  {
    id: "pontuacao",
    titulo: "Pontuação",
    numero: true,
    celula: (c) => (
      <span className={s.pontuacao}>
        {c.lead_score}
        <span className={s.pontuacaoTrilho} aria-hidden="true">
          <span className={s.pontuacaoBarra} style={{ width: `${pontuacaoNaFaixa(c.lead_score)}%` }} />
        </span>
      </span>
    ),
  },
  {
    id: "tags",
    titulo: "Tags",
    celula: (c) => {
      const tags = c.contact_tags.flatMap(({ tag }) => (tag ? [tag] : []));
      if (tags.length === 0) return null;
      const resto = tags.length - TAGS_A_VISTA;
      return (
        <span className={s.tags}>
          {tags.slice(0, TAGS_A_VISTA).map((tag) => (
            <span key={tag.id} className={s.tag} data-testid="contact-tag">
              <span className={s.tagPonto} style={{ background: tag.color }} aria-hidden="true" />
              <span className={s.tagNome}>{tag.name}</span>
            </span>
          ))}
          {/* O "+2" é para o olho; o leitor de tela ouve "mais 2 tags". */}
          {resto > 0 ? (
            <span className={s.mais}>
              <span aria-hidden="true">+{resto}</span>
              <span className="sr-only">{resto === 1 ? "mais 1 tag" : `mais ${resto} tags`}</span>
            </span>
          ) : null}
        </span>
      );
    },
  },
  // A data de criação continua na ficha: num notebook as colunas que decidem o contato cabem sem rolar.
  { id: "criado", titulo: "Criado em", esconderAbaixoDe: 1440, celula: (c) => dataCurta(c.created_at) },
];

/** No celular: avatar, nome, o e-mail (ou o telefone) e o status ao lado. */
const CELULAR = {
  inicio: (c: Contact) => <Avatar nome={nomeDoContato(c)} tamanho="p" tom="neutro" />,
  titulo: (c: Contact) => nomeDoContato(c),
  detalhe: (c: Contact) => c.email ?? c.phone ?? c.whatsapp_phone ?? null,
  lado: (c: Contact) => <StatusDoContato status={c.status} ponto tamanho="meta" />,
};

/**
 * Na ordem por pontuação, o celular não tem a coluna: a pontuação entra no detalhe,
 * depois do e-mail, ou sozinha quando não há e-mail. Sem isso a ordem não se explica.
 */
const CELULAR_POR_PONTUACAO = {
  ...CELULAR,
  detalhe: (c: Contact) =>
    c.email ? (
      // O e-mail longo encolhe com reticências; os pontos ficam sempre à vista.
      <span className={s.detalheComPontos}>
        <span className={s.detalheEmail}>{c.email}</span>
        <span className={s.detalhePontos}>{` · ${pontosPorExtenso(c.lead_score)}`}</span>
      </span>
    ) : (
      pontosPorExtenso(c.lead_score)
    ),
};

const atributosDaLinha = (c: Contact) => ({ "data-testid": "contact-row", "data-contact-name": nomeDoContato(c) });
const chave = (c: Contact) => c.id;

interface Props {
  contacts: Contact[];
  isLoading: boolean;
  /** Há busca ou status escolhido: o vazio diz isso e oferece limpar. */
  isFiltered: boolean;
  onClearFilters: () => void;
  onSelect: (id: string) => void;
  onEdit: (contact: Contact) => void;
  onCreate: () => void;
  /** O contato que acabou de ser salvo: a linha brilha e vem para a vista. */
  destaque?: string | null;
  /** A lista está na ordem "Maior pontuação": o item do celular mostra os pontos. */
  porPontuacao?: boolean;
}

export function ContactsTable({
  contacts, isLoading, isFiltered, onClearFilters, onSelect, onEdit, onCreate, destaque = null, porPontuacao = false,
}: Props) {
  const deleteContact = useDeleteContact();
  const [pendingDelete, setPendingDelete] = useState<Contact | null>(null);

  // Sem aviso de sucesso: a linha some da lista na hora. O erro continua avisando.
  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteContact.mutateAsync(pendingDelete.id);
    } catch (error) {
      toast.error(
        error instanceof Error ? `Não foi possível excluir: ${error.message}` : "Não foi possível excluir o contato.",
      );
    } finally {
      setPendingDelete(null);
    }
  };

  const vazio: ReactNode = (
    <EstadoVazio
      oQueFalta="Nenhum contato ainda"
      porQueImporta="Os contatos alimentam negócios, conversas de WhatsApp e campanhas. Crie o primeiro ou importe a sua base."
      forma="tabela"
      icone={<Users size={20} strokeWidth={1.5} />}
      acao={
        <Botao onClick={onCreate} tamanho="compacto">
          Criar o primeiro contato
        </Botao>
      }
      filtrado={
        isFiltered
          ? {
              texto: "Nenhum contato com este filtro",
              aoLimpar: (
                <Botao variante="contorno" tamanho="compacto" onClick={onClearFilters}>
                  Limpar filtros
                </Botao>
              ),
            }
          : undefined
      }
    />
  );

  return (
    <>
      <Tabela
        rotulo="Contatos"
        linhas={contacts}
        chave={chave}
        colunas={COLUNAS}
        carregando={isLoading}
        vazio={vazio}
        aoAbrir={(c) => onSelect(c.id)}
        acoes={(c) => (
          <MenuDaLinha rotulo={`Ações para ${nomeDoContato(c)}`} testId="contact-row-actions">
            <DropdownMenuItem data-testid="contact-action-edit" onSelect={() => onEdit(c)}>
              <Pencil className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Editar
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="contact-action-delete" onSelect={() => setPendingDelete(c)}>
              <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
              Excluir
            </DropdownMenuItem>
          </MenuDaLinha>
        )}
        celular={porPontuacao ? CELULAR_POR_PONTUACAO : CELULAR}
        atributosDaLinha={atributosDaLinha}
        destaque={destaque}
        data-via-mask
        testId="contacts-table"
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este contato?</AlertDialogTitle>
            <AlertDialogDescription>
              O contato sai da lista permanentemente. Negócios, atividades e conversas ligados a ele
              deixam de apontar para o contato, mas não são apagados. A ação fica registrada na auditoria.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction data-testid="confirm-delete" onClick={handleDelete}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
