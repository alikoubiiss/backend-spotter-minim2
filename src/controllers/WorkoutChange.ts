import { NextFunction, Request, Response } from 'express';
import Workout from '../models/Workout';
import WorkoutChangeService from '../services/WorkoutChangeService';

// El autor y el rol salen siempre del token (req.user), nunca del body.
const currentUser = (req: Request) => ({ id: req.user!.id, isAdmin: req.user!.role === 'ADMIN' });

// Listado paginado del historial, con populate y filtros combinables
const listChanges = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const result = await WorkoutChangeService.listChanges(res.locals.query, currentUser(req));
        res.status(200).json(result);
    } catch (error) {
        next(error);
    }
};

// Historial de una rutina concreta. 404 si la rutina no existe
const listWorkoutHistory = async (req: Request<{ workoutId: string }>, res: Response, next: NextFunction) => {
    try {
        const exists = await Workout.exists({ _id: req.params.workoutId });

        if (!exists) {
            return res.status(404).json({ message: 'not found' });
        }

        const result = await WorkoutChangeService.listChanges(res.locals.query, currentUser(req), req.params.workoutId);
        res.status(200).json(result);
    } catch (error) {
        next(error);
    }
};

// Detalle de una entrada: 404 si no existe y 403 si es de otro usuario y quien pregunta no es admin
const readChange = async (req: Request<{ changeId: string }>, res: Response, next: NextFunction) => {
    try {
        const user = currentUser(req);
        const change = await WorkoutChangeService.getChangeById(req.params.changeId, user.isAdmin);

        if (!change) {
            return res.status(404).json({ message: 'not found' });
        }

        WorkoutChangeService.assertOwnerOrAdmin(change, user);

        res.status(200).json({ change });
    } catch (error) {
        next(error);
    }
};

// Crea una entrada a mano. El autor es el usuario del token
const createChange = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const change = await WorkoutChangeService.createChange(req.body, req.user!.id);
        res.status(201).json({ change });
    } catch (error) {
        next(error);
    }
};

// Edita el motivo de una entrada: solo su autor o un admin (403 en caso contrario)
const updateChange = async (req: Request<{ changeId: string }>, res: Response, next: NextFunction) => {
    try {
        const user = currentUser(req);
        const existing = await WorkoutChangeService.getChangeById(req.params.changeId, false);

        if (!existing) {
            return res.status(404).json({ message: 'not found' });
        }

        WorkoutChangeService.assertOwnerOrAdmin(existing, user);

        const change = await WorkoutChangeService.updateReason(req.params.changeId, req.body.reason);
        res.status(200).json({ change });
    } catch (error) {
        next(error);
    }
};

// Borrado logico: solo su autor o un admin
const softDeleteChange = async (req: Request<{ changeId: string }>, res: Response, next: NextFunction) => {
    try {
        const existing = await WorkoutChangeService.getChangeById(req.params.changeId, false);

        if (!existing) {
            return res.status(404).json({ message: 'not found' });
        }

        WorkoutChangeService.assertOwnerOrAdmin(existing, currentUser(req));

        await WorkoutChangeService.softDeleteChange(req.params.changeId);
        res.status(204).send();
    } catch (error) {
        next(error);
    }
};

// Borrado definitivo: solo su autor o un admin. Funciona tambien con entradas ya borradas logicamente
const hardDeleteChange = async (req: Request<{ changeId: string }>, res: Response, next: NextFunction) => {
    try {
        const existing = await WorkoutChangeService.getChangeById(req.params.changeId, true);

        if (!existing) {
            return res.status(404).json({ message: 'not found' });
        }

        WorkoutChangeService.assertOwnerOrAdmin(existing, currentUser(req));

        await WorkoutChangeService.hardDeleteChange(req.params.changeId);
        res.status(204).send();
    } catch (error) {
        next(error);
    }
};

// Revierte un cambio (la ruta ya exige rol ADMIN)
const revertChange = async (req: Request<{ changeId: string }>, res: Response, next: NextFunction) => {
    try {
        const result = await WorkoutChangeService.revertChange(req.params.changeId, req.user!.id);
        res.status(200).json(result);
    } catch (error) {
        // Los errores con codigo propio (404, 409) los resuelve el ErrorHandler a traves de error.status
        next(error);
    }
};

export default { listChanges, listWorkoutHistory, readChange, createChange, updateChange, softDeleteChange, hardDeleteChange, revertChange };
