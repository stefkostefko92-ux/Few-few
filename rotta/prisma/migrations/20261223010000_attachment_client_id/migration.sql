-- Идентификаторът на снимката в телефона (SPEC инв. 23): повторената заявка връща същия файл.
ALTER TABLE "Attachment" ADD COLUMN "clientId" UUID;
CREATE UNIQUE INDEX "Attachment_createdByDeviceId_clientId_key" ON "Attachment"("createdByDeviceId", "clientId");
