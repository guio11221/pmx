# Logs

[Documentação](../README.md) › Guias › Logs

A saída normal e os erros de cada app ficam em arquivos separados e aparecem juntos no terminal:

```powershell
pmx logs api
```

![Logs com linhas normais, erros e avisos do PMX](../imagens/logs.svg)

| Prefixo | De onde veio |
| --- | --- |
| Verde | Saída normal do app |
| Vermelho | Erros do app |
| Azul | Avisos do próprio PMX, como uma queda |

Primeiro vem o final de cada arquivo, em blocos. Depois, as linhas novas dos dois, conforme chegam. `Ctrl+C` sai sem parar o app.

## Filtrar

```powershell
pmx logs api --err
pmx logs api --out
pmx logs api --lines 200 --nostream
pmx logs api --highlight pedido --timestamp
```

| Opção | O que faz |
| --- | --- |
| `--err` | Só os erros |
| `--out` | Só a saída normal |
| `--lines 200` | Linhas antigas de cada arquivo (padrão: 15) |
| `--nostream` | Mostra e sai, sem acompanhar |
| `--timestamp` | Hora em que cada linha nova chegou |
| `--highlight texto` | Destaca um texto |
| `--raw` | Só o texto do app, sem prefixo |

Sem alvo, `pmx logs` mostra todos os apps.

## Onde ficam

Em `%USERPROFILE%\.pmx\logs\<projeto>\`, ou em `~/.pmx/logs/<projeto>/` no Linux:

- `<app>-out.log`: saída normal
- `<app>-error.log`: erros

Quando um arquivo passa de 10 MB, o PMX guarda uma cópia (`.1`, `.2`...) e o esvazia. As 5 cópias mais novas são mantidas.

## Limpeza automática

Os logs antigos são apagados sozinhos depois de 3 meses. Vale para todos os apps, também os parados e os removidos, e para os logs do próprio PMX.

As linhas não têm data, então a limpeza é feita por arquivo: a cada 30 dias o log vira uma cópia, e cada cópia é apagada 90 dias depois. Por isso uma linha pode durar até 4 meses. Um app que escreve muito perde as linhas antes disso, pelo limite de 10 MB por arquivo.

## Mudar quanto guardar

Pelo [painel web](painel-web.md#arquivos-e-quanto-guardar), cada app pode ter outro tamanho de arquivo, número de cópias e prazo. A escolha fica em `~/.pmx/log-limits.json`. Os números acima valem para quem não mudou nada.

## Limpar na hora

```powershell
pmx flush api
```

Apaga também as cópias antigas. Sem alvo, limpa todos os apps.

## Bom saber

- As linhas são gravadas sem horário, então `--timestamp` só vale para as novas.
- Linhas normais e de erro escritas com menos de 0,1 segundo de diferença podem aparecer fora de ordem.
- Muitas ferramentas escrevem avisos comuns na saída de erros. Vermelho nem sempre é problema.

---

Próximo: [Solução de problemas](solucao-de-problemas.md)
