# JARVIS Mobile 1.1 · Arquitetura e integrações

## Auditoria da versão 1.0

A base auditada foi `262e2d4493b976c79134607597357a2be26da854`. Os cinco arquivos rastreados eram `index.html`, `manifest.json`, `sw.js`, `icon.png` e `README.md`. O HTML concentrava CSS, captura via Web Audio/ScriptProcessor, PCM mono 16 kHz, reprodução PCM em fila, transcrições, WebSocket v1beta e canvas. A conexão enviava a chave fornecida em memória ao Google. O modelo configurado era `gemini-4-live`, com saída AUDIO e voz Charon. O manifesto tinha escopo relativo, modo standalone e ícone PNG RGB de 512×512. O Service Worker armazenava a interface para fallback e preferia rede. O README continha só o título.

A 1.1 preserva o modelo e o caminho de captura usados em produção. A documentação do Google inclui Function Calling síncrono para Gemini 4 Live no modo padrão. O suporte depende da região, cota e acesso da conta. O modo com token temporário aceita credenciais provisionadas externamente. [Modelo Gemini 4 Live](https://ai.google.dev/gemini-api/docs/models/gemini-4-live) · [Ferramentas Live](https://ai.google.dev/gemini-api/docs/live-tools) · [Protocolo WebSocket](https://ai.google.dev/api/live) · [Tokens temporários](https://ai.google.dev/gemini-api/docs/ephemeral-tokens)

## Fluxo

- `live.mjs` controla ciclo da sessão, mensagens e transcrições. `protocol.mjs` monta o setup com a lista de declarações habilitadas. `audio.mjs` mantém captura e reprodução. `orb.mjs` usa os níveis de captura e de saída e reduz o trabalho quando oculto ou com movimento reduzido.
- `agent.mjs` compara a revisão declarada da ferramenta com a configuração autorizada, valida argumentos, impede chamadas duplicadas e correlaciona cada `toolResponse` ao ID do `toolCall`. Pausa o envio do microfone durante chamadas pendentes. Aplica timeout de 20 segundos à confirmação e à execução, e recebe cancelamentos do Live.
- `panels.mjs` gerencia permissões, sessões de credenciais, formulários, histórico e links de Atalhos. Disponibiliza um ponto de expansão por tipo de conector. `memory.mjs` encapsula a persistência local para uma futura troca por IndexedDB, banco remoto ou busca semântica autorizada.
- Os parâmetros do modelo não controlam URLs, autenticação, métodos ou cabeçalhos. A chamada HTTPS omite cookies e rejeita redirecionamentos. Para compartilhar um resultado, o usuário opta pelo campo JSON `message`, confirma cada ação e o motor limita conteúdo e tamanho. Após o primeiro resultado externo compartilhado, as próximas chamadas HTTPS na sessão também exigem confirmação. O terminal registra status, códigos HTTP e duração sem URLs, payloads, respostas brutas ou cabeçalhos.

## Compatibilidade e próximos conectores

| Integração | Caminho previsto |
| --- | --- |
| Apple Maps, Calendar, Reminders, Music, WhatsApp e Spotify no iPhone | Atalhos definidos pelo usuário podem abrir apps ou realizar ações disponibilizadas pelo iOS. No Mapas, o Atalho pode abrir um itinerário. Consultas e automações executadas localmente dependem das permissões do Atalhos. |
| Siri e HomeKit | A Siri pode acionar Atalhos compatíveis pelo nome. Para HomeKit, use ações autorizadas do app Casa dentro de um Atalho. Controle direto da PWA, ativação personalizada por voz no sistema e retorno nativo de resultados ficam fora da implementação atual. |
| Gmail, Calendar, Drive, Tasks e Sheets | Adaptadores por serviço com escopos mínimos e consentimento. Usar OAuth com PKCE quando o fluxo do provedor permitir. Para fluxos Google com troca de código e refresh token, usar um intermediário com sessão autenticada. |
| Google Maps | Links para abrir rotas. Dados de trânsito ou rotas programáticas exigem verificar as APIs, restrições e faturamento do projeto antes de ativar um conector. |
| WhatsApp, Telegram e e-mail | Atalhos para abertura. Envio oficial via backend com confirmação, credenciais fora da PWA e escopos adequados. |
| Home Assistant, Windows, agentes externos e dispositivos | Usar webhooks autorizados ou endpoints com operações fixas, validação e retorno estruturado. Para serviços privados ou sem CORS, usar intermediário próprio autenticado, com lista de destinos autorizados. |
| Apple Watch e Apple Health | A PWA não acessa diretamente HealthKit ou Watch Connectivity. Um Atalho pode ler métricas autorizadas quando a ação estiver disponível no aparelho. Um futuro app nativo pode solicitar tipos específicos de HealthKit e usar Watch Connectivity. |
| Garmin | Verificar compatibilidade com Garmin Connect Personal API. Usar um intermediário para a chave e os tokens. O programa empresarial tem processo de aprovação separado. |
| Samsung Galaxy Watch | Verificar modelo, pareamento e sincronização. Samsung Health Data SDK exige Android compatível e aprovação de parceiro para distribuição. |
| Amazfit, Xiaomi e outros | Confirmar modelo, região, aplicativo de sincronização e APIs oficiais. Investigar SDK Zepp OS para os dispositivos Amazfit elegíveis e exportações autorizadas do app do fabricante. Não há integração pronta ou suporte genérico a relógios Xiaomi. |

Para relógios, definir adaptadores somente leitura primeiro. Cada um deve declarar disponibilidade e autorização por métrica (frequência, passos, distância, sono e atividades), origem, horário, unidade e janela de leitura. Bateria, notificações e comandos são capacidades separadas e dependem do modelo. Preferir métricas agregadas, consentimento revogável e retenção mínima. Dados de saúde não devem ser armazenados ou enviados ao Gemini pelo conector padrão. [HealthKit](https://developer.apple.com/documentation/healthkit) · [Watch Connectivity](https://developer.apple.com/documentation/watchconnectivity) · [Garmin Connect](https://developer.garmin.com/gc-developer-program/overview/) · [Samsung Health Data SDK](https://developer.samsung.com/health/data/overview.html) · [Zepp OS](https://developer.zepp.com/)

## CarPlay

No iPhone, um Atalho pode encaminhar uma rota ao app Mapas, abrir um app de música ou iniciar uma automação autorizada. A saída de áudio da PWA pode seguir a rota Bluetooth escolhida pelo iOS, conforme o veículo e o perfil de áudio. A captura pelo microfone do carro, a continuidade em segundo plano e a integração de voz dependem do aparelho e não foram verificadas. Faça a configuração e as confirmações com o veículo estacionado.

A PWA não aparece como app no painel de CarPlay. Uma futura experiência nativa de conversação teria de seguir o fluxo de autorização da Apple e obter o entitlement correspondente. Navegação própria e áudio nativo têm categorias separadas. Para minimizar distrações, priorizar respostas curtas por voz e evitar confirmações visuais em movimento. [Guia CarPlay da Apple](https://developer.apple.com/download/files/CarPlay-Developer-Guide.pdf) · [CarPlay Voice-Based Conversation](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.carplay-voice-based-conversation)

## Backend opcional

Manter a PWA no Pages e usar, por exemplo, Cloudflare Workers ou uma função serverless de baixo custo para emitir tokens Gemini Live de uso único e curta duração. Autenticar o usuário, limitar taxa e cota e manter a chave do Google em secrets do servidor. Para OAuth, verificar `state`, PKCE e redirect URI, e manter refresh tokens no backend. O intermediário de webhooks deve aceitar apenas rotas configuradas, verificar autorização por usuário, bloquear redirecionamentos e destinos internos ou não autorizados e devolver um contrato reduzido. Nenhum backend acompanha esta versão.
