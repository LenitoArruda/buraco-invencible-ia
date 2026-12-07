# Buraco · Invencible AI

Buraco (regras customizadas) rodando no navegador, com uma IA que **aprende jogando contra si mesma**.
À esquerda, o jogo no canvas; à direita, o painel de treinamento (iniciar/parar, velocidade, estatísticas,
grafo da rede neural em tempo real, gráficos de evolução, jogar manual e "melhor IA joga").

> **Sobre o "LLM":** o modelo aqui é uma **rede neural pequena (MLP) evoluída por neuroevolução**, não um modelo de
> linguagem. O RNG semeado (`mulberry32`) vem de `coders-modulo-5-mini-claude/src/random.ts`; a ideia de camadas
> densas + `tanh` + Adam do projeto de referência foi trocada por evolução porque não há gradiente para "ganhar o jogo".
> Os resultados são **medidos** (painel mostra % de vitórias contra adversários fixos); não há garantia de invencibilidade.

## Como rodar

Abra `index.html` direto no navegador (scripts clássicos, sem build) **ou**:

```bash
npm start            # node serve.mjs → http://localhost:5174
npm test             # testes do motor (validador de sequências + milhares de jogadas simuladas)
npm run train:headless   # treina sem interface e imprime a evolução (~1,2 s por geração)
```

## Como funciona o treino

1. **População**: 33 jogadores = centro θ + σ·ε (pares espelhados +ε/−ε) + o próprio centro.
2. **Avaliação**: todos jogam as *mesmas mãos* (cada mão nos dois assentos) contra a heurística congelada e o melhor
   modelo anterior (self-play) — comparação pareada, menos ruído.
3. **Seleção**: os 25% melhores são recombinados (média ponderada por ranking) e viram o novo centro.
4. **Benchmark**: o novo centro joga 40 partidas contra a heurística e 16 contra o aleatório (sementes fixas) — é isso
   que aparece no gráfico e define o "melhor modelo". σ decai devagar; sem progresso por 12 gerações volta ao melhor.
5. Repete **infinitamente** até clicar em *Parar*. O estado é salvo no `localStorage` (sobrevive a recarregar a página).

**A política**: a rede dá uma nota a cada jogada legal (comprar, pegar lixo, completar jogo, baixar jogo, descartar) e
joga a de maior nota. Entrada = 40 features do estado + 23 da jogada; camadas 16 → 8 → 1, mais uma ligação linear direta
(*skip*) inicializada com uma heurística de Buraco, que a evolução ajusta (1.232 pesos).

Resultado típico medido (headless, 60 gerações, 300 partidas inéditas): **~55–58 % de vitórias contra a heurística**
e ~95 % contra o jogador aleatório. É uma melhora real, porém modesta e ruidosa; treinar por mais tempo ajuda.

## Regras implementadas (o que não estava no enunciado)

- 104 cartas (2 baralhos), **sem coringas de baralho**; o **2 é curinga** (e é natural na posição 2 da sequência do próprio naipe).
- Mão de 11; 2 mortos de 11; lixo começa com 1 carta. Só **sequências do mesmo naipe** (sem trincas), A pode ser baixo (A-2-3) ou alto (Q-K-A); no máximo 1 curinga por jogo; jogos de 3 a 14 cartas.
- Pegar o lixo leva todas as cartas e **exige usar a carta do topo** em um jogo na mesma vez (a jogada só é permitida se for possível).
- Esvaziou a mão sem ter pego o morto → pega o morto e continua. **Bater** = mão vazia + morto pego + **canastra limpa**.
  O motor impede jogadas que deixariam o time sem poder descartar/bater.
- A rodada termina ao bater ou quando o **monte acaba** (o morto não vira monte).
- Pontuação: A=15, 2=20, 3–7=5, 8–K=10; canastra limpa +200, suja +100; bater +100; −100 se o time nunca pegou o morto; cartas na mão descontam.
- Motor com **times**: 2 jogadores (1×1, usado na UI) ou 4 (duplas, assentos 0/2 × 1/3 — coberto pelos testes, ainda sem UI).
- Jogo manual: soma de rodadas até a meta (1500/3000/5000); botão de dica usa o melhor modelo.

## Estrutura

```
index.html · styles.css · serve.mjs
src/rng.js        RNG semeado (do projeto de referência)
src/engine.js     regras: validação de sequências, jogadas legais, pontuação
src/ai.js         features, rede (wide & deep), heurística, bots
src/evolution.js  estratégia evolutiva + benchmark + persistência
src/table.js      desenho da mesa no canvas e cliques
src/netviz.js     grafo da rede, gráficos, tira da população
src/app.js        controle: treino incremental, modos de jogo, painel
test/             testes do motor e treino headless
```
