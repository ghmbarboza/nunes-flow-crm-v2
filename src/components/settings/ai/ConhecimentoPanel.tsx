import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Archive, CheckCircle2, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import {
  AreaTexto, Aviso, Botao, Campo, Cartao, CartaoTopo, Estado, EstadoVazio, Selo, Tabela,
  type ColunaDaTabela, type TomEstado,
} from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Switch } from "@/components/ui/switch";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { formatDateTime } from "@/lib/format";
import { ALVOS } from "@/lib/assistente/roteiro";
import { CATEGORIAS_FATO, STATUS_DOCUMENTO_LABEL, type StatusDocumento } from "@/lib/conhecimento";
import { EXTENSOES_ACEITAS, MAX_ARQUIVOS, extrairMaterial } from "@/lib/extracaoMaterial";
import {
  useDeleteKnowledgeDocument, useDeleteKnowledgeFact, useKnowledgeDocuments, useKnowledgeFacts, useResolveUnanswered,
  useSaveKnowledgeDocument, useSaveKnowledgeFact, useSearchKnowledge, useSetDocumentStatus, useUnansweredQuestions,
  type EntradaFato, type KnowledgeDocument, type KnowledgeFact, type ResultadoBusca, type UnansweredQuestion,
} from "@/hooks/useConhecimento";
import { CampoDeEscolha, ConfirmarApagar, LinhaDoInterruptor } from "./pecas";
import { ICONE_MENU, s } from "./estilos";

const TIPO_RESULTADO: Record<string, string> = { fact: "Fato", chunk: "Documento", faq: "Pergunta frequente", objection: "Objeção" };

/** A cor do estado do material: a palavra é a de STATUS_DOCUMENTO_LABEL. */
const TOM_DO_DOCUMENTO: Record<StatusDocumento, TomEstado> = {
  processing: "andamento",
  approved: "sucesso",
  needs_review: "atencao",
  error: "erro",
  archived: "neutro",
};

function erro(e: unknown, padrao: string) {
  toast.error(e instanceof Error ? e.message : padrao);
}

const trechos = (n: number) => `${n} trecho${n === 1 ? "" : "s"}`;

/** O detalhe do material numa linha: arquivo, trechos, data e os avisos da leitura. */
function detalheDoDocumento(d: KnowledgeDocument) {
  const avisos = (d.ingestion_report as { partes_ilegiveis?: string[] } | null)?.partes_ilegiveis ?? [];
  return [d.file_name ?? (d.doc_type === "texto" ? "Texto colado" : d.doc_type), trechos(d.chunk_count), formatDateTime(d.updated_at), d.error_message, avisos.join("; ")]
    .filter(Boolean)
    .join(" · ");
}

function EstadoDoDocumento({ d }: { d: KnowledgeDocument }) {
  const status = d.status as StatusDocumento;
  return <Estado tom={TOM_DO_DOCUMENTO[status] ?? "neutro"} rotulo={STATUS_DOCUMENTO_LABEL[status] ?? d.status} />;
}

/** IA > Conhecimento > Documentos: texto colado ou arquivo extraído no navegador. */
export function DocumentosPanel() {
  const { data: documentos, isLoading } = useKnowledgeDocuments();
  const salvar = useSaveKnowledgeDocument();
  const mudarStatus = useSetDocumentStatus();
  const apagar = useDeleteKnowledgeDocument();
  const [titulo, setTitulo] = useState("");
  const [texto, setTexto] = useState("");
  const [extraindo, setExtraindo] = useState(false);
  // O material que acabou de entrar: a linha brilha e vem para a vista (sem aviso).
  const [destaque, setDestaque] = useState<string | null>(null);
  const [apagando, setApagando] = useState<KnowledgeDocument | null>(null);

  const salvarTexto = async () => {
    try {
      const doc = await salvar.mutateAsync({ title: titulo, content: texto, docType: "texto" });
      setTitulo("");
      setTexto("");
      setDestaque(doc.id);
    } catch (e) {
      erro(e, "Não foi possível salvar o material.");
    }
  };

  const enviarArquivos = async (lista: FileList | null) => {
    if (!lista?.length) return;
    const arquivos = Array.from(lista).slice(0, MAX_ARQUIVOS);
    setExtraindo(true);
    try {
      for (const arquivo of arquivos) {
        const m = await extrairMaterial(arquivo);
        const doc = await salvar.mutateAsync({
          title: arquivo.name.replace(/\.[^.]+$/, ""), content: m.texto, docType: "arquivo", fileName: arquivo.name, partesIlegiveis: m.partesIlegiveis,
        });
        // O erro de leitura fica no aviso; o que deu certo aparece na lista, destacado.
        if (doc.status === "error") toast.error(`"${arquivo.name}": não foi possível ler o texto.`);
        else setDestaque(doc.id);
      }
    } catch (e) {
      erro(e, "Não foi possível ler o arquivo.");
    } finally {
      setExtraindo(false);
    }
  };

  const confirmarApagar = () => {
    const doc = apagando;
    setApagando(null);
    if (doc) apagar.mutateAsync(doc.id).catch((e) => erro(e, `Não foi possível apagar "${doc.title}". Tente de novo.`));
  };

  const colunas: ColunaDaTabela<KnowledgeDocument>[] = [
    {
      id: "material",
      titulo: "Material",
      celula: (d) => (
        <span className={s.celulaDupla}>
          <span className={s.celulaTitulo}>{d.title}</span>
          <span className={s.celulaApoio}>{detalheDoDocumento(d)}</span>
        </span>
      ),
    },
    { id: "situacao", titulo: "Situação", celula: (d) => <EstadoDoDocumento d={d} /> },
  ];

  return (
    <div className={s.secoes} data-testid="knowledge-documents">
      <Cartao ariaLabelledby="doc-novo-titulo">
        <CartaoTopo
          id="doc-novo-titulo"
          titulo="Adicionar material"
          apoio="Catálogos, políticas, contratos, manuais. O texto vira trechos, e a IA busca neles o que não está nos fatos."
        />
        <div className={s.grade} data-colunas="2">
          <Campo id="doc-titulo" rotulo="Título" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Política de troca" data-testid="doc-title" />
          <div className={s.campoDeEscolha}>
            <span className={s.rotulo} aria-hidden="true">Arquivos</span>
            <label className={s.envio} data-desligado={extraindo ? "" : undefined}>
              <Upload size={18} strokeWidth={1.5} aria-hidden="true" />
              {extraindo ? "Lendo o arquivo…" : "Enviar arquivos (PDF, DOCX, XLSX, CSV, TXT)"}
              <input type="file" multiple accept={EXTENSOES_ACEITAS.join(",")} className="sr-only" disabled={extraindo} onChange={(e) => { void enviarArquivos(e.target.files); e.target.value = ""; }} data-testid="doc-file" />
            </label>
          </div>
        </div>
        <AreaTexto id="doc-texto" rotulo="Ou cole o texto" linhas={5} value={texto} onChange={(e) => setTexto(e.target.value)} data-testid="doc-content" />
        <div className={s.botoes}>
          <Botao
            icone={<Plus size={18} strokeWidth={1.5} />}
            onClick={salvarTexto}
            carregando={salvar.isPending && !extraindo}
            disabled={!titulo.trim() || !texto.trim() || extraindo}
            data-testid="doc-save"
          >
            Salvar material
          </Botao>
        </div>
      </Cartao>

      <section className={s.secaoDeLista} aria-labelledby="doc-lista-titulo">
        <CartaoTopo id="doc-lista-titulo" titulo="Materiais" apoio="A IA consulta os que estão em uso quando o cliente pergunta." />
        <Tabela<KnowledgeDocument>
          rotulo="Materiais"
          linhas={documentos ?? []}
          chave={(d) => d.id}
          colunas={colunas}
          carregando={isLoading}
          destaque={destaque}
          vazio={
            <EstadoVazio
              forma="tabela"
              oQueFalta="Nenhum material ainda"
              porQueImporta="Envie um arquivo ou cole um texto acima. A IA passa a buscar nele."
              acao={null}
              nivelTitulo={3}
            />
          }
          acoes={(d) => (
            <MenuDaLinha rotulo={`Ações para ${d.title}`} testId="doc-acoes">
              {d.status === "needs_review" ? (
                <DropdownMenuItem onSelect={() => mudarStatus.mutateAsync({ id: d.id, status: "approved" }).catch((e) => erro(e, "Não foi possível aprovar o material."))}>
                  <CheckCircle2 className={ICONE_MENU} strokeWidth={1.5} />
                  Aprovar
                </DropdownMenuItem>
              ) : null}
              {d.status === "approved" ? (
                <DropdownMenuItem onSelect={() => mudarStatus.mutateAsync({ id: d.id, status: "archived" }).catch((e) => erro(e, "Não foi possível arquivar o material."))}>
                  <Archive className={ICONE_MENU} strokeWidth={1.5} />
                  Arquivar
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onSelect={() => setApagando(d)} data-testid="doc-delete">
                <Trash2 className={ICONE_MENU} strokeWidth={1.5} />
                Apagar
              </DropdownMenuItem>
            </MenuDaLinha>
          )}
          celular={{ titulo: (d) => d.title, detalhe: detalheDoDocumento, lado: (d) => <EstadoDoDocumento d={d} /> }}
          atributosDaLinha={(d) => ({ "data-testid": `doc-${d.id}` })}
          testId="doc-list"
        />
      </section>

      <ConfirmarApagar
        aberto={!!apagando}
        titulo="Apagar este material?"
        descricao={apagando ? `"${apagando.title}" sai da base e a IA deixa de usar. Para só tirar de uso, arquive.` : null}
        acao="Apagar material"
        aoConfirmar={confirmarApagar}
        aoFechar={() => setApagando(null)}
        testId="doc-apagar-confirmar"
      />
    </div>
  );
}

const FATO_VAZIO: EntradaFato = { title: "", category: "geral", question: "", fact: "", always_include: true, status: "confirmed", expires_at: null };

/** A nota em cima do formulário de um fato novo: de onde ele veio e o que conferir. */
export interface NotaDoFato {
  texto: string;
  aviso?: string | null;
}

/** "Sempre no prompt" e "Revisar", quando valem. */
function SelosDoFato({ f }: { f: KnowledgeFact }) {
  if (!f.always_include && f.status === "confirmed") return null;
  return (
    <span className={s.selos}>
      {f.always_include ? <Selo tom="ciano" compacto>Sempre no prompt</Selo> : null}
      {f.status !== "confirmed" ? <Estado tom="atencao" rotulo="Revisar" /> : null}
    </span>
  );
}

/**
 * IA > Conhecimento > Fatos: informações confirmadas que entram sempre no prompt.
 * `nota` aparece em cima do formulário enquanto ele é de um fato novo; quando
 * ela chega, recebe o foco (tabIndex -1) e a tela rola até ela
 * (scrollIntoView com block "start"); nenhum campo recebe o foco;
 * `aoCancelar` é chamado no Cancelar do formulário.
 */
export function FatosPanel({ inicial, aoSalvar, nota, aoCancelar }: {
  inicial?: Partial<EntradaFato>;
  aoSalvar?: (f: KnowledgeFact) => void;
  nota?: NotaDoFato;
  aoCancelar?: () => void;
} = {}) {
  const { data: fatos, isLoading } = useKnowledgeFacts();
  const salvar = useSaveKnowledgeFact();
  const apagar = useDeleteKnowledgeFact();
  const [editando, setEditando] = useState<EntradaFato | null>(inicial ? { ...FATO_VAZIO, ...inicial } : null);
  // O fato salvo: a linha brilha na lista e vem para a vista (sem aviso de sucesso).
  const [destaque, setDestaque] = useState<string | null>(null);
  const [apagando, setApagando] = useState<KnowledgeFact | null>(null);
  const refDaNota = useRef<HTMLDivElement>(null);
  const temNota = !!nota;
  useEffect(() => {
    // O fato chegou: o foco vai para a nota, nunca para um campo (abriria o
    // teclado no celular), e a tela rola até ela.
    if (!temNota) return;
    refDaNota.current?.focus();
    refDaNota.current?.scrollIntoView?.({ block: "start" });
  }, [temNota]);

  const gravar = async () => {
    if (!editando) return;
    try {
      const f = await salvar.mutateAsync(editando);
      setEditando(null);
      setDestaque(f.id);
      aoSalvar?.(f);
    } catch (e) {
      erro(e, "Não foi possível salvar o fato.");
    }
  };

  // Ao abrir a edição de um fato da lista (que pode estar bem abaixo), o formulário vem à
  // vista, em cima, com o foco no título.
  const idEmEdicao = editando?.id ?? null;
  useEffect(() => {
    if (!idEmEdicao) return;
    const titulo = document.getElementById("fato-titulo");
    titulo?.closest<HTMLElement>('[data-testid="fact-form"]')?.scrollIntoView?.({ block: "start" });
    titulo?.focus({ preventScroll: true });
  }, [idEmEdicao]);

  const editar = (f: KnowledgeFact) =>
    setEditando({ id: f.id, title: f.title, category: f.category, question: f.question, fact: f.fact, always_include: f.always_include, status: f.status === "confirmed" ? "confirmed" : "needs_review", expires_at: f.expires_at });

  const confirmarApagar = () => {
    const f = apagando;
    setApagando(null);
    if (f) apagar.mutateAsync(f.id).catch((e) => erro(e, `Não foi possível apagar "${f.title}". Tente de novo.`));
  };

  const colunas: ColunaDaTabela<KnowledgeFact>[] = [
    {
      id: "fato",
      titulo: "Fato",
      principal: true,
      celula: (f) => (
        <span className={s.celulaDupla}>
          <span className={s.celulaTitulo}>{f.title}</span>
          {/* A pergunta do cliente, quando há, como antes: o que faz a IA usar o fato. */}
          {f.question ? <span className={s.celulaApoio} data-testid="fact-question">{f.question}</span> : null}
          <span className={s.celulaApoio}>{f.fact}</span>
        </span>
      ),
    },
    { id: "categoria", titulo: "Categoria", esconderAbaixoDe: 1280, celula: (f) => f.category },
    { id: "uso", titulo: "Uso", celula: (f) => <SelosDoFato f={f} /> },
  ];

  return (
    <div className={s.secoes} data-testid="knowledge-facts">
      {/* scroll-mt na nota: ao rolar até ela, o topo fixo do celular não a cobre. */}
      {editando && nota && !editando.id && (
        <div ref={refDaNota} tabIndex={-1} className="scroll-mt-24 space-y-2 [overflow-wrap:anywhere] focus:outline-none" data-testid="fato-sugerido-nota">
          <p className="text-sm font-medium" style={{ color: "var(--via-tinta)" }}>{nota.texto}</p>
          {nota.aviso ? (
            <div data-testid="fato-sugerido-aviso"><Aviso tom="atencao" compacto>{nota.aviso}</Aviso></div>
          ) : null}
        </div>
      )}
      {editando && (
        <Cartao ariaLabelledby="fato-form-titulo" className="scroll-mt-24" data-testid="fact-form">
          <CartaoTopo id="fato-form-titulo" titulo={editando.id ? "Editar fato" : "Novo fato"} apoio="Curto e exato, do jeito que a IA deve dizer." />
          <div className={s.grade} data-colunas="2">
            <Campo
              id="fato-titulo" rotulo="Título" maxLength={200} value={editando.title} onChange={(e) => setEditando({ ...editando, title: e.target.value })}
              placeholder="Prazo de entrega" data-testid="fact-title" data-assistente-alvo={ALVOS.campoTituloDoFato}
            />
            <CampoDeEscolha id="fato-categoria" rotulo="Categoria">
              <Select value={editando.category} onValueChange={(v) => setEditando({ ...editando, category: v })}>
                <SelectTrigger id="fato-categoria" className={classesCampo.gatilho} aria-label="Categoria"><SelectValue /></SelectTrigger>
                <SelectContent>{CATEGORIAS_FATO.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </CampoDeEscolha>
            <Campo
              id="fato-pergunta" rotulo="Pergunta que o cliente faz (opcional)" maxLength={500} className={s.inteira}
              value={editando.question ?? ""} onChange={(e) => setEditando({ ...editando, question: e.target.value })} placeholder="Quanto tempo demora a entrega?"
            />
            <AreaTexto
              id="fato-texto" rotulo="Fato (exatamente como a IA deve dizer)" linhas={3} maxCaracteres={2000} className={s.inteira}
              value={editando.fact} onChange={(e) => setEditando({ ...editando, fact: e.target.value })}
              dica="Fato é curto e exato. Texto longo vai em Documentos."
              data-testid="fact-text" data-assistente-alvo={ALVOS.campoTextoDoFato}
            />
            <LinhaDoInterruptor texto="Sempre no prompt">
              <Switch checked={editando.always_include} onCheckedChange={(v) => setEditando({ ...editando, always_include: v })} aria-label="Sempre no prompt" />
            </LinhaDoInterruptor>
            <Campo
              id="fato-validade" rotulo="Válido até (opcional)" type="date"
              value={editando.expires_at?.slice(0, 10) ?? ""}
              onChange={(e) => setEditando({ ...editando, expires_at: e.target.value ? `${e.target.value}T23:59:59` : null })}
            />
          </div>
          <div className={s.botoes}>
            <Botao
              onClick={gravar} carregando={salvar.isPending} disabled={!editando.title.trim() || !editando.fact.trim()}
              data-testid="fact-save" data-assistente-alvo={ALVOS.salvarFato}
            >
              Salvar fato
            </Botao>
            <Botao variante="discreto" onClick={() => { setEditando(null); aoCancelar?.(); }}>Cancelar</Botao>
          </div>
        </Cartao>
      )}

      <section className={s.secaoDeLista} aria-labelledby="fatos-titulo">
        <CartaoTopo
          id="fatos-titulo"
          titulo="Fatos"
          apoio="Preços, prazos, endereço, horários, políticas. Os marcados como sempre no prompt vão em toda resposta; os outros, quando a busca acha."
          acao={!editando ? (
            <Botao variante="contorno" tamanho="compacto" icone={<Plus size={18} strokeWidth={1.5} />} onClick={() => setEditando({ ...FATO_VAZIO })} data-testid="fact-new">
              Novo fato
            </Botao>
          ) : null}
        />
        <Tabela<KnowledgeFact>
          rotulo="Fatos"
          linhas={fatos ?? []}
          chave={(f) => f.id}
          colunas={colunas}
          carregando={isLoading}
          destaque={destaque}
          aoAbrir={editar}
          vazio={
            <EstadoVazio
              forma="tabela"
              oQueFalta="Nenhum fato ainda"
              porQueImporta="Cadastre o que a IA precisa dizer sempre igual: preço, prazo, endereço."
              acao={null}
              nivelTitulo={3}
            />
          }
          acoes={(f) => (
            <MenuDaLinha rotulo={`Ações para ${f.title}`} testId="fact-acoes">
              <DropdownMenuItem onSelect={() => editar(f)}>
                <Pencil className={ICONE_MENU} strokeWidth={1.5} />
                Editar
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setApagando(f)} data-testid="fact-delete">
                <Trash2 className={ICONE_MENU} strokeWidth={1.5} />
                Apagar
              </DropdownMenuItem>
            </MenuDaLinha>
          )}
          celular={{ titulo: (f) => f.title, detalhe: (f) => [f.question, f.fact].filter(Boolean).join(" · "), lado: (f) => <SelosDoFato f={f} /> }}
          testId="fact-list"
        />
      </section>

      <ConfirmarApagar
        aberto={!!apagando}
        titulo="Apagar este fato?"
        descricao={apagando ? `"${apagando.title}" sai da base, e a IA deixa de usar nas respostas.` : null}
        acao="Apagar fato"
        aoConfirmar={confirmarApagar}
        aoFechar={() => setApagando(null)}
        testId="fato-apagar-confirmar"
      />
    </div>
  );
}

/** IA > Conhecimento > Pendências: perguntas que a IA não soube responder. */
export function PendenciasPanel() {
  const { data: pendencias, isLoading } = useUnansweredQuestions();
  const resolver = useResolveUnanswered();
  const [virandoFato, setVirandoFato] = useState<UnansweredQuestion | null>(null);

  if (virandoFato) {
    return (
      <div className={s.secoes}>
        <p className={s.texto}>Responda a pergunta como um fato. A pendência fecha quando você salvar.</p>
        <FatosPanel
          inicial={{ title: virandoFato.question.slice(0, 80), question: virandoFato.question, fact: "", always_include: false }}
          aoSalvar={(f) => { resolver.mutateAsync({ id: virandoFato.id, status: "resolved", factId: f.id }).catch((e) => erro(e, "Não foi possível fechar a pendência.")); setVirandoFato(null); }}
        />
        <div className={s.botoes}>
          <Botao variante="discreto" onClick={() => setVirandoFato(null)}>Voltar às pendências</Botao>
        </div>
      </div>
    );
  }

  const quando = (p: UnansweredQuestion) => [formatDateTime(p.created_at), p.context].filter(Boolean).join(" · ");
  const colunas: ColunaDaTabela<UnansweredQuestion>[] = [
    {
      id: "pergunta",
      titulo: "Pergunta",
      principal: true,
      celula: (p) => (
        <span className={s.celulaDupla}>
          <span className={s.celulaTitulo}>{p.question}</span>
          <span className={s.celulaApoio}>{quando(p)}</span>
        </span>
      ),
    },
  ];

  return (
    <section className={s.secaoDeLista} aria-labelledby="pendencias-titulo" data-testid="knowledge-unanswered">
      <CartaoTopo
        id="pendencias-titulo"
        titulo="Pendências"
        apoio="Quando a IA diz que vai confirmar com a equipe, a pergunta cai aqui. O texto vem da conversa, sem revisão: confira antes de virar fato."
      />
      <Tabela<UnansweredQuestion>
        rotulo="Pendências"
        linhas={pendencias ?? []}
        chave={(p) => p.id}
        colunas={colunas}
        carregando={isLoading}
        aoAbrir={setVirandoFato}
        vazio={
          <EstadoVazio
            forma="tabela"
            oQueFalta="Nenhuma pendência"
            porQueImporta="A IA respondeu tudo com a base atual."
            acao={null}
            nivelTitulo={3}
          />
        }
        acoes={(p) => (
          <MenuDaLinha rotulo={`Ações para a pergunta ${p.question.slice(0, 60)}`} testId="unanswered-acoes">
            <DropdownMenuItem onSelect={() => setVirandoFato(p)} data-testid="unanswered-to-fact">
              <Plus className={ICONE_MENU} strokeWidth={1.5} />
              Virar fato
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => resolver.mutateAsync({ id: p.id, status: "ignored" }).catch((e) => erro(e, "Não foi possível ignorar a pergunta."))}>
              <Archive className={ICONE_MENU} strokeWidth={1.5} />
              Ignorar
            </DropdownMenuItem>
          </MenuDaLinha>
        )}
        celular={{ titulo: (p) => p.question, detalhe: quando }}
        atributosDaLinha={(p) => ({ "data-testid": `unanswered-${p.id}` })}
      />
    </section>
  );
}

/** IA > Conhecimento > Testar busca: o que a IA encontraria para uma pergunta. */
export function BuscaPanel() {
  const buscar = useSearchKnowledge();
  const [consulta, setConsulta] = useState("");
  const [resultados, setResultados] = useState<ResultadoBusca[] | null>(null);

  const rodar = async () => {
    if (!consulta.trim()) return;
    try {
      setResultados(await buscar.mutateAsync(consulta));
    } catch (e) {
      erro(e, "A busca falhou. Tente de novo.");
    }
  };

  return (
    <Cartao ariaLabelledby="busca-titulo" data-testid="knowledge-search">
      <CartaoTopo id="busca-titulo" titulo="Testar busca" apoio="Escreva como um cliente perguntaria. A busca aceita erros de digitação e sinônimos." />
      <div className={s.busca}>
        <Campo
          id="busca-consulta" rotulo="Pergunta do cliente" value={consulta} onChange={(e) => setConsulta(e.target.value)}
          placeholder="qual o prazo de entrega?" onKeyDown={(e) => { if (e.key === "Enter") void rodar(); }} data-testid="search-input"
        />
        <Botao
          variante="contorno" icone={<Search size={18} strokeWidth={1.5} />} onClick={rodar}
          carregando={buscar.isPending} disabled={!consulta.trim()} data-testid="search-run"
        >
          Buscar
        </Botao>
      </div>
      {resultados && (resultados.length === 0 ? (
        <p className={s.texto} data-testid="search-empty">Nada encontrado. Nesse caso a IA diria que vai confirmar com a equipe e registraria a pendência.</p>
      ) : (
        <ul className={s.resultados} data-testid="search-results">
          {resultados.map((r) => (
            <Cartao as="li" key={`${r.source_type}-${r.source_id}`} tom="canvas" recheio="compacto">
              <p className={s.meta}>{TIPO_RESULTADO[r.source_type] ?? r.source_type} · {r.title}</p>
              <p className={s.texto} style={{ color: "var(--via-tinta)" }}>{r.content.length > 400 ? `${r.content.slice(0, 400)}…` : r.content}</p>
            </Cartao>
          ))}
        </ul>
      ))}
    </Cartao>
  );
}
