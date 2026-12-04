import { useEffect, useRef, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import type { OpcaoDeVinculo } from "@/hooks/useBuscaDeVinculos";
import { cn } from "@/lib/utils";

/** Espera entre a última tecla e a busca no servidor. */
export const ESPERA_DA_BUSCA_MS = 250;

// Valor do item "Criar …" no cmdk. Não colide com um id (uuid).
const ITEM_CRIAR = "__criar__";

export interface CampoDeVinculoProps {
  id: string;
  rotulo: string;
  testId: string;
  valor: { id: string; nome: string } | null;
  aoEscolher: (v: OpcaoDeVinculo | null) => void;
  usarBusca: (texto: string) => UseQueryResult<OpcaoDeVinculo[]>;
  criar: (nome: string) => Promise<OpcaoDeVinculo>;
  rotuloDeCriar: (texto: string) => string;
  erro?: string | null;
  /** Marca do campo obrigatório no rótulo, como "(obrigatório)". */
  marca?: string;
  /** Texto do botão sem nada escolhido. */
  vazio?: string;
  desabilitado?: boolean;
}

/** Igual para quem lê: sem diferença de maiúscula, acento e espaço sobrando. */
function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Combobox com busca no servidor e "Criar …" quando o texto não acha um nome
 * igual. Criar não sai do formulário: o item nasce só com o nome e já fica escolhido.
 */
export function CampoDeVinculo({
  id, rotulo, testId, valor, aoEscolher, usarBusca, criar, rotuloDeCriar, erro, marca, vazio = "Escolha", desabilitado,
}: CampoDeVinculoProps) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [busca, setBusca] = useState("");
  const [criando, setCriando] = useState(false);
  const [erroAoCriar, setErroAoCriar] = useState<string | null>(null);
  // Trava síncrona: dois cliques antes do React redesenhar criariam dois registros.
  const criandoAgora = useRef(false);

  // Uma busca por pausa na digitação, não uma por tecla.
  useEffect(() => {
    const espera = setTimeout(() => setBusca(texto), ESPERA_DA_BUSCA_MS);
    return () => clearTimeout(espera);
  }, [texto]);

  const consulta = usarBusca(busca);
  const opcoes = consulta.data ?? [];
  const nome = texto.replace(/\s+/g, " ").trim();
  const temIgual = opcoes.some((o) => normalizar(o.nome) === normalizar(nome));
  // Só oferece criar depois que a busca do texto atual voltou: antes disso o
  // nome pode existir e ainda não ter aparecido.
  const buscaEmDia = busca === texto && !consulta.isFetching;
  // Com a busca em erro não dá para saber se o nome já existe.
  const podeCriar = !!nome && !temIgual && buscaEmDia && !consulta.isError;

  const trocarAberto = (abrir: boolean) => {
    setAberto(abrir);
    if (!abrir) {
      setTexto("");
      setBusca("");
      setErroAoCriar(null);
    }
  };

  const escolher = (opcao: OpcaoDeVinculo) => {
    aoEscolher(opcao);
    trocarAberto(false);
  };

  const criarAgora = async () => {
    if (criandoAgora.current || !nome) return;
    criandoAgora.current = true;
    setCriando(true);
    setErroAoCriar(null);
    try {
      escolher(await criar(nome));
    } catch {
      setErroAoCriar("Não foi possível criar. Tente de novo.");
    } finally {
      criandoAgora.current = false;
      setCriando(false);
    }
  };

  const idDoErro = `${id}-erro`;

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{marca ? `${rotulo} ${marca}` : rotulo}</Label>
      {/* modal: dentro do Dialog, deixa rolar a lista e prende o foco nela. */}
      <Popover open={aberto} onOpenChange={trocarAberto} modal>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={aberto}
            aria-required={marca ? true : undefined}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? idDoErro : undefined}
            data-testid={testId}
            disabled={desabilitado}
            // O hover do outline escurece o fundo e apagava o texto de espera (no
            // celular o hover fica preso depois do toque): aqui o fundo não muda.
            className={cn(
              "w-full justify-between font-normal hover:bg-background hover:text-foreground",
              // Com erro, a borda vermelha continua no hover.
              erro ? "border-destructive hover:border-destructive" : "hover:border-foreground/40",
            )}
          >
            <span className={cn("truncate", !valor && "text-muted-foreground")}>
              {valor ? valor.nome || "(sem nome)" : vazio}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-[var(--radix-popover-trigger-width)] min-w-[16rem] p-0"
          align="start"
          data-testid={`${testId}-opcoes`}
        >
          {/* A busca já vem filtrada do servidor. */}
          <Command shouldFilter={false} label={rotulo}>
            <CommandInput
              placeholder="Buscar pelo nome"
              aria-label={`Buscar ${rotulo.toLowerCase()}`}
              value={texto}
              onValueChange={setTexto}
              data-testid={`${testId}-busca`}
            />
            {/* Sem o label o leitor de tela diz "Suggestions". O aria-controls do
                gatilho fica com o Popover, que aponta para o conteúdo aberto. */}
            <CommandList label="Resultados">
              {consulta.isError && (
                <p className="px-3 py-4 text-center text-sm text-muted-foreground">Não foi possível buscar. Tente de novo.</p>
              )}
              {!consulta.isError && opcoes.length === 0 && !podeCriar && (
                <p className="px-3 py-4 text-center text-sm text-muted-foreground">
                  {consulta.isFetching || !buscaEmDia ? "Buscando…" : "Nada por aqui ainda. Escreva o nome para criar."}
                </p>
              )}
              {(opcoes.length > 0 || podeCriar) && (
                <CommandGroup>
                  {opcoes.map((o) => (
                    <CommandItem key={o.id} value={o.id} onSelect={() => escolher(o)}>
                      <Check
                        className={cn("mr-2 h-4 w-4 shrink-0", valor?.id === o.id ? "opacity-100" : "opacity-0")}
                        aria-hidden="true"
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{o.nome || "(sem nome)"}</span>
                        {o.detalhe && <span className="truncate text-xs text-muted-foreground">{o.detalhe}</span>}
                      </span>
                    </CommandItem>
                  ))}
                  {podeCriar && (
                    <CommandItem value={ITEM_CRIAR} onSelect={criarAgora} disabled={criando}>
                      <Plus className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{criando ? "Criando…" : rotuloDeCriar(nome)}</span>
                    </CommandItem>
                  )}
                </CommandGroup>
              )}
              {erroAoCriar && (
                <p role="alert" className="px-3 py-2 text-sm text-destructive">{erroAoCriar}</p>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {erro && (
        <p id={idDoErro} className="text-sm text-destructive">{erro}</p>
      )}
    </div>
  );
}
