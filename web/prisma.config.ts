import fs from "node:fs";
import { defineConfig } from "prisma/config";

if (fs.existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Vazio só serve para o "prisma generate", que não usa o banco.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
