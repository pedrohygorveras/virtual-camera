# Câmera Virtual

> **Estado em 26/12/2026: versão 1.3.0 funcional, com animação facial de avatares, com instalador testado.**

## Resumo

| Item | Valor |
|---|---|
| Objetivo | Transmitir imagens JPG/PNG como uma webcam do Windows 11, paradas ou com animação facial |
| Plataforma | Windows 11 x64 (build 22000 ou superior) |
| Câmera | `MFCreateVirtualCamera` (Media Foundation), em modo de usuário, sem driver |
| Aplicativo | Electron + React + TypeScript + Tailwind |
| Rede | Nenhuma: imagens e dados ficam só no computador |
| Entrega final | `dist/installer/CameraVirtual-Setup.exe` |

## Objetivo

Um aplicativo desktop em português do Brasil que apresenta uma imagem como webcam para navegadores e programas do Windows que usam câmera. Não depende de outra câmera virtual, extensões ou hardware. Aceita **somente imagens JPG, JPEG e PNG**; vídeo e áudio estão fora do escopo.

## Funcionalidades

- **Câmera:** iniciar e parar, trocar a imagem sem interromper, quadro neutro quando não há imagem, aviso de falha com recuperação. A câmera some quando o aplicativo fecha.
- **Importação:** janela de arquivos ou arrastar e soltar, várias imagens de uma vez. Arquivo inválido é recusado com o motivo.
- **Biblioteca local:** cópia própria, miniatura, busca sem acento, renomear, favoritas, ordenação por data ou nome, aviso de repetida, exclusão com confirmação e última seleção restaurada.
- **Avatar padrão:** vem com o aplicativo, já selecionado na primeira abertura, e não pode ser excluído. Pode ser renomeado, favoritado e ajustado.
- **Ajustes por imagem, não destrutivos:** painel em abas (Enquadrar, Girar, Cor) com zoom, posição, preencher, ajustar, recortar, ângulo, espelhos, brilho, contraste, saturação e cor de fundo.
- **Animação facial de avatares:** quatro modos de comportamento, escolhidos por miniatura, com intensidade, frequência, velocidade, intervalo e velocidade da piscada, prévia em tempo real e troca no ar. Veja [Animação facial](#animação-facial).
- **Saída:** 480p, 720p e 1080p; 15, 24, 30 e 60 FPS; 16:9, 4:3 e 1:1.
- **Tema:** claro ou escuro, em Configurações. O escuro é o padrão, e a escolha fica salva.
- **Instalador:** atalhos, atualização por cima e desinstalação que pergunta se deve manter a biblioteca.

## Uso

1. Clone o repositório (cerca de 92 MB) e execute o instalador:

```powershell
git clone https://github.com/pedrohygorveras/virtual-camera.git
cd virtual-camera
.\dist\installer\CameraVirtual-Setup.exe
```

2. Abra a Câmera Virtual, importe uma imagem, ajuste e clique em **Iniciar câmera**.
3. Para animar um avatar, abra a aba **Animar**, confirme que a imagem é um avatar ou personagem, ligue **Animar rosto** e escolha um dos quatro modos (**Escuta natural** já vem escolhida). A tecla **A** liga e desliga, e **Restaurar animação** volta os controles ao padrão sem mudar o modo.
4. No programa que vai usar a câmera, escolha **Câmera Virtual (Câmera Virtual do Windows)**.

O instalador não tem assinatura digital, então o Windows pode mostrar um aviso do SmartScreen. Para continuar, clique em **Mais informações** e em **Executar assim mesmo**.

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Câmera | C++20, Media Foundation, C++/WinRT (só `com_ptr` e `implements`), CMake + Ninja |
| Desktop | Electron 39 |
| Interface | React 19, TypeScript 5.9, Tailwind CSS 4, Lucide, Geist |
| Imagens | sharp (validação e miniaturas), canvas do Chromium (render) |
| Animação | MediaPipe Face Landmarker 1.5.0 em WebAssembly (detecção), WebGL2 e movimento procedural próprios |
| Testes | Vitest, Playwright, ferramentas nativas próprias |
| Instalador | Electron Builder (NSIS) |

As versões exatas estão em `package.json` e `package-lock.json`. Electron 39 e Vitest 4 foram escolhidos por aceitarem o Node 20.19 da máquina; as versões mais novas exigem Node 22.

## Arquitetura

```mermaid
flowchart LR
  UI[Interface React] -->|imagem, ajustes e modo| Worker[Worker<br/>renderiza e converte para NV12]
  UI -->|uma vez por imagem| Detect[Worker de detecção<br/>MediaPipe]
  Detect -->|pontos do rosto| Library
  Worker -->|IPC| Main[Electron main]
  Main --> Library[Biblioteca local]
  Main -->|stdin binário| Host[camera-host.exe]
  Host -->|arquivo mapeado| DLL[CameraVirtualSource.dll]
  Host -->|MFCreateVirtualCamera| FS[Windows Frame Server]
  FS -->|carrega via COM| DLL
  FS --> Apps[Navegadores e programas que usam câmera]
```

### Funcionamento da câmera virtual

1. O `camera-host.exe` cria um arquivo temporário mapeado em memória, com um cabeçalho e dois espaços de quadro NV12.
2. Ele chama `MFCreateVirtualCamera` com o CLSID `{6F1C2B7E-9D44-4C0A-8E53-2A7B61D0C9F4}` e passa caminho, largura, altura e FPS como atributos.
3. O serviço Frame Server (conta LocalService) carrega a `CameraVirtualSource.dll`, que abre o arquivo só para leitura.
4. A DLL entrega quadros contínuos na taxa configurada. O buffer só é refeito quando `sequence` muda no cabeçalho.
5. O escritor preenche o espaço livre e depois avança `sequence`. O leitor confere `sequence` após copiar, para não entregar imagem pela metade.

O processo principal fala com o `camera-host.exe` por mensagens binárias (`uint32` tipo, `uint32` tamanho, dados): 1 inicia, 2 envia quadro, 3 para. As respostas são uma linha JSON cada. Fechar a entrada encerra o host e remove a câmera.

O contrato entre os dois lados está em `native/common/shared_frame.h`.

### Animação facial

```mermaid
flowchart LR
  Face[Pontos do rosto<br/>guardados em disco] --> Rig[rig.ts<br/>relevo, expressões e pálpebras]
  Mode[Modo e controles] --> Animator[animator.ts<br/>gestos, molas, respiração, piscadas]
  Rig --> Shader[face-renderer.ts<br/>WebGL2]
  Animator -->|pose a 30 FPS| Shader
  Shader --> Preview[Prévia]
  Shader -->|NV12 pronto| Camera[Câmera]
```

1. **Detecção.** Ao selecionar uma imagem, `detect-worker.ts` procura rostos na imagem inteira e em quatro partes sobrepostas. O worker é encerrado em seguida, o que devolve a memória do modelo. O resultado fica em `library/faces/<id>.json` e não é refeito, a não ser que `FACE_VERSION` mude.
2. **Quando fica desabilitada.** Sem rosto, com mais de um rosto, com o rosto muito virado, com falha na análise ou sem a confirmação de avatar. Nesses casos a imagem parada funciona normalmente.
3. **Preparação.** `rig.ts` calcula, uma vez por imagem, o relevo do rosto, os campos de deslocamento das expressões e as curvas das pálpebras.
4. **Comportamento.** Os quatro modos usam o mesmo mecanismo: cada um só escolhe alvos, e molas amortecidas levam o rosto até eles. Por isso trocar de modo ou desligar nunca dá salto. Os gestos são sorteados por peso, sem repetir o anterior, com amplitude, duração e ritmo variáveis. Depois de cada um, a cabeça repousa em um ponto um pouco diferente. Respiração, oscilação da cabeça e da expressão e pequenos saltos dos olhos nunca param. O modo e os controles ficam em `settings.json` e valem para todas as imagens; enquadramento, giro e cor ficam salvos por imagem. Na tela, intensidade, frequência e velocidades vão de 0 a 100, com o padrão em 50; `toScale` e `fromScale` convertem para a faixa real. Cada movimento tem limite anatômico fixo, que a intensidade não ultrapassa.
5. **Desenho.** Para cada pixel, o shader desfaz o movimento até achar o ponto da imagem original. A pálpebra cobre o olho, a íris desliza e o fundo distante fica parado. A conversão para NV12 é feita na GPU.
6. **Falhas.** Qualquer erro de vídeo volta para a imagem parada, sem WebGL, e a transmissão continua.

| Modo | Movimento |
|---|---|
| Escuta natural (padrão) | Rosto relaxado, olhar estável, movimentos lentos de cabeça, ajustes de postura e um aceno ocasional |
| Atenção interessada | Cabeça inclinada, sobrancelhas erguidas de leve e olhar firme na tela |
| Reflexão | Os olhos se desviam por dois ou três pontos, a cabeça acompanha devagar e a testa franze de leve |
| Reação positiva | Sorriso discreto de lábios fechados e acenos de concordância que perdem força |

Esses quatro substituíram os dez da versão 1.1. Quem tinha salvo um modo que não existe mais passa para Escuta natural, com os controles mantidos.

As piscadas têm controles próprios: **Piscar a cada** (3 a 30 segundos, padrão 9, com variação de 30% para não parecer um relógio) e **Velocidade da piscada**. Frequência e velocidade dos gestos não mexem nelas.

**Privacidade.** O MediaPipe envia métricas de uso ao Google por padrão. `vite.config.ts` retira esse envio na compilação, e a compilação falha se o trecho mudar em uma versão nova. A CSP e o bloqueio de rede do Electron são a segunda e a terceira barreira.

**Uso pretendido.** A animação é para avatares e personagens. A confirmação por imagem existe porque o aplicativo não consegue distinguir sozinho um avatar realista da foto de uma pessoa.

### Dados do usuário

Ficam em `%LOCALAPPDATA%\CameraVirtual`: `library` (cópias, miniaturas, rostos detectados e índice), `settings.json` e `session`. A variável `CAMERA_VIRTUAL_DATA` aponta para outra pasta e é usada pelos testes.

### Imagem padrão

Fica em `default-image`, na raiz do projeto. Para trocar, substitua o arquivo por outro JPG ou PNG, deixe só um na pasta, aumente a versão e gere o instalador com `npm run dist`. O nome do arquivo não importa. Na abertura seguinte, a nova imagem toma o lugar da anterior na biblioteca e mantém o nome e a marca de favorita; os ajustes e a confirmação de avatar recomeçam, porque valiam para a outra imagem. As miniaturas dos modos não mudam junto: elas vêm de `scripts/avatar-cutout.webp`.

### Interface

- As cores ficam em `ui/index.css`: o bloco `@theme` é o tema escuro, e `prefers-color-scheme: light` redefine as mesmas variáveis. A cor da barra e a do fundo se repetem em `desktop/main.ts`, porque a janela nativa é criada antes da página.
- O tema é aplicado por `nativeTheme.themeSource`, que muda também os controles nativos.
- As miniaturas dos modos ficam em `ui/public/modes`, com fundo transparente e sem cor atrás do avatar no cartão, a pedido do usuário. `node scripts/mode-previews.mjs` as gera a partir de `scripts/avatar-cutout.webp` (o `avatar.jpg` sem o quarto), com o mesmo render da câmera, no Edge. As poses são um pouco acentuadas, para serem lidas em tamanho pequeno.
- Para criar uma aba de ajustes, acrescente um item à lista `tabs` em `ui/components/adjust-panel.tsx`.

## Estrutura de pastas

| Pasta | Conteúdo |
|---|---|
| `native/common` | Contrato do quadro compartilhado e macros |
| `native/source` | DLL da fonte de mídia, carregada pelo Windows |
| `native/host` | `camera-host.exe`, que cria e controla a câmera |
| `native/tools` | Ferramentas de validação (não distribuídas) |
| `desktop` | Processo principal do Electron, preload e controle do host |
| `ui` | Interface React; `ui/lib` tem geometria, conversão NV12 e estado |
| `ui/lib/face` | Detecção, preparação, comportamento e desenho da animação facial |
| `ui/public/face` | Modelo `face_landmarker.task` (float16, versão 1, SHA-256 `64184e22…4e0bc9ff`) |
| `ui/public/modes` | Miniaturas dos modos de animação |
| `default-image` | Imagem padrão da biblioteca: substitua o arquivo para trocar |
| `storage` | Biblioteca, configurações e validação |
| `tests` | Testes automatizados e roteiros com a câmera real |
| `scripts` | Compilação, ícone, miniaturas dos modos, instalador e registro de desenvolvimento |
| `docs` | `PROGRESSO.md`, com as evidências |
| `build` | Saídas geradas, fora do Git |
| `dist/installer` | Instalador pronto, versionado no Git |

## Instalação e compilação para desenvolver

Requisitos: Windows 11 x64, Visual Studio Build Tools 2022 com C++ x64 e CMake, Windows SDK 10.0.22621 e Node 20.19 ou superior. CMake e Ninja vêm com o Build Tools. O usuário final não precisa de nada disso.

```powershell
# na pasta do repositório clonado
npm install
npm run build:native
npm start
```

| Comando | O que faz |
|---|---|
| `npm run build:native` | Compila a DLL, o host e as ferramentas |
| `npm run build:app` | Compila Electron e interface |
| `npm start` | Compila e abre o aplicativo |
| `npm run typecheck` | Confere os tipos |
| `npm run dist` | Gera o instalador |

A câmera só funciona com a DLL registrada: instale o aplicativo ou use `scripts/register-dev.ps1`, que pede administrador.

## Testes

| Comando | O que confere |
|---|---|
| `npm test` | Biblioteca, validação, geometria, conversão de cor e comportamento da animação |
| `build/native/source-test.exe build/native/CameraVirtualSource.dll` | DLL carregada direto, sem registro |
| `node tests/e2e.mjs [exe]` | Aplicativo completo, comparando a prévia com o que a câmera entrega |
| `node tests/animation.mjs [exe]` | Animação facial com a câmera real: detecção, quatro modos no ar, janela minimizada e queda do processo de vídeo |
| `node tests/browser-check.mjs chrome\|edge\|firefox\|todos [w h fps]` | Imagem recebida em navegador real |
| `node tests/soak.mjs 40 [exe] [--animar]` | Taxa de quadros, memória e CPU, com a imagem parada ou animada |
| `node tests/installer.mjs` | Instala, atualiza no ar, desinstala e reinstala. Pede administrador uma vez |

Os roteiros usam a câmera de verdade: não rode dois ao mesmo tempo. Resultados em `docs/PROGRESSO.md`.

## Decisões técnicas

| Decisão | Motivo |
|---|---|
| Processo `camera-host.exe` separado | Uma falha nativa não derruba a interface, e não há addon para recompilar a cada Electron |
| Arquivo mapeado em vez de seção `Global\` | Criar seção global exige privilégio que o usuário comum não tem |
| Duração `Session` e acesso `CurrentUser` | A câmera some se o aplicativo fechar ou travar, sem deixar resíduo |
| NV12 e YUY2 | NV12 é o formato usual de webcam; YUY2 atende programas mais antigos |
| Runtime C++ estático | Dispensa o Visual C++ Redistributable |
| 480p em 16:9 = 848x480 | 854 não é múltiplo de 16 e pode causar problema de alinhamento |
| `resedit` em `scripts/after-pack.cjs` | O pacote de assinatura do Electron Builder tem links simbólicos que exigem privilégio para extrair |
| DLL em `Common Files`, fora da pasta do aplicativo | A atualização não esbarra na DLL que o serviço do Windows mantém aberta |

| Movimento procedural em vez do LivePortrait | O LivePortrait tem 130 milhões de parâmetros e leva cerca de 15 ms por quadro em uma RTX 4090; a máquina de referência só tem Intel UHD. O detector dele (InsightFace) também proíbe uso comercial |
| MediaPipe só para detectar | Roda uma vez por imagem na CPU. Código e modelo são Apache 2.0, e os textos de licença vão em `resources/licenses/mediapipe` |
| Animação limitada a 30 FPS | Mais quadros não deixam o rosto mais natural. Com a câmera em 60, cada quadro se repete |
| Redução em segundo plano desligada só ao vivo | Sem isso, a janela coberta pela chamada travaria a animação |

## Limitações

- **Animação a partir de uma imagem só.** Não há imagem do que está escondido (dentro da boca, atrás da cabeça), então os movimentos são pequenos de propósito. O fundo logo ao lado da cabeça acompanha um pouco o movimento.
- **Rosto de frente.** Perfil é recusado. Óculos, mãos ou cabelo sobre os olhos podem deformar na piscada.
- **Consumo.** Animar usa cerca de 64% de um núcleo (4% do processador inteiro na máquina de referência). A imagem parada continua sem esse custo.
- **Janela minimizada.** O Windows 11 reduz a precisão dos temporizadores, e a animação pode cair de 30 para cerca de 26 quadros novos por segundo.

- **Um programa por vez.** Com a câmera aberta em um, outro recebe "dispositivo em uso".
- **Efeitos de fundo.** Programas que aplicam plano de fundo virtual podem cobrir a imagem, porque não encontram uma pessoa nela. É preciso desligar o efeito.
- **Reinício rápido.** Parar e iniciar em seguida, ou mudar resolução, FPS ou proporção no ar, pode levar cerca de 5 segundos por câmera recriada. A espera é do Windows.
- **Chrome.** Ele só abre a câmera com a aba visível.
- **480p em 16:9** sai como 848x480.
- **Firefox** informa 59 FPS quando a câmera está em 60.
- **Electron 39.** O `npm audit` aponta falhas nessa versão, corrigidas a partir da 41.10. A exposição é menor porque o aplicativo só carrega páginas próprias, com `sandbox` e CSP.
- **Instalador sem assinatura digital**, sujeito ao aviso do SmartScreen.
- **Desinstalação com DLL em uso.** O arquivo é renomeado e apagado na próxima reinicialização do Windows.
- **Desinstalação com outra conta de administrador.** A opção de excluir a biblioteca vale para a conta que autorizou, não para a que estava usando o aplicativo.

## Progresso atual

Todas as etapas da versão 1.3.0 foram implementadas e testadas. Daqui em diante, só funcionalidades novas. A versão em uso aparece ao lado do nome do aplicativo e vem do `package.json`. As evidências estão em `docs/PROGRESSO.md`.
