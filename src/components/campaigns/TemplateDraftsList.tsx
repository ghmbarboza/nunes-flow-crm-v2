import { useState } from "react";
import { toast } from "sonner";
import { Send, Trash2 } from "lucide-react";
import { Botao, CartaoTopo, Estado, Tabela, type ColunaDaTabela, type TomEstado } from "@/components/via";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { MenuDaLinha } from "@/components/listas/MenuDaLinha";
import { Confirmar } from "@/components/settings/Confirmar";
import { useWhatsAppSetup } from "@/hooks/useWhatsAppConfig";
import { TEMPLATE_CATEGORY_LABEL } from "@/hooks/useMessageTemplates";
import {
  useDeleteTemplateDraft, useSubmitTemplateDraft, useWhatsappTemplateDrafts, type WhatsappTemplateDraft,
} from "@/hooks/useWhatsappTemplateDrafts";
import { ICONE_MENU, s } from "./estilos";

const ESTADO: Record<string, { rotulo: string; tom: TomEstado }> = {
  draft: { rotulo: "Rascunho", tom: "neutro" },
  submitted: { rotulo: "Enviado para aprovação", tom: "sucesso" },
  error: { rotulo: "Falhou", tom: "erro" },
};

function EstadoDoRascunho({ status }: { status: string }) {
  const e = ESTADO[status] ?? { rotulo: status, tom: "neutro" as const };
  return <Estado tom={e.tom} rotulo={e.rotulo} />;
}

/**
 * Campanhas › Modelos › Rascunhos: modelos do kit inicial no formato da Meta,
 * prontos para enviar quando a org tiver a API oficial conectada.
 */
export function TemplateDraftsList() {
  const { data: drafts } = useWhatsappTemplateDrafts();
  const enviar = useSubmitTemplateDraft();
  const apagar = useDeleteTemplateDraft();
  const { data: canal } = useWhatsAppSetup();
  const oficial = !!canal?.temProvedorOficial;
  const [apagando, setApagando] = useState<WhatsappTemplateDraft | null>(null);

  if (!drafts || drafts.length === 0) return null;

  // Sem aviso de sucesso: a situação da linha muda para "Enviado para aprovação".
  const submeter = async (d: WhatsappTemplateDraft) => {
    try {
      await enviar.mutateAsync(d);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar.");
    }
  };

  // Sem aviso de sucesso: a linha some. Na falha, avisa e a confirmação fica aberta.
  const confirmarApagar = async () => {
    if (!apagando) return;
    try {
      await apagar.mutateAsync(apagando.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível apagar o rascunho.");
      throw e;
    }
  };

  const podeEnviar = (d: WhatsappTemplateDraft) => d.status !== "submitted";
  const enviando = (d: WhatsappTemplateDraft) => enviar.isPending && enviar.variables?.id === d.id;

  // A ação principal da linha fica à vista (no "..." ela se escondia). A que está indo gira
  // e segura o foco; as outras esperam. Sem provedor oficial, trava (o topo diz o porquê).
  const botaoEnviar = (d: WhatsappTemplateDraft, rotulo: string) => (
    <Botao
      variante="contorno"
      tamanho="compacto"
      icone={<Send size={18} strokeWidth={1.5} />}
      onClick={() => void submeter(d)}
      disabled={!oficial || (enviar.isPending && !enviando(d))}
      carregando={enviando(d)}
      aria-label={`Enviar para aprovação o modelo ${d.name}`}
      data-testid={`template-draft-enviar-${d.name}`}
    >
      {rotulo}
    </Botao>
  );

  const colunas: ColunaDaTabela<WhatsappTemplateDraft>[] = [
    {
      id: "nome",
      titulo: "Nome",
      celula: (d) => (
        <span className={s.celulaDupla}>
          <span className={s.codigo}>{d.name}</span>
          <span className={s.textoDoModelo}>{d.body_text}</span>
          {d.error ? <span className={s.celulaErro}>{d.error}</span> : null}
        </span>
      ),
    },
    { id: "categoria", titulo: "Categoria", celula: (d) => TEMPLATE_CATEGORY_LABEL[d.category] ?? d.category },
    { id: "idioma", titulo: "Idioma", celula: (d) => d.language },
    { id: "estado", titulo: "Situação", celula: (d) => <EstadoDoRascunho status={d.status} /> },
    {
      id: "enviar",
      titulo: "Enviar para aprovação",
      tituloOculto: true,
      interativa: true,
      celula: (d) => (podeEnviar(d) ? botaoEnviar(d, "Enviar para aprovação") : null),
    },
  ];

  return (
    <section className={s.secao} aria-labelledby="rascunhos-titulo" data-testid="template-drafts">
      <CartaoTopo
        id="rascunhos-titulo"
        titulo="Rascunhos do kit inicial"
        apoio={
          oficial
            ? "Já no formato da Meta, com as variáveis numeradas e os exemplos. Envie para aprovação quando quiser."
            : "Já no formato da Meta. Para enviar para aprovação, conecte a API Oficial da Meta ou o Zernio."
        }
      />
      <Tabela<WhatsappTemplateDraft>
        rotulo="Rascunhos do kit inicial"
        linhas={drafts}
        chave={(d) => d.id}
        colunas={colunas}
        vazio={null}
        acoes={(d) => (
          <MenuDaLinha rotulo={`Ações para ${d.name}`} testId={`template-draft-acoes-${d.name}`}>
            <DropdownMenuItem onSelect={() => setApagando(d)}>
              <Trash2 className={ICONE_MENU} strokeWidth={1.5} />
              Apagar rascunho
            </DropdownMenuItem>
          </MenuDaLinha>
        )}
        celular={{
          titulo: (d) => <span className={s.codigo}>{d.name}</span>,
          detalhe: (d) => d.error ?? d.body_text,
          // No celular, "Enviar" curto sob a situação: o rótulo inteiro deixaria uns 60 px
          // para o nome do modelo em 390. O nome para o leitor de tela é o mesmo.
          lado: (d) =>
            podeEnviar(d) ? (
              <span className={s.ladoDaLinha}>
                <EstadoDoRascunho status={d.status} />
                {botaoEnviar(d, "Enviar")}
              </span>
            ) : (
              <EstadoDoRascunho status={d.status} />
            ),
        }}
        atributosDaLinha={(d) => ({ "data-testid": `template-draft-${d.name}` })}
      />

      <Confirmar
        aberto={!!apagando}
        titulo={apagando ? `Apagar o rascunho ${apagando.name}?` : "Apagar o rascunho?"}
        descricao="O rascunho sai da lista de vez. O que já foi enviado para a Meta não muda."
        acao="Apagar rascunho"
        aoConfirmar={confirmarApagar}
        aoFechar={() => setApagando(null)}
        testId="template-draft-apagar-confirmar"
      />
    </section>
  );
}
