# Compras y Fondos

Punto de restauración local: `restore/purchases-funds` (`0cf441e`, versión 0.2.15).

## Documento y movimientos

La cabecera privada de compra conserva el mismo ID durante el borrador, la recepción completa y la anulación. Una cabecera anterior a la integración tiene estado nulo y se consulta por el listado histórico. Las líneas de inventario se crean mediante la función existente de recepción y quedan vinculadas a esa cabecera.

La clasificación usa el ID del tipo y el ID del fondo de la misma empresa. La recepción recalcula la proyección con el libro bloqueado para escritura, respeta las restricciones de clasificación y requiere el permiso de administración para aceptar faltantes. El importe máximo autorizado se compara por fondo con el faltante vigente. La anulación exige el motivo y ejecuta la reversión existente de inventario antes de completar la transacción con los abonos vinculados a los cargos originales.

Los gastos marcados como costo de adquisición se reparten dentro de la única recepción según el importe neto del material. El redondeo acumulado asigna exactamente el importe del gasto. El fondo del gasto recibe un único cargo, aunque el gasto se incorpore al costo de los materiales.

## Validación y despliegue

Se reconstruyó el esquema de OHANA en PostgreSQL local a partir de todas las migraciones, con el esquema mínimo de Auth y Storage. Las pruebas usan funciones reales de Kardex, recepción, fondos y anulación. El caso reproducible está en `supabase/tests/purchase_fund_integration.sql`.

1. Aplicar la migración de integración compatible con la interfaz anterior.
2. Publicar y verificar la versión nueva antes de aplicar los bloqueos de recepción antigua y clasificación obligatoria.
3. Comparar las huellas del libro, los saldos, las existencias y las recepciones históricas alrededor de la publicación.
4. Asociar los tipos con fondos activos en **Compras → Tipos y fondos**. Las empresas sin fondos pueden crear uno en cero. No se deducen asociaciones por nombres.

## Recuperación

El punto de referencia del frontend es `0cf441e6222dd5bb0b722e4d566c4ffaf9b7d3b7`. Antes de volver a una versión anterior, verificar si existen compras integradas. Si ya existen, conservar las tablas, las funciones, el historial y las rutas de consulta y anulación. Aplicar un arreglo hacia adelante o pausar temporalmente las confirmaciones manteniendo la consulta. No restaurar una copia anterior de la base ni reabrir la ruta antigua de recepción para compras integradas. Si se debe revertir una compra, usar su anulación controlada y conciliar sus movimientos vinculados.
