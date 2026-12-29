---
name: desplegar
description: Publica cambios de conforma-system en staging y los promueve a producción. Usar solo cuando el usuario pida commitear, pushear, desplegar o pasar a producción.
---

# Desplegar

Un push a `main` llega a **staging**. **Producción** se promueve aparte. Ver `docs/operacion.md`, sección 8.

Hacé solo hasta donde llegue el pedido: "pusheá" o "probémoslo" es staging; para producción hace falta que lo pida.

## Staging

1. `git branch --show-current` y `git status`. Puede haber otra sesión trabajando en la misma carpeta: commiteá solo los archivos de este trabajo y nunca `.claude/launch.json`, `.claude/settings.local.json` ni borradores de `docs/`.
2. `git pull --rebase --autostash`. Si hay migraciones nuevas, verificá que el número no choque.
3. `pnpm check`, `pnpm exec vitest run --project server`, `pnpm test:db` y `pnpm lint`. Con cambios de esquema, también `pnpm db:aislamiento`.
4. Commit y `git push origin main`.
5. Seguí el workflow en segundo plano: `gh run watch <id> --exit-status`.
6. Avisá que se pruebe en https://staging.conformainox.com.ar y qué mirar.

## Producción

1. `gh workflow run produccion.yml` y seguí el run. El workflow espera a staging, hace el backup, migra y reinicia.
2. Verificá `curl -s https://app.conformainox.com.ar/salud` (la versión es el SHA) y los errores en los logs de la app.

Cualquier escritura a mano en la base de producción necesita aprobación y backup previo.
