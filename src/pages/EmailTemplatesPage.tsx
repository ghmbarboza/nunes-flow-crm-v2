import { useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Botao, CabecalhoDaTela, EstadoVazio, Pagina, Tabela, type ColunaDaTabela } from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { LinkBiblioteca } from "@/components/library/LinkBiblioteca";
import { ErrorState } from "@/components/ErrorState";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { TemplateFormDialog } from "@/components/email/TemplateFormDialog";
import { contagemDeModelos } from "@/components/email/modelosDeEmail";
import {
  useDeleteEmailTemplate, useEmailTemplates, type EmailTemplate,
} from "@/hooks/useEmailTemplates";
import { useResultadoNaLista, type Salvo } from "@/hooks/useResultadoNaLista";
import { dataCurta } from "@/lib/format";

/** A tela não tem filtro: o salvo só fica fora da lista se a consulta não o trouxe. */
function avisoDoModelo(_registro: EmailTemplate | null, salvo: Salvo) {
  return salvo.criado ? "Modelo criado." : "Modelo salvo.";
}

const chaveDoModelo = (t: EmailTemplate) => t.id;

export default function EmailTemplatesPage() {
  const { data: templates, isLoading, error, dataUpdatedAt } = useEmailTemplates();
  const deleteTemplate = useDeleteEmailTemplate();

  const [editing, setEditing] = useState<EmailTemplate | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<EmailTemplate | null>(null);

  const lista = templates ?? [];

  // Depois de salvar: a linha brilha e vem para a vista. Sem filtro, ela sempre aparece.
  const { marcar, destaque } = useResultadoNaLista({
    todos: templates,
    versao: dataUpdatedAt,
    visiveis: lista,
    chave: chaveDoModelo,
    avisoSeEscondido: avisoDoModelo,
  });

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (template: EmailTemplate) => {
    setEditing(template);
    setFormOpen(true);
  };

  // Sem aviso de sucesso: a linha some da lista, e isso já diz que deu certo.
  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteTemplate.mutateAsync(pendingDelete.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível excluir o modelo.");
    } finally {
      setPendingDelete(null);
    }
  };

  const colunas: ColunaDaTabela<EmailTemplate>[] = [
    {
      id: "nome",
      titulo: "Nome",
      principal: true,
      celula: (t) => <span className="block max-w-xs truncate font-medium">{t.name}</span>,
    },
    {
      id: "assunto",
      titulo: "Assunto",
      celula: (t) => (
        <span className="block max-w-md truncate" style={{ color: "var(--via-tinta-2)" }}>
          {t.subject}
        </span>
      ),
    },
    { id: "atualizado", titulo: "Atualizado em", celula: (t) => dataCurta(t.updated_at) },
  ];

  const vazio = (
    <EstadoVazio
      forma="tabela"
      icone={<FileText size={20} strokeWidth={1.5} />}
      oQueFalta="Nenhum modelo ainda"
      porQueImporta="Comece do zero ou use um modelo pronto da Biblioteca."
      acao={
        <>
          <Botao icone={<Plus size={18} strokeWidth={1.75} />} onClick={openCreate}>
            Novo modelo
          </Botao>
          <LinkBiblioteca categoria="email_template" rotulo="Ver modelos prontos" />
        </>
      }
    />
  );

  return (
    <AppShell>
      <Pagina>
        <CabecalhoDaTela
          titulo="Modelos de e-mail"
          resumo={templates ? contagemDeModelos(templates.length) : undefined}
          acoes={
            <Botao icone={<Plus size={18} strokeWidth={1.75} />} onClick={openCreate} data-testid="template-new">
              Novo modelo
            </Botao>
          }
        />

        {error && <ErrorState title="Não foi possível carregar os modelos" error={error} />}

        <div data-entrada style={{ "--via-ordem": 2 } as CSSProperties}>
          <Tabela<EmailTemplate>
            rotulo="Modelos de e-mail"
            linhas={lista}
            chave={chaveDoModelo}
            colunas={colunas}
            carregando={isLoading}
            vazio={vazio}
            aoAbrir={openEdit}
            destaque={destaque}
            acoes={(t) => (
              <MenuDaLinha rotulo={`Ações para ${t.name}`} testId="template-row-actions">
                <DropdownMenuItem onSelect={() => openEdit(t)}>
                  <Pencil className="mr-2 h-4 w-4" strokeWidth={1.5} />
                  Editar
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setPendingDelete(t)}>
                  <Trash2 className="mr-2 h-4 w-4" strokeWidth={1.5} />
                  Excluir
                </DropdownMenuItem>
              </MenuDaLinha>
            )}
            celular={{
              titulo: (t) => t.name,
              detalhe: (t) => t.subject,
              lado: (t) => dataCurta(t.updated_at),
            }}
            atributosDaLinha={() => ({ "data-testid": "template-row" })}
          />
        </div>
      </Pagina>

      <TemplateFormDialog open={formOpen} onOpenChange={setFormOpen} template={editing} aoSalvar={marcar} />

      <AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este modelo?</AlertDialogTitle>
            <AlertDialogDescription>
              O modelo sai da lista de vez. As sequências que usam este modelo ficam sem ele nessa etapa.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} data-testid="template-excluir-confirmar">
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}
