-- Изтекъл абонамент: 12 месеца само четене, писмо 30 дни преди, после закриване (SPEC инв. 65); закриване 60 дни.
ALTER TABLE "Company" ADD COLUMN "closureCancelledAt" TIMESTAMP(3),
ADD COLUMN "expiryNoticeFor" TIMESTAMP(3);
