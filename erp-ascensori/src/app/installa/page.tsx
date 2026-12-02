// „Installa l'app“ — публична страница (без вход): инструкциите трябват ПРЕДИ първия вход, на телефона на техника.
// Съдържанието е статично и не издава нищо.

import type { Metadata } from "next";
import Installa from "./Installa";

export const metadata: Metadata = {
  title: "Installa l'app — ERP Ascensori",
  description:
    "Come installare ERP Ascensori su iPhone, iPad, Android e computer: si apre a tutto schermo e funziona anche senza rete in sala macchine.",
  keywords: [
    "installa app",
    "ERP Ascensori",
    "gestionale ascensori",
    "app tecnico manutentore",
    "PWA",
    "Carbon Stealth",
  ],
};

export default function PaginaInstalla() {
  return <Installa />;
}
