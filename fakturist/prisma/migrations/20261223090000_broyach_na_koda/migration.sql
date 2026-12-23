-- Кодът от приложението има свой брояч на грешките: верните пароли вече не пълнят общия (одит 3, №4).
ALTER TABLE "User" ADD COLUMN "failedCodes" INTEGER NOT NULL DEFAULT 0;
