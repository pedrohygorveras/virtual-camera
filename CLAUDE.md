# Instruções permanentes do projeto

Leia o `README.md` antes de qualquer alteração: ele descreve arquitetura, estado atual e limitações.

## Documentação obrigatória

- Atualize `README.md` e `CLAUDE.md` **na mesma tarefa** de toda alteração relevante: funcionalidade, arquitetura, dependência, comando, estrutura de pastas, decisão, limitação ou resultado de teste.
- Atualize também `docs/PROGRESSO.md` com a evidência (comando executado e resultado).
- Documente só o que existe e foi conferido no código. Marque o resto como planejado ou não testado, e remova o que deixou de valer.
- Uma tarefa não está concluída enquanto a documentação estiver diferente do código.

## Escopo do produto

- Aceite somente JPG, JPEG e PNG. Não implemente vídeo nem áudio.
- Interface toda em português do Brasil. Nenhum botão sem função real.
- Não mostre resolução, FPS ou proporção que a câmera não entregue de fato.

## Padrões de código

- Código em inglês (nomes, arquivos, pastas). Comentários, descrições de teste e mensagens ao usuário em português.
- Comente o porquê, não o óbvio.
- TypeScript em modo estrito, sem `any`. C++20 com `/W4` sem avisos.
- Em C++, use `winrt::com_ptr` e RAII, propague `HRESULT` e nunca deixe exceção atravessar uma fronteira COM.
- `native/common/shared_frame.h` é um contrato entre dois processos: mudou o layout, aumente `kFrameVersion`.
- Nunca troque o CLSID da câmera: instalações existentes dependem dele.
- Cores só pelas variáveis de `ui/index.css`, sempre definidas nos temas claro e escuro. O usuário escolheu azul no estilo do MySQL Workbench e recusou o roxo. Animações de 150 a 250 ms.
- Novos ajustes de imagem entram como item da lista `tabs` em `ui/components/adjust-panel.tsx`.

## Animação facial

- Todo movimento passa por `ui/lib/face/animator.ts`. Modo novo é um item em `GESTURES` e em `BEHAVIORS`, nunca um mecanismo à parte. São quatro modos, escolhidos pelo usuário em 26/12/2026 no lugar dos dez anteriores, e `natural` é o padrão.
- Nada de ciclo fixo: gesto novo sorteia amplitude, duração e lado, e usa `ease` acima de 1 para movimento lento.
- Mudou pose, shader ou avatar de referência: rode `node scripts/mode-previews.mjs` e confira as miniaturas nos dois temas.
- Piscadas espaçadas: o usuário pediu para evitar piscar demais. O padrão é 9 s e só os controles próprios (`blinkInterval`, `blinkSpeed`) mudam isso, nunca a frequência ou a velocidade dos gestos.
- Sem fala, sem boca aberta e sem deslocar a imagem inteira. Respeite os limites de `CHANNELS`.
- A animação é só para avatares e personagens: mantenha a confirmação por imagem.
- Falha de WebGL ou de detecção nunca pode interromper a transmissão: volte para a imagem parada.
- Ao atualizar o `@mediapipe/tasks-vision`, confira a remoção das métricas em `vite.config.ts` e a licença. Mudou o modelo ou a regra de detecção, aumente `FACE_VERSION`.
- Depois de mexer no shader, rode `node tests/animation.mjs`: o rosto neutro precisa sair igual à imagem parada.

## Imagem padrão

- Fica em `default-image` e não pode ser excluída, por decisão do usuário. A troca é só substituir o arquivo: não fixe nome nem formato no código.
- O id leva parte do hash (`default-…`), para a troca renovar miniatura, cache e rosto detectado.
- Falha ao carregar essa imagem nunca pode impedir a abertura do aplicativo.

## Segurança

- Sem driver de kernel, AVStream ou WDK. Não altere Secure Boot, Integridade da Memória nem outra proteção do Windows.
- Só mecanismos oficiais do Windows. Não dependa de outra câmera virtual.
- Nenhuma imagem, dado pessoal ou telemetria sai do computador.
- Peça autorização antes de instalar componentes no sistema, gravar em `HKLM` ou elevar privilégios. Dependência local do npm não conta como componente do sistema.
- No Electron: `contextIsolation` e `sandbox` ligados, `nodeIntegration` desligado, CSP restrita (só `wasm-unsafe-eval` além do próprio código) e validação de todo argumento de IPC.
- Nunca modifique nem exclua os arquivos originais do usuário.
- O arquivo de quadros deve ser legível só pelo usuário e pelo serviço de câmera.

## Testes

- Compile e teste cada etapa antes de avançar.
- Teste a DLL primeiro sem registro, carregando-a direto, e só depois pelo Frame Server.
- Valide reconhecimento **e** imagem recebida: conferir que a câmera aparece na lista não basta.
- Mudança em código compartilhado exige repetir os testes dos dois lados.
- Não use a biblioteca real do usuário em testes: aponte para uma pasta temporária.
- `node tests/installer.mjs` eleva privilégios: peça autorização a cada execução.
- Não rode dois testes que usam a câmera ao mesmo tempo: ela é exclusiva.
- Teste de tema no Playwright precisa de `colorScheme: null`; o padrão dele força o tema claro.
- Relate falhas e o que não foi testado. Não declare funcionamento sem evidência.

## Manutenção

- Depois de mudar o aplicativo e testar, gere o instalador e instale a versão nova (`CameraVirtual-Setup.exe /S`, elevado). O usuário autorizou em 25/12/2026; ele só confirma o aviso do Windows. Se o aplicativo estiver aberto, avise antes, porque a instalação o fecha.
- Desempenho é requisito: a máquina de referência tem 8 GB de RAM. Não reprocesse imagem que não mudou.
- Atualizações devem preservar a biblioteca do usuário.
- Prefira resolver com o que já existe antes de adicionar dependência, e registre o motivo no README.
- `build/` fica fora do Git. O instalador em `dist/installer` é versionado, por decisão do usuário: quem clona só instala, sem Releases nem tags. Cada versão soma cerca de 88 MB ao histórico, e o GitHub recusa arquivo acima de 100 MB: confira o tamanho antes.
- Git: não execute commit, push ou criação de branch sem pedido explícito.
