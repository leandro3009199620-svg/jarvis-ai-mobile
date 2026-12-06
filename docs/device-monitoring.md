# Navegação e alertas no iPhone

## Comandos de navegador

Em **Conectores → JARVIS Controller**, habilite os comandos desejados e inicie uma nova conversa.

| Comando | Configuração | Pedido de exemplo |
| --- | --- | --- |
| `safari` | No Atalho **JARVIS Controller**, acrescente um bloco para `safari`, use **Abrir App → Safari** e pare o Atalho. | “JARVIS, abra o Safari.” |
| `web_search` | Habilite **Pesquisa na web**. O JARVIS monta a busca no Google depois que você revisa os termos e toca no link. | “JARVIS, pesquise previsão do tempo em São Paulo.” |
| `web_open` | Habilite **Abrir página HTTPS**. Revise o endereço antes de confirmar. | “JARVIS, abra https://www.apple.com/br/.” |

Os links web abrem pelo navegador que o iOS usa para a PWA. A busca é executada pelo navegador e seus resultados não voltam automaticamente à conversa. O comando **Safari** abre o app via Atalhos. Se a PWA for para segundo plano, a sessão Live é encerrada. [Entrada de Atalhos por URL](https://support.apple.com/en-gb/guide/shortcuts/apd624386f42/ios)

## Bateria e Ultra 9

Os gatilhos são configurados no app **Atalhos**, na aba **Automação**. A PWA oferece instruções e acesso ao app. O iPhone dispara as notificações localmente.

1. **Bateria** — crie uma automação **Nível da Bateria → Ficar Abaixo de 20%**. Selecione **Executar Imediatamente** quando disponível. Escolha uma automação vazia e acrescente **Mostrar Notificação** com a mensagem “JARVIS: bateria do iPhone abaixo de 20%”. Para testar sem esperar descarregar, use temporariamente um limite próximo à carga atual e verifique ao cruzá-lo.
2. **Ultra 9** — crie uma automação **Bluetooth**. Em **Dispositivo**, selecione apenas a entrada que corresponde ao relógio. Selecione **Executar Imediatamente** quando disponível e acrescente **Mostrar Notificação** com “JARVIS: Ultra 9 conectado”. Teste desconectando e reconectando o dispositivo depois de salvar. A automação observa o evento de **conexão** do dispositivo escolhido, sem medir proximidade ou checar se o relógio ainda está conectado. Se o OFITPRO usa uma conexão que não aparece no seletor de Atalhos, mantenha apenas o alerta de bateria.

Teste com o iPhone bloqueado. Se o editor disponibilizar **Permitir Execução Quando Bloqueado**, ative para essa automação. É possível editar, desativar ou excluir cada alerta no app Atalhos. Nenhum evento é copiado para a memória do JARVIS ou enviado ao Gemini. [Gatilhos de Bluetooth e bateria](https://support.apple.com/en-gb/guide/shortcuts/apde31e9638b/ios) · [Executar automações sem confirmação](https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/ios)

Para verificações periódicas de serviços online, o n8n pode executar um fluxo programado por conta própria e enviar um aviso pelo canal que você configurar. O conector HTTPS do JARVIS pode consultar o status desse serviço quando solicitado. [Configuração de n8n no JARVIS](../README.md#n8n-e-apis-https)
