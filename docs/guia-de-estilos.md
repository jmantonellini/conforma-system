# Guía de estilos

Reglas visuales del sistema. Toda pantalla nueva o modificada las respeta. Se apoyan en daisyUI 5 y Tailwind 4; los tokens (espaciados, colores de texto, colores, radios, fuente) viven en `src/routes/layout.css` y los componentes compartidos en `src/lib/ui/`.

## Principios

1. Primero un componente de `src/lib/ui`, después una clase de daisyUI, y recién al final utilidades de Tailwind para acomodar.
2. Solo colores semánticos (`primary`, `base-*`, `success`, `warning`, `error`, `info`). Nada de `gray-500`, `blue-600`, `white` ni hex sueltos: así funcionan el tema claro y el oscuro.
3. Si algo se repite en dos pantallas, va a `src/lib/ui` o a una clase de `layout.css`, no se copia.
4. Nada de tamaños arbitrarios (`text-[11px]`, `p-[13px]`). Si falta un valor, se agrega a la escala. Únicas excepciones: iniciales dentro de avatares, textos de gráficos SVG y hojas para imprimir.

## Tokens

Las decisiones de diseño se definen una sola vez como tokens en `src/routes/layout.css` y todo el sistema las referencia. Para cambiar, por ejemplo, el margen de todas las páginas, se cambia el token y nada más. Nunca se escribe a mano un valor que ya tiene token.

**Espaciado** (bloque `@theme`; Tailwind genera `p-*`, `px-*`, `gap-*`, `m-*`, etc. para cada uno):

| Token     | Clases de ejemplo        | Medida                  | Uso                                                      |
| --------- | ------------------------ | ----------------------- | -------------------------------------------------------- |
| `pagina`  | `p-pagina`, `gap-pagina` | 16 px, 24 px desde `sm` | Margen de la página y separación entre sus secciones     |
| `seccion` | `p-seccion`              | 16 px, 20 px desde `sm` | Relleno de secciones y tarjetas                          |
| `bloque`  | `gap-bloque`             | 16 px                   | Campos de un formulario, contenido dentro de una sección |
| `barra`   | `p-barra`                | 12 px                   | Barras de herramientas y pies                            |
| `grupo`   | `gap-grupo`              | 8 px                    | Botones y filtros juntos en una barra                    |
| `junto`   | `gap-junto`              | 4 px                    | Ícono con su texto, línea principal con su secundaria    |
| `celda`   | `py-celda`               | 10 px                   | Celdas de tabla normales (`table-sm` usa el suyo, 8 px)  |
| `modal`   | `px-modal`, `pb-modal`   | 20 px                   | Relleno lateral de los modales                           |

Los tokens que cambian con el ancho de pantalla (`pagina`, `seccion`) se redefinen en el `@media` de `layout.css`, así una sola clase sirve para celular y escritorio.

**Texto:** `text-suave` (secundario, 60 %), `text-fuerte` (etiquetas, 80 %), `text-tenue` (ayudas y vacíos, 45 %), `text-fantasma` (íconos apagados, 28 %). Derivan de `base-content`, así que funcionan en los dos temas. No se usa `text-base-content/NN`.

**Título:** `titulo-pagina` (24 px, semibold, interletra ajustada).

**Colores y radios:** los del tema de daisyUI (`--color-primary`, `--color-base-*`, `--radius-field`, `--radius-box`) en el bloque `@plugin 'daisyui/theme'`.

Para espacios chicos sin token (por ejemplo `gap-1.5` o `mt-1`) se usa la escala de Tailwind, siempre en múltiplos de 4 px. Si un mismo valor se repite con un mismo propósito en varias pantallas, se convierte en token.

**Estilo "taller":** identidad nueva, en prueba solo en staging. Se activa con `ESTILO_UI=taller`, que agrega `data-estilo="taller"` a `<html>`. Vive entera en `src/routes/estilo-taller.css`, siempre dentro de ese atributo, y redefine estos mismos tokens; las pantallas no cambian su markup.

## Espaciado

- **Página:** siempre `PageLayout` (`max-w-7xl`, `p-pagina`, `gap-pagina`). No se agregan `mb-*` ni `mt-*` entre bloques de primer nivel: la separación la da el `gap`. Las grillas y columnas de primer nivel dentro de la página también usan `gap-pagina`.
- **Sección / tarjeta:** `Seccion` o la clase `seccion` (`p-seccion`, borde `base-300`, radio de caja).
- **Barra de herramientas de un listado:** `p-barra`, `gap-grupo`.
- **Celdas de tabla:** las define `.table` en `layout.css`; no se cambian por pantalla.
- **Modales:** `Modal` con `.modal-cuerpo` (`px-modal`, `gap-bloque`).

## Tipografía

Fuente Inter. Escala cerrada:

| Elemento                         | Clases                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------ |
| Título de página (`h1`)          | `titulo-pagina` (lo pone `EncabezadoPagina`)                                   |
| Título de sección (`h2`)         | `font-semibold` (lo pone `Seccion`)                                            |
| Texto normal                     | `text-sm` en tablas y formularios, base en el resto                            |
| Texto secundario                 | `.secundario` (`text-xs text-suave`) o `text-sm text-suave` para descripciones |
| Etiqueta de dato                 | `.datos dt` (`text-xs` en mayúsculas)                                          |
| Importes y cantidades            | `.numero` (alineado a la derecha, cifras tabulares)                            |
| Códigos y números de comprobante | `font-mono`                                                                    |

No se usa `font-bold` en títulos ni `text-xl`/`text-3xl` para encabezados de página.

## Encabezado de página

Siempre `EncabezadoPagina` (o `Listado`/`EncabezadoDetalle`, que lo usan por dentro):

- Título, y debajo una descripción corta o el conteo de registros.
- Acciones a la derecha. La principal en `btn-primary`, el resto `btn-outline` o `btn-ghost`.
- Enlace "← Volver" arriba del título solo en pantallas de alta o edición.
- `fijo` en listados largos, para que el encabezado quede visible al bajar.

## Botones y campos

- Tamaño `btn-sm` en toda la aplicación, también en formularios y modales. `btn-xs` solo dentro de tablas, tarjetas compactas o menús.
- Un botón pegado a un campo (`join`) toma el tamaño del campo, para que queden a la misma altura.
- Un solo `btn-primary` por zona (la acción que el usuario vino a hacer). Cancelar siempre `btn-ghost` o `btn-outline`, a la izquierda del primario.
- Íconos de botón: `Icono` con `size-4` (el tamaño por defecto); `size-3.5` dentro de etiquetas de filtro.
- Campos: `input-sm` / `select-sm` en barras y tablas; en formularios, tamaño normal dentro de `campo`, con su `label` arriba.
- Fechas: `CampoFecha`, nunca `<input type="date">` suelto.

## Listados

Todo listado usa `Listado`. La barra tiene, en orden:

1. **Búsqueda** de texto a la izquierda.
2. **Filtros como etiquetas**, en este orden: estado, fecha, filtros propios del módulo, moneda.
   - `FiltroOpciones` para listas (`multiple` para estados y tipos; simple para condiciones excluyentes como "Atrasados").
   - `FiltroPeriodo` para fechas.
   - "Limpiar filtros" aparece solo cuando hay alguno activo.
3. **Herramientas** fijas arriba a la derecha: Excel (`BotonExportar`) y selector de vista.

Además:

- Las columnas ordenables usan `ColumnaOrden`, y el orden se resuelve en el servidor.
- Si hay importes, el pie muestra los totales de lo filtrado separados por moneda (`resumen`).
- Filtros, orden y página viven en la URL (`estado=1,2`, `fecha=mes`, `sort=total&direction=desc`), así un enlace compartido muestra lo mismo.
- El Excel exporta lo filtrado, con fechas como fechas de Excel (`respuestaExcel` con `fecha: true`).
- En celular los filtros quedan en una fila que se desliza de costado.

## Estados y avisos

- Estados de registros: `EstadoBadge`, con el color configurado en el catálogo de estados.
- Avisos de página: `alert alert-soft` con su color semántico.
- Confirmaciones: `confirmarYEjecutar`; mensajes breves: `toast`.
- Vacío: el ícono `bandeja` con un texto que diga qué filtrar o crear.

## Formatos

- Fechas: `formatearFecha` (dd/mm/aaaa) y `fechaRelativa` para vencimientos.
- Importes: `formatearMoneda(importe, moneda)`; nunca se suman monedas distintas.
- Textos en castellano rioplatense, sin abreviaturas raras ("Cancelar", no "Cancel."; "Guardar cambios").
