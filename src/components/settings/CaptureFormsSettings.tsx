import { useState } from "react";
import { toast } from "sonner";
import { ClipboardList, Code2, Copy, Link2, Pencil, Plus, Trash2 } from "lucide-react";
import {
  Aviso, Botao, CartaoTopo, CONSULTA_DO_CELULAR, EstadoVazio, Tabela, useMidia, type ColunaDaTabela,
} from "@/components/via";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { Confirmar } from "@/components/settings/Confirmar";
import {
  useCaptureForms, useDeleteCaptureForm, useToggleCaptureFormActive, type CaptureForm,
} from "@/hooks/useCaptureForms";
import { useResultadoNaLista, type Salvo } from "@/hooks/useResultadoNaLista";
import { ConstrutorDeFormulario } from "./formularios/ConstrutorDeFormulario";
import { CodigoParaOSite } from "./formularios/CodigoParaOSite";
import { copiar, enderecoPublico } from "./formularios/textos";
import { ICONE_MENU, s } from "./funil/estilos";

/** O endereço é único na empresa: é o que acha o formulário salvo (a criação não devolve o id). */
const enderecoDoForm = (f: CaptureForm) => f.slug;

/** A lista não tem filtro: o salvo só fica fora dela se a consulta não o trouxe. */
function avisoDoForm(_form: CaptureForm | null, salvo: Salvo) {
  return salvo.criado ? "Formulário criado." : "Formulário salvo.";
}

const envios = (f: CaptureForm) => {
  const n = f.submissions_count ?? 0;
  return `${n} envio${n === 1 ? "" : "s"}`;
};

/**
 * Configurações > Formulários: a lista dos formulários de captura, o construtor, o código
 * para o site e excluir. O título da página já diz "Formulários": a seção começa na lista.
 *
 * Avisos pela regra de Vendas: o formulário salvo brilha na lista, o excluído sai dela e o
 * interruptor fica no lugar. Copiar avisa, porque nada na tela mostra que copiou.
 */
export default function CaptureFormsSettings() {
  const { data: forms, isLoading, error, dataUpdatedAt, refetch } = useCaptureForms();
  const toggleActive = useToggleCaptureFormActive();
  const deleteForm = useDeleteCaptureForm();
  const noCelular = useMidia(CONSULTA_DO_CELULAR);

  const [editing, setEditing] = useState<CaptureForm | null>(null);
  const [builderOpen, setBuilderOpen] = useState(false);
  // O formulário da pergunta fica guardado enquanto ela fecha: o título não pisca vazio.
  const [pendingDelete, setPendingDelete] = useState<CaptureForm | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [codigoDe, setCodigoDe] = useState<CaptureForm | null>(null);

  const lista = forms ?? [];
  const { marcar, destaque } = useResultadoNaLista({
    todos: forms,
    versao: dataUpdatedAt,
    visiveis: lista,
    chave: enderecoDoForm,
    avisoSeEscondido: avisoDoForm,
  });
  // A Tabela acha a linha pelo id; o destaque vem pelo endereço.
  const destaqueId = destaque ? lista.find((f) => f.slug === destaque)?.id ?? null : null;

  const openCreate = () => {
    setEditing(null);
    setBuilderOpen(true);
  };
  const openEdit = (form: CaptureForm) => {
    setEditing(form);
    setBuilderOpen(true);
  };

  const handleToggle = async (form: CaptureForm) => {
    try {
      await toggleActive.mutateAsync({ id: form.id, is_active: !form.is_active });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível alterar o status.");
    }
  };

  // Avisa e relança: na falha, a pergunta fica aberta.
  const handleDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteForm.mutateAsync(pendingDelete.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível excluir.");
      throw err;
    }
  };

  const interruptor = (form: CaptureForm) => (
    <Switch
      aria-label={`Formulário ${form.name} aceita envios`}
      checked={form.is_active}
      onCheckedChange={() => handleToggle(form)}
      data-testid={`form-ativo-${form.slug}`}
    />
  );

  const colunas: ColunaDaTabela<CaptureForm>[] = [
    {
      id: "nome",
      titulo: "Formulário",
      principal: true,
      celula: (f) => <span className="font-medium">{f.name}</span>,
    },
    {
      id: "endereco",
      titulo: "Endereço",
      interativa: true,
      celula: (f) => (
        <button
          type="button"
          className={s.endereco}
          onClick={() => copiar(enderecoPublico(f.slug), "Endereço copiado.")}
          aria-label={`Copiar o endereço /f/${f.slug}`}
          title="Copiar o endereço"
          data-testid={`form-endereco-${f.slug}`}
        >
          <span className={s.enderecoTexto}>/f/{f.slug}</span>
          <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
        </button>
      ),
    },
    {
      id: "envios",
      titulo: "Envios",
      numero: true,
      celula: (f) => <span data-testid={`form-envios-${f.slug}`}>{envios(f)}</span>,
    },
    { id: "ativo", titulo: "Ativo", interativa: true, celula: interruptor },
  ];

  const vazio = (
    <EstadoVazio
      compacto
      nivelTitulo={3}
      icone={<ClipboardList size={20} strokeWidth={1.5} />}
      oQueFalta="Nenhum formulário ainda"
      porQueImporta="Crie um formulário de captura para receber os contatos do seu site direto no funil."
      acao={
        <Botao tamanho="compacto" icone={<Plus size={18} strokeWidth={1.75} />} onClick={openCreate} data-testid="form-novo">
          Criar o primeiro formulário
        </Botao>
      }
    />
  );

  return (
    <section className={s.secaoDeLista} aria-labelledby="formularios-titulo" data-testid="settings-formularios">
      <CartaoTopo
        id="formularios-titulo"
        nivel={2}
        titulo="Seus formulários"
        apoio="Cada um tem uma página própria e um código para colar no seu site. Cada envio cria um contato, com a origem da campanha, e um negócio no funil."
        acao={
          // Com a lista vazia, a ação principal é a do vazio: um botão principal só.
          lista.length > 0 ? (
            <Botao tamanho="compacto" icone={<Plus size={18} strokeWidth={1.75} />} onClick={openCreate} data-testid="form-novo">
              Novo formulário
            </Botao>
          ) : null
        }
      />

      {error && !forms ? (
        // O testid de erro é o que os e2e procuram para dizer que a tela quebrou. Com a lista
        // na tela, uma releitura que falha não a tira.
        <div data-testid="error-state">
          <Aviso
            tom="erro"
            titulo="Não foi possível carregar os formulários"
            acao={<Botao variante="contorno" tamanho="compacto" onClick={() => void refetch()}>Tentar de novo</Botao>}
          >
            {error instanceof Error && error.message ? error.message : "Tente de novo em alguns minutos."}
          </Aviso>
        </div>
      ) : (
        <Tabela<CaptureForm>
          rotulo="Formulários"
          linhas={lista}
          chave={(f) => f.id}
          colunas={colunas}
          carregando={isLoading}
          vazio={vazio}
          // No celular a linha não abre: o interruptor mora no lado do item, e botão dentro
          // de botão não vale. Editar fica no "...".
          aoAbrir={noCelular ? undefined : openEdit}
          destaque={destaqueId}
          acoes={(f) => (
            <MenuDaLinha rotulo={`Ações do formulário ${f.name}`} testId={`form-acoes-${f.slug}`}>
              <DropdownMenuItem onSelect={() => openEdit(f)} data-testid="form-editar">
                <Pencil className={ICONE_MENU} strokeWidth={1.5} />
                Editar
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setCodigoDe(f)} data-testid="form-codigo">
                <Code2 className={ICONE_MENU} strokeWidth={1.5} />
                Código para o site
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void copiar(enderecoPublico(f.slug), "Endereço copiado.")} data-testid="form-copiar">
                <Link2 className={ICONE_MENU} strokeWidth={1.5} />
                Copiar o endereço
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  setPendingDelete(f);
                  setConfirmando(true);
                }}
                data-testid="form-excluir"
              >
                <Trash2 className={ICONE_MENU} strokeWidth={1.5} />
                Excluir
              </DropdownMenuItem>
            </MenuDaLinha>
          )}
          celular={{
            titulo: (f) => f.name,
            detalhe: (f) => (
              <>
                /f/{f.slug} · <span data-testid={`form-envios-${f.slug}`}>{envios(f)}</span>
              </>
            ),
            lado: interruptor,
          }}
          atributosDaLinha={(f) => ({ "data-testid": "form-row", "data-slug": f.slug })}
          testId="forms-lista"
        />
      )}

      <ConstrutorDeFormulario open={builderOpen} onOpenChange={setBuilderOpen} form={editing} aoSalvar={marcar} />
      <CodigoParaOSite form={codigoDe} onClose={() => setCodigoDe(null)} />

      <Confirmar
        aberto={confirmando}
        titulo={`Excluir o formulário "${pendingDelete?.name ?? ""}"?`}
        descricao={
          <>
            O endereço <span className={s.mono}>/f/{pendingDelete?.slug}</span> e o código no site param de
            funcionar. Os contatos e negócios que ele já criou ficam.
          </>
        }
        acao="Excluir formulário"
        aoConfirmar={handleDelete}
        aoFechar={() => setConfirmando(false)}
        testId="form-delete-dialog"
      />
    </section>
  );
}
