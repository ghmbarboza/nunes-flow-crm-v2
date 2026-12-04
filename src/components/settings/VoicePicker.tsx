import { useEffect, useRef, useState } from "react";
import { Check, Pause, Play, RefreshCw } from "lucide-react";
import { Aviso, Botao, BotaoIcone, Campo, Esqueleto, Selo } from "@/components/via";
import { ErroVozes, useElevenLabsVoices } from "@/hooks/useElevenLabsVoices";

type Props = {
  /** voice_id atualmente gravado em `ai_messaging_config` (ou "" para nenhum). */
  value: string;
  onChange: (voiceId: string) => void;
  /** Só busca as vozes quando a tela sabe que existe chave salva. */
  temChave?: boolean;
};

/**
 * Seletor de vozes do ElevenLabs com prévia de áudio.
 *
 * O usuário escolhe pelo nome e pelas características da voz; o `voice_id` é
 * detalhe de implementação e continua sendo o que se grava no banco. O campo
 * manual segue disponível para quem tem voz clonada e sabe o código.
 */
export function VoicePicker({ value, onChange, temChave = true }: Props) {
  const { data: vozes, isLoading, error, refetch, isFetching } = useElevenLabsVoices(temChave);
  const [tocando, setTocando] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Nunca deixar um preview tocando depois que a tela sai do ar.
  useEffect(() => () => audioRef.current?.pause(), []);

  const alternarPreview = (voiceId: string, url: string | null) => {
    if (!url) return;
    if (tocando === voiceId) {
      audioRef.current?.pause();
      setTocando(null);
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.onended = () => setTocando(null);
    audio.onerror = () => setTocando(null);
    void audio.play().catch(() => setTocando(null));
    setTocando(voiceId);
  };

  const selecionada = vozes?.find((v) => v.voice_id === value);
  const semChave = !temChave || (error instanceof ErroVozes && error.code === "missing_key");

  const campoManual = manual ? (
    <Campo
      id="voice-id-manual"
      rotulo="Código da voz (voz clonada)"
      largura="cheia"
      className="sm:max-w-xs"
      data-testid="voice-id-manual"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="EXAVITQu4vr4xnSDxMaL"
    />
  ) : (
    <Botao variante="discreto" tamanho="compacto" onClick={() => setManual(true)}>
      Digitar o código da voz
    </Botao>
  );

  if (semChave) {
    return (
      <div className="grid gap-3">
        <p className="text-sm" style={{ color: "var(--via-tinta-2)" }}>
          Cadastre a chave do ElevenLabs em Integrações para ver as vozes.
        </p>
        <div>{campoManual}</div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="grid gap-2" data-testid="voice-picker-loading">
        {[0, 1, 2].map((i) => (
          <Esqueleto key={i} forma="bloco" altura={56} raio="item" rotulo={i === 0 ? "Carregando as vozes" : undefined} />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="grid gap-3">
        <Aviso tom="erro" compacto>
          {error instanceof Error ? error.message : "Não foi possível listar as vozes."}
        </Aviso>
        <div className="flex flex-wrap items-center gap-3">
          <Botao variante="contorno" tamanho="compacto" icone={<RefreshCw size={16} strokeWidth={1.5} />} onClick={() => void refetch()}>
            Tentar de novo
          </Botao>
          {campoManual}
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-3" data-testid="voice-picker">
      <p className="text-sm" style={{ color: "var(--via-tinta-2)" }}>
        {selecionada
          ? `Voz escolhida: ${selecionada.name}`
          : value
            ? `Voz escolhida: ${value}`
            : "Nenhuma voz escolhida. Ouça as prévias e escolha uma."}
      </p>

      <ul className="grid max-h-80 gap-2 overflow-y-auto pr-1">
        {(vozes ?? []).map((voz) => {
          const ativa = voz.voice_id === value;
          const emPlay = tocando === voz.voice_id;
          return (
            <li key={voz.voice_id}>
              <div
                className="flex items-center gap-3 rounded-[var(--via-r-item)] p-3 transition-colors hover:bg-[var(--via-canvas)]"
                style={{
                  boxShadow: ativa ? "inset 0 0 0 2px var(--via-ciano-forte)" : "inset 0 0 0 1px var(--via-linha)",
                  background: ativa ? "var(--via-ciano-nevoa)" : undefined,
                }}
              >
                <BotaoIcone
                  rotulo={emPlay ? `Pausar prévia de ${voz.name}` : `Ouvir prévia de ${voz.name}`}
                  variante="discreto"
                  tamanho="compacto"
                  semDica
                  disabled={!voz.preview_url}
                  icone={emPlay ? <Pause size={16} strokeWidth={1.5} /> : <Play size={16} strokeWidth={1.5} />}
                  onClick={() => alternarPreview(voz.voice_id, voz.preview_url)}
                />

                <button
                  type="button"
                  onClick={() => onChange(voz.voice_id)}
                  aria-pressed={ativa}
                  className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left"
                >
                  <span className="text-sm font-medium" style={{ color: "var(--via-tinta)" }}>
                    {voz.name}
                  </span>
                  {voz.labels.length > 0 && (
                    <span className="flex flex-wrap gap-1">
                      {voz.labels.map((l) => (
                        <Selo key={l} compacto>{l}</Selo>
                      ))}
                    </span>
                  )}
                </button>

                {ativa && <Check size={16} strokeWidth={2} className="shrink-0" style={{ color: "var(--via-ciano-forte)" }} aria-hidden />}
              </div>
            </li>
          );
        })}
        {(vozes ?? []).length === 0 && (
          <li className="text-sm" style={{ color: "var(--via-tinta-2)" }}>
            Nenhuma voz encontrada nessa conta do ElevenLabs.
          </li>
        )}
      </ul>

      <div className="flex flex-wrap items-center gap-3">
        <Botao
          variante="discreto"
          tamanho="compacto"
          icone={<RefreshCw size={16} strokeWidth={1.5} />}
          carregando={isFetching}
          onClick={() => void refetch()}
        >
          Atualizar a lista
        </Botao>
        {campoManual}
      </div>
    </div>
  );
}
