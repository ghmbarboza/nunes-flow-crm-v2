import { Check } from "lucide-react";
import { AreaTexto } from "@/components/via";
import { MAX_TEXTO_LIVRE, OBJETIVOS, objetivoDe, type ObjetivoId } from "@/lib/modeloDoCRM";
import s from "./Planejador.module.css";

export interface PropsEscolhaDeObjetivos {
  /** O id do título da vista: nomeia o grupo das opções. */
  idTitulo: string;
  /** Os objetivos marcados, na ordem da lista. */
  marcados: ObjetivoId[];
  /** O principal que vale agora (null sem nenhum marcado). */
  principal: ObjetivoId | null;
  texto: string;
  onAlternar: (id: ObjetivoId, marcado: boolean) => void;
  onPrincipal: (id: ObjetivoId) => void;
  onTexto: (texto: string) => void;
  /** Guardando: tudo parado. */
  parado: boolean;
}

/**
 * As opções de "Para que você vai usar o CRM?". Cada cartão é um checkbox de
 * verdade (Espaço marca e desmarca), e o principal é um grupo de rádios (as
 * setas trocam). A regra de qual é o principal mora na biblioteca: aqui só se
 * mostra e se repassa o clique.
 */
export function EscolhaDeObjetivos({
  idTitulo,
  marcados,
  principal,
  texto,
  onAlternar,
  onPrincipal,
  onTexto,
  parado,
}: PropsEscolhaDeObjetivos) {
  const idPrincipal = `${idTitulo}-principal`;
  return (
    <div className={s.escolha}>
      {/* o grupo fica num div em volta: no próprio <ul>, a lista perderia o papel de lista */}
      <div role="group" aria-labelledby={idTitulo}>
        <ul className={s.opcoes}>
          {OBJETIVOS.map((o) => {
            const marcado = marcados.includes(o.id);
            const idNome = `${idTitulo}-nome-${o.id}`;
            const idFrase = `${idTitulo}-frase-${o.id}`;
            return (
              <li key={o.id}>
                <label className={s.opcao} data-marcado={marcado || undefined}>
                  <input
                    type="checkbox"
                    className={s.marcaNativa}
                    checked={marcado}
                    disabled={parado}
                    // O nome é o título; a frase vai como descrição.
                    aria-labelledby={idNome}
                    aria-describedby={idFrase}
                    onChange={(e) => onAlternar(o.id, e.target.checked)}
                    data-testid={`modelo-objetivo-${o.id}`}
                  />
                  {/* A marca desenhada: caixa com o check, não só cor. */}
                  <span className={s.marca} aria-hidden="true">
                    {marcado ? <Check size={16} strokeWidth={2.5} /> : null}
                  </span>
                  <span className={s.opcaoTextos}>
                    <span id={idNome} className={s.opcaoTitulo}>
                      {o.titulo}
                    </span>
                    <span id={idFrase} className={s.opcaoFrase}>
                      {o.frase}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </div>

      {marcados.length >= 2 ? (
        <fieldset className={s.principal} aria-describedby={`${idPrincipal}-apoio`}>
          <legend className={s.principalTitulo}>Qual é o principal?</legend>
          <p id={`${idPrincipal}-apoio`} className={s.principalApoio}>
            Ele decide a tela que abre primeiro e a ordem do menu.
          </p>
          <div className={s.principalOpcoes}>
            {marcados.map((id) => (
              <label key={id} className={s.radio} data-marcado={principal === id || undefined}>
                <input
                  type="radio"
                  name={idPrincipal}
                  className={s.marcaNativa}
                  checked={principal === id}
                  disabled={parado}
                  onChange={() => onPrincipal(id)}
                  data-testid={`modelo-principal-${id}`}
                />
                <span className={s.bolinha} aria-hidden="true" />
                <span>{objetivoDe(id).titulo}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <AreaTexto
        id={`${idTitulo}-texto`}
        className={s.texto}
        rotulo="Quer contar com as suas palavras? (opcional)"
        placeholder="Ex.: quero parar de perder cliente por demora na resposta."
        dica="Fica guardado junto com o seu CRM."
        linhas={3}
        maxCaracteres={MAX_TEXTO_LIVRE}
        value={texto}
        disabled={parado}
        onChange={(e) => onTexto(e.target.value)}
        data-testid="modelo-texto-livre"
      />
    </div>
  );
}
