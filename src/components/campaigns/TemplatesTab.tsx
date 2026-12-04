import { useState } from "react";
import { ArrowRight, FileText, Plus, RefreshCw } from "lucide-react";
import {
  Aviso, Botao, BotaoLink, CartaoTopo, Estado, EstadoVazio, Tabela,
  type ColunaDaTabela, type TomEstado,
} from "@/components/via";
import { TemplateDraftsList } from "@/components/campaigns/TemplateDraftsList";
import { TemplateFormDialog } from "@/components/campaigns/TemplateFormDialog";
import {
  TEMPLATE_CATEGORY_LABEL, TEMPLATE_STATUS_LABEL, useMessageTemplates, type MessageTemplate,
} from "@/hooks/useMessageTemplates";
import { s } from "./estilos";

/** A revisão da Meta: o texto diz, o ícone e a cor reforçam. */
const TOM_DA_REVISAO: Record<string, TomEstado> = {
  APPROVED: "sucesso",
  PENDING: "andamento",
  REJECTED: "erro",
};

function EstadoDoModelo({ status }: { status: string }) {
  return <Estado tom={TOM_DA_REVISAO[status] ?? "neutro"} rotulo={TEMPLATE_STATUS_LABEL[status] ?? status} />;
}

const chaveDoModelo = (t: MessageTemplate) => `${t.name}-${t.language}`;

/** Campanhas › Modelos: os modelos do WhatsApp no provedor (com a revisão de cada um) e os rascunhos do kit inicial. */
export function TemplatesTab() {
  return (
    <>
      <ModelosDoProvedor />
      <TemplateDraftsList />
    </>
  );
}

function ModelosDoProvedor() {
  const { data, isLoading, error, refetch, isFetching } = useMessageTemplates();
  const [formOpen, setFormOpen] = useState(false);
  // A Evolution API não tem modelos (só a API Oficial e o Zernio). Nesse caso a
  // consulta nem roda: mostramos o porquê no lugar da lista e dos botões.
  const provedorSemModelo = !data && !isLoading && !error;

  if (provedorSemModelo) {
    // Compacto e sem o esboço das linhas: o bloqueio não pode parecer uma lista carregando.
    return (
      <div data-testid="modelos-sem-provedor">
        <EstadoVazio
          compacto
          icone={<FileText size={20} strokeWidth={1.5} />}
          oQueFalta="Modelos não valem para o seu canal"
          porQueImporta="Os modelos existem só na API Oficial da Meta e no Zernio. Com a Evolution API, as mensagens de campanha saem como conversa normal."
          acao={
            <BotaoLink to="/settings/canais" variante="contorno" iconeDepois={<ArrowRight size={18} strokeWidth={1.5} />}>
              Configurar canais
            </BotaoLink>
          }
        />
      </div>
    );
  }

  const colunas: ColunaDaTabela<MessageTemplate>[] = [
    { id: "nome", titulo: "Nome", celula: (t) => <span className={s.codigo}>{t.name}</span> },
    { id: "estado", titulo: "Revisão", celula: (t) => <EstadoDoModelo status={t.status} /> },
    { id: "categoria", titulo: "Categoria", celula: (t) => TEMPLATE_CATEGORY_LABEL[t.category] ?? t.category },
    { id: "idioma", titulo: "Idioma", celula: (t) => t.language },
    { id: "variaveis", titulo: "Variáveis", numero: true, celula: (t) => t.param_count },
    {
      id: "texto",
      titulo: "Texto",
      esconderAbaixoDe: 1280,
      celula: (t) => <span className={s.textoDoModelo} title={t.body_text}>{t.body_text}</span>,
    },
  ];

  // "Modelos do WhatsApp", e não "aprovados": a lista traz também os em revisão e os rejeitados.
  return (
    <section className={s.secao} aria-labelledby="modelos-titulo" data-testid="modelos-do-provedor">
      <CartaoTopo
        id="modelos-titulo"
        titulo="Modelos do WhatsApp"
        apoio="O WhatsApp só deixa começar conversa de negócio com um modelo aprovado. A situação vem direto da Meta."
        acao={
          <span className={s.botoes}>
            <Botao
              variante="contorno"
              tamanho="compacto"
              icone={<RefreshCw size={18} strokeWidth={1.5} />}
              onClick={() => refetch()}
              carregando={isFetching && !isLoading}
              data-testid="modelos-atualizar"
            >
              Atualizar
            </Botao>
            <Botao
              tamanho="compacto"
              icone={<Plus size={18} strokeWidth={1.75} />}
              onClick={() => setFormOpen(true)}
              data-testid="modelo-novo"
            >
              Novo modelo
            </Botao>
          </span>
        }
      />

      {error ? (
        // O testid de erro é o que os e2e procuram para dizer que a tela quebrou.
        <div data-testid="error-state">
          <Aviso
            tom="erro"
            titulo="Não foi possível carregar os modelos"
            acao={
              <Botao variante="contorno" tamanho="compacto" onClick={() => refetch()}>
                Tentar de novo
              </Botao>
            }
          >
            {error instanceof Error && error.message ? error.message : "Tente de novo em instantes."}
          </Aviso>
        </div>
      ) : (
        <Tabela<MessageTemplate>
          rotulo="Modelos do WhatsApp"
          linhas={data?.templates ?? []}
          chave={chaveDoModelo}
          colunas={colunas}
          carregando={isLoading}
          vazio={
            <EstadoVazio
              forma="tabela"
              nivelTitulo={3}
              icone={<FileText size={20} strokeWidth={1.5} />}
              oQueFalta="Nenhum modelo ainda"
              porQueImporta="As campanhas de WhatsApp começam a conversa com um modelo aprovado."
              acao={
                <Botao icone={<Plus size={18} strokeWidth={1.75} />} onClick={() => setFormOpen(true)}>
                  Criar o primeiro modelo
                </Botao>
              }
            />
          }
          celular={{
            titulo: (t) => <span className={s.codigo}>{t.name}</span>,
            detalhe: (t) => t.body_text,
            lado: (t) => <EstadoDoModelo status={t.status} />,
          }}
          atributosDaLinha={() => ({ "data-testid": "modelo-linha" })}
        />
      )}

      <TemplateFormDialog open={formOpen} onOpenChange={setFormOpen} />
    </section>
  );
}
