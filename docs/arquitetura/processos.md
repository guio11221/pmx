# Processos

[Documentação](../README.md) › Por dentro › Processos

## Ciclo de vida

```mermaid
stateDiagram-v2
  direction LR
  [*] --> parado
  parado --> rodando: start
  rodando --> concluído: código 0
  rodando --> reiniciando: caiu
  reiniciando --> rodando: após a espera
  rodando --> erro: desistiu
```

- Passar do limite de memória também leva a "reiniciando".
- `stop` leva a "parado" a partir de "rodando" e "reiniciando".
- `start` leva a "rodando" a partir de "concluído" e "erro".

Cada app tem uma fila de operações, então um `stop` e um reinício automático nunca acontecem ao mesmo tempo.

## A árvore de processos

`npm run dev` não é um processo só:

```mermaid
flowchart LR
  a["cmd"] --> b["node<br/>npm"] --> c["cmd"] --> d["node<br/>servidor"]
```

Encerrar apenas o primeiro deixaria o servidor órfão, segurando a porta. Por isso o PMX lê os processos do computador a cada 5 segundos e mantém a lista de descendentes de cada app. Um filho continua conhecido mesmo que o pai morra.

No Linux, um processo que perde o pai é adotado pelo init, e o parentesco se perde. Por isso cada app roda em uma sessão própria: um órfão da mesma sessão continua sendo do app.

Para parar, ele encerra todos e lê de novo, até não sobrar nenhum. No Linux, primeiro pede com SIGTERM. Quem não terminar em cerca de 5 segundos é encerrado à força.

### PIDs reaproveitados

O sistema entrega o PID de um processo morto a outro novo. Para não encerrar o programa errado, o PMX identifica cada processo pelo PID **e** pela hora de criação, e só aceita como filho quem nasceu enquanto o pai estava vivo.

## Se o daemon cair

```mermaid
sequenceDiagram
  participant D as Daemon
  participant A as Apps
  participant F as state.json
  D->>F: grava os processos de cada app
  Note over D: cai
  A->>A: continuam rodando e gravando logs
  Note over D: o próximo comando abre outro daemon
  D->>F: lê os processos gravados
  D->>A: confere quais ainda existem e os retoma
```

Um app que morreu enquanto não havia daemon aparece como parado, com o motivo.

## Limitações

- **Encerramento à força, no Windows:** ele não tem um equivalente ao SIGTERM para apps sem janela, então o app não é avisado antes de parar.
- **Processos muito breves:** se um processo nasce, cria um filho e morre entre duas leituras, esse filho pode não ser reconhecido.
