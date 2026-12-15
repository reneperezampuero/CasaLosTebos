/**
 * Casa Los Tebos – registro de solicitudes de reserva
 *
 * Cada vez que alguien pincha "Enviar por WhatsApp" en el sitio, este script:
 *   1. Crea un evento "PENDIENTE – nombre" en el calendario "Solicitudes Los Tebos".
 *   2. Manda un correo a los administradores con los datos.
 * Las fechas NO se bloquean en el sitio hasta que ustedes muevan el evento
 * al calendario "Reservas Los Tebos".
 *
 * Lo único que hay que cambiar está en CONFIGURACIÓN.
 */

// ===================== CONFIGURACIÓN =====================
const CORREOS_ADMIN = [
  'correo-administrador-1@gmail.com',   // <-- cambia por el correo del primer administrador
  'correo-administrador-2@gmail.com',   // <-- cambia por el correo del segundo administrador
];
const NOMBRE_CALENDARIO_SOLICITUDES = 'Solicitudes Los Tebos';
const ID_CALENDARIO_RESERVAS =
  'a7e4b3d6a1ea32a2bfefd0598f91f05e9806d1ea672eb7e58c7bab42540ad40b@group.calendar.google.com';
// ==========================================================

const ZONA = 'America/Santiago';
const MAX_HUESPEDES = 8;
const MAX_NOCHES = 60;
const MAX_SOLICITUDES_POR_HORA = 30;
// Captcha: la "clave secreta" de Cloudflare Turnstile se guarda en
// Configuración del proyecto → Propiedades del script → TURNSTILE_SECRET (no en el código).
const DOMINIOS_SITIO = ['casalostebos.cl', 'www.casalostebos.cl'];

/** Abrir la URL del script en el navegador muestra este mensaje (sirve para probar). */
function doGet() {
  return ContentService.createTextOutput('Casa Los Tebos: el registro de solicitudes está funcionando.');
}

/** Recibe la solicitud que envía el sitio web. */
function doPost(e) {
  try {
    const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const secreto = PropertiesService.getScriptProperties().getProperty('TURNSTILE_SECRET');
    if (secreto && !captchaValido(secreto, d.captcha)) return responder({ ok: false, error: 'captcha' });
    const r = registrarSolicitud(d);
    return responder(r);
  } catch (err) {
    console.error(err);
    return responder({ ok: false, error: 'error interno' });
  }
}

function registrarSolicitud(d) {
  // --- validar datos ---
  const fecha = /^\d{4}-\d{2}-\d{2}$/;
  if (!fecha.test(d.llegada || '') || !fecha.test(d.salida || '')) return { ok: false, error: 'fechas inválidas' };
  const llegada = Utilities.parseDate(d.llegada + ' 09:00', ZONA, 'yyyy-MM-dd HH:mm');
  const salida = Utilities.parseDate(d.salida + ' 12:00', ZONA, 'yyyy-MM-dd HH:mm');
  const noches = Math.round((salida - llegada) / 864e5);
  if (noches < 1 || noches > MAX_NOCHES) return { ok: false, error: 'rango inválido' };
  if (llegada.getTime() < Date.now() - 2 * 864e5) return { ok: false, error: 'fecha pasada' };
  const huespedes = Math.min(Math.max(parseInt(d.huespedes, 10) || 1, 1), MAX_HUESPEDES);
  const nombre = limpiar(d.nombre, 80) || 'Sin nombre';
  const mensaje = limpiar(d.mensaje, 600);
  const total = limpiar(d.total, 30);
  const telefono = limpiar(d.whatsapp, 30);

  // --- evitar abusos y duplicados ---
  const cache = CacheService.getScriptCache();
  const hora = 'n' + Utilities.formatDate(new Date(), ZONA, 'yyyyMMddHH');
  const usadas = parseInt(cache.get(hora) || '0', 10);
  if (usadas >= MAX_SOLICITUDES_POR_HORA) return { ok: false, error: 'demasiadas solicitudes' };
  const clave = 'd' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, [nombre, d.llegada, d.salida, huespedes].join('|'))
  ).slice(0, 40);
  if (cache.get(clave)) return { ok: true, duplicada: true };
  cache.put(clave, '1', 6 * 3600);
  cache.put(hora, String(usadas + 1), 3700);

  // --- revisar si las fechas ya están tomadas ---
  let aviso = '';
  const reservas = CalendarApp.getCalendarById(ID_CALENDARIO_RESERVAS);
  // el día de salida se reserva para aseo: se revisa desde el inicio del día de llegada hasta el fin del día de salida
  const desde = Utilities.parseDate(d.llegada + ' 00:00', ZONA, 'yyyy-MM-dd HH:mm');
  const hasta = Utilities.parseDate(d.salida + ' 23:59', ZONA, 'yyyy-MM-dd HH:mm');
  if (reservas && reservas.getEvents(desde, hasta).length) {
    aviso = '⚠ OJO: estas fechas ya se cruzan con una reserva confirmada.';
  }
  const cal = calendarioSolicitudes();
  const otras = cal.getEvents(desde, hasta).length;
  if (otras) aviso += (aviso ? '\n' : '') + '⚠ Hay ' + otras + ' otra(s) solicitud(es) pendiente(s) para fechas que se cruzan.';

  // --- crear el evento pendiente ---
  const fmt = (f) => Utilities.formatDate(f, ZONA, 'EEEE dd/MM/yyyy');
  const detalle =
    'Llegada: ' + fmt(llegada) + ' (en la mañana, hora a coordinar)\n' +
    'Salida: ' + fmt(salida) + ' (hasta las 12:00)\n' +
    'Noches: ' + noches + '\n' +
    'Huéspedes: ' + huespedes + '\n' +
    'Total estimado: ' + (total || '-') + '\n' +
    'Nombre: ' + nombre + '\n' +
    (mensaje ? 'Mensaje: ' + mensaje + '\n' : '') +
    (telefono ? 'Escribió al WhatsApp: ' + telefono + '\n' : '') +
    (aviso ? '\n' + aviso + '\n' : '') +
    '\nPara CONFIRMAR: abre este evento, cambia el calendario a "Reservas Los Tebos" ' +
    'y quita "PENDIENTE" del título.\nSi no se concreta: elimina el evento.';
  const titulo = 'PENDIENTE – ' + nombre + ' (' + huespedes + ' pers.)';
  cal.createEvent(titulo, llegada, salida, { description: detalle });

  // --- avisar por correo ---
  const destinatarios = CORREOS_ADMIN.filter((c) => c.indexOf('@') > 0 && c.indexOf('correo-administrador') !== 0);
  if (destinatarios.length) {
    MailApp.sendEmail({
      to: destinatarios.join(','),
      subject: 'Nueva solicitud Casa Los Tebos: ' + nombre + ' · ' + d.llegada + ' → ' + d.salida,
      body: 'Llegó una nueva solicitud desde el sitio web. El cliente debería estar escribiéndoles por WhatsApp.\n\n' + detalle,
    });
  }
  return { ok: true };
}

/** Verifica con Cloudflare que el visitante resolvió el captcha. */
function captchaValido(secreto, token) {
  if (!token || String(token).length > 2048) return false;
  const res = UrlFetchApp.fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'post', payload: { secret: secreto, response: String(token) }, muteHttpExceptions: true,
  });
  let j = {};
  try { j = JSON.parse(res.getContentText()); } catch (err) { return false; }
  return j.success === true && (!j.hostname || DOMINIOS_SITIO.indexOf(j.hostname) >= 0);
}

/** Ejecuta esta función después de guardar TURNSTILE_SECRET para comprobar que quedó bien. */
function probarCaptcha() {
  const secreto = PropertiesService.getScriptProperties().getProperty('TURNSTILE_SECRET');
  if (!secreto) { console.log('Falta la propiedad TURNSTILE_SECRET.'); return; }
  const res = UrlFetchApp.fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'post', payload: { secret: secreto, response: 'prueba' }, muteHttpExceptions: true,
  });
  const j = JSON.parse(res.getContentText());
  const codigos = j['error-codes'] || [];
  if (codigos.indexOf('invalid-input-secret') >= 0) console.log('La clave secreta NO es válida: revísala.');
  else console.log('Clave secreta correcta. (Respuesta de prueba: ' + codigos.join(', ') + ')');
}

function calendarioSolicitudes() {
  const lista = CalendarApp.getCalendarsByName(NOMBRE_CALENDARIO_SOLICITUDES);
  if (lista.length) return lista[0];
  return CalendarApp.createCalendar(NOMBRE_CALENDARIO_SOLICITUDES, { timeZone: ZONA, color: CalendarApp.Color.YELLOW, selected: true, hidden: false });
}

function limpiar(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0009\u000B-\u001F]/g, '').trim().slice(0, max);
}

function responder(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Ejecuta esta función UNA vez desde el editor (botón "Ejecutar") para dar los permisos.
 * Crea una solicitud de prueba dentro de 30 días: después bórrala del calendario.
 */
function probar() {
  const f = (n) => Utilities.formatDate(new Date(Date.now() + n * 864e5), ZONA, 'yyyy-MM-dd');
  const r = registrarSolicitud({
    llegada: f(30), salida: f(32), huespedes: 2, nombre: 'PRUEBA ' + Date.now(),
    mensaje: 'Solicitud de prueba, se puede borrar.', total: '$220.000',
  });
  console.log(JSON.stringify(r));
}

/** Si el calendario "Solicitudes Los Tebos" no aparece, ejecuta esta función: lo deja visible y muestra datos para revisar. */
function mostrarCalendario() {
  const cal = calendarioSolicitudes();
  cal.setHidden(false);
  cal.setSelected(true);
  const eventos = cal.getEvents(new Date(), new Date(Date.now() + 90 * 864e5));
  console.log('Cuenta: ' + Session.getEffectiveUser().getEmail());
  console.log('Calendario: ' + cal.getName() + ' | eventos próximos: ' + eventos.length);
  eventos.forEach((e) => console.log(' - ' + e.getTitle() + ' | ' + e.getStartTime()));
}
