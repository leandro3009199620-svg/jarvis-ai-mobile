# JARVIS para tablet Android

Primeira versão nativa experimental para Android 8.0 ou superior. A interface usa componentes Android e o Gemini Live se conecta diretamente pelo aplicativo.

- Em telas largas, o núcleo e a conversa ficam lado a lado. O layout se adapta ao espaço disponível quando o tablet gira.
- **Iniciar conversa** usa uma chave pessoal do Google AI Studio, Gemini Live e a voz Charon. A chave digitada fica em memória da atividade. A sessão pode funcionar por texto se o microfone for recusado.
- **Abrir câmera** mostra a prévia no próprio aplicativo após a permissão. A imagem fica local. Este protótipo ainda não captura fotos, envia imagens ao Gemini ou executa conectores por voz.
- A câmera e a sessão de voz são desligadas quando o app sai de primeiro plano. Ativação em segundo plano, automações e pareamento com o servidor ainda não fazem parte desta versão.

## Gerar o APK de teste

Requer JDK 17 ou superior, Gradle 8.10.2 e Android SDK 35 com Build Tools 35.0.0.

```sh
cd android
gradle :app:assembleDebug :app:lintDebug
```

O APK de teste sai em `app/build/outputs/apk/debug/app-debug.apk`. O GitHub Actions também disponibiliza o arquivo no artefato **jarvis-tablet-debug** após um build bem-sucedido. Baixe e extraia o artefato, abra o APK no Android e autorize temporariamente a instalação para o app que abriu o arquivo. O APK de depuração serve à validação em tablet e não é uma versão de loja.

No primeiro teste, confira microfone e resposta Charon em português, conversa por texto, permissão de câmera, orientação vertical e horizontal e encerramento ao sair do app.
