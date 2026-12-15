/**
 * Casa Los Tebos – registro de solicitudes de reserva
 *
 * Cada vez que alguien pincha "Enviar por WhatsApp" en el sitio, este script:
 *   1. Crea un evento "PENDIENTE – nombre" en el calendario "Solicitudes Los Tebos".
 *   2. Manda un correo a los administradores con los datos y los botones
 *      "Aceptar reserva" y "Rechazar".
 * Al aceptar, la reserva pasa sola al calendario "Reservas Los Tebos" y las fechas
 * se bloquean en el sitio. Al rechazar, la solicitud se elimina.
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
// URL de esta aplicación web (Implementar → Gestionar implementaciones). Se usa en los botones Aceptar/Rechazar.
const URL_APP =
  'https://script.google.com/macros/s/AKfycbyfryGuB3ju6YLRyK3NwBo2SHB9NU4fjYIRW6Ll6SBWKqrMFsr4OzS30tfoKXfHCfDyZA/exec';
// ==========================================================

const ZONA = 'America/Santiago';
const MAX_HUESPEDES = 8;
const MAX_NOCHES = 60;
const MAX_SOLICITUDES_POR_HORA = 30;
// Captcha: la "clave secreta" de Cloudflare Turnstile se guarda en
// Configuración del proyecto → Propiedades del script → TURNSTILE_SECRET (no en el código).
const DOMINIOS_SITIO = ['casalostebos.cl', 'www.casalostebos.cl'];

/**
 * Sin parámetros: muestra un mensaje (sirve para probar que está publicado).
 * Con ?accion=aceptar|rechazar&id=...&t=...: página para aceptar o rechazar una solicitud.
 */
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.accion) {
    try {
      return paginaAccion(p);
    } catch (err) {
      console.error(err);
      return pagina('Ocurrió un error', '<p>No se pudo completar la acción. Inténtalo de nuevo en unos minutos.</p>');
    }
  }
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
    (aviso ? '\n' + aviso + '\n' : '');
  const titulo = PREFIJO_PENDIENTE + nombre + ' (' + huespedes + ' pers.)';
  const ev = cal.createEvent(titulo, llegada, salida, { description: detalle });
  const urlAceptar = enlaceAccion('aceptar', ev.getId());
  const urlRechazar = enlaceAccion('rechazar', ev.getId());
  ev.setDescription(detalle + MARCA_ACCIONES +
    '✅ ACEPTAR la reserva: ' + urlAceptar + '\n\n❌ RECHAZAR la solicitud: ' + urlRechazar);

  // --- avisar por correo ---
  const destinatarios = CORREOS_ADMIN.filter((c) => c.indexOf('@') > 0 && c.indexOf('correo-administrador') !== 0);
  if (destinatarios.length) {
    const boton = (url, texto, color) =>
      '<a href="' + url + '" style="display:inline-block;padding:12px 22px;margin:0 8px 8px 0;border-radius:24px;' +
      'background:' + color + ';color:#fff;font-weight:bold;text-decoration:none;font-family:Arial,sans-serif">' + texto + '</a>';
    MailApp.sendEmail({
      to: destinatarios.join(','),
      subject: 'Nueva solicitud Casa Los Tebos: ' + nombre + ' · ' + d.llegada + ' → ' + d.salida,
      body: 'Llegó una nueva solicitud desde el sitio web. El cliente debería estar escribiéndoles por WhatsApp.\n\n' +
        detalle + '\nACEPTAR la reserva: ' + urlAceptar + '\nRECHAZAR la solicitud: ' + urlRechazar,
      htmlBody: '<div style="font-family:Arial,sans-serif;font-size:15px;color:#1d3446">' +
        '<p>Llegó una nueva solicitud desde el sitio web. El cliente debería estar escribiéndoles por WhatsApp.</p>' +
        '<p style="white-space:pre-line;background:#f6efe2;padding:14px;border-radius:10px">' + esc(detalle.trim()) + '</p>' +
        '<p>Cuando hayan conversado con el cliente:</p>' +
        boton(urlAceptar, '✅ Aceptar reserva', '#2e7d4f') + boton(urlRechazar, '❌ Rechazar', '#b5523b') +
        '<p style="color:#667;font-size:13px">Al aceptar, la reserva pasa al calendario "Reservas Los Tebos" y las fechas ' +
        'se bloquean en el sitio. Se pide una confirmación antes de hacer el cambio.</p></div>',
    });
  }
  return { ok: true };
}

// ===================== ACEPTAR / RECHAZAR =====================
const PREFIJO_PENDIENTE = 'PENDIENTE – ';
const MARCA_ACCIONES = '\n——————————\n';

/** Clave privada para firmar los enlaces (se crea sola la primera vez). */
function claveEnlaces() {
  const props = PropertiesService.getScriptProperties();
  let k = props.getProperty('CLAVE_ENLACES');
  if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('CLAVE_ENLACES', k); }
  return k;
}
function firma(accion, id) {
  const bytes = Utilities.computeHmacSha256Signature(accion + '|' + id, claveEnlaces());
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '').slice(0, 32);
}
function enlaceAccion(accion, id) {
  return URL_APP + '?accion=' + accion + '&id=' + encodeURIComponent(id) + '&t=' + firma(accion, id);
}

function paginaAccion(p) {
  const accion = p.accion === 'aceptar' ? 'aceptar' : p.accion === 'rechazar' ? 'rechazar' : '';
  const id = String(p.id || '').slice(0, 300);
  if (!accion || !id || String(p.t || '') !== firma(accion, id)) {
    return pagina('Enlace no válido', '<p>Este enlace no es válido o está incompleto.</p>');
  }
  const cal = calendarioSolicitudes();
  const ev = cal.getEventById(id);
  if (!ev) {
    return pagina('Solicitud ya procesada', '<p>Esta solicitud ya fue aceptada o rechazada (o se eliminó del calendario).</p>' +
      '<p>Revisa el calendario "Reservas Los Tebos".</p>');
  }
  const nombre = ev.getTitle().replace(PREFIJO_PENDIENTE, '');
  const fechas = fechaCorta(ev.getStartTime()) + ' → ' + fechaCorta(ev.getEndTime());
  const info = '<p class="det"><b>' + esc(nombre) + '</b><br>' + esc(fechas) + '</p>';

  // Primer paso: pedir confirmación (los revisores automáticos de correo abren enlaces, pero no pinchan botones).
  if (p.confirmar !== '1') {
    const choque = accion === 'aceptar' ? reservasQueChocan(ev) : [];
    const aviso = choque.length
      ? '<p class="warn">⚠ Estas fechas se cruzan con: ' + choque.map(esc).join(', ') + '. Revisa antes de aceptar.</p>' : '';
    const titulo = accion === 'aceptar' ? '¿Aceptar esta reserva?' : '¿Rechazar esta solicitud?';
    const texto = accion === 'aceptar' ? 'Sí, aceptar reserva' : 'Sí, rechazar';
    return pagina(titulo, info + aviso +
      '<form method="get" action="' + URL_APP + '" target="_top">' +
      '<input type="hidden" name="accion" value="' + accion + '">' +
      '<input type="hidden" name="id" value="' + esc(id) + '">' +
      '<input type="hidden" name="t" value="' + esc(p.t) + '">' +
      '<input type="hidden" name="confirmar" value="1">' +
      '<button class="' + accion + '">' + texto + '</button></form>');
  }

  // Segundo paso: hacer el cambio (con candado, por si los dos administradores pinchan a la vez).
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const actual = cal.getEventById(id);
    if (!actual) return pagina('Solicitud ya procesada', '<p>Otro administrador ya la procesó.</p>');
    if (accion === 'rechazar') {
      actual.deleteEvent();
      return pagina('Solicitud rechazada', info + '<p>La solicitud se eliminó del calendario.</p>');
    }
    const reservas = CalendarApp.getCalendarById(ID_CALENDARIO_RESERVAS);
    const descripcion = (actual.getDescription() || '').split(MARCA_ACCIONES)[0].trim() +
      '\n\nAceptada el ' + Utilities.formatDate(new Date(), ZONA, 'dd/MM/yyyy HH:mm') + '.';
    reservas.createEvent(nombre, actual.getStartTime(), actual.getEndTime(), { description: descripcion });
    actual.deleteEvent();
    return pagina('Reserva confirmada ✅', info +
      '<p>Quedó en el calendario "Reservas Los Tebos". En unos minutos esas fechas aparecen bloqueadas en el sitio.</p>' +
      '<p>Recuerda avisarle al cliente por WhatsApp.</p>');
  } finally {
    lock.releaseLock();
  }
}

/** Reservas confirmadas que se cruzan con la solicitud (contando el día de salida para aseo). */
function reservasQueChocan(ev) {
  const reservas = CalendarApp.getCalendarById(ID_CALENDARIO_RESERVAS);
  if (!reservas) return [];
  const dia = (f) => Utilities.formatDate(f, ZONA, 'yyyy-MM-dd');
  const desde = Utilities.parseDate(dia(ev.getStartTime()) + ' 00:00', ZONA, 'yyyy-MM-dd HH:mm');
  const hasta = Utilities.parseDate(dia(ev.getEndTime()) + ' 23:59', ZONA, 'yyyy-MM-dd HH:mm');
  return reservas.getEvents(desde, hasta).map((r) => r.getTitle() + ' (' + fechaCorta(r.getStartTime()) + ' → ' + fechaCorta(r.getEndTime()) + ')');
}

function fechaCorta(f) {
  const dias = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const n = parseInt(Utilities.formatDate(f, ZONA, 'u'), 10) % 7;
  return dias[n] + ' ' + Utilities.formatDate(f, ZONA, 'dd/MM/yyyy');
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function pagina(titulo, cuerpo) {
  const html = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,sans-serif;background:#f6efe2;color:#1d3446;margin:0;padding:24px}' +
    '.c{max-width:460px;margin:30px auto;background:#fff;border-radius:16px;padding:24px;box-shadow:0 4px 18px rgba(0,0,0,.08)}' +
    'h1{font-size:22px;margin:0 0 14px}.det{background:#f6efe2;padding:12px;border-radius:10px;line-height:1.5}' +
    '.warn{background:#fdecea;color:#8a2d1c;padding:12px;border-radius:10px}' +
    'button{border:0;border-radius:24px;padding:13px 24px;font-size:16px;font-weight:bold;color:#fff;cursor:pointer;margin-top:8px}' +
    '.aceptar{background:#2e7d4f}.rechazar{background:#b5523b}.marca{color:#889;font-size:13px;margin-top:20px}' +
    '</style></head><body><div class="c"><h1>' + esc(titulo) + '</h1>' + cuerpo +
    '<p class="marca">Casa Los Tebos · gestión de reservas</p></div></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle(titulo)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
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
