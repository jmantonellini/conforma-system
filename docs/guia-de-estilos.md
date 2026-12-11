# Guía de estilos

Reglas visuales del sistema. Toda pantalla nueva o modificada las respeta. Se apoyan en daisyUI 5 y Tailwind 4; los tokens (colores, radios, fuente) viven en `src/routes/layout.css` y los componentes compartidos en `src/lib/ui/`.

## Principios

1. Primero un componente de `src/lib/ui`, después una clase de daisyUI, y recién al final utilidades de Tailwind para acomodar.
2. Solo colores semánticos (`primary`, `base-*`, `success`, `warning`, `error`, `info`). Nada de `gray-500`, `blue-600`, `white` ni hex sueltos: así funcionan el tema claro y el oscuro.
3. Si algo se repite en dos pantallas, va a `src/lib/ui` o a una clase de `layout.css`, no se copia.
4. Nada de tamaños arbitrarios (`text-[11px]`, `p-[13px]`). Si falta un valor, se agrega a la escala. Únicas excepciones: iniciales dentro de avatares, textos de gráficos SVG y hojas para imprimir.

## Espaciado

Escala única (múltiplos de 4 px). Cada valor tiene un uso:

| Clase   | Medida | Uso                                                           |
| ------- | ------ | ------------------------------------------------------------- |
| `gap-1` | 4 px   | Ícono con su texto, línea principal con su línea secundaria   |
| `gap-2` | 8 px   | Botones y filtros en una barra, elementos dentro de una celda |
| `gap-3` | 12 px  | Encabezado de página, tarjetas de indicadores en grilla       |
| `gap-4` | 16 px  | Campos de un formulario, contenido dentro de una sección      |
| `gap-6` | 24 px  | Entre secciones de una página (en escritorio)                 |

- **Página:** siempre `PageLayout` (ancho máximo `max-w-7xl`, margen `p-4 sm:p-6`, separación `gap-4 sm:gap-6`). No se agregan `mb-*` ni `mt-*` entre bloques de primer nivel: la separación la da el `gap`.
- **Sección / tarjeta:** `Seccion` o la clase `seccion` (`p-4 sm:p-5`, borde `base-300`, radio de caja).
- **Barra de herramientas de un listado:** `p-3`, `gap-2`.
- **Celdas de tabla:** las define `.table` en `layout.css` (`py-2.5`); no se cambian por pantalla.
- **Modales:** `Modal` con `.modal-cuerpo` (`px-5 pt-3 pb-5`, `gap-4`).

## Tipografía

Fuente Inter. Escala cerrada:

| Elemento                         | Clases                                                                                             |
| -------------------------------- | -------------------------------------------------------------------------------------------------- |
| Título de página (`h1`)          | `text-2xl font-semibold tracking-tight` (lo pone `EncabezadoPagina`)                               |
| Título de sección (`h2`)         | `font-semibold` (lo pone `Seccion`)                                                                |
| Texto normal                     | `text-sm` en tablas y formularios, base en el resto                                                |
| Texto secundario                 | `.secundario` (`text-xs text-base-content/60`) o `text-sm text-base-content/60` para descripciones |
| Etiqueta de dato                 | `.datos dt` (`text-xs` en mayúsculas)                                                              |
| Importes y cantidades            | `.numero` (alineado a la derecha, cifras tabulares)                                                |
| Códigos y números de comprobante | `font-mono`                                                                                        |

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
