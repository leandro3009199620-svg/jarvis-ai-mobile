# JARVIS Mobile 1.8.1 · Universal iOS Controller

PWA estática para iPhone com Gemini Live, voz Charon em português brasileiro, conversa por voz e texto, transcrições e núcleo holográfico reativo. Inclui ferramentas autorizadas de Atalhos e n8n/API HTTPS, terminal de atividades e memória local. A versão 1.2 acrescenta uma biblioteca de comandos para um único Atalho.

## Instalar ou atualizar pelo iPhone

1. Após a publicação da versão, abra o [JARVIS Mobile](https://leandro3009199620-svg.github.io/jarvis-ai-mobile/) no Safari. Toque em **Compartilhar → Adicionar à Tela de Início**. Para atualizar uma instalação anterior, encerre a sessão, feche a PWA e outras abas do JARVIS, depois reabra com internet.
2. Em **Conexão da IA**, cole uma chave Gemini pessoal ou selecione **Token temporário Live** e cole o token emitido pelo seu servidor. Selecione o modelo Live e permita o microfone ao iniciar a conversa.
3. Em **Conectores**, cadastre sua ferramenta, salve e toque em **Habilitar**. Inicie uma nova conversa após cadastrar ou alterar ferramentas. A cópia em memória da credencial Gemini é descartada ao encerrar a conversa e as credenciais HTTPS ficam em memória até recarregar a página, editar ou desconectar o conector.

O shell abre offline após a primeira instalação do cache. Gemini Live e webhooks precisam de internet. Ao colocar a PWA em segundo plano, a sessão de voz é encerrada por privacidade.

## Área de trabalho com painéis

Na versão 1.4, Núcleo de voz, Conversa, Atividade, Meu aparelho, Câmera, Conexão da IA, Conectores e Memória compartilham a mesma tela. Use **−** para recolher um painel e **↗** para ampliá-lo. Toque novamente em **↗** ou pressione **Esc** para voltar. Em paisagem e telas maiores, o núcleo, a conversa e o terminal aparecem lado a lado. Em retrato, o layout se reorganiza e mantém os controles acessíveis por toque.

O código público do Rose para Windows coloca componentes de interface dentro de um formulário WinForms sem bordas. Ele foi usado como referência para a organização por painéis. A interface do JARVIS foi criada em CSS e DOM, com os próprios recursos disponíveis na PWA. [Formulário do Rose auditado](https://github.com/meemanali/Rose_Voice-Controlled-Windows-App/blob/48982778c3fb386d6ba1572b6bbcd6aa84b54f8d/Rose/Form1.Designer.cs#L30)

## Salvar a chave Gemini no iPhone

Em **Conexão da IA**, digite sua chave API e toque em **Salvar chave neste iPhone**. Da próxima vez, toque em **Iniciar conversa** com o campo vazio. Abra o mesmo endereço e a mesma instalação do JARVIS. Para remover a cópia local, toque em **Apagar chave salva**. Tokens temporários e credenciais dos conectores não são salvos por este recurso.

A chave fica criptografada no IndexedDB com uma chave de criptografia não exportável. O próprio site consegue recuperá-la automaticamente e scripts da mesma origem também podem usar esse armazenamento. Use apenas no seu aparelho pessoal e em uma origem confiável. O Safari pode apagar a cópia ao limpar os dados do site. A PWA instalada e uma aba do Safari podem manter dados separados. Nenhum segredo é colocado no Git ou nos arquivos publicados. Se aparecer **Atualizar JARVIS** no cabeçalho, use o botão para carregar uma nova versão sem apagar os dados locais.

## Perguntar sobre clima e assuntos atuais

Em **Conexão da IA**, marque **Pesquisar na web durante a conversa** antes de iniciar. Pergunte, por exemplo, “Vai chover hoje em São Paulo?”. O Gemini pode usar Google Search e responder com a voz Charon. As referências que o serviço devolver aparecem junto à resposta. Esse modo não usa a localização do iPhone, não precisa de Atalho e fica desligado por padrão. Se sua conta ou modelo não aceitar busca, desmarque a opção e abra outra sessão.

O Google processa as pesquisas e pode cobrar pelo uso conforme as condições do projeto. O JARVIS mantém as referências e as respostas identificadas como pesquisas na conversa atual, fora da memória exportável. [Pesquisa no Gemini Live](https://ai.google.dev/gemini-api/docs/live-tools#google-search) · [Condições do provedor](https://ai.google.dev/gemini-api/docs/terms#grounding-with-google-search)

## Usar DeepSeek quando o Gemini estiver indisponível

1. Em **Ajustes → Conexão da IA → Provedor**, escolha **DeepSeek · voz do aparelho e ferramentas**.
2. Cole sua chave da plataforma DeepSeek no campo **Chave API DeepSeek**, escolha **DeepSeek V4 Flash** ou **DeepSeek V4 Pro** e toque em **Testar conexão DeepSeek** se quiser verificar a chave, o modelo e o acesso. O teste faz uma chamada curta de chat que pode consumir saldo.
3. Toque em **Iniciar conversa**. Escreva em **Conversa** ou use **Falar com DeepSeek**. Use **Ouvir resposta** para reproduzir a última resposta. O JARVIS mantém as últimas seis trocas desta sessão para dar contexto. Para voltar à voz, selecione **Gemini Live · voz e ferramentas**.

A troca é manual. O DeepSeek recebe as mensagens e os resultados autorizados desta sessão. A chave fica em memória até encerrar, trocar de provedor ou sair da tela. O ditado e a voz em português brasileiro dependem dos recursos do Safari e do iOS. Se o ditado da página estiver indisponível, use o microfone do teclado e toque em **Enviar**. Charon continua disponível no Gemini Live. O DeepSeek usa o mesmo mecanismo de confirmação, registro e permissões para ferramentas habilitadas, incluindo os Atalhos, câmera e webhooks. As ferramentas de pesquisa e leitura vinculadas ao Gemini continuam no Gemini. Limites e saldo são gerenciados pela plataforma DeepSeek. [Documentação da API](https://api-docs.deepseek.com/) · [Plataforma DeepSeek](https://platform.deepseek.com/)

## Diagnosticar a conexão Gemini Live

1. Em **Ajustes → Conexão da IA**, escolha **Gemini 4 Live** (padrão), **Gemini 3.8 Live** ou **Gemini 3.1 Flash Live Preview**. Para um identificador específico, use **Outro modelo Live**. A configuração da voz Charon é a mesma em todos.
2. Com a conversa encerrada e uma chave pessoal informada ou salva, toque em **Diagnosticar conexão Gemini**. O teste abre o WebSocket e verifica se o Gemini confirma o setup do modelo e das ferramentas habilitadas. Ele termina sem abrir o microfone ou enviar áudio. Para tokens temporários, inicie uma conversa, pois o teste poderia consumir um token de uso único.
3. Consulte **Atividade**. `WS` indica fechamento do WebSocket, `API` indica erro recebido no protocolo Live e `HTTP` identifica a chamada separada de leitura ou pesquisa com `gemini-3.8-flash`. Compare o limite do modelo e do projeto da chave que o JARVIS usa no [Google AI Studio](https://aistudio.google.com/rate-limit).

| Evento | Comportamento |
| --- | --- |
| `429` ou `RESOURCE_EXHAUSTED` | Exibe a resposta do provedor. No Live, o intervalo inicial de reconexão é de cerca de 5 segundos. |
| `1008` | Exibe a razão enviada pelo servidor. Uma rejeição de política, modelo ou configuração encerra a tentativa. Uma razão explícita de limite é tratada como tal. |
| `1011` ou `503` | Registra a falha interna ou indisponibilidade. No Live, começa a reconexão em cerca de 1 segundo. |
| Falha de handshake sem detalhes | O Safari pode expor só um erro de transporte e o fechamento `1006`. Nesse caso, o JARVIS informa os dados disponíveis. |

As reconexões Live usam até quatro tentativas consecutivas com atraso exponencial e pequena variação. A mesma instância da PWA aguarda o fechamento do socket anterior antes de abrir outro. Quando o Gemini disponibiliza um handle válido, o JARVIS tenta retomar a sessão. O handle fica em memória e é descartado ao encerrar. Uma chave API pode iniciar uma nova sessão se não houver handle. Uma nova sessão não tem o contexto da anterior no servidor. Solicitações pendentes são canceladas localmente e a execução de ferramentas não é reenviada pelo JARVIS. O envio de PCM para após uma pausa de aproximadamente um segundo e volta quando há voz detectada.

O shell usa um cache versionado por endereço da PWA. Se **Atualizar JARVIS** aparecer, toque nele para ativar a atualização e recarregar sem apagar a memória local. Anote o código e a descrição em **Atividade** ao investigar falhas. Credenciais e handles são ocultados nos diagnósticos.

[Protocolo WebSocket](https://ai.google.dev/api/live) · [Gerenciamento de sessões](https://ai.google.dev/gemini-api/docs/live-session) · [Function Calling e modelos Live](https://ai.google.dev/gemini-api/docs/live-tools) · [Tokens temporários](https://ai.google.dev/gemini-api/docs/ephemeral-tokens)

## Pesquisa por voz na própria interface

Peça “JARVIS, pesquise a previsão do tempo em São Paulo”. A busca integrada do Gemini Live e a ferramenta Pesquisa na web do Controller mostram o resultado na **Mesa de pesquisa**, com resposta, fontes e andamento. A ferramenta do Controller e o leitor usam uma chave API pessoal para a chamada de pesquisa. O projeto Gemini precisa ter acesso ao Google Search, que pode consumir cota ou gerar cobrança. Quando o provedor não retorna conteúdo verificável, a Mesa mostra o erro sem abrir o navegador. Se aparecer **HTTP 429**, confira a cota do seu projeto no [Google AI Studio](https://aistudio.google.com/rate-limit).

## Ler o conteúdo de uma página

Na sessão com **Chave API pessoal**, cole um link público HTTPS no chat e peça algo como “Leia esta página e me diga quais são os horários de atendimento: https://…”. Toque em **Ler link colado** ou **Enviar** para encaminhar o endereço à leitura. Confira e toque em **Ler página agora**. O JARVIS abre a **Mesa de pesquisa** com janelas de resposta, fontes e andamento. A resposta ou o motivo da falha também aparece em **Conversa**, mesmo se o Gemini Live não escolher a ferramenta sozinho. Use **Pesquisa** no cabeçalho para reabrir a última consulta recolhida. Para links de busca do Google, marque **Pesquisar na web durante a conversa** antes de iniciar a sessão. O JARVIS aproveita os termos do link para pesquisar dentro da conversa. Para perguntas de clima e notícias sem um endereço, use a pesquisa integrada.

A leitura usa o mesmo projeto Gemini em uma chamada separada e só entrega um resumo utilizável se o serviço confirmar que recuperou o endereço solicitado. Comandos por voz como “abra google.com” também encaminham o site para a Mesa de pesquisa. Links diretos de apps continuam disponíveis. Links privados, sites com login obrigatório, páginas bloqueadas e paywalls podem ficar inacessíveis. Tokens temporários de Live não autenticam a chamada de leitura de páginas. [URL Context do Gemini](https://ai.google.dev/gemini-api/docs/url-context)

## JARVIS Controller

Monte um único Atalho chamado **JARVIS Controller**, habilite seus comandos em **Conectores → JARVIS Controller** e reinicie a conversa. A biblioteca envia uma operação e parâmetros validados ao Atalhos. Ações sensíveis exigem confirmação e cada comando depende das ações e permissões configuradas no iPhone.

Use **Testar retorno da bateria** para verificar o callback. Se a tela inicial instalada não reconhecer o retorno, faça o teste pela aba do Safari. O resultado chega à interface e pode ser incluído em uma nova conversa com sua autorização. [Guia do controlador, contrato e distribuição](docs/ios-controller.md)

## Navegação e monitoramento do iPhone

Habilite **Pesquisa na web** e **Mostrar página HTTPS** na biblioteca. Para abrir especificamente o app **Safari**, acrescente o bloco correspondente no Atalho. Em **Conectores → Monitoramento do iPhone** há instruções para alertas locais de bateria baixa e conexão Bluetooth do Ultra 9. [Guia de navegação e alertas](docs/device-monitoring.md)

## Meu aparelho

Abra **Meu aparelho · status e arquivos** no JARVIS. O painel mostra o sinal de rede do navegador, se o JARVIS está instalado ou em uma aba, a sessão do Gemini ao vivo e o microfone e a câmera usados pelo JARVIS. O sinal de rede é uma indicação do navegador e pode existir sem acesso à internet. Você também pode perguntar “JARVIS, qual é o seu status?”.

Diga **“JARVIS, abra meus arquivos”** e toque em **Escolher arquivo**, ou use o botão na seção. A prévia é local e aceita imagens de até 8 MB e TXT, Markdown, CSV ou JSON de até 128 KB. Para um trecho de texto, **Revisar trecho antes de enviar** prepara no chat até 2.500 caracteres para você revisar. A transferência só ocorre ao tocar em **Enviar**. Imagens ficam na prévia local. Use **Limpar prévia** para descartá-la.

O seletor do iOS concede acesso ao item que você escolheu. Não há varredura de pastas, Arquivos, Fotos, processos ou notificações de outros aplicativos. Para bateria e eventos Bluetooth continue usando as automações documentadas e o JARVIS Controller. [Isolamento de arquivos no iOS](https://developer.apple.com/library/archive/documentation/FileManagement/Conceptual/FileSystemProgrammingGuide/FileSystemDetails/FileSystemDetails.html)

## Câmera no próprio JARVIS

Toque em **Abrir câmera** ou, durante a conversa, diga “JARVIS, abra a câmera” e toque em **Permitir e abrir câmera**. Autorize a câmera no iPhone, enquadre, toque em **Tirar foto** e use **Salvar JPEG**. A câmera é desligada após a captura, ao fechar o painel ou ao sair da PWA. A foto fica na página até você salvar, tirar outra ou fechar. O JARVIS não envia imagens ao Gemini.

A implementação usa a câmera autorizada na PWA. Para abrir o app Câmera do iOS, ainda é possível usar o comando do JARVIS Controller configurado no Atalhos. [Captura de imagens com a API de câmera do navegador](https://developer.mozilla.org/en-US/docs/Web/API/Media_Capture_and_Streams_API/Taking_still_photos)

### Referência ao Rose para Windows

O Rose mapeia frases predefinidas para ações em C# e usa `Process.Start` para iniciar programas como Bloco de Notas, Explorer, Chrome e VLC. A opção de monitor de CPU chama um executável em um caminho local do autor. A opção de aplicativo em execução consulta o processo do próprio Rose. A câmera aparece no README do Rose, mas a revisão consultada não mostra um comando correspondente no código-fonte. O JARVIS usa a API de câmera do navegador para a captura local e usa links oficiais para iniciar serviços compatíveis. Listar processos de outros apps ou executar programas do Windows não se aplica à PWA. [Código do Rose auditado](https://github.com/meemanali/Rose_Voice-Controlled-Windows-App/blob/48982778c3fb386d6ba1572b6bbcd6aa84b54f8d/Rose/Form1.cs)

## Abrir aplicativos sem Atalho

Em **Conectores → JARVIS Controller**, habilite **WhatsApp · conversa direta**, **Spotify · link direto**, **Apple Music · link direto**, **Apple Maps · link direto** ou **Google Maps · link direto** e reinicie a conversa. Peça “abra o Spotify”, “trace uma rota até o MASP no Google Maps” ou “abra uma conversa no WhatsApp com [número internacional]”. Revise e toque no link. O WhatsApp abre o compositor de conversa pelo número e não envia uma mensagem.

Para outro app, copie pelo recurso **Compartilhar** um link público HTTPS oficial para o conteúdo, cole em **Cadastrar ou editar ferramenta → Aplicativo · link direto**, configure um identificador e uma descrição como “Abrir meu álbum no aplicativo X”, salve, habilite e inicie outra conversa. Use **Testar** para conferir o destino sem precisar iniciar Gemini Live. Somente o link cadastrado pelo usuário pode ser entregue ao iOS. Evite links privados ou contendo credenciais.

O iOS pode abrir a página web dependendo do link, do app instalado e das preferências do aparelho. A abertura não revela ao JARVIS se o app está instalado nem concede acesso ao seu conteúdo ou controles. Apps sem link compatível, como Câmera e Ajustes, continuam seguindo as opções do iOS já descritas. [Links universais no iOS](https://developer.apple.com/documentation/Xcode/allowing-apps-and-websites-to-link-to-your-content) · [WhatsApp](https://faq.whatsapp.com/5913398998672934/?locale=pt_BR) · [Spotify](https://developer.spotify.com/documentation/ios/tutorials/content-linking) · [Apple Music](https://support.apple.com/guide/music-web/share-music-apdm0783785d/web) · [Apple Maps](https://developer.apple.com/documentation/mapkit/unified-map-urls) · [Google Maps](https://developers.google.com/maps/documentation/urls/get-started)

## Atalhos personalizados do iPhone

1. Abra **Atalhos → +** e crie um atalho com nome distinto, por exemplo **Minha agenda**. Adicione **Abrir App** e selecione Calendário. Execute uma vez no app Atalhos para conceder as permissões solicitadas.
2. Na PWA, escolha **Atalhos do iPhone**, informe o identificador `abrir_agenda`, descreva o que ele faz e use **Minha agenda** como nome exato do Atalho. Salve, habilite e escolha **Testar** para gerar o link.
3. Inicie uma conversa e diga “JARVIS, abra minha agenda”. Toque em **Abrir Atalho** dentro de um minuto e aceite o aviso do iOS, se exibido. O terminal registra a solicitação de abertura. O link oficial não fornece à PWA um resultado nem a confirmação do término.

Para WhatsApp ou Spotify, use **Abrir App**. Para chegar em casa, configure um Atalho com a ação de itinerário do Mapas e o destino no próprio Atalho. Para ler compromissos, monte no Atalhos uma busca no Calendário seguida de uma ação de exibir ou falar os resultados. O resultado permanece no iOS. [Documentação da Apple](https://support.apple.com/guide/shortcuts/run-a-shortcut-from-a-url-apd624386f42/ios)

## n8n e APIs HTTPS

1. Configure um fluxo de diagnóstico com **Webhook → Respond to Webhook** e resposta JSON `{"message":"Fluxo disponível"}`. Ative o fluxo e copie a URL de produção. Use um caminho que não contenha uma credencial. Para proteger o webhook, habilite **Header Auth** e configure, por exemplo, `X-Webhook-Auth`.
2. Permita no servidor a origem exata da PWA, `https://leandro3009199620-svg.github.io`. Para `POST` JSON, métodos de escrita ou autenticação por cabeçalho, confirme que o servidor ou proxy responde ao preflight `OPTIONS` com a origem, os métodos autorizados e os cabeçalhos utilizados, incluindo `Content-Type` e o cabeçalho de autenticação. Configure CORS também nas respostas de erro. Um proxy HTTPS próprio pode atender ao preflight caso a configuração do n8n não o faça.
3. Cadastre **n8n / API HTTPS** com URL, método, descrição e nomes dos campos obrigatórios de texto, separados por vírgula. O conector envia campos via query string em GET e JSON nos demais métodos. Informe nome e valor do cabeçalho de autenticação, quando necessário. Para Authorization, inclua o esquema no valor, como `Bearer …`.
4. Habilite e toque em **Testar**. O teste executa a operação após confirmação, então comece por um fluxo de diagnóstico. O status **Conectado** só aparece após resposta HTTP 2xx nesta página. Para disponibilizar a ferramenta ao Gemini, inicie uma nova conversa depois de habilitá-la.
5. Peça ao JARVIS para executar a automação. A solicitação de escrita sempre exige toque na PWA. Por padrão, o Gemini recebe status e código HTTP. Permita compartilhar `message` se quiser que ele verbalize o resultado. Essa configuração exige confirmação para cada envio. Produza `message` no fim do fluxo e devolva um status HTTP adequado para falhas de negócio.

Como alternativa de leitura, cadastre um GET sem cabeçalho e sem campos para a API pública deste próprio repositório em `https://api.github.com/repos/leandro3009199620-svg/jarvis-ai-mobile`. Use uma descrição como “Verificar se a API pública do repositório responde”. O resultado para o modelo é o status HTTP. [Webhook no n8n](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/) · [Respond to Webhook](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.respondtowebhook/)

## Memória e permissões

Em **Memória local**, adicione preferências, dispositivos, tarefas e outras informações, pesquise, edite, exporte em JSON ou exclua registros. Habilite a gravação de transcrições somente quando quiser guardá-las nesta página. Use **Usar na conversa**, revise o texto e toque em **Enviar** para compartilhar uma memória com o Gemini. As configurações dos conectores têm armazenamento separado. O terminal guarda até 80 resultados operacionais locais com horário e status. Use **Histórico de ferramentas → Limpar histórico** para removê-los.

A memória fica no armazenamento do navegador, sem criptografia adicional ou sincronização. Credenciais dos formulários não entram no armazenamento. Evite digitar ou ditar segredos na conversa e nas memórias. Desconectar um conector revoga a ferramenta na sessão atual. O cancelamento local de uma chamada já enviada não desfaz o que o servidor recebeu. Confirme o estado no serviço antes de tentar de novo.

## Desenvolvimento

Sem compilação e sem dependências de produção. O GitHub Pages continua entregando a raiz do repositório. Atualize a versão do cache em `sw.js` ao lançar mudanças no shell. O novo Service Worker aguarda o fechamento dos clientes da versão anterior e remove caches antigos do JARVIS ao assumir.

```sh
node --test tests/*.test.mjs
node tests/browser.mjs
```

O teste de navegador exige Node moderno, Chromium e OpenSSL. Usa um endpoint HTTPS real local com CORS e uma sessão Gemini simulada exclusivamente no teste. A verificação em Safari/iPhone com credencial própria e a execução em um n8n de produção são manuais. [Auditoria e limites das integrações](docs/architecture.md)
