# OHANA 0.2.3

- Compras incorpora Sugerencia de compras junto a la orden existente. El disparador es disponible menor o igual al mínimo. El objetivo es el promedio de mínimo y máximo, o el mínimo cuando no hay máximo. Sin mínimo, la sugerencia es cero. Los límites invertidos se señalan para corrección.
- La última compra proviene de recepciones vigentes. Las cotizaciones comparables se convierten a la unidad base y se comparan por moneda. La propuesta mantiene importes separados por moneda y los precios estimados quedan fuera del maestro.
- Las variantes compradas se pueden incluir en la propuesta copiable. La orden y la recepción existentes admiten materiales. El mínimo a nivel de producto se aplica a la sugerencia solo cuando hay una variante activa. En productos con varias variantes no se replica el mínimo del producto. Las órdenes no están vinculadas a recepciones parciales, por lo que no se calcula un saldo pendiente de recibir.
- Materiales incorpora pestañas con valores persistentes y guarda por separado el maestro y las presentaciones. Fondos incorpora accesos por fondo. Listas de precios conserva la tabla y añade tarjetas y filtros.
- La migración `20261128100000_supply_planning_read.sql` agrega una función de lectura con verificación de permisos por empresa. Las propuestas no generan compras confirmadas, movimientos ni pagos.
- Punto de restauración `8bb066643d082bffb42242eaced764506d1d5252`. Revertir el frontend restaura el flujo anterior. La función de lectura puede quedar instalada.
