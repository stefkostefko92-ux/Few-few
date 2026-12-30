#!/usr/bin/env python3
"""Петте най-стари статии (март 2026), преработени на 22.12.2026 — IT/EN/BG.

Одитът показа 95–230 думи на страница, остарели съвети („Google SGE“, <noscript> като SEO решение) и
недоказуеми числа („ROI 6-12 месеца“, „40+ модула“). Тук са с наш опит: ERP проектът, преработката
на началната, 3D сцените в marketing/blender. Числата са измерени в този продукт или са с линк към източник.

Обвивката (head, JSON-LD, меню, футър) е тази на generate-blog.py; тук са само съдържанието и двете дати.
Пуска се през веригата:  bash scripts/regen.sh generate-blog-revised
"""
import html
import importlib.util
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("blog", os.path.join(HERE, "generate-blog.py"))
blog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(blog)

MODIFIED = "2026-12-22T09:00:00+01:00"
MONTHS = {"it": "Marzo", "en": "March", "bg": "Март"}
UPDATED = {"it": "Aggiornato il 22 Dicembre 2026 &middot; pubblicato il {d} {m} 2026",
           "en": "Updated December 22, 2026 &middot; published {m} {d}, 2026",
           "bg": "Обновена на 22 Декември 2026 &middot; публикувана на {d} {m} 2026"}

CODE = ('<pre style="background:#050607;border:1px solid rgba(0,229,255,.18);padding:14px;overflow-x:auto;'
        'font-size:12px;line-height:1.6;margin:14px 0" tabindex="0"><code>{}</code></pre>')

LUA = {
    "it": CODE.format("""RegisterNetEvent('shop:buy', function(itemId)
  local src = source
  local item = Config.Items[itemId]          -- il prezzo sta sul server
  if not item then return end
  local pos = GetEntityCoords(GetPlayerPed(src))
  if #(pos - item.shop) &gt; 15.0 then return end -- troppo lontano dal negozio
  if not RateLimit(src, 'shop:buy') then return end
  Buy(src, item)                             -- addebito e oggetto insieme
end)"""),
    "en": CODE.format("""RegisterNetEvent('shop:buy', function(itemId)
  local src = source
  local item = Config.Items[itemId]          -- the price lives on the server
  if not item then return end
  local pos = GetEntityCoords(GetPlayerPed(src))
  if #(pos - item.shop) &gt; 15.0 then return end -- too far from the shop
  if not RateLimit(src, 'shop:buy') then return end
  Buy(src, item)                             -- charge and item together
end)"""),
    "bg": CODE.format("""RegisterNetEvent('shop:buy', function(itemId)
  local src = source
  local item = Config.Items[itemId]          -- цената е на сървъра
  if not item then return end
  local pos = GetEntityCoords(GetPlayerPed(src))
  if #(pos - item.shop) &gt; 15.0 then return end -- твърде далеч от магазина
  if not RateLimit(src, 'shop:buy') then return end
  Buy(src, item)                             -- плащане и предмет заедно
end)"""),
}

SQL = "<code>UPDATE accounts SET balance = balance - ? WHERE id = ? AND balance &gt;= ?</code>"

POSTS = [
dict(slug="erp-per-pmi", day=15, section="ERP", read=5, lang=dict(
 it=dict(
  title="ERP per PMI: quando serve, quanto costa, come iniziare",
  desc="ERP per PMI: cinque segnali che serve davvero, quando basta un gestionale, da cosa dipende il costo e come iniziare da un solo processo. Con un caso reale.",
  body="""<p>Un ERP serve a una PMI quando <strong>lo stesso dato viene scritto in pi&ugrave; posti</strong>: l'ordine in un foglio Excel, la giacenza in un altro programma, la fattura in un terzo. Se succede ogni giorno, paghi gi&agrave; il costo di non averlo, in ore perse a riscrivere e a cercare errori. Se invece un solo programma copre tutto il lavoro, oggi un ERP non ti serve.</p>
<h2>Cinque segnali che serve un ERP</h2>
<ul>
<li>Lo stesso ordine viene inserito due o tre volte, da persone diverse.</li>
<li>Per sapere a che punto &egrave; una commessa bisogna telefonare in officina.</li>
<li>Le giacenze del programma non coincidono con quelle dello scaffale.</li>
<li>Il margine di un prodotto si scopre a fine anno, non quando fai il prezzo.</li>
<li>Tutti vedono tutto, perch&eacute; i fogli condivisi non hanno permessi.</li>
</ul>
<p>Con uno o due di questi segnali spesso basta un gestionale pronto per la singola area. Con tre o pi&ugrave;, il problema &egrave; il passaggio dei dati tra le aree. La differenza &egrave; spiegata in <a href="/blog/erp-vs-gestionale/">ERP vs gestionale</a>.</p>
<h2>Un caso reale: un produttore di ascensori</h2>
<p>Abbiamo costruito un <a href="/case-study/erp-ascensori/">ERP su misura per un produttore italiano di ascensori</a> che lavorava con fogli di calcolo e programmi scollegati. Oggi un unico sistema segue la commessa dalla produzione al magazzino fino alla fattura. Tre scelte valgono per quasi tutte le PMI:</p>
<ul>
<li><strong>Partire dalla commessa.</strong> &Egrave; il dato che attraversa tutti i reparti: se &egrave; giusto quello, magazzino e fatture lo riutilizzano senza reinserirlo.</li>
<li><strong>Definire subito chi vede cosa.</strong> Qui i livelli di accesso sono sette, dall'operatore di reparto alla direzione.</li>
<li><strong>Chiedere poco a chi lavora in reparto.</strong> Se registrare l'avanzamento &egrave; scomodo, nessuno lo fa e i dati invecchiano.</li>
</ul>
<h2>Quanto costa un ERP per una PMI</h2>
<p>Un nostro <a href="/servizi/erp/">ERP su misura</a> parte da €5.000. Il prezzo sale con il numero di moduli, i dati da importare, i collegamenti con altri programmi e i livelli di accesso. Un ERP pronto costa meno all'inizio ma di solito ha un canone per utente: confronta le due strade su tre o cinque anni, non sul primo.</p>
<p>Per capire se conviene, fai il conto con i tuoi numeri: <strong>ore perse a settimana &times; costo orario &times; settimane lavorate</strong>. Esempio: 6 ore a €25 per 48 settimane fanno €7.200 l'anno. Se il risultato &egrave; molto pi&ugrave; basso del preventivo, aspetta.</p>
<h2>Come iniziare senza fermare l'azienda</h2>
<ol style="padding-left:20px">
<li>Scrivi il percorso di un ordine vero, dalla richiesta alla fattura, e segna dove il dato viene ricopiato.</li>
<li>Scegli un solo processo, quello che fa perdere pi&ugrave; tempo.</li>
<li>Pulisci i dati prima di importarli: codici doppi e clienti ripetuti entrano nel nuovo sistema insieme al resto.</li>
<li>Usa per un breve periodo il vecchio e il nuovo metodo insieme e confronta i risultati.</li>
<li>Aggiungi il modulo successivo solo quando il primo viene usato davvero.</li>
</ol>
<p>Se vuoi una prima cifra, prova il <a href="/strumenti/preventivo/">calcolatore di preventivo</a>; se vuoi ragionare sul tuo caso, <a href="/contatti/">raccontaci un ordine tipo</a>.</p>""",
  faqs=[
   ("Quanto costa un ERP per una PMI?", "Un nostro ERP su misura parte da €5.000. Il prezzo dipende da moduli, dati da importare, collegamenti con altri programmi e livelli di accesso. Le soluzioni pronte hanno di solito un canone per utente."),
   ("Meglio un ERP pronto o su misura?", "Pronto, se i tuoi processi sono standard e puoi adattarti al programma. Su misura, se il modo in cui lavori è ciò che ti distingue o se nessun prodotto copre il passaggio tra i reparti."),
   ("Si possono importare i dati da Excel?", "Sì. Prima conviene pulirli: codici doppi, clienti ripetuti e giacenze non verificate vanno corretti prima dell'importazione, non dopo."),
   ("Quanto tempo serve per avere un ERP?", "Dipende dai moduli. Consigliamo di partire da un solo processo, usarlo davvero e poi aggiungere gli altri. Tempi e fasi sono scritti nel preventivo."),
  ]),
 en=dict(
  title="ERP for small business: when, how much, how to start",
  desc="ERP for small and mid-sized companies: five signs you need one, when simpler software is enough, what drives the cost and how to start with one process.",
  body="""<p>A small company needs an ERP when <strong>the same piece of data is typed in more than one place</strong>: the order in a spreadsheet, the stock in another program, the invoice in a third. If that happens every day, you are already paying for not having one, in hours spent retyping and hunting for mistakes. If a single program covers all your work, you do not need an ERP today.</p>
<h2>Five signs you need an ERP</h2>
<ul>
<li>The same order is entered two or three times, by different people.</li>
<li>To find out where a job stands, someone has to phone the workshop.</li>
<li>The stock in the program does not match the stock on the shelf.</li>
<li>You learn a product's margin at year end, not when you set the price.</li>
<li>Everybody sees everything, because shared spreadsheets have no permissions.</li>
</ul>
<p>With one or two of these signs, ready-made software for that single area is often enough. With three or more, the problem is how data moves between areas. We explain the difference in <a href="/en/blog/erp-vs-gestionale/">ERP vs basic management software</a>.</p>
<h2>A real case: an elevator manufacturer</h2>
<p>We built a <a href="/en/case-studies/erp-ascensori/">custom ERP for an Italian elevator manufacturer</a> that worked with spreadsheets and disconnected programs. Today one system follows each job from production to the warehouse to the invoice. Three choices apply to almost any small manufacturer:</p>
<ul>
<li><strong>Start from the job order.</strong> It is the record that crosses every department: get that right and stock and invoices reuse it without retyping.</li>
<li><strong>Decide early who sees what.</strong> Here there are seven access levels, from the shop-floor operator to management.</li>
<li><strong>Ask little of the people on the shop floor.</strong> If logging progress is awkward, nobody does it and the data goes stale.</li>
</ul>
<h2>What an ERP costs a small business</h2>
<p>Our <a href="/en/services/erp/">custom ERP</a> starts at €5,000. The price grows with the number of modules, the data to import, the links to other programs and the access levels. A ready-made ERP costs less up front but usually carries a fee per user: compare the two over three to five years, not over the first one.</p>
<p>To see whether it pays off, use your own numbers: <strong>hours lost per week &times; hourly cost &times; weeks worked</strong>. Example: 6 hours at €25 over 48 weeks is €7,200 a year. If the result is far below the quote, wait.</p>
<h2>How to start without stopping the company</h2>
<ol style="padding-left:20px">
<li>Write down the path of one real order, from request to invoice, and mark every point where data is copied.</li>
<li>Pick a single process, the one that wastes the most time.</li>
<li>Clean the data before importing it: duplicate codes and repeated customers move into the new system with everything else.</li>
<li>Run the old and the new method side by side for a short time and compare the results.</li>
<li>Add the next module only once the first one is really used.</li>
</ol>
<p>For a first figure, try the <a href="/en/tools/quote-calculator/">cost calculator</a>; to talk through your case, <a href="/en/contact/">describe a typical order to us</a>.</p>""",
  faqs=[
   ("How much does an ERP cost for a small business?", "Our custom ERP starts at €5,000. The price depends on modules, data to import, links to other programs and access levels. Ready-made products usually charge a fee per user."),
   ("Is a ready-made or a custom ERP better?", "Ready-made, if your processes are standard and you can adapt to the program. Custom, if the way you work is what sets you apart or if no product covers the handover between departments."),
   ("Can we import our data from Excel?", "Yes. Clean it first: duplicate codes, repeated customers and unchecked stock levels should be corrected before the import, not after."),
   ("How long does an ERP take?", "It depends on the modules. We suggest starting with one process, using it for real and then adding the others. Timing and phases are written in the quote."),
  ]),
 bg=dict(
  title="ERP система за малка фирма: кога, цена, как се започва",
  desc="ERP система за малка и средна фирма: пет признака, че ви трябва, кога стига обикновен софтуер, от какво зависи цената и как се започва с един процес.",
  body="""<p>ERP система ви трябва, когато <strong>едни и същи данни се пишат на няколко места</strong>: поръчката в Excel, наличността в друга програма, фактурата в трета. Ако това става всеки ден, вече плащате, че я нямате – с часове за преписване и търсене на грешки. Ако една програма покрива цялата работа, днес ERP не ви трябва.</p>
<h2>Пет признака, че ви трябва ERP</h2>
<ul>
<li>Една и съща поръчка се въвежда два или три пъти от различни хора.</li>
<li>За да разберете докъде е стигнала поръчката, трябва да звъните в цеха.</li>
<li>Наличностите в програмата не съвпадат с тези на рафта.</li>
<li>Печалбата от даден продукт се вижда в края на годината, а не когато определяте цената.</li>
<li>Всеки вижда всичко, защото общите таблици нямат права за достъп.</li>
</ul>
<p>При един или два признака често стига готов софтуер само за тази област. При три и повече проблемът е как данните минават между отделите. Разликата обясняваме в <a href="/bg/blog/erp-vs-gestionale/">ERP срещу обикновен складов софтуер</a>.</p>
<h2>Реален случай: производител на асансьори</h2>
<p>Направихме <a href="/bg/keys-studii/erp-ascensori/">ERP по поръчка за италиански производител на асансьори</a>, който работеше с таблици и несвързани програми. Днес една система следи поръчката от производството през склада до фактурата. Три решения важат за почти всяка малка фирма:</p>
<ul>
<li><strong>Започнете от поръчката.</strong> Тя минава през всички отдели: ако е вярна, складът и фактурите я ползват, без да се въвежда пак.</li>
<li><strong>Решете рано кой какво вижда.</strong> Тук нивата на достъп са седем – от работника в цеха до ръководството.</li>
<li><strong>Искайте малко от хората в цеха.</strong> Ако отбелязването е неудобно, никой не го прави и данните остаряват.</li>
</ul>
<h2>Колко струва ERP система</h2>
<p>Нашата <a href="/bg/uslugi/erp/">ERP система по поръчка</a> започва от €5000. Цената расте с броя на модулите, данните за прехвърляне, връзките с други програми и нивата на достъп. Готовата ERP система е по-евтина в началото, но обикновено се плаща такса на потребител: сравнете двата варианта за три до пет години, не само за първата.</p>
<p>За да видите дали си струва, сметнете с вашите числа: <strong>изгубени часове на седмица &times; цена на часа &times; работни седмици</strong>. Пример: 6 часа по €15 за 48 седмици са €4320 на година. Ако сумата е много под офертата, изчакайте.</p>
<h2>Как да започнете, без да спирате работа</h2>
<ol style="padding-left:20px">
<li>Опишете пътя на една истинска поръчка – от запитването до фактурата – и отбележете къде данните се преписват.</li>
<li>Изберете само един процес, този, който губи най-много време.</li>
<li>Изчистете данните, преди да ги прехвърлите: двойните кодове и повторените клиенти влизат в новата система заедно с всичко останало.</li>
<li>За кратко работете по стария и новия начин едновременно и сравнете резултатите.</li>
<li>Добавете следващия модул едва когато първият наистина се ползва.</li>
</ol>
<p>За първа ориентация пробвайте <a href="/bg/instrumenti/kalkulator-oferta/">калкулатора за цена</a>, а за вашия случай <a href="/bg/kontakti/">ни опишете една типична поръчка</a>.</p>""",
  faqs=[
   ("Колко струва ERP система за малка фирма?", "Нашата ERP система по поръчка започва от €5000. Цената зависи от модулите, данните за прехвърляне, връзките с други програми и нивата на достъп. Готовите продукти обикновено имат такса на потребител."),
   ("Готова ERP система или по поръчка?", "Готова, ако процесите ви са стандартни и можете да се нагодите към програмата. По поръчка, ако начинът ви на работа е вашето предимство или ако никой продукт не покрива предаването между отделите."),
   ("Може ли да прехвърлим данните от Excel?", "Да. Първо ги изчистете: двойните кодове, повторените клиенти и непроверените наличности се оправят преди прехвърлянето, не след него."),
   ("За колко време се прави ERP система?", "Зависи от модулите. Съветваме да започнете с един процес, да го ползвате наистина и после да добавяте другите. Сроковете и етапите са записани в офертата."),
  ]),
 )),

dict(slug="aeo-guida-completa", day=25, section="SEO", read=6, lang=dict(
 it=dict(
  title="Come comparire su ChatGPT: guida a SEO, GEO e AEO",
  desc="Come farsi citare da ChatGPT, Perplexity, Claude e Google AI: differenza tra SEO, GEO e AEO, quali crawler contano, cosa non serve e come misurare.",
  body="""<p>Per comparire nelle risposte di ChatGPT, Perplexity, Claude e Google una pagina deve essere <strong>raggiungibile dai loro crawler, leggibile senza JavaScript e utile pi&ugrave; delle altre</strong> sullo stesso tema. Non esiste un file o un codice che garantisca la citazione, e chi la promette non pu&ograve; mantenerla.</p>
<h2>Differenza tra SEO, GEO e AEO</h2>
<ul>
<li><strong>SEO</strong>: farsi trovare nei risultati dei motori di ricerca.</li>
<li><strong>GEO</strong> (generative engine optimization): essere citati nelle risposte scritte da un'AI.</li>
<li><strong>AEO</strong> (answer engine optimization): essere la risposta diretta a una domanda.</li>
</ul>
<p>Per Google sono lo stesso lavoro: la sua <a href="https://developers.google.com/search/docs/fundamentals/ai-optimization-guide" rel="noopener">guida ufficiale</a> dice che ottimizzare per la ricerca generativa &egrave; ancora SEO. AI Overviews e AI Mode partono dallo stesso indice dei risultati normali.</p>
<h2>Quali crawler contano</h2>
<div class="ctbl"><table><thead><tr><th>Dove vuoi comparire</th><th>Crawler da non bloccare</th><th>Solo addestramento</th></tr></thead><tbody>
<tr><td>Google, AI Overviews, AI Mode</td><td>Googlebot</td><td>Google-Extended</td></tr>
<tr><td>ChatGPT</td><td>OAI-SearchBot</td><td>GPTBot</td></tr>
<tr><td>Claude</td><td>Claude-SearchBot</td><td>ClaudeBot</td></tr>
<tr><td>Perplexity</td><td>PerplexityBot</td><td>&ndash;</td></tr>
<tr><td>Copilot</td><td>Bingbot</td><td>&ndash;</td></tr>
</tbody></table></div>
<p>L'errore pi&ugrave; comune &egrave; confondere le due colonne: chi blocca GPTBot non sparisce da ChatGPT, chi blocca OAI-SearchBot s&igrave;. Le regole sono pubblicate da <a href="https://developers.openai.com/api/docs/bots" rel="noopener">OpenAI</a>, <a href="https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler" rel="noopener">Anthropic</a> e <a href="https://docs.perplexity.ai/docs/resources/perplexity-crawlers" rel="noopener">Perplexity</a>.</p>
<h2>Il problema che abbiamo trovato sul nostro sito</h2>
<p>Fino all'ultimo redesign la nostra pagina iniziale era un'app React. Aperta senza JavaScript, conteneva <strong>213 caratteri di testo</strong>: molti crawler AI vedevano una pagina quasi vuota. Ora il server invia il testo gi&agrave; pronto, oltre 12.000 caratteri, uguale a quello che vede chi visita il sito. Come lo abbiamo fatto &egrave; in <a href="/blog/react-seo-2026/">React e SEO</a>. Per controllare il tuo sito, apri "Visualizza sorgente pagina" e cerca una frase del testo: se non c'&egrave;, molte AI non la leggono.</p>
<h2>Cosa non serve</h2>
<ul>
<li><strong>llms.txt per Google</strong>: Google dichiara che non lo usa. Noi lo teniamo perch&eacute; costa poco e pu&ograve; servire ad altri sistemi.</li>
<li><strong>Spezzare il testo in blocchi "per l'AI"</strong> o riscriverlo con formule speciali.</li>
<li><strong>FAQ nel markup per avere pi&ugrave; spazio su Google</strong>: dal 7 maggio 2026 quei risultati non vengono pi&ugrave; mostrati. Le domande restano utili a chi legge.</li>
</ul>
<h2>Cosa fare, in ordine</h2>
<ol style="padding-left:20px">
<li>Controlla che robots.txt e il firewall lascino passare i crawler di ricerca.</li>
<li>Metti nel codice HTML il testo, i prezzi e i contatti, non solo nelle immagini.</li>
<li>Rispondi alla domanda nelle prime righe, poi spiega.</li>
<li>Scrivi ci&ograve; che solo tu sai: prezzi veri, misure, casi seguiti, errori fatti.</li>
<li>Indica autore, data di aggiornamento e fonti.</li>
<li>Usa <a href="/blog/schema-markup-guida/">dati strutturati</a> che corrispondono al testo visibile.</li>
</ol>
<h2>Come misurare</h2>
<p>In Search Console il <a href="https://support.google.com/webmasters/answer/16984139" rel="noopener">rapporto sulla ricerca generativa</a> mostra quante volte le tue pagine compaiono in AI Overviews e AI Mode, senza i clic. Le visite da ChatGPT arrivano di solito con <code>utm_source=chatgpt.com</code>. Guarda la tendenza, non il singolo giorno: le risposte cambiano da una volta all'altra.</p>
<p>Vuoi sapere a che punto &egrave; il tuo sito? Usa l'<a href="/test/">analisi gratuita</a> oppure guarda il <a href="/servizi/seo/">servizio SEO e GEO</a>.</p>""",
  faqs=[
   ("Come faccio a essere citato da ChatGPT?", "Lascia passare OAI-SearchBot in robots.txt, metti il testo nel codice HTML senza dipendere da JavaScript e pubblica informazioni proprie: prezzi, misure, casi reali. La citazione resta una scelta del sistema."),
   ("Che differenza c'è tra SEO e GEO?", "La SEO punta ai risultati di ricerca, la GEO alle citazioni nelle risposte scritte da un'AI. La base tecnica è la stessa: pagine raggiungibili, chiare e utili."),
   ("Serve il file llms.txt?", "Per Google no: dichiara di non usarlo. Può essere letto da altri sistemi, quindi non fa danni, ma non sostituisce una pagina ben fatta."),
   ("Si può garantire la presenza nelle risposte AI?", "No. Le risposte cambiano da utente a utente e da un giorno all'altro. Si può migliorare la probabilità e misurare la tendenza."),
  ]),
 en=dict(
  title="How to get cited by ChatGPT: SEO vs GEO vs AEO",
  desc="How to get your website cited by ChatGPT, Perplexity, Claude and Google AI: SEO vs GEO vs AEO, which crawlers matter, what you can skip and how to measure.",
  body="""<p>To show up in answers from ChatGPT, Perplexity, Claude and Google, a page must be <strong>reachable by their crawlers, readable without JavaScript and more useful than the others</strong> on the same topic. No file or markup guarantees a citation, and nobody who promises one can keep that promise.</p>
<h2>SEO vs GEO vs AEO</h2>
<ul>
<li><strong>SEO</strong>: being found in search engine results.</li>
<li><strong>GEO</strong> (generative engine optimization): being cited in answers written by an AI.</li>
<li><strong>AEO</strong> (answer engine optimization): being the direct answer to a question.</li>
</ul>
<p>For Google they are the same work: its <a href="https://developers.google.com/search/docs/fundamentals/ai-optimization-guide" rel="noopener">official guide</a> says that optimizing for generative search is still SEO. AI Overviews and AI Mode draw on the same index as ordinary results.</p>
<h2>Which crawlers matter</h2>
<div class="ctbl"><table><thead><tr><th>Where you want to appear</th><th>Crawler you must not block</th><th>Training only</th></tr></thead><tbody>
<tr><td>Google, AI Overviews, AI Mode</td><td>Googlebot</td><td>Google-Extended</td></tr>
<tr><td>ChatGPT</td><td>OAI-SearchBot</td><td>GPTBot</td></tr>
<tr><td>Claude</td><td>Claude-SearchBot</td><td>ClaudeBot</td></tr>
<tr><td>Perplexity</td><td>PerplexityBot</td><td>&ndash;</td></tr>
<tr><td>Copilot</td><td>Bingbot</td><td>&ndash;</td></tr>
</tbody></table></div>
<p>The most common mistake is mixing up the two columns: blocking GPTBot does not remove you from ChatGPT, blocking OAI-SearchBot does. The rules are published by <a href="https://developers.openai.com/api/docs/bots" rel="noopener">OpenAI</a>, <a href="https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler" rel="noopener">Anthropic</a> and <a href="https://docs.perplexity.ai/docs/resources/perplexity-crawlers" rel="noopener">Perplexity</a>.</p>
<h2>The problem we found on our own site</h2>
<p>Until our latest redesign the homepage was a React app. Opened without JavaScript, it held <strong>213 characters of text</strong>: many AI crawlers saw an almost empty page. Now the server sends the finished text, more than 12,000 characters, the same a visitor sees. How we did it is in <a href="/en/blog/react-seo-2026/">React SEO</a>. To check your own site, open "View page source" and search for a sentence from the page: if it is missing, many AI systems never read it.</p>
<h2>What you can skip</h2>
<ul>
<li><strong>llms.txt for Google</strong>: Google says it does not use it. We keep one because it is cheap and may help other systems.</li>
<li><strong>Cutting text into chunks "for AI"</strong> or rewriting it with special phrasing.</li>
<li><strong>FAQ markup to win more space on Google</strong>: since 7 May 2026 those results are no longer shown. The questions are still useful to readers.</li>
</ul>
<h2>What to do, in order</h2>
<ol style="padding-left:20px">
<li>Check that robots.txt and your firewall let the search crawlers through.</li>
<li>Put text, prices and contacts in the HTML, not only in images.</li>
<li>Answer the question in the first lines, then explain.</li>
<li>Write what only you know: real prices, measurements, cases you handled, mistakes you made.</li>
<li>Show the author, the update date and your sources.</li>
<li>Use <a href="/en/blog/schema-markup-guida/">structured data</a> that matches the visible text.</li>
</ol>
<h2>How to measure it</h2>
<p>In Search Console, the <a href="https://support.google.com/webmasters/answer/16984139" rel="noopener">generative AI report</a> shows how often your pages appear in AI Overviews and AI Mode, without clicks. Visits from ChatGPT usually arrive with <code>utm_source=chatgpt.com</code>. Watch the trend, not a single day: answers change from one run to the next.</p>
<p>Want to know where your site stands? Use the <a href="/en/test/">free analysis</a> or see our <a href="/en/services/seo/">SEO and GEO service</a>.</p>""",
  faqs=[
   ("How do I get my website cited by ChatGPT?", "Let OAI-SearchBot through in robots.txt, put your text in the HTML without relying on JavaScript and publish information of your own: prices, measurements, real cases. Whether you are cited is still up to the system."),
   ("What is the difference between SEO and GEO?", "SEO aims at search results, GEO at citations in answers written by an AI. The technical base is the same: pages that are reachable, clear and useful."),
   ("Do I need an llms.txt file?", "Not for Google, which says it does not use it. Other systems may read it, so it does no harm, but it does not replace a well-made page."),
   ("Can anyone guarantee a place in AI answers?", "No. Answers change from user to user and from day to day. You can improve the odds and measure the trend."),
  ]),
 bg=dict(
  title="Как да ви цитира ChatGPT: SEO, GEO и AEO",
  desc="Как сайтът ви да попадне в отговорите на ChatGPT, Perplexity, Claude и Google AI: разликата между SEO, GEO и AEO, кои ботове са важни и какво е излишно.",
  body="""<p>За да попадне в отговорите на ChatGPT, Perplexity, Claude и Google, една страница трябва да е <strong>достъпна за техните ботове, четима без JavaScript и по-полезна от другите</strong> по същата тема. Няма файл или код, който гарантира цитиране, и който го обещава, не може да го изпълни.</p>
<h2>Разлика между SEO, GEO и AEO</h2>
<ul>
<li><strong>SEO</strong>: да ви намират в резултатите на търсачките.</li>
<li><strong>GEO</strong> (generative engine optimization): да ви цитират в отговорите, които пише изкуствен интелект.</li>
<li><strong>AEO</strong> (answer engine optimization): да сте прекият отговор на въпрос.</li>
</ul>
<p>За Google това е една и съща работа: <a href="https://developers.google.com/search/docs/fundamentals/ai-optimization-guide" rel="noopener">официалното ръководство</a> казва, че оптимизацията за генеративно търсене си остава SEO. AI Overviews и AI Mode ползват същия индекс като обикновените резултати.</p>
<h2>Кои ботове са важни</h2>
<div class="ctbl"><table><thead><tr><th>Къде искате да се показвате</th><th>Бот, който не бива да спирате</th><th>Само за обучение</th></tr></thead><tbody>
<tr><td>Google, AI Overviews, AI Mode</td><td>Googlebot</td><td>Google-Extended</td></tr>
<tr><td>ChatGPT</td><td>OAI-SearchBot</td><td>GPTBot</td></tr>
<tr><td>Claude</td><td>Claude-SearchBot</td><td>ClaudeBot</td></tr>
<tr><td>Perplexity</td><td>PerplexityBot</td><td>&ndash;</td></tr>
<tr><td>Copilot</td><td>Bingbot</td><td>&ndash;</td></tr>
</tbody></table></div>
<p>Най-честата грешка е да се объркат двете колони: ако спрете GPTBot, не изчезвате от ChatGPT, но ако спрете OAI-SearchBot – да. Правилата са публикувани от <a href="https://developers.openai.com/api/docs/bots" rel="noopener">OpenAI</a>, <a href="https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler" rel="noopener">Anthropic</a> и <a href="https://docs.perplexity.ai/docs/resources/perplexity-crawlers" rel="noopener">Perplexity</a>.</p>
<h2>Какво открихме на нашия сайт</h2>
<p>До последния редизайн началната ни страница беше React приложение. Отворена без JavaScript, тя имаше <strong>213 знака текст</strong>: много AI ботове виждаха почти празна страница. Сега сървърът праща готовия текст, над 12 000 знака – същия, който вижда посетителят. Как го направихме, е в <a href="/bg/blog/react-seo-2026/">React и SEO</a>. За да проверите вашия сайт, отворете „Преглед на изходния код“ и потърсете изречение от страницата: ако го няма, много AI системи не го четат.</p>
<h2>Какво е излишно</h2>
<ul>
<li><strong>llms.txt за Google</strong>: Google казва, че не го ползва. Ние го държим, защото е евтин и може да послужи на други системи.</li>
<li><strong>Накъсване на текста „за изкуствения интелект“</strong> или пренаписване със специални фрази.</li>
<li><strong>FAQ код за повече място в Google</strong>: от 7 май 2026 г. тези резултати вече не се показват. Въпросите остават полезни за читателя.</li>
</ul>
<h2>Какво да направите, по ред</h2>
<ol style="padding-left:20px">
<li>Проверете дали robots.txt и защитната стена пускат ботовете за търсене.</li>
<li>Сложете текста, цените и контактите в HTML кода, не само в снимки.</li>
<li>Отговорете на въпроса в първите редове, после обяснете.</li>
<li>Пишете това, което само вие знаете: реални цени, измервания, ваши случаи, допуснати грешки.</li>
<li>Посочете автор, дата на обновяване и източници.</li>
<li>Ползвайте <a href="/bg/blog/schema-markup-guida/">структурирани данни</a>, които съвпадат с видимия текст.</li>
</ol>
<h2>Как се измерва</h2>
<p>В Search Console <a href="https://support.google.com/webmasters/answer/16984139" rel="noopener">отчетът за генеративното търсене</a> показва колко пъти страниците ви се появяват в AI Overviews и AI Mode, без кликовете. Посещенията от ChatGPT обикновено идват с <code>utm_source=chatgpt.com</code>. Гледайте тенденцията, не отделния ден: отговорите се менят всеки път.</p>
<p>Искате да знаете докъде е вашият сайт? Пуснете <a href="/bg/test/">безплатния анализ</a> или вижте <a href="/bg/uslugi/seo/">услугата SEO и GEO</a>.</p>""",
  faqs=[
   ("Как сайтът ми да бъде цитиран от ChatGPT?", "Пуснете OAI-SearchBot в robots.txt, сложете текста в HTML кода, без да зависи от JavaScript, и публикувайте собствена информация: цени, измервания, реални случаи. Дали ще ви цитира, решава системата."),
   ("Каква е разликата между SEO и GEO?", "SEO цели резултатите в търсачките, а GEO – цитирането в отговори, написани от изкуствен интелект. Техническата основа е една: достъпни, ясни и полезни страници."),
   ("Трябва ли ми файл llms.txt?", "За Google – не: казва, че не го ползва. Други системи може да го четат, затова не вреди, но не замества добре направената страница."),
   ("Може ли някой да гарантира място в AI отговорите?", "Не. Отговорите се менят според човека и деня. Може да се увеличи вероятността и да се следи тенденцията."),
  ]),
 )),

dict(slug="react-seo-2026", day=28, section="SEO", read=6, lang=dict(
 it=dict(
  title="React e SEO: come farsi leggere da Google e dalle AI",
  desc="React e SEO spiegati con un caso reale: da 213 a oltre 12.000 caratteri leggibili senza JavaScript. Quando usare prerendering, SSG o SSR e 7 controlli.",
  body="""<p>Un sito React che costruisce la pagina solo nel browser invia un HTML quasi vuoto. Google esegue JavaScript in un secondo passaggio, <strong>molti crawler AI non lo eseguono affatto</strong>. La soluzione &egrave; far arrivare il testo gi&agrave; nel primo HTML: con generazione statica, rendering sul server o prerendering. Riscrivere il sito di solito non serve.</p>
<h2>Caso reale: questo sito</h2>
<p>Per tutto il 2026 la pagina iniziale di carbonstealth.eu &egrave; stata un'app React costruita con Vite. Un controllo senza JavaScript ha trovato <strong>213 caratteri di testo</strong>. Invece di riscriverla subito, abbiamo aggiunto un passaggio dopo la build:</p>
<ol style="padding-left:20px">
<li>uno script apre l'app finita in un vero Chromium e scorre fino in fondo;</li>
<li>salva testo, titoli, link e immagini nell'<code>index.html</code>, senza stili e animazioni;</li>
<li>si ferma con un errore se il testo &egrave; sotto 8.000 caratteri o se l'H1 non &egrave; quello atteso.</li>
</ol>
<p>Risultato: oltre <strong>12.000 caratteri</strong> leggibili senza JavaScript. Il contenuto &egrave; lo stesso che vede il visitatore, quindi non &egrave; cloaking. Il terzo punto &egrave; il pi&ugrave; importante: senza quel controllo, una build difettosa pubblicherebbe di nuovo una pagina vuota e nessuno se ne accorgerebbe.</p>
<p>Con il redesign successivo anche la pagina iniziale &egrave; diventata HTML statico, come le altre pagine del sito, oltre quattrocento. Il prerendering ha risolto il problema subito; la riscrittura &egrave; arrivata quando serviva comunque un nuovo aspetto. Un articolo o un listino non ha bisogno di un framework nel browser.</p>
<h2>Quale soluzione scegliere</h2>
<div class="ctbl"><table><thead><tr><th>Situazione</th><th>Soluzione</th></tr></thead><tbody>
<tr><td>Contenuti che cambiano di rado: sito aziendale, blog</td><td>Generazione statica (SSG) con Next.js o Astro</td></tr>
<tr><td>Contenuti che cambiano a ogni richiesta: cataloghi, annunci</td><td>Rendering sul server (SSR)</td></tr>
<tr><td>App React gi&agrave; esistente con poche pagine pubbliche</td><td>Prerendering dopo la build</td></tr>
<tr><td>Area riservata dietro login</td><td>Rendering nel browser: non deve essere indicizzata</td></tr>
</tbody></table></div>
<h2>Sette controlli da fare oggi</h2>
<ul>
<li>"Visualizza sorgente pagina" contiene il testo principale.</li>
<li>Titolo, descrizione e canonical sono nel primo HTML e diversi per ogni pagina.</li>
<li>I link sono veri <code>&lt;a href&gt;</code>, non un <code>onClick</code> su un div.</li>
<li>Una pagina inesistente risponde 404, non 200 con la home.</li>
<li>I dati strutturati dicono le stesse cose del testo visibile.</li>
<li>La sitemap elenca solo pagine indicizzabili, con date vere.</li>
<li>I <a href="/blog/core-web-vitals-guida/">Core Web Vitals</a> sono nei limiti: LCP entro 2,5 secondi, INP entro 200 millisecondi, CLS entro 0,1 (<a href="https://web.dev/articles/vitals" rel="noopener">fonte</a>).</li>
</ul>
<h2>Due errori frequenti</h2>
<p><strong>Affidarsi al tag &lt;noscript&gt;.</strong> Diventa una seconda versione della pagina, che nessuno aggiorna. Meglio un solo contenuto, generato dalla stessa app. <strong>Aggiungere i meta tag solo con JavaScript.</strong> Chi non esegue gli script, comprese le anteprime dei social, vede il titolo generico. Le regole di Google sono nella <a href="https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics" rel="noopener">documentazione su JavaScript e SEO</a>.</p>
<p>Hai un sito React che non si trova? Prova l'<a href="/test/">analisi gratuita</a> o guarda come lavoriamo sui <a href="/servizi/sviluppo-siti-web/">siti web</a>.</p>""",
  faqs=[
   ("Google indicizza i siti React?", "Sì, ma esegue JavaScript in un secondo passaggio. Se il testo è già nel primo HTML, l'indicizzazione non dipende da quel passaggio."),
   ("Meglio React o Next.js per la SEO?", "Next.js è basato su React e genera l'HTML sul server o in fase di build, quindi parte avvantaggiato. Un'app React esistente può ottenere lo stesso risultato con il prerendering."),
   ("Le AI leggono i siti fatti in JavaScript?", "Molti crawler AI leggono solo l'HTML iniziale. Se il testo compare dopo l'esecuzione degli script, per loro la pagina è vuota."),
   ("Devo riscrivere il mio sito React?", "Di solito no. Per poche pagine pubbliche basta il prerendering dopo la build. Conviene riscrivere solo se le pagine sono molte e cambiano spesso."),
  ]),
 en=dict(
  title="React SEO best practices: a real case, not theory",
  desc="React SEO best practices from a real case: from 213 to more than 12,000 characters readable without JavaScript. Prerendering vs SSG vs SSR and 7 checks.",
  body="""<p>A React site that builds the page only in the browser sends almost empty HTML. Google runs JavaScript in a second pass, and <strong>many AI crawlers do not run it at all</strong>. The fix is to have the text in the first HTML response: static generation, server rendering or prerendering. You usually do not need to rewrite the site.</p>
<h2>A real case: this website</h2>
<p>Throughout 2026 the carbonstealth.eu homepage was a React app built with Vite. A check without JavaScript found <strong>213 characters of text</strong>. Instead of rewriting it right away, we added one step after the build:</p>
<ol style="padding-left:20px">
<li>a script opens the finished app in a real Chromium and scrolls to the bottom;</li>
<li>it saves text, headings, links and images into <code>index.html</code>, without styles and animations;</li>
<li>it stops with an error if the text is under 8,000 characters or the H1 is not the expected one.</li>
</ol>
<p>The result is more than <strong>12,000 characters</strong> readable without JavaScript. The content is the same a visitor sees, so it is not cloaking. The third point matters most: without that check, a faulty build would publish an empty page again and nobody would notice.</p>
<p>With the redesign that followed, the homepage became static HTML too, like the other four hundred and more pages of the site. Prerendering fixed the problem at once; the rewrite came when we needed a new look anyway. An article or a price list does not need a framework in the browser.</p>
<h2>Which solution to choose</h2>
<div class="ctbl"><table><thead><tr><th>Situation</th><th>Solution</th></tr></thead><tbody>
<tr><td>Content that rarely changes: company site, blog</td><td>Static generation (SSG) with Next.js or Astro</td></tr>
<tr><td>Content that changes on every request: catalogues, listings</td><td>Server-side rendering (SSR)</td></tr>
<tr><td>An existing React app with a few public pages</td><td>Prerendering after the build</td></tr>
<tr><td>A private area behind a login</td><td>Browser rendering: it should not be indexed</td></tr>
</tbody></table></div>
<h2>Seven checks you can do today</h2>
<ul>
<li>"View page source" contains the main text.</li>
<li>Title, description and canonical are in the first HTML and differ on every page.</li>
<li>Links are real <code>&lt;a href&gt;</code> elements, not an <code>onClick</code> on a div.</li>
<li>A missing page returns 404, not 200 with the homepage.</li>
<li>Structured data says the same as the visible text.</li>
<li>The sitemap lists only indexable pages, with real dates.</li>
<li><a href="/en/blog/core-web-vitals-guida/">Core Web Vitals</a> are within limits: LCP up to 2.5 seconds, INP up to 200 milliseconds, CLS up to 0.1 (<a href="https://web.dev/articles/vitals" rel="noopener">source</a>).</li>
</ul>
<h2>Two common mistakes</h2>
<p><strong>Relying on the &lt;noscript&gt; tag.</strong> It becomes a second version of the page that nobody updates. One set of content, generated by the same app, is better. <strong>Adding meta tags only with JavaScript.</strong> Anything that does not run scripts, social previews included, sees the generic title. Google's rules are in its <a href="https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics" rel="noopener">JavaScript SEO documentation</a>.</p>
<p>Got a React site nobody finds? Try the <a href="/en/test/">free analysis</a> or see how we build <a href="/en/services/web-development/">websites</a>.</p>""",
  faqs=[
   ("Does Google index React websites?", "Yes, but it runs JavaScript in a second pass. If the text is already in the first HTML, indexing does not depend on that pass."),
   ("Is React or Next.js better for SEO?", "Next.js is built on React and produces HTML on the server or at build time, so it starts ahead. An existing React app can reach the same result with prerendering."),
   ("Can AI systems read JavaScript websites?", "Many AI crawlers read only the initial HTML. If the text appears after scripts run, the page is empty for them."),
   ("Do I have to rewrite my React site?", "Usually not. For a few public pages, prerendering after the build is enough. A rewrite makes sense only when there are many pages that change often."),
  ]),
 bg=dict(
  title="React и SEO: как да ви четат Google и AI ботовете",
  desc="React и SEO с реален случай: от 213 до над 12 000 знака, четими без JavaScript. Кога prerendering, кога SSG или SSR и 7 проверки за вашия сайт.",
  body="""<p>React сайт, който сглобява страницата само в браузъра, праща почти празен HTML. Google изпълнява JavaScript на втори етап, а <strong>много AI ботове изобщо не го изпълняват</strong>. Решението е текстът да идва още в първия HTML: чрез статично генериране, рендериране на сървъра или prerendering. Обикновено не е нужно сайтът да се пренаписва.</p>
<h2>Реален случай: този сайт</h2>
<p>През 2026 г. началната страница на carbonstealth.eu беше React приложение, направено с Vite. Проверка без JavaScript намери <strong>213 знака текст</strong>. Вместо веднага да я пренаписваме, добавихме една стъпка след билда:</p>
<ol style="padding-left:20px">
<li>скрипт отваря готовото приложение в истински Chromium и превърта докрай;</li>
<li>записва текста, заглавията, връзките и снимките в <code>index.html</code>, без стилове и анимации;</li>
<li>спира с грешка, ако текстът е под 8000 знака или H1 не е очакваният.</li>
</ol>
<p>Резултатът е над <strong>12 000 знака</strong>, четими без JavaScript. Съдържанието е същото, което вижда посетителят, затова не е измама към търсачките (cloaking). Третата точка е най-важна: без тази проверка повреден билд пак би публикувал празна страница и никой нямаше да забележи.</p>
<p>При следващия редизайн и началната страница стана статичен HTML, както останалите над четиристотин страници на сайта. Prerendering реши проблема веднага, а пренаписването дойде, когато така или иначе сменяхме вида. Статия или ценоразпис нямат нужда от фреймуърк в браузъра.</p>
<h2>Кое решение да изберете</h2>
<div class="ctbl"><table><thead><tr><th>Положение</th><th>Решение</th></tr></thead><tbody>
<tr><td>Съдържание, което рядко се мени: фирмен сайт, блог</td><td>Статично генериране (SSG) с Next.js или Astro</td></tr>
<tr><td>Съдържание, което се мени при всяка заявка: каталози, обяви</td><td>Рендериране на сървъра (SSR)</td></tr>
<tr><td>Готово React приложение с малко публични страници</td><td>Prerendering след билда</td></tr>
<tr><td>Личен профил зад вход</td><td>Рендериране в браузъра: не бива да се индексира</td></tr>
</tbody></table></div>
<h2>Седем проверки за днес</h2>
<ul>
<li>„Преглед на изходния код“ съдържа основния текст.</li>
<li>Заглавието, описанието и canonical са в първия HTML и са различни за всяка страница.</li>
<li>Връзките са истински <code>&lt;a href&gt;</code>, а не <code>onClick</code> върху div.</li>
<li>Несъществуваща страница връща 404, а не 200 с началната.</li>
<li>Структурираните данни казват същото като видимия текст.</li>
<li>Картата на сайта съдържа само страници за индексиране, с верни дати.</li>
<li><a href="/bg/blog/core-web-vitals-guida/">Core Web Vitals</a> са в границите: LCP до 2,5 секунди, INP до 200 милисекунди, CLS до 0,1 (<a href="https://web.dev/articles/vitals" rel="noopener">източник</a>).</li>
</ul>
<h2>Две чести грешки</h2>
<p><strong>Разчитане на тага &lt;noscript&gt;.</strong> Той става втора версия на страницата, която никой не обновява. По-добре едно съдържание, създадено от същото приложение. <strong>Мета тагове само чрез JavaScript.</strong> Всичко, което не изпълнява скриптове, включително прегледите в социалните мрежи, вижда общото заглавие. Правилата на Google са в <a href="https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics" rel="noopener">документацията за JavaScript и SEO</a>.</p>
<p>Имате React сайт, който не се намира? Пуснете <a href="/bg/test/">безплатния анализ</a> или вижте как правим <a href="/bg/uslugi/web-razrabotka/">сайтове</a>.</p>""",
  faqs=[
   ("Индексира ли Google сайтове с React?", "Да, но изпълнява JavaScript на втори етап. Ако текстът вече е в първия HTML, индексирането не зависи от този етап."),
   ("React или Next.js е по-добър за SEO?", "Next.js е върху React и създава HTML на сървъра или при билда, затова започва с предимство. Готово React приложение може да стигне същото с prerendering."),
   ("Четат ли AI системите сайтове с JavaScript?", "Много AI ботове четат само първоначалния HTML. Ако текстът се появява след скриптовете, за тях страницата е празна."),
   ("Трябва ли да пренапиша React сайта си?", "Обикновено не. За малко публични страници стига prerendering след билда. Пренаписване си струва само при много страници, които се менят често."),
  ]),
 )),

dict(slug="threejs-corporate-websites", day=10, section="Web Development", read=5, lang=dict(
 it=dict(
  title="Three.js per siti aziendali: 3D senza rallentare",
  desc="Three.js in un sito aziendale senza rallentarlo: sei regole prese dal nostro codice, con misure reali, e quando il 3D serve davvero e quando no.",
  body="""<p>Three.js mostra scene 3D nel browser senza installare nulla. In un sito aziendale funziona se <strong>il testo arriva prima e il 3D dopo</strong>: la libreria pesa circa 680 KB (164 KB compressi) e, caricata subito, ritarda tutto il resto. Ecco le regole che abbiamo seguito sulla nostra pagina iniziale quando aveva una scena 3D dal vivo.</p>
<h2>Quando il 3D serve davvero</h2>
<ul>
<li><strong>Il prodotto va girato per capirlo.</strong> Per <a href="/soluzioni/tecnologia-industriale/">Panev Ascensori</a> ognuno dei 48 articoli del listino ha una vista 3D.</li>
<li><strong>Il cliente deve comporre qualcosa.</strong> In Korpora il mobile si progetta in 3D e dallo stesso progetto escono distinta di taglio e file per la CNC.</li>
</ul>
<p>Se il 3D &egrave; solo decorazione, una buona immagine costa meno, si carica prima e funziona su ogni dispositivo. Lo abbiamo applicato anche a noi: le scene che vedi oggi sul nostro sito sono modellate in 3D, ma arrivano come immagini gi&agrave; pronte, senza Three.js.</p>
<h2>Sei regole prese dal nostro codice</h2>
<ol style="padding-left:20px">
<li><strong>Prima il titolo, poi la scena.</strong> Titolo e immagine sono HTML. Three.js parte quando il browser &egrave; libero, al massimo dopo 2,5 secondi; sul telefono aspetta il primo tocco o scorrimento.</li>
<li><strong>Meno pixel.</strong> A risoluzione doppia uno schermo 1440&times;900 richiede 5,2 milioni di pixel per fotogramma. Limitando il rapporto a 1,35 sono 2,4 milioni, meno della met&agrave;, e su uno sfondo morbido non si nota.</li>
<li><strong>Fermarsi quando nessuno guarda.</strong> L'animazione si ferma se la scena esce dallo schermo o la scheda &egrave; in secondo piano.</li>
<li><strong>Rispettare le preferenze.</strong> Con "riduci movimento" o risparmio dati attivi disegniamo un solo fotogramma fermo.</li>
<li><strong>Avere un piano B.</strong> Se la scheda grafica perde il contesto WebGL, torna l'immagine statica invece di un riquadro nero.</li>
<li><strong>Mai lampeggiare.</strong> Pi&ugrave; di tre lampi al secondo possono provocare crisi epilettiche: &egrave; un limite delle <a href="https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html" rel="noopener">linee guida WCAG</a>.</li>
</ol>
<h2>E la SEO?</h2>
<p>I motori di ricerca non leggono ci&ograve; che &egrave; disegnato dentro una scena 3D. Nomi, misure e prezzi devono stare anche nel testo della pagina. Lo stesso vale per chi usa un lettore di schermo. Se il sito &egrave; in React, leggi anche <a href="/blog/react-seo-2026/">React e SEO</a>.</p>
<h2>Cosa chiedere a chi realizza il sito</h2>
<ul>
<li>Quanto pesa la pagina con e senza 3D?</li>
<li>Cosa vede chi ha un telefono economico o il movimento disattivato?</li>
<li>I modelli 3D restano miei e in quale formato?</li>
</ul>
<p>Se hai un prodotto da mostrare in 3D, <a href="/contatti/">mandaci una foto o un disegno</a>: ti diciamo se conviene. I nostri lavori sono nel <a href="/portfolio/">portfolio</a>.</p>""",
  faqs=[
   ("Three.js rallenta il sito?", "Può farlo, se viene caricato subito. Caricandolo dopo il testo, limitando i pixel e fermando l'animazione fuori schermo, il contenuto principale appare senza aspettare il 3D."),
   ("Three.js funziona sul telefono?", "Sì, sui telefoni con WebGL. Conviene ridurre la risoluzione e avviare la scena solo dopo il primo tocco, con un'immagine al suo posto fino a quel momento."),
   ("Il 3D aiuta la SEO?", "Non direttamente: i motori di ricerca non leggono la scena. Può aiutare i visitatori a capire il prodotto, ma testo, misure e prezzi devono essere nella pagina."),
   ("Che licenza ha Three.js?", "È una libreria open source con licenza MIT: si può usare anche in progetti commerciali senza canoni."),
  ]),
 en=dict(
  title="Three.js for business websites: 3D without the lag",
  desc="Using Three.js on a business website without slowing it down: six rules from our own code, with real measurements, and when 3D is worth it.",
  body="""<p>Three.js shows 3D scenes in the browser with nothing to install. On a business website it works when <strong>the text comes first and the 3D second</strong>: the library weighs about 680 KB (164 KB compressed) and, loaded right away, delays everything else. These are the rules we followed on our own homepage while it had a live 3D scene.</p>
<h2>When 3D is worth it</h2>
<ul>
<li><strong>You have to turn the product around to understand it.</strong> For <a href="/en/solutions/industrial-technology/">Panev Ascensori</a>, each of the 48 catalogue items has a 3D view.</li>
<li><strong>The customer has to build something.</strong> In Korpora you design a cabinet in 3D, and the same project produces the cutting list and the CNC files.</li>
</ul>
<p>If the 3D is only decoration, a good image costs less, loads sooner and works on every device. We applied this to ourselves: the scenes you see on our site today are modelled in 3D but arrive as finished images, without Three.js.</p>
<h2>Six rules from our own code</h2>
<ol style="padding-left:20px">
<li><strong>Headline first, scene second.</strong> The headline and the image are HTML. Three.js starts when the browser is idle, after 2.5 seconds at most; on phones it waits for the first touch or scroll.</li>
<li><strong>Fewer pixels.</strong> At double resolution a 1440&times;900 screen needs 5.2 million pixels per frame. Capping the ratio at 1.35 brings that to 2.4 million, less than half, and on a soft background you cannot tell.</li>
<li><strong>Stop when nobody is looking.</strong> The animation pauses when the scene leaves the screen or the tab is in the background.</li>
<li><strong>Respect preferences.</strong> With "reduce motion" or data saver on, we draw a single still frame.</li>
<li><strong>Have a plan B.</strong> If the graphics card loses the WebGL context, the static image comes back instead of a black box.</li>
<li><strong>Never flash.</strong> More than three flashes a second can trigger seizures: it is a limit in the <a href="https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html" rel="noopener">WCAG guidelines</a>.</li>
</ol>
<h2>What about SEO?</h2>
<p>Search engines do not read what is drawn inside a 3D scene. Names, sizes and prices must also be in the page text. The same goes for people using a screen reader. If your site is built in React, read <a href="/en/blog/react-seo-2026/">React SEO best practices</a> too.</p>
<h2>What to ask whoever builds your site</h2>
<ul>
<li>How heavy is the page with and without the 3D?</li>
<li>What does someone with a cheap phone or motion turned off see?</li>
<li>Do I keep the 3D models, and in which format?</li>
</ul>
<p>If you have a product to show in 3D, <a href="/en/contact/">send us a photo or a drawing</a> and we will tell you whether it is worth it. Our work is in the <a href="/en/portfolio/">portfolio</a>.</p>""",
  faqs=[
   ("Does Three.js slow down a website?", "It can, if it loads right away. Loading it after the text, capping the pixels and pausing the animation off screen lets the main content appear without waiting for the 3D."),
   ("Does Three.js work on phones?", "Yes, on phones with WebGL. Lower the resolution and start the scene only after the first touch, with an image in its place until then."),
   ("Does 3D help SEO?", "Not directly: search engines do not read the scene. It can help visitors understand the product, but text, sizes and prices must be on the page."),
   ("What licence does Three.js have?", "It is an open source library under the MIT licence, so you can use it in commercial projects without fees."),
  ]),
 bg=dict(
  title="Three.js за фирмен сайт: 3D, без да го забавя",
  desc="Three.js във фирмен сайт, без да го забавя: шест правила от нашия код с реални измервания, кога 3D си струва и кога добрата снимка е по-добра.",
  body="""<p>Three.js показва 3D сцени в браузъра, без да се инсталира нищо. Във фирмен сайт работи добре, ако <strong>текстът дойде пръв, а 3D – след него</strong>: библиотеката тежи около 680 KB (164 KB компресирана) и заредена веднага, бави всичко останало. Това са правилата, които спазвахме на нашата начална страница, докато имаше жива 3D сцена.</p>
<h2>Кога 3D си струва</h2>
<ul>
<li><strong>Продуктът трябва да се завърти, за да се разбере.</strong> За <a href="/bg/resheniya/industrialni-tehnologii/">Panev Ascensori</a> всеки от 48-те артикула в каталога има 3D изглед.</li>
<li><strong>Клиентът трябва да сглоби нещо.</strong> В Korpora мебелът се проектира в 3D, а от същия проект излизат разкроят и файловете за CNC.</li>
</ul>
<p>Ако 3D е само украса, добрата снимка струва по-малко, зарежда се по-рано и работи на всяко устройство. Приложихме го и на себе си: сцените, които виждате днес на сайта ни, са моделирани в 3D, но идват като готови снимки, без Three.js.</p>
<h2>Шест правила от нашия код</h2>
<ol style="padding-left:20px">
<li><strong>Първо заглавието, после сцената.</strong> Заглавието и снимката са HTML. Three.js тръгва, когато браузърът е свободен, най-много след 2,5 секунди; на телефон чака първото докосване или превъртане.</li>
<li><strong>По-малко пиксели.</strong> При двойна резолюция екран 1440&times;900 иска 5,2 милиона пиксела на кадър. С таван 1,35 стават 2,4 милиона, под половината, а на мек фон разликата не личи.</li>
<li><strong>Спиране, когато никой не гледа.</strong> Анимацията спира, ако сцената излезе от екрана или разделът е на заден план.</li>
<li><strong>Уважение към настройките.</strong> При „намалено движение“ или пестене на данни рисуваме само един неподвижен кадър.</li>
<li><strong>Резервен вариант.</strong> Ако видеокартата загуби WebGL контекста, се връща статичната снимка, а не черен правоъгълник.</li>
<li><strong>Никога мигане.</strong> Повече от три проблясъка в секунда могат да предизвикат епилептичен пристъп: това е граница в <a href="https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html" rel="noopener">насоките WCAG</a>.</li>
</ol>
<h2>А SEO?</h2>
<p>Търсачките не четат нарисуваното в 3D сцена. Имената, размерите и цените трябва да са и в текста на страницата. Същото важи за хората с екранен четец. Ако сайтът е на React, вижте и <a href="/bg/blog/react-seo-2026/">React и SEO</a>.</p>
<h2>Какво да попитате изпълнителя</h2>
<ul>
<li>Колко тежи страницата с 3D и без него?</li>
<li>Какво вижда човек с евтин телефон или с изключено движение?</li>
<li>Остават ли 3D моделите за мен и в какъв формат?</li>
</ul>
<p>Ако имате продукт за показване в 3D, <a href="/bg/kontakti/">пратете снимка или чертеж</a> и ще ви кажем дали си струва. Работите ни са в <a href="/bg/portfolio/">портфолиото</a>.</p>""",
  faqs=[
   ("Забавя ли Three.js сайта?", "Може, ако се зареди веднага. Когато се зарежда след текста, с ограничени пиксели и спиране извън екрана, основното съдържание се показва, без да чака 3D."),
   ("Работи ли Three.js на телефон?", "Да, на телефони с WebGL. Добре е резолюцията да е по-ниска, а сцената да тръгва след първото докосване, като дотогава на нейно място стои снимка."),
   ("Помага ли 3D за SEO?", "Не пряко: търсачките не четат сцената. Може да помогне на посетителите да разберат продукта, но текстът, размерите и цените трябва да са на страницата."),
   ("Какъв е лицензът на Three.js?", "Библиотеката е с отворен код и лиценз MIT: може да се ползва и в търговски проекти без такси."),
  ]),
 )),

dict(slug="fivem-anticheat-guide", day=20, section="Gaming", read=6, lang=dict(
 it=dict(
  title="Anti-cheat FiveM: proteggere un server ESX o QBCore",
  desc="Anti-cheat FiveM spiegato semplice: perché uno script da solo non basta, sette regole per il codice del server ESX, QBCore e Qbox e un esempio in Lua.",
  body="""<p>Il miglior anti-cheat per un server FiveM non &egrave; uno script da installare: &egrave; <strong>un server che non si fida del client</strong>. Chi bara controlla il proprio computer, quindi pu&ograve; inviare al server qualsiasi evento con qualsiasi valore. Se il server controlla ogni richiesta, soldi e oggetti non si duplicano. Uno script anti-cheat viene dopo e segnala i comportamenti strani.</p>
<h2>Dove nascono quasi tutti i danni</h2>
<p>Un evento di rete &egrave; una porta aperta a tutti i giocatori collegati. Se il client dice "ho comprato 10 oggetti a €1" e il server ci crede, non serve nessun programma sofisticato per rovinare l'economia. La <a href="https://docs.fivem.net/docs/developers/server-security/" rel="noopener">documentazione ufficiale di FiveM</a> dedica una guida proprio alla protezione degli eventi.</p>
<h2>Sette regole per il codice del server</h2>
<ol style="padding-left:20px">
<li><strong>Prezzi, quantit&agrave; e premi stanno sul server.</strong> Il client invia solo quale oggetto vuole, mai quanto costa.</li>
<li><strong>Ogni evento controlla chi lo invia</strong> con <code>source</code>: lavoro, grado e permesso.</li>
<li><strong>Controlla la distanza.</strong> Chi compra deve essere davvero vicino al negozio.</li>
<li><strong>Limita la frequenza.</strong> Nessuno raccoglie lo stesso premio venti volte in un secondo.</li>
<li><strong>Aggiorna il saldo in un solo comando.</strong> """ + SQL + """ e poi verifica che una riga sia cambiata: cos&igrave; due richieste contemporanee non spendono gli stessi soldi.</li>
<li><strong>I comandi di amministrazione passano dai permessi ACE,</strong> non da un nome scritto nel codice.</li>
<li><strong>Registra ci&ograve; che conta:</strong> chi, cosa, quanto e quando. Senza registro non puoi annullare un danno.</li>
</ol>
<h2>Esempio in Lua</h2>
""" + LUA["it"] + """
<p>L'esempio &egrave; semplificato: <code>RateLimit</code> e <code>Buy</code> sono funzioni tue. L'idea resta la stessa con ESX, QBCore e Qbox; cambiano solo le funzioni per leggere il giocatore e i soldi.</p>
<h2>Cosa fa uno script anti-cheat e cosa non fa</h2>
<ul>
<li><strong>Fa:</strong> segnala velocit&agrave; impossibili, teletrasporti, armi e veicoli che non dovrebbero esistere.</li>
<li><strong>Non fa:</strong> non ripara un evento che accetta il prezzo dal client.</li>
<li><strong>Attenzione ai falsi positivi:</strong> un giocatore con una connessione lenta pu&ograve; sembrare un teletrasporto. Un solo segnale va registrato, non punito con un ban automatico.</li>
<li><strong>Attenzione agli script gratuiti con codice offuscato:</strong> girano sul tuo server con accesso ai tuoi dati. Se non puoi leggere il codice, non installarlo.</li>
</ul>
<h2>Da dove partire</h2>
<p>Cerca nel tuo server tutti i <code>RegisterNetEvent</code> e per ognuno chiediti: cosa succede se un giocatore lo invia cento volte, da un'altra citt&agrave;, con valori inventati? Parti da negozi, lavori, garage e trasferimenti di denaro.</p>
<p>Sviluppiamo risorse FiveM per QBCore ed ESX, compresi sistemi anti-cheat con euristiche comportamentali. Guarda <a href="/soluzioni/game-interattivo/">Game e interattivo</a> oppure <a href="/contatti/">scrivici</a> quali risorse usi.</p>""",
  faqs=[
   ("Qual è il miglior anti-cheat per FiveM?", "Il controllo sul server: prezzi, permessi, distanza e frequenza verificati per ogni evento. Uno script anti-cheat è utile come secondo livello, per segnalare comportamenti anomali."),
   ("Un anti-cheat FiveM gratuito è sicuro?", "Solo se puoi leggere il codice e capisci cosa fa. Uno script offuscato gira sul tuo server con accesso ai tuoi dati."),
   ("Le regole cambiano tra ESX e QBCore?", "No. Cambiano le funzioni per leggere il giocatore e il denaro, ma il principio è lo stesso: decide il server, il client chiede."),
   ("Come si fermano le duplicazioni di soldi e oggetti?", "Con un solo aggiornamento condizionato nel database e la verifica che una riga sia cambiata, più un limite di frequenza sull'evento."),
  ]),
 en=dict(
  title="FiveM anti-cheat: how to protect an ESX or QBCore server",
  desc="FiveM anti-cheat in plain words: why a script alone is not enough, seven rules for ESX, QBCore and Qbox server code and a short Lua example.",
  body="""<p>The best anti-cheat for a FiveM server is not a script you install: it is <strong>a server that does not trust the client</strong>. A cheater controls their own computer, so they can send the server any event with any values. If the server checks every request, money and items do not get duplicated. An anti-cheat script comes second and flags odd behaviour.</p>
<h2>Where most of the damage starts</h2>
<p>A network event is a door open to every connected player. If the client says "I bought 10 items for $1" and the server believes it, nobody needs a clever program to wreck the economy. The <a href="https://docs.fivem.net/docs/developers/server-security/" rel="noopener">official FiveM documentation</a> has a guide on exactly this: securing your events.</p>
<h2>Seven rules for server code</h2>
<ol style="padding-left:20px">
<li><strong>Prices, amounts and rewards live on the server.</strong> The client only says which item it wants, never what it costs.</li>
<li><strong>Every event checks who sent it</strong> through <code>source</code>: job, grade and permission.</li>
<li><strong>Check the distance.</strong> A buyer must really be near the shop.</li>
<li><strong>Limit the rate.</strong> Nobody collects the same reward twenty times in a second.</li>
<li><strong>Update the balance in one statement.</strong> """ + SQL + """ and then check that one row changed: two simultaneous requests cannot spend the same money.</li>
<li><strong>Admin commands go through ACE permissions,</strong> not through a name written in the code.</li>
<li><strong>Log what matters:</strong> who, what, how much and when. Without a log you cannot undo the damage.</li>
</ol>
<h2>A Lua example</h2>
""" + LUA["en"] + """
<p>The example is simplified: <code>RateLimit</code> and <code>Buy</code> are your own functions. The idea is the same with ESX, QBCore and Qbox; only the functions that read the player and the money change.</p>
<h2>What an anti-cheat script does and does not do</h2>
<ul>
<li><strong>It does:</strong> flag impossible speeds, teleports, and weapons or vehicles that should not exist.</li>
<li><strong>It does not:</strong> fix an event that accepts the price from the client.</li>
<li><strong>Watch out for false positives:</strong> a player on a slow connection can look like a teleport. A single signal should be logged, not punished with an automatic ban.</li>
<li><strong>Watch out for free scripts with obfuscated code:</strong> they run on your server with access to your data. If you cannot read the code, do not install it.</li>
</ul>
<h2>Where to start</h2>
<p>Search your server for every <code>RegisterNetEvent</code> and ask of each one: what happens if a player sends it a hundred times, from another city, with made-up values? Start with shops, jobs, garages and money transfers.</p>
<p>We build FiveM resources for QBCore and ESX, including anti-cheat systems with behavioural heuristics. See <a href="/en/solutions/games-interactive/">Games and interactive</a> or <a href="/en/contact/">tell us</a> which resources you run.</p>""",
  faqs=[
   ("What is the best anti-cheat for FiveM?", "Checks on the server: price, permission, distance and rate verified for every event. An anti-cheat script is useful as a second layer that flags unusual behaviour."),
   ("Is a free FiveM anti-cheat safe?", "Only if you can read the code and understand what it does. An obfuscated script runs on your server with access to your data."),
   ("Are the rules different for ESX and QBCore?", "No. The functions that read the player and the money change, but the principle is the same: the client asks, the server decides."),
   ("How do you stop money and item duplication?", "With a single conditional update in the database and a check that one row changed, plus a rate limit on the event."),
  ]),
 bg=dict(
  title="FiveM anti-cheat: как да защитите ESX или QBCore сървър",
  desc="FiveM anti-cheat, обяснен просто: защо само скрипт не стига, седем правила за сървърния код при ESX, QBCore и Qbox и кратък пример на Lua.",
  body="""<p>Най-добрият anti-cheat за FiveM сървър не е скрипт, който се инсталира, а <strong>сървър, който не вярва на клиента</strong>. Който мами, управлява собствения си компютър и може да прати на сървъра всяко събитие с всякакви стойности. Ако сървърът проверява всяка заявка, парите и предметите не се удвояват. Anti-cheat скриптът идва след това и отбелязва странното поведение.</p>
<h2>Откъде идват почти всички щети</h2>
<p>Мрежовото събитие е врата, отворена за всички свързани играчи. Ако клиентът каже „купих 10 предмета за 1 долар“ и сървърът му повярва, не е нужна сложна програма, за да се съсипе икономиката. <a href="https://docs.fivem.net/docs/developers/server-security/" rel="noopener">Официалната документация на FiveM</a> има отделно ръководство точно за защитата на събитията.</p>
<h2>Седем правила за сървърния код</h2>
<ol style="padding-left:20px">
<li><strong>Цените, количествата и наградите са на сървъра.</strong> Клиентът праща само кой предмет иска, никога колко струва.</li>
<li><strong>Всяко събитие проверява кой го праща</strong> чрез <code>source</code>: работа, ранг и право.</li>
<li><strong>Проверявайте разстоянието.</strong> Който купува, трябва наистина да е до магазина.</li>
<li><strong>Ограничете честотата.</strong> Никой не взема една и съща награда двайсет пъти в секунда.</li>
<li><strong>Променяйте баланса с една команда.</strong> """ + SQL + """ и после проверете, че е променен един ред: така две едновременни заявки не харчат едни и същи пари.</li>
<li><strong>Админ командите минават през ACE права,</strong> а не през име, записано в кода.</li>
<li><strong>Записвайте важното:</strong> кой, какво, колко и кога. Без дневник не можете да върнете щетата.</li>
</ol>
<h2>Пример на Lua</h2>
""" + LUA["bg"] + """
<p>Примерът е опростен: <code>RateLimit</code> и <code>Buy</code> са ваши функции. Идеята е същата при ESX, QBCore и Qbox; сменят се само функциите, които четат играча и парите.</p>
<h2>Какво може един anti-cheat скрипт и какво не</h2>
<ul>
<li><strong>Може:</strong> да отбележи невъзможна скорост, телепортиране, оръжия и коли, които не трябва да съществуват.</li>
<li><strong>Не може:</strong> да поправи събитие, което приема цената от клиента.</li>
<li><strong>Внимавайте с фалшивите тревоги:</strong> играч с бавна връзка може да изглежда като телепортиране. Един сигнал се записва, а не се наказва с автоматичен бан.</li>
<li><strong>Внимавайте с безплатни скриптове със скрит (обфускиран) код:</strong> те работят на вашия сървър с достъп до данните ви. Ако не можете да прочетете кода, не го инсталирайте.</li>
</ul>
<h2>Откъде да започнете</h2>
<p>Намерете в сървъра си всички <code>RegisterNetEvent</code> и за всяко се питайте: какво става, ако играч го прати сто пъти, от друг град, с измислени стойности? Започнете от магазините, работите, гаражите и паричните преводи.</p>
<p>Правим FiveM ресурси за QBCore и ESX, включително anti-cheat системи с поведенчески проверки. Вижте <a href="/bg/resheniya/igri-i-interaktiv/">Игри и интерактив</a> или <a href="/bg/kontakti/">ни пишете</a> кои ресурси ползвате.</p>""",
  faqs=[
   ("Кой е най-добрият anti-cheat за FiveM?", "Проверките на сървъра: цена, право, разстояние и честота за всяко събитие. Anti-cheat скриптът е полезен като втори слой, който отбелязва необичайно поведение."),
   ("Безопасен ли е безплатният FiveM anti-cheat?", "Само ако можете да прочетете кода и разбирате какво прави. Скрипт със скрит код работи на вашия сървър с достъп до данните ви."),
   ("Различни ли са правилата за ESX и QBCore?", "Не. Сменят се функциите, които четат играча и парите, но принципът е един: клиентът иска, сървърът решава."),
   ("Как се спира удвояването на пари и предмети?", "С една условна промяна в базата данни и проверка, че е променен точно един ред, плюс ограничение на честотата на събитието."),
  ]),
 )),
]


CARD = ('<div class="post"><h3 aria-level="2"><a href="{url}">{title}</a></h3>'
        '<p class="blog-date">2026-12-22</p><p>{desc}</p></div>')


def hub(lang):
    """Картите на петте статии в хъба: ново заглавие и описание, най-отгоре (подредба по дата)."""
    prefix = blog.L[lang]["prefix"]
    f = os.path.join("public", prefix.lstrip("/"), "blog", "index.html")
    s = open(f, encoding="utf-8").read()
    cards = ""
    for post in POSTS:
        url = f"{prefix}/blog/{post['slug']}/"
        s = re.sub(r'<div class="post"><h3[^>]*><a href="' + re.escape(url) + r'">.*?</p></div>', "", s, flags=re.S)
        v = post["lang"][lang]
        cards += CARD.format(url=url, title=html.escape(v["title"], quote=False), desc=html.escape(v["desc"], quote=False))
    at = s.index('<div class="post"', s.index("<h1"))
    open(f, "w", encoding="utf-8").write(s[:at] + cards + s[at:])


def main():
    n = 0
    for lang in ("it", "en", "bg"):
        hub(lang)
    for post in POSTS:
        published = f"2026-03-{post['day']:02d}T09:00:00+01:00"
        for lang in ("it", "en", "bg"):
            blog.DATE_ISO = published
            blog.L[lang]["date_label"] = UPDATED[lang].format(d=post["day"], m=MONTHS[lang])
            page = blog.render(lang, post)
            page = (page.replace(f'article:modified_time" content="{published}"', f'article:modified_time" content="{MODIFIED}"')
                        .replace(f'"dateModified":"{published}"', f'"dateModified":"{MODIFIED}"'))
            assert page.count(MODIFIED) == 2, post["slug"]
            prefix = blog.L[lang]["prefix"].lstrip("/")
            blog.write(os.path.join("public", prefix, "blog", post["slug"], "index.html"), page)
            n += 1
    print(f"generate-blog-revised: {n} страници ({len(POSTS)} статии × 3 езика)")


if __name__ == "__main__":
    main()
