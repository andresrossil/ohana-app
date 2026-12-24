// Match exact messages from deployed SQL so other server messages and data stay intact.
const legacyMessages = new Map(
  [
    "No tienes permisos para configurar mínimos",
    "Acción no válida",
    "La cantidad de lotes para el máximo debe ser igual o mayor que la del mínimo",
    "Los materiales, las fórmulas o la configuración cambiaron. Vuelve a calcular antes de aplicar los mínimos y máximos",
    "Selecciona Actualizar o Mantener para mínimo y máximo",
    "Un documento numerado conserva su cliente y número",
    "Un pedido numerado conserva su cliente y número",
    "El cliente necesita un código para numerar el pedido",
  ].map(message => [message.replace(/[áéíóú]/g, "\uFFFD"), message]),
);

export function operationErrorText(message: string) {
  return legacyMessages.get(message) ?? message;
}
