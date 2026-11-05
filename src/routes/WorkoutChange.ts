import express from 'express';

import controller from '../controllers/WorkoutChange';

import { Schemas, ValidateId, ValidateJoi, ValidateQuery } from '../middleware/Joi';
import { RequireRole } from '../middleware/RequireRole';

// Router del historial de cambios (auditoria) de las rutinas.
// En server.ts se monta detras de VerifyToken: sin token valido todas estas rutas responden 401.
const router = express.Router();

/**
 * @openapi
 * /workout-changes:
 *   get:
 *     tags: [WorkoutChanges]
 *     summary: Lista el historial de cambios con paginación, buscador y filtros
 *     description: >
 *       Paginado en el servidor. Cada entrada lleva la rutina y el autor ya resueltos (populate).
 *       Los filtros se pueden combinar en la misma petición. Un ADMIN ve todas las entradas
 *       (también las borradas) y puede filtrar por autor; el resto de usuarios solo ve las suyas.
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 10 }
 *       - in: query
 *         name: search
 *         description: Texto que debe contener el motivo o el nombre de un campo modificado (sin distinguir mayúsculas)
 *         schema: { type: string }
 *       - in: query
 *         name: workout
 *         description: Solo las entradas de esta rutina
 *         schema: { type: string, pattern: '^[0-9a-fA-F]{24}$' }
 *       - in: query
 *         name: author
 *         description: Solo las entradas de este autor (solo lo tiene en cuenta un ADMIN)
 *         schema: { type: string, pattern: '^[0-9a-fA-F]{24}$' }
 *       - in: query
 *         name: action
 *         schema: { type: string, enum: [UPDATE, DELETE, REVERT] }
 *       - in: query
 *         name: reverted
 *         description: true para las ya revertidas, false para las que todavía se pueden revertir
 *         schema: { type: boolean }
 *       - in: query
 *         name: from
 *         description: Entradas creadas desde esta fecha (ISO 8601)
 *         schema: { type: string, format: date-time }
 *       - in: query
 *         name: to
 *         description: Entradas creadas hasta esta fecha (ISO 8601)
 *         schema: { type: string, format: date-time }
 *       - in: query
 *         name: sort
 *         description: Columna por la que se ordena (por defecto createdAt)
 *         schema: { type: string, enum: [createdAt, action] }
 *       - in: query
 *         name: order
 *         description: Sentido del orden (por defecto desc, lo más reciente primero)
 *         schema: { type: string, enum: [asc, desc], default: desc }
 *     responses:
 *       200:
 *         description: Una página del historial
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 changes:
 *                   type: array
 *                   items: { $ref: '#/components/schemas/WorkoutChange' }
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     page: { type: integer }
 *                     limit: { type: integer }
 *                     total: { type: integer }
 *                     totalPages: { type: integer }
 *                     hasNextPage: { type: boolean }
 *                     hasPrevPage: { type: boolean }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       422: { $ref: '#/components/responses/Unprocessable' }
 */
router.get('/', ValidateQuery(Schemas.query.workoutChange), controller.listChanges);

/**
 * @openapi
 * /workout-changes:
 *   post:
 *     tags: [WorkoutChanges]
 *     summary: Registra a mano un cambio sobre una rutina
 *     description: >
 *       Normalmente el historial se rellena solo al modificar o borrar una rutina. Este endpoint sirve para
 *       dejar constancia de un cambio hecho por otra vía. El autor es el usuario del token: si el body trae
 *       un campo author se rechaza con 422. La rutina debe existir (404) y no se puede repetir un campo en
 *       la misma entrada (409).
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/WorkoutChangeInput' }
 *     responses:
 *       201:
 *         description: Entrada creada
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 change: { $ref: '#/components/schemas/WorkoutChange' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       409: { $ref: '#/components/responses/Conflict' }
 *       422: { $ref: '#/components/responses/Unprocessable' }
 */
router.post('/', ValidateJoi(Schemas.workoutChange.create), controller.createChange);

/**
 * @openapi
 * /workout-changes/workout/{workoutId}:
 *   get:
 *     tags: [WorkoutChanges]
 *     summary: Historial de una rutina concreta
 *     description: Acepta los mismos parámetros de paginación, búsqueda y filtros que el listado general. 404 si la rutina no existe.
 *     parameters:
 *       - in: path
 *         name: workoutId
 *         required: true
 *         schema: { type: string, pattern: '^[0-9a-fA-F]{24}$' }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 10 }
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: action
 *         schema: { type: string, enum: [UPDATE, DELETE, REVERT] }
 *       - in: query
 *         name: reverted
 *         schema: { type: boolean }
 *     responses:
 *       200:
 *         description: Una página del historial de la rutina
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 changes:
 *                   type: array
 *                   items: { $ref: '#/components/schemas/WorkoutChange' }
 *                 pagination: { type: object }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       422: { $ref: '#/components/responses/Unprocessable' }
 */
// Va antes de /:changeId para que "workout" no se tome por un id
router.get('/workout/:workoutId', ValidateId('workoutId'), ValidateQuery(Schemas.query.workoutChange), controller.listWorkoutHistory);

/**
 * @openapi
 * /workout-changes/{changeId}:
 *   get:
 *     tags: [WorkoutChanges]
 *     summary: Devuelve una entrada del historial
 *     description: Solo su autor o un ADMIN. Una entrada de otro usuario responde 403 a quien no es admin.
 *     parameters:
 *       - in: path
 *         name: changeId
 *         required: true
 *         schema: { type: string, pattern: '^[0-9a-fA-F]{24}$' }
 *     responses:
 *       200:
 *         description: La entrada, con la rutina y el autor resueltos
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 change: { $ref: '#/components/schemas/WorkoutChange' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 */
router.get('/:changeId', ValidateId('changeId'), controller.readChange);

/**
 * @openapi
 * /workout-changes/{changeId}:
 *   put:
 *     tags: [WorkoutChanges]
 *     summary: Edita el motivo de una entrada
 *     description: >
 *       Solo se puede cambiar el motivo; los cambios registrados no se editan porque es un registro de auditoría.
 *       Solo su autor o un ADMIN (403 en caso contrario).
 *     parameters:
 *       - in: path
 *         name: changeId
 *         required: true
 *         schema: { type: string, pattern: '^[0-9a-fA-F]{24}$' }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reason]
 *             properties:
 *               reason: { type: string, maxLength: 200, example: Motivo corregido }
 *     responses:
 *       200:
 *         description: Entrada actualizada
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 change: { $ref: '#/components/schemas/WorkoutChange' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       422: { $ref: '#/components/responses/Unprocessable' }
 */
router.put('/:changeId', ValidateId('changeId'), ValidateJoi(Schemas.workoutChange.update), controller.updateChange);

/**
 * @openapi
 * /workout-changes/{changeId}/revert:
 *   post:
 *     tags: [WorkoutChanges]
 *     summary: Revierte un cambio (solo ADMIN)
 *     description: >
 *       Devuelve la rutina a los valores que tenía antes del cambio y guarda una nueva entrada de tipo REVERT.
 *       Responde 409 si la entrada ya estaba revertida, si la rutina se ha modificado después de este cambio
 *       (hay que revertir antes los más recientes), si la rutina está borrada o si el nombre antiguo ya lo usa
 *       otra rutina. 404 si la entrada o la rutina ya no existen. 403 si no eres ADMIN.
 *     parameters:
 *       - in: path
 *         name: changeId
 *         required: true
 *         schema: { type: string, pattern: '^[0-9a-fA-F]{24}$' }
 *     responses:
 *       200:
 *         description: Cambio revertido
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 change: { $ref: '#/components/schemas/WorkoutChange' }
 *                 revertEntry: { $ref: '#/components/schemas/WorkoutChange' }
 *                 workout: { $ref: '#/components/schemas/Workout' }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
router.post('/:changeId/revert', RequireRole('ADMIN'), ValidateId('changeId'), controller.revertChange);

/**
 * @openapi
 * /workout-changes/{changeId}:
 *   delete:
 *     tags: [WorkoutChanges]
 *     summary: Borrado lógico de una entrada
 *     description: Marca la entrada como borrada (isDeleted). Solo su autor o un ADMIN (403 en caso contrario).
 *     parameters:
 *       - in: path
 *         name: changeId
 *         required: true
 *         schema: { type: string, pattern: '^[0-9a-fA-F]{24}$' }
 *     responses:
 *       204: { description: Entrada borrada lógicamente }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 */
router.delete('/:changeId', ValidateId('changeId'), controller.softDeleteChange);

/**
 * @openapi
 * /workout-changes/{changeId}/hard:
 *   delete:
 *     tags: [WorkoutChanges]
 *     summary: Borrado definitivo de una entrada
 *     description: Elimina la entrada de la base de datos. No se puede deshacer. Solo su autor o un ADMIN (403 en caso contrario).
 *     parameters:
 *       - in: path
 *         name: changeId
 *         required: true
 *         schema: { type: string, pattern: '^[0-9a-fA-F]{24}$' }
 *     responses:
 *       204: { description: Entrada eliminada de la base de datos }
 *       400: { $ref: '#/components/responses/BadRequest' }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 *       403: { $ref: '#/components/responses/Forbidden' }
 *       404: { $ref: '#/components/responses/NotFound' }
 */
router.delete('/:changeId/hard', ValidateId('changeId'), controller.hardDeleteChange);

export = router;
