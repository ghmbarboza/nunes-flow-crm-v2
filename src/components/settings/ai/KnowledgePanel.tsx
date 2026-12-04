import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Download, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { AreaTexto, Botao, Campo, Cartao, CartaoTopo, EstadoVazio, Tabela, type ColunaDaTabela } from "@/components/via";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MaisAcoes } from "@/components/listas/MaisAcoes";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { downloadCsv, parseCsv, toCsv } from "@/lib/csv";
import { ConfirmarApagar } from "./pecas";
import { ICONE_MENU, s } from "./estilos";

/** Item normalizado: dois campos de texto (ex.: pergunta/resposta, objeção/resposta). */
export interface KnowledgeItem {
  id: string;
  a: string;
  b: string;
}

interface Props {
  /** Prefixo dos ids dos campos ("faq", "objecao"): as duas listas não se cruzam. */
  id: string;
  /** O título da seção ("Perguntas frequentes") e a linha de apoio. */
  titulo: string;
  apoio: string;
  /** O nome de um item, no feminino, para os textos: "pergunta", "objeção". */
  nomeDoItem: string;
  items: KnowledgeItem[];
  isLoading: boolean;
  labelA: string;
  labelB: string;
  /** A lista vazia: o que falta, por que importa e a ação (o link da Biblioteca). */
  vazio: { oQueFalta: string; porQueImporta: string; acao: ReactNode };
  onSave: (input: { id?: string; a: string; b: string }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onImport: (rows: { a: string; b: string }[]) => Promise<{ inserted: number }>;
}

/** Um texto longo cortado para caber no nome do menu da linha. */
const curto = (t: string) => (t.length > 60 ? `${t.slice(0, 60)}…` : t);

export function KnowledgePanel({
  id, titulo, apoio, nomeDoItem, items, isLoading, labelA, labelB, vazio, onSave, onDelete, onImport,
}: Props) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ a: "", b: "" });
  const [adding, setAdding] = useState(false);
  const [salvando, setSalvando] = useState(false);
  // O item salvo: a linha brilha e vem para a vista (sem aviso de sucesso).
  const [destaque, setDestaque] = useState<string | null>(null);
  const [apagando, setApagando] = useState<KnowledgeItem | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const aberto = adding || editingId !== null;
  // O item novo não volta com o id (o insert não devolve a linha): os ids de antes de
  // adicionar mostram qual é o novo quando a lista volta do banco, e ele brilha também.
  const idsAntesDeAdicionar = useRef<Set<string> | null>(null);
  useEffect(() => {
    const antes = idsAntesDeAdicionar.current;
    if (!antes) return;
    const novo = items.find((item) => !antes.has(item.id));
    if (!novo) return;
    idsAntesDeAdicionar.current = null;
    setDestaque(novo.id);
  }, [items]);

  const startEdit = (item: KnowledgeItem) => {
    setEditingId(item.id);
    setDraft({ a: item.a, b: item.b });
    setAdding(false);
  };

  const startAdd = () => {
    setAdding(true);
    setEditingId(null);
    setDraft({ a: "", b: "" });
  };

  const cancel = () => {
    setAdding(false);
    setEditingId(null);
    setDraft({ a: "", b: "" });
  };

  const save = async () => {
    if (!draft.a.trim() || !draft.b.trim()) {
      toast.error(`Preencha ${labelA.toLowerCase()} e ${labelB.toLowerCase()}.`);
      return;
    }
    setSalvando(true);
    if (!editingId) idsAntesDeAdicionar.current = new Set(items.map((item) => item.id));
    try {
      await onSave({ id: editingId ?? undefined, a: draft.a.trim(), b: draft.b.trim() });
      if (editingId) setDestaque(editingId);
      cancel();
    } catch (error) {
      idsAntesDeAdicionar.current = null;
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  };

  const confirmarApagar = async () => {
    const item = apagando;
    setApagando(null);
    if (!item) return;
    try {
      await onDelete(item.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Não foi possível apagar esta ${nomeDoItem}. Tente de novo.`);
    }
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const parsed = parseCsv(await file.text());
    // Import simples: primeira coluna = campo A, segunda = campo B.
    const rows = parsed.rows
      .map((r) => ({ a: (r[0] ?? "").trim(), b: (r[1] ?? "").trim() }))
      .filter((r) => r.a && r.b);
    if (rows.length === 0) {
      toast.error(`Nenhuma linha válida. Use duas colunas: ${labelA} e ${labelB}.`);
      return;
    }
    try {
      const { inserted } = await onImport(rows);
      // A importação avisa: o total importado não aparece sozinho na tela.
      toast.success(`${inserted} ${inserted === 1 ? "item importado" : "itens importados"}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível importar a planilha.");
    }
  };

  const downloadTemplate = () => {
    downloadCsv(
      "modelo-base-conhecimento.csv",
      toCsv([labelA, labelB], [["Exemplo de " + labelA.toLowerCase(), "Exemplo de " + labelB.toLowerCase()]]),
    );
  };

  const colunas: ColunaDaTabela<KnowledgeItem>[] = [
    {
      id: "item",
      titulo: labelA,
      principal: true,
      celula: (item) => (
        <span className={s.celulaDupla}>
          <span className={s.celulaTitulo}>{item.a}</span>
          <span className={s.celulaApoio}>{item.b}</span>
        </span>
      ),
    },
  ];

  return (
    <div className={s.secoes}>
      {aberto ? (
        <Cartao ariaLabelledby={`${id}-form-titulo`} data-testid={`${id}-form`}>
          <CartaoTopo id={`${id}-form-titulo`} titulo={editingId ? `Editar ${nomeDoItem}` : `Nova ${nomeDoItem}`} />
          <Campo id={`${id}-a`} rotulo={labelA} value={draft.a} onChange={(e) => setDraft({ ...draft, a: e.target.value })} autoFocus />
          <AreaTexto id={`${id}-b`} rotulo={labelB} linhas={3} value={draft.b} onChange={(e) => setDraft({ ...draft, b: e.target.value })} />
          <div className={s.botoes}>
            <Botao onClick={save} carregando={salvando}>Salvar</Botao>
            <Botao variante="discreto" onClick={cancel}>Cancelar</Botao>
          </div>
        </Cartao>
      ) : null}

      <section className={s.secaoDeLista} aria-labelledby={`${id}-titulo`}>
        <CartaoTopo
          id={`${id}-titulo`}
          titulo={titulo}
          apoio={apoio}
          acao={
            <span className={s.botoes}>
              <MaisAcoes tamanho="compacto" rotulo={`Mais ações de ${titulo.toLowerCase()}`} testId={`${id}-mais`}>
                <DropdownMenuItem onSelect={() => arquivo.current?.click()}>
                  <Upload className={ICONE_MENU} strokeWidth={1.5} />
                  Importar planilha (CSV)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={downloadTemplate}>
                  <Download className={ICONE_MENU} strokeWidth={1.5} />
                  Baixar o modelo da planilha
                </DropdownMenuItem>
              </MaisAcoes>
              <Botao variante="contorno" tamanho="compacto" icone={<Plus size={18} strokeWidth={1.5} />} onClick={startAdd} disabled={aberto}>
                Adicionar
              </Botao>
            </span>
          }
        />
        {/* Fora do menu: o menu fecha ao escolher, e o seletor de arquivo precisa continuar na página. */}
        <input ref={arquivo} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={handleFile} />
        <Tabela<KnowledgeItem>
          rotulo={titulo}
          linhas={items}
          chave={(item) => item.id}
          colunas={colunas}
          carregando={isLoading}
          destaque={destaque}
          aoAbrir={startEdit}
          vazio={<EstadoVazio forma="tabela" nivelTitulo={3} {...vazio} />}
          acoes={(item) => (
            <MenuDaLinha rotulo={`Ações para ${curto(item.a)}`}>
              <DropdownMenuItem onSelect={() => startEdit(item)}>
                <Pencil className={ICONE_MENU} strokeWidth={1.5} />
                Editar
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setApagando(item)}>
                <Trash2 className={ICONE_MENU} strokeWidth={1.5} />
                Apagar
              </DropdownMenuItem>
            </MenuDaLinha>
          )}
          celular={{ titulo: (item) => item.a, detalhe: (item) => item.b }}
        />
      </section>

      <ConfirmarApagar
        aberto={!!apagando}
        titulo={`Apagar esta ${nomeDoItem}?`}
        descricao={apagando ? `"${curto(apagando.a)}" sai da base, e a IA deixa de usar nas respostas.` : null}
        acao="Apagar"
        aoConfirmar={() => void confirmarApagar()}
        aoFechar={() => setApagando(null)}
        testId={`${id}-apagar-confirmar`}
      />
    </div>
  );
}
