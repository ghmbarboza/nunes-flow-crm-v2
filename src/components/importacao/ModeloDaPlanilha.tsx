import { Fragment, useId, useState, type ReactNode } from "react";
import { Download } from "lucide-react";
import { Botao, Cartao, CartaoTopo, CampoDeEscolha, Segmentado, useMidia } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { s } from "@/components/importacao/estilos";
import { TEXTO_BAIXAR_MODELO, TEXTO_RESPONSAVEL_NO_MODELO, TITULO_MODELO } from "@/components/importacao/textos";
import { downloadCsv } from "@/lib/csv";
import { IMPORT_KIND_LABELS, type ImportKind } from "@/lib/importacao";
import { MODELOS_DA_PLANILHA, csvDoModelo, ordemDosModelos } from "@/lib/planilhaModelo";

/**
 * Abaixo de 640 px o Segmentado não cabe com os quatro tipos: ele rola de lado e o
 * último ("Atividades") fica cortado no fim da faixa. Aí a escolha vira uma lista.
 */
export const CONSULTA_DO_TIPO_EM_LISTA = "(max-width: 639px)";

const ROTULO_DO_TIPO = "Tipo da planilha";

/**
 * O formato ideal da planilha, antes de subir: um tipo por vez (Negócios primeiro), as
 * colunas na ordem, cada uma com um exemplo, e o botão que baixa o modelo daquele tipo
 * (só o cabeçalho). Os nomes são os que o importador reconhece sozinho. É um bloco dentro
 * do cartão do importador: tom canvas. A escolha do tipo é o Segmentado no computador e
 * uma lista no celular, com todos os tipos à vista.
 */
export function ModeloDaPlanilha({ tipos }: { tipos: readonly ImportKind[] }): JSX.Element | null {
  const abas = ordemDosModelos(tipos);
  const [aba, setAba] = useState<ImportKind | undefined>(abas[0]);
  const idTitulo = useId();
  const emLista = useMidia(CONSULTA_DO_TIPO_EM_LISTA);
  if (!abas.length) return null;
  // Os tipos podem mudar por fora: a escolha guardada que saiu volta para a primeira.
  const ativa = aba && abas.includes(aba) ? aba : abas[0];
  const idDoTipo = `${idTitulo}-tipo`;
  return (
    <Cartao tom="canvas" recheio="compacto" ariaLabelledby={idTitulo} data-testid="modelo-planilha">
      <div className="grid gap-3">
        <CartaoTopo nivel={3} id={idTitulo} titulo={TITULO_MODELO} />
        {emLista ? (
          <CampoDeEscolha id={idDoTipo} rotulo={ROTULO_DO_TIPO}>
            <Select value={ativa} onValueChange={(v) => setAba(v as ImportKind)}>
              <SelectTrigger id={idDoTipo} className={classesCampo.gatilho} data-testid="modelo-tipo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {abas.map((t) => (
                  <SelectItem key={t} value={t}>{IMPORT_KIND_LABELS[t]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </CampoDeEscolha>
        ) : (
          <Segmentado<ImportKind>
            rotulo={ROTULO_DO_TIPO}
            opcoes={abas.map((t) => ({ valor: t, rotulo: IMPORT_KIND_LABELS[t], testId: `modelo-aba-${t}` }))}
            valor={ativa}
            aoMudar={setAba}
            className="justify-self-start"
          />
        )}
        <div className="grid gap-3" data-testid={`modelo-${ativa}`}>
          <ColunasDoModelo tipo={ativa} />
          <div className={s.modeloRodape}>
            <p className={s.meta}>
              {MODELOS_DA_PLANILHA[ativa].nota} {TEXTO_RESPONSAVEL_NO_MODELO}
            </p>
            <Botao
              variante="contorno"
              tamanho="compacto"
              icone={<Download size={18} strokeWidth={1.5} />}
              onClick={() => downloadCsv(MODELOS_DA_PLANILHA[ativa].arquivo, csvDoModelo(ativa))}
              data-testid={`modelo-baixar-${ativa}`}
            >
              {TEXTO_BAIXAR_MODELO}
            </Botao>
          </div>
        </div>
      </div>
    </Cartao>
  );
}

/**
 * As colunas na ordem da planilha, cada uma numa caixinha com o nome e um exemplo.
 * Quebram em linhas quando não cabem: todas ficam à vista, sem rolagem de lado
 * (numa tabela larga, as últimas sumiam no fim da caixa).
 */
function ColunasDoModelo({ tipo }: { tipo: ImportKind }) {
  const { colunas } = MODELOS_DA_PLANILHA[tipo];
  return (
    // role="list": sem o marcador (o reset do Tailwind), o VoiceOver do Safari deixa de ler como lista.
    <ol
      role="list"
      aria-label={`Colunas da planilha de ${IMPORT_KIND_LABELS[tipo].toLowerCase()}, na ordem`}
      className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2 p-0"
    >
      {colunas.map((c) => (
        <li key={c.nome} className={s.modeloColuna}>
          <span>{c.nome}</span>
          <span>
            <span className="sr-only">Exemplo: </span>
            {comQuebras(c.exemplo)}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * E-mail e site quebram depois do "@" e do "//", e não no meio do domínio, quando a caixa é
 * estreita. Sem lookbehind no regex: o Safari antes do 16.4 nem carrega o arquivo.
 */
function comQuebras(texto: string): ReactNode {
  const partes = texto.split(/(@|\/\/)/);
  if (partes.length < 2) return texto;
  return partes.map((p, i) => (
    <Fragment key={i}>
      {p}
      {p === "@" || p === "//" ? <wbr /> : null}
    </Fragment>
  ));
}
