-- Os logins antigos não têm a chave do navegador: todos entram de novo uma vez.
DELETE FROM "Session";
ALTER TABLE "Session" ADD COLUMN "deviceKey" TEXT;
