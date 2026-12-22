-- Nome da empresa/marca separado do nome da pessoa (saudação nunca chama a pessoa pela empresa)
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "companyName" TEXT;
