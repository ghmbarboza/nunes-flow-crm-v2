import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { AlertCircle, CheckCircle2, Upload } from "lucide-react";
import { Botao } from "@/components/via/Botao";
import { c } from "./estilos";
import { fraseDeArquivoRecusado, tamanhoLegivel, tipoAceito } from "./util";

/**
 * Botão de enviar arquivo (o manual do sistema em PDF ou texto). `descricao`
 * diz os tipos e o tamanho aceitos ("PDF ou texto, até 2 MB"). O cartão é o do
 * manual: o aviso de arquivo recusado pede um PDF ou um arquivo de texto. O arquivo
 * escolhido volta inteiro em `onArquivo`; quem chama lê o texto. Arquivo de
 * outro tipo ou grande demais não sai daqui: o cartão diz o que fazer.
 */
export function CartaoArquivo({
  aceita,
  descricao,
  maxBytes,
  rotulo = "Enviar arquivo",
  onArquivo,
  travado = false,
  ocupado = false,
  focar = false,
}: {
  aceita: string[];
  descricao: string;
  maxBytes?: number;
  rotulo?: string;
  onArquivo: (arquivo: File) => void;
  travado?: boolean;
  /** Lendo o arquivo: o botão gira e não aceita outro toque. */
  ocupado?: boolean;
  /** Ao montar, o foco vai para o botão de enviar. */
  focar?: boolean;
}) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const botao = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focar && !travado) botao.current?.focus({ preventScroll: true });
    // Só ao montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [escolhido, setEscolhido] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const aoEscolher = (e: ChangeEvent<HTMLInputElement>) => {
    const arquivo = e.target.files?.[0] ?? null;
    // Limpa o campo: escolher o mesmo arquivo de novo também conta.
    e.target.value = "";
    if (!arquivo) return;
    if (!tipoAceito(arquivo, aceita)) {
      setErro(fraseDeArquivoRecusado(maxBytes));
      return;
    }
    if (maxBytes && arquivo.size > maxBytes) {
      setErro(fraseDeArquivoRecusado(maxBytes, arquivo.size));
      return;
    }
    setErro(null);
    setEscolhido(arquivo);
    onArquivo(arquivo);
  };

  return (
    <section className={c.cartao} aria-label={rotulo} data-testid="cartao-arquivo">
      <p className={c.apoio} id={`${id}-tipos`}>{descricao}</p>
      {/* O campo de arquivo do navegador fica escondido: quem abre a janela é o botão grande. */}
      <input
        ref={entrada}
        id={`${id}-campo`}
        type="file"
        accept={aceita.join(",")}
        className={c.sr}
        tabIndex={-1}
        aria-hidden="true"
        onChange={aoEscolher}
        data-testid="cartao-arquivo-campo"
      />
      <div className={c.acoes}>
        <Botao
          ref={botao}
          className={c.acao}
          tamanho="grande"
          icone={<Upload size={20} strokeWidth={2} />}
          aria-describedby={`${id}-tipos`}
          disabled={travado}
          carregando={ocupado}
          onClick={() => entrada.current?.click()}
          data-testid="cartao-arquivo-enviar"
        >
          {rotulo}
        </Botao>
      </div>
      <div role="status">
        {escolhido && !erro && (
          <p className={c.arquivoEscolhido} data-testid="cartao-arquivo-escolhido">
            <CheckCircle2 size={20} strokeWidth={2} aria-hidden="true" />
            <span>{escolhido.name} · {tamanhoLegivel(escolhido.size)}</span>
          </p>
        )}
        {erro && (
          <p className={c.erroTexto} data-testid="cartao-arquivo-erro">
            <AlertCircle size={18} strokeWidth={2} aria-hidden="true" />
            <span>{erro}</span>
          </p>
        )}
      </div>
    </section>
  );
}
