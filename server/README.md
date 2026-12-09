# Servidor privado de tokens Gemini Live

O Worker mantém a chave Gemini fora do GitHub Pages e do iPhone. Depois de validar um código privado, ele pede ao Google um token de um uso que deve iniciar a sessão em até 90 segundos. O iPhone envia áudio diretamente ao Gemini Live. O Worker não recebe áudio ou transcrições.

## Publicar no Cloudflare

1. Em **Workers & Pages**, crie um Worker conectado a este repositório. Selecione a branch publicada, defina **Root directory** como `server` e use o comando de deploy `npx wrangler deploy`.
2. Em **Settings → Variables and Secrets**, adicione como **Secret** `GEMINI_API_KEY`, com sua chave do Google AI Studio. Adicione `ACCESS_CODE`, com um código privado aleatório de 32 a 128 caracteres ASCII, usando letras, números, hífen ou sublinhado. Use um gerenciador de senhas para gerá-lo. O arquivo Wrangler configura `APP_ORIGIN` e o limite de emissão.
3. Depois do deploy, copie o endereço HTTPS do Worker e acrescente `/live-token`. A origem padrão autorizada já é a do JARVIS no GitHub Pages. Para testar em outra instalação, altere `APP_ORIGIN` para a origem exata da instalação de teste e publique o Worker novamente.

## Parear no iPhone

Em **Ajustes → Conexão da IA**, selecione **Servidor do JARVIS**, preencha o endereço HTTPS e o código privado e toque em **Diagnosticar conexão Gemini**. Com o diagnóstico confirmado, use **Salvar acesso neste iPhone** se quiser reutilizar o pareamento. Se também tiver uma chave Gemini pessoal salva, selecione o modo **Servidor do JARVIS** ao voltar ao aplicativo. Os dois modos usam registros separados.

O código dá direito à emissão de tokens e deve permanecer privado. Para revogar o pareamento, altere `ACCESS_CODE` no Worker e apague o acesso salvo no iPhone. O limite de emissão do Worker reduz chamadas repetidas. A cota e as cobranças continuam vinculadas ao projeto Google da chave do servidor.

No modo servidor, os conectores locais e a busca integrada do Gemini Live continuam disponíveis. As ferramentas que usam chamadas REST de pesquisa e leitura continuam exigindo o modo **Chave API pessoal**.

[Tokens efêmeros do Gemini](https://ai.google.dev/gemini-api/docs/ephemeral-tokens) · [Rate Limiting no Cloudflare Workers](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
