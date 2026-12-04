import { ArrowRight, PhoneOff, Play } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Botao, BotaoLink, Estado, Selo } from "@/components/via";
import type { Call } from "@/hooks/useVoz";
import {
  categoriaDaLigacao, dataEHora, direcaoDaLigacao, duracaoLegivel, estadoDaLigacao, ligacaoViva, nomeDaLigacao, transcricaoDaLigacao,
} from "./formato";
import { s } from "./estilos";

type Props = {
  ligacao: Call | null;
  aoFechar: () => void;
  aoOuvir: (c: Call) => void;
  aoEncerrar: (c: Call) => void;
  ouvindo: boolean;
  encerrando: boolean;
};

/**
 * A ligação aberta: resumo, classificação, transcrição e gravação. A linha da lista não
 * tem espaço para isso; aqui cabe inteiro, também em 390 px. Chega pela lista ao vivo:
 * uma ligação em andamento muda de estado com a janela aberta.
 */
export function DetalheDaLigacao({ ligacao, aoFechar, aoOuvir, aoEncerrar, ouvindo, encerrando }: Props) {
  const c = ligacao;
  const falas = c ? transcricaoDaLigacao(c) : [];
  const categoria = c ? categoriaDaLigacao(c) : null;
  const estado = c ? estadoDaLigacao(c) : null;
  const duracao = c ? duracaoLegivel(c.duration_seconds) : "";

  return (
    <Dialog open={!!c} onOpenChange={(aberta) => !aberta && aoFechar()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" data-testid="voz-ligacao-aberta">
        {c && estado ? (
          <>
            <DialogHeader>
              <DialogTitle>{nomeDaLigacao(c)}</DialogTitle>
              <DialogDescription>
                {[direcaoDaLigacao(c), dataEHora(c.created_at), duracao].filter(Boolean).join(" · ")}
              </DialogDescription>
            </DialogHeader>
            <div className={s.fichaDaLigacao}>
              <div className={s.etiquetas}>
                <Estado tom={estado.tom} rotulo={estado.rotulo} />
                {categoria ? <Selo tom="lilas">{categoria}</Selo> : null}
              </div>
              {c.summary ? <p className={s.resumo}>{c.summary}</p> : null}
              {falas.length > 0 ? (
                <ul className={s.transcricao} aria-label="Transcrição" data-testid="voz-transcricao">
                  {falas.map((f, i) => (
                    <li key={i}>
                      <span className={s.quem}>{f.role === "agent" ? "IA" : "Cliente"}:</span> {f.message}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={s.apoio}>{ligacaoViva(c) ? "A transcrição chega quando a ligação termina." : "Sem transcrição."}</p>
              )}
              <div className={s.botoes}>
                {c.recording_path ? (
                  <Botao variante="contorno" icone={<Play size={18} strokeWidth={1.75} />} onClick={() => aoOuvir(c)} carregando={ouvindo}>
                    Ouvir gravação
                  </Botao>
                ) : null}
                {c.contact_id ? (
                  <BotaoLink to={`/contacts/${c.contact_id}`} variante="contorno" iconeDepois={<ArrowRight size={18} strokeWidth={1.75} />}>
                    Abrir a ficha
                  </BotaoLink>
                ) : null}
                {ligacaoViva(c) ? (
                  <Botao variante="perigo" icone={<PhoneOff size={18} strokeWidth={1.75} />} onClick={() => aoEncerrar(c)} carregando={encerrando}>
                    Encerrar ligação
                  </Botao>
                ) : null}
              </div>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
