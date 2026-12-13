// Catálogo de mensajes: HU v2.4 sección 5. Los marcados [SUPUESTO] están en specs/plan.md.
const CATALOG = {
  'DOC-01': [422, 'Seleccione el tipo de documento: DNI, Carnet de Extranjería o Pasaporte.'],
  'DOC-02': [422, 'El DNI debe tener exactamente 8 dígitos numéricos.'],
  'DOC-03': [422, 'El número de documento debe ser alfanumérico, sin espacios ni símbolos, de hasta 12 caracteres.'],
  'DOC-04': [409, 'Ya existe un paciente registrado con ese documento.'],
  'NOM-01': [422, 'Nombres y apellidos son obligatorios.'],
  'CEL-01': [422, 'El celular peruano debe tener 9 dígitos y empezar con 9.'],
  'CEL-02': [422, 'El celular internacional debe tener entre 4 y 12 dígitos numéricos.'],
  'CEL-03': [422, 'El código de país debe tener el formato +XX (hasta 4 caracteres, incluido el +).'],
  'CEL-04': [422, 'El celular alterno debe ser distinto al celular principal.'],
  'MAIL-01': [422, 'Ingrese un correo electrónico válido.'],
  'PAC-01': [404, 'El paciente no está registrado. Registre su ficha antes de programar la cita.'],
  'HOR-01': [409, 'El odontólogo ya tiene una cita en ese horario.'],
  'HOR-02': [409, 'El consultorio ya está ocupado en ese horario.'],
  'HOR-03': [422, 'No se puede programar una cita en una fecha u hora pasada.'],
  'HOR-04': [422, 'La cita debe iniciar en una hora en punto.'],
  'HOR-05': [409, 'El paciente ya tiene una cita en ese horario.'],
  'HOR-06': [422, 'No se puede programar una cita con más de 365 días de anticipación.'],
  'PAG-01': [422, 'No es posible confirmar la cita. Debe registrar primero el pago con la entidad financiera (o Yape/Plin) y el número de operación'],
  'PAG-02': [422, 'Seleccione la entidad financiera o billetera.'],
  'PAG-03': [422, 'El número de operación solo admite letras y números, sin espacios ni símbolos.'],
  'PAG-04': [422, 'El monto debe ser mayor a S/ 0.00, con máximo 2 decimales y hasta S/ 99,999.99.'],
  'PAG-05': [422, 'La fecha y hora de pago no puede ser futura ni posterior a la fecha y hora de la cita.'],
  'PAG-06': [422, 'Debe confirmar que el pago cubre el 100 % del costo de la cita.'],
  'CON-01': [422, 'No es posible confirmar la cita: su fecha ya pasó.'],
  'DUP-01': [202, 'El número de operación ya existe en el sistema. La cita requiere aprobación de un supervisor'],
  'SUP-01': [422, 'El sustento debe tener entre 10 y 500 caracteres.'],
  'SUP-02': [403, 'No tiene permisos para resolver operaciones duplicadas.'],
  'SUP-03': [409, 'La solicitud ya fue resuelta por otro usuario.'],
  'SUP-04': [409, 'La solicitud venció a las 24 h y la cita fue cancelada por duplicidad.'],
  'CAN-01': [422, 'Seleccione un motivo de cancelación.'],
  'CAN-02': [422, 'Especifique el motivo (entre 5 y 200 caracteres).'],
  'CAN-03': [409, 'La cita ya se encuentra cancelada.'],
  'CAN-04': [422, 'El motivo Duplicidad lo asigna solo el sistema.'],
  'CAN-05': [422, 'Indique el nuevo horario de la reprogramación.'],
  'NOT-01': [422, 'Se alcanzó el máximo de 3 reenvíos manuales para esta cita.'],
  'REP-01': [422, 'El rango de fechas no puede superar 1 año.'],
  'REP-02': [422, 'La fecha de inicio no puede ser posterior a la fecha de fin.'],
  'AUTH-00': [401, 'Usuario o clave incorrectos.'],
  'AUTH-01': [403, 'No tiene permisos para consultar reportes.'],
  'AUTH-02': [423, 'Cuenta bloqueada temporalmente por intentos fallidos. Intente nuevamente en 15 minutos.'],
  'AUTH-03': [401, 'Su sesión expiró. Inicie sesión nuevamente.'],
  'ROL-01': [403, 'Su rol no permite realizar esta acción.'],
  'EST-01': [409, 'La acción no aplica al estado actual de la cita.'],
  'GEN-404': [404, 'Recurso no encontrado.'],
  'GEN-400': [400, 'Solicitud inválida.'],
} as const;

export type Code = keyof typeof CATALOG;
export const message = (code: Code): string => CATALOG[code][1];

export class AppError extends Error {
  code: Code;
  status: number;
  constructor(code: Code) {
    super(CATALOG[code][1]);
    this.code = code;
    this.status = CATALOG[code][0];
  }
}

export function fail(code: Code): never { throw new AppError(code); }
