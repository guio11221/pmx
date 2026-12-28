import { hashPassword, randomSecret } from "./auth/secrets.ts";
import { loadConfig } from "./config.ts";
import { openDatabase } from "./database.ts";

// Para quem perdeu a senha ou o celular: só quem tem acesso ao servidor do painel consegue rodar.

const email = process.argv[2]?.trim().toLowerCase();
const db = openDatabase(loadConfig().databaseUrl);
try {
  const user = email ? await db.user.findUnique({ where: { email } }) : undefined;
  if (!user) throw new Error(email ? `Nenhuma conta com o email ${email}.` : "Informe o email da conta: npm run reset-access -- voce@exemplo.com");
  const password = randomSecret().slice(0, 20);
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password), twoFactorSecret: null, twoFactorStep: 0, recoveryHashes: [] } });
  await db.session.deleteMany({ where: { userId: user.id } });
  console.log(`Senha nova de ${user.email}: ${password}\nEntre com ela e troque em "Sua conta". A verificação em duas etapas foi desligada, e todos os navegadores saíram.`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
