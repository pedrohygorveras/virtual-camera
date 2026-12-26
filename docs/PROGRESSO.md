# Progresso

| Etapa | Situação | Evidência |
|---|---|---|
| 1. Ambiente | Concluída | Windows 11 26300, 8 GB, MSVC 14.43, SDK 22621, Node 20.19; CMake e Ninja vêm do Build Tools |
| 2. Câmera mínima | Concluída | `source-test`: 27 verificações aprovadas sem registro (9 tamanhos em NV12 e YUY2, 4 taxas, imagem neutra, troca ao vivo, memória) |
| 3. Reconhecimento | Concluída | `camera-probe` e `tests/browser-check.mjs`: Windows, Chrome, Edge e Firefox |
| 4. Imagem estática | Concluída | Quatro quadrantes com cor e posição certas antes e depois da troca |
| 5. Biblioteca e ajustes | Concluída | `npm test`: 42 de 42, somando os testes da animação |
| 6. Interface | Concluída | Painel em abas, temas claro e escuro, paleta azul; capturas em `build/e2e` |
| 7. Integração | Concluída | `node tests/e2e.mjs` no aplicativo instalado: tudo certo |
| 8. Desempenho | Concluída | `node tests/soak.mjs 40` no aplicativo instalado: 1200 quadros a 30,01 FPS, memória privada de 316 para 297 MB em 7 processos |
| 9. Instalador | Concluída | `node tests/installer.mjs`: 11 de 11 (instala, atualiza com a câmera no ar, desinstala, reinstala) |
| 11. Animação facial (1.1.0) | Concluída | `node tests/animation.mjs`: 20 de 20; detalhes abaixo |
| 10. Documentação | Concluída | `README.md` e `CLAUDE.md` conferidos com o código |

## Animação facial em 25/12/2026

Máquina: i7-12650H, Intel UHD, 8 GB, com cerca de 700 MB livres durante os testes.

| Medida | Resultado |
|---|---|
| Detecção | 1,3 a 1,9 s, uma vez por imagem |
| Fluidez a 720p30 | 1198 de 1200 quadros novos em 40 s (`node tests/soak.mjs 40 --animar`) |
| Troca dos dez modos no ar | 252 a 297 de 300 quadros novos, sem interrupção |
| Janela minimizada | 106 a 116 de 120 quadros novos; 81 em uma execução com o computador ocupado |
| CPU ao vivo | 64% de um núcleo, cerca de 4% do processador inteiro |
| Memória privada | 444 MB no início e 383 MB no fim, em 7 processos |
| Rosto neutro contra imagem parada | Diferença média de 0,02 a 0,52 em 255 |
| Regressão | `node tests/e2e.mjs`: tudo certo |
| Versão ao lado do nome (1.1.2) | `node tests/e2e.mjs`: tudo certo, com verificação própria |
| Instalador | `node tests/installer.mjs`: 11 de 11 com a 1.1.0 |

Qualidade conferida em quadros ampliados com o avatar de referência e com ele menor e inclinado 14°. Outros avatares, óculos, desenho estilizado, 1080p e uso prolongado: testados manualmente pelo usuário, que informou o resultado como aprovado em 26/12/2026.

Também informados pelo usuário como aprovados em 26/12/2026: uso em outro computador e a pergunta de excluir os dados na desinstalação.

## Quatro modos e painel com miniaturas (1.2.0) em 26/12/2026

Os dez modos deram lugar a Escuta natural (padrão), Atenção interessada, Reflexão e Reação positiva. As medidas da tabela acima são da versão 1.1 e continuam como histórico.

| Verificação | Resultado |
|---|---|
| `npm test` | 39 de 39, com teste de que a trajetória da cabeça não se repete em ciclo |
| `npm run typecheck` | Sem erros |
| `node tests/e2e.mjs` | Tudo certo, no código de desenvolvimento |
| `node tests/animation.mjs` no desenvolvimento | 20 de 21: religar após queda do vídeo deu 45 de 60 quadros novos (mínimo do teste: 48) |
| `node tests/animation.mjs` no aplicativo instalado | Primeira execução 21 de 21; segunda 20 de 21, no mesmo item, com 47 de 60 |
| Troca dos modos no ar, instalado | 298 e 299 de 300 quadros novos |
| Painel | Conferido por captura nos temas claro e escuro, em 1320x900 e na janela de 900x700 |
| Instalação por cima da 1.1.2 | Concluída, versão 1.2.0 registrada |

**Fluidez depois de derrubar o processo de vídeo.** Medida em cinco janelas de 60 quadros, três vezes por versão, alternando: 45 a 59 na versão anterior e 44 a 59 na nova. A oscilação já existia; a causa não foi investigada, e o teste continua podendo falhar nesse item.

A naturalidade do movimento foi conferida em quadros parados da prévia, não em vídeo. `tests/soak.mjs` e `tests/installer.mjs` não foram repetidos nesta versão.

**1.2.1, miniaturas sem fundo.** Saiu a cor atrás do avatar nos cartões. Conferido por captura nos dois temas; `npm test`: 39 de 39; tipos sem erros. Os roteiros com a câmera não foram repetidos, porque só o estilo dos cartões mudou. Instalada por cima da 1.2.0, com a versão 1.2.1 registrada.

## Imagem padrão protegida (1.3.0) em 26/12/2026

| Verificação | Resultado |
|---|---|
| `npm test` | 41 de 41, com entrada automática, recusa de exclusão e troca do arquivo |
| `node tests/e2e.mjs`, desenvolvimento e instalado | Tudo certo nos dois |
| `node tests/animation.mjs` no desenvolvimento | 20 de 21: 127 de 150 quadros novos (mínimo 128), com outra cópia do aplicativo aberta |
| `node tests/animation.mjs` no instalado | 21 de 21: 149 de 150 |
| Instalação por cima da 1.2.1 | Concluída, versão 1.3.0 registrada, instalador com 89,6 MB |

A troca da imagem padrão foi testada em `npm test`, não com um segundo instalador.

## CPU

O `soak` marca cerca de 7% de um núcleo logo após iniciar. Medindo por janelas de 6 segundos, sem câmera ativa, o uso variou entre 2% e 9% nas primeiras e caiu para 0,1% na última. Com a câmera ativa por mais tempo, não foi medido.

## Compatibilidade em 25/12/2026

| Programa | Reconhece | Imagem recebida | Troca ao vivo | Observação |
|---|---|---|---|---|
| Frame Server (`camera-probe`) | Sim | Sim, valores exatos | Sim | 720p30 e 1080p60 |
| Chrome 159 | Sim | Sim | Sim | 720p30 e 1080p60 (59,9 medidos) |
| Edge | Sim | Sim | Sim | 720p30 |
| Firefox 162 | Sim | Sim | Sim | 1080x1080 a 30 e 60; informa 59 quando a câmera está em 60 |
| App Câmera do Windows | Sim | Sim | Não informado | Teste manual do usuário, informado em 26/12/2026 |

## Problemas encontrados

- **Métricas do MediaPipe.** A biblioteca envia dados de uso ao Google. O envio foi retirado na compilação, que falha se o trecho mudar.
- **Animação lenta com a janela minimizada.** O Windows 11 só acorda o processo a cada 15,6 ms. O relógio da animação passou a aceitar o passo mais próximo, e até dois quadros seguem a caminho da câmera.
- **Captura de tela do teste.** No aplicativo instalado, uma de três execuções de `tests/animation.mjs` parou porque a captura de tela do Playwright passou de 15 s; as verificações da câmera até ali estavam aprovadas e as duas execuções seguintes passaram inteiras. Causa não confirmada.
- **Desligar a animação com o computador ocupado.** Uma execução ainda não tinha voltado à imagem parada depois de 1,2 s. Oito ciclos seguidos de ligar e desligar passaram, e o teste passou a medir o tempo de volta em vez de usar prazo fixo.
- **Restaurar ajustes apagado na aba Animar.** O botão só cobria enquadramento, giro e cor. Agora, nessa aba, ele restaura os controles da animação.
- **Teste que começava antes da tela.** Os roteiros apertavam Ctrl+I antes de a interface montar. Agora esperam o botão existir.

- **Pastas que sobravam ao desinstalar.** Corrigido: a pasta do aplicativo sai na hora. A pasta da DLL só sai na reinicialização se o Windows ainda usar o arquivo; essa limpeza após reiniciar não foi testada.
- **Recriar a câmera em seguida.** Mudar o formato levou de 0,3 a 10,8 segundos no teste com três mudanças seguidas. A espera é do Windows.
- **Uso exclusivo.** Com a câmera aberta em um navegador, outro recebe "Device in use".
- **Plano de fundo virtual.** Com efeito ativo, o programa que recebe a câmera pode não achar uma pessoa na imagem e mostrar só o plano de fundo. É preciso desligar o efeito.
- **Janela do Chrome coberta.** O Chrome só abre a câmera quando a aba fica visível.
