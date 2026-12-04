import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { AreaTexto, Botao, Campo, CampoDeEscolha } from "@/components/via";
import { classesCampo } from "@/components/via/Campo";
import { useCreateMessageTemplate } from "@/hooks/useMessageTemplates";
import { s } from "./estilos";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Variáveis numeradas distintas do texto, em ordem: {{1}}, {{2}}, ... */
function positionalParams(text: string): string[] {
  const found = [...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => m[1]);
  return [...new Set(found)].sort((a, b) => Number(a) - Number(b));
}

const REGRA_DO_NOME = "Use só letras minúsculas, números e o sublinhado (_), começando por uma letra.";

/**
 * Novo modelo de WhatsApp (Campanhas › Modelos), enviado para a revisão da Meta. Os erros
 * ficam no campo, depois da primeira tentativa de criar; o nome inválido avisa enquanto se digita.
 */
export function TemplateFormDialog({ open, onOpenChange }: Props) {
  const createTemplate = useCreateMessageTemplate();

  const [form, setForm] = useState({
    name: "",
    category: "UTILITY" as "MARKETING" | "UTILITY" | "AUTHENTICATION",
    language: "pt_BR",
    body: "",
    footer: "",
  });
  const [examples, setExamples] = useState<Record<string, string>>({});
  const [tentou, setTentou] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ name: "", category: "UTILITY", language: "pt_BR", body: "", footer: "" });
      setExamples({});
      setTentou(false);
    }
  }, [open]);

  const params = useMemo(() => positionalParams(form.body), [form.body]);
  const nameValid = /^[a-z][a-z0-9_]*$/.test(form.name);

  const erros = {
    nome: !form.name.trim()
      ? (tentou ? "Informe o nome do modelo." : undefined)
      : !nameValid ? REGRA_DO_NOME : undefined,
    texto: tentou && !form.body.trim() ? "Escreva o texto do modelo." : undefined,
    exemplo: (p: string) => (tentou && !examples[p]?.trim() ? `Informe um exemplo para {{${p}}}.` : undefined),
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTentou(true);
    const faltaExemplo = params.some((p) => !examples[p]?.trim());
    if (!form.name.trim() || !form.body.trim() || !nameValid || faltaExemplo) return;
    try {
      const created = await createTemplate.mutateAsync({
        name: form.name.trim(),
        category: form.category,
        language: form.language.trim(),
        body_text: form.body.trim(),
        footer_text: form.footer.trim() || undefined,
        example_params: params.map((p) => examples[p].trim()),
      });
      // O aviso fica: a revisão da Meta e o prazo dela não aparecem na lista na hora.
      toast.success(
        created.status === "APPROVED"
          ? `Modelo "${created.name}" aprovado e pronto para usar.`
          : `Modelo "${created.name}" enviado para a revisão da Meta, que pode levar até 24 horas.`,
      );
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível criar o modelo.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* No celular a janela rola por dentro: o criar fica alcançável. */}
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto" data-testid="modelo-janela">
        <form onSubmit={submit} className={s.formulario} noValidate>
          <DialogHeader>
            <DialogTitle>Novo modelo</DialogTitle>
            <DialogDescription>
              O WhatsApp pede um modelo aprovado para começar conversa de negócio. Use {"{{1}}"}, {"{{2}}"} como
              variáveis no texto.
            </DialogDescription>
          </DialogHeader>

          <Campo
            id="tpl-name"
            rotulo="Nome"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value.toLowerCase() })}
            placeholder="confirmacao_pedido"
            erro={erros.nome}
            dica={REGRA_DO_NOME}
            autoFocus
          />

          <div className={s.grade}>
            <CampoDeEscolha id="tpl-category" rotulo="Categoria">
              <Select
                value={form.category}
                onValueChange={(v) => setForm({ ...form, category: v as typeof form.category })}
              >
                <SelectTrigger id="tpl-category" className={classesCampo.gatilho}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="UTILITY">Utilidade</SelectItem>
                  <SelectItem value="MARKETING">Marketing</SelectItem>
                  <SelectItem value="AUTHENTICATION">Autenticação</SelectItem>
                </SelectContent>
              </Select>
            </CampoDeEscolha>
            <Campo
              id="tpl-lang"
              rotulo="Idioma"
              value={form.language}
              onChange={(e) => setForm({ ...form, language: e.target.value })}
              placeholder="pt_BR"
              dica="O código do idioma, como pt_BR."
            />
          </div>

          <AreaTexto
            id="tpl-body"
            rotulo="Texto"
            linhas={4}
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            placeholder="Olá {{1}}, seu pedido {{2}} foi confirmado."
            erro={erros.texto}
          />

          {params.length > 0 && (
            <div className={s.formulario} role="group" aria-labelledby="tpl-exemplos-titulo" data-testid="modelo-exemplos">
              <div>
                <p id="tpl-exemplos-titulo" className={s.subtitulo}>Valores de exemplo</p>
                <p className={s.texto}>A Meta pede um exemplo por variável para revisar o modelo.</p>
              </div>
              {params.map((p) => (
                <Campo
                  key={p}
                  id={`tpl-exemplo-${p}`}
                  rotulo={`Exemplo para {{${p}}}`}
                  value={examples[p] ?? ""}
                  onChange={(e) => setExamples({ ...examples, [p]: e.target.value })}
                  placeholder={p === "1" ? "Maria" : "exemplo"}
                  erro={erros.exemplo(p)}
                />
              ))}
            </div>
          )}

          <Campo
            id="tpl-footer"
            rotulo="Rodapé (opcional)"
            value={form.footer}
            onChange={(e) => setForm({ ...form, footer: e.target.value })}
            placeholder="Equipe FlowCRM"
          />

          <DialogFooter className={s.rodape} data-fim="">
            <Botao type="button" variante="contorno" onClick={() => onOpenChange(false)}>Cancelar</Botao>
            <Botao type="submit" carregando={createTemplate.isPending} data-testid="modelo-criar">
              Criar modelo
            </Botao>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
