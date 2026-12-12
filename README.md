# Casa Los Tebos

Sitio web de Casa Los Tebos, casa de playa con piscina en Puchuncaví.

## Cómo marcar una reserva en el calendario

1. Entra a este repositorio en github.com y abre el archivo `reservas.json`.
2. Toca el ícono del lápiz (Edit) arriba a la derecha.
3. Agrega una línea por reserva dentro de `"reservas": [ ... ]`, por ejemplo:

   ```json
   { "llegada": "2027-02-05", "salida": "2027-02-12", "nota": "reserva" },
   ```

   - Fechas en formato AAAA-MM-DD.
   - `salida` es el día en que se van: esa noche queda libre para el siguiente huésped.
   - Todas las líneas llevan una coma al final, **menos la última**.
   - La `nota` es opcional. Ojo: este archivo es público, así que no pongas nombres, teléfonos ni datos privados.
4. Toca **Commit changes**. En uno o dos minutos el calendario del sitio se actualiza.

Para borrar una reserva, elimina su línea (y revisa que la última no quede con coma).

## Cambiar precios, feriados o teléfonos

Están al inicio del código en `index.html` (busca `RATE`, `FERIADOS` y `PHONES`).
