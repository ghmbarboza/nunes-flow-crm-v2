Marca Viver de IA — arquivos do kit oficial (Drive › Logos, marketing@viverdeia.ai).

- `logo.svg` — assinatura horizontal (ícone + VIVER DE IA) para fundos claros.
  É a que aparece no alto do onboarding (/setup).
- `logo-white.svg` — a mesma assinatura em branco, para fundos navy.
- `icon.svg` — só o ícone, para fundos claros. Os caminhos dele são a fonte do VIA
  desenhado no app (o símbolo da assistente, em src/components/via/simbolo/Simbolo.tsx)
  e nos ícones da aba e do celular (favicon.ico, apple-touch-icon.png, pwa-*).

Para trocar a versão, substitua o arquivo mantendo o nome; a página usa
`/brand/logo.svg` (o componente `Marca`, em src/components/Marca.tsx) e, se ele não
carregar, cai no VIA desenhado no código, com o nome. Se o `icon.svg` mudar, os testes
do símbolo e dos ícones avisam: refaça os ícones com `node scripts/gerar-icones.cjs`
(precisa do Chromium do Playwright: `npx playwright install chromium`) e troque a
versão do cache em `public/sw.js` e o `?v=` dos ícones no `index.html`.
