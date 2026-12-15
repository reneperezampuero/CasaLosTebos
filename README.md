# Casa Los Tebos

Sitio web de Casa Los Tebos, casa de playa con piscina en Puchuncaví.

## Cómo marcar una reserva en el calendario

Las reservas se anotan en el calendario de Google **"Reservas Casa Los Tebos"** (compartido entre los administradores). El sitio lo lee y marca esos días como ocupados en uno o dos minutos. Los visitantes solo ven "ocupado": nunca nombres ni detalles.

- **Reserva:** crea un evento desde el día de llegada en la mañana (por ejemplo 09:00) hasta el día de salida a las 12:00. El día de salida queda bloqueado para aseo y mantención: el siguiente huésped puede llegar a la mañana siguiente.
- **Bloqueo** (uso propio, mantención): evento de "todo el día" que cubra esos días.
- El evento debe quedar como **Ocupado** (lo normal). Si se marca "Disponible", el sitio no lo cuenta.
- Un evento de "todo el día" bloquea exactamente los días que cubre.

### Respaldo: archivo reservas.json

Si alguna vez el calendario no está disponible, también se pueden anotar fechas en `reservas.json` (lápiz → agregar `{ "llegada": "2027-02-05", "salida": "2027-02-12" }` → Commit changes). El sitio suma ambas fuentes.

## Cambiar precios, feriados o teléfonos

Están al inicio del código en `index.html` (busca `RATE`, `FERIADOS` y `PHONES`). La conexión con el calendario está en `GCAL_ID` y `GCAL_KEY`.

## Registro automático de solicitudes

`apps-script/solicitudes.gs` es un script de Google Apps Script. Cuando un visitante pincha
"Enviar por WhatsApp", el sitio le envía la solicitud y el script crea un evento
"PENDIENTE – nombre" en el calendario "Solicitudes Los Tebos" y avisa por correo a los administradores.
El correo y el evento traen los botones **Aceptar reserva** y **Rechazar**: al aceptar (y confirmar),
la reserva pasa sola al calendario "Reservas Los Tebos" y las fechas se bloquean en el sitio.
La URL del script se pega en `SOLICITUD_URL` dentro de `index.html`.
