# Plan: presentaciones, proveedores, variantes y órdenes de entrega

Goal: cover the cleaning business (consumption per site + remito, many brands/sizes, unit vs package, several suppliers) with four **general** improvements to Insumos and Compras. Every change must be invisible to a company that doesn't use it.

Build order matters: each step is used by the next one. Each step is its own commit and deploy.

---

## 1. Presentaciones (buy by package, use by unit)

**Today:** each insumo has one `unidad_id`. Stock, cost and purchases all use that unit.

**Change:**
- New table `insumo_presentaciones`: `insumo_id`, `nombre` ("Caja x 100", "Bidón 5 L"), `factor` (how many base units it contains), `activo`.
- Stock and `costo_unitario` stay in the **base unit**, always. A presentación is only a way to enter quantities.
- `orden_compra_lineas` and the future delivery lines get `presentacion_id` and a copied `factor`. Saving one line converts it once: `cantidad × factor` goes to `movimientos_insumos`, and `precio ÷ factor` updates `costo_unitario` on reception.
- The quantity input shows a presentación selector only when the insumo has any. Otherwise it looks exactly as it does today.

**Touches:** `db/schema/insumos.ts`, `db/schema/compras.ts`, `insumos/[id]` (new "Presentaciones" block), compras nueva/edición/recepción, the purchase order PDF (prints the presentación name).

**Benefit for Romi:** fabric by roll, screws by box.

---

## 2. Several suppliers per insumo

**Today:** `insumos.proveedor_id`, a single supplier. `orden_compra_lineas.codigo_proveedor` already exists, but it's typed by hand.

**Change:**
- New table `insumo_proveedores`: `insumo_id`, `proveedor_id`, `codigo_proveedor`, `presentacion_id` (how that supplier sells it), `ultimo_precio`, `ultima_compra`, `preferido`.
- Migration: every current `proveedor_id` becomes a row with `preferido = true`. Then drop the column, after checking FKs in migtest first, since production skipped `0000_base`.
- Receiving a purchase updates `ultimo_precio` and `ultima_compra` for that supplier, and creates the row if it's missing. The list fills itself from real purchases.
- Compras: picking a supplier suggests its insumos with its own code, presentación and last price. This replaces the current `insumos.proveedor_id` logic in `compras.remote.ts`.
- Insumo detail: a "Proveedores" table with price comparison.
- Supplier detail (`finanzas/proveedores/[id]`): an "Insumos que provee" tab.

---

## 3. Marca y variante

**Decision:** every brand/size combination is **its own insumo**, with its own stock, code and cost. That's what stock needs anyway. No parent/child variant engine, because it's too heavy for what's needed.

**Change:**
- Add `marca` (text with autocomplete from existing values) and `variante` (free text: "Talle M", "60×90", "Rojo") to `insumos`.
- Display name everywhere: `nombre · marca · variante`, built in one helper.
- The list gets marca and variante filters, and grouping by category already works. "Guantes de nitrilo" is the category, and each size/brand is an insumo in it.
- "Duplicar como variante" action on the insumo detail: copies everything except code, marca, variante and stock.
- The Excel import accepts marca and variante columns.

**Out of scope for now:** ordering a generic "guantes M, any brand" and choosing the brand at delivery. Revisit if they ask.

---

## 4. Órdenes de entrega (consumption per destination + remito)

**Today:** `lotes_consumo` + `movimientos_insumos` record "employee X consumed this, for this reason", with no destination, no states and no document.

### Data
- `destinos`: `nombre`, `direccion`, `contacto_id` (optional, the client the site belongs to), `activo`. Generic: a site, branch, building or work.
- `destino_responsables`: `destino_id`, `usuario_id`. An encargado can have one or more destinations.
- `ordenes_entrega`: `numero` (correlative per company), `destino_id`, `solicitada_por`, `estado` (`solicitada`, `preparada`, `entregada`, `anulada`), `fecha_entrega`, `entregado_por` (empleado), `recibio` (name of the person who signed), `observaciones`.
- `orden_entrega_lineas`: `insumo_id`, `presentacion_id`, `factor`, `cantidad`, `cantidad_entregada`.
- `movimientos_insumos` gets `orden_entrega_id` (like `lote_id` today).

### Flow
1. The encargado creates the order for one of their destinations. The screen must work well on a phone.
2. The depósito marks it **preparada**, adjusting delivered quantities if something is missing.
3. On **entregada**, the stock is subtracted (a `consumo` movement per line, in base units) and the remito is enabled.
4. **Anular** an entregada order reverses the movements. It does not delete them.

No partial deliveries or backorders: whatever wasn't delivered is requested again in a new order.

### Remito
- A PDF in the same style as `compras/pdf/orden.ts`: company, number, date, destination and address, lines (insumo, presentación, quantity), and signature/clarification boxes.
- By default it's printed as a **non-fiscal delivery note (remito X)**. An optional field records the number of the pre-printed fiscal remito (talonario with CAI) if the company uses one. Electronic remito / COT is out of scope. Confirm with their accountant which one they need.

### Permissions and module
- New contratable module `entregas`, requiring `insumos`.
- Permissions: `entregas.ver`, `entregas.solicitar`, `entregas.preparar`, `entregas.entregar`.
- Someone with only `solicitar` sees only the orders of their own destinations.
- The existing manual consumption lots keep working as they are.

### Reports
- Consumption per destination and period, in quantity and valued at cost. This is what lets them see how much each client site costs.
- Consumption per insumo, comparing destinations.

---

## 5. Moving them off Odoo (after 1–4)

Odoo already models all of this, so the import should map almost directly:

| Odoo | Conforma |
|---|---|
| `product.product` (variants) | insumos with marca/variante |
| `uom.uom` + purchase UoM | unidad + presentaciones |
| `product.supplierinfo` | insumo_proveedores |
| stock locations / their "ordenes de insumo" | destinos, historical órdenes de entrega |
| current quants | opening stock adjustment |

---

## Explicitly not included

- Stock per destination (counts per site, transfers). Add it only if a second customer needs it. `destinos` gets a `tiene_stock` flag later, without redoing anything.
- HR beyond the current employee list.
- Approval steps beyond the three states.

## Questions for the cleaning business before step 4

1. Do they need a fiscal remito (talonario with CAI, or electronic) or is a signed internal remito enough?
2. Who prepares the orders: a central depósito, or the encargado themself?
3. Does each destination belong to a client they invoice? Should consumption be reported per client?
4. Do encargados order an exact brand/size, or just the size?
5. Do they need a limit or budget per destination per month?
