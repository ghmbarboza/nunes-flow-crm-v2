import { useState } from "react";
import { Search } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Botao, Campo, Cartao, cx } from "@/components/via";
import { useVoiceAction } from "@/hooks/useVoz";
import { avisarErro } from "./formato";
import { s } from "./estilos";
import { TopoDoBloco } from "./pecas";

type Disponivel = { phone_number: string; friendly_name: string; locality: string | null };
type Fazendo = "importar" | "buscar" | "comprar" | null;

type Props = {
  /** O número entrou: a lista de números destaca a linha dele. */
  aoConectar?: (phoneNumberId: string) => void;
  /** No estado vazio a coluna é estreita: os dois blocos ficam um embaixo do outro. */
  empilhado?: boolean;
};

function idDoNumero(r: Record<string, unknown> | null | undefined): string | null {
  return r && typeof r.phone_number_id === "string" ? r.phone_number_id : null;
}

/**
 * Importar um número da conta Twilio ou comprar um novo. Usado no estado vazio e em
 * Números. Sem aviso de sucesso: o número aparece na lista (ou a tela completa abre).
 * Comprar cobra no Twilio: só a confirmação chama `numbers_buy`.
 */
export function ConectarNumero({ aoConectar, empilhado = false }: Props) {
  const acao = useVoiceAction();
  const [importar, setImportar] = useState("");
  const [busca, setBusca] = useState({ area_code: "48", contains: "" });
  const [disponiveis, setDisponiveis] = useState<Disponivel[] | null>(null);
  const [comprando, setComprando] = useState<Disponivel | null>(null);
  const [fazendo, setFazendo] = useState<Fazendo>(null);
  const ocupado = fazendo !== null;

  const fazerImportar = async () => {
    setFazendo("importar");
    try {
      const r = await acao.mutateAsync({ action: "numbers_import", phone_number: importar });
      setImportar("");
      const id = idDoNumero(r);
      if (id) aoConectar?.(id);
    } catch (e) {
      avisarErro("Não foi possível importar o número.", e);
    } finally {
      setFazendo(null);
    }
  };

  const buscar = async () => {
    setFazendo("buscar");
    try {
      const r = await acao.mutateAsync({ action: "numbers_search", country: "BR", ...busca });
      setDisponiveis((r.numbers as Disponivel[] | undefined) ?? []);
    } catch (e) {
      avisarErro("Não foi possível buscar números.", e);
    } finally {
      setFazendo(null);
    }
  };

  const comprar = async () => {
    const escolhido = comprando;
    setComprando(null);
    if (!escolhido) return;
    setFazendo("comprar");
    try {
      const r = await acao.mutateAsync({ action: "numbers_buy", phone_number: escolhido.phone_number });
      // Comprado não está mais livre: sai da lista da busca.
      setDisponiveis((lista) => lista?.filter((d) => d.phone_number !== escolhido.phone_number) ?? null);
      const id = idDoNumero(r);
      if (id) aoConectar?.(id);
    } catch (e) {
      avisarErro("Não foi possível comprar o número.", e);
    } finally {
      setFazendo(null);
    }
  };

  return (
    <div className={cx("grid gap-5", !empilhado && "lg:grid-cols-2")}>
      <Cartao ariaLabelledby="voz-importar-titulo">
        <TopoDoBloco
          id="voz-importar-titulo"
          titulo="Importar um número"
          apoio="Um número que você já tem na sua conta do Twilio."
        />
        <div className={s.linhaDeBusca}>
          <Campo
            id="voz-importar-campo"
            rotulo="Número"
            inputMode="tel"
            autoComplete="off"
            placeholder="+5548999990000"
            value={importar}
            onChange={(e) => setImportar(e.target.value)}
            data-testid="voz-importar-numero"
          />
          <Botao
            onClick={fazerImportar}
            disabled={!importar.trim() || (ocupado && fazendo !== "importar")}
            carregando={fazendo === "importar"}
            data-testid="voz-importar"
          >
            Conectar
          </Botao>
        </div>
      </Cartao>

      <Cartao ariaLabelledby="voz-comprar-titulo">
        <TopoDoBloco
          id="voz-comprar-titulo"
          titulo="Comprar um número novo"
          apoio="Busque pelo DDD. A compra pede confirmação."
        />
        <div className={s.linhaDeBusca}>
          <Campo
            id="voz-busca-ddd"
            rotulo="DDD"
            largura="curta"
            inputMode="numeric"
            autoComplete="off"
            value={busca.area_code}
            onChange={(e) => setBusca({ ...busca, area_code: e.target.value })}
          />
          <Campo
            id="voz-busca-contem"
            rotulo="Contém"
            autoComplete="off"
            placeholder="Opcional"
            value={busca.contains}
            onChange={(e) => setBusca({ ...busca, contains: e.target.value })}
          />
          <Botao
            variante="contorno"
            icone={<Search size={18} strokeWidth={1.75} />}
            onClick={buscar}
            disabled={ocupado && fazendo !== "buscar"}
            carregando={fazendo === "buscar"}
            data-testid="voz-buscar-numeros"
          >
            Buscar
          </Botao>
        </div>
        {disponiveis &&
          (disponiveis.length === 0 ? (
            <p className={s.apoio} role="status">
              Nenhum número livre com esse filtro.
            </p>
          ) : (
            <ul className={s.achados} aria-label="Números livres" data-testid="voz-numeros-livres">
              {disponiveis.map((d) => (
                <li key={d.phone_number} className={s.achado}>
                  <span className={s.achadoTextos}>
                    <span className={s.achadoNumero}>{d.friendly_name}</span>
                    {d.locality ? <span className={s.achadoLugar}>{d.locality}</span> : null}
                  </span>
                  <Botao
                    variante="contorno"
                    onClick={() => setComprando(d)}
                    disabled={ocupado}
                    aria-label={`Comprar ${d.friendly_name}`}
                  >
                    Comprar
                  </Botao>
                </li>
              ))}
            </ul>
          ))}
      </Cartao>

      <AlertDialog open={!!comprando} onOpenChange={(aberto) => !aberto && setComprando(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Comprar este número?</AlertDialogTitle>
            <AlertDialogDescription>
              {comprando ? (
                <>
                  <strong className="font-medium" style={{ color: "var(--via-tinta)" }}>
                    {comprando.friendly_name}
                  </strong>
                  {comprando.locality ? `, ${comprando.locality}` : ""}. A compra é cobrada na sua conta do Twilio.
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={comprar} data-testid="voz-comprar-confirmar">
              Comprar número
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
