import { SITE } from "@/lib/site";
import { TelLink } from "@/components/TelLink";

// Честно обозначаване (AI Act, чл. 50, пар. 4): текстът е писан с помощта на
// изкуствен интелект и още не е прегледан от човек. Показва се само докато
// reviewedAt е празно — щом редакторът прегледа урока и сложи датата, на
// мястото му стои „Проверено на …“.
export function AiAssistedNote({ className = "" }: { className?: string }) {
  return (
    <p className={`text-base text-slate-700 ${className}`}>
      Текстът е подготвен с помощта на изкуствен интелект по посочените източници. Видяхте грешка? Обадете ни се
      на <TelLink phone={SITE.contact.phone} className="link whitespace-nowrap" />.
    </p>
  );
}
