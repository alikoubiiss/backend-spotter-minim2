import mongoose from 'mongoose';
import Workout from '../models/Workout';
import WorkoutChange, { AUDITED_FIELDS, AuditedField, ChangeAction, IFieldChange } from '../models/WorkoutChange';
import { buildPageInfo, buildSort, escapeRegex, getSkip } from '../utils/pagination';

// Error con codigo HTTP. El ErrorHandler usa error.status cuando esta entre 400 y 499,
// asi que lanzando uno de estos el cliente recibe directamente el codigo y el mensaje.
export class HttpError extends Error {
    status: number;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

// Cambio tal y como llega al servicio (sin la fecha ni el orden, que pone el servicio)
export type ChangeInput = { field: AuditedField; oldValue: unknown; newValue: unknown };

// Campos que se cargan al hacer populate de las relaciones
const WORKOUT_POPULATE = { path: 'workout', select: 'name dayOfWeek isDeleted' };
const AUTHOR_POPULATE = { path: 'author', select: 'name email role' };
const REVERTED_BY_POPULATE = { path: 'revertedBy', select: 'name email' };

// ---------- Utilidades para comparar valores ----------

// Convierte el valor de un campo a algo comparable: la lista de ejercicios pasa a lista de textos
// y una descripcion vacia o inexistente cuenta como ''.
const normalize = (field: AuditedField, value: any): any => {
    if (field === 'exercises') {
        return (value ?? []).map((id: any) => String(id));
    }
    if (field === 'description') {
        return value ?? '';
    }
    return value;
};

const sameValue = (field: AuditedField, a: any, b: any): boolean => JSON.stringify(normalize(field, a)) === JSON.stringify(normalize(field, b));

// Construye el vector de subdocumentos a partir de la lista de cambios
const toSubdocuments = (changes: ChangeInput[]): IFieldChange[] => {
    const changedAt = new Date();
    return changes.map((change, index) => ({
        field: change.field,
        order: index,
        oldValue: normalize(change.field, change.oldValue),
        newValue: normalize(change.field, change.newValue),
        changedAt
    }));
};

// Comparamos los valores ya guardados (no los que llegan en el body):
// Ojo: Mongoose recorta espacios (trim) al guardar y si comparabamos antes del save
// guardaba espacios sobrantes que luego hacian fallar el revert con un 409 falso.
export const diffWorkout = (before: any, after: any, touched: string[]): ChangeInput[] => {
    const changes: ChangeInput[] = [];

    for (const field of AUDITED_FIELDS) {
        if (!touched.includes(field)) {
            continue;
        }
        if (!sameValue(field, before[field], after[field])) {
            changes.push({ field, oldValue: before[field], newValue: after[field] });
        }
    }

    return changes;
};

// ---------- Registro automatico (lo usa WorkoutService) ----------

// Guarda una entrada en el historial. Si no hay cambios no guarda nada.
export const recordChange = async (workoutId: string | mongoose.Types.ObjectId, authorId: string, action: ChangeAction, changes: ChangeInput[], reason?: string) => {
    if (changes.length === 0) {
        return null;
    }

    return WorkoutChange.create({ workout: workoutId, author: authorId, action, reason, changes: toSubdocuments(changes) });
};

// ---------- CRUD del registro ----------

// Parametros del listado ya validados por ValidateQuery
export type ListChangesInput = {
    page: number;
    limit: number;
    search?: string;
    workout?: string;
    author?: string;
    action?: ChangeAction;
    reverted?: boolean;
    from?: Date;
    to?: Date;
    sort?: string;
    order?: 'asc' | 'desc';
};

// Devuelve una pagina del historial con populate de la rutina y del autor.
// Un ADMIN ve todas las entradas (tambien las borradas) y puede filtrar por autor;
// el resto de usuarios solo ve las suyas y las activas.
// Filtros combinables: search (texto en motivo o campo), workout, author, action, reverted y rango de fechas.
export const listChanges = async (query: ListChangesInput, user: { id: string; isAdmin: boolean }, forcedWorkout?: string) => {
    const { page, limit, search, workout, author, action, reverted, from, to, sort, order } = query;

    const filter: Record<string, unknown> = user.isAdmin ? {} : { isDeleted: false, author: user.id };

    if (user.isAdmin && author) {
        filter.author = author;
    }

    const workoutFilter = forcedWorkout ?? workout;
    if (workoutFilter) {
        filter.workout = workoutFilter;
    }

    if (action) {
        filter.action = action;
    }

    if (reverted !== undefined) {
        filter.reverted = reverted;
    }

    if (from || to) {
        filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    }

    // Buscador de texto: en el motivo o en el nombre de alguno de los campos modificados
    if (search) {
        const regex = new RegExp(escapeRegex(search), 'i');
        filter.$or = [{ reason: regex }, { 'changes.field': regex }];
    }

    const [changes, total] = await Promise.all([
        WorkoutChange.find(filter)
            .sort(buildSort(sort, order, 'createdAt'))
            .skip(getSkip(page, limit))
            .limit(limit)
            .populate(WORKOUT_POPULATE)
            .populate(AUTHOR_POPULATE)
            .populate(REVERTED_BY_POPULATE),
        WorkoutChange.countDocuments(filter)
    ]);

    return { changes, pagination: buildPageInfo(page, limit, total) };
};

// Busca una entrada por id con sus relaciones cargadas.
// Una entrada borrada logicamente solo la ve un ADMIN.
export const getChangeById = (changeId: string, isAdmin: boolean) => {
    const filter = isAdmin ? { _id: changeId } : { _id: changeId, isDeleted: false };
    return WorkoutChange.findOne(filter).populate(WORKOUT_POPULATE).populate(AUTHOR_POPULATE).populate(REVERTED_BY_POPULATE);
};

// Comprueba que quien hace la peticion es el autor de la entrada o un admin (si no, 403)
export const assertOwnerOrAdmin = (change: { author: mongoose.Types.ObjectId | { _id: mongoose.Types.ObjectId } }, user: { id: string; isAdmin: boolean }) => {
    const authorId = String('_id' in change.author ? change.author._id : change.author);

    if (!user.isAdmin && authorId !== user.id) {
        throw new HttpError(403, 'Solo el autor o un admin puede hacer esto');
    }
};

// Crea una entrada a mano, para dejar constancia de un cambio hecho fuera de la API.
// El autor viene del token. La rutina tiene que existir (404) y la entrada no puede repetir un campo (409).
export const createChange = async (data: { workout: string; reason?: string; changes: ChangeInput[] }, authorId: string) => {
    const workout = await Workout.findById(data.workout);

    if (!workout) {
        throw new HttpError(404, 'La rutina no existe');
    }

    const fields = data.changes.map((change) => change.field);
    if (new Set(fields).size !== fields.length) {
        throw new HttpError(409, 'No se puede registrar dos veces el mismo campo en una entrada');
    }

    // Igual que Mongoose en la rutina, quitamos los espacios de los textos para que el valor registrado coincida con el guardado
    const changes = data.changes.map((item) => ({
        ...item,
        oldValue: typeof item.oldValue === 'string' ? item.oldValue.trim() : item.oldValue,
        newValue: typeof item.newValue === 'string' ? item.newValue.trim() : item.newValue
    }));

    const change = await recordChange(workout._id, authorId, 'UPDATE', changes, data.reason);

    return getChangeById(String(change!._id), true);
};

// Actualiza el motivo de una entrada. Los cambios registrados no se editan: es un registro de auditoria.
export const updateReason = async (changeId: string, reason: string | undefined) => {
    return WorkoutChange.findOneAndUpdate({ _id: changeId, isDeleted: false }, { reason }, { new: true })
        .populate(WORKOUT_POPULATE)
        .populate(AUTHOR_POPULATE)
        .populate(REVERTED_BY_POPULATE);
};

// Borrado logico de una entrada
export const softDeleteChange = (changeId: string) => {
    return WorkoutChange.findOneAndUpdate({ _id: changeId, isDeleted: false }, { isDeleted: true, deletedAt: new Date() }, { new: true });
};

// Borrado definitivo de una entrada
export const hardDeleteChange = (changeId: string) => {
    return WorkoutChange.findByIdAndDelete(changeId);
};

// ---------- Reversion ----------

// Revierte una entrada: devuelve la rutina a los valores que tenia antes del cambio.
// Reglas de negocio (409 si no se cumplen):
//   - la entrada no puede estar ya revertida;
//   - la rutina debe seguir como la dejo ese cambio; si alguien la modifico despues, hay que revertir antes ese cambio mas nuevo;
//   - una rutina borrada solo se puede restaurar revirtiendo el propio borrado.
// Ademas guarda una nueva entrada REVERT en el historial, para que no se pierda nada.
export const revertChange = async (changeId: string, adminId: string) => {
    const change = await WorkoutChange.findOne({ _id: changeId, isDeleted: false });

    if (!change) {
        throw new HttpError(404, 'not found');
    }

    if (change.reverted) {
        throw new HttpError(409, 'Este cambio ya ha sido revertido');
    }

    const workout = await Workout.findById(change.workout);

    if (!workout) {
        throw new HttpError(404, 'La rutina de este cambio ya no existe');
    }

    const touchesDeletion = change.changes.some((item) => item.field === 'isDeleted');
    if (workout.isDeleted && !touchesDeletion) {
        throw new HttpError(409, 'La rutina esta borrada: restaurala antes de revertir este cambio');
    }

    // Comprobamos que cada campo sigue valiendo lo que dejo el cambio
    const current: any = workout.toObject();
    for (const item of change.changes) {
        if (!sameValue(item.field, current[item.field], item.newValue)) {
            throw new HttpError(409, `El campo ${item.field} ha cambiado despues de este cambio: revierte primero los cambios mas recientes`);
        }
    }

    // Aplicamos los valores antiguos. Se usa save() para que salten los indices unicos:
    // si el nombre antiguo ya lo tiene otra rutina, MongoDB da 11000 y el ErrorHandler responde 409.
    for (const item of change.changes) {
        if (item.field === 'exercises') {
            workout.set('exercises', ((item.oldValue as any) ?? []).map((id: any) => new mongoose.Types.ObjectId(id)));
        } else if (item.field === 'isDeleted') {
            workout.set('isDeleted', item.oldValue as boolean);
            workout.set('deletedAt', item.oldValue ? new Date() : null);
        } else {
            workout.set(item.field, item.oldValue);
        }
    }
    await workout.save();

    change.reverted = true;
    change.revertedAt = new Date();
    change.revertedBy = new mongoose.Types.ObjectId(adminId);
    await change.save();

    // Nueva entrada con los valores intercambiados
    const revertEntry = await WorkoutChange.create({
        workout: workout._id,
        author: adminId,
        action: 'REVERT',
        reason: `Reversion del cambio ${String(change._id)}`,
        revertOf: change._id,
        changes: toSubdocuments(change.changes.map((item) => ({ field: item.field, oldValue: item.newValue, newValue: item.oldValue })))
    });

    return {
        change: await getChangeById(String(change._id), true),
        revertEntry: await getChangeById(String(revertEntry._id), true),
        workout: await Workout.findById(workout._id).populate('exercises')
    };
};

export default {
    diffWorkout,
    recordChange,
    listChanges,
    getChangeById,
    assertOwnerOrAdmin,
    createChange,
    updateReason,
    softDeleteChange,
    hardDeleteChange,
    revertChange
};
