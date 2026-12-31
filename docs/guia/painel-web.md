# Painel web

[Documentação](../README.md) › Guias › Painel web

Um site com login, onde você acompanha e controla os apps de um ou mais computadores. Cada computador se conecta a ele com um token, como no PM2 Plus.

O painel é um projeto separado, na pasta `web/`. Quem só usa o `pmx` no terminal não precisa instalá-lo.

## Instalar

Precisa do Node.js 22.18 ou mais novo e de um Postgres 14 ou mais novo.

```powershell
cd web
npm install
copy .env.example .env
```

No Linux, o último comando é `cp .env.example .env`.

Abra o `web/.env` e ponha no `DATABASE_URL` o usuário e a senha do seu Postgres. O banco é criado sozinho se não existir. Se a senha tiver símbolos como `@` ou `#`, [codifique-os](https://developer.mozilla.org/docs/Glossary/Percent-encoding): `@` vira `%40`.

```powershell
npm run setup
npm start
```

Abra `http://localhost:7690` e crie sua conta. Só a primeira pode ser criada pela página, então faça isso antes de deixar o painel acessível a outras pessoas.

## Conectar um servidor

1. No painel, clique em **Conectar servidor** e dê um nome ao computador.
2. Copie o comando que aparece. O token só é mostrado nessa hora.
3. Rode o comando no computador, com o PMX instalado:

```powershell
pmx link https://painel.exemplo.com pmx_token
```

Os apps aparecem no painel na mesma hora. Gere um token para cada computador: dois com o mesmo token derrubam um ao outro.

`pmx link` sem nada mostra a situação da conexão, e `pmx unlink` desconecta. A conexão volta sozinha depois de uma queda da internet e sempre que o PMX abrir. O `pmx kill` a encerra junto com o resto.

## As telas

| Tela | O que mostra |
| --- | --- |
| **Visão geral** | A tela inicial. O que precisa de atenção e a saúde de cada projeto em 24 horas, 7 ou 30 dias: tempo no ar, quedas, erros e consumo |
| **Projetos** | Um bloco por projeto, ao vivo: a situação, o servidor, a versão do código, os números e os apps, com os controles e as últimas 24 horas de cada um |
| **Servidores** | Os computadores conectados: CPU, memória, disco e os projetos de cada um. É onde se conecta outro |
| **Problemas** | Erros e quedas, com os iguais agrupados |
| **Logs** | O log de todos os apps juntos, ao vivo ou nos arquivos |
| **Eventos** | O que iniciou, parou, caiu ou travou, e o que cada pessoa fez pelo painel |
| **Bancos de dados** | Os [PostgreSQL](#bancos-de-dados) dos apps: tamanho, conexões, consultas lentas e backups |
| **Arquivos** | As pastas e os [arquivos](#arquivos) dos servidores, com um editor |
| **Terminal** | O [terminal](#terminal) dos servidores, em abas |
| **Avisos** | O que avisar, para onde, e os limites de consumo |
| **Equipe** | Quem mais entra no painel, e o que cada pessoa pode |
| **Minha conta** | A senha, a verificação em duas etapas e onde a sua conta está aberta |

Cada tela aparece uma vez no menu e tem o próprio endereço, como `/projects` ou `/logs`. Dá para guardar nos favoritos, mandar para alguém da equipe e recarregar a página sem perder o lugar. Os endereços antigos, com `#`, continuam abrindo.

Se o PMX de um servidor estiver desligado ou sem contato, os apps dele continuam em **Projetos**, como **desligado**, e os botões de iniciar e parar ficam desativados. O painel não consegue abrir o PMX à distância: rode `pmx list` no servidor, e ele se reconecta sozinho.

A barra no alto de todas as telas tem a busca, o sino e a sua conta. O sino conta o que precisa de atenção: servidores desconectados, apps caídos ou acima do limite e problemas em aberto. Clique nele para ver a lista e abrir cada um.

O botão redondo na borda do menu, ou **Ctrl B**, deixa só os ícones. Assim, o nome aparece ao passar o mouse.

- **Clique em um projeto** para ver os apps dele juntos: a situação, o que precisa de atenção, de onde ele vem (servidor, pasta, portas, repositório, ramo e bancos), o consumo (somado ou de um app só, em 24 horas ou 7 dias), os erros e a disponibilidade. Os botões no topo iniciam, reiniciam ou param todos. A aba **Logs** mostra só o log dele. O mesmo projeto em dois servidores são dois projetos, cada um com a própria página e os próprios números.
- **Clique em um app** para ver só ele, com abas para o painel, os problemas, os logs, as ações, os processos, as configurações e os eventos. O **Painel** mostra o consumo ao vivo ou de até 30 dias, os últimos 7 dias hora a hora e a [disponibilidade](#disponibilidade).

Na **Visão geral**, os números são comparados com o período anterior quando ele foi medido o bastante. Em 30 dias não há comparação, porque o painel guarda só 30 dias de histórico.

Para o histórico de um computador, clique no nome dele em **Servidores**. A tela tem CPU, memória e disco de até 30 dias, e os apps que rodam nele.

O campo de busca, no alto, ou `Ctrl K` leva direto a um app, projeto, servidor, banco ou tela.

O painel segue o tema claro ou escuro do seu sistema. Para fixar um deles, clique no seu nome, no alto da tela, e escolha em **Tema**. Vale só para este navegador, e **Sair** fica no mesmo lugar.

Ao iniciar pelo painel, o app recebe as variáveis de ambiente do terminal que abriu o PMX.

## Criar um projeto

**Novo projeto**, em **Projetos**, leva um repositório do endereço até o app no ar, sem abrir o terminal:

1. Cole o endereço do GitHub, ou de outro servidor Git. A pasta sugerida fica ao lado dos seus outros projetos.
2. O servidor baixa o projeto. Se o Git pedir uma senha, você [responde na janela](#acesso-e-senhas).
3. Confira o que o PMX achou: os apps, o comando e a porta de cada um. Cole o `.env`, se o projeto usa um. Até aqui, nada do projeto rodou.
4. O servidor instala as dependências, compila, cadastra e inicia, com cada comando à vista.

- **Se uma etapa falhar**, corrija e tente de novo: o que já foi baixado e digitado continua lá. Só depois do build o projeto é cadastrado.
- **Pode fechar a janela**: o servidor continua, e **Projetos** mostra um aviso para voltar. Cada servidor cria um projeto por vez.
- **Com um `pmx.json` no repositório**, valem o nome e os apps dele.
- **Chave SSH**: se o servidor já tem uma no GitHub, use o endereço que começa com `git@`.
- **Sem Node.js**, as dependências não são instaladas sozinhas. Prepare-as pelo [terminal](#terminal). O mesmo vale para criar o banco e rodar as migrações.

Um projeto executa o que estiver no repositório. Por isso, criar e remover usam a mesma permissão do [terminal](#terminal): ter rodado `pmx link --terminal` no servidor e confirmar a senha.

### Remover um projeto

Na página do projeto, **⋯ › Remover o projeto** para os apps e tira o projeto do PMX. A pasta continua no servidor, a não ser que você marque **Apagar também a pasta do projeto** e digite o nome dele. Isso leva junto o `.env` e os arquivos enviados, e **não tem volta**. O banco de dados não é tocado.

## Controlar os apps

Na tela **Projetos**:

- **Ache** pelo nome, porta, PID ou comando (atalho `/`) ou pela situação. Com um filtro, só aparecem os projetos que têm algum app nele.
- **Aja em um** pelos botões da linha. O **⋯** tem o resto: logs, processos, configurações, zerar os reinícios e limpar os logs.
- **Aja em vários** pelo **⋯** do projeto ou, para o computador inteiro, pelo do servidor, em **Servidores**. Na tela de um projeto, dá para marcar as linhas, ordenar as colunas e ver as outras medidas de cada app.
- **Clique na linha** para abrir o app ao lado, sem sair da lista.

O painel ao lado tem quatro abas:

| Aba | O que tem |
| --- | --- |
| **Resumo** | Consumo, [métricas de dentro do app](metricas-e-acoes.md), ações e últimos eventos |
| **Logs** | O log ao vivo, com busca |
| **Processos** | A árvore de processos do app, com CPU e memória de cada um. **Encerrar** fecha um só |
| **Configurar** | Reinício automático, limite de memória, reinício diário, porta, checagem de saúde e métricas |

O que você muda em **Configurar** fica gravado no `pmx.json` do projeto, no servidor. Vale na hora, menos a porta e as métricas, que esperam o app reiniciar. O arquivo é regravado com recuo de 2 espaços, então pode aparecer no Git. O comando, a pasta e o `env` do `pmx.json` só mudam no próprio arquivo, que dá para abrir em [Arquivos](#arquivos). Para o `.env`, use [Variáveis](#variáveis-de-ambiente).

Limpar logs, encerrar um processo e parar vários apps pedem confirmação. Tudo o que se faz pelo painel fica em **Eventos › Feito pelo painel**, com o nome de quem fez.

## Terminal

Um terminal de verdade do servidor, no navegador: cores, Ctrl+C e programas de tela cheia, como `htop` e `vim`. Ele vem desligado. Para liberar, rode no servidor:

```powershell
pmx link --terminal
```

Depois, abra a tela **Terminal** e escolha o servidor ou, para já começar na pasta certa, um projeto dele. O **⋯** de um servidor também abre um, e o de um app abre direto na pasta dele.

O shell roda com o usuário que iniciou o PMX. Se foi o `root`, **quem abre o terminal pode fazer qualquer coisa no servidor**. Por isso:

- Só dá para liberar no próprio servidor. Ninguém liga isso pelo painel. `pmx link --no-terminal` desliga e fecha os que estiverem abertos.
- Abrir pede a senha da conta de novo e, com a [verificação em duas etapas](#verificação-em-duas-etapas), o código. Depois de 30 minutos sem digitar, pede outra vez.
- Quem abriu, e quando, fica em **Eventos › Feito pelo painel**. O que foi digitado e o que apareceu não são guardados pelo painel.
- Sair da conta fecha os terminais.

Trocar de tela, recarregar a página ou reiniciar o painel não interrompe nada: o terminal volta como estava. Se ninguém voltar em 5 minutos, ele é encerrado. Reiniciar a conexão, com `pmx link --restart` ou `pmx kill`, também fecha os terminais. Para algo demorado, use o `tmux` ou o próprio PMX.

Com um terminal aberto, o **+** abre outro no mesmo servidor, e a seta ao lado dele deixa escolher onde.

Uma aba pode ter até seis terminais, lado a lado ou um embaixo do outro. Arraste a borda entre eles para mudar o tamanho, ou dê dois cliques nela para deixar todos iguais. Para ver um só, amplie-o: os outros continuam rodando. No Linux, dividir abre na pasta em que você está.

Cada servidor tem uma cor, que aparece na aba e na barra de baixo, para você não digitar no errado. Um ponto na aba diz que apareceu algo novo nela, e um sino, que um programa chamou. Dois cliques mudam o nome, e arrastar muda a ordem.

O botão direito abre um menu com tudo o que dá para fazer, no terminal e nas abas. No Android, toque e segure. Com `Shift`, aparece o menu do navegador.

Se você rolar para cima, o terminal não pula para o fim quando algo aparece: um botão avisa e leva até lá.

O botão de terminal na barra do topo abre os mesmos terminais embaixo de qualquer tela. Arraste a borda para mudar a altura. Em **Arquivos**, o **⋯** de uma pasta abre um terminal nela, sem sair do que você está editando.

| Para | Use |
| --- | --- |
| Mostrar ou esconder o terminal embaixo | `Ctrl` e a tecla à esquerda do `1` |
| Abrir outro, escolhendo o servidor ou o projeto | `Ctrl Shift O` |
| Dividir ao lado ou embaixo | `Ctrl Shift D` ou `Ctrl Shift E` |
| Ir ao terminal vizinho | `Ctrl Shift` e uma seta |
| Ampliar um, ou voltar | `Ctrl Shift Enter` |
| Ir a uma aba | `Ctrl Shift 1` a `8`, e `9` para a última |
| Mudar o tamanho da letra | `Ctrl +`, `Ctrl −` e `Ctrl 0`, ou `Ctrl` e a roda do mouse |
| Buscar no que já apareceu | `Ctrl Shift F`, e `Enter` para o mais antigo |
| Escolher um comando salvo | `Ctrl Shift S` |
| Copiar e colar | `Ctrl C`, com texto selecionado, e `Ctrl V` |
| Abrir um link | `Ctrl` e clique |

Sem nada selecionado, `Ctrl C` interrompe o programa. Colar várias linhas em um shell que rodaria cada uma na hora pede confirmação antes.

Os comandos salvos ficam só no seu navegador, então não guarde senhas neles. Escolher um só o escreve: quem aperta `Enter` é você.

No **⋯** do terminal também dá para copiar ou baixar tudo o que apareceu, limpar a tela e, com a aba dividida, digitar em todos ao mesmo tempo. No celular, uma fileira de teclas tem `Esc`, `Tab`, as setas, colar e um `Ctrl` que vale para a próxima letra.

A paleta, no topo do terminal ou no nome do tema embaixo, abre a **Aparência**. Cada escolha vale na hora, em todos os terminais, e fica guardada só neste navegador:

- **Tema**: PMX, Tokyo Night, Dracula, Catppuccin, One Dark, Nord, Gruvbox, Solarized, Fósforo verde, Âmbar e dois claros. O tema muda as abas e as barras também, e não depende do claro ou escuro do painel.
- **Letra**: as de terminal que o seu computador tem, o tamanho e o espaço entre as linhas.
- **Cursor**: barra, bloco ou linha, piscando ou não.

A barra de baixo mostra o servidor, o usuário, a pasta (se o shell informar), o uso de CPU e memória do servidor e o tamanho em colunas e linhas. O usuário fica em destaque quando é o `root`.

São até 12 terminais por servidor.

No Linux, o PMX usa o comando `script`, que vem no pacote `util-linux`. No Windows, é preciso o Windows 10 1809 ou mais novo.

## Arquivos

A tela **Arquivos** mostra os projetos de cada servidor, para você escolher um. Dá para abrir e editar textos, ver documentos e imagens, criar, renomear, apagar, baixar e enviar, também arrastando para a lista. Ao abrir um projeto, ela vira um editor de código completo, com o Git e os apps dele ao lado. Clique em **Nome**, **Tamanho** ou **Mudou** para ordenar.

O projeto ocupa a janela toda, sem o menu do painel. O X do logo, no canto de cima, volta ao painel, e o botão de setas, no outro canto, mostra o menu de novo. O painel lembra a sua escolha. A barra de baixo mostra o servidor, o ramo do Git e, do arquivo em uso, a linha, a linguagem e o tamanho.

Dentro de um projeto, a tela fica só nele: o caminho, embaixo das abas, começa na raiz do projeto, e as abas são as dele. Para ir a outro, clique no nome do projeto, no topo, ou no do servidor, embaixo. As abas de cada projeto voltam quando você o abre de novo. O que fica fora dos projetos está em **Pasta do usuário**, na lista.

Isso evita mexer no projeto errado, mas não limita o acesso: quem usa a tela ainda alcança o servidor inteiro, como no terminal.

Ela usa a mesma permissão do [terminal](#terminal), porque quem grava um arquivo também controla o servidor: é preciso ter rodado `pmx link --terminal` e confirmar a senha, que vale por 30 minutos sem uso.

O editor tem cores para as linguagens mais comuns e abre vários arquivos em abas. Um ponto laranja na aba diz que falta salvar. Recarregar a página não fecha as abas, mas perde o que não foi salvo.

A faixa de ícones escolhe o que fica na lateral. Arraste a borda para mudar a largura, ou clique no ícone de novo para esconder.

| Lateral | O que tem |
| --- | --- |
| **Arquivos** | O projeto em árvore, com cores no que mudou desde o último commit. Em cima, os botões para criar, enviar, atualizar e fechar as pastas. Arraste para mover, `F2` renomeia e `Delete` apaga. A pasta `.git` só aparece em **Ver a pasta como lista**, na tela de início do projeto |
| **Buscar** | Um texto em todo o projeto. A seta abre o campo para trocar em um arquivo ou em todos |
| **Git** | O que mudou, e o commit do que você marcar |
| **Apps e scripts** | Os apps que rodam nesta pasta, com iniciar, parar e logs, e os scripts do `package.json`, que rodam no terminal |

| Para | Use |
| --- | --- |
| Salvar | `Ctrl S` |
| Abrir um arquivo por um pedaço do nome | `Ctrl P`, e `:42` no fim para ir à linha |
| Abrir ao lado do que está aberto | `Ctrl P` e depois `Ctrl Enter` |
| Ver todos os comandos | `Ctrl Shift P` |
| Salvar todos | `Ctrl Alt S` |
| Buscar um texto em todo o projeto | `Ctrl Shift F` |
| Ir para uma função, classe ou título do arquivo | `Ctrl Shift O` |
| Ir para onde um nome é definido | `F12`, ou `Ctrl` e um clique |
| Achar onde um nome é usado | `Shift F12` |
| Formatar o arquivo | `Shift Alt F` |
| Ir para a próxima mudança desde o commit | `Alt F5` |
| Abrir o Git ou esconder a lateral | `Ctrl Shift G`, `Ctrl B` |
| Fechar o arquivo | `Alt W` |
| Buscar e trocar no arquivo | `Ctrl F` |
| Ir para uma linha | `Ctrl Alt G` |
| Editar vários lugares iguais | `Ctrl D`, uma vez para cada |
| Comentar a linha | `Ctrl /` |
| Mover a linha | `Alt` e as setas |

- **Dois arquivos lado a lado**: pelo botão no fim das abas, ou por **Abrir ao lado** no menu de um arquivo da árvore. Precisa de uma tela larga.
- **O menu ⋯ do arquivo** tem buscar e trocar, formatar, quebrar linhas, versões anteriores e baixar. **Salvar** e **Descartar** aparecem quando há o que salvar.
- **Ver como fica**: em um Markdown, um `.csv` ou um `.svg`, mostra o resultado ao lado enquanto você digita.
- **Buscar no projeto** não entra em `node_modules`, `.git`, `vendor`, `dist`, `build` e parecidos, nem em arquivos com mais de 1 MB. O projeto é o repositório do Git ou a pasta do app em volta de onde você está; fora de um, é a pasta aberta.
- **Ir para a definição** procura pela forma do texto, sem entender o código como o VS Code. Se há vários lugares, mostra a lista.
- **Formatar** usa o Prettier em JavaScript, TypeScript, JSON, CSS, HTML, Vue, Markdown e YAML. Segue o `.prettierrc` ou o `package.json` do projeto; sem eles, o jeito do próprio arquivo. Uma configuração em `.js` e os plugins não são lidos.
- **Trocar em todos os arquivos** guarda antes o texto de cada um em **Versões anteriores**.
- **Ver o que falta salvar**: antes de salvar, mostra no próprio texto o que foi posto e tirado, e volta atrás em um trecho só.
- **Erro em JSON**: o editor sublinha o lugar e avisa embaixo. Salvar continua possível.
- **Versões anteriores**: a cada vez que alguém salva pelo painel, o servidor guarda o que havia antes em `~/.pmx/backups`. Ficam as 10 últimas de cada arquivo, que só o usuário do PMX lê no Linux.
- **Duas pessoas no mesmo arquivo**: se ele mudou depois que você abriu, o painel avisa em vez de apagar a mudança da outra. **Ver as diferenças** compara a sua com a dela.
- **Trocar de tela ou de aba** não perde o que você digitou. Recarregar a página ou sair da conta, sim.
- **Apagar e substituir** não têm volta. Uma pasta onde roda um app, a do usuário e a do PMX não podem ser apagadas nem renomeadas por aqui.
- Só abre para editar texto em UTF-8 de até 2 MB. Os outros dá para baixar, até 1 GB.

### Git

A lateral **Git** mostra os arquivos mudados. Clique em um para compará-lo com o último commit. No editor, uma faixa ao lado dos números marca as linhas novas, mudadas e apagadas.

- **Commit**: marque os arquivos, escreva a mensagem e confirme com `Ctrl Enter`. Ele sai com o nome e o e-mail configurados no Git do servidor.
- **Enviar**: se o repositório é de um app do PMX, abre a [sincronização](#sincronizar-com-o-github). Se não, roda `git push` no terminal.
- **Descartar** volta o arquivo ao último commit e apaga os que são novos. Até 2 MB, o texto de antes fica em **Versões anteriores**.
- Conflitos e a troca de ramo ficam para o terminal.

Precisa do PMX desta versão no servidor. Em um mais antigo, atualize e rode `pmx link --restart`, que não para os apps.

### Abrir no VS Code

Em um projeto, o botão **Abrir no VS Code**, no topo, abre a mesma pasta no editor do seu computador, com as suas extensões. Também abre só o arquivo atual, na mesma linha. Funciona com o VS Code, o VS Code Insiders e o Cursor.

Na primeira vez, o painel pede o endereço SSH do servidor, o mesmo do comando `ssh`, como `root@192.168.0.10`. O campo já vem preenchido, com o usuário do PMX e o IP de onde o servidor se conectou ao painel. Confira antes de abrir: se há um proxy ou outra rede no meio, o IP pode ser o dele. Se precisar trocar, use um IP ou um nome que o seu computador encontre. É preciso ter:

- o SSH liberado no servidor, com acesso a partir do seu computador;
- a extensão **Remote - SSH** instalada no editor.

A conexão é direta entre o seu computador e o servidor, sem passar pelo painel, que não vê a sua senha nem a sua chave. O endereço fica só neste navegador, e **Mudar o endereço ou o editor** o troca. Se o projeto está no próprio computador, use **O projeto está neste computador**, e nada disso é preciso. O painel já marca essa opção quando parece ser o caso.

Se o VS Code mostrar **Falha ao estabelecer conexão**, o link funcionou, mas o SSH não. Teste o mesmo endereço com `ssh usuario@servidor` no seu terminal: se ali também falhar, o endereço está errado ou o servidor não aceita SSH. Se só o VS Code falhar, veja nas configurações dele se `remote.SSH.configFile` aponta para um arquivo que existe.

Se o navegador não abrir o editor, use **Copiar o comando** e rode-o no terminal do seu computador. O que não foi salvo no painel não aparece no VS Code, e o que for salvo por lá não entra em **Versões anteriores**.

### Documentos

Estes abrem só para ver. Nada deles fica guardado no painel.

| Arquivo | O que aparece |
| --- | --- |
| PDF | As páginas, com zoom, busca e texto que dá para copiar. Só as partes que você vê são baixadas. Com senha, o painel a pede e não a guarda |
| Word (`.docx`) | As páginas, com tabelas, imagens, cabeçalho e rodapé. As fontes podem ser outras |
| Excel (`.xlsx`) | Cada aba, com datas, moeda, fórmulas e busca. Sem gráficos nem cores, até 100 mil linhas e 300 colunas por aba |
| PowerPoint (`.pptx`) | O texto e as imagens de cada slide, sem o desenho da página |
| `.zip` | A lista do que há dentro |

Fora o PDF, o limite é de 50 MB. Os formatos antigos (`.doc`, `.xls`, `.ppt`) e os do LibreOffice (`.odt`, `.ods`, `.odp`) não abrem: baixe, ou salve no formato novo.

### Variáveis de ambiente

Na página de um projeto, a aba **Variáveis** mostra os arquivos `.env` de cada pasta onde um app dele roda. Os valores que parecem senhas ficam escondidos até você clicar neles.

Ao salvar, só as linhas mudadas são escritas de novo, e os comentários continuam. Os apps leem o arquivo ao iniciar, então **Reiniciar** já vem marcado. Variáveis usadas no build, como as `NEXT_PUBLIC_` e `VITE_`, só mudam ao compilar de novo.

## Bancos de dados

A tela **Bancos de dados** mostra os PostgreSQL que os apps de cada servidor usam. Não há o que cadastrar: o PMX lê o endereço nos arquivos `.env` dos projetos e no `env` do `pmx.json`, inteiro, como `DATABASE_URL`, ou em partes, como `DB_HOST` e `DB_NAME`.

Ver um banco por dentro, fazer backup e restaurar usam a mesma permissão do [terminal](#terminal): ter rodado `pmx link --terminal` no servidor e confirmar a senha. O servidor também precisa dos programas do PostgreSQL, de versão igual ou mais nova que a do banco. No Ubuntu e no Debian:

```bash
sudo apt install postgresql-client
```

Clique em um banco para ver o tamanho, as conexões, as tabelas maiores e as consultas lentas. Em **Conexões**, dá para encerrar uma consulta que travou.

As **consultas lentas** dependem do `pg_stat_statements`, que o PostgreSQL traz desligado. A aba mostra como ligar. É preciso reiniciar o PostgreSQL uma vez.

### Backups

Em **Backups**, ligue **Todo dia**, escolha o horário, no relógio do servidor, e quantas cópias guardar. Os apps continuam funcionando durante o backup. **Fazer backup agora** faz um na hora.

- **Baixe cópias de vez em quando**: os backups ficam no próprio servidor, em `~/.pmx/databases`. Se o disco dele se perder, eles vão junto.
- **Se falhar**, o PMX tenta mais duas vezes, com 10 minutos entre elas. Se não der, a **Visão geral** mostra o motivo e chega um [aviso](#avisos).
- **Se o PMX estiver desligado na hora**, o backup é feito quando ele voltar. O painel não precisa estar no ar.
- **Só os automáticos antigos são apagados sozinhos**. Os que você fez ficam até você apagar.
- O arquivo baixado é do formato do `pg_dump -Fc`, e o `pg_restore` abre em qualquer lugar.

### Restaurar

Em **⋯ › Restaurar**, ao lado de um backup, o banco volta a ser o daquele momento. **Tudo o que foi gravado depois sai dele.** Para confirmar, digite o nome do banco.

1. Os apps que usam o banco param, se a opção estiver marcada. Eles voltam sozinhos no fim.
2. O PMX faz um backup do que há agora. Ficam os 3 últimos desse tipo.
3. Os dados são trocados de uma vez. Se algo falhar no meio, o banco continua como estava.

Só volta o que está nesse banco. Usuários e senhas do PostgreSQL são do servidor inteiro e não entram no backup.

## Sincronizar com o GitHub

Se a pasta de um projeto for um clone do Git, o PMX a compara com o repositório a cada 5 minutos. Quando chegam commits novos, o projeto ganha um aviso na **Visão geral** e na página dele, e um botão em **Projetos**. O **×** fecha o aviso neste navegador, e ele volta se algo mudar. Em dia, não há aviso: isso aparece ao lado do nome, na página do projeto.

Clique em **Sincronizar** para ver os commits e escolher o que fazer. O servidor roda uma etapa de cada vez, e a janela mostra cada comando ao vivo:

| Etapa | Comando | Quando roda |
| --- | --- | --- |
| Buscar as novidades | `git fetch` | Sempre |
| Guardar as alterações sem commit | `git stash push` | Se você marcar, e houver arquivos alterados no servidor |
| Baixar os commits | `git merge --ff-only` | Se houver commits novos |
| Enviar os commits daqui | `git push` | Se você marcar, e houver commits só no servidor |
| Instalar as dependências | `npm install`, ou o do pnpm, Yarn ou Bun | Se elas mudaram |
| Compilar | `npm run build` | Se o projeto tiver o script `build` |
| Reiniciar os apps | `pmx restart` | Só os que estavam rodando |

- **Se uma etapa falhar**, as seguintes não rodam. Quando o build falha, os apps não são reiniciados. O projeto fica com **Continuar**, para tentar de novo.
- **Arquivos alterados no servidor** nunca são apagados. Se atrapalharem, a sincronização para e sugere guardá-los.
- **"O painel foi atualizado, mas ainda não reiniciou"**: a página já é a nova, mas o processo do painel é o antigo. Reinicie-o e recarregue a página.
- **Commits dos dois lados** precisam ser juntados por você, no terminal.
- **Pode fechar a janela**: a sincronização continua no servidor.

### Trocar de ramo

Na página do projeto, **⋯ › Trocar de ramo** mostra os ramos do repositório, do mais novo para o mais antigo. O servidor roda `git checkout`, baixa o que faltar e repete as etapas acima. O painel acompanha os apps depois, e **Voltar à versão anterior** traz o ramo de antes.

Os commits que só existem no servidor continuam no ramo deles.

Se todos os apps rodarem em modo de desenvolvimento, como `npm run dev`, **Compilar** vem desmarcado.

### Voltar à versão anterior

Depois de sincronizar, o painel acompanha os apps do projeto por 10 minutos e compara com o último dia. Ele avisa quando:

- um app cai, não inicia ou para de responder mais do que o normal dele;
- os logs têm pelo menos 5 erros e mais de 3 vezes o normal.

O projeto fica com **Resolver**, e a janela oferece **Voltar à versão anterior** ou **Ficar com esta versão**. Dá para voltar mesmo sem aviso, em **Sincronizar com o GitHub**, no menu **⋯** da página do projeto.

A volta roda `git reset --keep` e repete as etapas da atualização: dependências, build e reinício. Os commits tirados continuam no GitHub, e o projeto só volta a pedir para sincronizar quando chegar outro.

- **O banco de dados não volta.** Se a atualização mudou tabelas, confira se a versão anterior funciona com elas.
- **Só a última atualização** feita pelo painel pode ser desfeita. Se alguém mudar os commits da pasta por fora, a opção some.
- **Arquivos alterados no servidor** não são apagados. Se atrapalharem, marque **Guardar antes**.

Os gráficos do app marcam cada atualização e cada volta com uma linha azul tracejada.

### Acesso e senhas

O PMX roda o Git como você faria no terminal do servidor, com o usuário que iniciou o PMX. Valem as chaves SSH e os logins que esse usuário já tem.

**"Sem acesso"** é um selo ao lado do app, e um aviso só na página do projeto. Ele não quer dizer que o código está velho: o PMX não conseguiu entrar no GitHub para conferir. É comum depois de um `git pull` com a senha digitada no terminal, porque ela vale só para aquele comando. Clique no selo, conecte e marque **Lembrar neste servidor**. Os outros projetos do servidor que usam a mesma conta entram sozinhos em seguida. Sem acesso, o PMX tenta de novo a cada hora, ou logo depois que alguém usar `git pull` ou `git fetch` na pasta. O que esse comando trouxe já aparece no painel.

Se o Git perguntar algo, a pergunta aparece na janela, e você responde ali mesmo: o usuário, a senha, a senha da chave SSH ou a confirmação de um endereço novo. Sem resposta em 5 minutos, o comando para.

O GitHub não aceita a senha da conta no Git. Quando ele pedir a senha, use um [token](https://github.com/settings/personal-access-tokens/new) do repositório, com a permissão **Contents: Read-only**, ou **Read and write** para também enviar commits.

A resposta passa pelo painel, que não a guarda, e vale no servidor até o PMX reiniciar. Com **Lembrar neste servidor**, fica em `~/.pmx/git.json`, sem criptografia. No Linux, só o dono lê o arquivo. Ela também serve para outros projetos que façam a mesma pergunta. **Esquecer a senha** apaga a que foi guardada.

## Logs

Como no `pmx logs`, tudo aparece em um log só, na ordem em que foi escrito. Cada linha começa com o número e o nome do app, sempre na mesma cor. A tela mostra até 50 apps.

Para ver só um projeto, abra a página dele e vá na aba **Logs**. Cada app também tem a sua. As telas são iguais, com os mesmos filtros.

Há cinco formas de ver, e a escolhida fica guardada:

- **Corrido**: como no terminal. A hora, o nível e o app à esquerda, e o texto inteiro ao lado, com os erros em vermelho. O horário que o app escreve no começo da linha sai do texto, para não aparecer duas vezes.
- **Detalhado**: uma linha para cada registro, com nível, status e duração em colunas.
- **Resumo**: as mensagens que mais se repetem, com quantas vezes, o app e a última. As que só mudam nos números contam como uma. Clique em uma para ver as linhas dela, ou desmarque **Mostrar** para tirá-la da frente.
- **Rotas**: chamadas, falhas, média e p95 de cada rota. O p95 é o tempo que 95 de cada 100 chamadas não passaram.
- **Histórico**: busca nos arquivos inteiros, inclusive nos antigos que não aparecem ao vivo. Abra um resultado para ver as linhas em volta. Também mostra os arquivos de cada app, para abrir, baixar ou apagar.

No **Detalhado**, o painel entende o que cada linha diz. Ele reconhece NestJS, JSON (pino e winston), Python, .NET, linhas que começam com data e nível, e chamadas HTTP como `GET /api/pedidos 200 35ms`. Uma linha em outro formato aparece como foi escrita. Não precisa mudar nada no app.

- **Apps**: cada um tem um botão com a cor dele, quantas linhas escreveu e quantas são erros. Escolha um ou vários. O filtro não fica guardado: ao voltar, estão todos lá.
- **Nível**: tudo, avisos e erros, ou só erros.
- **Busca**: várias palavras valem juntas, `-palavra` exclui e `"entre aspas"` busca o trecho exato.
- **Botões no canto**: erro anterior e próximo, filtros salvos, juntar as linhas repetidas e seguidas em uma só (com `×12` ao lado), pausar, quebrar as linhas longas, baixar o que está na tela e tela cheia.
- **Filtros salvos**: guardam a busca e o nível, só neste navegador.
- **Ritmo**, no alto da janela do log: quantas linhas chegam por segundo e o último minuto em colunas, com os erros em vermelho.
- **Colunas do tempo**, em todas as formas menos o Histórico: clique em uma para ver só aquele trecho.
- **Clique em uma linha**, no Corrido ou no Detalhado, para ver o texto inteiro e a pilha, copiar, mostrar só linhas como ela ou escondê-las. Serve para tirar da frente uma rota que se repete o tempo todo. O filtro fica visível no topo, e um clique o desfaz.
- **Linhas antigas, sem horário**: foram escritas antes de o PMX começar a acompanhar o log, e o app não escreve a hora. Ficam no começo.
- **Rolar para cima** pausa. **Voltar ao vivo** vai para o final, e o botão conta as linhas e os erros que chegaram enquanto isso.

A busca também aceita filtros, que podem ser combinados e excluídos com `-`:

| Filtro | O que mostra |
| --- | --- |
| `status:500`, `status:5xx`, `status:>=400` | Respostas com esse status |
| `tempo:>500`, `tempo:>2s` | Chamadas mais lentas que isso. Sem unidade, em milissegundos |
| `nivel:erro`, `nivel:aviso` | Só esse nível |
| `app:api` | Apps com esse texto no nome |
| `re:pedido-\d+` | Uma expressão regular. Se tiver espaço, use aspas: `re:"pedido \d+"` |

| Tecla | O que faz |
| --- | --- |
| `/` | Vai para a busca |
| `P` | Pausa e volta ao vivo |
| `E` e `Shift E` | Erro anterior e próximo |

Quedas e reinícios do app aparecem no meio das linhas, no horário em que aconteceram. Fora do **Histórico**, tudo usa só o que o navegador recebeu: as últimas 1.000 linhas de cada arquivo e o que chegar depois.

### Arquivos e quanto guardar

No **Histórico**, os arquivos ficam separados por app, com o que ocupa mais primeiro. Clique no nome de um para abri-lo a partir do fim, sem baixar. **Apagar** remove uma cópia antiga. O arquivo em uso só pode ser esvaziado, porque o app continua escrevendo nele.

**Quanto guardar** muda o limite de um app ou de todos os que estão na tela: tamanho de cada arquivo, número de cópias e dias. O normal é 10 MB, 5 cópias e 90 dias. A janela mostra quanto isso pode ocupar em disco. Diminuir apaga, em até uma hora, as cópias que passarem do limite.

Apagar e mudar os limites fica registrado em **Eventos › Feito pelo painel**. Os dois precisam do PMX atualizado no servidor. Se o daemon antigo continuar no ar depois de atualizar, a janela avisa que o limite novo ainda não vale.

## Problemas

Entram na lista:

- Erros com pilha de chamadas que aparecem no log, do Node.js, Python, .NET e Java. Não precisa mudar nada no app.
- Quedas, travamentos e apps que não iniciam.

Os iguais são somados, mesmo que mude um número na mensagem. Marque como **resolvido** o que corrigiu: se acontecer de novo, ele volta para a lista. O que você **ignorar** continua sendo contado, mas não volta nem gera aviso.

Só contam os erros que aparecerem depois de conectar, porque as linhas antigas do log não têm horário.

### Do erro à linha do código

**Abrir no código**, em um problema ou em uma linha do log aberta, leva ao editor na linha em que o erro aconteceu. Ele escolhe o primeiro ponto que é do seu projeto, e não o de uma biblioteca. Na pilha, cada arquivo com linha também é um link.

- **TypeScript e outros compilados**: se o compilador deixou o mapa (`.map`) ao lado do arquivo e o original está no servidor, abre o original. Sem isso, abre o arquivo compilado. No `tsc`, o mapa se liga com `"sourceMap": true`.
- **Reconhece** as pilhas do Node.js, Python, PHP e .NET, e caminhos como `src/pedido.ts:12`. O Java só escreve o nome do arquivo, sem a pasta, então não vira link.
- **Se o código mudou** depois do erro, a linha pode ser outra.

Usa a tela **Arquivos**, então precisa do mesmo acesso: `pmx link --terminal` no servidor e a sua senha.

## Disponibilidade

É a parte do tempo em que o app esteve no ar, em 24 horas, 7 e 30 dias, com uma barra para cada dia e a lista das quedas.

| Situação | Conta como |
| --- | --- |
| Rodando | No ar |
| Erro, reiniciando ou sem resposta na checagem de saúde | Fora |
| Parado ou concluído | Não conta |
| Servidor desconectado do painel | Não conta |

A medição começa quando o painel é atualizado para esta versão. Uma queda de poucos segundos pode não mudar a porcentagem, mas aparece na lista.

## Avisos

Em **Avisos**, cole o endereço de um webhook do Slack ou do Discord e use **Salvar e testar**. Outros endereços recebem um JSON com a mensagem em `text` e `content`.

O mesmo aviso não se repete em menos de 5 minutos. **Projeto desatualizado** avisa de commits que chegam com o servidor conectado. **Atualização com problema** avisa quando os apps [pioram depois de sincronizar](#voltar-à-versão-anterior). Um [backup automático](#backups) que falha sempre avisa.

### Limites de consumo

Em **Avisos › Limites de consumo**, escolha uma medida, um valor e um período, para todos os apps ou só para um. O limite de um app vale no lugar do geral.

| Medida | O que é comparado |
| --- | --- |
| CPU | Média do período, em relação à máquina toda |
| Memória | Média do período, em MB |
| Tempo de resposta p95 | Média do período. Só em apps Node.js com [métricas](metricas-e-acoes.md), e com pedidos em pelo menos metade dele |
| Erros | Soma dos erros achados no log |

Quem passa do limite gera um aviso no webhook e aparece na **Visão geral** e na página do projeto, mesmo sem webhook. Outro aviso chega quando o valor volta a ficar pelo menos 10% abaixo do limite. Um app que para sai da lista sem esse segundo aviso.

A conta é feita a cada minuto e recomeça se o painel reiniciar.

## O que sai do computador

| Dado | Vai para o painel? | Fica no banco? |
| --- | --- | --- |
| Nome, situação, portas, comando e pasta dos apps | Sim | Só o nome |
| CPU e memória | Sim | 30 dias, um ponto por minuto |
| Heap, event loop e pedidos HTTP dos apps em Node.js | Sim | 30 dias, um ponto por minuto |
| Métricas próprias, respostas de ações e perfis | Sim | Não |
| CPU, memória e ocupação do disco do computador | Sim | 30 dias, um ponto por minuto |
| Processador, versões e nome dos discos do computador | Sim | Não |
| Tempo no ar de cada app | – | 30 dias, um total por hora |
| Eventos, como quedas | Sim | 30 dias |
| Erros achados no log, com a pilha e até 20 linhas anteriores | Sim | 30 dias desde a última vez |
| O resto do log | Só o dos apps abertos na página, e o que você buscar ou baixar | Não |
| Configurações do app, como porta e limite de memória | Sim | Não |
| Pasta, ramo, endereço do repositório e os últimos commits de cada projeto | Sim | Não |
| Cada atualização feita pelo painel: pasta, apps, os dois commits e o que piorou | Sim | 30 dias |
| Pasta de cada projeto, e o andamento de um que está sendo criado | Sim | Não |
| Senha ou token do Git | Só passa por ele | Não |
| O que se digita e aparece no terminal | Só passa por ele | Não |
| Pastas e arquivos que você abre, baixa ou envia, inclusive o `.env` | Só passam por ele | Não, só o caminho do que foi mudado, baixado ou enviado |
| Nome, endereço, tamanho e lista de backups dos bancos de dados. Nunca a senha | Sim | Não |
| Consultas, conexões e tabelas de um banco aberto no painel, que podem trazer dados | Só passam por ele | Não |
| Backups que você baixa | Só passam por ele | Não, só o nome do arquivo |
| O que cada pessoa fez pelo painel | – | 30 dias |
| Navegador, IP e chave pública de cada login aberto | – | Enquanto ele valer. Os vencidos são apagados no login seguinte |
| `env` do `pmx.json` | Não | Não |

Se os seus apps escrevem senhas ou dados de clientes nas mensagens de erro, eles vão junto para o banco e para o webhook.

Sem o [terminal](#terminal) liberado, o painel só age sobre apps já cadastrados na máquina. Ele só executa as ações que o próprio app criou e os comandos da [sincronização](#sincronizar-com-o-github) e da [troca de ramo](#trocar-de-ramo), sempre no repositório que o projeto já usa. Não há como enviar um comando novo por ele, nem encerrar um processo que não seja do app, nem ler um arquivo que não seja do log dele.

## Deixar na internet

1. Ponha um proxy com https na frente, como o Caddy ou o Nginx, repassando também WebSocket.
2. No `web/.env`, ponha o endereço público em `PUBLIC_URL` e `TRUST_PROXY="true"`. Se o proxy estiver em outra máquina, ponha o endereço dele no lugar de `true`, como `"10.0.0.5"`.
3. Reinicie o painel.
4. Ligue a [verificação em duas etapas](#verificação-em-duas-etapas).

O painel só acredita no IP informado pelo seu proxy. Sem o `TRUST_PROXY` certo, todos os visitantes parecem vir do mesmo lugar e dividem o limite de tentativas de login.

Só libere o [terminal](#terminal) com https e com a verificação em duas etapas ligada: quem entrar na sua conta entra também no servidor.

Sem https, o `pmx link` recusa endereços de fora do próprio computador, porque o token passaria aberto pela rede. Em uma rede de confiança, `--insecure` permite.

## Login e senhas

O banco guarda só o hash das senhas, dos logins e dos tokens. A senha precisa de pelo menos 10 caracteres, e as fáceis de adivinhar são recusadas, como sequências, repetições e o seu nome.

Dez erros do mesmo endereço em 15 minutos bloqueiam novas tentativas dele. Cinquenta erros na mesma conta, somando todos os endereços, bloqueiam novos logins nela. Quem já entrou continua usando o painel.

O login termina em 12 horas ou ao fechar o navegador. Com **Manter conectado**, dura 30 dias, mas uma semana sem uso o encerra. Alguns navegadores guardam o login ao fechar se estiverem configurados para reabrir as abas.

Em **Minha conta**, **Onde sua conta está aberta** mostra cada navegador, com o IP e o último uso, e permite sair de um ou de todos os outros. Trocar a senha também tira os outros.

### A chave de cada tela

O cookie do login sozinho não abre a API nem a conexão ao vivo. Cada pedido precisa também da chave da tela que o fez:

1. Ao entrar, o navegador cria uma chave privada que não pode ser copiada dele. O painel guarda só a parte pública.
2. Cada tela, ao abrir, assina com ela um desafio que vale uma vez e recebe uma chave própria.
3. Essa chave fica só na memória da tela, vale 15 minutos e é trocada sozinha.

Quem copiar o cookie, ou chamar a API por fora, recebe o erro 401. Se o cookie era válido, a tentativa aparece no log do painel com o IP. Limpar os dados do site no navegador apaga a chave, e aí é preciso entrar de novo.

**Isso precisa de https**, ou do painel aberto no próprio computador. Em um endereço `http://` da rede, o navegador não cria a chave privada: cada tela ainda tem a chave dela, mas quem copiar o cookie consegue pedir uma.

A chave não substitui a senha: quem souber a sua senha consegue entrar. Contra isso, ligue a verificação em duas etapas.

### Equipe

Em **Equipe**, quem criou o painel convida outras pessoas e escolhe o que cada uma pode, em cada servidor ou projeto:

| Acesso | O que a pessoa faz |
|---|---|
| **Só ver** | Vê a situação, os logs, os problemas e os gráficos |
| **Ver e reiniciar** | Também inicia, para e reinicia, usa as ações do app e resolve problemas |
| **Tudo nos apps** | Também configura, sincroniza com o GitHub, coleta perfis, apaga logs e encerra processos |
| **Servidor inteiro** | Também usa o terminal, os arquivos, as variáveis e os bancos, e cria e remove projetos |

Use **Convidar pessoa**, escolha o acesso e mande o link gerado. O painel não envia email. O link serve uma vez, vale por 3 dias e não depende de quem o abre, então mande por uma conversa particular. A pessoa cria a própria senha e só vê o que você liberou: os outros projetos nem aparecem para ela.

- **Servidor inteiro** não existe para um projeto só. Quem abre um terminal ou grava um arquivo tem o poder do usuário do PMX na máquina toda. Dê só a quem você confiaria a senha do servidor.
- **Tudo nos apps** sincroniza o projeto, e isso roda o código que estiver no repositório. Quem também pode enviar código para ele consegue, por aí, executar comandos no servidor.
- Um acesso ao servidor vale para todos os projetos dele. Um projeto pode ter mais do que o servidor, nunca menos.
- Uma pasta do Git com apps de mais de um projeto só aparece, para sincronizar, a quem tem **Tudo nos apps** em todos eles.
- Quem vê um projeto também vê o nome do servidor e o consumo dele: CPU, memória e disco.
- Conectar e remover servidores, os avisos, os limites e a equipe são só de quem criou o painel.

Mudar o acesso ou remover a pessoa vale na hora, também nas telas que ela já tem abertas: os terminais que ela não pode mais usar são fechados. O que cada um faz fica em **Eventos › Feito pelo painel**, com o nome.

### Verificação em duas etapas

Com ela, entrar pede também um código de 6 dígitos do celular. Ligue em **Minha conta**: confirme a senha, leia o QR Code com o Google Authenticator, o Microsoft Authenticator ou outro parecido e digite o código que aparecer.

Guarde os 8 códigos de recuperação que aparecem no fim. Sem o celular, cada um deles entra uma vez, em **Estou sem o celular**.

A chave que gera os códigos fica no banco sem criptografia, porque o painel precisa dela para conferir. Proteja o banco e os backups dele.

### Perdi a senha ou o celular

No servidor do painel, dentro da pasta `web`:

```powershell
npm run reset-access -- voce@exemplo.com
```

O comando mostra uma senha nova, desliga a verificação em duas etapas e tira todos os navegadores da conta.

## Tokens

Se um token vazar, use **⋯ › Gerar outro token**, na linha do servidor: o antigo para de valer na hora.

## Atualizar

```powershell
npm install
npm run setup
```

Depois, reinicie o painel. Se o PMX dos computadores também foi atualizado, rode em cada um, sem parar os apps:

```powershell
pmx link --restart
```

Se o `pmx` avisar que o daemon é de outra versão, reinicie tudo. Os apps param por alguns segundos:

```powershell
pmx kill
pmx start all
```

---

Próximo: [Logs](logs.md)
