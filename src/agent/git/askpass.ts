// O Git e o SSH rodam isto quando precisam perguntar algo e não há um terminal. Recebe a
// pergunta, repassa ao agente e escreve a resposta. Sem resposta, sai com erro, e eles desistem.

try {
  const reply = await fetch(process.env.PMX_ASK_URL!, { method: "POST", headers: { authorization: process.env.PMX_ASK_KEY! }, body: process.argv[2] ?? "" });
  if (reply.status !== 200) process.exit(1);
  process.stdout.write(`${await reply.text()}\n`);
} catch {
  process.exit(1);
}

export {};
