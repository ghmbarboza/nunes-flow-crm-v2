import { useEffect, useRef } from "react";
import { Search } from "lucide-react";
import { Campo } from "@/components/via";

type Props = {
  id: string;
  /** O nome do campo para o leitor de tela: "Buscar contatos". */
  rotulo: string;
  /** O que dá para buscar: "Nome, e-mail, telefone ou empresa". */
  placeholder: string;
  valor: string;
  aoMudar: (valor: string) => void;
  testId?: string;
};

/** Onde o "/" não pode roubar a tecla: quem está escrevendo, janela, confirmação, menu e lista abertos. */
const DIGITANDO = [
  "input",
  "textarea",
  "select",
  "[contenteditable='']",
  "[contenteditable='true']",
  "[role='dialog']",
  "[role='alertdialog']",
  "[aria-modal='true']",
  "[role='menu']",
  "[role='listbox']",
  "[role='combobox']",
].join(", ");

/**
 * A busca das listas. O "/" leva a ela de qualquer ponto da tela (como no Gmail e no
 * GitHub), e o Esc limpa o que foi digitado.
 */
export function BuscaDaLista({ id, rotulo, placeholder, valor, aoMudar, testId }: Props) {
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const alvo = e.target instanceof Element ? e.target : null;
      if (alvo?.closest(DIGITANDO)) return;
      e.preventDefault();
      campo.current?.focus();
    };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, []);

  return (
    <div className="w-full sm:w-[22rem]">
      <Campo
        ref={campo}
        id={id}
        rotulo={rotulo}
        rotuloOculto
        prefixo={<Search size={18} strokeWidth={1.5} aria-hidden="true" />}
        sufixo={
          valor ? null : (
            <kbd
              className="hidden rounded-md px-1.5 text-[11px] font-medium leading-5 min-[900px]:inline-block"
              style={{ border: "1px solid var(--via-linha-forte)", color: "var(--via-tinta-3)" }}
              aria-hidden="true"
            >
              /
            </kbd>
          )
        }
        placeholder={placeholder}
        value={valor}
        autoComplete="off"
        onChange={(e) => aoMudar(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !valor) return;
          // Esc com texto limpa a busca; sem texto, segue para quem mais ouve o Esc.
          e.preventDefault();
          e.stopPropagation();
          aoMudar("");
        }}
        data-testid={testId}
      />
    </div>
  );
}
