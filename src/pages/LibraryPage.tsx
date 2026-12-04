import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowRight, BookOpen, Bot, FileText, GitBranch, MessageCircle, Plus, Shield, Zap,
  type LucideIcon,
} from "lucide-react";
import {
  Aviso, Botao, BotaoLink, Cartao, CartaoLink, CartaoTopo, Chip, Esqueleto, EstadoVazio,
} from "@/components/via";
import { TemplatePreviewDialog } from "@/components/library/TemplatePreviewDialog";
import { s } from "@/components/library/estilos";
import {
  LIBRARY_CATEGORIES, rotuloCategoria, rotuloSubcategoria,
  useActivateTemplate, useLibraryTemplates, type LibraryTemplate,
} from "@/hooks/useLibraryTemplates";
import { useEmailTemplates } from "@/hooks/useEmailTemplates";

/** Sem `?categoria=`: todos os modelos prontos. */
const TODOS = "todos";
/** Filtro dos modelos de e-mail da PRÓPRIA org: não é categoria de library_templates. */
const MEUS_MODELOS = "meus_templates";

/** Ícone por categoria: o resto da plataforma não usa emoji. */
const ICONE_CATEGORIA: Record<string, LucideIcon> = {
  email_sequence: GitBranch,
  email_template: FileText,
  followup: MessageCircle,
  automation: Zap,
  ai_faq: Bot,
  ai_objection: Shield,
};

const contagem = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

/** Resumo de uma linha para o cartão, por categoria. */
function resumo(t: Pick<LibraryTemplate, "category" | "content">): string {
  const c = (t.content ?? {}) as Record<string, unknown>;
  const n = (k: string) => (Array.isArray(c[k]) ? (c[k] as unknown[]).length : 0);
  switch (t.category) {
    case "email_sequence": return contagem(n("steps"), "e-mail", "e-mails");
    case "followup": return contagem(n("steps"), "tentativa", "tentativas");
    case "ai_faq": return contagem(n("faqs"), "pergunta", "perguntas");
    case "ai_objection": return contagem(n("objections"), "objeção", "objeções");
    case "automation": return contagem(n("actions"), "ação", "ações");
    default: return "modelo único";
  }
}

function GradeCarregando() {
  return (
    <div className={s.grade} role="status">
      <span className="sr-only">Carregando os modelos</span>
      {[0, 1, 2, 3, 4, 5].map((i) => <Esqueleto key={i} forma="bloco" altura={176} raio="card" />)}
    </div>
  );
}

/** A falha de leitura, com o `error-state` que os e2e procuram para dizer que a tela quebrou. */
function ErroAoCarregar({ titulo, erro, aoTentar }: { titulo: string; erro: unknown; aoTentar: () => void }) {
  return (
    <div data-testid="error-state">
      <Aviso
        tom="erro"
        titulo={titulo}
        acao={
          <Botao variante="contorno" tamanho="compacto" onClick={aoTentar}>
            Tentar de novo
          </Botao>
        }
      >
        {erro instanceof Error && erro.message ? erro.message : "Tente de novo em instantes."}
      </Aviso>
    </div>
  );
}

export default function LibraryPage() {
  // A categoria mora no endereço (`?categoria=`): os estados vazios das outras telas
  // linkam já filtrados, e trocar a categoria aqui escreve no endereço.
  const [params, setParams] = useSearchParams();
  const bruto = params.get("categoria");
  const categoria = bruto && bruto !== TODOS ? bruto : null;
  const trocarCategoria = (valor: string) => {
    const proximos = new URLSearchParams(params);
    if (valor === TODOS) proximos.delete("categoria");
    else proximos.set("categoria", valor);
    setParams(proximos, { replace: true });
  };

  const [preview, setPreview] = useState<LibraryTemplate | null>(null);
  const navigate = useNavigate();

  // Busca sempre tudo e filtra no cliente: são 16 registros globais e sem
  // paginação, então trocar de categoria não precisa de ida ao servidor.
  const { data: modelos, isLoading, error, refetch } = useLibraryTemplates();
  const ativar = useActivateTemplate();
  // "Meus modelos": os modelos de e-mail da org, lado a lado com os prontos. O editor
  // continua em /email-templates.
  const {
    data: meusModelos, isLoading: loadingMeus, error: erroDosMeus, refetch: recarregarMeus,
  } = useEmailTemplates();

  const visiveis = useMemo(
    () => (modelos ?? []).filter((m) => !categoria || m.category === categoria),
    [modelos, categoria],
  );

  const opcoes = useMemo(() => {
    const total = (valor: string) => (modelos ? modelos.filter((m) => m.category === valor).length : undefined);
    return [
      { valor: TODOS, rotulo: "Todos", total: modelos?.length, testId: "library-filtro-todos" },
      ...LIBRARY_CATEGORIES.map((c) => ({
        valor: c.value as string,
        rotulo: c.label as string,
        total: total(c.value),
        testId: `library-filtro-${c.value}`,
      })),
      { valor: MEUS_MODELOS, rotulo: "Meus modelos", total: meusModelos?.length, testId: "library-filtro-meus-templates" },
    ];
  }, [modelos, meusModelos]);
  const escolhida = categoria ?? TODOS;

  const usar = (t: LibraryTemplate) => {
    ativar.mutate(t, {
      onSuccess: ({ destino }) => {
        setPreview(null);
        // O aviso fica: a tela de destino mostra o modelo, mas não que ele precisa de ajuste.
        toast.success("Modelo ativado. Personalize antes de publicar.");
        navigate(destino);
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível ativar o modelo."),
    });
  };

  const meus = categoria === MEUS_MODELOS;
  const listaDosMeus = meusModelos ?? [];

  let conteudo;
  if (meus) {
    conteudo = (
      <section className={s.secao} aria-labelledby="biblioteca-meus-titulo">
        <CartaoTopo
          id="biblioteca-meus-titulo"
          titulo="Meus modelos"
          apoio="Os modelos de e-mail da sua empresa. Abra um para editar."
          acao={
            listaDosMeus.length > 0 ? (
              <BotaoLink
                to="/email-templates"
                variante="contorno"
                tamanho="compacto"
                iconeDepois={<ArrowRight size={18} strokeWidth={1.5} />}
                data-testid="library-gerenciar-meus"
              >
                Gerenciar meus modelos
              </BotaoLink>
            ) : null
          }
        />
        {loadingMeus ? (
          <GradeCarregando />
        ) : erroDosMeus && !meusModelos ? (
          // Sem isso a falha virava o vazio, que manda criar um modelo que já existe. Uma
          // releitura que falha com a lista já lida deixa a lista na tela.
          <ErroAoCarregar titulo="Não foi possível carregar os seus modelos" erro={erroDosMeus} aoTentar={() => recarregarMeus()} />
        ) : listaDosMeus.length === 0 ? (
          <EstadoVazio
            forma="cartao"
            nivelTitulo={3}
            icone={<FileText size={20} strokeWidth={1.5} />}
            oQueFalta="Nenhum modelo de e-mail seu ainda"
            porQueImporta="Crie um do zero no editor ou ative um modelo pronto da categoria Modelos."
            acao={
              <>
                <BotaoLink to="/email-templates" icone={<Plus size={18} strokeWidth={1.75} />}>
                  Criar modelo
                </BotaoLink>
                <Botao variante="contorno" onClick={() => trocarCategoria("email_template")}>
                  Ver modelos prontos
                </Botao>
              </>
            }
          />
        ) : (
          <ul className={s.grade} data-testid="library-grid-meus">
            {listaDosMeus.map((t) => (
              <li key={t.id} className={s.itemDaGrade}>
                {/* O cartão inteiro leva ao editor: o hover é o do kit. */}
                <CartaoLink to="/email-templates" className={s.meu} data-testid="library-card-meu">
                  <div className={s.topo}>
                    <span className={s.icone} aria-hidden="true">
                      <FileText size={16} strokeWidth={1.5} />
                    </span>
                    <h3 className={s.titulo}>{t.name}</h3>
                  </div>
                  <p className={s.descricao}>{t.subject}</p>
                  <p className={s.meta}>
                    Meu modelo{t.from_template_id ? " · nasceu de um modelo da Biblioteca" : ""}
                  </p>
                </CartaoLink>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  } else {
    conteudo = (
      <section className={s.secao} aria-labelledby="biblioteca-titulo">
        <CartaoTopo
          id="biblioteca-titulo"
          titulo={categoria ? rotuloCategoria(categoria) : "Todos os modelos"}
          apoio="Ative um modelo e ajuste do seu jeito. O original não muda."
        />
        {isLoading ? (
          <GradeCarregando />
        ) : error ? (
          <ErroAoCarregar titulo="Não foi possível carregar os modelos" erro={error} aoTentar={() => refetch()} />
        ) : visiveis.length === 0 ? (
          <EstadoVazio
            forma="cartao"
            nivelTitulo={3}
            icone={<BookOpen size={20} strokeWidth={1.5} />}
            oQueFalta="Nenhum modelo nesta categoria"
            porQueImporta="Escolha outra categoria ou veja todos os modelos."
            acao={null}
            filtrado={{
              texto: "Nenhum modelo nesta categoria",
              aoLimpar: (
                <Botao variante="contorno" onClick={() => trocarCategoria(TODOS)} data-testid="library-ver-todos">
                  Ver todos
                </Botao>
              ),
            }}
          />
        ) : (
          <ul className={s.grade} data-testid="library-grid">
            {visiveis.map((t) => {
              const Icone = ICONE_CATEGORIA[t.category] ?? BookOpen;
              const idTitulo = `modelo-${t.id}-titulo`;
              return (
                <Cartao as="li" key={t.id} className={s.modelo} data-testid="library-card">
                  <div className={s.topo}>
                    <span className={s.icone} aria-hidden="true">
                      <Icone size={16} strokeWidth={1.5} />
                    </span>
                    <h3 id={idTitulo} className={s.titulo} data-testid="library-card-titulo">{t.title}</h3>
                  </div>
                  <p className={s.descricao}>{t.description}</p>
                  <p className={s.meta}>
                    {rotuloCategoria(t.category)} · {rotuloSubcategoria(t.subcategory)} · {resumo(t)}
                  </p>
                  {/* Cobre o cartão: o clique em qualquer ponto abre a prévia. */}
                  <Botao
                    variante="contorno"
                    tamanho="compacto"
                    className={s.abrir}
                    onClick={() => setPreview(t)}
                    aria-describedby={idTitulo}
                    data-testid="library-ver-modelo"
                  >
                    Ver modelo
                  </Botao>
                </Cartao>
              );
            })}
          </ul>
        )}
      </section>
    );
  }

  return (
    <div className={s.pilha}>
      {/* As categorias em chips que quebram linha: todas à vista no computador e no
          celular. O seletor que rolava de lado escondia "Meus modelos" em 1280 e cinco
          delas em 390. */}
      <div role="group" aria-label="Categorias da Biblioteca" className={s.filtros} data-testid="library-filtros">
        {opcoes.map((o) => (
          <Chip
            key={o.valor}
            rotulo={o.rotulo}
            total={o.total}
            selecionado={o.valor === escolhida}
            aoClicar={() => {
              if (o.valor !== escolhida) trocarCategoria(o.valor);
            }}
            testId={o.testId}
          />
        ))}
      </div>

      {conteudo}

      <TemplatePreviewDialog
        template={preview}
        onOpenChange={(open) => !open && setPreview(null)}
        onUsar={usar}
        ativando={ativar.isPending}
      />
    </div>
  );
}
