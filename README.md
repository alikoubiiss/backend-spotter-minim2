# EA-Proyecto-Backend

## Instalar las dependencias

```
npm install
```

Antes de arrancar, copia la plantilla de variables de entorno. Sin `JWT_SECRET` y `JWT_REFRESH_SECRET` la API
no arranca:

```
cp .env.example .env
```

## Ejecutar

Mientras programas, arranca la API en modo desarrollo; se reinicia sola cada vez que guardas un archivo:

```
npm run dev
```

Comprueba que responde en <http://localhost:1337/ping> (debe devolver `{"hello":"world"}`). La
documentación de la API está en <http://localhost:1337/api-docs>.

Para ejecutar la versión compilada, como en un servidor:

```
npm run build
npm start
```

`npm run build` compila de TypeScript a JavaScript en `build/`. Si cambias el código, vuelve a ejecutarlo
antes de `npm start`.

Para analizar el código con Oxlint (solo `src/`, porque `build/` es código generado):

```
npm run lint
```

Y para aplicar las correcciones automáticas que tenga:

```
npm run lint:fix
```

## Endpoints

Todo salvo `/auth/*`, `/ping` y `/api-docs` pide el token en la cabecera `Authorization: Bearer <token>`.

| Método | Ruta | Quién puede | Qué hace |
|---|---|---|---|
| POST | `/auth/register` | cualquiera | Crea un usuario `USER`: 201 `{ user }`, sin token |
| POST | `/auth/login` | cualquiera | Devuelve `{ token, refreshToken, user }` o 401 |
| POST | `/auth/admin/login` | solo `ADMIN` | Login del backoffice: 200 igual que `/auth/login`, 401 si las credenciales no son correctas, 403 si el usuario no es `ADMIN` |
| POST | `/auth/refresh` | su refresh token | Devuelve un `{ token }` nuevo o 401 |
| GET | `/users` | cualquier sesión | Lista de usuarios para el chat: solo `_id` y `name`. Un `ADMIN` ve todos; el resto, solo los activos |
| POST | `/users` | `ADMIN` | Crea un usuario: 201 `{ user }` |
| GET | `/users/:userId` | `ADMIN` | Devuelve `{ user }` o 404 |
| PUT | `/users/:userId` | `ADMIN` | Actualiza el usuario; devuelve `{ user }` y 404 si no existe |
| DELETE | `/users/:userId` | `ADMIN` | Borrado lógico (`isDeleted`): 204 o 404. Un admin no puede borrarse a sí mismo |
| DELETE | `/users/:userId/hard` | `ADMIN` | Borrado definitivo de la base de datos: 204 o 404 |
| GET | `/exercises` | cualquier sesión | Lista paginada de ejercicios, con buscador y filtro por categoría. Un `ADMIN` ve todos; el resto, solo los activos |
| POST | `/exercises` | `ADMIN` | Crea un ejercicio: 201 `{ exercise }` |
| GET | `/exercises/:exerciseId` | cualquier sesión | Devuelve `{ exercise }` o 404. Si el ejercicio está borrado, 404 para quien no es `ADMIN` |
| PUT | `/exercises/:exerciseId` | `ADMIN` | Actualiza el ejercicio; devuelve `{ exercise }` y 404 si no existe o está borrado |
| DELETE | `/exercises/:exerciseId` | `ADMIN` | Borrado lógico (`isDeleted`): 204 o 404 |
| DELETE | `/exercises/:exerciseId/hard` | `ADMIN` | Borrado definitivo; lo quita también de las rutinas: 204 o 404 |
| GET | `/workouts` | cualquier sesión | Lista paginada de rutinas, con buscador y filtro por día. Un `ADMIN` ve todas; el resto, solo las activas |
| POST | `/workouts` | `ADMIN` | Crea una rutina: 201 `{ workout }` |
| GET | `/workouts/:workoutId` | cualquier sesión | Devuelve `{ workout }` con sus ejercicios completos. Si la rutina está borrada, 404 para quien no es `ADMIN` |
| PUT | `/workouts/:workoutId` | `ADMIN` | Actualiza la rutina; devuelve `{ workout }` y 404 si no existe o está borrada |
| DELETE | `/workouts/:workoutId` | `ADMIN` | Borrado lógico (`isDeleted`): 204 o 404 |
| DELETE | `/workouts/:workoutId/hard` | `ADMIN` | Borrado definitivo de la base de datos: 204 o 404 |
| GET | `/workout-changes` | cualquier sesión | Historial de cambios paginado, con `populate` de rutina y autor. Filtros combinables: `search`, `workout`, `author`, `action`, `reverted`, `from`, `to`. Un `ADMIN` ve todo; el resto, solo lo suyo |
| GET | `/workout-changes/workout/:workoutId` | cualquier sesión | Historial de una rutina (mismos parámetros). 404 si la rutina no existe |
| GET | `/workout-changes/:changeId` | autor o `ADMIN` | Una entrada del historial. 403 si es de otro usuario |
| POST | `/workout-changes` | cualquier sesión | Registra a mano un cambio sobre una rutina. El autor sale del token: 201 `{ change }` |
| PUT | `/workout-changes/:changeId` | autor o `ADMIN` | Edita el motivo (`reason`) de la entrada. 403 si no eres el autor |
| POST | `/workout-changes/:changeId/revert` | `ADMIN` | **Revierte** el cambio: devuelve la rutina a su valor anterior. 409 si ya estaba revertido o la rutina cambió después |
| DELETE | `/workout-changes/:changeId` | autor o `ADMIN` | Borrado lógico de la entrada: 204 o 404 |
| DELETE | `/workout-changes/:changeId/hard` | autor o `ADMIN` | Borrado definitivo de la entrada: 204 o 404 |
| GET | `/ping` | cualquiera | Healthcheck: `{ hello: 'world' }` |

### Quién ve qué

Los listados de ejercicios, rutinas y usuarios, y el detalle de ejercicios y rutinas, son la misma ruta
para todo el mundo; lo que cambia es el contenido según el rol que va dentro del token:

- **`ADMIN`**: consulta todo, también los elementos borrados (`isDeleted: true`).
- **Cualquier otra sesión**: solo los elementos **activos**. Un elemento borrado no sale en los listados y su
  detalle responde 404, como si no existiera.

Un elemento está **activo** cuando su campo `isDeleted` es `false`. El borrado es siempre lógico: el documento
sigue en MongoDB con `isDeleted: true` y `deletedAt` con la fecha, y la API **no tiene ninguna ruta `DELETE`**.
Las escrituras (`POST` y `PUT`) son solo de `ADMIN`.

Sin sesión, cualquier ruta salvo `/auth/*`, `/ping` y `/api-docs` responde 401: el token se comprueba antes de
mirar el rol, y un rol insuficiente responde 403. Un usuario borrado tampoco puede entrar: `POST /auth/login`
y `POST /auth/refresh` responden 401 con sus credenciales, como si no existiera.

Los cuerpos que se envían:

- **Ejercicios**: `name`, `category` (una de `CHEST`, `BACK`, `LEGS`, `SHOULDERS`, `ARMS`, `CORE`, `CARDIO`),
  `sets` y `reps` (enteros, opcionales).
- **Rutinas**: `name`, `description` (opcional), `dayOfWeek` (de `MONDAY` a `SUNDAY`) y `exercises`, que se
  envía como lista de ids de ejercicio y se devuelve como lista de objetos `Exercise` completos al leer por id.
- **Usuarios**: `name`, `email`, `password` (8 caracteres como mínimo) y `role` (`ADMIN` o `USER`).

## Historial de cambios y reversión (Ejercicio tipo 3)

### Justificación de la entidad elegida
Para implementar el registro de auditoría y reversión se ha elegido la entidad **`Workout` (rutina)**:
- Es una entidad existente del proyecto diferente a `User`.
- Dispone de diversos tipos de datos: texto (`name`, `description`), enumerados (`dayOfWeek`), arrays de referencias a otros documentos (`exercises`) y borrado lógico (`isDeleted`).
- Cuenta con operaciones de modificación (`PUT`) y borrado sobre las que resulta coherente auditar cambios y permitir a un administrador restaurar valores previos.

### Modelo `WorkoutChange` ([src/models/WorkoutChange.ts](src/models/WorkoutChange.ts))
- `workout`: referencia a la rutina modificada (`ref: 'Workout'`).
- `author`: referencia al usuario autor (`ref: 'User'`). Se obtiene siempre de la sesión JWT (`req.user.id`) y nunca del body (si se envía en el body, se rechaza con 422).
- `action`: tipo de acción (`UPDATE`, `DELETE`, `REVERT`).
- `reason`: motivo opcional del cambio (máximo 200 caracteres).
- `changes`: array de subdocumentos con los detalles del cambio:
  - `field`: campo modificado (`name`, `description`, `dayOfWeek`, `exercises`, `isDeleted`).
  - `order`: número de orden del cambio dentro de la operación.
  - `oldValue` y `newValue`: valores anterior y nuevo (tipo Mixed según el campo).
  - `changedAt`: fecha del cambio.
- `reverted`, `revertedAt`, `revertedBy`: marcas de reversión.
- `revertOf`: en entradas de tipo `REVERT`, referencia a la entrada revertida.
- `isDeleted`, `deletedAt`: soporte para borrado lógico del propio registro.

### Funcionamiento de la auditoría
- **Auditoría automática:** En cada `PUT /workouts/:id` (`WorkoutService.updateWorkout`), se comparan los valores de la rutina antes y después de guardar mediante `diffWorkout`. Solo se registran los campos modificados efectivamente (ignorando peticiones sin cambios). Se compara contra los valores ya guardados en MongoDB para evitar desajustes provocados por el `trim` de Mongoose. El borrado lógico simple y múltiple también genera entradas con el cambio de `isDeleted`.
- **Auditoría manual:** Mediante `POST /workout-changes` es posible registrar manualmente un cambio sobre una rutina existente.

### Lógica de reversión (`POST /workout-changes/:changeId/revert`)
Permite a un usuario con rol `ADMIN` restaurar los valores que tenía la rutina antes de una modificación. Reglas de negocio (devuelve **409 Conflict** si no se cumplen):
1. La entrada no debe estar previamente revertida.
2. Cada campo modificado debe conservar el valor resultante de ese cambio; si ha habido modificaciones posteriores sobre ese campo, debe revertirse primero el cambio más reciente.
3. Si la rutina está borrada lógicamente, solo se puede revertir la entrada que provocó el borrado.
4. Si el nombre antiguo a restaurar ya está en uso por otra rutina activa, el índice único de MongoDB devuelve conflicto (409).

Al revertir, los valores previos se aplican sobre la rutina (`workout.save()`), la entrada se marca como revertida y se inserta una **nueva entrada de tipo `REVERT`** con los valores invertidos, preservando la trazabilidad completa del historial.

### Seguridad y permisos
- Todas las rutas están protegidas con el middleware `VerifyToken` (401 sin token o expirado).
- Solo el autor del registro o un `ADMIN` pueden consultar detalles (`GET /:id`), actualizar el motivo (`PUT /:id`) o eliminar (`DELETE /:id`).
- La reversión (`POST /:id/revert`) está reservada exclusivamente a administradores (403 para usuarios estándar).
- En el listado (`GET /workout-changes`), los administradores pueden consultar todas las entradas y filtrar por cualquier autor; los usuarios normales únicamente ven sus propios registros activos.

Swagger disponible en: <http://localhost:1337/api-docs> (etiqueta **WorkoutChanges**).

## Estructura del proyecto

```
src/
  server.ts        Punto de entrada: conecta con MongoDB, registra middleware y rutas, y arranca el servidor y el chat
  seed.ts          Script que llena la base de datos con los datos de ejemplo
  migrate-roles.ts Script de una sola vez: pasa los roles antiguos (admin, user) a ADMIN y USER
  seed-data.ts     Los datos de ejemplo: usuarios, ejercicios y rutinas
  config/
    config.ts        Lee las variables de entorno y las reúne en un objeto config
    swagger.ts       Monta el documento de Swagger con los esquemas de Joi y las rutas
  library/
    Logging.ts       Mensajes de consola con fecha y color (info, warning, error)
  routes/          El mapa de URLs: qué petición va a qué controlador
    Auth.ts, Users.ts, Exercise.ts, Workout.ts, WorkoutChange.ts
  controllers/     Leen la petición (req), llaman al servicio y eligen la respuesta (res)
    Auth.ts, Users.ts, Exercise.ts, Workout.ts, WorkoutChange.ts
  services/        Leen y escriben en la base de datos a través de los modelos. No saben que existe HTTP
    AuthService.ts, UserService.ts, ExerciseService.ts, WorkoutService.ts, WorkoutChangeService.ts
  models/          Esquemas de Mongoose: qué campos tiene cada documento y de qué tipo
    User.ts, Exercise.ts, Workout.ts, WorkoutChange.ts, Message.ts
  middleware/      Lo que se ejecuta entre la ruta y el controlador
    VerifyToken.ts   Comprueba el token de la cabecera Authorization y deja el usuario en req.user (401)
    RequireRole.ts   Deja pasar solo a un rol concreto (403)
    Joi.ts           Guardas: validan el body (422) y el id de la URL (400)
    SocketAuth.ts    Lo mismo que VerifyToken, para la conexión del chat
    Cors.ts          Cabeceras de CORS, configuradas con CORS_ORIGIN
    Logger.ts        Escribe en consola cada petición y su código de respuesta
    ErrorHandler.ts  Convierte cualquier error en su código: 400, 401, 404, 409, 422 o 500
  types/           Tipos compartidos: el payload de los tokens, los eventos del chat y req.user de Express
  utils/
    password.ts      Cifra y comprueba contraseñas con scrypt
```
