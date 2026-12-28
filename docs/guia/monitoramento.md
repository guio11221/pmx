# Monitoramento

[Documentação](../README.md) › Guias › Monitoramento

## Todos os apps de uma vez

```powershell
pmx list
```

![Lista de apps com status, saúde, portas, CPU, memória, tempo e reinícios](../imagens/list.svg)

| Status | Significa |
| --- | --- |
| rodando | O processo está vivo |
| reiniciando | Caiu e vai ser iniciado de novo em alguns segundos |
| parado | Você parou, ou ainda não iniciou |
| concluído | Terminou sozinho, sem erro (código 0) |
| erro | Caiu e não será reiniciado, ou não conseguiu iniciar |

A coluna **↺** conta os reinícios. CPU é em relação à máquina toda, como no Gerenciador de Tarefas.

## Painel ao vivo

```powershell
pmx monit
```

![Painel com os apps por projeto, detalhes, gráficos de CPU e memória e o log](../imagens/monit.svg)

- **Topo:** quantos apps estão rodando, com erro ou sem resposta, e o consumo somado.
- **Apps:** agrupados por projeto, com o consumo de cada um. O gráfico pequeno é a CPU recente.
- **Detalhes:** o app escolhido, com os gráficos de CPU e memória dos últimos 5 minutos e os últimos eventos, como uma queda.
- **Log:** as últimas linhas do app escolhido, com os erros em vermelho.

| Símbolo | Significa |
| --- | --- |
| `●` | Rodando; em amarelo, ainda não respondeu à checagem de saúde |
| `!` | Rodando, mas sem resposta |
| `↺` | Reiniciando |
| `○` | Parado ou concluído |
| `×` | Erro |

CPU e memória ficam amarelas a partir de 70% e vermelhas a partir de 90%. Na memória, a conta é sobre o `maxMemory` do app; sem limite, a cor não muda.

Em terminais com menos de 100 colunas, a lista fica em cima dos detalhes. Com pouca altura, os detalhes encolhem ou somem para sobrar log.

| Tecla | Ação |
| --- | --- |
| `↑` `↓` | Escolher o app |
| `r` | Reiniciar |
| `s` | Iniciar ou parar |
| `o` | Abrir o app no navegador, em `http://localhost:<porta>` |
| `l` | Log em tela cheia, com as linhas longas inteiras |
| `/` | Buscar no log |
| `e` | Mostrar só os erros |
| `PgUp` `PgDn` | Rolar o log |
| `Home` `End` | Ir para o começo do log, ou voltar ao vivo |
| `Esc` | Voltar um passo; na tela inicial, sair |
| `q` | Sair |

O `o` usa a `port` da configuração ou, sem ela, a primeira porta que o app abriu.

### Ler o log no painel

Ao rolar, o log **pausa**: as linhas novas continuam chegando sem tirar você do lugar, e o título mostra quantas estão abaixo. `End` volta ao vivo.

A busca não diferencia maiúsculas e abre o log em tela cheia, na ocorrência mais recente. Depois do `Enter`, `n` vai para a anterior e `N` para a próxima. Em tela cheia, `↑` e `↓` rolam o log.

O painel guarda até 5000 linhas por app, começando com as últimas 2000 de cada arquivo. As antigas aparecem separadas por arquivo, porque não têm horário. Para o log completo, veja [Logs](logs.md).

## Tudo sobre um app

```powershell
pmx describe api
```

![Detalhes do app: configuração, processos, consumo e últimos eventos](../imagens/describe.svg)

Os gráficos cobrem os últimos 5 minutos. Nos apps em Node.js aparecem também o heap, o event loop e os pedidos HTTP. Veja [Métricas e ações](metricas-e-acoes.md).

## Saber se o app responde

Um processo pode estar vivo e travado. Informe em `health` um endereço que o app deve responder:

```json
"port": 3000,
"health": "/health"
```

O PMX checa a cada 5 segundos, e qualquer resposta 2xx ou 3xx vale.

| Saúde | Significa |
| --- | --- |
| iniciando | Ainda não respondeu desde que iniciou |
| ok | Está respondendo |
| sem resposta | Falhou 3 vezes seguidas |
| - | Sem checagem, ou o app não está rodando |

No primeiro minuto, não responder é considerado normal, porque compilar leva tempo. O PMX **avisa, mas não reinicia** um app travado.

## Limitar a memória

```json
"maxMemory": "500M"
```

Se o app e os processos filhos dele passarem disso juntos, o PMX o reinicia. A conta é feita a cada 5 segundos.

## O que aconteceu

```powershell
pmx history
pmx history api --lines 100
```

![Histórico com inícios, uma desistência e uma parada](../imagens/history.svg)

## Reinício automático

Quando um app cai, o PMX espera 1, 2, 4, 8 e 16 segundos entre as tentativas. Depois da quinta, desiste e o status vira "erro". Rodar por 30 segundos zera a contagem.

Para desligar em um app, use `"autorestart": false`.

Para reiniciar todo dia no mesmo horário, use `"restartAt": "04:00"`. Só vale para um app que esteja rodando. Se o computador estava desligado nessa hora, o reinício fica para o dia seguinte.

---

Próximo: [Painel web](painel-web.md)
