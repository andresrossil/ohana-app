# OHANA 0.2.5

Inicio incorpora el reporte «Faltantes por pedidos pendientes» para perfiles con acceso a Ventas e Inventario. La consulta agrega la demanda sin reserva por variante y reutiliza el saldo disponible del Kardex. La curación registrada y las cantidades preliminares atribuibles se distinguen. La curación sin variante se indica a nivel de producto y queda fuera del cálculo posterior por variante.

La confirmación conserva su validación y ahora adjunta datos estructurados al mismo error de existencias. Ventas presenta el aviso en tarjetas compactas. El reporte permite abrir cada pedido con el diálogo existente.

Migración aditiva `20261129090000_pending_order_shortages.sql`. No modifica registros históricos. Punto de restauración `629627c` (etiqueta local `before-order-shortages-0.2.4`). El frontend anterior continúa interpretando el mismo mensaje de error.
