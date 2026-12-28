-- CreateTable
CREATE TABLE "MachineMetric" (
    "machineId" UUID NOT NULL,
    "at" TIMESTAMPTZ NOT NULL,
    "cpuAverage" DOUBLE PRECISION NOT NULL,
    "cpuMax" DOUBLE PRECISION NOT NULL,
    "memoryMax" BIGINT NOT NULL,
    "memoryTotal" BIGINT NOT NULL,
    "diskMax" DOUBLE PRECISION,

    CONSTRAINT "MachineMetric_pkey" PRIMARY KEY ("machineId","at")
);

-- CreateTable
CREATE TABLE "Uptime" (
    "appId" UUID NOT NULL,
    "at" TIMESTAMPTZ NOT NULL,
    "upSeconds" DOUBLE PRECISION NOT NULL,
    "downSeconds" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "Uptime_pkey" PRIMARY KEY ("appId","at")
);

-- CreateTable
CREATE TABLE "LimitRule" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "metric" TEXT NOT NULL,
    "max" DOUBLE PRECISION NOT NULL,
    "minutes" INTEGER NOT NULL,
    "machineId" UUID,
    "key" TEXT,

    CONSTRAINT "LimitRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MachineMetric_at_idx" ON "MachineMetric"("at");

-- CreateIndex
CREATE INDEX "Uptime_at_idx" ON "Uptime"("at");

-- CreateIndex
CREATE INDEX "LimitRule_userId_idx" ON "LimitRule"("userId");

-- AddForeignKey
ALTER TABLE "MachineMetric" ADD CONSTRAINT "MachineMetric_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Uptime" ADD CONSTRAINT "Uptime_appId_fkey" FOREIGN KEY ("appId") REFERENCES "App"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LimitRule" ADD CONSTRAINT "LimitRule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LimitRule" ADD CONSTRAINT "LimitRule_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

