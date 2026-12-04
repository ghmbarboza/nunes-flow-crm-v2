import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { BotaoLink, CabecalhoDaTela, Pagina, type Classes } from "@/components/via";
import { CAMINHO_DA_ENTRADA, DADOS_DOS_ITENS, type ItemDasConfiguracoes } from "./catalogo";
import { abrirNoTopoOuNaAncora, focarSeOFocoSaiu, seguirAAncora } from "./rolagem";
import estilos from "./PaginaDeConfiguracao.module.css";

const s = estilos as Classes<"cabecalho">;

/**
 * A página de um item de Configurações (/settings/<item>): "Configurações", para voltar à
 * entrada, o título do item (o h1) e o conteúdo. O conteúdo começa nas seções: não traz
 * `Pagina` nem título de página, e a ação de cada seção fica no topo dela.
 *
 * O voltar é um link para a entrada, não o "voltar" do navegador: quem chegou por um aviso
 * ou pelo assistente também volta para as Configurações.
 */
export function PaginaDeConfiguracao({ item, children }: { item: ItemDasConfiguracoes; children: ReactNode }) {
  const dados = DADOS_DOS_ITENS[item];
  const { hash } = useLocation();
  // O SettingsPage remonta a página a cada item: a primeira passada é a abertura.
  const abriu = useRef(false);
  // Ao abrir: o topo do item, ou a seção da âncora (a casca não volta ao topo sozinha), que
  // segue o conteúdo enquanto ele chega. Uma âncora nova no mesmo item (o # muda sem
  // remontar) também rola até a seção dela.
  useLayoutEffect(() => {
    if (!abriu.current) {
      abriu.current = true;
      return abrirNoTopoOuNaAncora(hash);
    }
    return seguirAAncora(hash);
  }, [hash]);
  // O link tocado saiu da tela: o foco vai ao título, e o leitor de tela diz onde a pessoa está.
  useLayoutEffect(() => {
    const titulo = document.querySelector<HTMLElement>('[data-testid="config-titulo"]');
    if (titulo) titulo.tabIndex = -1;
    focarSeOFocoSaiu(titulo);
  }, []);
  return (
    <Pagina largura={dados.largura}>
      <BotaoLink
        to={CAMINHO_DA_ENTRADA}
        variante="discreto"
        tamanho="compacto"
        icone={<ArrowLeft size={18} strokeWidth={1.5} />}
        // A margem negativa igual ao recuo do botão alinha o ícone com o título.
        className="-ml-[var(--via-esp-4)] justify-self-start"
        data-testid="config-voltar"
      >
        Configurações
      </BotaoLink>
      <CabecalhoDaTela titulo={dados.titulo} testIdTitulo="config-titulo" className={s.cabecalho} />
      {/* O conteúdo entra logo depois do título. min-w-0: tabela larga rola por dentro, não estica a página. */}
      <div className="min-w-0" data-entrada style={{ "--via-ordem": 1 } as CSSProperties}>
        {children}
      </div>
    </Pagina>
  );
}
