# Casa Los Tebos

Sitio web de Casa Los Tebos, casa de playa con piscina en Puchuncaví.

## Cómo marcar una reserva en el calendario

Las reservas se anotan en el calendario de Google **"Reservas Casa Los Tebos"** (compartido entre los administradores). El sitio lo lee y marca esos días como ocupados en uno o dos minutos. Los visitantes solo ven "ocupado": nunca nombres ni detalles.

- **Reserva:** crea un evento desde el día de llegada a las 15:00 hasta el día de salida a las 11:00. El día de salida queda libre para el siguiente huésped.
- **Bloqueo** (uso propio, mantención): evento de "todo el día" que cubra esos días.
- El evento debe quedar como **Ocupado** (lo normal). Si se marca "Disponible", el sitio no lo cuenta.
- Si un evento termina después de las 15:00, esa noche también se marca ocupada.

### Respaldo: archivo reservas.json

Si alguna vez el calendario no está disponible, también se pueden anotar fechas en `reservas.json` (lápiz → agregar `{ "llegada": "2027-02-05", "salida": "2027-02-12" }` → Commit changes). El sitio suma ambas fuentes.

## Cambiar precios, feriados o teléfonos

Están al inicio del código en `index.html` (busca `RATE`, `FERIADOS` y `PHONES`). La conexión con el calendario está en `GCAL_ID` y `GCAL_KEY`.
