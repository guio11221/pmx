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

![Painel com a lista de apps, gráficos de CPU e memória e o log](../imagens/monit.svg)

| Tecla | Ação |
| --- | --- |
| `↑` `↓` | Escolher o app |
| `r` | Reiniciar |
| `s` | Iniciar ou parar |
| `q` | Sair |

## Tudo sobre um app

```powershell
pmx describe api
```

![Detalhes do app: configuração, processos, consumo e últimos eventos](../imagens/describe.svg)

Os gráficos cobrem os últimos 5 minutos.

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

---

Próximo: [Logs](logs.md)
