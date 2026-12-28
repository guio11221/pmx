# Desenvolvimento

[Documentação](../README.md) › Por dentro › Desenvolvimento

## Comandos

```powershell
npm install
npm run typecheck
npm test
npm run build
npm run docs:images
```

O `pmx` instalado com `npm link` usa a pasta `dist`, então rode `npm run build` para ver suas mudanças nele. Os testes usam o código de `src` direto.

## Testes

| Pasta | O que testa |
| --- | --- |
| `test/unit` | Classes e funções isoladas |
| `test/e2e` | A CLI e o daemon de verdade, com processos reais |

Cada arquivo de `test/e2e` cria um `Sandbox`: um projeto e uma pasta de dados temporários, com daemon próprio. Seus apps não são afetados. A suíte leva cerca de um minuto.

## Criar um comando

1. Crie uma classe em `src/cli/commands` que implemente `Command`.
2. Registre-a em `src/cli/Cli.ts`. O `pmx help` a mostra sozinho.
3. Se ela precisar do daemon, acrescente o pedido em `src/shared/protocol.ts` e trate-o em `RequestHandler`.
4. Documente em [Comandos](../referencia/comandos.md). Um teste falha se faltar.

Mudou o formato de um pedido, ou o que o daemon precisa entender? Aumente `PROTOCOL_VERSION`.

## Criar um campo no pmx.json

1. `src/config/types.ts`: o tipo
2. `src/config/parseApps.ts`: a validação
3. `src/cli/init/projectFile.ts`: o valor inicial que o `init` gera
4. `schema/pmx.schema.json`: a descrição para os editores
5. [Referência do pmx.json](../referencia/pmx-json.md)

## Imagens da documentação

`npm run docs:images` inicia um projeto de exemplo, roda os comandos e transforma a saída em SVG, em `docs/imagens`. Rode de novo quando o visual de um comando mudar. Ele usa as portas 4300 e 4301.

## Lançar uma versão

1. Crie `docs/versoes/<versão>.md` e acrescente-a em [Versões](../versoes/README.md) e na página inicial da documentação.
2. Mude o número com `npm version <versão> --no-git-tag-version`.
3. Rode `npm run typecheck`, `npm test` e `npm run build`.
4. Faça o commit e envie.

O número segue `maior.menor.correção`: funcionalidade nova aumenta o do meio, e correção aumenta o último. Antes da 1.0, uma versão do meio pode mudar algo que já existia, e a página dela avisa.
