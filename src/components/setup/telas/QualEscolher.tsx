import { useRef } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { CircleHelp } from "lucide-react";
import { Dialog, DialogOverlay, DialogPortal } from "@/components/ui/dialog";
import { Botao, Estado, Selo, type Classes } from "@/components/via";
import { LogoNoLadrilho } from "./LogoDoProvedor";
import { COMPARACAO, PERGUNTAS_DA_COMPARACAO, PROVEDORES } from "./provedores";
import estilos from "./QualEscolher.module.css";

const s = estilos as Classes<
  | "gatilho"
  | "janela"
  | "cab"
  | "titulo"
  | "descricao"
  | "rolagem"
  | "grade"
  | "forma"
  | "formaCab"
  | "formaTitulo"
  | "selos"
  | "perguntas"
  | "pergunta"
  | "rodape"
>;

const idTitulo = (id: string) => `qual-escolher-${id}-titulo`;

/**
 * "Qual escolher?": o link acima dos três cartões do Canal e a janela que compara as três formas
 * de ligar (`PROVEDORES` e `COMPARACAO`, em `provedores.ts`). Sem preço. Em tela larga, três
 * colunas alinhadas pelas quatro perguntas; até 760 px, uma forma embaixo da outra. O título e o
 * "Fechar" ficam parados; só as formas rolam, e é a área delas que recebe o foco ao abrir (a
 * pessoa começa pelo começo, e as setas rolam a lista). A área entra no Tab: quando as formas não
 * cabem na tela, quem usa o teclado volta a ela depois do "Fechar".
 *
 * O link é o `Dialog.Trigger`: ao fechar (Fechar, Esc ou clique fora), o Radix devolve o foco a ele.
 * Sem o `DialogContent` do ui/dialog, que traz um X com o nome "Close" em inglês: a saída é o "Fechar".
 */
export function QualEscolher(): JSX.Element | null {
  const rolagem = useRef<HTMLDivElement>(null);
  return (
    <Dialog>
      <DialogPrimitive.Trigger asChild>
        <button type="button" className={s.gatilho} data-testid="canal-qual-escolher">
          <CircleHelp size={16} strokeWidth={2} aria-hidden="true" />
          Qual escolher?
        </button>
      </DialogPrimitive.Trigger>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          data-identidade="via"
          data-testid="canal-qual-escolher-janela"
          className={s.janela}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            rolagem.current?.focus({ preventScroll: true });
          }}
        >
          {/* As peças do Radix direto: as do ui/dialog trazem classes que disputam com as daqui. */}
          <div className={s.cab}>
            <DialogPrimitive.Title className={s.titulo}>Qual escolher?</DialogPrimitive.Title>
            <DialogPrimitive.Description className={s.descricao}>
              As três ligam o WhatsApp à sua atendente. O que muda é o que cada uma pede.
            </DialogPrimitive.Description>
          </div>

          <div
            ref={rolagem}
            className={s.rolagem}
            tabIndex={0}
            role="region"
            aria-label="As três formas de ligar"
            data-testid="canal-qual-escolher-formas"
          >
            {/* `role="list"`: sem marcador, o Safari tira a semântica de lista. */}
            <ul className={s.grade} role="list">
              {PROVEDORES.map((p) => (
                <li key={p.id} className={s.forma} aria-labelledby={idTitulo(p.id)} data-testid={`qual-escolher-${p.id}`}>
                  <div className={s.formaCab}>
                    <LogoNoLadrilho provedor={p.id} />
                    <h3 id={idTitulo(p.id)} className={s.formaTitulo}>
                      {p.titulo}
                    </h3>
                    <span className={s.selos}>
                      <Selo compacto tom={p.dificuldade.tom}>
                        {p.dificuldade.rotulo}
                      </Selo>
                      {p.oficial ? (
                        <Selo compacto tom="neutro">
                          Oficial
                        </Selo>
                      ) : (
                        <Estado tom="atencao" tamanho="meta" rotulo="Pode ser bloqueado" />
                      )}
                    </span>
                  </div>
                  <dl className={s.perguntas}>
                    {PERGUNTAS_DA_COMPARACAO.map((q) => (
                      <div key={q.chave} className={s.pergunta}>
                        <dt>{q.rotulo}</dt>
                        <dd>{COMPARACAO[p.id][q.chave]}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          </div>

          <div className={s.rodape}>
            <DialogPrimitive.Close asChild>
              <Botao variante="principal" data-testid="canal-qual-escolher-fechar">
                Fechar
              </Botao>
            </DialogPrimitive.Close>
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
