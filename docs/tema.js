// Va en la cabecera, antes de pintar nada.
// 1) Si alguien mete la página dentro de otra web (un iframe), no arranca: así nadie puede
//    disfrazarla para que pulsen lo que no deben. GitHub Pages no deja ponerlo en cabeceras.
// 2) El tema se pone ya, para que no parpadee.
window.ENMARCADA = window.top !== window.self;
if (window.ENMARCADA) {
  document.documentElement.style.display = 'none';
  try { window.top.location.href = window.self.location.href; } catch (e) { /* el navegador no deja: se queda oculta */ }
}
try {
  const tema = localStorage.getItem('gastos-tema');
  if (['gatitos', 'oscuro', 'aurora'].includes(tema)) document.documentElement.dataset.tema = tema;
} catch (e) { /* sin localStorage */ }
