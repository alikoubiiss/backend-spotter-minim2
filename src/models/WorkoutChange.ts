import mongoose, { Document, Schema, Types } from 'mongoose';

// Campos de una rutina que quedan registrados en el historial (y que se pueden revertir).
export const AUDITED_FIELDS = ['name', 'description', 'dayOfWeek', 'exercises', 'isDeleted'] as const;
export type AuditedField = (typeof AUDITED_FIELDS)[number];

// Tipo de operacion que ha generado la entrada del historial.
// UPDATE: se han modificado datos de la rutina. DELETE: borrado logico. REVERT: un admin ha revertido otra entrada.
export const CHANGE_ACTIONS = ['UPDATE', 'DELETE', 'REVERT'] as const;
export type ChangeAction = (typeof CHANGE_ACTIONS)[number];

// Un cambio concreto dentro de una entrada: que campo se ha tocado y como era antes y despues.
// Subdocumento del vector "changes" con los detalles del campo modificado.
export interface IFieldChange {
    field: AuditedField;
    order: number;
    oldValue: unknown;
    newValue: unknown;
    changedAt: Date;
}

// Datos de una entrada del registro de auditoria.
export interface IWorkoutChange {
    // Rutina modificada
    workout: Types.ObjectId;

    // Usuario autor del cambio: sale siempre del token, nunca del body
    author: Types.ObjectId;

    action: ChangeAction;

    // Motivo opcional que explica el cambio
    reason?: string;

    // Vector de subdocumentos con los campos modificados
    changes: IFieldChange[];

    // Marca de reversion: se pone a true cuando un admin revierte esta entrada
    reverted: boolean;
    revertedAt?: Date | null;
    revertedBy?: Types.ObjectId | null;

    // En las entradas de tipo REVERT, apunta a la entrada que se ha revertido
    revertOf?: Types.ObjectId | null;

    // Borrado logico del propio registro
    isDeleted: boolean;
    deletedAt?: Date | null;
}

export interface IWorkoutChangeModel extends IWorkoutChange, Document {}

// Subdocumento de cada cambio. Sin _id propio: solo tiene sentido dentro de su entrada.
const FieldChangeSchema = new Schema(
    {
        field: { type: String, enum: AUDITED_FIELDS, required: true },
        order: { type: Number, default: 0 },
        oldValue: { type: Schema.Types.Mixed },
        newValue: { type: Schema.Types.Mixed },
        changedAt: { type: Date, default: Date.now }
    },
    { _id: false }
);

const WorkoutChangeSchema: Schema = new Schema(
    {
        workout: { type: Schema.Types.ObjectId, ref: 'Workout', required: true },

        author: { type: Schema.Types.ObjectId, ref: 'User', required: true },

        action: { type: String, enum: CHANGE_ACTIONS, default: 'UPDATE' },

        reason: { type: String, trim: true, maxlength: 200 },

        changes: { type: [FieldChangeSchema], default: [] },

        reverted: { type: Boolean, default: false },
        revertedAt: { type: Date, default: null },
        revertedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },

        revertOf: { type: Schema.Types.ObjectId, ref: 'WorkoutChange', default: null },

        isDeleted: { type: Boolean, default: false },
        deletedAt: { type: Date, default: null }
    },
    {
        timestamps: true,
        versionKey: false
    }
);

// Indice para consultar rapido el historial de una rutina, de lo mas nuevo a lo mas antiguo
WorkoutChangeSchema.index({ workout: 1, createdAt: -1 });

export default mongoose.model<IWorkoutChangeModel>('WorkoutChange', WorkoutChangeSchema);
