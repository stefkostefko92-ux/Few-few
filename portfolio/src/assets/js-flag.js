// Синхронно, преди стиловете: без него телефонът рисува менюто като отворен ред и го скрива, щом дойде site.js (CLS 0,68).
// Файл, а не inline: CSP е script-src 'self'.
document.documentElement.classList.add("js");
