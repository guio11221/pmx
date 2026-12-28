# Métricas e ações

[Documentação](../README.md) › Guias › Métricas e ações

Nos apps em Node.js, o PMX mede também o que acontece por dentro. Funciona sozinho, sem instalar nada e sem mudar o código. Serve para o comando `node` direto e para `npm run`, `tsx`, `nest start` e parecidos.

| Medida | O que diz |
| --- | --- |
| Heap | Memória ocupada pelos objetos do JavaScript. Se só cresce, pode ser vazamento |
| Atraso do event loop | Quanto uma tarefa espera a vez. Alto quer dizer que algum código está prendendo o app |
| Pedidos por minuto | Chamadas HTTP que o app recebeu, e quantas terminaram em erro 5xx |
| Resposta típica e p95 | Metade dos pedidos foi mais rápida que a típica, e 95 de cada 100, mais rápidos que o p95 |

Aparecem no [painel web](painel-web.md) e no `pmx describe <app>`. As de HTTP precisam do Node 18 ou mais novo. Se o app tem vários processos, vale o que recebe os pedidos. No Windows, atrasos do event loop abaixo de 16 ms aparecem como 0, porque o relógio não é mais preciso que isso.

## Publicar as suas métricas

O PMX cria o objeto `pmx` dentro do app. O `?.` faz o mesmo código funcionar sem o PMX, como em um teste:

```js
globalThis.pmx?.metric("fila de emails", () => fila.length);
globalThis.pmx?.metric("temperatura", () => sensor.ler(), "°C");
```

O valor pode ser um número, um texto ou uma função, chamada a cada 5 segundos. A unidade é opcional.

## Criar ações

Uma ação vira um botão no painel:

```js
globalThis.pmx?.action("limpar cache", async () => {
  await cache.clear();
  return "Cache limpo";
});
```

O que a função devolver aparece na tela. Se ela falhar, aparece a mensagem do erro.

No TypeScript, declare o objeto uma vez:

```ts
declare global {
  var pmx: undefined | {
    metric(name: string, value: number | string | (() => number | string), unit?: string): void;
    action(name: string, run: () => unknown): void;
  };
}
```

## Descobrir o que pesa

Na aba **Ações** do app, **Coletar CPU** e **Coletar memória** observam o app por 10 segundos e listam as funções que mais pesaram. Colete enquanto o app estiver sendo usado. Ele continua respondendo, um pouco mais devagar.

O arquivo completo abre no Chrome DevTools: o de CPU na aba **Performance** e o de memória na aba **Memory**.

## Segurança

O painel só executa ações que o próprio app registrou. Não há como enviar código por ele. Quem tem conta no painel pode usar todas as ações dos computadores dela, então não crie uma que você não deixaria essa pessoa executar.

As métricas, as respostas das ações e os perfis passam pelo painel. Um perfil tem os nomes das funções e os caminhos dos arquivos, mas não os dados do app.

## Desligar

Ponha `"metrics": false` no app, dentro do `pmx.json`, e rode `pmx start` de novo.

---

Próximo: [Painel web](painel-web.md)
