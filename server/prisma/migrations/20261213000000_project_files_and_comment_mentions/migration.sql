
ALTER TABLE "comments"
ADD COLUMN "mentions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "project_files" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "uploader_id" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_files_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "project_files_storage_key_key"
ON "project_files"("storage_key");

CREATE INDEX "project_files_project_id_created_at_idx"
ON "project_files"("project_id", "created_at");

ALTER TABLE "project_files"
ADD CONSTRAINT "project_files_project_id_fkey"
FOREIGN KEY ("project_id") REFERENCES "projects"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "project_files"
ADD CONSTRAINT "project_files_uploader_id_fkey"
FOREIGN KEY ("uploader_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
