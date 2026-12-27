CREATE TABLE "Announcement" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "publishedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedBy" UUID NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),
    "archivedBy" UUID,
    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Announcement_archive_state" CHECK (("archivedAt" IS NULL) = ("archivedBy" IS NULL))
);

CREATE INDEX "Announcement_companyId_publishedAt_id_idx" ON "Announcement"("companyId", "publishedAt", "id");
CREATE UNIQUE INDEX "User_companyId_id_key" ON "User"("companyId", "id");
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_companyId_publishedBy_fkey"
    FOREIGN KEY ("companyId", "publishedBy") REFERENCES "User"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_companyId_archivedBy_fkey"
    FOREIGN KEY ("companyId", "archivedBy") REFERENCES "User"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
