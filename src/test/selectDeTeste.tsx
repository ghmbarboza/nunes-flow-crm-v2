import { Children, isValidElement, type ReactNode } from "react";

/**
 * Só para os testes: o Select do Radix não abre no jsdom, então os testes dos
 * importadores trocam o `@/components/ui/select` por um <select> nativo com o
 * mesmo testid, id, aria-label e classe do gatilho e as mesmas opções (com o id, o
 * <label htmlFor> da tela dá o nome ao <select>, como dá ao gatilho de verdade).
 */

type Props = { children?: ReactNode; value?: string; [k: string]: unknown };

export function SelectTrigger(_p: Props) {
  return null;
}
export function SelectValue(_p: Props) {
  return null;
}
export function SelectContent(_p: Props) {
  return null;
}
export function SelectItem(_p: Props) {
  return null;
}

function texto(n: ReactNode): string {
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(texto).join("");
  return "";
}

function opcoes(children: ReactNode, saida: { value: string; label: string }[]) {
  Children.forEach(children, (c) => {
    if (!isValidElement<Props>(c)) return;
    if (c.type === SelectItem) saida.push({ value: String(c.props.value), label: texto(c.props.children) });
    else if (c.props.children) opcoes(c.props.children, saida);
  });
}

export function Select({ value, onValueChange, children }: { value?: string; onValueChange?: (v: string) => void; children?: ReactNode }) {
  let gatilho: Props = {};
  const itens: { value: string; label: string }[] = [];
  Children.forEach(children, (c) => {
    if (!isValidElement<Props>(c)) return;
    if (c.type === SelectTrigger) gatilho = c.props;
    if (c.type === SelectContent) opcoes(c.props.children, itens);
  });
  return (
    <select
      data-testid={gatilho["data-testid"] as string | undefined}
      id={gatilho.id as string | undefined}
      aria-label={gatilho["aria-label"] as string | undefined}
      className={gatilho.className as string | undefined}
      value={value}
      onChange={(e) => onValueChange?.(e.target.value)}
    >
      {itens.map((i) => <option key={i.value} value={i.value}>{i.label}</option>)}
    </select>
  );
}
