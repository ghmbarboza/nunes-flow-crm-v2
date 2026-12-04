import { useState } from "react";
import { BookOpen, ExternalLink } from "lucide-react";
import { Aviso, Botao } from "@/components/via";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { tutorialDoServico } from "@/lib/apiKeyTutorials";
import { s } from "@/components/settings/integracoes/estilos";

interface Props {
  /** Nome do serviço digitado/escolhido (ex.: "elevenlabs"). */
  service: string;
  /** Variante do botão que abre o passo a passo: "link" é o discreto; "outline", o contorno. */
  variant?: "link" | "outline";
  /** Texto do botão, para quando há mais de um passo a passo lado a lado. */
  rotulo?: string;
}

/**
 * Passo a passo escrito, dentro do app, de como obter a chave de um serviço.
 * O link externo fica no rodapé como complemento, não como única saída.
 * Também aparece nas telas do WhatsApp (Evolution, Meta e Zernio).
 */
export function ApiKeyTutorialDialog({ service, variant = "link", rotulo = "Ver passo a passo" }: Props) {
  const [open, setOpen] = useState(false);
  const tutorial = tutorialDoServico(service);
  if (!tutorial) return null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Botao
          variante={variant === "link" ? "discreto" : "contorno"}
          tamanho="compacto"
          icone={<BookOpen size={16} strokeWidth={1.5} />}
          // Na grade do WhatsApp ele esticava na largura toda: fica do tamanho do rótulo.
          className={s.gatilhoDoPassoAPasso}
          data-testid="api-key-tutorial-trigger"
        >
          {rotulo}
        </Botao>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Como obter a chave de {tutorial.label}</DialogTitle>
          <DialogDescription>
            Leva poucos minutos. A chave fica guardada no cofre e não volta para a tela.
          </DialogDescription>
        </DialogHeader>
        <ol className={s.lista} data-testid="api-key-tutorial-steps">
          {tutorial.passos.map((passo) => (
            <li key={passo} className="mb-2 last:mb-0">{passo}</li>
          ))}
        </ol>
        {tutorial.aviso && <Aviso compacto>{tutorial.aviso}</Aviso>}
        <a href={tutorial.url} target="_blank" rel="noopener noreferrer" className={s.linkExterno}>
          <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" /> Documentação oficial de {tutorial.label}
        </a>
      </DialogContent>
    </Dialog>
  );
}
