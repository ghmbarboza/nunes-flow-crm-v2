// Avaliador de expressões das receitas no Deno: JSONata do esm.sh com as
// funções auxiliares registradas ($telefone, $documento, $dataBR, $padrao,
// $centavos, $dataISO, $semHtml, $numero) e $now()/$millis() presos ao `agora`
// do contexto (o relógio da tentativa, o mesmo da reconstrução).
//
// A expressão compilada fica guardada num Map por texto (receita.ts,
// criarAvaliadorComCache), um só por isolate: a leitura avalia o `mapear` de
// cada item, e compilar a cada vez estourava a CPU da Edge Function (achado
// C-3). O vitest monta o mesmo avaliador com o pacote npm (src/lib/receita.v2.test.ts).
// @ts-ignore: jsonata é CommonJS (export =); o esm.sh entrega a função como default em runtime.
import jsonata from "https://esm.sh/jsonata@2.0.6";
import { criarAvaliadorComCache, type Avaliador, type ExpressaoCompilada } from "../receita.ts";

const avaliador: Avaliador = criarAvaliadorComCache((texto) => jsonata(texto) as unknown as ExpressaoCompilada);

export function criarAvaliador(): Avaliador {
  return avaliador;
}
