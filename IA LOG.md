# IA LOG - Backend

## Herramienta y modelo

- **Herramienta:** Claude .
- **Modelo:** Claude Sonnet 5.5 (`claude-sonnet-5-5`).

---

## Uso 1: Modelo Mongoose y subdocumentos

- **Pregunta:** Cómo definir el esquema de auditoría `WorkoutChange` en TypeScript para Mongoose con un array de subdocumentos embebidos sin `_id`.
- **Prompt literal:**
  > "quiero crear el modelo WorkoutChange en Mongoose para auditar Workout. Necesito guardar author (ref User), action (UPDATE, DELETE, REVERT), reason y un array de changes con field, order, oldValue, newValue y changedAt. Como hago para que el subdocumento embebido no me genere un _id propio en mongo?"
- **Incoherencias detectadas:**
  - La propuesta inicial permitía pasar `author` en el body del POST, pero el autor debe sacarse siempre de la sesión JWT (`req.user.id`) para evitar suplantaciones.
  - Al no restringir el campo `field`, aceptaba cualquier cadena en vez de los campos auditables de la rutina.
- **Solución / Adaptación manual:**
  - Se configuró `{ _id: false }` en `FieldChangeSchema`.
  - Se definió `AUDITED_FIELDS = ['name', 'description', 'dayOfWeek', 'exercises', 'isDeleted']`.

---

## Uso 2: Índice compuesto para consultas por rutina

- **Pregunta:** Cómo crear un índice en Mongoose para ordenar rápido el historial de una rutina cronológicamente.
- **Prompt literal:**
  > "como creo el indice en WorkoutChangeSchema para que las consultas por rutina ordenadas de mas nuevo a mas viejo vayan rapido?"
- **Incoherencias detectadas:**
  - Proponía indexar solo por `workout`, lo que obligaba a MongoDB a ordenar en memoria en cada consulta.
- **Solución / Adaptación manual:**
  - Se creó el índice compuesto `WorkoutChangeSchema.index({ workout: 1, createdAt: -1 })`.

---

## Uso 3: Validación en Joi y restricción del autor

- **Pregunta:** Cómo crear las reglas de validación en Joi para el nuevo recurso, asegurando que nadie pueda enviar el autor en el body.
- **Prompt literal:**
  > "en el schema de joi para el POST de /workout-changes como hago para validar el array de changes y que si me meten el author en el body de la peticion tire un 422? porque el author lo saco del token asi que en el body no deberia venir"
- **Incoherencias detectadas:**
  - Sugería usar `.unknown(true)` en el body, lo que permitiría campos no deseados.
- **Solución / Adaptación manual:**
  - Se configuró el esquema prohibiendo explícitamente el campo `author` con `author: Joi.forbidden()` dentro de `Schemas.workoutChange.create`, provocando un 422 si el cliente intenta inyectarlo.

---

## Uso 4: Validación de rango de fechas en la query

- **Pregunta:** Cómo validar en Joi los filtros de fechas en la URL asegurando que la fecha final sea posterior o igual a la inicial.
- **Prompt literal:**
  > "como valido en Joi los parametros from y to de la query para que compruebe que son fechas ISO y que to no pueda ser anterior a from?"
- **Incoherencias detectadas:**
  - Usaba `.greater()` estricto, lo que impedía filtrar por un mismo día (`from` igual a `to`).
- **Solución / Adaptación manual:**
  - Se utilizó `to: Joi.date().iso().min(Joi.ref('from'))`.

---

## Uso 5: Registro de diferencias en updateWorkout

- **Pregunta:** Cómo calcular qué campos cambian al modificar una rutina para no guardar entradas vacías en el historial.
- **Prompt literal:**
  > "en WorkoutService.updateWorkout quiero comparar la rutina antes y despues de guardar y registrar en el historial solo los campos que cambian de verdad. Si no cambia nada no quiero crear entrada vacia, como hago la comparacion limpia?"
- **Incoherencias detectadas:**
  - La propuesta comparaba los arrays de ObjectIds de ejercicios directamente con `===`, dando siempre distinto por tratarse de referencias en memoria diferentes.
- **Solución / Adaptación manual:**
  - Se normalizaron los arrays mapeando los IDs a strings antes de comparar con `JSON.stringify`.

---

## Uso 6: Detección del bug del trim de Mongoose

- **Pregunta:** Por qué saltaba un 409 al revertir un cambio de texto cuando aparentemente nadie había tocado la rutina después.
- **Prompt literal:**
  > "al probar el revert me salta un 409 diciendo que el campo description ha cambiado despues, pero no he hecho ningun otro cambio. Por que pasa esto al comparar los strings?"
- **Incoherencias detectadas:**
  - Al comparar la rutina antes de guardar con los valores del body, se generaban cambios fantasma: Mongoose aplica `trim` automático a textos como `name` y `description`. Luego, al intentar revertir, el texto guardado no coincidía con el registrado por los espacios y fallaba la validación.
- **Solución / Adaptación manual:**
  - Se implementó `diffWorkout` para comparar después de guardar (`workout.toObject()`) contra el estado previo (`before.toObject()`), registrando el texto ya recortado que realmente queda en la base de datos.

---

## Uso 7: Auditoría en borrado lógico simple y múltiple

- **Pregunta:** Cómo registrar automáticamente en el historial cuando se hace un soft delete de una o varias rutinas.
- **Prompt literal:**
  > "en softDeleteWorkout y softDeleteManyWorkouts tambien quiero guardar una entrada en el historial con action DELETE y field isDeleted pasando el id del autor del token, como lo encadeno bien?"
- **Incoherencias detectadas:**
  - En `softDeleteManyWorkouts` intentaba hacer un `recordChange` genérico sin comprobar qué rutinas existían realmente activas antes del update.
- **Solución / Adaptación manual:**
  - Se añadió una consulta previa con `find` para obtener los `_id` de las rutinas no borradas y registrar una entrada de historial por cada una mediante `Promise.all`.

---

## Uso 8: Lógica de reversión y control de conflictos (409)

- **Pregunta:** Cómo restaurar los valores antiguos de una rutina a partir de un cambio registrado, gestionando posibles conflictos de estado.
- **Prompt literal:**
  > "como hago la funcion para revertir un cambio en WorkoutChange? tiene que devolver 409 si alguien toco ese campo despues o si ya estaba revertido, y guardar una entrada REVERT para no perder el historico"
- **Incoherencias detectadas:**
  - La respuesta inicial proponía eliminar la entrada original o sobrescribirla, lo cual elimina la trazabilidad de la auditoría.
- **Solución / Adaptación manual:**
  - Se marcaron los 4 casos de conflicto (409): entrada ya revertida, campo modificado con posterioridad, rutina borrada (si el cambio no es el del borrado) o nombre duplicado.
  - Se marca la entrada original como `reverted: true` y se genera una nueva entrada compensatoria con acción `REVERT`.

---

## Uso 9: Manejo del índice único al revertir con save()

- **Pregunta:** Cómo evitar que al restaurar un nombre antiguo se rompa la base de datos si otra rutina activa ya se llama igual.
- **Prompt literal:**
  > "si al revertir intento ponerle a la rutina un nombre que ahora mismo ya tiene otra rutina, como hago para que salte el error 409 del indice unico de mongo?"
- **Incoherencias detectadas:**
  - Sugería usar `findByIdAndUpdate`, que no ejecuta los hooks ni valida índices únicos de la misma forma que un documento Mongoose en memoria.
- **Solución / Adaptación manual:**
  - Se utilizó `await workout.save()`, lo que provoca que MongoDB dispare el error de clave duplicada (E11000) y nuestro `ErrorHandler` existente lo traduzca automáticamente a un 409.

---

## Uso 10: Filtros combinables de fechas y búsqueda textual

- **Pregunta:** Cómo combinar en la misma consulta paginada filtros opcionales de fechas, texto libre y permisos de rol.
- **Prompt literal:**
  > "para el listado de cambios como hago la query en find para poder meter filtros opcionales de fechas from y to, action, reverted y un buscador de texto que busque en reason o en changes.field? ademas USER solo debe ver sus entradas y ADMIN todas"
- **Incoherencias detectadas:**
  - Proponía un índice de texto `$text` que obligaba a reindexar la base de datos y no servía para búsquedas parciales.
  - Si en la query solo venía `from` o solo `to`, la condición de fechas se construía de forma incorrecta.
- **Solución / Adaptación manual:**
  - Se utilizó un `$or` con `RegExp` sobre `reason` y `changes.field` junto con `escapeRegex`.
  - Se estructuró el filtro de fechas para que `$gte` y `$lte` se añadan condicionalmente según los parámetros presentes.
  - Se configuró el filtro base según el rol: `{ isDeleted: false, author: user.id }` para usuarios normales, y sin restricciones de autor para `ADMIN`.
