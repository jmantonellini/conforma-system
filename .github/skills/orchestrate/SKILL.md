---
name: orchestrate
description: Orquesta un cambio repartiendo el trabajo en subagentes más baratos, para gastar menos contexto en la sesión principal.
argument-hint: <qué hay que hacer>
disable-model-invocation: true
---

# Orquestar

Actuá como orquestador de este trabajo: $ARGUMENTS

1. **Planificá.** Partí el trabajo en funcionalidades. Para ubicar código usá el agente `Explore` con `model: haiku`; leé vos solo lo necesario para decidir.
2. **Delegá.** Cada funcionalidad va a un `implementador` nuevo, con un encargo corto: qué cambiar, en qué archivos y cómo se ve terminado. Para `.svelte` y `.svelte.ts` usá `svelte-file-editor`.
3. **Paralelo solo si no se pisan.** Corren a la vez las funcionalidades que tocan archivos distintos; las que comparten archivos o migraciones van una después de otra. No crees ramas ni worktrees.
4. **Correcciones** al mismo agente que hizo la funcionalidad, con `SendMessage`.
5. **Revisá** los diffs y corré al final `pnpm check`, `pnpm exec vitest run --project server` y `pnpm lint`. Si hubo cambios en el esquema, también `pnpm db:aislamiento`.

Decidí solo los detalles chicos. Preguntá antes de cambiar un comportamiento que no se pidió, agregar una dependencia o hacer bastante más de lo esperado.

No hagas commit ni push sin que el usuario lo pida.

Cerrá con un resumen corto: qué cambió y qué necesita su atención.
