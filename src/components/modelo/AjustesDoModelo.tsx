import { forwardRef, type InputHTMLAttributes } from "react";
import { Plus, X } from "lucide-react";
import { AREAS } from "@/components/casca/areas";
import { Botao, cx } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { AREA_FIXA, MAX_ETAPAS, MAX_NOME_DA_ETAPA, MIN_ETAPAS, type AreaDoModelo, type MenuDoModelo } from "@/lib/modeloDoCRM";
import s from "./Planejador.module.css";

/** Uma etapa do funil enquanto se ajusta: a chave fica fixa quando o nome muda ou outra sai. */
export interface EtapaEmAjuste {
  chave: number;
  nome: string;
}

export interface PropsAjustesDoModelo {
  /** O id-base dos rótulos (único na página). */
  idBase: string;
  /** O nível dos títulos dos blocos: h2 no onboarding (abaixo do h1), h4 em Configurações (abaixo do h3). */
  nivelDoTitulo?: "h2" | "h4";
  /** A ordem dos interruptores, fixada ao abrir a prévia (para nada pular sob o dedo). */
  ordem: AreaDoModelo[];
  menu: MenuDoModelo;
  onAlternarArea: (area: AreaDoModelo, ligada: boolean) => void;
  /** Se as etapas se mexem aqui; senão, só o motivo. */
  funilEditavel: boolean;
  motivoDoFunil?: string;
  etapas: EtapaEmAjuste[];
  onRenomear: (indice: number, nome: string) => void;
  onTirar: (indice: number) => void;
  onAdicionar: () => void;
  /** O texto do erro das etapas (null sem erro). Mora numa região viva que já existe. */
  erroDoFunil: string | null;
  /** Conta as tentativas barradas: mudou, o erro entra de novo na região viva (o mesmo texto é anunciado outra vez). */
  vezDoErro?: number;
  /** O campo com problema: fica `aria-invalid` e aponta o erro por `aria-describedby`. */
  indiceComProblema: number | null;
  /** Para o pai pôr o foco num campo de etapa (o com problema, o novo). */
  refDaEtapa: (indice: number, el: HTMLInputElement | null) => void;
  parado: boolean;
}

const rotuloDaArea = (id: AreaDoModelo) => AREAS.find((a) => a.id === id)?.rotulo ?? id;

/**
 * O painel ao lado da prévia, aberto desde o começo: um interruptor por área e, quando o funil se
 * edita aqui, as etapas. Cada mudança sobe na hora para o planejador, que passa
 * o rascunho novo à prévia. As regras (o Dashboard não desliga, a tela que
 * abre primeiro passa a vez) são da biblioteca; aqui só se mostra. O Dashboard
 * vem em primeiro, sempre ligado, com "Sempre no menu".
 */
export function AjustesDoModelo({
  idBase,
  nivelDoTitulo = "h4",
  ordem,
  menu,
  onAlternarArea,
  funilEditavel,
  motivoDoFunil,
  etapas,
  onRenomear,
  onTirar,
  onAdicionar,
  erroDoFunil,
  vezDoErro = 0,
  indiceComProblema,
  refDaEtapa,
  parado,
}: PropsAjustesDoModelo) {
  const idAreas = `${idBase}-areas`;
  const idDicaFixa = `${idBase}-area-fixa`;
  const idEtapas = `${idBase}-etapas`;
  const idErroFunil = `${idBase}-erro-funil`;
  // O Dashboard sempre em primeiro, mesmo que a ordem pedida venha sem ele ou com ele em outro lugar.
  const lista = [AREA_FIXA, ...ordem.filter((a) => a !== AREA_FIXA)];
  const Titulo = nivelDoTitulo;

  return (
    <div className={s.painel}>
      <section className={s.bloco} aria-labelledby={idAreas}>
        <Titulo id={idAreas} className={s.blocoTitulo}>
          Áreas do menu
        </Titulo>
        <p className={s.blocoApoio}>As áreas desligadas não somem: ficam no grupo Mais.</p>
        <ul className={s.interruptores}>
          {lista.map((area) => {
            const fixa = area === AREA_FIXA;
            const ligada = fixa || menu.areas.includes(area);
            const id = `${idBase}-area-${area}`;
            return (
              <li key={area} className={s.interruptor}>
                <span className={s.interruptorTexto}>
                  <label htmlFor={id} className={s.interruptorRotulo}>
                    {rotuloDaArea(area)}
                  </label>
                  {fixa ? (
                    <span id={idDicaFixa} className={s.dica}>
                      Sempre no menu
                    </span>
                  ) : null}
                </span>
                <input
                  id={id}
                  type="checkbox"
                  role="switch"
                  className={s.chave}
                  checked={ligada}
                  disabled={parado}
                  // O Dashboard fica parado, mas continua no Tab: quem chega nele ouve o porquê.
                  aria-disabled={fixa ? true : undefined}
                  aria-describedby={fixa ? idDicaFixa : undefined}
                  onChange={(e) => {
                    if (fixa) return; // o checkbox controlado volta a ligado
                    onAlternarArea(area, e.target.checked);
                  }}
                  data-testid={`ajuste-area-${area}`}
                />
              </li>
            );
          })}
        </ul>
      </section>

      <section className={s.bloco} aria-labelledby={idEtapas}>
        <Titulo id={idEtapas} className={s.blocoTitulo}>
          Etapas do funil
        </Titulo>
        {funilEditavel ? (
          <>
            <ol className={s.etapas}>
              {etapas.map((etapa, i) => {
                const n = i + 1;
                const comProblema = !!erroDoFunil && indiceComProblema === i;
                return (
                  <li key={etapa.chave} className={s.etapa}>
                    <span className={s.etapaNumero} aria-hidden="true">
                      {n}
                    </span>
                    <CampoDaEtapa
                      ref={(el) => refDaEtapa(i, el)}
                      id={`${idBase}-etapa-${etapa.chave}`}
                      rotulo={`Nome da etapa ${n}`}
                      idDoErro={comProblema ? idErroFunil : undefined}
                      value={etapa.nome}
                      maxLength={MAX_NOME_DA_ETAPA}
                      disabled={parado}
                      onChange={(e) => onRenomear(i, e.target.value)}
                      data-testid={`ajuste-etapa-${n}`}
                    />
                    <button
                      type="button"
                      className={s.tirar}
                      aria-label={`Tirar a etapa ${etapa.nome.trim() || n}`}
                      disabled={parado || etapas.length <= MIN_ETAPAS}
                      onClick={() => onTirar(i)}
                      data-testid={`ajuste-tirar-etapa-${n}`}
                    >
                      <X size={18} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ol>
            <div>
              <Botao
                variante="contorno"
                tamanho="compacto"
                icone={<Plus size={16} strokeWidth={2} />}
                disabled={parado || etapas.length >= MAX_ETAPAS}
                onClick={onAdicionar}
                data-testid="ajuste-incluir-etapa"
              >
                Adicionar etapa
              </Botao>
            </div>
          </>
        ) : (
          <p className={s.blocoApoio}>{motivoDoFunil}</p>
        )}
        {/* Região viva desde o começo: o leitor de tela anuncia o erro quando ele entra. */}
        <div aria-live="assertive" className={s.vivo}>
          {erroDoFunil ? (
            // a chave muda a cada tentativa barrada: o nó novo é anunciado, mesmo com o texto igual
            <p key={vezDoErro} id={idErroFunil} className={s.erro} data-testid="ajuste-erro-funil">
              {erroDoFunil}
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}

type PropsCampoDaEtapa = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  id: string;
  rotulo: string;
  /** O id do erro do funil quando ele aponta este campo. */
  idDoErro?: string;
};

/**
 * O campo do nome da etapa, com o desenho do `Campo` do kit. O texto do erro não
 * fica embaixo dele (mora na região viva do bloco, uma vez só): o campo só fica
 * inválido e aponta para esse texto.
 */
const CampoDaEtapa = forwardRef<HTMLInputElement, PropsCampoDaEtapa>(function CampoDaEtapa(
  { id, rotulo, idDoErro, ...entrada },
  ref,
) {
  const c = classesCampo;
  return (
    <div className={cx(c.campo, s.etapaCampo)} data-campo data-invalido={idDoErro ? "" : undefined}>
      <label htmlFor={id} className={cx(c.rotulo, c.oculto)}>
        {rotulo}
      </label>
      <div className={c.caixa} data-caixa>
        <input
          {...entrada}
          ref={ref}
          id={id}
          className={c.entrada}
          aria-invalid={idDoErro ? true : undefined}
          aria-describedby={idDoErro}
        />
      </div>
    </div>
  );
});
