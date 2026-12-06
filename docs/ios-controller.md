# JARVIS Controller no iPhone

Na versão 1.2 você cadastra um único Atalho chamado **JARVIS Controller**. O Gemini chama uma função com a operação e os parâmetros. A PWA mostra o comando e aguarda um toque para entregá-lo ao Atalhos. Habilite somente os comandos que você montou e testou no aparelho.

## Comece pela bateria

1. Abra **Atalhos**, toque em **+** e renomeie para **JARVIS Controller**, com essa grafia.
2. Adicione **Obter Dicionário da Entrada**. Use a variável mágica **Entrada do Atalho** como entrada. Crie ações **Obter Valor do Dicionário** para as chaves `versao` e `comando`. Dê nomes diferentes às variáveis ou selecione explicitamente a saída correspondente.
3. Se `versao` for diferente de `1`, use **Parar Este Atalho**. Depois adicione um bloco **Se** para `comando` igual a `battery`.
4. Dentro do bloco da bateria, use **Obter Nível da Bateria**, **Arredondar Número** para inteiro e **Parar e Gerar Saída** com esse número. A saída deve ser apenas um inteiro de 0 a 100, sem o símbolo de porcentagem. Sem o callback, a saída pode ficar visível no próprio Atalhos.
5. Depois de todos os blocos, adicione **Parar Este Atalho** para descartar comandos desconhecidos. No JARVIS, abra **Conectores → JARVIS Controller**, habilite o controlador e **Bateria**, toque em **Testar retorno da bateria** e em **Abrir JARVIS Controller**. Esse teste funciona antes de iniciar Gemini Live.
6. Quando o Atalhos voltar ao Safari, confira o resultado em **Conectores**. A aba que recebe a volta precisa compartilhar o armazenamento da que iniciou a consulta. Se o retorno da PWA instalada abrir um Safari separado, faça o teste todo em uma aba comum do Safari.

Os nomes das ações podem variar com o idioma e a versão do iOS. Consulte a busca do editor por “bateria”, “dicionário” e “saída”. [Executar Atalhos por URL](https://support.apple.com/guide/shortcuts/apd624386f42/ios) · [Retorno x-callback-url](https://support.apple.com/guide/shortcuts/apdcd7f20a6f/ios)

## Acrescente comandos à medida que precisar

Crie um bloco **Se** para cada `comando` que quer usar, antes do último **Parar Este Atalho**. Obtenha `valor` ou `texto` do dicionário quando a ação precisar. Depois de executar a ação, pare o Atalho. Para ações sensíveis, valide os argumentos no Atalho e adicione **Mostrar Alerta** com botão de cancelamento antes da execução. Mostre o valor, destino ou destinatário no alerta. Outros apps podem abrir esse Atalho pelo esquema de URL, então preserve as validações e confirmações no próprio Atalhos.

| Comando | Entrada | Ação no Atalhos |
| --- | --- | --- |
| `safari`, `web_search`, `web_open` | Veja o guia | [Navegação no iPhone](device-monitoring.md#comandos-de-navegador). |
| `whatsapp` | Nenhuma | **Abrir App** com WhatsApp. |
| `spotify` | Nenhuma | **Abrir App** com Spotify. |
| `apple_music` | Nenhuma | **Abrir App** com Música. |
| `apple_maps` | `valor`: destino, até 160 caracteres | Confirme o destino. Use **Mostrar Itinerários** com o destino informado. |
| `google_maps` | `valor`: destino, até 160 caracteres | Confirme o destino. Use **Codificar URL** só no destino e **Abrir URLs** com `https://www.google.com/maps/dir/?api=1&destination=` seguido do destino codificado. |
| `calendar` | Nenhuma | **Abrir App** com Calendário. |
| `reminders` | Nenhuma | **Abrir App** com Lembretes. |
| `flashlight` | `valor`: `on` ou `off` | Use **Definir Lanterna** com ações fixas de ligar e desligar, conforme o valor. |
| `battery` | Nenhuma | Devolva o percentual inteiro como descrito acima. |
| `wifi` | `valor`: `on` ou `off` | Use **Definir Wi-Fi** com ações fixas de ligar e desligar. |
| `bluetooth` | `valor`: `on` ou `off` | Use **Definir Bluetooth** com ações fixas de ligar e desligar. Isso altera o rádio do iPhone. |
| `volume` | `valor`: inteiro de `0` a `100` em texto | Use **Definir Volume** de mídia. Se o campo dinâmico usar escala de 0 a 1, divida o valor por 100. Teste 20% antes de habilitar. |
| `brightness` | `valor`: inteiro de `0` a `100` em texto | Use **Definir Brilho**. Se o campo dinâmico usar escala de 0 a 1, divida por 100. |
| `focus` | `valor`: `on` ou `off` | Use **Definir Foco** para um modo escolhido no próprio Atalho, como Não Perturbe. |
| `health_steps` | Nenhuma | Use **Buscar Amostras de Saúde** para passos de hoje, filtre uma fonte autorizada para evitar duplicatas, some os valores e use **Falar Texto**. Se não houver amostras, informe isso localmente. |
| `health_heart` | Nenhuma | Use **Buscar Amostras de Saúde** para frequência cardíaca, ordene por data decrescente, limite a uma amostra e fale a leitura e sua data localmente. |
| `call` | `valor`: número com `+`, DDI e 8 a 15 dígitos no total | Valide o número e confirme antes de usar **Ligar**. |
| `message` | `valor`: mesmo formato de telefone, `texto`: até 400 caracteres | Mostre destinatário e conteúdo, confirme e use **Enviar Mensagem** com a interface de composição visível. |
| `camera` | Nenhuma | **Abrir App** com Câmera. |
| `notes` | `texto`: até 400 caracteres | Mostre o conteúdo para confirmação e use **Criar Nota**. |

Para `on` / `off`, valide ambos explicitamente antes de executar e pare para qualquer outro valor. Para percentuais, valide a expressão `^(100|[1-9]?[0-9])$` antes de converter. Para telefone, use a expressão `^\+[1-9][0-9]{7,14}$`. O Atalho deve abrir apenas apps fixos ou URLs montadas de um domínio fixo. Se o iOS não disponibilizar uma ação ou um app no aparelho, mantenha o comando desabilitado. [URLs do Google Maps](https://developers.google.com/maps/documentation/urls/get-started)

O **n8n** aparece na mesma central, mas usa HTTPS direto para preservar o retorno estruturado na sessão Gemini. Configure o endpoint autorizado em **Configurar n8n / API HTTPS**. Se já usar vários fluxos, pode ter um webhook despachante com um parâmetro de operação e uma lista explícita de fluxos permitidos no servidor. [Guia n8n do JARVIS](../README.md#n8n-e-apis-https)

Para o **Ultra 9 com OFITPRO**, use o filtro de fonte do Saúde somente se o OFITPRO estiver entre as fontes da métrica e tiver sincronizado amostras. O comando Bluetooth liga ou desliga o rádio. A PWA não varre dispositivos próximos nem lê o relógio diretamente.

## Contrato e retorno

O esquema usa `name=JARVIS Controller`, `input=text` e `text` com JSON codificado como parâmetro de URL. Exemplo de entrada do Atalho:

```json
{"versao":1,"comando":"flashlight","valor":"on"}
```

A PWA só envia chaves conhecidas. A bateria usa `shortcuts://x-callback-url/run-shortcut` com retorno para o mesmo endereço da PWA e uma solicitação descartável que dura cinco minutos. O navegador aceita somente um percentual válido ou os estados cancelado e erro. Um retorno indica o que o Atalho relatou, sem medição independente da PWA. O percentual fica na interface. Para enviá-lo ao Gemini, use **Usar esse resultado na conversa**, reabra a sessão se necessário e confirme o envio. As demais ações usam `shortcuts://run-shortcut` sem retorno. Dados de saúde ficam no Atalhos. O microfone continua sendo encerrado quando a PWA vai para segundo plano.

## Distribuir pelo iPhone

Depois de montar e testar o Atalho em um iPhone, abra **Compartilhar → Copiar Link do iCloud** no Atalhos. O destinatário abre o link e toca em **Obter Atalho**. Outra opção é **Compartilhar → Opções → Arquivo → Qualquer Pessoa**, que submete o arquivo à validação da Apple. Para um link público, revise ações, contatos e dados antes de exportar. Esta versão disponibiliza o contrato e o guia de montagem. Ela não inclui um link iCloud nem um arquivo assinado, pois a exportação precisa ser feita no Atalhos da Apple. [Compartilhar atalhos no iPhone](https://support.apple.com/guide/shortcuts/apdf01f8c054/ios)
