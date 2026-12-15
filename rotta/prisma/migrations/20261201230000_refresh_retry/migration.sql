-- Повтор на refresh в 60 с след изгубен отговор (SPEC инв. 36): пазим наследника на сменения токен.
ALTER TABLE "RefreshToken" ADD COLUMN "replacedById" UUID;
