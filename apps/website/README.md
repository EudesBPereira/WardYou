# Site institucional do WardYou (`apps/website`)

Site estático de `wardyou.com`, em **pt-BR** (raiz `/`) + `/en/`, `/es/`, `/fr/`.
Node puro, **sem nenhuma dependência npm** (não mexe no `package-lock.json` além do
registro do workspace, que o próximo `npm install` adiciona sozinho), sem framework,
sem cookies, sem analytics.

```
apps/website/
  build.mjs              gera dist/ (páginas, sitemap, robots, .well-known, staticwebapp.config.json)
  site.config.json       configuração ÚNICA (URL do site, API, Google Play, e-mail, prazo de exclusão, empresa)
  locales/{pt,en,es,fr}.json   todos os textos (o build falha se as 4 línguas divergirem)
  src/lib/markdown.mjs   conversor markdown -> HTML (páginas legais)
  src/templates/         layout.mjs (head/SEO/cabeçalho/rodapé), pages.mjs (páginas), svg.mjs (ícones e mockups)
  src/assets/            css/site.css, js/site.js, fonts/ (Sora, OFL), img/ (marca, favicons, Open Graph)
  scripts/serve.mjs      servidor local que imita o Static Web Apps (rotas, 404, headers/CSP)
  scripts/check-links.mjs  checador de links internos, âncoras, hreflang, sitemap e sanidade de acessibilidade
```

## Como rodar

```bash
cd apps/website
npm run build     # gera dist/
npm run dev       # build + servidor em http://localhost:8080  (PORT=xxxx para trocar)
npm run check     # build + checador de links/âncoras/a11y (sai com erro se algo quebrar)
```

Não precisa de `npm install`. Node ≥ 20.

### Configuração (um lugar só: `site.config.json`)

| Chave | Padrão | Variável de ambiente que sobrescreve |
|---|---|---|
| `siteUrl` | `https://wardyou.com` | `SITE_URL` |
| `apiBase` | URL do **QA** (`https://wardyou-qa-api....azurecontainerapps.io`) | `API_BASE` |
| `playStore.status` | `soon` (selo "Em breve no Google Play", **não clicável**) | `PLAY_STORE_STATUS=live` |
| `playStore.url` | `https://play.google.com/store/apps/details?id=com.wardyou.app` | `PLAY_STORE_URL` |
| `contactEmail` | `contato@wardyou.com` | `CONTACT_EMAIL` |
| `accountDeletionDays` | `30` | — |
| `company.legalName/cnpj/address` | vazio (não aparece) | — |

Exemplo de build de produção quando o app for publicado e a API de produção existir:

```bash
API_BASE=https://api.wardyou.com PLAY_STORE_STATUS=live npm run build
```

`API_BASE` entra em dois lugares: no formulário de contato e na **CSP** (`connect-src`) do
`staticwebapp.config.json`. Trocar a API exige rebuild — não edite o JSON gerado à mão.

## Placeholders — decisões do fundador antes de publicar

- **Link da Google Play**: o app não está publicado; o selo diz "Em breve" e não é link.
  Ao publicar, `playStore.status = "live"` (confira se a URL final é a do `com.wardyou.app`).
- **Preços**: a página `/planos/` diz "Gratuito no lançamento" e "Planos — em definição".
  Nenhum preço foi inventado. Está marcada no HTML (`data-placeholder="plans"`) e no código
  (`TODO(fundador)` em `pages.mjs`).
- **E-mail**: `contato@wardyou.com` é usado para tudo (contato, privacidade/LGPD, segurança,
  `security.txt`). A caixa precisa existir. Se houver um e-mail do encarregado (DPO), troque
  ou acrescente.
- **Prazo de exclusão de conta**: `/excluir-conta/` promete conclusão "em até **30 dias**" após
  a confirmação (`accountDeletionDays`). Hoje a exclusão é **manual** (a API só registra o
  pedido em auditoria). Confirme o prazo — ou ajuste o número — antes de publicar.
- **Empresa**: razão social, CNPJ e endereço (`company.*`) — aparecem no rodapé quando preenchidos.
- **Páginas legais**: são renderizadas de `docs/legal/politica-de-privacidade.md`,
  `docs/legal/termos-de-uso.md` e `docs/legal/aviso-crianca.md` (fallback no código para
  `docs/PRIVACY.md` / `docs/TERMS.md`). Enquanto o markdown tiver `[PREENCHER]` ou
  `[CONDICIONADO]` (ou se declarar "rascunho"), o build:
  1. imprime **WARNING** no console;
  2. mostra no topo da página a faixa "Rascunho em revisão jurídica — não publicado";
  3. marca a página `noindex` e a tira do `sitemap.xml`.
  Nas versões en/es/fr, as páginas legais mostram o texto em português com o aviso
  "a versão oficial está em português".
- **Logo**: `Image/wardyou-logo.png` ainda tem o texto **"wityu"** e um xadrez de
  "transparência" desenhado nos pixels (o PNG é RGB, sem alfa) — **não foi usado**. A marca do
  site vem de `apps/mobile/assets/android-icon-foreground.png` (alfa real), e o nome é texto em
  Sora. Quando houver um logotipo WardYou vetorial, troque `src/assets/img/mark-*.png`.

## Formulário de contato e de exclusão de conta

Os dois fazem `POST {API_BASE}/api/v1/contact` (JSON). Rota nova na API:
`apps/api/src/routes/contact.ts` + `apps/api/src/services/contactService.ts`.

- Validação Zod (nome ≤120, e-mail, assunto `question|support|privacy|press|partnership`,
  mensagem 10–5000, `consent: true` obrigatório), `bodyLimit` de 32 KiB, erros de cliente
  respondem 4xx (não 500).
- Honeypot (`website`): preenchido → responde 202 e descarta.
- Rate limit em memória: 5 mensagens / 10 min por IP (último item do `X-Forwarded-For`, que é
  o que o ingress do Container Apps acrescenta). Por réplica — suficiente para um formulário.
- Envio pelo `lib/mailer.ts` (Azure Communication Services: `ACS_CONNECTION_STRING` +
  `MAIL_FROM`) para **`CONTACT_TO`** (lista separada por vírgula). **Sem `CONTACT_TO` (ou sem
  ACS), a resposta continua 202** e o fato é registrado no log: fora de produção com o texto
  completo; com `NODE_ENV=production` só id/assunto/tamanho (o corpo é dado pessoal) num
  `console.error` alto — ou seja, **em produção a mensagem se perde**. Configurar antes de
  publicar o site, no Container App:
  `az containerapp update -n wardyou-qa-api -g wardyou --set-env-vars CONTACT_TO=contato@wardyou.com`
- O pedido de exclusão pelo site chega como mensagem de assunto "Privacidade / LGPD" com o
  prefixo "Pedido de EXCLUSÃO DE CONTA". A equipe confirma pelo e-mail da conta antes de excluir.
- Sem JavaScript, o formulário mostra o e-mail (`mailto:`) como alternativa. Em erro de rede,
  a mensagem de erro também oferece o e-mail.

### CORS — o que precisa mudar na API (não foi alterado)

`server.ts` lê `CORS_ORIGIN` como lista separada por vírgula (o `*` vira "refletir a origem").
Para o site conseguir postar, **acrescente** (sem remover o que já existe) ao `CORS_ORIGIN` do
Container App:

```
https://wardyou.com,https://www.wardyou.com
```

(e a URL `*.azurestaticapps.net` gerada pelo Static Web Apps, se for testar por ela). Se
`CORS_ORIGIN` já for `*`, não precisa mudar nada. O `.env` local não foi tocado.

## Deep links (`/.well-known/`)

O build copia `docs/deeplinks/.well-known/assetlinks.json` e `apple-app-site-association` para
`dist/.well-known/` (valida que são JSON) e gera `security.txt`. O `staticwebapp.config.json`
força `Content-Type: application/json` no AASA (arquivo **sem extensão**).

**Atenção:** o app declara os App Links no host **`app.wardyou.com`**, não em `wardyou.com`.
Esses dois arquivos precisam responder em `https://app.wardyou.com/.well-known/...`. O jeito
mais simples é adicionar `app.wardyou.com` como **segundo domínio personalizado do mesmo Static
Web App** — aí o mesmo `dist/` atende os dois hosts, e `/join?familyInvite=CODE` cai na página
`/join/` (fallback "abra no app", com o código do convite e o botão `wardyou://join/CODE`).
Lembretes de `docs/deeplinks/README.md`: o SHA-256 no `assetlinks.json` hoje é o do **debug
keystore** (trocar pelo de release/Play App Signing antes da loja) e o AASA tem `TEAMID`
(só importa quando houver iOS). O build avisa sobre o `TEAMID`.

## Publicar no Azure Static Web Apps (ação do fundador — nada foi criado)

1. **Build** com os valores de produção (ver tabela acima) e `npm run check`. Resolva todo
   `WARNING` de página legal antes.
2. **Criar o recurso** (Free basta; Standard se quiser mais domínios/SLA):
   ```bash
   az staticwebapp create -n wardyou-site -g wardyou -l eastus2 --sku Free
   az staticwebapp secrets list -n wardyou-site -g wardyou --query properties.apiKey -o tsv   # token de deploy
   ```
3. **Enviar o `dist/`** (escolha um):
   - SWA CLI: `npx @azure/static-web-apps-cli deploy ./dist --deployment-token <TOKEN> --env production`
   - GitHub Actions (`Azure/static-web-apps-deploy@v1`) com `app_location: apps/website/dist`,
     `skip_app_build: true` e um passo anterior `node apps/website/build.mjs`; token no secret
     `AZURE_STATIC_WEB_APPS_API_TOKEN`.
   O `staticwebapp.config.json` já vai dentro do `dist/` (rotas, 404, headers, MIME).
4. **DNS** (no provedor do domínio `wardyou.com`):
   - `www` → `CNAME` para `<nome>.azurestaticapps.net`;
   - raiz `wardyou.com` → registro `ALIAS`/`ANAME` (ou zona no Azure DNS) para o Static Web
     App, validado com o `TXT` que o portal mostra;
   - `app` → `CNAME` para o mesmo `<nome>.azurestaticapps.net` (deep links);
   - depois: `az staticwebapp hostname set -n wardyou-site --hostname wardyou.com` (idem `www`
     e `app`). O certificado HTTPS é emitido pelo próprio Azure.
5. **API**: `CORS_ORIGIN` (acima) e `CONTACT_TO` + ACS no Container App.
6. **Conferir no ar**:
   ```bash
   curl -sI https://wardyou.com/ | grep -i -E "content-security|strict-transport"
   curl -sI https://app.wardyou.com/.well-known/apple-app-site-association   # 200, application/json, sem redirect
   curl -s  https://app.wardyou.com/.well-known/assetlinks.json
   curl -sI https://wardyou.com/nao-existe                                     # 404 com a página própria
   adb shell pm verify-app-links --re-verify com.wardyou.app && adb shell pm get-app-links com.wardyou.app
   ```
   Envie uma mensagem pelo formulário e confira o e-mail (ou o log do container).
   Submeta `https://wardyou.com/sitemap.xml` no Google Search Console.

## Segurança, privacidade e qualidade

- Headers (via `staticwebapp.config.json`): CSP restrita (`script-src 'self'`, `style-src 'self'`,
  sem inline; `connect-src` só o próprio site e a API), HSTS, `X-Content-Type-Options`,
  `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`.
- **Sem cookies, sem analytics, sem fontes de terceiros** (Sora é servida pelo site; o corpo usa
  a fonte do sistema). Por isso não há banner de cookies — e o site diz isso no rodapé.
- Acessibilidade: contraste AA conferido (texto secundário escurecido para `#4E5F6E`), foco
  visível, link "pular para o conteúdo", navegação por teclado (menu e seletor de idioma
  fecham com Esc), rótulos em todos os campos, `prefers-reduced-motion` desliga animações,
  mockups de telefone são SVG com `aria-label`.
- Nada de depoimentos, números de usuários, notas, prêmios ou selos. Os textos foram conferidos
  contra o que o app faz hoje (e dizem os limites: iPhone, abas anônimas, permissões).

## Editar textos / adicionar página

- Textos: `locales/*.json`. Toda chave do `pt` tem que existir nas outras 3 línguas — o build
  para se não existir. Em textos ricos dá para usar `**negrito**`, `[link](page:features#ancora)`
  e `{email}`/`{days}`.
- Slugs por língua ficam em `slugs` de cada locale (o `hreflang` e o seletor de idioma se
  ajustam sozinhos).
- Nova página: id em `PAGE_IDS` (`build.mjs`) + função em `pages.mjs` + `slugs`/textos nos 4
  locales.
- Imagens da marca e de Open Graph foram geradas a partir de
  `apps/mobile/assets/android-icon-foreground.png` (recorte + redimensionamento) e da fonte Sora.
